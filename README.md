# Loopwise

Android app for the interview prep courses (system design, DSA, behavioural).
It bundles the website from the `interview-prep` repo and shows it in a WebView, so
it works offline.

- Pages are served from `https://appassets.androidplatform.net/site/` with
  `WebViewAssetLoader`, so `localStorage` (your ticks and stories) persists.
- A **Library** starts with two step-by-step courses (system design and DSA, from zero to
  whole systems and problems), then holds the 28 system design chapter notes with diagrams, the system
  design primer and its worked designs, our notes on the course's weekly papers and
  blogs, open-licensed references (Google SRE book chapters, Karan Pratap Singh's
  course, Kafka, vLLM and Triton docs), and the DSA guides and checklists, readable
  offline. Course references such as "Notes ch. 4" or "binary_search, Part 2" become
  links into it (`scripts/app-links.js`). The public website publishes everything but
  the chapter notes (`build-library.py --site`); the chapter notes, which summarise Alex
  Xu's books, stay in the app only.
- Links to other sites open in an in-app browser tab (Chrome Custom Tabs); YouTube
  links open in the YouTube app if it is installed. Back walks page history first.
- Pages call `window.LoopwiseApp.saveFile` / `copyText` for backups and copying;
  restoring uses the system file picker.
- The pages call phone features through `window.LW_PLATFORM`, which
  `scripts/app-site/platform.js` sets before `common/lw.js` loads: saving and sharing
  files, speech, on-device transcripts, recordings, the calendar, mock-round state and
  Claude. On the website the same calls fall back to browser features.
- App-only additions live in `scripts/app-site/` (copied to `assets/site/app/`):
  `platform.js`, `extras.js` on every page, and `home.js`, `log.js` and `mock.js` for
  those pages.

## Update the bundled site

```sh
scripts/sync-site.sh            # copies the site and rebuilds the library (scripts/build-library.py)
./gradlew installDebug
```

The sync script also makes the Google Fonts stylesheet non-blocking; without that,
pages stay blank until the font request times out when the phone is offline. (The
`load` event still waits for that request, so app scripts must not wait for `load`.)
It also copies `scripts/app-site/` to `assets/site/app/`, adds `app/platform.js` before
`common/lw.js` and `app/extras.js` before `</body>` on every page (and fails if a page is
missing `platform.js`). Edit those sources, not the copies under `assets/site/`.

The library is built from `~/abh/codehall/learn/sysdesign` (system-design-notes,
system-design-primer, dsa/patterns, reading); it needs Python's `markdown` package and
ImageMagick (`magick`) to convert images to WebP. `reading/notes/` holds our own notes on
the course's reading, each listing its sources in front matter; `reading/basics/` holds the
two step-by-step courses, one page per file (`COURSES` in `build-library.py` sets the stages
and their order); `reading/mirrors/` holds
open-licensed docs, downloaded again with `scripts/fetch-reading.py` (credits and licences
are in `MIRRORS` and `MIRROR_CREDITS` in `build-library.py`). For the website, run
`python3 scripts/build-library.py --site <interview-prep>` (it writes `<interview-prep>/library`),
then `node scripts/build-site.mjs` in the interview-prep repo.

## Release APK

```sh
./gradlew assembleRelease   # app/build/outputs/apk/release/app-release.apk
./gradlew bundleRelease     # app/build/outputs/bundle/release/app-release.aab, for Google Play
```

Release builds are shrunk with R8 (about 16 MB). Locally they are signed with the debug
key; with `LOOPWISE_KEYSTORE_FILE`, `LOOPWISE_KEYSTORE_PASSWORD`, `LOOPWISE_KEY_ALIAS` and
`LOOPWISE_KEY_PASSWORD` set, they use that keystore instead. `src/main/keepRules/rules.keep` keeps the `LoopwiseApp` JavaScript bridge.

## GitHub releases

`.github/workflows/release.yml` runs the tests (`tests.yml`) when a tag like `v1.1` is
pushed, then builds a signed APK and a Play bundle (`.aab`) and attaches both to a GitHub
release. If the tests fail, nothing is released. The tag must match `versionName` in `app/build.gradle.kts`.
It needs four repository secrets:

| Secret | Value |
| --- | --- |
| `KEYSTORE_BASE64` | the keystore file, base64-encoded (`base64 -i loopwise-release.jks \| pbcopy`) |
| `KEYSTORE_PASSWORD` | keystore password |
| `KEY_ALIAS` | key alias |
| `KEY_PASSWORD` | key password |

