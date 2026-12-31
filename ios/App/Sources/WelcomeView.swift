import SwiftUI

struct AppMark: View {
    var size: CGFloat = 72
    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.265, style: .continuous).fill(Color(hex: "#0b0d10"))
            Circle().fill(Color.accentColor).frame(width: size * 0.34).offset(y: -size * 0.1)
            UnevenRoundedRectangle(bottomLeadingRadius: size * 0.094, bottomTrailingRadius: size * 0.094)
                .fill(.white).frame(width: size * 0.53, height: size * 0.3).offset(y: size * 0.125)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

struct WelcomeView: View {
    @Environment(AppModel.self) private var model
    @State private var showRecover = false

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 20) {
                Spacer()
                AppMark()
                Text("只显示一次的 key，\n存进来就不会丢。").font(.largeTitle.bold())
                Text("\(AppConfig.appName) 专门保管 API key 和 token。粘贴就认得出是哪家的，记下它用在哪，在网页、浏览器插件和手机上都能打开。")
                    .foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 10) {
                    Label("用面容或指纹打开，不用邮箱，也没有主密码", systemImage: "faceid")
                    Label("在手机上加密后才上传，服务器只有密文", systemImage: "lock.shield")
                    Label("断网也能打开，联网后自动同步", systemImage: "arrow.triangle.2.circlepath")
                }
                .font(.subheadline)
                Spacer()
                Button {
                    Task { await model.create() }
                } label: {
                    Text("用 passkey 创建保险箱").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent).controlSize(.large)
                Button {
                    Task { await model.unlock() }
                } label: {
                    Text("我已经在网页或电脑上用过").frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered).controlSize(.large)
                Button("用恢复码打开") { showRecover = true }
                    .frame(maxWidth: .infinity)
            }
            .padding(24)
            .disabled(model.busy)
            .navigationDestination(isPresented: $showRecover) { RecoverView() }
        }
    }
}

struct LockView: View {
    @Environment(AppModel.self) private var model
    @State private var showRecover = false
    @State private var confirmForget = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 18) {
                Spacer()
                AppMark(size: 88)
                Text(AppConfig.appName).font(.title.bold())
                Text("用你的 passkey 打开").foregroundStyle(.secondary)
                Spacer()
                Button {
                    Task { await model.unlock() }
                } label: {
                    Label(model.busy ? "等你确认…" : "解锁", systemImage: "faceid").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent).controlSize(.large)
                .disabled(model.busy)
                Button("改用恢复码") { showRecover = true }
                Button("打开另一个保险箱", role: .destructive) { confirmForget = true }
                    .font(.footnote)
            }
            .padding(24)
            .navigationDestination(isPresented: $showRecover) { RecoverView() }
            .confirmationDialog("这台设备上的加密副本会被移除。还没同步的修改会丢失。", isPresented: $confirmForget, titleVisibility: .visible) {
                Button("移除并继续", role: .destructive) { Task { await model.forgetThisPhone(force: true) } }
            }
        }
    }
}

struct RecoverView: View {
    @Environment(AppModel.self) private var model
    @State private var code = ""

    var body: some View {
        Form {
            Section {
                TextField("XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX", text: $code, axis: .vertical)
                    .font(.system(.body, design: .monospaced))
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .lineLimit(2...3)
            } footer: {
                Text("32 个字符，大小写和横线都不用管。")
            }
            Button("打开") { Task { _ = await model.recover(code: code) } }
                .disabled(code.filter(\.isLetter).count + code.filter(\.isNumber).count < 32 || model.busy)
        }
        .navigationTitle("用恢复码打开")
    }
}

struct RecoveryCodeSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let code: String
    @State private var saved = false

    var kit: String {
        "\(AppConfig.appName) 恢复码\n\n\(code)\n\n怎么用：打开 \(AppConfig.origin.absoluteString) 或 \(AppConfig.appName) App，选择“用恢复码打开”，输入上面这串字符。\n\n谁拿到它都能打开你的保险箱。请打印出来，或者放进另一个密码管理器，不要存在聊天记录里。\n"
    }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 18) {
                Text("丢了所有设备时，只有它能打开保险箱。我们没有副本，也没法帮你重置。").foregroundStyle(.secondary)
                Text(code)
                    .font(.system(.title3, design: .monospaced).weight(.semibold))
                    .textSelection(.enabled)
                    .padding()
                    .frame(maxWidth: .infinity)
                    .background(.quaternary, in: RoundedRectangle(cornerRadius: 12))
                HStack {
                    Button("复制", systemImage: "doc.on.doc") { Clipboard.copy(code, seconds: 120) }
                    Spacer()
                    ShareLink(item: kit) { Label("存到别处", systemImage: "square.and.arrow.up") }
                }
                Toggle("我已经把它存在安全的地方", isOn: $saved)
                Spacer()
                Button {
                    dismiss()
                } label: {
                    Text("进入保险箱").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent).controlSize(.large)
                .disabled(!saved)
            }
            .padding(24)
            .navigationTitle("保存你的恢复码")
            .interactiveDismissDisabled(!saved)
        }
    }
}

extension Color {
    init(hex: String) {
        let v = UInt64(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? 0
        self.init(red: Double((v >> 16) & 255) / 255, green: Double((v >> 8) & 255) / 255, blue: Double(v & 255) / 255)
    }
}
