import Foundation
import SwiftUI
import UIKit

/// The four waking states of the map, plus asleep and "no clear state".
enum BodyState: String, CaseIterable, Codable, Hashable {
    case rested, active, recovering, fatigued, asleep, unknown

    /// Tolerant: any state name the engine might add later decodes as `.unknown`.
    init(from decoder: Decoder) throws {
        let raw = (try? decoder.singleValueContainer().decode(String.self)) ?? ""
        self = BodyState(rawValue: raw.lowercased()) ?? .unknown
    }

    var label: String {
        switch self {
        case .rested: return "Rested"
        case .active: return "Active"
        case .recovering: return "Recovering"
        case .fatigued: return "Fatigued"
        case .asleep: return "Asleep"
        case .unknown: return "No clear state"
        }
    }

    /// Same colours as the website (engine/config.py STATES).
    var color: Color {
        switch self {
        case .rested: return Color(red: 0x4c / 255, green: 0x9f / 255, blue: 0x70 / 255)
        case .active: return Color(red: 0x3b / 255, green: 0x82 / 255, blue: 0xc4 / 255)
        case .recovering: return Color(red: 0xd9 / 255, green: 0xa4 / 255, blue: 0x41 / 255)
        case .fatigued: return Color(red: 0xc0 / 255, green: 0x50 / 255, blue: 0x4d / 255)
        case .asleep: return Color(red: 0xaa / 255, green: 0xb1 / 255, blue: 0xbd / 255)
        case .unknown: return Color(UIColor.systemGray4)
        }
    }

    /// One plain line on what the state means.
    var meaning: String {
        switch self {
        case .rested: return "HRV at or above, and heart rate at or below, your own average."
        case .active: return "Moving, or heart rate at moderate exercise level."
        case .recovering: return "HRV lower and heart rate higher than usual for you: the body is under load."
        case .fatigued: return "Under load, awake a long time, and predicted to be very sleepy."
        case .asleep: return "Asleep."
        case .unknown: return "The numbers do not match any state rule."
        }
    }

    var symbol: String {
        switch self {
        case .rested: return "leaf.fill"
        case .active: return "figure.walk"
        case .recovering: return "arrow.triangle.2.circlepath"
        case .fatigued: return "battery.25"
        case .asleep: return "moon.zzz.fill"
        case .unknown: return "questionmark"
        }
    }

    static let waking: [BodyState] = [.rested, .active, .recovering, .fatigued]
}

/// The state rules, ported from `engine/labels.py`. Sources for every number are in
/// `Science` (Constants.swift) and engine/SOURCES.md.
///
/// One difference from the engine, stated in the app: the engine applies the rules to the
/// average of a circle of similar hours on the map; the phone applies them to one hour.
enum StateRules {

    struct Inputs {
        /// Steps in the hour.
        var steps: Double
        /// Share of heart rate reserve in use: (HR - resting) / (HRmax - resting). Nil when resting HR is unknown.
        var hrReserve: Double?
        /// z of Ln rMSSD against the person's own mean and SD.
        var hrvZ: Double?
        /// z of heart rate against the person's own mean and SD.
        var hrZ: Double?
        /// z of heart rate above what the clock and steps predict.
        var hrExcessZ: Double?
        /// Hours awake plus last night's sleep shortfall.
        var effectiveAwake: Double?
        /// Predicted KSS from the three-process model.
        var kss: Double?
    }

    /// HRV meaningfully below, and heart rate meaningfully above, the person's own
    /// baseline (smallest worthwhile change, Buchheit 2014).
    static func isStrained(_ n: Inputs) -> Bool {
        guard let hrv = n.hrvZ, let excess = n.hrExcessZ else { return false }
        return hrv <= -Science.smallestWorthwhileChangeSD && excess >= Science.smallestWorthwhileChangeSD
    }

    /// The state for one set of numbers, or nil when no rule fires. Same order as the engine.
    static func ruleState(_ n: Inputs) -> BodyState? {
        if n.steps >= Science.activeStepsPerHour { return .active }          // at least 10 min of moderate cadence
        if let r = n.hrReserve, r >= Science.moderateHeartRateReserve { return .active } // moderate intensity by heart rate
        if isStrained(n),
           let eff = n.effectiveAwake, eff >= Science.criticalWakeHours,
           let kss = n.kss, kss >= Science.kssSevere {
            return .fatigued                                                 // strained, long awake, predicted severely sleepy
        }
        if isStrained(n) { return .recovering }                              // strained, but not long awake or not predicted severely sleepy
        if let hrv = n.hrvZ, let hr = n.hrZ, hrv >= 0, hr <= 0 { return .rested }
        return nil
    }

    /// Hours awake plus last night's shortfall against the sleep need: Van Dongen's
    /// excess wakefulness, counted over one night.
    static func effectiveAwake(hoursAwake: Double?, sleepHours: Double?, sleepNeed: Double = Science.sleepNeedHours) -> Double? {
        guard let hoursAwake, hoursAwake.isFinite else { return nil }
        let debt = (sleepHours.map { $0.isFinite ? max(0, sleepNeed - $0) : 0 }) ?? 0
        return hoursAwake + debt
    }

    /// The baseline: what sleep and wake times alone say. Fatigued once wakefulness,
    /// including last night's shortfall, passes the critical wake period (Van Dongen et al. 2003).
    static func sleepOnlyState(asleep: Bool, hoursAwake: Double?, sleepHours: Double?, sleepNeed: Double = Science.sleepNeedHours) -> BodyState {
        if asleep { return .asleep }
        if let eff = effectiveAwake(hoursAwake: hoursAwake, sleepHours: sleepHours, sleepNeed: sleepNeed), eff >= Science.criticalWakeHours {
            return .fatigued
        }
        return .rested
    }
}
