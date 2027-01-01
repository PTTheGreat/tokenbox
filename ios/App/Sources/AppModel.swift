import Observation
import StoreKit
import SwiftUI
import TokenBoxCore

enum SyncState: Equatable {
    case idle, syncing, synced, offline, signedOut, error
}

/// The app's state and every action the screens can take. All the real work is in TokenBoxCore.
@MainActor @Observable
final class AppModel {
    enum Phase: Equatable {
        case starting
        /// Nothing on this phone yet.
        case welcome
        /// An encrypted copy is here; one touch opens it.
        case locked
        case unlocked
    }

    private(set) var phase: Phase = .starting
    private(set) var items: [Item] = []
    private(set) var settings = Settings.default
    private(set) var pending = 0
    private(set) var syncState: SyncState = .idle
    /// When each key was last copied (ms), by id. On this phone only, never synced.
    var used: Find.Used = UserDefaults.standard.dictionary(forKey: "used") as? Find.Used ?? [:]
    private(set) var lastSynced: Date?
    var busy = false
    var message: String?
    /// Shown once, right after sign-up or when a new one is made.
    var recoveryCodeToShow: String?
    /// After opening with the recovery code: offer to add a passkey on this phone.
    var offerPasskeyHere = false
    /// A short confirmation, such as "收好了" after saving.
    var toast: String?

    @ObservationIgnored let api = HTTPServerAPI(base: AppConfig.origin)
    @ObservationIgnored let cache: FileCache = (try? FileCache.standard()) ?? FileCache(url: FileManager.default.temporaryDirectory.appendingPathComponent("vault.json"))
    @ObservationIgnored let passkeys = PasskeyService()
    let store = Store()
    /// What the server says this vault may hold. No limit until the server sells plans.
    private(set) var plan = Plan.unlimited
    var showPaywall = false
    @ObservationIgnored let account: Account
    @ObservationIgnored private var vault: Vault?
    /// Only kept between a recovery-code sign-in and adding a passkey.
    @ObservationIgnored private var rawKey: Data?
    @ObservationIgnored private var watch: Task<Void, Never>?
    @ObservationIgnored private var syncLoop: Task<Void, Never>?
    @ObservationIgnored private var syncRunning: Task<Void, Never>?
    @ObservationIgnored private var syncAgain = false
    @ObservationIgnored private var backgroundedAt: Date?

    init() {
        account = Account(api: api, cache: cache, passkeys: passkeys, appName: AppConfig.appName)
    }

    // MARK: keys coming in (pasted, or shared from another app)

    struct Incoming: Identifiable {
        let id = UUID()
        var keys: [Paste.Key]
        /// As shared, to put back in the inbox if the vault locks before it's saved.
        var text: String
    }

    /// Shown as the editor (one key) or a list to save (a .env). One at a time.
    var incoming: Incoming?
    @ObservationIgnored private var waiting: [Incoming] = []

    /// Text from the paste button. False when it holds no key.
    @discardableResult
    func offer(_ text: String) -> Bool {
        guard let p = Paste.read(text) else {
            message = "剪贴板里没有认出 key。"
            return false
        }
        guard canAdd(p.keys.count) else { return false }
        queue(Incoming(keys: p.keys, text: text))
        return true
    }

    /// The limit counts only once the server has said what it is, this session, online.
    private func room(for n: Int) -> Bool {
        guard syncState == .synced || syncState == .syncing else { return true }
        return plan.allows(items.count, adding: n)
    }

    /// Before opening an empty editor: there's room for one more, or the paywall shows.
    func canAdd(_ n: Int = 1) -> Bool {
        if room(for: n) { return true }
        showPaywall = true
        return false
    }

    private func queue(_ i: Incoming) {
        if incoming == nil { incoming = i } else { waiting.append(i) }
    }

    /// After the sheet for one closes, the next.
    func nextIncoming() {
        guard incoming == nil, !waiting.isEmpty else { return }
        incoming = waiting.removeFirst()
    }

