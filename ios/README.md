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
| **Team** | The people I look after. The team list (who needs a check first) and the hour board. Tabs: Team, Board, Settings. The age question is skipped. |
| **Both** | Everything. My own map and my teams. Tabs: Now, My day, Team, Calendar, Settings. |

## One answer per screen

Each screen answers one question at the top, on an iPhone 16 without scrolling. The reasons, numbers and full wording are one tap away.

| Now | My day | Calendar | Body | Team |
| --- | --- | --- | --- | --- |
| ![Now](docs/screenshots/simple/after/now-live.png) | ![My day](docs/screenshots/simple/after/day-participant-e.png) | ![Calendar](docs/screenshots/simple/after/calendar-flagged-sample.png) | ![Body](docs/screenshots/simple/after/body-participant-e.png) | ![Team](docs/screenshots/simple/after/team-public-snapshot.png) |

| Screen | At a glance | One tap away |
| --- | --- | --- |
| **Now** | The state, one sentence on what is next, one line on what to do, predicted sleepiness as a bar. Then the sleepiness question as one row and three rows that sum up Calendar, Body and My day | **Why**: the reasons, the model's number and risk, the readings behind it, the Active heart-rate line. The clock icon on the question row: your ratings. The speech-bubble button at the top: Ask about my day |
| **My day** | The day's highest predicted sleepiness as a chip, the chart, the hour-by-hour state strip | The info line under the chart: what the lines mean and where the model comes from |
| **Calendar** | How many events fall in a high-risk hour. Flagged events first, opened, with the suggestion. Other events one line each | Tap an event for its details and numbers. The info line: how events are checked |
| **Body** | The urgent line, a count of the cards, one compact card per signal (status, title, one line) | Tap a card for what it may mean, what to do, hours checked and why. **More**: the full disclaimer and "What we cannot check". **Your patterns** opens the ranges |
| **Team** | How many people reach 7 of 9, then one list: at 7 or more already, then reaching 7 soon, then everyone else | **Hour board** opens the board. The info line: how the list is made |
| **Settings** | Account, mode, Data, You, Team, About | Age and Sleep have their own pages |

The before and after pictures are in `docs/screenshots/simple/`. The pictures further down this page are from before this change, so some show the older, longer layout; the features they show work the same way.

**Who needs attention** on the Team tab puts first the people, by alias, whose predicted sleepiness is 7 of 9 already or reaches 7 within the next 3 hours. It asks the same question the Now screen asks for the wearer: a published sleepiness model carried forward as if the person stays awake. For each person it starts at their newest stored hour, so it is not live. It is a group-average pattern, not a measurement of anyone and not a medical prediction. People asleep at their newest hour are left out.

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

## Your own names for the stored participants

| Names | On the Team tab |
| --- | --- |
| ![Names](docs/screenshots/after/team-names-light.png) | ![Team](docs/screenshots/after/team-nicknames-light.png) |

On the Team tab, "Give participants your own names" (also Settings > Team > Names, or press and hold a name on the hour board) lets you name each stored participant, up to 24 characters. A name is shown in front of the alias, "Your name · Participant A", so it stays clear the person is a stored participant. Names are kept on the phone only: they are not sent to the website or the assistant, and Reset all names removes them. The screenshots use invented names.

## Signing in (optional)

Settings > **Account** signs the app in to the same account as the Vigil website. It is optional. **Signed out, the app is exactly what it was before sign-in existed**: the live feed, sample data and all three modes work, and nothing waits for the sign-in service. If the sign-in service cannot be reached, or no key is available, Settings says "Sign-in is not set up" and nothing else changes.

| Signed out | Sign-in screen | Signed in (invented account) | A team board (invented account) |
| --- | --- | --- | --- |
| ![Signed out](docs/screenshots/after/account-signed-out-light.png) | ![Sign-in](docs/screenshots/after/account-sign-in-light.png) | ![Signed in](docs/screenshots/after/account-sample-signed-in-light.png) | ![Team](docs/screenshots/after/account-sample-team-light.png) |

Signed in, the app:

