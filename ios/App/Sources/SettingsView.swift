import SwiftUI
import TokenBoxCore

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var passkeys: [PasskeyInfo] = []
    @State private var confirmDelete = false
    @State private var confirmNewCode = false

    var body: some View {
        @Bindable var model = model
        NavigationStack {
            Form {
                Section {
                    LabeledContent("同步") { SyncFooter().fixedSize() }
                    Button("立即同步") { Task { await model.syncNow() } }
                }
                if model.plan.offered {
                    Section {
                        if model.plan.isPaid {
                            LabeledContent("状态", value: "已解锁")
                        } else {
                            LabeledContent("现在是免费版", value: model.plan.limit.map { "\(model.items.count) / \($0) 把" } ?? "\(model.items.count) 把")
                            Button("解锁终身版") { model.showPaywall = true }
                            Button("恢复购买") { Task { await model.restorePurchases() } }
                        }
                    } header: {
                        // The website points here by this name: "设置里的‘终身版’".
                        Text("终身版")
                    } footer: {
                        if !model.plan.isPaid { Text("终身版一次买断，不限数量。在 iPhone 上买了，网页和浏览器插件也一起解锁。") }
                    }
                }
                Section {
                    ForEach(passkeys) { p in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.provider)
                            Text("\(p.synced ? "会在你的设备间同步" : "只在一台设备上") · 上次使用 \(Date(timeIntervalSince1970: p.lastUsedAt / 1000).formatted(date: .abbreviated, time: .omitted))")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        .swipeActions {
                            if passkeys.count > 1 {
                                Button("移除", role: .destructive) { Task { await model.removePasskey(p.id); await refresh() } }
                            }
                        }
                    }
                    Button("再添加一个 passkey", systemImage: "plus") { Task { await model.addPasskey(); await refresh() } }
                } header: {
                    Text("能打开保险箱的 passkey")
                } footer: {
                    Text("移除丢失设备上的 passkey 后，其他设备会被要求重新登录。")
                }
                Section {
                    Button("生成新的恢复码") { confirmNewCode = true }
                } footer: {
                    Text("丢了所有设备时，恢复码是唯一的备用钥匙。生成新的之后，旧的立即失效。")
                }
                Section("安全") {
                    Picker("自动锁定", selection: setting(\.autoLockMinutes)) {
                        Text("立即").tag(0)
                        Text("1 分钟").tag(1)
                        Text("5 分钟").tag(5)
                        Text("10 分钟").tag(10)
                        Text("30 分钟").tag(30)
                        Text("1 小时").tag(60)
                    }
                    Picker("复制后自动清除", selection: setting(\.clipboardSeconds)) {
                        Text("30 秒").tag(30)
                        Text("1 分钟").tag(60)
                        Text("2 分钟").tag(120)
                        Text("不清除").tag(0)
                    }
                }
                Section("关于") {
                    Link("安全说明", destination: AppConfig.securityURL)
                    Link("隐私政策", destination: AppConfig.privacyURL)
                    Link("网页版 \(AppConfig.domain)", destination: AppConfig.origin)
                    LabeledContent("版本", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
                }
                Section {
                    Button("退出登录并锁定") { Task { await model.signOut(); dismiss() } }
                    Button("删除账号和所有数据", role: .destructive) { confirmDelete = true }
                } footer: {
                    Text("删除后服务器上的密文和这台设备上的副本都会清除，无法恢复。")
                }
            }
            .ksPage()
            .navigationTitle("设置")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("完成") { dismiss() } } }
            .task { await refresh() }
            .confirmationDialog("永久删除账号和所有 key？需要再确认一次 passkey。", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("删除", role: .destructive) { Task { await model.deleteAccount(); dismiss() } }
            }
            .confirmationDialog("旧的恢复码会立即失效。", isPresented: $confirmNewCode, titleVisibility: .visible) {
                Button("生成新的恢复码") { Task { await model.newRecoveryCode() } }
            }
        .sheet(isPresented: $model.showPaywall) { PaywallView() }
        }
    }

    private func refresh() async { passkeys = await model.listPasskeys() }

    private func setting(_ key: WritableKeyPath<Settings, Int>) -> Binding<Int> {
        Binding(
            get: { model.settings[keyPath: key] },
            set: { v in
                var s = model.settings
                s[keyPath: key] = v
                Task { await model.saveSettings(s) }
            }
        )
    }
}