    /// What the share extension left while the vault was locked.
    private func checkInbox() {
        guard phase == .unlocked else { return }
        for e in Inbox.takeAll() {
            guard let p = Paste.read(e.text) else { continue }
            // Full: keep it waiting in the inbox until there's room.
            guard room(for: waiting.count + (incoming == nil ? 0 : 1) + p.keys.count) else {
                try? Inbox.put(e.text)
                showPaywall = true
                continue
            }
            queue(Incoming(keys: p.keys, text: e.text))
        }
    }

    /// Save several at once, such as the lines of a .env.
    func saveAll(_ keys: [Paste.Key], tags: [String]) async -> Bool {
        guard let vault else { return false }
        if !room(for: keys.count) {
            showPaywall = true
            return false
        }
        var ok = false
        await run {
            for k in keys {
                var i = Item.blank()
                i.secret = k.secret
                i.provider = k.provider
                i.env = k.env == Providers.get(k.provider)?.env ? "" : k.env
                if k.provider.isEmpty { i.title = k.env }
                i.tags = tags
                _ = try await vault.save(i)
            }
            ok = true
        }
        return ok
    }

    func start() async {
        #if DEBUG
        if let demo = Demo.mode {
            await startDemo(demo)
            return
        }
        #endif
        Inbox.prepare()
        startStore()
        phase = await account.existingAccountId() == nil ? .welcome : .locked
        prepareUnlock()
    }

    #if DEBUG
    private func startDemo(_ mode: Demo.Mode) async {
        guard mode != .locked else {
            phase = .locked
            return
        }
        let mem = MemoryCache()
        guard let vault = try? await Vault.open(cache: mem, accountId: "demo", rawKey: Encoding.random(32)) else { return }
        if mode == .unlocked {
            for item in Demo.items().reversed() { _ = try? await vault.save(item) }
        }
        self.vault = vault
        phase = .unlocked
        await reload()
        // Saves bump updatedAt to now, which outranks any past "used" time, and the vault returns
        // items in no fixed order; so rank by Demo's own order, just ahead of the saves.
        let order = Demo.items().map(\.title)
        let base = Date().timeIntervalSince1970 * 1000 + 60_000
        used = Dictionary(uniqueKeysWithValues: items.map { ($0.id, base - Double(order.firstIndex(of: $0.title) ?? order.count) * 1000) })
        // 9:41 today, to match the status bar in screenshots.
        lastSynced = Calendar.current.date(bySettingHour: 9, minute: 41, second: 0, of: Date())
        syncState = .synced
        let changes = await vault.changes()
        watch = Task { [weak self] in for await _ in changes { await self?.reload() } }
    }
    #endif

    // MARK: getting in

    func create() async {
        await run {
            let (opened, code) = try await self.account.create()
            self.recoveryCodeToShow = code
            await self.enter(opened)
        }
    }

    /// Opening from the lock screen. The vault is already on this phone, so the touch unwraps it
    /// right here and the list shows at once, with the session kept on the phone. When a
    /// challenge is ready, the same touch renews that session in the background. Only a phone
    /// with nothing it can open by itself waits on the server first.
    func unlock() async {
        await run {
            if await self.account.canOpenHere() {
                let challenge = self.takeChallenge()
                if let here = try await self.account.unlockHere(challenge: challenge) {
                    let rawKey = here.opened.rawKey
                    await self.enter(here.opened)
                    if let proof = here.proof { Task { await self.prove(proof, rawKey: rawKey) } }
                    return
                }
            }
            await self.enter(try await self.account.signIn())
        }
    }

    private func prove(_ pk: PasskeyResult, rawKey: Data) async {
        switch await account.prove(pk, rawKey: rawKey) {
        case .renewed: await syncNow()
        case .passkeyRemoved:
            lock()
            phase = await account.canOpenHere() ? .locked : .welcome
            message = "这个 passkey 已经从保险箱里移除，不能再用它打开。可以换一个 passkey，或者用恢复码。"
        case .unchanged: break
        }
    }

    // MARK: buying the lifetime unlock