- keeps **mode** and **age** in step with the website. On sign-in the account's value wins if it has one; if the account has none, the phone's value is sent, but only if you actually chose it (the default mode and the assumed age of 25 are never sent). After that, a change on the phone is sent to the account.
- shows whether your **band is linked** to the account. If it is not, "Link the band under my account's email" asks first, then links the band registered under the email you verified. Linking by Sensor Bio sign-in is done on the website only.
- adds **My account's data** to Settings > Vigil live feed > Show, once a band is linked: the Now and My day screens then follow your own band through the website. The first load can take up to a minute.
- adds your **teams** to the Team tab: a "Showing" menu switches between the public snapshot and each team's board. Members' names are the ones they chose on the website and are shown to team members only.
- shows a team's **sample members**: stored participants the team's owner added on the website. They are drawn from the public snapshot, listed after the real members and marked "Sample" (for example "Participant A · Sample"); they are stored, not live.
- shows **your account's names** for members on that board. A name you gave on the website comes first, then a name kept on this phone, then the alias. Account names are held in memory while you are signed in; they are never stored on the phone and never shown signed out. **Read only**: giving or changing an account name, and adding sample members, is done on the website. Dismissals and ratings are not synced; they stay on the phone.

If any of these calls fails, the app says so in a short note and carries on as if signed out (for example, "My account's data" falls back to the live band).

### How it is built

- Sign-in uses Clerk's iOS SDK ([clerk-ios](https://github.com/clerk/clerk-ios) 1.8.0, `ClerkKit` and `ClerkKitUI`) and its own sign-in screen. All of it sits behind one file, `FatigueMap/Services/ClerkBridge.swift`.
- **No key is in this repository.** When the app starts it reads the Clerk *publishable* key (public by design) from `GET /api/app/config` on the website and remembers it for the next launch. As a fallback you can put `FM_CLERK_PUBLISHABLE_KEY = pk_test_...` in your git-ignored `Local.xcconfig`. A secret key (`sk_...`) is refused by the app and must never be put anywhere in it.
- The session is kept by Clerk in this phone's Keychain. For each request to the website the app asks Clerk for the plain session token and sends it as `Authorization: Bearer ...`. The token is never stored by the app and never logged.
- The website routes used: `GET /api/account`, `PUT /api/me/mode`, `PUT /api/me/age`, `GET /api/me/timeline`, `POST /api/sensorbio/link`, `GET /api/teams/<key>/board`. The app does not sync the calendar.

### Your first sign-in

In the Clerk dashboard for the website's Clerk application (once):

1. **Native applications**: switch on **Native API**.
2. On the same page, add an iOS app: **App ID Prefix** is your Apple team id, **Bundle ID** is your own bundle id, the `FM_BUNDLE_ID` in your `ios/Local.xcconfig` (not `com.fatiguemap.app` unless that is what you use).
3. For Google sign-in: under "Allowlist for mobile SSO redirect" add `<your bundle id>://callback`. The app builds this address from its own bundle id; nothing in the project needs changing.
4. The sign-in screen offers whatever the dashboard has switched on (email and password, Google). Its title is the Clerk application's name, set in the dashboard.

Then on the phone:

1. Pull and run the app as usual. Open **Settings**. Under **Account** you should see "Sign in or create account" within a few seconds. ("Sign-in is not set up" means the phone could not read the key from the website: check the network and that `https://fatigue-map-gamma.vercel.app/api/app/config` shows a key.)
2. Tap it. Clerk's screen opens. Sign in with the account you use on the website (email and password is the safest first try).
3. The screen closes by itself. Account now shows **Signed in** with your email, **Your band** (Linked, or Not linked with a button), and **Teams**.
4. If you chose a mode or age on the website, the phone switches to it. Change the mode on the phone, then reload the website's account page: it should show the new mode.
5. With a band linked: Settings > Vigil live feed > Show > **My account's data**, then open Now. It reads "Vigil live feed · You".
6. Team tab > **Showing** > one of your teams.
7. **Sign out** returns the app to the live feed.

If something goes wrong, a red note under Account says what. "The website did not accept this sign-in" means the website's Clerk keys and the app's publishable key belong to different Clerk applications, or Native API is off.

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

