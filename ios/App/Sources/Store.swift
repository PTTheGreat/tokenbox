import StoreKit

/// The one thing for sale: the lifetime unlock, a non-consumable. The server decides what it
/// unlocks (GET /api/plan); this only buys it and hands Apple's signed transaction over.
@MainActor @Observable
final class Store {
    static let productId = "\(Bundle.main.bundleIdentifier ?? "dev.keysquirrel.app").lifetime"
    private(set) var product: Product?
    @ObservationIgnored private var updates: Task<Void, Never>?

    enum StoreError: Error { case unavailable, unverified, pending }

    func load() async {
        if product == nil { product = try? await Product.products(for: [Self.productId]).first }
    }

    /// Purchases finished elsewhere (Ask to Buy, another device, a refund reversal).
    func listen(_ deliver: @escaping @MainActor (VerificationResult<Transaction>) async -> Void) {
        guard updates == nil else { return }
        updates = Task { for await u in Transaction.updates { await deliver(u) } }
    }

    /// The signed transaction for the server, or nil if the person cancelled.
    func buy() async throws -> VerificationResult<Transaction>? {
        await load()
        guard let product else { throw StoreError.unavailable }
        switch try await product.purchase() {
        case .success(let v): return v
        case .userCancelled: return nil
        case .pending: throw StoreError.pending
        @unknown default: return nil
        }
    }

    /// What this Apple account already bought, after asking the App Store to catch up.
    func restore() async -> [VerificationResult<Transaction>] {
        try? await AppStore.sync()
        var out: [VerificationResult<Transaction>] = []
        for await e in Transaction.currentEntitlements {
            if case .verified(let t) = e, t.productID == Self.productId, t.revocationDate == nil { out.append(e) }
        }
        return out
    }
}
