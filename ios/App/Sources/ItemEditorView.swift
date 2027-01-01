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
    @State private var showMore: Bool

    init(original: Item?, prefill: Paste.Key? = nil) {
        self.original = original
        var i = original ?? Item.blank()
        if original == nil, let k = prefill {
            i.secret = k.secret
            i.provider = k.provider
            i.env = k.env == Providers.get(k.provider)?.env ? "" : k.env
        }
        _item = State(initialValue: i)
        _tagsText = State(initialValue: i.tags.joined(separator: ", "))
        _hasExpiry = State(initialValue: i.expiresAt != nil)
        _showMore = State(initialValue: original != nil)
    }

    var body: some View {
        @Bindable var model = model
        NavigationStack {
            Form {
                Section {
                    TextField("粘贴 key", text: $item.secret, axis: .vertical)
                        .font(.key())
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .lineLimit(1...4)
                        .onChange(of: item.secret) { _, s in detect(s) }
                        .onAppear { if candidates.isEmpty, !item.secret.isEmpty { candidates = Providers.detect(item.secret).providers } }
                    if candidates.count > 1 {
                        Picker("可能是", selection: $item.provider) {
                            ForEach(candidates, id: \.self) { Text(Providers.get($0)?.name ?? $0).tag($0) }
                        }
                    }
                    if original == nil, item.secret.isEmpty {
                        // The system paste button: the clipboard is read only when it's tapped, with no prompt.
                        PasteButton(payloadType: String.self) { strings in
                            guard let s = strings.first?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty else { return }
                            item.secret = s
                        }
                        .buttonBorderShape(.capsule)
                        .tint(.ksAccent)
                    }
                } footer: {
                    if !item.secret.isEmpty { Text(Providers.mask(item.secret)) }
                }
                Section {
                    TextField("比如“博客自动摘要”", text: $item.title, axis: .vertical)
                } header: {
                    Text("它用来做什么？")
                } footer: {
                    Text("写清楚用途，半年后还找得到。")
                }
                Section {
                    TextField("标签，用逗号分开", text: $tagsText)
                    HStack {
                        ForEach(["工作", "个人"], id: \.self) { t in
                            Button(t) { addTag(t) }.buttonStyle(.bordered).controlSize(.small).tint(.ksAccent)
                        }
                    }
                } header: {
                    Text("标签")
                }
                Section {
                    DisclosureGroup("更多", isExpanded: $showMore) {
                        Picker("平台", selection: $item.provider) {
                            Text("其他").tag("")
                            ForEach(Providers.all) { Text($0.name).tag($0.id) }
                        }
                        if item.provider.isEmpty {
                            TextField("平台名称", text: $item.service)
                        }
                        TextField("变量名（默认 \(defaultEnv)）", text: $item.env)
                            .textInputAutocapitalization(.characters).autocorrectionDisabled()
                            .font(.key())
                        TextField("账号或邮箱", text: $item.account).textInputAutocapitalization(.never)
                        TextField("创建它的网页", text: $item.url).textInputAutocapitalization(.never).keyboardType(.URL)
                        TextField("Base URL", text: $item.baseUrl).textInputAutocapitalization(.never).keyboardType(.URL)
                    }
                }
                if showMore {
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
            }
            .ksPage()
            .navigationTitle(original == nil ? "收一把 key" : "编辑")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { Task { await save() } }
                        .disabled(item.secret.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.busy)
                }
            }
            .interactiveDismissDisabled(item != (original ?? item) || (original == nil && !item.secret.isEmpty))
        .sheet(isPresented: $model.showPaywall) { PaywallView() }
        }
    }

    private func day(_ key: WritableKeyPath<Item, String?>) -> Binding<Date> {
        Binding(
            get: { item[keyPath: key].flatMap { DayFormat.date($0) } ?? Date() },
            set: { item[keyPath: key] = DayFormat.string($0) }
        )
    }

    /// What the variable is called if left blank.
    private var defaultEnv: String {
        var probe = item
        probe.env = ""
        return probe.variables[0].name
    }

    private func addTag(_ t: String) {
        var tags = tagsText.split(whereSeparator: { $0 == "," || $0 == "，" }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        if !tags.contains(t) { tags.append(t) }
        tagsText = tags.joined(separator: ", ")
    }

    private func detect(_ secret: String) {
        let d = Providers.detect(secret)
        candidates = d.providers
        guard original == nil, let first = d.providers.first else { return }
        if !d.providers.contains(item.provider) { item.provider = first }
    }

    private func save() async {
        var i = item
        i.secret = i.secret.trimmingCharacters(in: .whitespacesAndNewlines)
        i.tags = tagsText.split(whereSeparator: { $0 == "," || $0 == "，" }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        if !hasExpiry { i.expiresAt = nil } else if i.expiresAt == nil { i.expiresAt = DayFormat.string(Date()) }
        if !i.provider.isEmpty { i.service = "" }
        if await model.save(i) != nil {
            if original == nil { model.flash("收好了") }
            dismiss()
        }
    }
}
