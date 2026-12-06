# Vigil for iPhone

A native SwiftUI app that shows the wearer's fatigue state from a Sensor Bio band, the predicted sleepiness for the day, the team board, and which Apple Calendar events fall in a high-risk hour.

The states are not a validated fatigue measure and nothing in the app is medical advice.

| Now | My day | Team | Calendar |
| --- | --- | --- | --- |
| ![Now](docs/screenshots/after/personal-now-light.png) | ![My day](docs/screenshots/after/personal-day-light.png) | ![Team](docs/screenshots/after/team-team-light.png) | ![Calendar](docs/screenshots/after/personal-calendar-dark.png) |

More screenshots are in [docs/screenshots](docs/screenshots): `after/` is the app as it is now, in each mode, light and dark; `before/` is the earlier look, kept for comparison. They show sample data, or the website's public snapshot under aliases.

## Three ways to use it

On first launch the app asks "How do you want to use Vigil?". The choice is kept on the phone only and can be changed in Settings at any time. If nothing was chosen, the app uses Both.

| Mode | What you get |
| --- | --- |
| **Personal** | Just me. My states, my calendar and my questions. No team pages. Tabs: Now, My day, Calendar, Settings. |
| **Team** | The people I look after. The team board and who is heading for a tired stretch. Tabs: Team, Board, Settings. The age question is skipped. |
| **Both** | Everything. My own map and my teams. Tabs: Now, My day, Team, Calendar, Settings. |

**Heading for a tired stretch** lists the people, by alias, whose predicted sleepiness is 7 of 9 already or reaches 7 within the next 3 hours. It asks the same question the Now screen asks for the wearer: a published sleepiness model carried forward as if the person stays awake. For each person it starts at their newest stored hour, so it is not live. It is a group-average pattern, not a measurement of anyone and not a medical prediction. People asleep at their newest hour are left out.

The colours follow the website: the same state colours and state names, and the website's page, card, text and violet colours. The website has no dark theme, so the dark colours are this app's own.

## Put it on your iPhone

You need a Mac with Xcode 16.3 or later, an Apple ID (a free one works), a cable, and an iPhone on **iOS 18 or later**. Build from the folder you cloned, on branch `main`.

1. Open `ios/FatigueMap.xcodeproj` in Xcode.
2. Click the blue **FatigueMap** project at the top of the left bar, pick the **FatigueMap** target, then **Signing & Capabilities**.
3. Under **Team**, choose your personal team. If none is listed, add your Apple ID in Xcode > Settings > Accounts first.
4. Change **Bundle Identifier** from `com.fatiguemap.app` to something only you use, for example `com.yourname.fatiguemap`. A free team cannot use an identifier someone else has taken.
5. Plug in the iPhone and unlock it. Tap **Trust** if it asks.
6. On the iPhone, turn on Settings > Privacy & Security > **Developer Mode**. The phone restarts.
7. In Xcode, choose your iPhone in the device menu at the top and press **Run** (the play button).
8. The first launch is blocked. On the iPhone go to Settings > General > **VPN & Device Management**, tap your Apple ID under Developer App, and tap **Trust**. Press Run again.

Things to know about a free Apple ID:

- The app stops opening after **7 days**. Plug in and press Run again to renew it.
- No paid developer account is needed for anything the app does today.

The app needs iOS 18 or later (the Sensor Bio SDK requires it; before the Bluetooth work it was iOS 17). The first build downloads the Sensor Bio SDK package from GitHub, so the Mac needs a connection. The first launch asks your age, then opens on the Now tab.

### Keep your signing settings (do this once)

Steps 3 and 4 above are saved inside the project file, and an update to the project can undo them. To set them once and keep them:

1. In `ios/`, copy `Local.example.xcconfig` to `Local.xcconfig`.
2. Put your Team ID and your own bundle identifier in it.

`Local.xcconfig` is ignored by git, so your Team ID is never committed and `git pull` cannot touch it. With that file in place you can leave Team and Bundle Identifier alone in Xcode.

### Updating

```bash
git pull
```

Then in Xcode: if it says the project changed on disk, choose **Use Version on Disk**, then Product > Clean Build Folder and Run. If `git pull` reports a conflict in `ios/FatigueMap.xcodeproj/project.pbxproj` (because Team or Bundle Identifier was changed in Xcode), run the line below to drop your local project edit and pull again. With `Local.xcconfig` set up you lose nothing.

