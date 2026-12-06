import SwiftUI

@main
struct FatigueMapApp: App {
    @StateObject private var model = AppModel()
    @StateObject private var calendar = CalendarStore()
    @StateObject private var chat = ChatAvailability()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environmentObject(calendar)
                .environmentObject(chat)
                .onAppear { model.start() }
                .task { await chat.check(base: model.feedBase) }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var model: AppModel
    @State private var showWelcome = false
    @State private var showBand = false

    var body: some View {
        TabView(selection: $model.tab) {
            ForEach(model.mode.tabs, id: \.self) { tab in
                screen(tab).tabItem { Label(tab.title(in: model.mode), systemImage: tab.symbol) }.tag(tab)
            }
        }
        .tint(Theme.accent)
        .onAppear {
            showWelcome = !UserDefaults.standard.bool(forKey: "agePromptSeen")
            // Launch argument `-openBand YES` shows the Direct band screen (used for the README screenshot).
            showBand = UserDefaults.standard.bool(forKey: "openBand")
        }
        .sheet(isPresented: $showBand) { NavigationStack { BandView(band: model.band) }.environmentObject(model) }
        .sheet(isPresented: $showWelcome) {
            WelcomeView { UserDefaults.standard.set(true, forKey: "agePromptSeen"); showWelcome = false }
                .presentationDetents([.large])
                .interactiveDismissDisabled()
                .tint(Theme.accent)
        }
    }

    @ViewBuilder
    private func screen(_ tab: AppTab) -> some View {
        switch tab {
        case .now: NowView()
        case .day: DayView()
        // Team mode splits the team screens over two tabs; Both keeps them in one.
        case .team: TeamBoardView(part: model.mode == .team ? .overview : .all)
        case .board: TeamBoardView(part: .board)
        case .calendar: CalendarView()
        case .settings: SettingsView()
        }
    }
}

extension AppTab {
    func title(in mode: AppMode) -> String {
        switch self {
        case .now: return "Now"
        case .day: return "My day"
        case .team: return "Team"
        case .board: return "Board"
        case .calendar: return "Calendar"
        case .settings: return "Settings"
        }
    }

    var symbol: String {
        switch self {
        case .now: return "circle.circle.fill"
        case .day: return "chart.xyaxis.line"
        case .team: return "person.3.fill"
        case .board: return "square.grid.3x3.fill"
        case .calendar: return "calendar"
        case .settings: return "gearshape"
        }
    }
}
