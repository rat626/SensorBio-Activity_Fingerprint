import SwiftUI
import UIKit

/// The website's palette (web/app/globals.css :root). The website has a light theme only,
/// so the dark values here are this app's own, chosen to keep the same hues.
enum Theme {
    private static func dyn(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }
    /// Page background (--bg).
    static let bg = dyn(0xf4f3ee, 0x0e121c)
    /// Card background (--surface).
    static let surface = dyn(0xffffff, 0x181e2d)
    /// Text (--ink).
    static let ink = dyn(0x131a2b, 0xeef0f6)
    /// Secondary text (--muted).
    static let muted = dyn(0x5a6272, 0xa3aab9)
    /// Hairlines (--line).
    static let line = dyn(0xe2e1da, 0x2a3146)
    /// Brand violet (--accent). Lighter in the dark so it keeps its contrast.
    static let accent = dyn(0x5b4bd6, 0x9d92f5)
    /// Tinted panels (--accent-soft).
    static let accentSoft = dyn(0xefedfc, 0x25234a)
    /// Quiet panels inside a card (--soft).
    static let soft = dyn(0xf5f5f1, 0x212839)
    /// Empty cells and bar tracks.
    static let track = dyn(0xe3e5ea, 0x2f3750)
    static let radius: CGFloat = 16
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
    }
}

/// Lays children out in rows, wrapping when a row is full. Used for legends, so large text
/// wraps instead of shrinking or clipping.
struct FlowLayout: Layout {
    var spacing: CGFloat = 10
    var lineSpacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(width: proposal.width ?? .infinity, subviews: subviews)
        return CGSize(width: proposal.width ?? rows.width, height: rows.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let rows = arrange(width: bounds.width, subviews: subviews)
        for (i, p) in rows.points.enumerated() {
            subviews[i].place(at: CGPoint(x: bounds.minX + p.x, y: bounds.minY + p.y), proposal: ProposedViewSize(width: bounds.width, height: nil))
        }
    }

    private func arrange(width: CGFloat, subviews: Subviews) -> (points: [CGPoint], width: CGFloat, height: CGFloat) {
        var points: [CGPoint] = []
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, maxX: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if x > 0, x + s.width > width { x = 0; y += rowHeight + lineSpacing; rowHeight = 0 }
            points.append(CGPoint(x: x, y: y))
            x += s.width + spacing
            rowHeight = max(rowHeight, s.height)
            maxX = max(maxX, x - spacing)
        }
        return (points, maxX, y + rowHeight)
    }
}

extension View {
    /// A Form or List on the app's page background with card-coloured rows.
    func themedForm() -> some View {
        scrollContentBackground(.hidden).background(Theme.bg)
    }
}
