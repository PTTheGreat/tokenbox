import SwiftUI
import TokenBoxCore
import UIKit
import UniformTypeIdentifiers

/// "Share → KeySquirrel" from any app: text that looks like a key is sealed into the inbox, and
/// the app asks what it's for the next time it opens. The extension never sees the vault.
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let model = ShareModel { [weak self] in self?.extensionContext?.completeRequest(returningItems: nil) }
        let host = UIHostingController(rootView: ShareView(model: model))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        Task { await model.load(extensionContext?.inputItems as? [NSExtensionItem] ?? []) }
    }
}

@MainActor @Observable
final class ShareModel {
    enum State { case reading, found([Paste.Key], String), nothing, saved, failed(String) }
    var state: State = .reading
    let done: () -> Void
    init(done: @escaping () -> Void) { self.done = done }

    func load(_ items: [NSExtensionItem]) async {
        var texts: [String] = []
        for item in items {
            for p in item.attachments ?? [] where p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                if let s = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String { texts.append(s) }
            }
            if let s = item.attributedContentText?.string { texts.append(s) }
        }
        for t in texts {
            if let paste = Paste.read(t) {
                state = .found(paste.keys, t)
                return
            }
        }
        state = .nothing
    }

    func save(_ text: String) {
        do {
            try Inbox.put(text)
            state = .saved
            Task { try? await Task.sleep(for: .seconds(1.2)); done() }
        } catch Inbox.PutError.appNeverOpened {
            state = .failed("请先打开一次 \(Self.appName)，再来分享。")
        } catch {
            state = .failed("没能收下：\(error.localizedDescription)")
        }
    }

    static let appName = Bundle.main.object(forInfoDictionaryKey: "TBAppName") as? String ?? "KeySquirrel"
}

struct ShareView: View {
    let model: ShareModel

    var body: some View {
        NavigationStack {
            VStack(spacing: 20) {
                switch model.state {
                case .reading:
                    ProgressView()
                case .found(let keys, let text):
                    Image(systemName: "key.horizontal.fill").font(.system(size: 44)).foregroundStyle(.orange)
                    VStack(spacing: 8) {
                        ForEach(Array(keys.prefix(6).enumerated()), id: \.offset) { _, k in
                            HStack {
                                Text(Providers.get(k.provider)?.name ?? (k.env.isEmpty ? "API key" : k.env)).font(.headline)
                                Spacer()
                                Text(Providers.mask(k.secret)).font(.system(.body, design: .monospaced)).foregroundStyle(.secondary)
                            }
                        }
                        if keys.count > 6 { Text("还有 \(keys.count - 6) 个").foregroundStyle(.secondary) }
                    }
                    .padding().background(.thinMaterial, in: RoundedRectangle(cornerRadius: 14))
                    Text("收下后，下次打开 \(ShareModel.appName) 时会请你写一句它是做什么用的，再加密存进保险箱。")
                        .font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    Button { model.save(text) } label: {
                        Text(keys.count == 1 ? "收下这把 key" : "收下这 \(keys.count) 把 key").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent).controlSize(.large)
                case .nothing:
                    Text("这段文字里没有认出 key。").foregroundStyle(.secondary)
                case .saved:
                    Label("收好了", systemImage: "checkmark.circle.fill").font(.title3.weight(.semibold)).foregroundStyle(.green)
                case .failed(let why):
                    Text(why).multilineTextAlignment(.center)
                }
            }
            .padding(24)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .navigationTitle(ShareModel.appName)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("取消") { model.done() } } }
        }
    }
}
