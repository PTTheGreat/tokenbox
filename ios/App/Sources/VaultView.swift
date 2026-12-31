import SwiftUI
import TokenBoxCore

struct VaultView: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var filter: Filter = .all
    @State private var adding = false
    @State private var showSettings = false

    enum Filter: String, CaseIterable, Identifiable {
        case all = "全部", favorites = "收藏", expiring = "快过期", archived = "已归档"
        var id: String { rawValue }
    }

    var shown: [Item] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        return model.items.filter { i in
            switch filter {
            case .all: if i.archived { return false }
            case .favorites: if !i.favorite || i.archived { return false }
            case .expiring: if i.archived || (i.daysToExpiry() ?? .max) > 30 { return false }
            case .archived: if !i.archived { return false }
            }
            guard !q.isEmpty else { return true }
            let hay = [i.title, i.platformName, i.env, i.account, i.notes, i.url, i.tags.joined(separator: " ")].joined(separator: " ").lowercased()
            return hay.contains(q)
        }
        .sorted { ($0.favorite ? 1 : 0, $0.updatedAt) > ($1.favorite ? 1 : 0, $1.updatedAt) }
    }

    var body: some View {
        NavigationStack {
            List {
                if model.offerPasskeyHere {
                    Section {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("在这台设备上加一个 passkey？").font(.headline)
                            Text("下次就不用再输恢复码，碰一下就能打开。").font(.subheadline).foregroundStyle(.secondary)
                            Button("添加 passkey") { Task { await model.addPasskeyHere() } }.buttonStyle(.borderedProminent)
                        }
                    }
                }
                Section {
                    Picker("筛选", selection: $filter) {
                        ForEach(Filter.allCases) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
                Section {
                    ForEach(shown) { item in
                        NavigationLink(value: item.id) { ItemRow(item: item) }
                            .swipeActions(edge: .leading) {
                                Button { model.copy(item.secret) } label: { Label("复制", systemImage: "doc.on.doc") }.tint(.accentColor)
                            }
                            .swipeActions(edge: .trailing) {
                                Button { Task { await model.toggleFavorite(item) } } label: {
                                    Label(item.favorite ? "取消收藏" : "收藏", systemImage: item.favorite ? "star.slash" : "star")
                                }.tint(.yellow)
                            }
                    }
                } footer: {
                    SyncFooter()
                }
            }
            .overlay {
                if model.items.isEmpty {
                    ContentUnavailableView {
                        Label("还没有 key", systemImage: "key")
                    } description: {
                        Text("粘贴一个 API key，它会认出是哪家的。在网页或插件里存的，也会同步过来。")
                    } actions: {
                        Button("添加第一个") { adding = true }.buttonStyle(.borderedProminent)
                    }
                } else if shown.isEmpty {
                    ContentUnavailableView.search(text: query)
                }
            }
            .searchable(text: $query, prompt: "搜索用途、平台、标签")
            .refreshable { await model.syncNow() }
            .navigationTitle(AppConfig.appName)
            .navigationDestination(for: String.self) { id in ItemDetailView(id: id) }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { showSettings = true } label: { Image(systemName: "gearshape") }.accessibilityLabel("设置")
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { model.lock() } label: { Image(systemName: "lock") }.accessibilityLabel("锁定")
                    Button { adding = true } label: { Image(systemName: "plus") }.accessibilityLabel("添加")
                }
            }
            .sheet(isPresented: $adding) { ItemEditorView(original: nil) }
            .sheet(isPresented: $showSettings) { SettingsView() }
        }
    }
}

struct SyncFooter: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        HStack(spacing: 6) {
            switch model.syncState {
            case .idle, .syncing:
                ProgressView().controlSize(.mini)
                Text("正在同步…")
            case .synced:
                Image(systemName: "checkmark.icloud")
                if let t = model.lastSynced { Text("已同步 · \(t.formatted(date: .omitted, time: .shortened))") } else { Text("已同步") }
            case .offline:
                Image(systemName: "icloud.slash")
                Text(model.pending > 0 ? "离线 · \(model.pending) 处修改等联网后同步" : "离线")
            case .signedOut:
                Image(systemName: "exclamationmark.icloud")
                Button("登录后同步") { Task { await model.reconnect() } }
            case .error:
                Image(systemName: "exclamationmark.triangle")
                Button("同步出错，重试") { Task { await model.syncNow() } }
            }
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
    }
}

struct ProviderAvatar: View {
    let item: Item
    var size: CGFloat = 36

    var body: some View {
        let p = Providers.get(item.provider)
        let name = item.platformName.isEmpty ? "?" : item.platformName
        Text(String(name.prefix(1)).uppercased())
            .font(.system(size: size * 0.45, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(p.map { Color(hex: $0.color) } ?? Color.gray, in: RoundedRectangle(cornerRadius: size * 0.28, style: .continuous))
            .accessibilityHidden(true)
    }
}

struct ItemRow: View {
    let item: Item

    var body: some View {
        HStack(spacing: 12) {
            ProviderAvatar(item: item)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text(item.displayTitle).font(.body.weight(.medium)).lineLimit(1)
                    if item.favorite { Image(systemName: "star.fill").font(.caption2).foregroundStyle(.yellow) }
                }
                Text([item.title.isEmpty ? "" : item.platformName, Providers.mask(item.secret)].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                if !item.tags.isEmpty {
                    Text(item.tags.joined(separator: " · ")).font(.caption).foregroundStyle(.tertiary).lineLimit(1)
                }
            }
            Spacer()
            if let d = item.daysToExpiry(), d <= 30 {
                Text(d < 0 ? "已过期" : "\(d) 天后过期")
                    .font(.caption2.weight(.medium))
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background((d < 0 ? Color.red : .orange).opacity(0.15), in: Capsule())
                    .foregroundStyle(d < 0 ? .red : .orange)
            }
        }
    }
}