    func buyLifetime() async {
        await run {
            guard await self.api.hasToken() else { throw OfflineError() }
            guard let result = try await self.store.buy() else { return }
            try await self.deliver(result)
            self.showPaywall = false
            self.flash("已解锁终身版")
        }
    }

    func restorePurchases() async {
        await run {
            guard await self.api.hasToken() else { throw OfflineError() }
            let found = await self.store.restore()
            if found.isEmpty {
                self.message = "这个 Apple 账号还没有买过终身版。"
                return
            }
            for r in found { try await self.deliver(r) }
            self.showPaywall = false
            self.flash("已恢复终身版")
        }
    }

    /// Hand Apple's signed transaction to the server, which checks it with Apple. Finished only
    /// once the server has it, so a lost reply is retried from Transaction.updates.
    private func deliver(_ result: VerificationResult<StoreKit.Transaction>) async throws {
        guard case .verified(let t) = result, t.productID == Store.productId else { throw Store.StoreError.unverified }
        do {
            plan = try await account.submitApplePurchase(result.jwsRepresentation)
            await t.finish()
        } catch let e as ApiError where [400, 409, 410].contains(e.status) {
            // The server has decided for good (bad receipt, another vault's, refunded): don't resend.
            await t.finish()
            throw e
        }
    }

    private func startStore() {
        store.listen { [weak self] r in try? await self?.deliver(r) }
    }

    // MARK: a sign-in challenge held ready

    @ObservationIgnored private var challenge: (value: Data, at: Date)?
    @ObservationIgnored private var fetchingChallenge: Task<Void, Never>?

    /// Fetch a challenge while the lock screen is up, when the session wants renewing (or there is
    /// none), so the touch can be shown to the server without waiting for it.
    func prepareUnlock() {
        guard phase == .locked, fetchingChallenge == nil else { return }
        if let c = challenge, Date().timeIntervalSince(c.at) < 300 { return }
        fetchingChallenge = Task { [weak self] in
            guard let self else { return }
            if await self.account.wantsChallenge(), let value = try? await self.account.loginChallenge() {
                self.challenge = (value, Date())
            }
            self.fetchingChallenge = nil
        }
    }

    /// The challenge if it's here and fresh (the server keeps one for 10 minutes). Never waited for:
    /// without one the touch opens the vault all the same, and the next one renews.
    private func takeChallenge() -> Data? {
        defer { challenge = nil }
        guard let c = challenge, Date().timeIntervalSince(c.at) < 480 else { return nil }
        return c.value
    }

    func recover(code: String) async -> Bool {
        var ok = false
        await run {
            let opened = try await self.account.recover(code: code)
            self.rawKey = opened.rawKey
            self.offerPasskeyHere = true
            await self.enter(opened)
            ok = true
        }
        return ok
    }

    func addPasskeyHere() async {
        guard let vault, let key = rawKey else { return }
        await run {
            _ = try await self.account.addPasskey(accountId: vault.accountId, rawKey: key)
            self.rawKey = nil
            self.offerPasskeyHere = false
            self.message = "已在这台设备上添加 passkey，下次碰一下就能打开。"
        }
    }

    /// Replace this phone's copy with another vault.
    func forgetThisPhone(force: Bool) async {
        await run {
            try await self.account.forgetDevice(force: force)
            self.close()
            self.phase = .welcome
        }
    }

    private func enter(_ opened: Opened) async {
        vault = opened.vault
        phase = .unlocked
        await reload()
        checkInbox()
        let changes = await opened.vault.changes()
        watch = Task { [weak self] in
            for await _ in changes {
                await self?.reload()
                await self?.scheduleSync()
            }
        }
        syncLoop = Task { [weak self] in
            while !Task.isCancelled {
                await self?.syncNow()
                try? await Task.sleep(for: .seconds(30))
            }
        }
    }

    private func reload() async {
        guard let vault else { return }
        items = (try? await vault.items()) ?? []
        settings = await vault.settings
        pending = await vault.pending
    }

