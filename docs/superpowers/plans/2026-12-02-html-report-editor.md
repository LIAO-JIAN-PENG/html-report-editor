# HTML Report Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A single-file `editor.html` that opens any AI-generated HTML report, lets the user edit text and delete elements in place on the rendered page, and saves a clean HTML file whose charts/diagrams still work.

**Architecture:** Two DOMs. The *source DOM* (DOMParser, scripts never run) is the single source of truth; every element gets `data-hed-id`. It is serialized into a sandboxed same-origin iframe (*view DOM*) where scripts run. User edits/deletes on the view are mirrored to the source by id; save serializes the source with ids stripped. Script-generated nodes have no id → delete-only (nearest id'd ancestor).

**Tech Stack:** Vanilla ES modules (no runtime deps), Node 24 build script that inlines `src/*` into `editor.html`, `@playwright/test` (Chromium) for tests, Playwright `recordVideo` + ffmpeg for the demo.

**Spec:** `docs/superpowers/specs/2026-12-02-html-report-editor-design.md`

## Global Constraints

- Product runtime has zero dependencies; `editor.html` works opened via `file://` by double-click.
- Exported HTML must not contain `data-hed-id`, `hed-` classes, injected `<style id="hed-style">`, or `contenteditable`.
- Exported HTML keeps the original doctype and all `<script>` tags unchanged.
- Save: Chromium → File System Access API overwrite of the opened file; "另存新檔" and non-Chromium → download.
- UI copy is Traditional Chinese. Empty state text: 「把 AI 生成的 HTML 報告拖到這裡」. Generated-content notice: 「此區塊由程式產生，可刪除但無法直接編輯文字」.
- Shortcuts: ⌘/Ctrl+Z undo, ⌘/Ctrl+Shift+Z redo, Delete/Backspace delete selection (when not editing), ↑ select parent, Esc cancel edit / clear selection, ⌘/Ctrl+S save. Enter commits edit, Shift+Enter inserts `<br>`.
- Interaction: hover → thin outline + type label; click → select; double-click (or click on already selected) → edit.
- Not a git repo and the user has not asked for commits: no commit steps. (Run `git init` only if the user asks.)

## Review Focus

1. **Chinese IME:** Enter pressed while composing (`event.isComposing`) must NOT commit the edit. → test in Task 3.
2. **Script-mutated static elements:** a static element whose text a script rewrote (live text ≠ source text) must be delete-only, otherwise saving would bake in or lose dynamic text. → test in Task 3.
3. **Paste:** pasting rich text into an edit inserts plain text only (no foreign styles leaking into the report). → test in Task 3.
4. **Inline markup preserved:** editing `<p>前文 <strong>重點</strong> 後文</p>` keeps `<strong>` in the saved source. → test in Task 3.
5. **Missing charset:** a report without `<meta charset>` must save/reload with CJK intact (export is a UTF-8 blob; add `<meta charset="utf-8">` only if absent). → test in Task 2.

---

### Task 1: Scaffold, sample report, test harness

**Files:**
- Create: `package.json`, `playwright.config.mjs`, `samples/ai-report.html`, `tests/sample.spec.mjs`

**Interfaces:**
- Produces: `npm test` runs Playwright Chromium; `samples/ai-report.html` contains: `<h1>`, intro `<p>` with `<strong>`, a `<section id="kpi">` with a `<table>` (≥4 rows, numeric cells), a `<figure id="chart">` with `<canvas>` (Chart.js 4 via jsDelivr CDN) + `<figcaption>`, a `<figure id="flow">` with `<pre class="mermaid">` (Mermaid 11 via CDN) + `<figcaption>`, a `<span id="updated">` whose text is set by an inline script, and a conclusion `<ul>`. Topic: a fictional quarterly product report (no real company names).

- [ ] **Step 1:** `npm init -y`; set `"type":"module"`, scripts `test: "playwright test"`, `build: "node build.mjs"`; `npm i -D @playwright/test && npx playwright install chromium`.
- [ ] **Step 2: Write test** `tests/sample.spec.mjs` › `sample renders charts`: open `file://…/samples/ai-report.html`; expect `#flow svg` visible within 15s; expect canvas `toDataURL()` length > 5000; expect `#updated` text not empty.
- [ ] **Step 3:** Write `samples/ai-report.html`. Run `npx playwright test tests/sample.spec.mjs` → PASS.

### Task 2: Source model (`src/model.js`)

**Files:**
- Create: `src/model.js`, `tests/harness.html` (loads `src/model.js` as module and exposes it on `window.hed`), `tests/model.spec.mjs`

**Interfaces:**
- Produces:
  - `parseReport(html: string) -> Model` where `Model = { doc: Document, doctype: string }`; assigns sequential `data-hed-id="n"` to every element under `<body>` (inclusive), never in `<head>`.
  - `sourceForView(model) -> string` — serialized with ids (for iframe srcdoc).
  - `exportHtml(model) -> string` — clone, strip all `data-hed-id`, prepend original doctype (`<!DOCTYPE html>` if none), insert `<meta charset="utf-8">` as first head child only if no charset meta exists.
  - `getSource(model, id: string) -> Element|null`
  - `nextId(model) -> string` (for future inserts; not used by MVP UI).

- [ ] **Step 1: Write failing tests** (run in page via `page.evaluate` on `tests/harness.html`):
  - `roundtrip strips ids`: `exportHtml(parseReport(sample))` contains no `data-hed-id`, contains same count of `<script` as sample, starts with `<!DOCTYPE html>`.
  - `ids only in body`: `doc.head.querySelector('[data-hed-id]') === null`; every body element has one.
  - `charset added when missing`: input `<html><head></head><body><p>中文</p></body></html>` → export matches `/<meta charset="utf-8">/` exactly once; input already having `<meta charset="UTF-8">` → not duplicated.
- [ ] **Step 2:** Run `npx playwright test tests/model.spec.mjs` → FAIL (module missing).
- [ ] **Step 3:** Implement `src/model.js`. Doctype: capture via regex `^\s*<!doctype[^>]*>` from input.
- [ ] **Step 4:** Run → PASS.

### Task 3: View, selection, text editing (`src/view.js`)

**Files:**
- Create: `src/view.js`, `tests/view.spec.mjs`; extend `tests/harness.html` with an iframe + `mountView` wiring.

**Interfaces:**
- Consumes: `Model`, `getSource`, `sourceForView` (Task 2).
- Produces: `mountView(iframe: HTMLIFrameElement, model: Model, cb: { onSelect(info), onEdit(op), onNotice(msg) }) -> Promise<View>`; `View = { select(id|null), selectedId(): string|null, selectParent(), liveById(id): Element|null, destroy() }`.
  - `info = { id, tag, label, editable: boolean, path: string[] }`; label map: h1–h6 標題, p 段落, li 清單項目, td/th 儲存格, tr 表格列, table 表格, figure 圖表區塊, figcaption 圖說, img 圖片, svg/canvas 圖表, else tag name.
  - `op = { type: 'edit', id, before: string, after: string }` (innerHTML of source element).
- Rules:
  - iframe `sandbox="allow-scripts allow-same-origin allow-popups"`, `srcdoc = sourceForView(model)`; after `load`, inject `<style id="hed-style">` (outlines via `.hed-hover`, `.hed-selected`, `.hed-editing`) and one absolutely positioned overlay `<div id="hed-label">` for the type label and capture-phase listeners on the iframe document (`click` preventDefault on links).
  - Target resolution: from event target, walk up to nearest element with `data-hed-id`. If the original target was not itself id'd (script-generated), mark `editable=false` and fire `onNotice(generated-content copy)` on double-click.
  - Editable iff: has id, contains text, and `normalize(live.textContent) === normalize(source.textContent)` (normalize = collapse whitespace), and is not `script/style/svg/canvas/table/tr/tbody/thead/ul/ol/section/figure/body`.
  - Edit: `contenteditable="true"` on live element; commit on Enter (unless `isComposing` or Shift) or blur; Esc restores `before`. Commit writes cleaned innerHTML (remove `hed-*` classes, `contenteditable`) to source; emits `onEdit` only if changed.
  - Paste: `preventDefault`, insert `clipboardData.getData('text/plain')` via `execCommand('insertText')`.
  - Before export cleanliness, view classes are never written to source.

- [ ] **Step 1: Write failing tests** `tests/view.spec.mjs` (harness loads sample):
  - `dblclick paragraph edits source`: dblclick intro `<p>`, select all, type `新的導言`, press Enter → `getSource` innerHTML contains `新的導言`; `onEdit` called once.
  - `IME enter does not commit`: during edit, dispatch `keydown` Enter with `isComposing:true` → still `contenteditable`.
  - `Esc cancels`: edit then Esc → source unchanged, no `onEdit`.
  - `inline markup preserved`: place caret at end of intro `<p>` (which has `<strong>`), type `！`, Enter → source still contains `<strong>`.
  - `paste is plain text`: dispatch paste with `text/html` `<b style="color:red">X</b>` and `text/plain` `X` → source has `X`, no `style="color:red"`.
  - `script-mutated is not editable`: select `#updated` → `info.editable === false`.
  - `mermaid text is delete-only`: dblclick a text node inside `#flow svg` → `onNotice` receives 「此區塊由程式產生，可刪除但無法直接編輯文字」 and `selectedId()` equals the `data-hed-id` of `#flow pre.mermaid` (Mermaid renders its SVG inside that element, so it is the nearest id'd ancestor).
  - `table cell edit`: dblclick a `td`, replace with `42%`, Enter → source td text `42%`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `src/view.js`.
- [ ] **Step 4:** Run → PASS.

### Task 4: Delete and undo/redo (`src/history.js`)

**Files:**
- Create: `src/history.js`, `tests/history.spec.mjs`

**Interfaces:**
- Consumes: `Model`, `View.liveById`, `getSource`.
- Produces:
  - `deleteElement(model, view, id) -> DeleteOp` where `DeleteOp = { type:'delete', id, parentId, nextSiblingId|null, html }` (source outerHTML); removes from both DOMs; throws if id is body.
  - `createHistory(model, view) -> { push(op), undo(): boolean, redo(): boolean, canUndo(), canRedo(), dirty(): boolean, markSaved() }`. `push` clears redo stack.
  - Undo of edit: set source & live innerHTML to `before`. Undo of delete: reinsert source node (parsed from `html`) before `nextSiblingId` under `parentId`; reinsert the **detached live node kept in a WeakMap/Map** (not re-parsed, so canvas/svg stays rendered).
  - `dirty()` = current stack position ≠ position at last `markSaved()`.

- [ ] **Step 1: Write failing tests:**
  - `delete table row`: delete 2nd `tr` → source and live both have one fewer row; export lacks its text.
  - `delete chart figure then undo`: delete `#chart` → gone; undo → `#chart canvas` back in live DOM in same position and canvas `toDataURL()` length > 5000; source `#chart` back before the same next sibling.
  - `undo/redo edit`: edit op pushed; undo → before text; redo → after text.
  - `dirty tracking`: fresh → false; after push → true; `markSaved()` → false; undo → true.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.

### Task 5: App shell, file IO, build to single file

**Files:**
- Create: `src/io.js`, `src/app.js`, `src/app.css`, `src/index.html` (shell template with `<!--CSS-->` / `<!--JS-->` markers), `build.mjs`, `editor.html` (generated), `tests/app.spec.mjs`
- Use the frontend-design skill for the shell's visual direction (quiet, professional chrome; report is the hero).

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `io.js`: `openViaPicker() -> Promise<{name, text, handle|null}>` (FS Access `showOpenFilePicker`, fallback hidden `<input type=file>`); `readDropped(DataTransfer) -> Promise<{name,text,handle|null}>` (uses `getAsFileSystemHandle()` when available); `save(text, {name, handle}) -> Promise<'overwritten'|'downloaded'>` (handle → `createWritable`, else download Blob `text/html;charset=utf-8`); `saveAs(text, name)` → `showSaveFilePicker` or download.
  - `build.mjs`: bundles `src/*.js` into one inline `<script type="module">` (strip `import`/`export` lines and concatenate in order model → view → history → io → app) and inlines CSS → writes `editor.html`.
  - Shell UI: toolbar (brand, filename, ●已修改 badge, ↶ ↷, 🗑 刪除, 💾 儲存, 另存新檔), status bar (breadcrumb path + shortcut hints), empty state with drop zone, 「開啟檔案」, 「載入範例報告」 (sample HTML embedded into build as a string constant), toast area for notices/save results, `beforeunload` prompt when dirty. Test hook: `window.__hed = { model, history, exportHtml: () => string }`.

- [ ] **Step 1: Write failing e2e tests** `tests/app.spec.mjs` against `file://…/editor.html`:
  - `empty state`: shows 「把 AI 生成的 HTML 報告拖到這裡」.
  - `load sample, edit, delete, save roundtrip`: click 「載入範例報告」; edit h1 to `Q3 產品報告（修訂版）`; delete conclusion's first `li`; click 另存新檔 → capture `download` event → write file → open it in a new page: h1 text matches, li gone, `#flow svg` renders, canvas drawn, no `data-hed-id`/`hed-`/`contenteditable` in file text.
  - `dirty badge and shortcuts`: after edit badge visible; `Control+Z` reverts h1; `Control+Shift+Z` reapplies; select a `p`, press `Delete` → removed; `ArrowUp` changes breadcrumb to parent.
  - `drop file`: dispatch drop with a `DataTransfer` containing sample file → report loads.
- [ ] **Step 2:** `npm run build && npx playwright test tests/app.spec.mjs` → FAIL.
- [ ] **Step 3:** Implement shell, io, build.
- [ ] **Step 4:** Run full suite `npm run build && npx playwright test` → all PASS.
- [ ] **Step 5:** Manual check in real Chrome (via Playwright MCP screenshot): open editor.html, confirm look, hover label, toasts.

### Task 6: Architecture & roadmap doc

**Files:** Create `docs/architecture.md`, `README.md`

- [ ] **Step 1:** `docs/architecture.md` (Traditional Chinese, for PM/engineering audience): problem, user flow, two-DOM architecture diagram (Mermaid), module responsibilities (model/view/history/io/app), editability rules, known limitations (relative asset paths unresolved in drag-dropped files; DOMParser formatting normalization; same-origin iframe trust assumption; Chromium-only overwrite), roadmap v2 (AI rewrite of selection, Mermaid source editing, Canvas/Chart.js data editing), v3 (diff view, share link, agent-side protocol: agent receives the edit ops as a patch).
- [ ] **Step 2:** `README.md`: how to use (double-click editor.html), how to build/test.

### Task 7: Demo video

**Files:** Create `demo/record.mjs`, output `demo/html-report-editor-demo.mp4`

**Interfaces:** Consumes the built `editor.html` and its test hooks/selectors.

- [ ] **Step 1:** `demo/record.mjs`: Playwright Chromium, `viewport 1440×900`, `recordVideo {dir:'demo/raw', size 1440×900}`. Inject a visible cursor dot and a bottom caption bar (overlay in the editor page, not in the report iframe). Script with human-paced delays (`page.mouse.move` with `steps`, `keyboard.type` with `delay: 60`): captions in order —
  1. 「AI 生成的報告很好，但想微調就得重新生成？」 2. 「開啟報告：拖進來即可」 3. 「雙擊標題直接修改」 4. 「修改圖表下方的說明文字」 5. 「表格數字直接改」 6. 「多餘段落：選取後按 Delete」 7. 「整個圖表也能刪除」 8. 「⌘Z 一鍵復原」 9. 「儲存 → 重新開啟：圖表依然正常運作」 10. 「HTML Report Editor：小改不必再叫 AI」. Total 60–90 s.
- [ ] **Step 2:** Run `node demo/record.mjs`; then `ffmpeg -y -i demo/raw/*.webm -c:v libx264 -pix_fmt yuv420p -crf 20 -movflags +faststart demo/html-report-editor-demo.mp4`.
- [ ] **Step 3:** Verify: `ffprobe` duration 60–90 s, 1440×900; extract 4 frames (`ffmpeg -ss … -frames:v 1`) and view them to confirm captions and edits are visible.
