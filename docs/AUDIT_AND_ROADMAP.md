# Varead Engineering, Hygiene & Readiness Audit

*Updated: December 20, 2026 — Deep-audit bug fixes, inline reflowable highlights, Windows file associations, and Vitest suite complete.*

---

## 1. Readiness Verdict

| Target | Score | Status | Verdict |
| --- | --- | --- | --- |
| **Web Preview (`preview.bat` / Vite)** | **9.8 / 10** | **Production Ready** | Zero console errors, zero build warnings, zero npm vulnerabilities, 15/15 frontend unit tests + 6/6 Rust tests passing, rebuilt `dist/`. |
| **Tauri v2 Desktop (`tauri.conf.json` / Rust)** | **9.2 / 10** | **Ready for Installer Packaging** | Validated `bundle.fileAssociations` (13 MIME groups covering 16+ extensions) & NSIS `bundle.windows` config, OS Keychain secrets, single-instance CLI forwarding, native drag-and-drop. Rebuild `varead.exe` whenever you want the latest frontend polish baked in. |

---

## 2. All 6 Deep-Audit Bugs Resolved
1. **Memory & worker leak in `handleCloseOtherTabs`** ([App.tsx](file:///c:/Users/Eric/Desktop/Varead/src/App.tsx)): Now cancels background PDF indexers, calls `releaseDocumentResources(doc)`, and purges dropped `docs` Map entries.
2. **Stale closure in single-instance `varead://open-files` listener** ([App.tsx](file:///c:/Users/Eric/Desktop/Varead/src/App.tsx)): Now invokes `openDocumentRef.current` so secondary Explorer launches always read fresh `tabs` and reading positions.
3. **Continuous-mode navigation & live page-counter sync** ([ReaderPane.tsx](file:///c:/Users/Eric/Desktop/Varead/src/components/ReaderPane.tsx)): Programmatic jumps (TOC, `Ctrl+G`, Search, page input) scroll smoothly to `[data-vpage]`/`[data-page]`, and manual scrolling updates the toolbar page counter live (debounced 120ms, guarded by `scrollDrivenPageRef`).
4. **SumatraPDF muscle-memory shortcuts** ([ReaderPane.tsx](file:///c:/Users/Eric/Desktop/Varead/src/components/ReaderPane.tsx), [App.tsx](file:///c:/Users/Eric/Desktop/Varead/src/App.tsx)): Added non-passive `Ctrl + Mouse Wheel` zoom, `Ctrl + Tab` / `Ctrl + Shift + Tab` tab cycling, and `PageUp` / `PageDown` paging.
5. **Home Guide right-click context menu** ([ContextMenu.tsx](file:///c:/Users/Eric/Desktop/Varead/src/components/ContextMenu.tsx), [HomeGuide.tsx](file:///c:/Users/Eric/Desktop/Varead/src/components/HomeGuide.tsx)): Right-clicking the Home Guide now opens a viewport-clamped menu (`Open E-Book / File`, `Command Palette`, `AI & Neural TTS Settings`, `Toggle Sidebar`, and 4 Theme Pills).
6. **Windows Explorer file associations & NSIS metadata** ([tauri.conf.json](file:///c:/Users/Eric/Desktop/Varead/src-tauri/tauri.conf.json)): Registered `bundle.fileAssociations` and `bundle.windows` (`currentUser` NSIS + bootstrapper).
7. **Bonus bug caught by new Vitest suite:** Fixed `normalizeLemma()` in [cefrLexicon.ts](file:///c:/Users/Eric/Desktop/Varead/src/data/cefrLexicon.ts) so `-es` is only stripped after sibilants (`principles` → `principle` instead of `principl`).

---

## 3. Selected Upgrades Delivered
- **Inline Reflowable Highlight Painting (Non-Destructive):** [reflowHighlights.ts](file:///c:/Users/Eric/Desktop/Varead/src/data/reflowHighlights.ts) paints saved quotes inline as `<mark class="reflow-hl color-*">` inside EPUB/MOBI/AZW3/FB2/DOCX/RTF/HTML/MD/TXT chapters while keeping source files untouched and leaving `<code>`/`<pre>` clean.
- **Frontend Automated Unit Test Suite (Vitest + jsdom):** 15 tests across 3 files:
  - [parsers.test.ts](file:///c:/Users/Eric/Desktop/Varead/src/__tests__/parsers.test.ts) (format detection, RTF, HTML XSS stripping, Markdown TOC anchors, TXT chunking, USTAR CBT natural sorting, RAR `.cbr` notice)
  - [studyTools.test.ts](file:///c:/Users/Eric/Desktop/Varead/src/__tests__/studyTools.test.ts) (CEFR lexicon/shading, inline reflow highlights, offline dictionary)
  - [bridgeState.test.ts](file:///c:/Users/Eric/Desktop/Varead/src/__tests__/bridgeState.test.ts) (zero plaintext API key persistence, `sessionStorage` isolation, legacy `sample-*` purging)
- **Modal & Hint Copy Polish:** Centered [AiSettingsModal.tsx](file:///c:/Users/Eric/Desktop/Varead/src/components/AiSettingsModal.tsx) with 16px margins and updated `openai` hint copy in [aiClient.ts](file:///c:/Users/Eric/Desktop/Varead/src/platform/aiClient.ts).

---

## 4. Test & Build Results
- `npm.cmd run test`: **15/15 passed** (`3` test files, `5.00s`)
- `cargo test --manifest-path src-tauri/Cargo.toml`: **6/6 passed** (`0` warnings, `tauri.conf.json` validated)
- `npx.cmd tsc --noEmit && npm.cmd run build`: **0 errors, 0 warnings**

## 5. Remaining Optional Ideas (If Needed Later)
- Run `npx.cmd tauri build` after installing NSIS/WiX when you want a signed Windows installer `.exe`/`.msi` incorporating the latest frontend fixes.
- Optional **GitHub Actions CI/CD** workflow for automated cross-platform builds (Windows/macOS/Linux).
- Optional **Reading Statistics** (words/min, chapter time-left estimate, daily goal bar).
