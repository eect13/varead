# Varead UI/UX Anti-Bug, Clipping & Overlap Checklist

This checklist captures potential unwanted behaviors inspired by real-world pain points in **SumatraPDF** and **Mareader**, plus the exact architectural guarantees built into **Varead** to prevent them.

---

## 1. Layout Clipping & Overflow Prevention
- [x] **No double scrollbars or shell overflow:** `.app-shell` locks to `width: 100vw; height: 100dvh; overflow: hidden;` so only the document viewport and sidebar list scroll independently.
- [x] **Flex/Grid shrinkage safety:** Every flex container (`workspace-body`, `desk-area`, `desk-pane-slot`, `reader-pane`, `reader-viewport`, `sidebar-scroll`) declares `min-width: 0; min-height: 0;` to prevent long titles, code blocks, or wide canvases from clipping siblings off-screen.
- [x] **Tab bar overflow handling:** Tabs constrain to `min-width: 108px; max-width: 210px;` with `text-overflow: ellipsis` inside a horizontally scrollable `.tab-strip` so opening 10+ books never pushes `+ Open`, `Split`, or `Zen` buttons off-screen.
- [x] **Tabular numeric counters:** Page inputs, total counts, zoom `%`, and progress indicators use `font-variant-numeric: tabular-nums;` so toolbar buttons never jitter left/right while flipping pages (e.g., `9` → `10` → `100`).
- [x] **Narrow viewport toolbar collapse:** Secondary labels hide gracefully at `<= 960px` (`.hide-md`) and `<= 720px` (`.hide-sm`), and the toolbar allows clean horizontal scrolling rather than multi-line wrapping or clipped controls.
- [x] **Split Desk narrow protection:** Below `760px` viewport width, the secondary Split Desk pane collapses with a calm banner notice so neither document becomes an unreadable sliver.

## 2. Overlap & Z-Index Hierarchy
- [x] **Strict semantic z-index ladder (`src/styles/tokens.css`):**
  - `--z-canvas: 1` (document sheets & PDF canvases)
  - `--z-sticky: 10` (inline search bar & split divider)
  - `--z-toolbar: 20` (top tab bar & reader toolbar)
  - `--z-sidebar: 30` (docked sidebar or mobile overlay drawer)
  - `--z-floating: 40` (Selection Pill, Read-Aloud capsule, Zen exit pill)
  - `--z-popover: 50` (Theme & Typography popover, drop target overlay)
  - `--z-context-menu: 60` (Right-click context menu)
  - `--z-modal: 70` (Command Palette & Add Note modal)
  - `--z-toast: 80` (Status toast pills)
- [x] **Context Menu viewport clamping:** `ContextMenu.tsx` measures its real rendered `DOMRect` inside `useLayoutEffect` and clamps `left`/`top` strictly inside `[8, innerWidth - width - 8]` and `[8, innerHeight - height - 8]`, plus `max-height: calc(100dvh - 16px); overflow-y: auto;`. Right-clicking the bottom-right corner never clips any menu item off-screen.
- [x] **Selection Pill clearance:** Measures selected range rect and pill size, preferring `10px` above the selection (with clearance below the toolbar) and flipping `10px` below when too close to the top edge so it never covers selected text or top chrome.
- [x] **Read-Aloud capsule bottom safe padding:** `.reader-viewport.has-tts` adds `padding-bottom: 92px` so the final lines of a document remain fully readable above the floating speech bar.
- [x] **Sidebar responsive overlay:** Below `960px`, the sidebar switches to an overlay drawer with a translucent backdrop instead of crushing the PDF canvas.
- [x] **Zen Mode exit affordance:** Hides chrome cleanly with a subtle floating exit pill at top-center (`Esc` / `Z` / `F11` to restore).

## 3. Rendering, Memory & Format Bugs
- [x] **PDF.js cancelable render tasks:** Changing zoom, layout, or page quickly cancels previous `RenderTask` and `TextLayer` handles and ignores `RenderingCancelledException` to prevent visual ghosting or unhandled promise rejections.
- [x] **HiDPI canvas crispness:** PDF renders scale by `Math.min(window.devicePixelRatio || 1, 3)` for sharp Retina/4K typography without exploding GPU memory.
- [x] **Offline-first local PDF worker:** Worker is imported via Vite `?url` (`pdfjs-dist/build/pdf.worker.min.mjs?url`) with zero external CDN requests.
- [x] **PDF Smart Dark Mode without harsh negative flash:** Unified optical filters for Paper, Sepia, Slate, and OLED plus independent toggles for *Smart Dark Mode Filter* and *Low-Glare Soft Dimming*.
- [x] **EPUB CSS bleed & XSS protection:** Strips embedded `<style>`, `<script>`, `<iframe>`, and external stylesheet links, then sanitizes HTML through `DOMPurify` so malformed EPUB styles can never break Varead's UI layout.
- [x] **Object URL revocation:** Every blob URL created for EPUB/CBZ images is tracked in `doc.cleanupUrls` and revoked via `URL.revokeObjectURL` when its tab closes.
- [x] **CBZ natural numeric sorting & junk filtering:** Filters `__MACOSX/` and dotfiles, sorting with `localeCompare(..., { numeric: true })` so `page2.jpg` always precedes `page10.jpg`.