To release: bump `versionCode` and `versionName`, commit, then
`git tag v1.2 && git push origin main v1.2`.

## Version 1.1

- Practice tools from the website (flashcards, mock interviews, problem log) and the home page's Today panel, all offline.
- Library: "Mark as read", read counts per group, "Continue reading", and full-text search across all 205 pages (`library/search.js`, loaded on first search).
- Daily reminder: set on the home page; the notification says how many cards and re-solves are due. `Reminders.kt` uses an inexact daily alarm (no exact-alarm permission), re-armed on boot, app update and app start.

## Version 1.2

- Automatic backup: every change to your progress is saved to `files/progress.json`
  (plus 14 daily copies), included in Android Auto Backup. If the app's storage comes
  back empty, the pages restore it. Optionally a copy is kept in a folder you choose
  (`Loopwise backup.json`), with copies of your last 20 recordings; "Restore from backup"
  accepts that file. "Download progress backup" now saves everything (Library, interviews,
  settings) in the website's format, and restoring it brings all of it back.
- Sync between devices: with a folder chosen, each device writes `Loopwise sync <id>.json`
  there and merges the others' when the app opens. Something else has to keep the folder
  in sync between devices (Syncthing, or a cloud storage app that offers folders through
  the system picker). Lists and ticks are combined, other values take the newest change;
  a deletion on one device can come back from another.
- Home screen widget: cards due, re-solves due and the streak. The pages send an 8-day
  forecast, so the numbers stay right on days the app isn't opened.
- Launcher shortcuts: Practice, Problem log, Continue reading, Search library.
- Reminder: tapping opens the work that is due; Review / Re-solve / Snooze 1 hour buttons.
- Share a problem link (browser, LeetCode app) to Loopwise to log it; LeetCode links set
  the pattern.
- Update check: once a day against the latest GitHub release, and on demand from the
  home page.
- Library: bookmarks, notes per page, "continue from" the last heading, tap a diagram to
  zoom (pinch, double-tap, Back to close), text size and reading width.
- Library flashcards: one card per section of the chapter notes, added to a "Library"
  deck when you mark the chapter as read (`library/cards.js`, built by `build-library.py`).
- Record behavioural answers against the timer, and optionally a whole mock round; play
  them back on the page.
- Mock rounds: an ongoing notification with the phase and clock, the screen kept on, and
  rotating the phone no longer restarts the page.
- Stats page (Practice → Stats): study-day heatmap, the week ahead, course and library
  progress, weakest patterns, repeated mistakes, decks and mock scores.
- Mock rounds keep what you make: a code box in coding rounds and a whiteboard (pen, box,
  arrow, undo) in design rounds, saved with the round next to any recording.
- Interview dates on the home page: a countdown there and on the widget, and in the last
  14 days a final-stretch plan (re-solves and mock rounds, no new topics).
- Focus company (defaults to your first interview's): preselected in behavioural practice
  and mock rounds, and today's design and behavioural questions come from it. The course
  has no per-company LeetCode lists, so problems stay pattern-based.
- Today's plan on the home page: unlogged problems from your weakest patterns (or new
  patterns in course order), re-solves due, a design question and a behavioural question.
- Score recorded behavioural answers with the page's rubric; the list shows your recent
  average against the five before.
- Weekly summary notification on Sundays (at the reminder time, or 18:00), opening the
  stats page.
- Library: highlights (select text, tap Highlight; tap one to remove; listed on the index),
  Listen (Android text-to-speech, paragraph by paragraph, speed in the Aa panel), and a
  contents sidebar on wide screens. YAML front matter no longer shows at the top of the
  DSA guides.
- Flashcards: Read aloud reads each question and then its answer.
- Quick Settings tiles, also usable from the lock screen: Flashcards (with the count due)
  starts today's cards; 3-min question opens a behavioural question with the timer running.
- Tablets: today's cards beside the deck list; the library index in two columns.

App-only web code is in `scripts/app-site/`: `extras.js` (backup, sync, numbers for the
widget and notifications, sharing) loads on every page and loads `home.js` or
`practice.js` where needed; `practice.js` (recordings, transcripts) loads `mock.js` on the
mock interview page. Note: in this WebView CSS `vh` units resolve to 0; use
`top`/`bottom` instead.

