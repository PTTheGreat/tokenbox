import SwiftUI

struct WelcomeView: View {
    @Environment(AppModel.self) private var model
    @State private var showRecover = false

    var body: some View {
        NavigationStack {
            ZStack {
                Color.ksForest.ignoresSafeArea()
                VStack(alignment: .leading, spacing: 18) {
                    Image("wordmark").renderingMode(.template).resizable().scaledToFit().frame(height: 26)
                        .foregroundStyle(.white).accessibilityLabel(AppConfig.appName)
                    Spacer()
                    Image("squirrel").resizable().scaledToFit().frame(maxHeight: 220).frame(maxWidth: .infinity)
                        .accessibilityHidden(true)
                    Spacer()
                    Text("只显示一次的 key，\n收进来就不会丢。").font(.largeTitle.weight(.semibold)).foregroundStyle(.white)
                    Text("粘贴就认得出是哪家的，记下它用来做什么。在网页、浏览器插件和手机上都能打开，服务器只存密文。")
                        .foregroundStyle(Color.ksForestInk)
                    Button(model.busy ? "等你确认…" : "用 passkey 创建保险箱") { Task { await model.create() } }
                        .buttonStyle(PrimaryButtonStyle(onForest: true))
                    Button("我在网页或电脑上用过") { Task { await model.unlock() } }
                        .buttonStyle(QuietButtonStyle())
                    Button("用恢复码打开") { showRecover = true }
                        .font(.subheadline).foregroundStyle(Color.ksForestInk).frame(maxWidth: .infinity)
                }
                .padding(24)
                .ksColumn(maxWidth: 560, maxHeight: 900)
                .disabled(model.busy)
            }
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
            ZStack {
                Color.ksForest.ignoresSafeArea()
                VStack(spacing: 22) {
                    Spacer()
                    // No "locked" text: the sleeping squirrel says it.
                    Image("squirrel-asleep-on-forest").resizable().scaledToFit().frame(maxWidth: 260, maxHeight: 200)
                        .accessibilityLabel("保险箱已锁上")
                    Image("wordmark").renderingMode(.template).resizable().scaledToFit().frame(height: 28)
                        .foregroundStyle(.white).accessibilityLabel(AppConfig.appName)
                    Button { Task { await model.unlock() } } label: {
                        Label(model.busy ? "等你确认…" : "打开", systemImage: "faceid")
                    }
                    .buttonStyle(PrimaryButtonStyle(onForest: true))
                    .disabled(model.busy)
                    .padding(.top, 8)
                    Spacer()
                    HStack(spacing: 28) {
                        Button("改用恢复码") { showRecover = true }
                        Button("打开另一个保险箱") { confirmForget = true }
                    }
                    .font(.subheadline)
                    .foregroundStyle(Color.ksForestInk)
                }
                .padding(24)
                .ksColumn(maxWidth: 560, maxHeight: 900)
            }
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
                    .font(.key())
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .lineLimit(2...3)
            } footer: {
                Text("32 个字符，大小写和横线都不用管。")
            }
            Button("打开") { Task { _ = await model.recover(code: code) } }
                .disabled(code.filter(\.isLetter).count + code.filter(\.isNumber).count < 32 || model.busy)
        }
        .ksPage()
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
                    .font(.key(.title3).weight(.semibold))
                    .textSelection(.enabled)
                    .padding()
                    .frame(maxWidth: .infinity)
                    .background(Color.ksSunk, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                HStack {
                    Button("复制", systemImage: "doc.on.doc") { Clipboard.copy(code, seconds: 120) }
                    Spacer()
                    ShareLink(item: kit) { Label("存到别处", systemImage: "square.and.arrow.up") }
                }
                Toggle("我已经把它存在安全的地方", isOn: $saved)
                Spacer()
                Button("进入保险箱") { dismiss() }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!saved)
            }
            .padding(24)
            .background(Color.ksBg)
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
