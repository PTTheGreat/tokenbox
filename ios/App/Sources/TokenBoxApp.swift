import SwiftUI

@main
struct TokenBoxApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .task { await model.start() }
                // Keys never show in the app switcher.
                .overlay { if scenePhase != .active && model.phase == .unlocked { PrivacyCover() } }
                .onChange(of: scenePhase) { _, p in model.scenePhaseChanged(p) }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        Group {
            switch model.phase {
            case .starting: Color(.systemBackground)
            case .welcome: WelcomeView()
            case .locked: LockView()
            case .unlocked: VaultView()
            }
        }
        .animation(.default, value: model.phase)
        .sheet(item: Binding(get: { model.recoveryCodeToShow.map(CodeBox.init) }, set: { model.recoveryCodeToShow = $0?.code })) { box in
            RecoveryCodeSheet(code: box.code)
        }
        .alert("提示", isPresented: Binding(get: { model.message != nil }, set: { if !$0 { model.message = nil } })) {
            Button("好") { model.message = nil }
        } message: {
            Text(model.message ?? "")
        }
    }
}

struct CodeBox: Identifiable {
    var code: String
    var id: String { code }
}

struct PrivacyCover: View {
    var body: some View {
        ZStack {
            Rectangle().fill(.regularMaterial).ignoresSafeArea()
            Image(systemName: "lock.fill").font(.system(size: 44)).foregroundStyle(.secondary)
        }
    }
}
