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

## Update the bundled site

```sh
scripts/sync-site.sh            # copies the site and rebuilds the library (scripts/build-library.py)
./gradlew installDebug
```

The sync script also makes the Google Fonts stylesheet non-blocking; without that,
pages stay blank until the font request times out when the phone is offline.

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
