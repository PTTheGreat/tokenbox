import SwiftUI
import TokenBoxCore

struct VaultView: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var filter: Filter = .all
    @State private var adding = false
    @State private var showSettings = false
    @State private var path: [String] = []

    enum Filter: Hashable {
        case all, tag(String), favorites, expiring, archived
    }

    /// Tags by how often they're used, then the special views that have anything in them.
    var chips: [(Filter, String)] {
        var count: [String: Int] = [:]
        for i in model.items where !i.archived { for t in i.tags { count[t, default: 0] += 1 } }
        let tags = count.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }.map { (Filter.tag($0.key), $0.key) }
        var out: [(Filter, String)] = [(.all, "全部")] + tags
        if model.items.contains(where: { $0.favorite && !$0.archived }) { out.append((.favorites, "收藏")) }
        if model.items.contains(where: { !$0.archived && ($0.daysToExpiry() ?? .max) <= 30 }) { out.append((.expiring, "快到期")) }
        if model.items.contains(where: \.archived) { out.append((.archived, "已归档")) }
        return out
    }

    var shown: [Item] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        let picked = model.items.filter { i in
            switch filter {
            case .all: return !i.archived
            case .tag(let t): return !i.archived && i.tags.contains(t)
            case .favorites: return i.favorite && !i.archived
            case .expiring: return !i.archived && (i.daysToExpiry() ?? .max) <= 30
            case .archived: return i.archived
            }
        }
        return Find.byRecent(q.isEmpty ? picked : picked.filter { Find.matches($0, q) }, model.used)
    }

    var body: some View {
        @Bindable var model = model
        NavigationStack(path: $path) {
            List {
                if model.offerPasskeyHere {
                    Section {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("在这台设备上加一个 passkey？").font(.headline)
                            Text("下次就不用再输恢复码，碰一下就能打开。").font(.subheadline).foregroundStyle(Color.ksInk2)
                            Button("添加 passkey") { Task { await model.addPasskeyHere() } }.buttonStyle(PrimaryButtonStyle())
                        }
                    }
                }
                if !model.items.isEmpty {
                    Section {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(chips, id: \.1) { f, label in
                                    Button(label) { filter = f }
                                        .font(.subheadline.weight(filter == f ? .semibold : .regular))
                                        .padding(.horizontal, 14).padding(.vertical, 7)
                                        .foregroundStyle(filter == f ? Color.ksAccent : .ksInk2)
                                        .background(filter == f ? Color.ksAccentSoft : .clear, in: Capsule())
                                        .overlay(Capsule().strokeBorder(filter == f ? Color.clear : .ksLine))
                                }
                            }
                            .padding(.horizontal, 16)
                        }
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets())
                    }
                }
                Section {
                    ForEach(shown) { item in
                        NavigationLink(value: item.id) { ItemRow(item: item) }
                            .listRowBackground(Color.ksSurface)
                            .swipeActions(edge: .trailing) {
                                Button { Task { await model.toggleFavorite(item) } } label: {
                                    Label(item.favorite ? "取消收藏" : "收藏", systemImage: item.favorite ? "star.slash" : "star")
                                }.tint(.ksAccent)
                            }
                    }
                    // A row, not a section footer: a plain list draws footers on the system background.
                    if !model.items.isEmpty {
                        SyncFooter().listRowBackground(Color.clear).listRowSeparator(.hidden)
                    }
                }
            }
            .listStyle(.plain)
            .overlay {
                if model.items.isEmpty {
                    VStack(spacing: 14) {
                        Image("squirrel-empty-paws").resizable().scaledToFit().frame(height: 150).accessibilityHidden(true)
                        Text("还没有 key").font(.title3.weight(.semibold)).foregroundStyle(Color.ksInk)
                        Text("粘贴一个 API key，它会认出是哪家的。在网页或插件里存的，也会同步过来。")
                            .font(.subheadline).foregroundStyle(Color.ksInk2).multilineTextAlignment(.center)
                        Button("收一把 key") { adding = model.canAdd() }.buttonStyle(PrimaryButtonStyle()).frame(maxWidth: 240)
                        // The bottom bar only shows once there are keys; a first key is most often on the clipboard.
                        PasteButton(payloadType: String.self) { strings in
                            if let s = strings.first { model.offer(s) }
                        }
                        .labelStyle(.titleAndIcon).buttonBorderShape(.capsule).tint(.ksAccent)
                    }
                    .padding(32)
                } else if shown.isEmpty {
                    ContentUnavailableView.search(text: query)
                }
            }
            .ksColumn()
            .ksPage()
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "用途、平台、标签或后四位")
            .refreshable { await model.syncNow() }
            .navigationTitle(AppConfig.appName)
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: String.self) { id in ItemDetailView(id: id) }
            .toolbar {
                // One button a side leaves the middle to the name, which fits in full even on an SE.
                ToolbarItem(placement: .topBarLeading) {
                    Button { showSettings = true } label: { Image(systemName: "gearshape") }.accessibilityLabel("设置")
                }
                ToolbarItem(placement: .principal) {
                    HStack(spacing: 6) {
                        Image("logo").resizable().scaledToFit().frame(width: 22, height: 22)
                        Text(AppConfig.appName).font(.headline).foregroundStyle(Color.ksInk)
                    }
                    .fixedSize()
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(.isHeader)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { model.lock() } label: { Image(systemName: "lock") }.accessibilityLabel("锁上")
                }
            }
            // Saving a key is the main thing people do here, so it sits under the thumb, not in the bar.
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if !model.items.isEmpty { AddBar(adding: $adding) }
            }
            .onChange(of: chips.map(\.1)) { _, labels in
                // A tag that no longer exists can't stay selected.
                if case .tag(let t) = filter, !labels.contains(t) { filter = .all }
            }
            .overlay(alignment: .bottom) {
                if let t = model.toast {
                    Text(t).font(.subheadline.weight(.semibold))
                        .padding(.horizontal, 16).padding(.vertical, 10)
                        .foregroundStyle(Color.ksOnPrimary)
                        .background(Color.ksPrimary, in: Capsule())
                        .padding(.bottom, model.items.isEmpty ? 24 : 92)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(.snappy, value: model.toast)
            .sheet(isPresented: $adding) { ItemEditorView(original: nil) }
            .sheet(item: $model.incoming, onDismiss: { model.nextIncoming() }) { inc in
                if inc.keys.count == 1 {
                    ItemEditorView(original: nil, prefill: inc.keys[0])
                } else {
                    ImportKeysView(keys: inc.keys)
                }
            }
            .sheet(isPresented: $showSettings) { SettingsView() }
            .sheet(isPresented: $model.showPaywall) { PaywallView() }
            #if DEBUG
            .task {
                try? await Task.sleep(for: .milliseconds(300))
                switch Demo.screen {
                case "detail": if let first = shown.first { path = [first.id] }
                case "add": adding = true
                case "settings": showSettings = true
                default: break
                }
            }
            #endif
        }
    }
}