```bash
git checkout -- ios/FatigueMap.xcodeproj/project.pbxproj
```

## Choosing where the data comes from

Settings > **Data source** has four choices.

| Source | What it shows | What you need |
| --- | --- | --- |
| **Vigil live feed** (default) | The band wearer the website is following, read from `https://fatigue-map-gamma.vercel.app/api/now` once a minute. You can also pick a stored participant, shown under an alias. | Nothing. This is the one to use for the live demo. |
| **My Sensor Bio account** | Your own readings straight from the Sensor Bio API. The phone works out the states itself from the last 72 hours. | An API key, or an OAuth application. See below. |
| **Direct band (Bluetooth)** | The band read straight over Bluetooth by the Sensor Bio SDK. Built, but **never run against a band**. | A real iPhone, the pairing code, and reading the warning below. |
| **Sample data** | Invented numbers, labelled as such on every screen. | Nothing. Works with no network. |

### My Sensor Bio account

Open Settings > **My Sensor Bio account**.

**Simplest: paste an API key.** Create the key at platform.sensorbio.com > Developers and paste it in. An organization key reads one member at a time, so also enter that member's user id. The key is stored in the iPhone's Keychain and nowhere else.

**Sign in (OAuth).** You need to fetch three things from platform.sensorbio.com > Developers, by creating an OAuth application:

- the **client id**
- the **client secret**
- a **redirect address** registered on that application, typed exactly the same in the app

The app can catch the address `fatiguemap://oauth`. Sensor Bio's docs only describe `https` redirect addresses for production. If the platform refuses `fatiguemap://oauth`, register a web address instead, approve in the browser, then copy the whole address the browser lands on and paste it under "If your redirect is a web address".

Sensor Bio's docs say the client secret should stay on a server. Typing it into your own phone is acceptable for a demo. A released app would do the exchange on the website.

No key, secret or token is in this repository or built into the app.

### Direct band (Bluetooth)

Built against Sensor Bio's iOS SDK (`SensorBioSDK` 7.0.0, a binary Swift package from `github.com/GetSensr-io/mobile_sensorbio_sdk_ios_binary`). **Nothing here has been run against a band.** It cannot run in the simulator. The first real test is on your iPhone.

**Read this before pairing.** The SDK cannot sign in to the account you made in the official Sensor Bio app. Its docs say `registerUser` is "a register-or-login entry point" for users with "no Sensor Bio email/password": the first call for an id creates a separate user in your organization, and later calls sign that same user in. Pairing then does a "server registration" of the band to that user. The docs do not say whether the band leaves your current account. If it does, **the Vigil live feed and the official app stop getting new readings from the band** until you pair it again in the official app. So do not try this shortly before a demo that depends on the live feed.

What is safe: everything up to pressing the button on the band. The docs: "Nothing is persisted, registered, or reported to the server until the user confirms on the band."

How it gets a token: the organization's SDK Key stays on the website's server. The phone sends a pairing code to `POST /api/sdk/token` and gets back a single-use token that lasts about five minutes. The app asks for one only when you tap Register, never in a loop, and never stores it. The pairing code is kept in the Keychain.

#### Test steps on the phone

1. Install the app on the iPhone (steps above). Close the official Sensor Bio app (swipe it away): a band talks to one app at a time.
2. Settings > turn on **Direct band (Bluetooth)** > **Pair and status**. Allow Bluetooth when asked.
3. **1. Pairing code**: type the code set on the server (`SDK_PAIRING_CODE`) and tap **Save code**. If the screen says "Pairing is not switched on on the server yet", the server has no code or key set.
4. **2. Register**: tap **Register this phone**. You should see "This phone is registered with Sensor Bio." This creates a user with a random id starting `fatiguemap-`, visible in the Sensor Bio dashboard. It does not touch the band. If it fails, the message says why; for "Sensor Bio status: …", report that number.
5. **3. Pair**: tap **Pair a band…**, read the question, tap **Scan for bands**. Pick your band from the list. The band blinks: press its button. You should see "… is paired". To back out, tap Cancel before pressing the button.
6. Keep the app open for a few minutes while the first sync runs. The status line shows "syncing" with a percentage, and the "Now" section of that screen shows heart rate from the band once it streams.
7. Tap **Use Direct band as the data source**, then open the Now tab.

