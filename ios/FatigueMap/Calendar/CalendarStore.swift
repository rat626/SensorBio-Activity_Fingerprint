import EventKit
import Foundation

/// Reads Apple Calendar through EventKit. Read only: this type has no code that saves,
/// changes or removes an event (apart from the simulator-only test seeding at the bottom,
/// which is compiled out of every device build).
@MainActor
final class CalendarStore: ObservableObject {
    enum Access: Equatable { case notAsked, granted, denied }

    private let store = EKEventStore()
    @Published private(set) var access: Access = .notAsked
    @Published private(set) var events: [CalEvent] = []
    /// The phone's event calendars, for the "Calendars" choice in Settings.
    @Published private(set) var calendars: [CalendarChoice] = []
    /// Identifiers of the calendars to read; nil = every calendar (the default).
    @Published private(set) var selectedIDs: Set<String>?

    struct CalendarChoice: Identifiable, Equatable {
        let id: String
        let title: String
        let source: String
    }

    static let selectionKey = "fm_calendar_ids"

    init() {
        access = Self.currentAccess()
        if let saved = UserDefaults.standard.array(forKey: Self.selectionKey) as? [String] { selectedIDs = Set(saved) }
    }

    /// Lists the phone's event calendars.
    func refreshCalendars() {
        guard access == .granted else { calendars = []; return }
        calendars = store.calendars(for: .event)
            .map { CalendarChoice(id: $0.calendarIdentifier, title: $0.title, source: $0.source?.title ?? "") }
            .sorted { ($0.source, $0.title) < ($1.source, $1.title) }
    }

    func isOn(_ id: String) -> Bool { selectedIDs?.contains(id) ?? true }

    /// Turns one calendar on or off and reloads the events.
    func set(_ id: String, on: Bool, reloadFrom day: Date) {
        selectedIDs = Self.toggled(selectedIDs, id: id, on: on, all: calendars.map(\.id))
        if let ids = selectedIDs { UserDefaults.standard.set(Array(ids), forKey: Self.selectionKey) }
        else { UserDefaults.standard.removeObject(forKey: Self.selectionKey) }
        load(from: day)
    }

    /// The new selection after one switch. Back to nil (all, including calendars added later) once every calendar is on.
    nonisolated static func toggled(_ current: Set<String>?, id: String, on: Bool, all: [String]) -> Set<String>? {
        var ids = current ?? Set(all)
        if on { ids.insert(id) } else { ids.remove(id) }
        return Set(all).isSubset(of: ids) ? nil : ids
    }

    static func currentAccess() -> Access {
        switch EKEventStore.authorizationStatus(for: .event) {
        case .fullAccess: return .granted
        case .notDetermined: return .notAsked
        default: return .denied
        }
    }

    func requestAccess() async {
        let ok = (try? await store.requestFullAccessToEvents()) ?? false
        access = ok ? .granted : Self.currentAccess()
    }

    /// Timed events from the start of `day` for two days. All-day events are left out.
    func load(from day: Date) {
        guard access == .granted else { events = []; return }
        let start = Calendar.current.startOfDay(for: day)
        let end = start.addingTimeInterval(48 * 3600)
        var chosen: [EKCalendar]? = nil
        if let ids = selectedIDs {
            chosen = store.calendars(for: .event).filter { ids.contains($0.calendarIdentifier) }
            // EventKit reads every calendar when given an empty list, so no calendar chosen means no events.
            if chosen?.isEmpty ?? true { events = []; return }
        }
        let found = store.events(matching: store.predicateForEvents(withStart: start, end: end, calendars: chosen))
        events = found.filter { !$0.isAllDay && $0.status != .canceled }.map {
            CalEvent(id: ($0.eventIdentifier ?? UUID().uuidString) + "@\($0.startDate.timeIntervalSince1970)",
                     title: ($0.title ?? "").isEmpty ? "Event" : $0.title, start: $0.startDate, end: $0.endDate, calendarName: $0.calendar?.title)
        }.sorted { $0.start < $1.start }
    }

    /// Invented events shown with Sample data, so the screen can be tried without a calendar.
    static func sampleEvents(day: Date) -> [CalEvent] {
        let d0 = Calendar.current.startOfDay(for: day)
        let d1 = d0.addingTimeInterval(24 * 3600)
        func e(_ base: Date, _ hour: Double, _ minutes: Double, _ title: String) -> CalEvent {
            let s = base.addingTimeInterval(hour * 3600)
            return CalEvent(id: "sample-\(title)-\(s.timeIntervalSince1970)", title: title, start: s, end: s.addingTimeInterval(minutes * 60), calendarName: "Sample")
        }
        return [
            e(d0, 9, 30, "Team stand-up"), e(d0, 13.5, 60, "Lecture"), e(d0, 16, 45, "Gym"),
            e(d0, 21, 90, "Study block"), e(d0, 23, 45, "Problem set"),
            e(d1, 6, 60, "Early run"), e(d1, 10, 60, "Project meeting"), e(d1, 14, 60, "Lab"), e(d1, 22, 60, "Exam review"),
        ]
    }

    #if DEBUG && targetEnvironment(simulator)
    /// Simulator only, for the screenshots in the README: adds a few clearly named test
    /// events when launched with `-seedCalendar YES`. Not compiled into device builds.
    func seedTestEvents(day: Date) {
        guard access == .granted, let cal = store.defaultCalendarForNewEvents else { return }
        let d0 = Calendar.current.startOfDay(for: day)
        let existing = store.events(matching: store.predicateForEvents(withStart: d0, end: d0.addingTimeInterval(48 * 3600), calendars: nil))
        guard !existing.contains(where: { ($0.title ?? "").hasPrefix("Test: ") }) else { return }
        for (offset, minutes, title) in [(10.0, 60.0, "Test: Project meeting"), (15.0, 60.0, "Test: Lab"), (22.0, 90.0, "Test: Study block"), (30.5, 60.0, "Test: Early class"), (46.0, 60.0, "Test: Exam review")] {
            let ev = EKEvent(eventStore: store)
            ev.title = title
            ev.startDate = d0.addingTimeInterval(offset * 3600)
            ev.endDate = ev.startDate.addingTimeInterval(minutes * 60)
            ev.calendar = cal
            try? store.save(ev, span: .thisEvent)
        }
    }
    #endif
}
