# Fatigue Map pitch

Editable copy with the same content: https://claude.ai/artifact/CF1569mB3WJqiHYPUD35by

Three minutes of pitch, two minutes of Q&A. Judged on: inventive, real user problem, health outcome.

The spoken script is 395 words. At 140 to 150 words a minute that is 2:40 to 2:50, which leaves 10 to 20 seconds for clicks and the Replay animation. That is tight and has not been read aloud yet. Rehearse with a stopwatch; if it runs over, use the cuts listed under the script.

## Roles

- **Speaker**: says every line. One voice keeps the pace.
- **Driver**: runs the laptop. Site open on Room, slides in a second tab, backup video in a third.
- **Wearer**: has the band on from the morning, phone with the Sensor Bio app unlocked and in a pocket. Walks briskly or jogs for two to three minutes about five minutes before the pitch, then stands where the judges can see them.

Words in [BRACKETS] are filled in on Sunday from the real site. The list is at the end.

## Script

### 0:00 to 0:30. Problem (slide 1)

> It is day three of a hackathon, and everyone in this room is tired. But not the same kind of tired: a hard run is not twenty hours awake.
>
> Garmin Body Battery and WHOOP already turn heart rate into a fatigue score. But a score is one number for one person. It does not show what kind of tired you are, or how your team is doing.
>
> So we tried a different method. [WEARER] has worn a Sensor Bio band since this morning. Remember that.

### 0:30 to 1:15. Room (live site, Room screen)

Driver switches to the site. Speaker points at the map, then the side list, then the Live dot.

> This is Fatigue Map. We took real data from [8] people at this hackathon: heart rate, heart rate variability, steps, skin temperature, hours awake.
>
> A method called Mapper groups similar hours into circles and links circles that overlap. We named each circle with simple rules on its averages: Rested, Active, Recovering, Fatigued.
>
> Every dot is a real participant, under an alias, right now. The list ranks who has spent the most hours Fatigued today.
>
> The dot marked Live is [WEARER], updated from the band about once a minute. [WEARER] was jogging the hallway five minutes ago, and the dot is in [ACTIVE].

**The live moment.** Read the state off the screen; do not say a state the dot is not in. Pick one of these three endings for the last sentence:

- Dot has moved since the morning: say the line as written.
- Dot shows a fresh reading but has not changed state: "...five minutes ago. The reading is [N] minutes old, so watch that dot. We will come back to it."
- **Fallback, sync is slow or the site shows the snapshot label:** "The band reaches us through a phone and the Sensor Bio cloud, and that sync is running [N] minutes behind, which the site shows right here. So let me show you a full day we recorded instead." Then go straight to Replay and skip the callback in the close.

### 1:15 to 2:15. Replay (Replay screen, then Person screen)

Driver presses play on the chosen day, lets it run, then clicks the participant's dot.

> Now a whole real day. This is Participant [C], on [FRIDAY]. Morning: Rested. At [FIVE] they work out, and the dot jumps to Active. Afterwards the heart rate stays raised: Recovering. By [MIDNIGHT], [EIGHTEEN] hours awake with HRV down, they are in Fatigued.
>
> Click the dot: their day, hour by hour. The thin strip underneath is a guess from sleep times alone. Outlined hours are where the two disagree: [SIX] of them. A sleep-only guess cannot see the workout. The map can.

If the animation stutters, the Driver drags the slider by hand and the Speaker keeps talking.

### 2:15 to 2:45. Who would use it (slide 4)

> Any team where one tired person is everyone's risk: a nursing shift, a flight crew, a sports team. After seventeen hours awake, people score on some tests as if at point oh five blood alcohol.
>
> A shift lead who sees who is Recovering and who is running on empty can swap a task before the mistake happens.

### 2:45 to 3:00. Close (slide 5, then back to Room)

> To be straight: this is [8] people over a few days. It illustrates a method, not a clinical result. We looked for a fatigue state map with a group view and found nothing like it.
>
> Other trackers give you a fatigue number. We show you what kind of tired you are, how you got there, and where your whole team stands.
>
> And [WEARER] is now in [STATE]. Thank you.

### Cuts if it runs long

1. Drop "a hard run is not twenty hours awake".
2. Drop the side list sentence in Room.
3. Drop "A sleep-only guess cannot see the workout. The map can."
4. Drop the final callback to the wearer.

### If something breaks

| What happens | What to do | What to say |
| --- | --- | --- |
| Live dot is stale | Use the fallback ending above | "The sync is running [N] minutes behind, and the site shows that." |
| Site will not load | Driver switches to the backup video tab | "Here is the same site recorded an hour ago." |
| Replay will not play | Drag the slider by hand | Nothing; keep the script |
| No clear Fatigued move on the day | Use the day Thread 4 picked; if none, narrate Active to Recovering only | Say only what the dot does |

## Slides (five at most)

The live site carries the middle two minutes, so slides 2 and 3 are backups that are only shown if the site fails.

| # | Title | On the slide | Shown when |
| --- | --- | --- | --- |
| 1 | Not the same tired | One line: "A fatigue score is one number for one person." Small logos or names: Garmin Body Battery, WHOOP, RISE, Readi. Team names. | 0:00 to 0:30 |
| 2 | How the map is made | One picture, left to right: hourly readings (HR, HRV, steps, temperature, hours awake) to Mapper to circles, then a rules step that names each circle Rested, Active, Recovering or Fatigued. | Backup, and for Q&A |
| 3 | Fatigue Map | Screenshot of the Room screen with the Live dot, and a screenshot of the Person day strip. Site URL. | Backup if the site fails |
| 4 | When one tired person is everyone's risk | Nursing shift, flight crew, sports team. "17 to 19 hours awake: some test performance at or below the 0.05% blood alcohol level (Williamson and Feyer, 2000)." | 2:15 to 2:45 |
| 5 | What this is, and is not | Left: new method, state map, group view, live band. Right: [8] people, [N] days, labels set by rules, no ground truth yet. Bottom: the one-sentence pitch and the URL. | 2:45 to 3:00, stays up for Q&A |