## Version 1.3

Mock interviews (the page itself lives in the interview-prep repo; see its README for
the new round types, follow-ups, hints, interviewer mode, test runner, weak-spot picking
and history views). In the app:

- Recordings are marked with phase changes, follow-ups and hints: tap a chip to jump there.
- Transcript and speaking habits, for any recording: the phone decodes the recording and
  measures talking time and silences over 3 seconds from the audio; with on-device speech
  recognition (Android 13+), it also transcribes it (fed at 4x real time) for words a
  minute and filler words. No audio leaves the phone (`Transcriber.kt`).
- Whiteboard: text, ready-made components (client, load balancer, service, cache,
  database, queue, CDN, object storage), move and rename, and save as a PNG.
- AI interviewer (`AiInterviewer.kt`, using the official Java SDK `anthropic-java`):
  with your own Claude API key, Claude asks the follow-ups during a round (from the
  question, your code and your sketch) and writes feedback afterwards (adding the
  transcript, rubric ticks and pacing). Model `claude-opus-5-6`, which needs 30-day data
  retention on the key's organization; server-side refusal fallbacks are on. The key is
  in the app's private `ai` preferences, which backups leave out, and is never given to
  the pages.
- Final stretch: the home plan says whether today's mock round is done, a rest day, or
  due, and suggests the round type that is weakest or due back.

The SDK adds under 1 MB to the release APK (18.3 MB, from 17.5 MB). `app/proguard-rules.pro` silences R8 about AutoValue
(referenced by OpenTelemetry); the SDK's GraalVM config is excluded, and code is stored
compressed in the APK.

## Version 1.4

Shared with the website (the pages live in the interview-prep repo; see its README):
today's plan and interview countdown, the stats page, company pages, search across the
courses, the whiteboard and recorder on the mock page, more coding problems with test
runs, explanations and new practice from Claude, and installing the site for offline use.
In the app:

