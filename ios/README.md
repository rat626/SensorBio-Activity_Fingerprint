# Fatigue Map for iPhone

A native SwiftUI app that shows the wearer's fatigue state from a Sensor Bio band, the predicted sleepiness for the day, the team board, and which Apple Calendar events fall in a high-risk hour.

The states are not a validated fatigue measure and nothing in the app is medical advice.

| Now | My day | Team board | Calendar |
| --- | --- | --- | --- |
| ![Now](docs/screenshots/01-now-sample.png) | ![My day](docs/screenshots/03-my-day-sample.png) | ![Team board](docs/screenshots/04-team-board-feed.png) | ![Calendar](docs/screenshots/05-calendar-sample.png) |

More screenshots are in [docs/screenshots](docs/screenshots). They show sample data, or the website's public feed under aliases.

## Put it on your iPhone

You need a Mac with Xcode 16 or later, an Apple ID (a free one works) and a cable.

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

The app needs iOS 17 or later. The first launch asks your age, then opens on the Now tab.

## Choosing where the data comes from

Settings > **Data source** has four choices.

| Source | What it shows | What you need |
| --- | --- | --- |
| **Fatigue Map live feed** (default) | The band wearer the website is following, read from `https://fatigue-map-gamma.vercel.app/api/now` once a minute. You can also pick a stored participant, shown under an alias. | Nothing. This is the one to use for the live demo. |
| **My Sensor Bio account** | Your own readings straight from the Sensor Bio API. The phone works out the states itself from the last 72 hours. | An API key, or an OAuth application. See below. |
| **Direct band (Bluetooth)** | Not working yet. The switch and the code path are there, the connection is a stub. | The Sensor Bio SDK and an SDK key. See below. |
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

This path is not finished. What the Sensor Bio iOS SDK docs say it needs:

1. An organization **SDK Key** (starts `sbsk_`), created under Developer Settings on platform.sensorbio.com. It must stay on a server.
2. A server route that calls `POST https://api.sensorbio.com/sdk/v1/token` with `Authorization: SDKKey …` and hands the phone the single-use `sdk_token` and the `organization_id`.
3. The SDK itself: Swift package `https://github.com/GetSensr-io/mobile_sensorbio_sdk_ios_binary`, product `SensorBioSDK`. It needs **iOS 18** and Xcode 16.3, so the app's minimum iOS would rise from 17 to 18.
4. In the app: fill in `SensorBioBand` in `FatigueMap/Services/BandSource.swift`. The Bluetooth permission text is already in Info.plist; the `bluetooth-central` background mode still has to be added.

Pairing steps, from the SDK docs: the app calls `registerUser`, then `beginPairing()`; the band appears in a list; you pick it; the band blinks and you press its button; the state becomes paired.

Not known: whether the band must first be removed from the official Sensor Bio app, and whether pairing it to an SDK user stops data reaching the account the website's live feed reads. Ask developers@sensorbio.com before trying this on a demo day.

## Calendar

The Calendar tab asks to read Apple Calendar. It only reads. The app has no code that adds, moves or deletes an event (one exception: a simulator-only helper that adds "Test:" events for screenshots, compiled out of every build that runs on a phone).

For today and tomorrow, each event is checked against predicted sleepiness. An event that reaches 7 of 9 is flagged, with a better free time on the same day if one exists. Every suggestion shows the value it rests on.

## Ask about my day

A card on the Now tab opens an assistant that explains the numbers already on screen. It appears only when the website says the assistant is set up (`GET /api/chat`).

When you ask, the phone sends to the Fatigue Map server, which passes it to Groq: your question, the states and predicted sleepiness for the day, the summary sentences on the Now tab, usual sleep times, and (unless you switch it off) the titles and times of today's and tomorrow's events. Not sent: names, emails, age, heart rate or HRV numbers. No key is in the app. The card is hidden while the current state is "No clear state", because the server needs one of the named states.

## Age

Age changes one rule: the heart rate at which an hour counts as Active without steps (resting + 40% of the way to 208 − 0.7 × age). It is stored on the phone only.

## How the science port is checked

The model and the rules are a port of the Python in `engine/`. Every constant is in `FatigueMap/Science/Constants.swift`, marked as published (with the paper) or as our own engineering choice.

`FatigueMapTests/python_reference.json` holds outputs from the Python engine (`engine.alertness` and `engine.labels`) for made-up inputs: the model's building blocks at many inputs, a 54-hour run with two sleeps through `add_alertness`, and the state rules on a grid of inputs. It contains no participant data. `ScienceTests.swift` asserts the Swift code gives the same numbers. If the engine changes, produce the file again from the engine and re-run the tests.

`AppLogicTests.swift` covers decoding the website's files, the Sensor Bio parsers, the OAuth helpers, the sleep plan, the calendar advice, the age line and the chat request.

Run everything:

```bash
xcodebuild -project ios/FatigueMap.xcodeproj -scheme FatigueMap -destination 'platform=iOS Simulator,name=iPhone 16' test
```

One difference from the engine, also stated in the app: the engine gives a state to a group of similar hours on the map, while the phone applies the rules to one hour at a time when it works from your own account.

## What has been verified, and what has not

| Thing | Status |
| --- | --- |
| Build and 31 unit tests | Pass (Xcode 27.2) |
| All five tabs, age prompt, light and dark mode | Seen running on an iPhone 16 simulator (iOS 26.5) and an iPhone 17 Pro Max simulator (iOS 26.5) |
| Live feed | Seen showing a real, recent reading for the live band wearer, and the stored participants under aliases |
| Sample data | Seen on every tab |
| Apple Calendar reading and suggestions | Seen in the simulator against test events, after granting access |
| Ask about my day | One question asked and answered in the simulator with sample data |
| My Sensor Bio account with an API key | **Not run against the real API.** Request building and response parsing are unit-tested against the documented shapes only |
| OAuth sign-in | **Not run.** No client id or secret was available |
| Direct band (Bluetooth) | **Not built past a stub.** Cannot run in a simulator |
| A real iPhone | **Not run.** Only simulators were available. An unsigned build for the iPhone architecture compiles |
| iOS 17 and 18 | **Not run.** The target is iOS 17, but only an iOS 26.5 simulator was installed |
| Notification before a flagged event | **Not checked.** The code schedules it; delivery was not observed |
| Background refresh | Not built. The app refreshes once a minute while open |

## For developers

The project file is generated from `project.yml` with [XcodeGen](https://github.com/yonaskolb/XcodeGen). After adding or removing a file, run `xcodegen generate` inside `ios/`.

Launch arguments, used for the screenshots:

| Argument | Effect |
| --- | --- |
| `-source sample` (or `feed`, `sensorBio`, `band`) | Data source |
| `-tab now` (or `day`, `team`, `calendar`, `settings`) | Opening tab |
| `-feedPerson A` | A stored participant, by alias letter, instead of the live wearer |
| `-fixedNow 2026-12-06T19:40:00-06:00` | Freeze the clock (sample data) |
| `-agePromptSeen YES` | Skip the first-launch age question |
| `-ask "question"` | Open the assistant and ask |
| `-seedCalendar YES` | Simulator debug builds only: add "Test:" events to the simulator's calendar |
