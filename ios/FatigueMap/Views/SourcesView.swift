import SwiftUI

/// Every threshold the app uses, with where it comes from. Mirrors engine/SOURCES.md.
struct SourcesView: View {
    private struct Item: Identifiable {
        var name: String
        var value: String
        var source: String
        var id: String { name }
    }

    private let published: [Item] = [
        Item(name: "Critical time awake", value: "15.84 h",
             source: "Van Dongen, Maislin, Mullington & Dinges 2003, Sleep 26:117-126: \"cumulative wakefulness in excess of a 15.84 h predicted performance lapses\"."),
        Item(name: "Sleep need", value: "8.16 h",
             source: "Same paper: the sleep needed to prevent cumulative deficits \"would appear to be 8.16 h\". Sleep short of it is added to hours awake."),
        Item(name: "HRV low, heart rate high", value: "0.5 × your own SD",
             source: "Smallest worthwhile change of Ln rMSSD (Le Meur et al. 2013, reviewed in Buchheit 2014, Front Physiol 5:73). Applying the same 0.5 SD to heart rate is the engine's extension."),
        Item(name: "Recovering", value: "HRV low and heart rate high",
             source: "Stanley, Peake & Buchheit 2013, Sports Med 43:1259-77, use HRV as the marker of recovery status; it takes up to 24 h to return after low-intensity exercise."),
        Item(name: "Predicted sleepiness", value: "Three-process model",
             source: "Åkerstedt, Folkard & Portin 2004, Aviat Space Environ Med 75(3 Suppl):A75-83, with the default settings listed in Ingre et al. 2014, PLoS ONE 9:e108679. Alertness = S + C + U; predicted KSS = 10.6 − 0.6 × alertness."),
        Item(name: "Model settings", value: "ha 14.3, la 2.4, 0.0353/h awake, 0.3813/h asleep, brake below 12.2, C 2.5 at 16.8 h, U −0.5 ± 0.5",
             source: "All read from the two papers above. S starts at 7.96 at the first sleep the app knows of."),
        Item(name: "Severe sleepiness", value: "KSS 7 or more",
             source: "Ingre et al. 2014: \"severe sleepiness (KSS≥7)\". Risk on screen is predicted KSS ÷ 7, so 1.00 is this line."),
        Item(name: "Active by steps", value: "100 steps/min",
             source: "Tudor-Locke et al. 2018, Br J Sports Med 52:776-788: 100 steps/min or more is the heuristic threshold for moderate intensity."),
        Item(name: "Active by heart rate", value: "40% of heart rate reserve",
             source: "ACSM position stand, Garber et al. 2011, Med Sci Sports Exerc 43:1334-59: moderate intensity is 40 to 59% of heart rate reserve."),
        Item(name: "Maximum heart rate", value: "208 − 0.7 × age",
             source: "Tanaka, Monahan & Seals 2001, J Am Coll Cardiol 37:153-6, measured on healthy adults aged 18 to 81."),
    ]

    private let ours: [Item] = [
        Item(name: "1,000 steps in an hour = Active", value: "",
             source: "The published threshold is a cadence. Hourly data cannot show cadence; 1,000 is what 10 minutes at 100 steps/min produce. No published hourly threshold exists."),
        Item(name: "Fatigued", value: "",
             source: "Low HRV with a raised heart rate, and hours awake plus last night's missed sleep (against 8.16 h) past 15.84 hours (Van Dongen 2003), and predicted sleepiness of 7 or more. Each part is published; combining them is the engine's rule."),
        Item(name: "Recovering", value: "",
             source: "The same low HRV with a raised heart rate, but not past the 15.84 hour mark, or past it while predicted sleepiness is below 7."),
        Item(name: "\"Low HRV with a raised heart rate\"", value: "",
             source: "Means HRV at least half a standard deviation below the person's own average, and heart rate at least half a standard deviation above what their body clock and steps predict (Buchheit 2014)."),
        Item(name: "24 usable hours before your own averages", value: "",
             source: "An engineering choice from the engine. Before that, the phone shows a state from movement and sleep timing only, and says so."),
        Item(name: "Rules on single hours", value: "",
             source: "The engine applies the rules to circles of similar hours on its map. On your own Sensor Bio data the phone applies them to one hour at a time, without skin temperature, and shows \"No clear state\" when no rule fits."),
        Item(name: "Resting heart rate", value: "",
             source: "Median heart rate over hours asleep, needing at least 3 such hours. The ACSM method uses a seated resting measurement."),
        Item(name: "Assumed sleep", value: "",
             source: "For nights with no recording, and for tomorrow, the model assumes your usual bed and wake times. Screens say when a number rests on this."),
        Item(name: "Team list: when a time is named", value: "",
             source: "A row says \"Tired from about 9 PM\" only when the predicted crossing is more than \(TeamOutlook.bedtimeWindowHours) hours before the person's usual bedtime, taken from their own recorded main sleeps (3 hours or longer). Comparing with the usual bedtime, the \(TeamOutlook.bedtimeWindowHours) hours, the order of the list and calling a reading old after \(Int(Science.staleReadingMinutes)) minutes are our own settings, the same as the website's."),
        Item(name: "What is likely next", value: "",
             source: "The 3-hour look-ahead, and calling a pattern likely at half or more of at least five past hours, are the website's own choices."),
        Item(name: "Suggested calendar slot", value: "",
             source: "The free slot on the same day, within usual waking hours, with the lowest predicted sleepiness. The flag (KSS 7) is published; how the slot is picked is ours."),
        Item(name: "Not included", value: "",
             source: "Sleep inertia after waking is left out, as in the papers' own validation. Default settings are used, not fitted to you."),
    ]

    var body: some View {
        List {
        Group {
            Section {
                Text("Every cut-off in the app comes from a published source, or is marked here as our own choice. The states are not a validated fatigue measure and nothing was checked against a performance test.")
                    .font(.footnote)
            }
            Section("From published research") {
                ForEach(published) { row($0) }
            }
            Section("Our own choices, not published numbers") {
                ForEach(ours) { row($0) }
            }
            Section {
                Link("Full references (engine/SOURCES.md)", destination: URL(string: "https://github.com/rat626/SensorBio-Activity_Fingerprint/blob/main/engine/SOURCES.md")!)
            }
        }
        .listRowBackground(Theme.surface)
        }
        .themedForm()
        .navigationTitle("Sources")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func row(_ item: Item) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(item.name).font(.subheadline.weight(.semibold))
            if !item.value.isEmpty { Text(item.value).font(.subheadline).monospacedDigit() }
            Text(item.source).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, 2)
    }
}