    func lock() {
        close()
        phase = .locked
        prepareUnlock()
    }

    private func close() {
        watch?.cancel()
        syncLoop?.cancel()
        let v = vault
        Task { await v?.lock() }
        vault = nil
        rawKey = nil
        items = []
        offerPasskeyHere = false
        // Not saved yet: back into the inbox, sealed, for the next time it opens.
        for i in [incoming].compactMap({ $0 }) + waiting { try? Inbox.put(i.text) }
        incoming = nil
        waiting = []
        syncState = .idle
    }

    // MARK: auto-lock

    func scenePhaseChanged(_ p: ScenePhase) {
        switch p {
        case .background:
            backgroundedAt = Date()
            if settings.autoLockMinutes == 0, phase == .unlocked { lock() }
        case .active:
            if let at = backgroundedAt, phase == .unlocked, Date().timeIntervalSince(at) >= Double(settings.autoLockMinutes * 60) { lock() }
            backgroundedAt = nil
            if phase == .unlocked { Task { await syncNow() } }
            checkInbox()
            prepareUnlock()
        default: break
        }
    }

    // MARK: sync

    private func scheduleSync() async {
        guard let vault, await vault.pending > 0 else { return }
        try? await Task.sleep(for: .milliseconds(400))
        await syncNow()
    }

    func syncNow() async {
        if let running = syncRunning {
            syncAgain = true
            await running.value
            return
        }
        let task = Task { await self.syncOnceGuarded() }
        syncRunning = task
        await task.value
        syncRunning = nil
        if syncAgain {
            syncAgain = false
            await syncNow()
        }
    }

    private func syncOnceGuarded() async {
        guard let vault else { return }
        #if DEBUG
        // The demo vault is in memory only and has no server to sync with.
        if Demo.mode != nil { return }
        #endif
        guard await api.hasToken() else {
            // Opened without a network: once it's back, syncing needs one more touch.
            syncState = .signedOut
            return
        }
        if syncState != .synced { syncState = .syncing }
        do {
            try await syncOnce(api: api, cache: cache, vault: vault)
            if let p = try? await account.plan() { plan = p }
            lastSynced = Date()
            syncState = .synced
        } catch is OfflineError {
            syncState = .offline
        } catch let e as ApiError where e.status == 401 {
            await account.dropSession()
            syncState = .signedOut
        } catch {
            if await vault.locked { return }
            syncState = .error
        }
        pending = await vault.pending
    }

    /// After an offline unlock or an expired session: one touch to sync again.
    func reconnect() async {
        await run {
            let opened = try await self.account.signIn()
            self.close()
            await self.enter(opened)
        }
    }

    // MARK: items

    func save(_ item: Item) async -> Item? {
        guard let vault else { return nil }
        if await vault.get(item.id) == nil, !room(for: 1) {
            showPaywall = true
            return nil
        }
        var saved: Item?
        await run { saved = try await vault.save(item) }
        return saved
    }

    func delete(_ id: String) async {
        guard let vault else { return }
        await run { try await vault.remove(id) }
    }

    func toggleFavorite(_ item: Item) async {
        var i = item
        i.favorite.toggle()
        _ = await save(i)
    }

    func flash(_ text: String) {
        toast = text
        Task {
            try? await Task.sleep(for: .seconds(1.6))
            if toast == text { toast = nil }
        }
    }

    func copy(_ text: String, from item: Item? = nil) {
        if let item {
            used[item.id] = Date().timeIntervalSince1970 * 1000
            UserDefaults.standard.set(used, forKey: "used")
        }
        flash("已复制")
        Clipboard.copy(text, seconds: settings.clipboardSeconds)
    }

    func saveSettings(_ s: Settings) async {
        guard let vault else { return }
        await run { try await vault.saveSettings(s) }
    }

    // MARK: account

    var accountId: String? { vault?.accountId }

