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

- **Full-screen writing** — the Android status/navigation bars hide app-wide (sticky immersive, from boot — Home included) and the screen stays awake while writing; toggle **Full screen writing** in Stylus settings (browser falls back to the Fullscreen API)
- **14 themes** — Dark (default), White/Light, Ocean, Grape, plus 10 flowing-orb themes: Aurora Ambient, Ethereal Pearl (milky light), Cosmic Nebula (pitch-black OLED), Interactive Stylus Wave (orbs gently repel from your stylus tip as you write), Amber Horizon, Bioluminescent Abyss (orbs breathe slowly), Matcha & Morning Dew, Cyberpunk Fluid (fast orbs, electric glitch), Velvet Twilight and Monochrome Smoke. Pick from the **Theme** dots on Home or in editor settings; the choice applies app-wide and survives restarts. Behind everything, three soft colour orbs drift (tinted and timed per theme; kinetic repulsion auto-disables for reduced-motion users) — a calm moving background that never sits over the page itself
- **Smooth motion** — panels, sheets and menus slide on one springy easing curve, note cards glide in staggered, zoom buttons and page switches animate instead of snapping, and hiding the toolbars slides them away; everything settles instantly with `prefers-reduced-motion`
- **8 pens** — tap the chevron next to the pen button (or the keyboard): Pen (`P`), Ballpoint (`B`, fine steady biro line), Fountain pen (`F`, flex nib — thick downstrokes, thin upstrokes), Pencil (`N`), Brush (`R`, thickens with pressure/tilt and thins when flicked fast), Calligraphy (`C`, broad-edge nib — thick across the edge, hairlines along it), Marker (`M`) and Neon glow (`G`, glowing ink)
- **Shape tools** — Line, Rectangle, Ellipse, Arrow from the shapes chevron: drag on the page to draw, hold **Shift** for perfect squares/circles and horizontal/vertical lines; the droplet **Fill** button in the tool options fills rectangles/ellipses with the ink colour
- **Virtual ruler** — tap the ruler button, drag it around, twist the round knob to rotate: pen strokes snap perfectly straight along its angle, like a real straight-edge (position/angle remembered)
- **Washi tape** — drag to stick a serrated, patterned tape strip (stripes/dots/checker) in rotating colours; move it with the lasso, erase it like ink
- Pressure-sensitive line width (press harder → thicker ink) and tilt widening, with a **Pressure sensitivity** slider (50–200%) in Stylus settings — low keeps the line even and thin, high makes it expressive
- Every hardware pen sample is used (`getCoalescedEvents`); **Natural ink** draws a live midpoint curve with distance-smoothed pressure width and tapered ends, then replays that same curve when the pen lifts — sharp corners stay sharp, and Stylus settings can turn it off for the exact raw path
- **Palm rejection** — rest your hand on the screen; only the pen writes
- Flip the stylus to its **eraser end** to rub out ink
- A live pressure/tilt readout + brush cursor ring while you write
- **Stylus only** mode: finger/mouse drags pan the page instead of writing
- **Smooth writing engine** — strokes finish without a full-page replay (only the final curve tail is drawn on lift), shape drags preview from a one-time ink snapshot, paper textures and thumbnails are cached, and the background orbs get lighter on small screens — no hitching on busy pages or long notebooks
- **3-dots menu on every note card** — Home par har note ke neeche ⋯ button: Open, Rename, Favorite, Shared, Copy (duplicate), Move to folder, Backup download, Print/PDF aur Bin bhejre ka Delete — bina note khole; Bin tab me wahi menu Restore/Delete forever deta hai
- **21 papers** — Lined, Blank, Grid, Dots and Dark, plus Vintage Parchment, Kraft, Blueprint, Lined Diary (today's date drawn at the top), Blackboard, Whiteboard, Watercolor Wash, Japanese Washi, Cork Board, Starry Night (with moon), Sunset Glow, Ocean Calm waves, Forest, Retro Typewriter (seal watermark), Comic halftone and Onyx matte black
- **Custom Paper Builder** — in the Paper section, design your own paper: background colour, line style (blank/lined/grid/dots) and line colour; saved papers get their own swatch and can be edited or deleted from the builder
- Pinch to zoom, two-finger drag or Space+drag to pan, double-tap page to zoom

## Recordings, photos & files

- **Record** a note (or tap **+** in Sources) — browser mic recording is saved to the note and plays back in the panel
- **Scan / Take Photo / Choose Photos** imports an image onto a page; files and audio can be attached as sources
- **Add a Website** pastes a link: it becomes a note (or a Source link you can reopen)

## PDF import, Lasso, audio sync & OCR

- **Real PDF import** — pick a PDF (File, or attach from Sources) and each page
  becomes a writable notebook page (up to 20 pages per import, via PDF.js).
  Write on top of the printed page just like a scanned sheet.
- **Voice → Text** — in the recorder, tap 🎙 Voice → Text and speak; the words land on the page as typed text (also great with the audio-sync recording)
- **Handwriting fonts** — the Text tool gets 6 fonts (Caveat, Kalam, Patrick Hand, Shadows, Architects, Clean) from the font selector in the tool options
- **Search all handwriting** — sidebar **Search writing** reads every note with OCR (cached per page) and finds the word you type; tap a result to jump straight to that page
- **Templates** — create sheet adds ready **Cornell Notes**, **Weekly Timetable** and **Weekly Planner** pages with the grid already drawn
- **Boards countdown** — a widget on Home counts down to your Class 10 board exams (tap it to change the date; defaults to 15 Feb 2027)
- **My Countdowns** — add your own countdowns on Home with any title + date (Pre-board 2, result day, birthday…) as colourful day-tiles; tap a card to edit or delete it
- **Auto shapes** — a rough hand-drawn circle, rectangle, triangle or straight line snaps into the clean shape when you lift the pen (toggle in Stylus settings)
- **Stamps & stickers** — stamp tool with star/tick/cross/heart vector stamps and emoji stickers (🔥💡📚🎯…): tap the page to place, move with lasso, erase like ink
- **Voice commands** — ⋯ menu → Voice commands: say "pen", "blue", "undo", "new page", "record"… (device speech support required)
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

The debug APK is signed with the repo’s stable **stock debug key**
(`android/keystore/debug.keystore`, the public `androiddebugkey`/`android`
credentials). That shared signature is what lets sideloaded releases update
in place instead of failing with a signature mismatch on every CI build —
never use that key for a Play Store release. For Play, create your own
signing keystore and build a release AAB (`bundleRelease`) instead.

The app also updates itself on Android: it polls the latest GitHub
release’s `update.json`, and the update popup downloads the new APK in-app
(SHA-256 verified by the small native `NotePadUpdaterPlugin`) and opens the
Android installer. Android still requires one tap on **Install** there.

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

## Backup & restore

Notes live in the browser/app storage on your device. To keep a portable copy,
use **Backup all notes** (Home sidebar) or **Backup this note** (editor `⋯`
menu) to download a `.json` backup file, and **Import backup** (Home sidebar)
to restore it — imported notes always come back as fresh copies, never
overwriting what you already have. **Print / save as PDF** includes every page
of the notebook. Backups also carry your **Syllabus** trackers and folders.

## Syllabus tracker

The sidebar’s **Syllabus** section keeps one syllabus per subject (like a
folder for your course): add chapters, add topics under each chapter, tick
them off as you study, and watch per-subject and overall progress bars fill.
The sidebar badge shows your overall completion at a glance, and syllabuses
are saved with the library (and included in backups). A **Class 10 Pre-Board
2026** syllabus set (Maths, English, Science, Hindi, Sanskrit, Social
Science, AI, PAT — in exam-date order, with exam-date countdowns) is seeded
once on first launch; delete a subject and it stays deleted.

## Auto-update

The app checks for updates automatically — on load, every 5 minutes while
open, when the tab regains focus, and from **Check for updates** (Home sidebar
/ editor `⋯` menu).

- **Web/PWA:** it reads the server’s **`version.json`**. If newer, an **update
  popup** appears with the release notes and **Update now / Later** buttons
  (*Later* snoozes 24 hours unless the release sets `"force": true`).
  **Update now** clears the service-worker cache, unregisters the old worker,
  and reloads fresh, then shows a one-time **“What’s new”** popup.
- **Android APK:** the bundled `version.json` can’t change, so the app instead
  fetches `releases/latest/download/update.json` from GitHub (falling back to
  the Releases API). **Update now** downloads the new APK inside the app,
  verifies its SHA-256, and opens the Android installer — no browser download
  or file hunting; Android’s own **Install** tap is the only step left.
- A service worker (`sw.js`) caches the web app shell for offline use;
  `version.json` is always fetched network-only. The app is also installable
  (PWA) via `manifest.webmanifest`.

**Publishing a release:** bump the version in all three places — `latest` +
`releases` notes in `version.json`, `APP_VERSION` in `app.js`, and
`CACHE_VERSION` in `sw.js` — then deploy/push. CI builds the APK and attaches
`update.json` + `NotePad-Pro.apk` to the release; web users get the popup on
their next check and Android users get it automatically too.

## Shortcuts

| Key | Action |
|---|---|
| `P`, `B`, `F`, `N`, `R`, `C`, `M`, `G` | Pen, Ballpoint, Fountain, Pencil, Brush, Calligraphy, Marker, Neon |
| `E`, `T`, `H`, `L` | Eraser, Text, Pan, Lasso |
| `Del` | Delete lasso selection |
| `Space` + drag | Pan the page |
| `[` / `]` | Brush smaller / bigger |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |
| `0`, `+`, `-` | Fit page, zoom in/out |
| `PgUp` / `PgDn` | Previous / next page |
| `Esc` | Exit focus mode / close dialogs |
