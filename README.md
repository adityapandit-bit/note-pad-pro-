# NotePad Pro — handwrite, type, record

A dark, tablet-style notes app (inspired by modern handwriting apps like Notewise):
a **Home library** of notes, a **“Let’s get started” create sheet**, and a
**stylus-first handwriting editor** with floating toolbars.

It's a single static site — HTML + CSS + vanilla JS, no build step, no dependencies.
Open it on a tablet and write with a stylus, Apple Pencil, S Pen, Surface Pen,
or a mouse/finger.

## Home

- Dark library with a sidebar (**Home / Ask / Discover / Tags**), time-based
  greeting (“Good afternoon — Anything on your mind?”), search, and an avatar pill
- Tabs: **All · Favorites · Shared · Bin**, sort by last modified / created / title,
  grid or list view, and folder (“Tags”) filtering
- Empty state: **Create your first note** — Handwrite, Type, Record, File, Scan, Website
- Blue **+** button opens the create sheet:
  *Handwrite · Record · Type · File (PDF, images, audio…)*, plus
  **Take Photo, Scan Documents, Choose Photos, Add a Website**, and **Folder**
- Notes are cards with a page thumbnail, type colour dot, date and page count.
  Deleted notes go to the **Bin** (restore or delete forever from there)

## Editor

- Dark canvas with floating pill toolbars: undo/redo, pan, **pressure-sensitive pen**,
  pencil, marker, eraser, image insert, text — plus a colour/size pill underneath
- Left note panel: editable title + timestamp, an **Overview** card (builds a summary
  page from your typed text), **Sources** (pages, recordings, websites & files —
  attach more with **+**), paper styles, and stylus settings
- **Ask this note…** bar (or the mic button for voice) searches your typed text offline
- `⋯` menu: Favorite, Shared, Export PNG, Print/PDF, Fullscreen, Help;
  eye button = focus mode (Esc exits), `^` collapses the toolbars
- Back arrow returns to Home; everything auto-saves on the device

## Stylus writing

- Pressure-sensitive line width (press harder → thicker ink) and tilt widening
- Every hardware pen sample is used (`getCoalescedEvents`); **Natural ink** draws a live midpoint curve with distance-smoothed pressure width and tapered ends, then replays that same curve when the pen lifts — sharp corners stay sharp, and Stylus settings can turn it off for the exact raw path
- **Palm rejection** — rest your hand on the screen; only the pen writes
- Flip the stylus to its **eraser end** to rub out ink
- A live pressure/tilt readout + brush cursor ring while you write
- **Stylus only** mode: finger/mouse drags pan the page instead of writing
- Pinch to zoom, two-finger drag or Space+drag to pan, double-tap page to zoom

## Recordings, photos & files

- **Record** a note (or tap **+** in Sources) — browser mic recording is saved to the note and plays back in the panel
- **Scan / Take Photo / Choose Photos** imports an image onto a page; files and audio can be attached as sources
- **Add a Website** pastes a link: it becomes a note (or a Source link you can reopen)

## PDF import, Lasso, audio sync & OCR

- **Real PDF import** — pick a PDF (File, or attach from Sources) and each page
  becomes a writable notebook page (up to 20 pages per import, via PDF.js).
  Write on top of the printed page just like a scanned sheet.
- **Lasso tool (`L`)** — circle strokes/text/images to select them: drag to move,
  drag the corner handle to resize, duplicate or delete (keyboard `Del`). Fully undoable.
- **Audio ↔ writing sync** — strokes written while a recording runs are timestamped
  and linked to it. The recording shows a waveform with amber markers where you wrote;
  tap a marker to jump the audio there and highlight that writing (all synced strokes,
  across pages).
- **Handwriting → Text (OCR)** — lasso some handwriting and tap *Handwriting → Text*
  (or recognize the whole page from the `⋯` menu). Tesseract OCR with English,
  Hindi, or English+Hindi models; edit the result in the popup and insert it as
  typed text on the page. First run downloads the language model (needs internet),
  after that it works from the browser cache.

> PDF.js and Tesseract.js load from CDN on first use. Everything else — notes,
> ink, recordings, PDF page images — is stored locally in the browser
> (`localStorage`); very large PDFs may hit the browser storage quota.

## Android APK (Capacitor)

The repo includes a ready Capacitor Android project (`android/`, app id
`com.notepadpro.app`, min Android 7 / API 24). It wraps the same web app —
the APK is the web build inside a native shell.

**Easiest — Android Studio (recommended):**

```sh
git clone -b arena/311627cd-note-pad-pro https://github.com/adityapandit-bit/note-pad-pro-.git
cd note-pad-pro-
npm install
npm run cap:sync
```

Then open the `android/` folder in **Android Studio** (latest version; it
bundles JDK 21 and will offer to install Android SDK 36), wait for Gradle
sync, and use **Build → Build APK(s)**. The APK lands at
`android/app/build/outputs/apk/debug/app-debug.apk` — copy it to your phone
and tap to install (allow “install from unknown apps” for your file manager).

**Command line (needs JDK 21 + Android SDK):**

```sh
npm install
npm run apk:debug   # builds www, syncs, then ./gradlew assembleDebug
```

The debug APK is signed with the debug key — perfect for personal use.
For a Play Store release build you’d create a signing keystore and build
a release AAB (`bundleRelease`) instead.

> No Android Studio handy? The web app is also installable as a PWA:
> serve it over http(s), open it in Android Chrome, and use
> **⋮ → Install app** to put NotePad Pro on the home screen.

## Run it

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Or just open `index.html` in a browser. Your previous single-notebook save
(`notepad-pro-v1`) is migrated automatically into the new library.

## Auto-update

The app checks the published **`version.json`** automatically — on load, every
5 minutes while open, when the tab regains focus, and from **Check for updates**
(Home sidebar / editor `⋯` menu).

- If the server version is newer, an **update popup** appears with the release
  notes and **Update now / Later** buttons. *Later* snoozes it for 24 hours
  (unless the release sets `"force": true`).
- **Update now** clears the service-worker cache, unregisters the old worker,
  reloads fresh, and then shows a one-time **“What’s new”** popup.
- A service worker (`sw.js`) caches the app shell for offline use; `version.json`
  is always fetched network-only so updates are seen immediately. The app is also
  installable (PWA) via `manifest.webmanifest`.

**Publishing a release:** bump the version in all three places — `latest` +
`releases` notes in `version.json`, `APP_VERSION` in `app.js`, and
`CACHE_VERSION` in `sw.js` — then deploy. Users get the popup on their next check.

## Shortcuts

| Key | Action |
|---|---|
| `P` / `B`, `N`, `M`, `E`, `T`, `H`, `L` | Pen, Pencil, Marker, Eraser, Text, Pan, Lasso |
| `Del` | Delete lasso selection |
| `Space` + drag | Pan the page |
| `[` / `]` | Brush smaller / bigger |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |
| `F`, `+`, `-` | Fit page, zoom in/out |
| `PgUp` / `PgDn` | Previous / next page |
| `Esc` | Exit focus mode / close dialogs |
