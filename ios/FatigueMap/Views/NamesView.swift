import SwiftUI

/// Your own names for the stored participants, shown on the team screens beside the alias.
/// Kept on this phone only and never sent anywhere.
struct NamesView: View {
    var closable = false
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss

    private var people: [TeamPerson] { model.team?.isSample == false ? model.team?.people ?? [] : [] }

    var body: some View {
        Form {
            Group {
                Section {
                    if people.isEmpty {
                        Text("The stored participants have not loaded, so there is no one to name yet.").foregroundStyle(.secondary)
                    }
                    ForEach(people) { person in
                        NameRow(person: person)
                    }
                } header: { Text("Stored participants") } footer: {
                    Text("A name is shown on the Team and Board screens in front of the alias, for example \"Your name · Participant A\", so it stays clear the person is a stored participant. Up to \(Nicknames.maxLength) characters. Names stay on this phone: they are not sent to the website or to the assistant. Use invented names for sample participants: they are real hackathon participants shown under aliases.")
                }
                if !model.nicknames.isEmpty {
                    Section {
                        Button("Reset all names", role: .destructive) { model.resetNicknames() }
                    }
                }
            }
            .listRowBackground(Theme.surface)
        }
        .themedForm()
        .navigationTitle("Names")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if closable { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}

/// One participant and the field for their name. The field keeps what is being typed; the
/// stored name is the trimmed, length-limited form of it.
private struct NameRow: View {
    var person: TeamPerson
    @EnvironmentObject private var model: AppModel
    @State private var text = ""

    var body: some View {
        HStack {
            Text(person.label).foregroundStyle(.secondary)
            TextField("Your name for them", text: $text)
                .multilineTextAlignment(.trailing)
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
                .submitLabel(.done)
        }
        .onAppear { text = model.nicknames.name(for: person.alias) ?? "" }
        .onChange(of: text) { _, new in
            if new.count > Nicknames.maxLength { text = String(new.prefix(Nicknames.maxLength)) }
            model.setNickname(new, alias: person.alias)
        }
        .onChange(of: model.nicknames) { _, names in if names.isEmpty { text = "" } }
    }
}