- **Voice mock interview:** Claude, or the built-in question, is read aloud; your answer
  is transcribed live on the phone (`LiveTranscriber.kt`, on-device speech recognition fed
  from the page's microphone stream), and spoken follow-ups react to what you said.
- **LeetCode import** (problem log): enter a LeetCode username and the app reads its 20
  most recent accepted submissions from LeetCode's public API (`LeetCode.kt`). Pick the
  ones to add; the pattern is pre-picked when the course lists the problem, and re-solves
  are scheduled as for problems you log by hand.
- **Calendar:** "Find interviews in my calendar" on the home page reads the next 180 days
  of events (with permission) for titles that look like interviews (`Calendars.kt`);
  mock rounds and re-solve sessions can be added to the calendar app.
- **Do Not Disturb during a round** (`QuietRounds.kt`): with access granted, notifications
  are silenced while the timer runs, and your previous setting comes back on pause, at the
  end, or if the app is closed.
- **Flashcard widget** (`CardWidget.kt`): flip and grade the next due card on the home
  screen. Grades are applied the next time the app opens.
- **Smarter reminders:** the daily reminder says what is due (cards, re-solves, a mock
  round in the final stretch) and opens the page for it. With the daily reminder on (set
  before 19:30), a nudge at 20:30 warns that a streak of 2+ days ends at midnight, only on
  days you haven't studied yet.
- **Share a round:** a finished mock round becomes an image (score, pacing, feedback,
  sketch) for the share sheet.
- **Explain with Claude** on flashcards and on selected text in the Library, and a
  **Highlights** deck made from your Library highlights.
- Play installs: the GitHub update check is off when Google Play installed the app, as
  Play requires. See [docs/play-store.md](docs/play-store.md) for publishing.

## Tests

- `./gradlew testDebugUnitTest`: version comparison for the update check.
- Instrumented tests (`app/src/androidTest`): deep links, sharing a LeetCode link, the app
  scripts loading, the mock page and its data, the transcriber's talking time and silences,
  automatic backup files, widget numbers, the weekly summary (`AppTest`), and the daily and
  evening reminder text, the flashcard widget and its grades reaching the pages, LeetCode
  parsing and the Claude request (`FeaturesTest`).
- `.github/workflows/tests.yml` runs both on an emulator on every push to `main`, on pull
  requests, and before every release.
  `./gradlew connectedDebugAndroidTest` **uninstalls the app afterwards, deleting its
  progress**, so don't run it on a phone you use. To keep the app installed:

  ```sh
  ./gradlew installDebug installDebugAndroidTest
  adb shell am instrument -w com.abhinavxt.loopwise.test/androidx.test.runner.AndroidJUnitRunner
  ```

## Version 1.5

**Active learning in the Library** (`scripts/library/learn.js`, copied into the library by
`build-library.py`; it shares `lw-lib-v1` with `lib.js` through `window.LWLib`):

- **Recall checks:** at the end of each section (an h2 or h3 with enough text), "Recall check"
  blurs the section; write or say what you remember, then show it and grade yourself. Missed or
  partial sections become cards in a new **Your recall gaps** deck. With an AI set up, it can
  grade what you wrote and list what you left out. Turn them off in the Aa panel.
- **Blurt it:** marking a page as read (or the "Blurt it" button) opens "Lock it in": write
  everything you remember while the page is blurred, then check it yourself (tick the sections you
  covered) or with the AI (score, what you recalled, missed points and mistakes, each missed point
  or mistake becoming a recall-gap card).
- **Sharper cards:** a section that lists named things ("**CDN:** caches …") now gets one card
  per thing ("What does it say about CDN?") instead of one "key points" card: 500 term cards
  across the chapters and primer. The AI can also write quiz cards for any page (questions and
  fill-in-the-blanks), which replace that page's built-in cards. Cards you already studied are
  kept, so no progress is lost.
- **Spaced re-reading:** a page you have read comes back for review 3, 10, 30 and 90 days later:
  a banner on the page, a "Due for review" list on the Library index and a "Library review" item
  in today's plan. A blurt on a due page counts as the review. Pages read before this version
  come back three a day, oldest first.
- Sync merges the new fields (`rc`, `blurt`, `qc`, `gaps`, `rv`) like notes: the later change wins.

**Choice of AI provider:** Claude, **Gemini** (free key from Google AI Studio, default model
`gemini-flash-latest`), **Groq** (free key, `llama-3.3-70b-versatile`) or any OpenAI-compatible
API (OpenRouter, OpenAI, a local server) with your own base URL and model. Pick it in any AI
settings box; the model can be changed for each provider. In the app, requests for all providers
go through `AiInterviewer.kt` (Claude through the Java SDK, the others over plain HTTPS), and each
provider's key stays in the app's private `ai` preferences. Providers without schema enforcement
are told the JSON shape in the prompt, and their replies are parsed even when wrapped in a code
fence. On the website the keys are in the browser's storage (`ai-key-*`), as Claude's was.

Also fixed: the Library's Aa panel showed even when closed.

## Version 1.5.1

- The plan week counts from a start date you choose (Start today, Start on Monday, or a date;
  kept in `lw-plan-v1`, so it is in backups and sync) instead of a fixed 23 November 2026, which
  showed week 5 to someone who had not started. The DSA page marks no current week until it is set.
- Device tests: the reminder tests wait for a page closed by an earlier test to finish writing
  its numbers, which made one of them fail now and then on CI.

## Version 1.6

The Library now starts with two courses that go from single parts, through small problems that
combine them, to whole systems. "Next" at the end of each page leads through all stages.

- **System design course** (114 pages): 18 lessons on the basics; 14 small problems with exercises
  and one shop that grows in seven steps; 36 worked designs from easy to hard (the URL shortener
  in lesson 20, the others a page each); deeper topics, with 11 pages on the ideas behind research
  papers (consensus, chain replication, transactions, Byzantine faults, formal verification and
  more, with their sources); and the other interview rounds: machine learning design (4 lessons,
  6 worked designs) and low-level design (4 lessons, 11 problems in C++).
- **DSA course** (12 lessons): the structures one by one, then ten small problems that need two at
  once, then one hard problem from first thought to finished code.
- All pages have recall checks, flashcards (system design) and offline search, as the rest of the
  Library does.

## Version 1.7

The app has the website's new design (the frame is described in the website's README).

- **Menu**: every page has a menu with the nested course: stages, chapters and lessons, with ticks
  for what you have read and the current lesson marked. It stays open beside the page on tablets. Back closes it on phones.
- **Course pages** show one section at a time, with Next and Previous, and start with the
  course's full lesson list.
- **Lessons** have an "On this page" list, and the Library page shows what is inside what.