The speech-bubble button at the top of the Now tab opens an assistant that explains the numbers already on screen. It appears only when the website says the assistant is set up (`GET /api/chat`).

When you ask, the phone sends to the Vigil server, which passes it to Groq: your question, the states and predicted sleepiness for the day, the summary sentences on the Now tab, usual sleep times, and (unless you switch it off) the titles and times of today's and tomorrow's events. Not sent: names, emails, age, heart rate or HRV numbers. No key is in the app. The button is hidden while the current state is "No clear state", because the server needs one of the named states.

## Body signals and your patterns

Personal and Both modes only. This is health data about one person, so it is never shown on the Team tab or the board. The **Body** row on the Now tab opens the **Body** screen.

The Vigil engine decides every card and writes every sentence; the phone only shows them. They come from `data/signals.json` on the website (field notes in `engine/README.md`, sources in `engine/SOURCES.md`). Nothing is worked out on the phone, and nothing from this screen is sent to the Ask assistant.

- **Body signals.** One compact card per rule, with a status: "Worth checking", "Nothing to flag", "Still collecting" (with a progress bar) or "Not available", the title and the engine's one-line headline. Tapping a card opens all of it: the rule's own "what it may mean" and "what to do", and "Why" with the rule, what it needs, the evidence, the source link and our own choices.
- **Safety wording.** The engine's urgent line is always on the screen, in full. Under it is the first sentence of the engine's disclaimer with **More**, which opens the whole disclaimer and the list of what cannot be checked, word for word. The same list opens from the "What we cannot check" row. Every card's detail sheet repeats the urgent line and the full disclaimer.
- **Your patterns.** One row that opens them. For each state, the person's own usual heart rate and HRV range, or "Still collecting: 16 of 24 hours". The small print says how consistent the ranges are. It is a consistency check, not an accuracy figure: nobody recorded what state a person was really in.

These are signals worth checking, never a diagnosis.

What you see depends on the data source:

| Source | Body screen |
| --- | --- |
| Vigil live feed, a stored participant | That participant's cards, labelled as a stored snapshot, not live |
| Vigil live feed, live band wearer | "Not available for the live wearer yet", with a menu to look at a stored participant instead, labelled as not the live wearer |
| Sample data | An invented person (`FatigueMap/Resources/sample_signals.json`). The rule and disclaimer text is the engine's fixed wording; every number is made up |
| My Sensor Bio account, Direct band | "Not available for this source yet" |

If the website does not serve the file, or it has nothing for the person, the screen says "Not available yet" and is not treated as an error.

### Dismissing a card, and the hours that were checked

| Flagged | Hours we checked | Dismissed |
| --- | --- | --- |
| ![Flagged](docs/screenshots/after/personal-body-flagged-light.png) | ![Hours](docs/screenshots/after/personal-body-hours-checked-light.png) | ![Dismissed](docs/screenshots/after/personal-body-dismissed-dark.png) |