/// Paste and Add, side by side at the bottom of the list.
struct AddBar: View {
    @Environment(AppModel.self) private var model
    @Binding var adding: Bool

    var body: some View {
        HStack(spacing: 12) {
            Spacer(minLength: 0)
            // Reads the clipboard only when tapped, with no prompt: copy a key anywhere, tap, done.
            PasteButton(payloadType: String.self) { strings in
                if let s = strings.first { model.offer(s) }
            }
            .labelStyle(.titleAndIcon)
            .buttonBorderShape(.capsule)
            .controlSize(.large)
            .tint(.ksAccent)
            Button { adding = model.canAdd() } label: {
                Label("添加", systemImage: "plus").padding(.horizontal, 4)
            }
            .buttonStyle(.bordered)
            .buttonBorderShape(.capsule)
            .controlSize(.large)
            .tint(.ksInk)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .padding(.bottom, 8)
        .background(.bar)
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
            .background(p.map { Color(hex: $0.color) } ?? Color.ksInk3, in: RoundedRectangle(cornerRadius: size * 0.28, style: .continuous))
            // Black brand tiles (GitHub, Resend, Vercel) would vanish on the dark surface.
            .overlay(RoundedRectangle(cornerRadius: size * 0.28, style: .continuous).strokeBorder(Color.ksLine))
            .accessibilityHidden(true)
    }
}

struct CopyButton: View {
    @Environment(AppModel.self) private var model
    let item: Item

    var body: some View {
        Button { model.copy(item.secret, from: item) } label: {
            Image(systemName: "doc.on.doc").font(.body).foregroundStyle(Color.ksInk2).frame(width: 36, height: 36)
        }
        .buttonStyle(.borderless)
        .accessibilityLabel("复制 \(item.displayTitle)")
    }
}

struct ItemRow: View {
    let item: Item

    var body: some View {
        HStack(spacing: 12) {
            ProviderAvatar(item: item)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text(item.displayTitle).font(.body.weight(.semibold)).foregroundStyle(Color.ksInk).lineLimit(1)
                    if item.favorite { Image(systemName: "star.fill").font(.caption2).foregroundStyle(Color.ksAccent) }
                }
                Text(([item.platformName] + item.tags).filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.subheadline).foregroundStyle(Color.ksInk3).lineLimit(1)
            }
            Spacer(minLength: 8)
            if let d = item.daysToExpiry(), d <= 30 {
                Text(d < 0 ? "已过期" : d == 0 ? "今天到期" : "剩 \(d) 天")
                    .font(.caption2.weight(.medium)).fixedSize()
                    .accessibilityLabel(d < 0 ? "已过期" : "\(d) 天后到期")
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(d < 0 ? Color.ksBadSoft : .ksWarnSoft, in: Capsule())
                    .foregroundStyle(d < 0 ? Color.ksBad : .ksWarn)
            } else {
                Text(String(item.secret.trimmingCharacters(in: .whitespacesAndNewlines).suffix(4)))
                    .font(.key(.subheadline)).foregroundStyle(Color.ksInk3)
                    .accessibilityLabel("后四位 \(String(item.secret.suffix(4)))")
            }
            CopyButton(item: item)
        }
    }
}
