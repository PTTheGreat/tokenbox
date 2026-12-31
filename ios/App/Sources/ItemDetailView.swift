import SwiftUI
import TokenBoxCore

struct ItemDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let id: String
    @State private var reveal = false
    @State private var editing = false
    @State private var confirmDelete = false

    var item: Item? { model.items.first { $0.id == id } }

    var body: some View {
        if let item {
            let p = Providers.get(item.provider)
            List {
                Section {
                    HStack(spacing: 14) {
                        ProviderAvatar(provider: p, size: 48)
                        VStack(alignment: .leading) {
                            Text(item.title.isEmpty ? p.name : item.title).font(.title3.bold())
                            Text(p.name).foregroundStyle(.secondary)
                        }
                    }
                    .listRowBackground(Color.clear)
                }
                Section("Key") {
                    HStack {
                        Text(reveal ? item.secret : Providers.fingerprint(item.secret))
                            .font(.system(.body, design: .monospaced))
                            .textSelection(.enabled)
                            .lineLimit(reveal ? nil : 1)
                        Spacer()
                        Button { reveal.toggle() } label: { Image(systemName: reveal ? "eye.slash" : "eye") }
                            .buttonStyle(.borderless).accessibilityLabel(reveal ? "隐藏" : "显示")
                    }
                    Button("复制 key", systemImage: "doc.on.doc") { model.copy(item.secret) }
                    if !p.env.isEmpty {
                        Button("复制为 \(p.env)=…", systemImage: "terminal") { model.copy("\(p.env)=\(item.secret)") }
                    }
                }
                Section {
                    row("用途", item.purpose)
                    row("项目", item.project)
                    row("环境", item.environment.rawValue)
                    row("账号", item.account)
                    row("Base URL", item.baseUrl, copy: true)
                    row("标签", item.tags.joined(separator: "、"))
                    row("签发日期", item.issuedAt ?? "")
                    row("到期日期", item.expiresAt ?? "")
                }
                if !item.fields.isEmpty {
                    Section("其他字段") {
                        ForEach(item.fields) { f in row(f.label, f.secret ? "••••••" : f.value, copyValue: f.value) }
                    }
                }
                if !item.notes.isEmpty {
                    Section("备注") { Text(item.notes).textSelection(.enabled) }
                }
                if !item.history.isEmpty {
                    Section("以前的 key") {
                        ForEach(item.history, id: \.self) { h in
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(Providers.fingerprint(h.secret)).font(.system(.subheadline, design: .monospaced))
                                    Text("替换于 \(ISODate.date(h.replacedAt)?.formatted(date: .abbreviated, time: .shortened) ?? h.replacedAt)")
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Button { model.copy(h.secret) } label: { Image(systemName: "doc.on.doc") }.buttonStyle(.borderless)
                            }
                        }
                    }
                }
                Section {
                    if let c = p.console, let url = URL(string: c) {
                        Button("打开 \(p.name) 的 key 管理页", systemImage: "arrow.up.right.square") { openURL(url) }
                    }
                    Button(item.archived ? "取消归档" : "归档", systemImage: "archivebox") {
                        var i = item
                        i.archived.toggle()
                        Task { _ = await model.save(i) }
                    }
                    Button("删除", systemImage: "trash", role: .destructive) { confirmDelete = true }
                }
            }
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { Task { await model.toggleFavorite(item) } } label: { Image(systemName: item.favorite ? "star.fill" : "star") }
                        .accessibilityLabel(item.favorite ? "取消收藏" : "收藏")
                    Button("编辑") { editing = true }
                }
            }
            .sheet(isPresented: $editing) { ItemEditorView(original: item) }
            .confirmationDialog("删除后所有设备上都会删除。", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("删除", role: .destructive) {
                    Task {
                        await model.delete(item.id)
                        dismiss()
                    }
                }
            }
        } else {
            ContentUnavailableView("已删除", systemImage: "trash")
        }
    }

    @ViewBuilder
    private func row(_ label: String, _ value: String, copy: Bool = false, copyValue: String? = nil) -> some View {
        if !value.isEmpty {
            LabeledContent(label) {
                Text(value).textSelection(.enabled).multilineTextAlignment(.trailing)
            }
            .contextMenu {
                Button("复制", systemImage: "doc.on.doc") { model.copy(copyValue ?? value) }
            }
        }
    }
}
