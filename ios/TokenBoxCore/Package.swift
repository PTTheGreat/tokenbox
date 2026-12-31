// swift-tools-version: 6.0
import PackageDescription

/// Everything in the app that isn't UI: encryption, the vault, sync and the server API.
/// Builds and tests on Linux too (with swift-crypto standing in for CryptoKit), so it runs in CI.
let package = Package(
    name: "TokenBoxCore",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [.library(name: "TokenBoxCore", targets: ["TokenBoxCore"])],
    dependencies: [
        .package(url: "https://github.com/apple/swift-crypto.git", "3.0.0"..<"5.0.0"),
    ],
    targets: [
        .target(
            name: "TokenBoxCore",
            dependencies: [.product(name: "Crypto", package: "swift-crypto", condition: .when(platforms: [.linux]))],
            resources: [.process("Resources")]
        ),
        .testTarget(
            name: "TokenBoxCoreTests",
            dependencies: ["TokenBoxCore"],
            resources: [.copy("Resources")]
        ),
    ]
)
