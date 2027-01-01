import SwiftUI
import TokenBoxCore

/// Several keys at once, such as a .env pasted or shared from another app. Each becomes an item
/// named by its variable; what each is for can be written later, the list marks the unnamed ones.
struct ImportKeysView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let keys: [Paste.Key]
    @State private var chosen: Set<Int>
    @State private var tagsText = ""

    init(keys: [Paste.Key]) {
        self.keys = keys
        _chosen = State(initialValue: Set(keys.indices))
    }

    var body: some View {
        @Bindable var model = model
        NavigationStack {
            Form {
                Section {
                    ForEach(Array(keys.enumerated()), id: \.offset) { i, k in
                        Button {
                            if chosen.contains(i) { chosen.remove(i) } else { chosen.insert(i) }
                        } label: {
                            HStack {
                                Image(systemName: chosen.contains(i) ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(chosen.contains(i) ? Color.ksPrimary : Color.ksInk3)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(k.env.isEmpty ? (Providers.get(k.provider)?.name ?? "API key") : k.env).font(.key())
                                    Text(Providers.mask(k.secret)).font(.caption).foregroundStyle(Color.ksInk2)
                                }
                                Spacer()
                                if let p = Providers.get(k.provider) { Text(p.name).font(.caption).foregroundStyle(Color.ksInk2) }
                            }
                        }
                        .tint(.ksInk)
                    }
                } footer: {
                    Text("存好后可以在列表里给每一把写上用途。")
                }
                Section("标签") {
                    TextField("标签，用逗号分开", text: $tagsText)
                }
            }
            .ksPage()
            .navigationTitle("收 \(keys.count) 把 key")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存 \(chosen.count) 把") { Task { await save() } }
                        .disabled(chosen.isEmpty || model.busy)
                }
            }
        .sheet(isPresented: $model.showPaywall) { PaywallView() }
        }
    }

    private func save() async {
        let tags = tagsText.split(whereSeparator: { $0 == "," || $0 == "，" }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        if await model.saveAll(chosen.sorted().map { keys[$0] }, tags: tags) {
            model.flash("收好了 \(chosen.count) 把")
            dismiss()
        }
    }
}
