import SwiftUI
import TokenBoxCore

/// Shown when the free plan is full, and from Settings. Nothing already saved is ever held back.
struct PaywallView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    Image("squirrel").resizable().scaledToFit().frame(height: 120).accessibilityHidden(true)
                    Text("终身版").font(.largeTitle.bold()).foregroundStyle(Color.ksInk)
                    if let limit = model.plan.limit, !model.plan.isPaid {
                        Text("免费版最多存 \(limit) 把 key，你已经存了 \(model.items.count) 把。")
                            .foregroundStyle(Color.ksInk2).multilineTextAlignment(.center)
                    }
                    VStack(alignment: .leading, spacing: 12) {
                        Label("不限数量", systemImage: "infinity")
                        Label("一次买断，以后的新功能也包含", systemImage: "checkmark.seal")
                        Label("网页、浏览器插件和手机都解锁", systemImage: "laptopcomputer.and.iphone")
                        Label("已经存的 key 永远能看、能复制，不付费也一样", systemImage: "lock.open")
                    }
                    .foregroundStyle(Color.ksInk)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(18)
                    .background(Color.ksSurface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))

                    Button {
                        Task { await model.buyLifetime() }
                    } label: {
                        Text(model.store.product.map { "\($0.displayPrice) 解锁终身版" } ?? "解锁终身版").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(model.busy)

                    Button("恢复购买") { Task { await model.restorePurchases() } }
                        .buttonStyle(QuietButtonStyle())
                        .disabled(model.busy)
                }
                .padding(24)
                .ksColumn(maxWidth: 480)
            }
            .ksPage()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("以后再说") { dismiss() } } }
            .task { await model.store.load() }
            .onChange(of: model.plan.isPaid) { _, paid in if paid { dismiss() } }
        }
    }
}