## 4. Interaction & Persistence Bugs
- [x] **Editable-target shortcut guard:** Single-key shortcuts (`Z`, `ArrowLeft`, `ArrowRight`, `+`, `-`, `0`) are ignored while typing in `<input>`, `<textarea>`, `<select>`, or `contentEditable` elements.
- [x] **Split divider drag safety:** Clamps between `25%` and `75%` width and disables `pointer-events` on `.reader-viewport` while dragging so the cursor never gets stuck selecting text mid-resize.
- [x] **Zero theme flash on launch:** Inline `<script>` in `index.html` applies `data-theme` from `localStorage` before first paint.
- [x] **Atomic Rust persistence:** `src-tauri/src/state.rs` writes state to `.tmp`, calls `sync_all()`, and renames atomically into `varead-state.json`.
- [x] **Structured Tauri v2 error handling:** Zero `.unwrap()` calls in Tauri command handlers; all errors serialize as `{ code, message }` via `thiserror`.
- [x] **Vite + Tauri Windows `EBUSY` watcher fix:** `vite.config.ts` sets `server.watch.ignored: ['**/src-tauri/**']` so Cargo builds inside `src-tauri/target` never crash the Vite dev server on Windows.

---

## Comparison: SumatraPDF vs Mareader vs Varead

| Capability | SumatraPDF | Mareader | Varead |
| --- | --- | --- | --- |
| Core Stack | Win32 C++ | Pure Rust (`egui`/`eframe`) | **Tauri v2 (`2.13.1`) + Rust Edition 2024 + React/TS** |
| Startup & Calm UI | Very fast, dated icons | Calm, pure-native | Fast, **Wireframe Book + V** SVG brand & icons |
| Right-Click Context Menu | Basic OS menu | Minimal | **Custom viewport-clamped menu** (Selection, Define/AI, Pane 2–4, Theme) |
| Unified Dark / OLED Themes | Manual `SumatraPDF-settings.txt` tweaks | Built-in | **4 live synced themes** (`Paper`, `Sepia`, `Slate`, `OLED`) |
| PDF Dark Mode Handling | Global invert toggle | Native rendering | **Smart Dark Filter + Soft Dimming toggles** |
| Highlights & Notes Sidebar | Missing | Partial / study-focused | **Filterable 4-color sidebar + Markdown export** |
| Multi-Pane Reading Desk | Windows only | Up to 4 panes | **1 / 2 / 3 / 4-Pane Reading Desk with narrow-screen guard** |
| E-Book Format Compatibility | Basic EPUB/MOBI/CBZ | PDF, EPUB, MD | **16+ formats:** PDF, EPUB, MOBI, AZW/AZW3/KF8/PRC, FB2/FB2.ZIP, DOCX, RTF, HTML/XHTML, XPS/OXPS, CBZ/CBT/CBR*, MD, TXT |
| CEFR Vocabulary Shading | None | Built-in | **Offline clickable B1+–C2 shading** (ignores code/tags) |
| Dictionary + AI Word Card | None | Unified card | **Unified card (IPA, CEFR, Audio) + Offline/Ollama/LM Studio/BYOK + Searchable Model Picker** |
| Vocabulary Deck Export | None | Word cards | **5th `Vocab` sidebar tab + Anki TSV export** |
| Vertical CJK / RTL Reading | Partial quirks | Built-in | **LTR / Vertical CJK (RTL) / RTL toggle** |
| Read Aloud | None | Offline neural TTS | **Sentence follow-along Web Speech capsule** |
| 1-Click Web Preview | No | No | **Yes (`preview.bat` / `preview.ps1`)** |

*`.cbr` files with ZIP magic bytes open seamlessly; RAR-compressed `.cbr` displays a clear conversion message rather than crashing.*