What you should see on the Now tab: "Direct band (Bluetooth) · You", a heart rate, and a state. Early on the state is limited, and the "Good to know" card says why: Rested, Recovering and Fatigued need HRV and 24 usable waking hours of your own history; with less, only Active and the sleep-timing states can show, and with no sleep from the band yet it says "No clear state".

Go back to the live feed at any time: Settings > Data source > **Vigil live feed**, or the **Go back to the live feed** button on the Direct band screen. The source is only a display choice; switching it does not change the pairing.

Undo the pairing: Direct band screen > **Sign out and unlink the band** (the SDK docs: sign-out "unlinks the paired device from the account server-side"). Then open the official Sensor Bio app and pair the band there again, and wait for it to sync. The live feed follows once the official app has synced. **Forget the band on this phone** only removes it from this app.

Things that may go wrong, and what they mean:

- "Sensor Bio refused to link this band…" or "no active device subscription": the new SDK user has no subscription for this band. Sensor Bio would have to enable it, or supply an activation code. Go back to the live feed.
- "No band was found": the band is still connected to the official app or another phone, or is out of range.
- Heart rate shows but HRV never does: the SDK documents an HRV stream and stored rMSSD points, but how often the band produces them outside sleep is not known.

## Calendar

The Calendar tab asks to read Apple Calendar. It only reads. The app has no code that adds, moves or deletes an event (one exception: a simulator-only helper that adds "Test:" events for screenshots, compiled out of every build that runs on a phone).

For today and tomorrow, each event is checked against predicted sleepiness. An event that reaches 7 of 9 is flagged, with a better free time on the same day if one exists. Every suggestion shows the value it rests on.

## Ask about my day

A card on the Now tab opens an assistant that explains the numbers already on screen. It appears only when the website says the assistant is set up (`GET /api/chat`).

When you ask, the phone sends to the Vigil server, which passes it to Groq: your question, the states and predicted sleepiness for the day, the summary sentences on the Now tab, usual sleep times, and (unless you switch it off) the titles and times of today's and tomorrow's events. Not sent: names, emails, age, heart rate or HRV numbers. No key is in the app. The card is hidden while the current state is "No clear state", because the server needs one of the named states.

## Body signals and your patterns

Personal and Both modes only. This is health data about one person, so it is never shown on the Team tab or the board. A card on the Now tab, under "Why", opens the **Body** screen.

The Vigil engine decides every card and writes every sentence; the phone only shows them. They come from `data/signals.json` on the website (field notes in `engine/README.md`, sources in `engine/SOURCES.md`). Nothing is worked out on the phone, and nothing from this screen is sent to the Ask assistant.

- **Body signals.** One card per rule, with a status: "Worth checking", "Nothing to flag", "Still collecting" (with a progress bar) or "Not available". A "Worth checking" card also shows the rule's own "what it may mean" and "what to do". "Why" opens the rule, what it needs, the evidence, the source link and our own choices. The engine's disclaimer and its urgent line are always shown, with a list of what cannot be checked.
- **Your patterns.** For each state, the person's own usual heart rate and HRV range, or "Still collecting: 16 of 24 hours". The small print says how consistent the ranges are. It is a consistency check, not an accuracy figure: nobody recorded what state a person was really in.

These are signals worth checking, never a diagnosis.

What you see depends on the data source:

| Source | Body screen |
| --- | --- |
| Vigil live feed, a stored participant | That participant's cards, labelled as a stored snapshot, not live |
| Vigil live feed, live band wearer | "Not available for the live wearer yet", with a menu to look at a stored participant instead, labelled as not the live wearer |
| Sample data | An invented person (`FatigueMap/Resources/sample_signals.json`). The rule and disclaimer text is the engine's fixed wording; every number is made up |
| My Sensor Bio account, Direct band | "Not available for this source yet" |

If the website does not serve the file, or it has nothing for the person, the screen says "Not available yet" and is not treated as an error.

## Age

Age changes one rule: the heart rate at which an hour counts as Active without steps (resting + 40% of the way to 208 − 0.7 × age). It is stored on the phone only.

## How the science port is checked

The model and the rules are a port of the Python in `engine/`. Every constant is in `FatigueMap/Science/Constants.swift`, marked as published (with the paper) or as our own engineering choice.