    /// For Settings. Nothing to show (and nothing to complain about) when signed out or offline,
    /// or in the demo, which has no server.
    func listPasskeys() async -> [PasskeyInfo] {
        #if DEBUG
        if Demo.mode != nil { return [] }
        #endif
        guard await api.hasToken() else { return [] }
        return (try? await account.listPasskeys()) ?? []
    }

    /// Anything that changes how the vault opens asks for a fresh touch first.
    private func confirmed(_ body: @escaping (Data) async throws -> Void) async {
        guard let id = accountId else { return }
        await run { try await body(try await self.account.confirm(accountId: id)) }
    }

    func addPasskey() async {
        guard let id = accountId else { return }
        await confirmed { key in _ = try await self.account.addPasskey(accountId: id, rawKey: key) }
    }

    func removePasskey(_ passkeyId: String) async {
        await confirmed { _ in _ = try await self.account.removePasskey(passkeyId) }
    }

    func newRecoveryCode() async {
        guard let id = accountId else { return }
        await confirmed { key in self.recoveryCodeToShow = try await self.account.newRecoveryCode(accountId: id, rawKey: key) }
    }

    func deleteAccount() async {
        await confirmed { _ in
            try await self.account.deleteEverything()
            self.close()
            self.phase = .welcome
        }
    }

    func signOut() async {
        await account.signOut()
        lock()
    }

    // MARK: errors

    private func run(quiet: Bool = false, _ body: @escaping () async throws -> Void) async {
        busy = true
        defer { busy = false }
        do {
            try await body()
        } catch {
            if !quiet || !(error is OfflineError) { message = Self.describe(error) }
        }
    }

    static func describe(_ error: Error) -> String? {
        switch error {
        case PasskeyError.cancelled: return nil
        case Store.StoreError.pending: return "购买在等待确认（比如家长批准），确认后会自动解锁。"
        case Store.StoreError.unavailable: return "现在连不上 App Store，请稍后再试。"
        case PasskeyError.noPRF: return "这个 passkey 不支持用来加密。请用 iCloud 钥匙串或支持 PRF 的密码管理器。"
        case PasskeyError.alreadyAdded: return "这台设备上已经有这个保险箱的 passkey 了。"
        case PasskeyError.unsupported: return "这台设备现在不能使用 passkey。请确认已登录 iCloud 并打开了钥匙串。"
        case PasskeyError.failed("busy"): return nil
        case PasskeyError.failed(let why) where why.hasPrefix("not-associated"):
            return "这个 App 还没被 \(AppConfig.domain) 认可，所以用不了那里的 passkey。请把这个提示截图发给我们。\n\n\(why)"
        case PasskeyError.failed(let why): return "没能用 passkey 完成这一步。请把这个提示截图发给我们。\n\n\(why)"
        case is OfflineError: return "连不上服务器。已保存的内容照样能看，联网后会自动同步。"
        case CoreError.badRecoveryCode: return "恢复码不对。请检查有没有漏掉或多出字符。"
        case is UnsyncedError: return "这台设备上还有另一个保险箱没同步的修改。"
        case is WrongVaultError: return "这个 passkey 属于另一个保险箱。"
        case let e as ApiError:
            switch e.code {
            case "unknown-passkey": return "服务器上找不到这个 passkey，可能已经被移除。可以改用恢复码。"
            case "last-passkey": return "这是最后一个 passkey，不能移除。"
            case "too-many-passkeys": return "passkey 已经到上限了，先移除一个不用的。"
            case "vault-full": return "保险箱满了。"
            case "purchase-elsewhere": return "这笔购买已经用在另一个保险箱上了。请打开那个保险箱；或者先删掉它，再在这里恢复购买。"
            case "refunded": return "这笔购买已经退款，不能再用来解锁。"
            case "bad-receipt": return "App Store 的购买凭证没通过核验。请稍后点「恢复购买」再试。"
            case "slow-down": return "操作太频繁，请稍等一会儿再试。"
            default: return "出错了（\(e.code)）。"
            }
        default:
            let ns = error as NSError
            return "出错了：\(ns.localizedDescription)\n\n\(ns.domain) \(ns.code)"
        }
    }
}
