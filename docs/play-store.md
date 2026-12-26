# Publishing Loopwise on Google Play

Everything the store needs from the code side is ready. Creating the developer account,
filling in the Play Console forms and submitting are yours to do. Play's rules change;
where this page says "check", look at the Play Console's current wording.

## What's ready

- **The bundle.** Every release tag builds `Loopwise-<version>.aab` (Play's format) next
  to the APK, signed with the release keystore, and attaches it to the GitHub release.
  Locally: `./gradlew bundleRelease`.
- **Privacy policy:** https://loopwise-prep.vercel.app/privacy/ covers the app's
  permissions and every service it talks to.
- **Updates:** when Play installed the app, the GitHub update check and its button are off
  (`UpdateCheck.fromPlay`), because Play doesn't allow apps to update themselves another way.
- **Permissions:** none that need a Play declaration form. No foreground services, exact
  alarms, SMS, call log, location or package installs.
- **Package name:** `com.abhinavxt.loopwise`. It can never change once the app is on Play.

## Steps

1. **Create a developer account** at https://play.google.com/console ($25 once). Google
   verifies your identity, which can take a few days.
2. **Create the app:** name "Loopwise", default language English, App (not game), Free.
3. **Signing: decide before the first upload.** Play re-signs apps with its own app signing
   key. If you let Play generate that key, Play installs and GitHub APKs carry different
   signatures, so moving a phone from one to the other means uninstalling first, which
   deletes its progress (export a backup first). To keep one signature for both, choose to
   upload your own app signing key and give Play the existing release keystore (the Play
   Console walks you through exporting it with its PEPK tool). Either way, keep the
   keystore and its passwords safe; you can't replace a lost key without Google's help.
4. **Testing before production.** New personal developer accounts must run a closed test
   with a minimum number of testers (12 at the time of writing) for 14 days before they
   can publish to production. Check the current requirement in the Console. Upload the
   `.aab` to the closed testing track and invite testers by email or Google Group.
5. **Fill in the forms** below, add the graphics, then send the release for review.

## Store listing

**App name** (30 characters max):

> Loopwise: Interview Prep

**Short description** (80 max):

> System design, DSA and behavioural interview prep that works offline.

**Full description** (4,000 max):

> Loopwise is a study companion for software engineering interviews. It brings together
> three courses, spaced-repetition flashcards, a problem log and timed mock interviews,
> and it works offline.
>
> SYSTEM DESIGN
> A week-by-week course from the fundamentals to full designs, with an offline library
> of chapter notes, diagrams and worked designs.
>
> DATA STRUCTURES AND ALGORITHMS
> 32 patterns, each with the problems that teach it, a guide and a checklist. Log every
> problem you solve and Loopwise schedules re-solves so patterns stick. Import your recent
> accepted solutions from LeetCode.
>
> BEHAVIOURAL
> Write STAR stories, tag them by company values, and practise answering out loud against
> a timer. Record your answers and play them back.
>
> MOCK INTERVIEWS
> Coding, system design, behavioural, estimation and deep-dive rounds with a phase timer,
> follow-up questions, hints, a code box that runs your solution against test cases, and a
> whiteboard. Recordings show your talking time, pauses and filler words. Do Not Disturb can
> silence notifications while a round runs.
>
> FLASHCARDS
> Hundreds of cards from the courses and the library, reviewed with spaced repetition.
> Review a card straight from the home screen widget.
>
> A DAILY PLAN
> Add your interview dates and Loopwise counts down, plans each day from what is due and
> your weakest patterns, and shifts to mock rounds and re-solves in the final two weeks.
> A daily reminder says what is waiting.
>
> OPTIONAL: CLAUDE
> With your own Anthropic API key, Claude can ask follow-up questions during a mock
> round, give feedback afterwards, explain a flashcard, and write new practice problems
> for your weak spots. Without a key, everything else works.
>
> PRIVATE BY DEFAULT
> No accounts, no ads, no analytics. Your progress stays on your phone, with automatic
> backups to a folder you choose. Transcripts are made on the phone.

**Category:** Education. **Tags:** pick from Play's list (for example Education, Productivity).

**Contact details:** an email address is required; it is shown publicly on the listing.
A website is optional: https://loopwise-prep.vercel.app

**Graphics:**

| Asset | Size | Notes |
| --- | --- | --- |
| App icon | 512 × 512 PNG | Export from `icon.svg` in the interview-prep repo, or the launcher icon |
| Feature graphic | 1024 × 500 PNG or JPG | Required |
| Phone screenshots | 2 to 8, 16:9 or 9:16, at least 1080 px on the short side for promotion | Suggested: home plan, a course page, a mock round, flashcards, the widget |

## App content forms

**Privacy policy:** https://loopwise-prep.vercel.app/privacy/

**Ads:** No.

**App access:** All functionality is available without special access (no login). Claude
features need the user's own API key; say that they are optional.

**Target audience:** 18 and over. Not designed for children.

**Content rating questionnaire:** category "Reference, News, or Educational". No violence,
sexual content, profanity, drugs, gambling or user-to-user communication. Expect an
"Everyone" / PEGI 3 rating.

**News app:** No. **Government app:** No. **Financial features:** None. **Health:** None.

**Data safety.** The form is about data that leaves the phone. Suggested answers (check
them against the current form):

- *Does your app collect or share any of the required user data types?* **Yes**, because
  of the optional features below. Data stays on the device otherwise, and Google's
  definition doesn't count data processed only on the device.
- *Is all collected data encrypted in transit?* **Yes** (HTTPS only).
- *Can users request that data be deleted?* There is no account or server; say that
  uninstalling removes everything and that nothing is stored by the developer.
- Types to declare, each **optional**, **not shared for advertising**, purpose **App
  functionality**:
  - *Audio: voice or sound recordings*: not collected. Transcripts are made on the phone,
    and recordings stay on the phone (or the backup folder the user picks). Answer "not
    collected" unless the form treats on-device processing differently.
  - *App activity / other user-generated content*: **shared with Anthropic** when the user
    turns on Claude with their own key: the question, their code, sketch, notes or
    transcript for that request. Optional.
  - *Personal info: user IDs*: the LeetCode username is sent to LeetCode, only when the
    user imports. Optional.
  - *Calendar events*: read on the phone to find interview dates; nothing is sent. Answer
    "not collected" (on-device only).
- The update check asks GitHub for the latest release number and is off for Play installs.

## After publishing

- Keep releasing by tag as before; upload each new `.aab` to Play (or automate it later
  with a service account and the Play Developer API).
- `versionCode` must go up with every upload; the release workflow already checks that
  the tag matches `versionName`.
