import Observation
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

    func start() async {
        #if DEBUG
        if let demo = Demo.mode {
            await startDemo(demo)
            return
        }
        #endif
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
    /// right here and the list shows at once; signing in to sync happens behind it. Only a phone
    /// whose copy can't be opened locally waits on the server first.
    func unlock() async {
        await run {
            let challenge = await self.account.hasStoredSession() ? nil : await self.takeChallenge()
            if let here = try await self.account.unlockHere(challenge: challenge) {
                let rawKey = here.opened.rawKey
                await self.enter(here.opened)
                if !here.signedIn, challenge != nil { Task { await self.finishSignIn(here.pk, rawKey: rawKey) } }
                return
            }
            await self.enter(try await self.account.signIn())
        }
    }

    private func finishSignIn(_ pk: PasskeyResult, rawKey: Data) async {
        do {
            try await account.finishSignIn(pk, rawKey: rawKey)
            await syncNow()
        } catch let e as ApiError where e.code == "unknown-passkey" {
            message = Self.describe(e)
        } catch {
            // Stays "signed out": the sync bar offers one more touch.
            syncState = .signedOut
        }
    }

    // MARK: a sign-in challenge held ready

    @ObservationIgnored private var challenge: (value: Data, at: Date)?
    @ObservationIgnored private var fetchingChallenge: Task<Data?, Never>?

    /// Fetch a challenge while the lock screen is up, so the touch doesn't wait for the network.
    func prepareUnlock() {
        guard phase == .locked, fetchingChallenge == nil else { return }
        if let c = challenge, Date().timeIntervalSince(c.at) < 300 { return }
        fetchingChallenge = Task { [weak self] in
            guard let self else { return nil }
            // Still signed in on this phone: the touch needs no challenge.
            if await self.account.hasStoredSession() { self.fetchingChallenge = nil; return nil }
            let value = try? await self.account.loginChallenge()
            if let value { self.challenge = (value, Date()) }
            self.fetchingChallenge = nil
            return value
        }
    }

    /// A fresh challenge, or nil (open locally, sign in later) if the network is slow.
    private func takeChallenge() async -> Data? {
        if let c = challenge, Date().timeIntervalSince(c.at) < 480 {
            challenge = nil
            return c.value
        }
        challenge = nil
        let running = fetchingChallenge ?? Task { [weak self] in try? await self?.account.loginChallenge() }
        let value = await withTaskGroup(of: Data?.self) { group in
            group.addTask { await running.value }
            group.addTask { try? await Task.sleep(for: .seconds(2)); return nil }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
        challenge = nil
        return value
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

    func listPasskeys() async -> [PasskeyInfo] {
        var out: [PasskeyInfo] = []
        await run(quiet: true) { out = try await self.account.listPasskeys() }
        return out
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
            case "slow-down": return "操作太频繁，请稍等一会儿再试。"
            default: return "出错了（\(e.code)）。"
            }
        default:
            let ns = error as NSError
            return "出错了：\(ns.localizedDescription)\n\n\(ns.domain) \(ns.code)"
        }
    }
}
