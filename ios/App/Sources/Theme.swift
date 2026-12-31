import SwiftUI

/// KeySquirrel colours, from /keysquirrel/brand/README.md. Each has a light and dark value in
/// Assets.xcassets. Orange belongs to the squirrel and the logo only; actions use green.
extension Color {
    static let ksBg = Color("Bg")
    static let ksSurface = Color("Surface")
    static let ksSunk = Color("Sunk")
    static let ksInk = Color("Ink")
    static let ksInk2 = Color("Ink2")
    static let ksInk3 = Color("Ink3")
    static let ksLine = Color("Line")
    static let ksPrimary = Color("Primary")
    static let ksOnPrimary = Color("OnPrimary")
    static let ksAccent = Color("AccentColor")
    static let ksAccentSoft = Color("AccentSoft")
    static let ksWarn = Color("Warn")
    static let ksWarnSoft = Color("WarnSoft")
    static let ksBad = Color("Bad")
    static let ksBadSoft = Color("BadSoft")
    /// The deep green behind the welcome and lock screens, in both appearances.
    static let ksForest = Color("Forest")
    static let ksForestInk = Color("ForestInk")
    /// The main button on the forest background.
    static let ksMint = Color(hex: "#9FE0C2")
    static let ksOnMint = Color(hex: "#072019")
}

/// Main action: radius 12, full width.
struct PrimaryButtonStyle: ButtonStyle {
    var onForest = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .frame(maxWidth: .infinity, minHeight: 50)
            .foregroundStyle(onForest ? Color.ksOnMint : .ksOnPrimary)
            .background(onForest ? Color.ksMint : .ksPrimary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .opacity(configuration.isPressed ? 0.85 : enabled ? 1 : 0.5)
    }
}

/// Second action on the forest background.
struct QuietButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.medium))
            .frame(maxWidth: .infinity, minHeight: 50)
            .foregroundStyle(.white)
            .background(.white.opacity(configuration.isPressed ? 0.16 : 0.1), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

extension View {
    /// Lists and forms on the page colour rather than system grey.
    func ksPage() -> some View {
        scrollContentBackground(.hidden).background(Color.ksBg)
    }

    /// On iPad, keep content a phone-like column instead of stretching edge to edge.
    func ksColumn(maxWidth: CGFloat = 640, maxHeight: CGFloat = .infinity) -> some View {
        frame(maxWidth: maxWidth, maxHeight: maxHeight).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Keys always in a monospaced face.
extension Font {
    static func key(_ style: Font.TextStyle = .body) -> Font { .system(style, design: .monospaced) }
}
