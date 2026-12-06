import SwiftUI

@main
struct FatigueMapApp: App {
    @StateObject private var model = AppModel()
    @StateObject private var calendar = CalendarStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environmentObject(calendar)
                .onAppear { model.start() }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var model: AppModel
    @State private var showAgePrompt = false

    var body: some View {
        TabView(selection: $model.tab) {
            NowView().tabItem { Label("Now", systemImage: "circle.circle.fill") }.tag(AppTab.now)
            DayView().tabItem { Label("My day", systemImage: "chart.xyaxis.line") }.tag(AppTab.day)
            TeamBoardView().tabItem { Label("Team board", systemImage: "square.grid.3x3.fill") }.tag(AppTab.team)
            CalendarView().tabItem { Label("Calendar", systemImage: "calendar") }.tag(AppTab.calendar)
            SettingsView().tabItem { Label("Settings", systemImage: "gearshape") }.tag(AppTab.settings)
        }
        .onAppear { showAgePrompt = !UserDefaults.standard.bool(forKey: "agePromptSeen") }
        .sheet(isPresented: $showAgePrompt) {
            AgePromptView { UserDefaults.standard.set(true, forKey: "agePromptSeen"); showAgePrompt = false }
                .presentationDetents([.large])
                .interactiveDismissDisabled()
        }
    }
}
