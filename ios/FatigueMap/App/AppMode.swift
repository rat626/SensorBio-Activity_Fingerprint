import Foundation

/// How the app is used. Chosen on first launch, changed in Settings, kept on this phone
/// only (UserDefaults key `fm_mode`). The names and sentences match the website's.
enum AppMode: String, CaseIterable, Identifiable {
    case personal, team, both

    static let defaultsKey = "fm_mode"
    static let question = "How do you want to use Fatigue Map?"
    static let changeNote = "You can change this at any time."

    var id: String { rawValue }

    var title: String {
        switch self {
        case .personal: return "Personal"
        case .team: return "Team"
        case .both: return "Both"
        }
    }

    var detail: String {
        switch self {
        case .personal: return "Just me. My states, my calendar and my questions. No team pages."
        case .team: return "The people I look after. The team board and who is heading for a tired stretch."
        case .both: return "Everything. My own map and my teams."
        }
    }

    var symbol: String {
        switch self {
        case .personal: return "person.fill"
        case .team: return "person.3.fill"
        case .both: return "square.grid.2x2.fill"
        }
    }

    /// The wearer's own screens: Now, My day, Calendar, Ask about my day.
    var hasPersonal: Bool { self != .team }
    /// The team screens.
    var hasTeam: Bool { self != .personal }

    /// The tabs shown, in order. Team mode leads with the team overview and gives the
    /// hour-by-hour board its own tab; Both keeps the two together in one Team tab.
    var tabs: [AppTab] {
        switch self {
        case .personal: return [.now, .day, .calendar, .settings]
        case .team: return [.team, .board, .settings]
        case .both: return [.now, .day, .team, .calendar, .settings]
        }
    }

    /// The tab to show for a wanted tab: itself when this mode has it, else the first tab.
    func resolve(_ tab: AppTab) -> AppTab { tabs.contains(tab) ? tab : tabs[0] }
}