`FatigueMapTests/python_reference.json` holds outputs from the Python engine (`engine.alertness` and `engine.labels`) for made-up inputs: the model's building blocks at many inputs, a 54-hour run with two sleeps through `add_alertness`, and the state rules on a grid of inputs. It contains no participant data. `ScienceTests.swift` asserts the Swift code gives the same numbers. If the engine changes, produce the file again from the engine and re-run the tests.

`AppLogicTests.swift` covers decoding the website's files, the Sensor Bio parsers, the OAuth helpers, the sleep plan, the calendar advice, the age line, the chat request, the SDK token replies, and the mapping from band readings to the app's hourly table. `ModeTests.swift` covers which tabs each mode shows, the team's "heading for a tired stretch" list, and reading `signals.json` and turning each status into its card (using the invented sample only).

Run everything:

```bash
xcodebuild -project ios/FatigueMap.xcodeproj -scheme FatigueMap -destination 'platform=iOS Simulator,name=iPhone 16' test
```

One difference from the engine, also stated in the app: the engine gives a state to a group of similar hours on the map, while the phone applies the rules to one hour at a time when it works from your own account.

## What has been verified, and what has not

| Thing | Status |
| --- | --- |
| Build and 52 unit tests | Pass (Xcode 27.2), from a fresh clone too |
| Every tab in each of the three modes, the first-launch chooser, light and dark mode | Seen running on an iPhone 16 simulator (iOS 26.5) |
| Large text | Now, My day, Calendar, Team, Board and the chooser seen at the "accessibility large" size on the iPhone 16 simulator. The other accessibility sizes and the Settings forms were **not checked** |
| Live feed | Seen showing a real, recent reading for the live band wearer, and the stored participants under aliases |
| Sample data | Seen on every tab |
| Apple Calendar reading and suggestions | Seen in the simulator against test events, after granting access |
| Ask about my day | One question asked and answered in the simulator with sample data |
| Body signals and your patterns | Seen in the simulator with the invented sample, with stored participants from the live website's `signals.json`, and following the live wearer. The source link was not tapped. Large text was checked on the sample only |
| My Sensor Bio account with an API key | **Not run against the real API.** Request building and response parsing are unit-tested against the documented shapes only |
| OAuth sign-in | **Not run.** No client id or secret was available |
| Direct band (Bluetooth): registering, pairing, syncing, reading | **Not run.** Compiles against the SDK for iPhone and simulator. Needs a real iPhone and band. In the simulator it is switched off and says so |
| The website's SDK token route from the phone | **Not run.** Reply parsing is unit-tested against the documented shapes |
| Whether pairing takes the band off the current account | **Unknown.** Not stated in Sensor Bio's docs |
| A real iPhone | **Not run.** Only simulators were available. An unsigned build for the iPhone architecture compiles |
| iOS 18 | **Not run.** The minimum is iOS 18, but only an iOS 26.5 simulator was installed |
| Notification before a flagged event | **Not checked.** The code schedules it; delivery was not observed |
| Background refresh | Not built. The app refreshes once a minute while open |

## For developers

The project file is generated from `project.yml` with [XcodeGen](https://github.com/yonaskolb/XcodeGen). After adding or removing a file, run `xcodegen generate` inside `ios/`. Team and bundle identifier come from `Signing.xcconfig`, which includes the optional `Local.xcconfig`, so regenerating does not lose them.

Launch arguments, used for the screenshots:

| Argument | Effect |
| --- | --- |
| `-source sample` (or `feed`, `sensorBio`, `band`) | Data source |
| `-fm_mode both` (or `personal`, `team`) | How the app is used |
| `-tab now` (or `day`, `team`, `board`, `calendar`, `settings`) | Opening tab. A tab the mode does not have opens the mode's first tab |
| `-feedPerson A` | A stored participant, by alias letter, instead of the live wearer |
| `-fixedNow 2026-12-06T19:40:00-06:00` | Freeze the clock (sample data) |
| `-agePromptSeen YES` | Skip the first-launch questions (`NO` shows them) |
| `-ask "question"` | Open the assistant and ask |
| `-openBand YES` | Show the Direct band screen |
| `-openBody YES` | Open the Body screen from Now. `-bodyScroll "Your patterns"` starts at that section; `-bodyAlias C` picks a stored participant when following the live wearer |
| `-seedCalendar YES` | Simulator debug builds only: add "Test:" events to the simulator's calendar |
