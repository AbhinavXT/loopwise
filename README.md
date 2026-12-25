# Loopwise

Android app for the interview prep courses (system design, DSA, behavioural).
It bundles the website from the `interview-prep` repo and shows it in a WebView, so
it works offline.

- Pages are served from `https://appassets.androidplatform.net/site/` with
  `WebViewAssetLoader`, so `localStorage` (your ticks and stories) persists.
- A **Library** (app only) holds the 28 system design chapter notes with diagrams, the
  system design primer and its worked designs, and the DSA guides and checklists,
  readable offline. Course references such as "Notes ch. 4" or "binary_search, Part 2"
  become links into it (`scripts/app-links.js`).
- Links to other sites open in an in-app browser tab (Chrome Custom Tabs); YouTube
  links open in the YouTube app if it is installed. Back walks page history first.
- Pages call `window.LoopwiseApp.saveFile` / `copyText` for backups and copying;
  restoring uses the system file picker.
- App-only features that the public website doesn't have live in `scripts/app-site/`
  (copied to `assets/site/app/`): `extras.js`, loaded on every page, and the stats page.

## Update the bundled site

```sh
scripts/sync-site.sh            # copies the site and rebuilds the library (scripts/build-library.py)
./gradlew installDebug
```

The sync script also makes the Google Fonts stylesheet non-blocking; without that,
pages stay blank until the font request times out when the phone is offline. (The
`load` event still waits for that request, so app scripts must not wait for `load`.)
It also copies `scripts/app-site/` to `assets/site/app/`, adds `app/extras.js` to every
page and `library/cards.js` after each `data/cards.js`. Edit those sources, not the
copies under `assets/site/`.

The library is built from `~/abh/codehall/learn/sysdesign` (system-design-notes,
system-design-primer, dsa/patterns); it needs Python's `markdown` package and
ImageMagick (`magick`) to convert images to WebP. It is not part of the public website.

## Release APK

```sh
./gradlew assembleRelease && cp app/build/outputs/apk/release/app-release.apk dist/Loopwise-1.0.apk
```

Release builds are shrunk with R8 (about 16 MB). Locally they are signed with the debug
key; with `LOOPWISE_KEYSTORE_FILE`, `LOOPWISE_KEYSTORE_PASSWORD`, `LOOPWISE_KEY_ALIAS` and
`LOOPWISE_KEY_PASSWORD` set, they use that keystore instead. `src/main/keepRules/rules.keep` keeps the `LoopwiseApp` JavaScript bridge.

## GitHub releases

`.github/workflows/release.yml` builds a signed APK when a tag like `v1.1` is pushed and
attaches it to a GitHub release. The tag must match `versionName` in `app/build.gradle.kts`.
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
- Library: "Mark as read", read counts per group, "Continue reading", and full-text search across all 164 pages (`library/search.js`, loaded on first search).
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

## Tests

- `./gradlew testDebugUnitTest`: version comparison for the update check.
- Instrumented tests (`app/src/androidTest`): deep links, sharing a LeetCode link, the app
  scripts loading, the mock page and its data, the transcriber's talking time and silences,
  automatic backup files, widget numbers and the weekly summary.
  `./gradlew connectedDebugAndroidTest` **uninstalls the app afterwards, deleting its
  progress**, so don't run it on a phone you use. To keep the app installed:

  ```sh
  ./gradlew installDebug installDebugAndroidTest
  adb shell am instrument -w com.abhinavxt.loopwise.test/androidx.test.runner.AndroidJUnitRunner
  ```
