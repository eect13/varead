# Varead

A calm, fast, **Gestalt-designed** e-book & document reader built with **Tauri v2**, **Rust**, and **React + TypeScript + Vite** — combining SumatraPDF's lightness with a multi-pane reading desk, realistic 3D page turns, offline Read Aloud, and full annotation tools.

- **Product Page:** https://eect13.github.io/varead/
- **Download Windows Installers (v0.1.0 Backup):** https://github.com/eect13/varead/releases/tag/v0.1.0
  - `Varead_0.1.0_x64-setup.exe` (NSIS Setup, recommended)
  - `Varead_0.1.0_x64_en-US.msi` (Windows Installer MSI)

## 1-Click Web Preview (No Rust Required)
- **Windows:** Double-click [`preview.bat`](preview.bat)
- **PowerShell:** Run `./preview.ps1`
- **Terminal:** `npm.cmd run preview:web`

The app opens on a neutral **Home & Instructions Guide** listing all supported formats, functions, and keyboard shortcuts (no sample books cluttering your Library). Drop any local file onto the window or press `Ctrl+O` to begin reading.

## Supported Formats (16+ E-Book & Document Types)
- **E-Books:** `.epub`, `.mobi`, `.prc`, `.azw`, `.azw3`, `.kf8`, `.fb2`, `.fb2.zip` (DRM-free)
- **Fixed Layout:** `.pdf` (HiDPI PDF.js + selectable `TextLayer` + Smart Dark Mode), `.xps`, `.oxps`
- **Comics & Manga:** `.cbz`, `.cbt` (pure-TS TAR reader), `.cbr` (ZIP-magic fallback + clear RAR notice)
- **Manuscripts & Web:** `.docx` (mammoth), `.rtf` (state-machine decoder), `.html`, `.htm`, `.xhtml`, `.md`, `.markdown`, `.txt`, `.log`

## Mareader-Inspired Study & Desk Features
- **1 / 2 / 3 / 4-Pane Reading Desk** with responsive viewport guard (`< 760px` → 1 pane, `< 1080px` → max 2 panes, `>= 1080px` → full 3–4 pane grid)
- **CEFR Vocabulary Shading** (`Off` / `B1+` / `B2+` / `C1+` / `C2`) directly inside reflowable books
- **Unified Dictionary + AI-in-Context Word Card** sharing one calm header (headword, colour-matched CEFR badge, part of speech, IPA, audio pronunciation, Save to Vocab)
- **AI Provider & Searchable Model Picker** supporting **Offline Study Helper**, **Ollama**, **LM Studio**, **OpenAI / BYOK**, or any OpenAI-compatible endpoint
- **Vocabulary Deck Sidebar Tab** with Anki TSV export (`varead-vocab-anki.tsv`)
- **Vertical CJK (RTL columns) & Horizontal RTL** writing direction toggle
- **Sentence Follow-Along Read Aloud** capsule with sentence preview, step buttons, speed, and voice selector

## Logo & Gestalt Design
- **Wireframe Book + Central "V":** Minimal stroke-only open-book wireframe on a deep ink squircle with layered page contours and a bold teal-emerald **"V"** anchored inside the center spread so it stays crisp down to `16×16` favicon size.
- **Figure–Ground, Proximity & Common Region:** Four unified themes (`Paper`, `Sepia`, `Slate`, `OLED`) and four grouped toolbar clusters keep attention on the page.

Icons regenerate from vector geometry via `node scripts/generate-icons.mjs` into `src-tauri/icons/`.

## Tauri v2 Desktop Commands
```bash
# Development desktop window
npm.cmd run tauri:dev

# Run Rust backend unit tests
npm.cmd run test:rust

# Production build
npm.cmd run tauri:build
```

## Keyboard Shortcuts
| Shortcut | Action |
| --- | --- |
| `Ctrl+O` | Open local document |
| `Ctrl+K` | Command Palette |
| `Ctrl+F` | Search inside active document |
| `Ctrl+B` | Toggle sidebar |
| `Ctrl+\` | Toggle Split Desk |
| `Z` / `F11` | Zen reading mode |
| `←` / `→` | Previous / next page |
| `+` / `-` / `0` | Zoom in / out / reset |
| `Right-Click` | Context menu (viewport-clamped) |
| `Esc` | Dismiss menu, popover, search, or Zen Mode |

## Quality, Readiness Audit & Roadmap
- [`docs/AUDIT_AND_ROADMAP.md`](docs/AUDIT_AND_ROADMAP.md) — full engineering hygiene audit, resolved bugs, readiness verdict, known caveats, and P0/P1/P2 roadmap.
- [`docs/UI_UX_BUG_CHECKLIST.md`](docs/UI_UX_BUG_CHECKLIST.md) — anti-clipping, anti-overlap, rendering, memory, and persistence checklist alongside a comparison with SumatraPDF and Mareader.
