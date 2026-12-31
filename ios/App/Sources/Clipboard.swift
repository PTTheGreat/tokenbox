import UIKit
import UniformTypeIdentifiers

enum Clipboard {
    /// Local only (never reaches other devices through Universal Clipboard) and expires on its own.
    static func copy(_ text: String, seconds: Int) {
        var options: [UIPasteboard.OptionsKey: Any] = [.localOnly: true]
        if seconds > 0 { options[.expirationDate] = Date().addingTimeInterval(TimeInterval(seconds)) }
        UIPasteboard.general.setItems([[UTType.plainText.identifier: text]], options: options)
    }
}
