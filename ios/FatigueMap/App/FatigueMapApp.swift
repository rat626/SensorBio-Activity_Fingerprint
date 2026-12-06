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
    @State private var showAgePrompt = false
    @State private var showBand = false

    var body: some View {
        TabView(selection: $model.tab) {
            NowView().tabItem { Label("Now", systemImage: "circle.circle.fill") }.tag(AppTab.now)
            DayView().tabItem { Label("My day", systemImage: "chart.xyaxis.line") }.tag(AppTab.day)
            TeamBoardView().tabItem { Label("Team board", systemImage: "square.grid.3x3.fill") }.tag(AppTab.team)
            CalendarView().tabItem { Label("Calendar", systemImage: "calendar") }.tag(AppTab.calendar)
            SettingsView().tabItem { Label("Settings", systemImage: "gearshape") }.tag(AppTab.settings)
        }
        .onAppear {
            showAgePrompt = !UserDefaults.standard.bool(forKey: "agePromptSeen")
            // Launch argument `-openBand YES` shows the Direct band screen (used for the README screenshot).
            showBand = UserDefaults.standard.bool(forKey: "openBand")
        }
        .sheet(isPresented: $showBand) { NavigationStack { BandView(band: model.band) }.environmentObject(model) }
        .sheet(isPresented: $showAgePrompt) {
            AgePromptView { UserDefaults.standard.set(true, forKey: "agePromptSeen"); showAgePrompt = false }
                .presentationDetents([.large])
                .interactiveDismissDisabled()
        }
    }
}
