import Foundation
import Testing
@testable import TokenBoxCore

struct PlanTests {
    @Test func limits() {
        let free = Plan(plan: "free", limit: 20)
        #expect(free.allows(19))
        #expect(!free.allows(20))
        #expect(!free.allows(15, adding: 6))
        #expect(Plan(plan: "lifetime", limit: 20).allows(500))
        #expect(Plan.unlimited.allows(10_000))
        #expect(!Plan.unlimited.offered)
        #expect(free.offered)
        #expect(Plan(plan: "free", limit: nil).offered)
        #expect(Plan(plan: "lifetime", limit: nil).offered)
    }
}