## Prepared answers

Each answer is about 20 seconds. Whoever knows the area best answers; do not add to a teammate's answer.

**How is this different from Garmin Body Battery or WHOOP?**
They give one person one number: Body Battery is 0 to 100 from heart rate variability, stress, sleep and activity, and WHOOP gives a recovery percentage each morning. We are not claiming to be more accurate than either. The difference is the shape of the answer: a named state instead of a number, the path you took to get there, and a whole group on one picture.

**What about RISE and Readi?**
RISE predicts your daily energy curve from sleep debt and body clock, so it is a forecast from sleep. Readi is the closest to our group view: it gives supervisors hour by hour fatigue predictions for a crew, built mainly from shift schedules. Ours is placed from what the body is doing now, heart rate and HRV, so a workout or a stressful afternoon moves you. We found nothing that combines a state map with a group view, but we only searched for a day.

**How do you know Fatigued really means fatigued?**
We do not have ground truth, and we say so. A circle is labelled Fatigued when its hours have low HRV, many hours awake and a heart rate that is high for the amount of movement. Those are known correlates of fatigue, not a measurement of it. Our chart shows HRV is lower in Fatigued than in Rested, but HRV is part of the rule, so that is a consistency check. The real test is to collect a sleepiness rating or a reaction time test alongside the band and see if the states predict it.

**Did the Fatigued state appear on its own, or did you define it?**
We defined it. On 8 people and 483 waking hours, Mapper did not produce a separate fatigue group. The map it drew is mostly a ring that follows time of day. The four names come from simple rules on each circle's averages, so the states are rule-labelled on the map, not discovered by it.

**Why Mapper instead of ordinary clustering?**
Clustering gives separate groups. Mapper also keeps the links between them, so you get paths, and a day becomes a route across the map. We have not shown that Mapper beats clustering on this data, and here its main structure is time of day. We chose it because the connected picture is the product.

**Eight people over a few days. Is this meaningful?**
As evidence, no. It is an illustration that the method runs end to end on real band data. And the days are hackathon days, with unusual sleep. With more people and weeks of data, each person gets their own baseline, the map stops shifting when one person is added, and the labels can be tested against outcomes.

**What happens with more data?**
Three things: personal baselines instead of group averages, a check that the map is stable, and a forecast, since you can count how often one state leads to another.

**Is the live dot really live?**
The band syncs to the wearer's phone, the phone to the Sensor Bio cloud, and our site asks the cloud about once a minute. End to end we measured about [N] minutes, and the site shows the age of the reading. The wearer has only today's data, so their dot is placed against the group's averages and is approximate.

**Privacy. Would I want my manager seeing this?**
Fair concern. Everyone on screen is under an alias, and the public code has no participant data in it. In a real deployment it would have to be opt in, shown to the person first, with a lead seeing only what the team agreed to share. It is not a medical device and makes no diagnosis.

**What is the health outcome?**
Fewer fatigue errors and injuries, by acting before them: swapping a task, a nap, ending a shift. We have not measured an outcome. The lab evidence that fatigue degrades performance is strong; whether this map changes behaviour is the next thing to test.

**What did you build this weekend?**
Everything shown: the data feed from the Sensor Bio export and API, the state engine on top of the team's Mapper pipeline, the website, and the live band link. We used Claude heavily to build it, and we say so if asked.

**Why hourly?**
The data is cleanest per hour and the map is built on hours. The live dot uses the newest reading placed on the nearest circle. A finer grid is future work.

## What we claim and what we do not

| We say | We never say |
| --- | --- |
| A new method: a state map with a group view | First fatigue tracker, first ever |
| "We found nothing like it" | "Nothing like it exists" |
| Different shape of answer from Body Battery and WHOOP | More accurate than anyone |
| [8] people, a few days, an illustration | Validated, proven, clinical |
| We named the states with rules that follow known correlates of fatigue | The map discovered a fatigue state, or measures fatigue |
| The live dot is approximate and shows its age | Real time |

## Fill in on Sunday

- [ ] [WEARER]: who wears the band
- [ ] [8]: number of participants on the map (say the real number, even if it is 5 or 6)
- [ ] Replay day: alias, day, workout time, hour they reach Fatigued, hours awake by then
- [ ] [SIX]: outlined disagreement hours on that day's strip
- [ ] [N] minutes: measured band to site delay
- [ ] Recheck the 483 waking hours figure if the data is re-exported
- [ ] Site URL on slides 3 and 5
- [ ] Backup video recorded and open in a tab

## Sources

- Garmin, Body Battery: https://www8.garmin.com/manuals/webhelp/venu/EN-US/GUID-87E1392B-2C55-40B7-A1FF-3AB9252DA0A0.html
- WHOOP, how recovery works: https://whoop.com/thelocker/how-does-whoop-recovery-work-101
- RISE: https://risescience.com/about-us
- Fatigue Science Readi: https://fatiguescience.com/how-it-works
- Williamson and Feyer (2000), Occupational and Environmental Medicine: https://pmc.ncbi.nlm.nih.gov/articles/PMC1739867
