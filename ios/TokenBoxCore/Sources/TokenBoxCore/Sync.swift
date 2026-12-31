import Foundation

struct PushBody: Encodable, Sendable { var records: [WireRecord] }

/// Send what changed here, fetch what changed elsewhere, merge, repeat until both sides agree.
/// A port of syncOnce in src/core/sync.ts.
public func syncOnce(api: any ServerAPI, cache: any VaultCache, vault: Vault) async throws {
    for _ in 0..<5 {
        let outbox = try await vault.outbox()
        for start in stride(from: 0, to: outbox.count, by: Limits.pushBatch) {
            let batch = Array(outbox[start..<min(start + Limits.pushBatch, outbox.count)])
            let res: PushResponse = try await api.call(.POST, "/sync", PushBody(records: batch.map(\.wire)))
            let accepted = Set(res.accepted)
            try await vault.markSynced(batch.filter { accepted.contains($0.id) })
            try await vault.applyRemote(res.conflicts)
        }
        var more = true
        while more {
            guard let meta = try await cache.readMeta() else { return }
            let page: PullResponse = try await api.call(.GET, "/sync?since=\(meta.seq)")
            try await vault.applyRemote(page.records)
            // Re-read: other code may have written meta while the request was out.
            guard var now = try await cache.readMeta(), await !vault.locked else { return }
            if page.seq > now.seq {
                now.seq = page.seq
                try await cache.writeMeta(now)
            }
            more = page.more
        }
        if await vault.pending == 0 { return }
    }
}