- A "Worth checking" card whose rule offers it has one button with the engine's own words, for example **This was exercise**. The button is on the compact card and in its detail. Tapping it puts the card in a quiet **Dismissed** state; the detail shows the engine's sentence and an **Undo**. The reading stays on the card. A dismissed card is not counted as worth checking, on the Now screen either.
- The choice is remembered on the phone only (by alias and the engine's `flag_key`) and is not sent anywhere. A new event has a new key, so it is flagged again. A rule with no dismissal (sleep length) has no button.
- The heart-rate card's detail lists **Hours we checked**: each waking hour above 100 bpm with few steps, with the engine's reason word for word (for example why an hour was treated as exercise and not flagged).

## How sleepy do you feel right now?

![Self-rating](docs/screenshots/after/personal-now-self-rating-light.png)

On the Now screen (Personal and Both), one tap from 1 to 9 on the Karolinska Sleepiness Scale. Each tap is kept on the phone with the time and the model's predicted sleepiness for that hour, if there is one. The question is one row. The clock icon on it opens **Predicted against how you felt**, where the app lists your ratings (each can be deleted) and, once enough of them have a prediction, says how far apart the two were on average.

The question, the scale, the sentences, the number of ratings needed and the caveat all come from the website's `signals.json`; if that file is not available the row is not shown. It is a first check on a handful of your own ratings, not a validation of the model.

## Possibly asleep, and a first check of the model

| Possibly asleep (live reading) | First check (My day info sheet) |
| --- | --- |
| ![Possibly asleep](docs/screenshots/simple/after/now-possibly-asleep-live.png) | ![First check](docs/screenshots/simple/after/day-onset-check-live.png) |

Both come from the website's `signals.json` and use its sentences as written. If a block is missing, nothing is shown.

- **Possibly asleep** (`possibly_asleep`). The band reports a sleep only after it ends, so a live reading can still count as awake while the person sleeps. For a **live** reading only, when steps for the hour are 0, heart rate is at or below the engine's `hr_high` and the reading's clock hour is in the engine's `usual_hours`, the Now screen shows the engine's label "Possibly asleep" instead of the waking state, with the engine's note. No sleepiness sentence or number is given for that reading: the bar is empty and says "not reliable for this reading", the Why sheet says the same for predicted sleepiness and greys hours awake, and a sleepiness rating is saved without a prediction. The person's own numbers are used when the file has them; the live band wearer has none, so the group's are used. Stored snapshot hours are never relabelled. The three conditions and their numbers are the engine's; the phone only applies them. The Calendar and My day rows and tabs still show the model's curve.
- **A first check against recorded sleep** (`onset_check`). The engine's sentence and comparison are in the Why sheet on Now and in the info sheet on My day, with its method and caveat under "How it was checked". It is a first check on a small set of nights, not a validation.

The sample file carries both blocks with the engine's wording and invented counts, labelled as invented.

## The team list, worded as the website's

The Team list mirrors `web/lib/outlook.ts`. A row shows the state only. It names a time ("Tired from about 9 PM", hour only) only when the predicted crossing of 7 of 9 is more than 2 hours before the person's usual bedtime, which is taken from their own recorded main sleeps (3 hours or longer). A reading more than 90 minutes older than the newest one leads with "Last seen 5 AM, likely tired" (predicted sleepiness 7 or more at that reading) or "Last seen 8 AM", then the body state: "Rested by heart readings then". The Now card leads the same way for a reading that old. Order: severe now or within 3 hours, then by state (Recovering before Rested), then the soonest crossing; old readings and people asleep last. The bedtime comparison, the 2 hours, the 90 minutes and the order are our own settings, listed as such under Sources.

For the crossing the phone carries the engine's stored value for the newest hour forward, exactly as the website does, so the two lists agree. Only when a row has no stored value does the phone use its own run of the model from the recorded sleeps.

When the website's live row follows the newest band (`follow: "auto"` from `/api/now`), the Why sheet says so. A live reading that meets the engine's "Possibly asleep" rule is shown as that and is never counted as Recovering or Fatigued.

## When the body state and predicted sleepiness disagree

Heart readings can look Rested after 18 hours awake. When predicted sleepiness is 7 of 9 or more for a fresh reading that is not Asleep or Fatigued, the Now card leads with "Likely tired" in the tired colour, shows the body state second and smaller ("Rested by heart readings"), and uses the website's sentence (`heroVerdict` in `web/lib/outlook.ts`): "Rested by heart readings, but predicted sleepiness is severe: 7.4 of 9 after 18 h awake. Treat this as tired, not rested." Under 7 the body state leads. Fatigued leads as itself. No rule or number changes. `-likelyTiredDemo YES` (sample data only) shows it for a screenshot with an invented 7.4.

"Possibly asleep" uses the website's own answer from `/api/now` when it sends one (label and note as returned), with the phone's copy of the rule as the fallback. Under the label the card says "If awake: Rested" (the state the heart numbers give), so a Fatigued reading is not hidden; the reading is still not counted as Recovering or Fatigued.

## Around the clock

The card "Around the clock" leads My day (Personal and Both modes): a 24-hour clock, midnight at the top, running clockwise. It is the main personal graph; the predicted sleepiness line chart sits below it and stays as the evidence for the model. The thick ring is the usual state of each clock hour (the feed's `usual_states` when present, otherwise the most common state per clock hour in the recorded days: a pattern in past days, not a prediction). The thin inner arc is usual sleep (clock hours asleep on at least half of the recorded days; this is the app's own rule, the website uses mean bedtime to mean wake time). Marks on the outer edge are the day's calendar events, read only. The hand is now, or the newest reading for a stored snapshot. The summary reads "Heart rate lowest about 5:14 AM": the low hour of the daily rhythm the engine fits to the person's own heart rate (`circadian.phi` in `people.json`). The small dots are the other stored participants' low hours, shown under aliases; the larger dot is the person on screen. On Now, the My day row shows a small version of the same ring. The idea comes from a teammate's ring view; it is drawn here from data the app already has, and its sleepiness numbers stay the three-process model's.

**Compare with a friend.** The button under the ring opens "Your day, around the clock" with a picker: Nobody, or a second stored participant by alias. The two rings are shown side by side with the website's sentences: where the two heart-rate lows fall, in how many of the 24 hours the usual state differs, and up to three example hours. Aliases only. `-tab day -openDayClock YES -clockFriend B` opens it for a screenshot.

## Voice to text

The Ask box has a Speak button. Tap it to start, tap Stop to finish; the words fill the text field as they are heard and nothing is sent until the person presses Ask. It uses Apple's Speech framework, with recognition kept on the phone whenever the iPhone supports it (`requiresOnDeviceRecognition`), so the audio does not leave the device then. If Speech Recognition or the microphone is switched off for Vigil, or no recogniser or microphone is available, the box says so in one plain sentence and typing still works. Vigil stores no audio.

**The answer, out loud.** With "Say the answer out loud, kept brief" on (the default), the question is sent with a request for one or two short sentences that name the clock time, and the answer the AI model on Groq wrote is read aloud by the iPhone's own voice. Each answer also has a Read aloud button. The voice is made on the phone; Groq writes the words.

## A Fatigued reading under the 15.84 hour line

The website's data now carries each reading's own hours awake, sleep length and effective hours awake (hours awake plus any sleep short of 8.16 h). When the Now screen shows a Fatigued reading that the state engine decided, its **Why** sheet shows the effective hours awake, and when that is under 15.84 it says the reading is labelled Fatigued because its heart rate and HRV sit closest to the Fatigued group.

## Age

Age changes one rule: the heart rate at which an hour counts as Active without steps (resting + 40% of the way to 208 − 0.7 × age). It is stored on the phone only.

## How the science port is checked

The model and the rules are a port of the Python in `engine/`. Every constant is in `FatigueMap/Science/Constants.swift`, marked as published (with the paper) or as our own engineering choice.

`FatigueMapTests/python_reference.json` holds outputs from the Python engine (`engine.alertness` and `engine.labels`) for made-up inputs: the model's building blocks at many inputs, a 54-hour run with two sleeps through `add_alertness`, and the state rules on a grid of inputs. It contains no participant data. `ScienceTests.swift` asserts the Swift code gives the same numbers. If the engine changes, produce the file again from the engine and re-run the tests.

`AppLogicTests.swift` covers decoding the website's files, the Sensor Bio parsers, the OAuth helpers, the sleep plan, the calendar advice, the age line, the chat request, the SDK token replies, and the mapping from band readings to the app's hourly table. `ModeTests.swift` covers which tabs each mode shows, the team list (the website's order, the bedtime-window rule, the old-reading lead line), a possibly-asleep live reading never counting as a waking state, reading `signals.json` and turning each status into its card, dismissing a card and undoing it, the hours checked, the self-rating arithmetic and wording, and the Fatigued note (using the invented sample only). `AccountTests.swift` covers the sync rule for mode and age, the requests to the website's account routes, reading their answers and errors, refusing anything that is not a well-formed publishable key, and turning account data into the screens' models (invented fixtures only).

Run everything:

```bash
xcodebuild -project ios/FatigueMap.xcodeproj -scheme FatigueMap -destination 'platform=iOS Simulator,name=iPhone 16' test
```

One difference from the engine, also stated in the app: the engine gives a state to a group of similar hours on the map, while the phone applies the rules to one hour at a time when it works from your own account.

## What has been verified, and what has not

| Thing | Status |
| --- | --- |
| Build and 97 unit tests | Pass (Xcode 27.2), from a fresh clone too |
| One answer per screen | Now, My day, Calendar, Body, Team and Settings seen on the iPhone 16 simulator in light mode with the answer visible without scrolling (Body and Settings scroll for their later rows). Now also seen in dark mode. The Why sheet, a Body card's detail, "About these signals" and the Hour board were opened by launch argument; Why, the Body row and a Body card were also tapped. **Not tapped**: the Calendar and My day rows on Now, the ratings sheet, Your patterns, tapping an event open, the info lines, the Age and Sleep pages |
| Possibly asleep, first check | Seen in the simulator with a **real live reading** (0 steps, heart rate 61, 5:50 AM) and the repo's newest `signals.json`, served through a local stand-in for the website because the deployed site was not yet serving the two new blocks. Also seen with sample data (`-possiblyAsleepDemo YES`). Against the deployed site it has **not** been seen. The rule and decoding are unit-tested |
| Sign-in: signed out | Seen in the simulator: the app starts, reads the publishable key from the website, shows "Sign in or create account", and every other screen is unchanged |
| Sign-in: Clerk's screen | Seen opening in the simulator with an email field and "Continue with Google". **Nobody signed in**: no account was created and no password typed |
| Sign-in: everything after signing in | **Not run with a real account.** Not checked: the website accepting the app's token, mode and age sync, linking a band, "My account's data", team boards, Google sign-in, sign-out, and staying signed in across launches. The screens were seen with an invented account (`-accountSample YES`) and the logic is unit-tested |
| Sample members and account names on a team board | **Not seen on screen**: they need a real signed-in team. The rules (ids, cleaning, order, which name wins) are unit-tested against the website's shapes. If the extra call fails the board shows members only |
| Sign-in on a real iPhone | **Not run** |
| Dismissing a card, Undo, Hours we checked | Seen in the simulator with the invented sample. A stored participant's flagged card with the button was seen from the live website |
| Your own names for participants | The Names screen and names on the Team tab seen in the simulator (names set by launch argument). **Typing a name, press-and-hold Rename, Reset and the Settings entry were not tapped** |
| Self-rated sleepiness | Seen in the simulator with sample data: five taps, the comparison sentence, the list. Deleting a rating was not tapped |
| The Fatigued note | **Not seen on screen** (no Fatigued reading was live). The wording and the 15.84 comparison are unit-tested |
| Every tab in each of the three modes, the first-launch chooser, light and dark mode | Seen running on an iPhone 16 simulator (iOS 26.5) |
| Large text | After the simpler layout: Now, Team, Calendar and Body seen at the "accessibility extra large" size on the iPhone 16 simulator; they stack and scroll, nothing is cut off. My day, the sheets, the Settings forms and the other accessibility sizes were **not checked** |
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
| `-openBody YES -bodyScroll rest_hr_high` | Open the Body screen at one card (by rule id). `-bodyHours YES` opens "Hours we checked" |
| `-openWhy YES` | Open the Why sheet on Now. `-openRatings YES` opens the ratings sheet |
| `-openBody YES -bodyCard rest_hr_high` | Open one Body card's detail (by rule id). `-bodyAbout YES` opens "About these signals"; `-bodyPatterns YES` opens Your patterns |
| `-possiblyAsleepDemo YES` | Sample data only: show the "Possibly asleep" state on Now. `-openDayAbout YES` opens the My day info sheet; `-openOnsetMethod YES` opens "How it was checked" |
| `-feedBase http://127.0.0.1:8765` | Read the feed from another address (for testing against a local copy of the website's files) |
| `-openBoard YES` | With `-tab team` in Both mode: open the Hour board. `-openCalendarAbout YES` opens "How events are checked" on Calendar |
| `-openSignIn YES` | With `-tab settings`: show the sign-in screen as soon as sign-in is ready |
| `-accountSample YES` | An invented signed-in account with one invented team, for screenshots. No network. `-accountTeam sample-0123456789ab` shows its board; `-feedPerson account` follows its data |
| `-seedCalendar YES` | Simulator debug builds only: add "Test:" events to the simulator's calendar |
