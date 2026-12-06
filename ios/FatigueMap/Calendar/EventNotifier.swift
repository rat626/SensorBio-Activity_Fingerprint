import Foundation
import UserNotifications

/// Optional: one local notification before an event that falls in a high-risk hour.
/// Off by default. Nothing leaves the phone.
enum EventNotifier {
    static let leadMinutes = 30.0
    private static let prefix = "fatiguemap.flagged."

    static func requestPermission() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    }

    static func clear() {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { reqs in
            center.removePendingNotificationRequests(withIdentifiers: reqs.map(\.identifier).filter { $0.hasPrefix(prefix) })
        }
    }

    /// Replaces the scheduled alerts with one for the next flagged event.
    static func schedule(for advice: [EventAdvice], now: Date) {
        clear()
        guard let next = advice.filter({ $0.status == .highRisk && $0.event.start.addingTimeInterval(-leadMinutes * 60) > now })
            .min(by: { $0.event.start < $1.event.start }) else { return }
        let content = UNMutableNotificationContent()
        content.title = "\(next.event.title) at \(Fmt.hour(next.event.start))"
        content.body = "Predicted sleepiness is \(next.peakKSS.map(Fmt.kss) ?? "7 or more") of 9 then. " +
            (next.suggestion.map { "A lower slot today: \(CalendarAdvisor.range($0.start, $0.end))." } ?? "Consider a break first.")
        let fire = next.event.start.addingTimeInterval(-leadMinutes * 60)
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, fire.timeIntervalSince(Date())), repeats: false)
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: prefix + next.event.id, content: content, trigger: trigger))
    }
}
