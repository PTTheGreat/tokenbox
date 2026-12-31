import SwiftUI
import TokenBoxCore

struct ItemEditorView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let original: Item?
    @State private var item: Item
    @State private var tagsText: String
    @State private var candidates: [String] = []
    @State private var hasExpiry: Bool

    init(original: Item?) {
        self.original = original
        let i = original ?? Item.blank()
        _item = State(initialValue: i)
        _tagsText = State(initialValue: i.tags.joined(separator: ", "))
        _hasExpiry = State(initialValue: i.expiresAt != nil)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("粘贴 key", text: $item.secret, axis: .vertical)
                        .font(.system(.body, design: .monospaced))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .lineLimit(1...4)
                        .onChange(of: item.secret) { _, s in detect(s) }
                    if candidates.count > 1 {
                        Picker("可能是", selection: $item.provider) {
                            ForEach(candidates, id: \.self) { Text(Providers.get($0).name).tag($0) }
                        }
                    }
                    if original == nil, let paste = UIPasteboard.general.string, item.secret.isEmpty, paste.count < 400 {
                        Button("从剪贴板粘贴", systemImage: "doc.on.clipboard") { item.secret = paste.trimmingCharacters(in: .whitespacesAndNewlines) }
                    }
                } footer: {
                    if !item.secret.isEmpty { Text(Providers.fingerprint(item.secret)) }
                }
                Section {
                    TextField("名称", text: $item.title)
                    Picker("服务", selection: $item.provider) {
                        ForEach(Providers.all) { Text($0.name).tag($0.id) }
                    }
                    TextField("用途：它用在哪里", text: $item.purpose, axis: .vertical)
                } footer: {
                    Text("记下用途，半年后还找得到。")
                }
                Section {
                    TextField("项目", text: $item.project)
                    Picker("环境", selection: $item.environment) {
                        Text("不区分").tag(TokenBoxCore.Environment.none)
                        Text("dev").tag(TokenBoxCore.Environment.dev)
                        Text("staging").tag(TokenBoxCore.Environment.staging)
                        Text("prod").tag(TokenBoxCore.Environment.prod)
                    }
                    TextField("账号或邮箱", text: $item.account).textInputAutocapitalization(.never)
                    TextField("Base URL", text: $item.baseUrl).textInputAutocapitalization(.never).keyboardType(.URL)
                    TextField("标签，用逗号分开", text: $tagsText)
                }
                Section {
                    DatePicker("签发日期", selection: day(\.issuedAt), displayedComponents: .date)
                    Toggle("有到期日期", isOn: $hasExpiry)
                    if hasExpiry {
                        DatePicker("到期日期", selection: day(\.expiresAt), displayedComponents: .date)
                    }
                }
                Section("其他字段") {
                    ForEach($item.fields) { $f in
                        VStack {
                            TextField("名称", text: $f.label)
                            TextField("值", text: $f.value).textInputAutocapitalization(.never)
                            Toggle("敏感", isOn: $f.secret)
                        }
                    }
                    .onDelete { item.fields.remove(atOffsets: $0) }
                    Button("添加字段", systemImage: "plus") { item.fields.append(ExtraField()) }
                }
                Section("备注") {
                    TextField("备注", text: $item.notes, axis: .vertical).lineLimit(3...8)
                }
            }
            .navigationTitle(original == nil ? "添加 key" : "编辑")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { Task { await save() } }
                        .disabled(item.secret.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.busy)
                }
            }
            .interactiveDismissDisabled(item != (original ?? item) || (original == nil && !item.secret.isEmpty))
        }
    }

    private func day(_ key: WritableKeyPath<Item, String?>) -> Binding<Date> {
        Binding(
            get: { item[keyPath: key].flatMap { DayFormat.date($0) } ?? Date() },
            set: { item[keyPath: key] = DayFormat.string($0) }
        )
    }

    private func detect(_ secret: String) {
        let d = Providers.detect(secret)
        candidates = d.providers
        guard original == nil, let first = d.providers.first else { return }
        if !d.providers.contains(item.provider) { item.provider = first }
        if item.title.isEmpty || Providers.all.contains(where: { $0.name == item.title }) {
            item.title = Providers.get(item.provider).name
        }
    }

    private func save() async {
        var i = item
        i.secret = i.secret.trimmingCharacters(in: .whitespacesAndNewlines)
        i.tags = tagsText.split(whereSeparator: { $0 == "," || $0 == "，" }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        if !hasExpiry { i.expiresAt = nil } else if i.expiresAt == nil { i.expiresAt = DayFormat.string(Date()) }
        if i.title.isEmpty { i.title = Providers.get(i.provider).name }
        if await model.save(i) != nil { dismiss() }
    }
}
