// App shell: wires toolbar, status bar, file IO and keyboard to model/view/history.

import { parseReport, exportHtml } from './model.js';
import { mountView, labelOf } from './view.js';
import { createHistory, deleteElement } from './history.js';
import { openViaPicker, readDropped, save, saveAs } from './io.js';

const $ = (id) => document.getElementById(id);
const app = { model: null, view: null, history: null, file: null, selection: null, editing: false };

// ---------- feedback ----------
let toastTimer;
function toast(message, kind = 'info') {
  const t = $('toast');
  t.textContent = message;
  t.dataset.kind = kind;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), kind === 'error' ? 4500 : 2800);
}

function refresh() {
  const h = app.history;
  const dirty = !!h?.dirty();
  $('btn-undo').disabled = !h?.canUndo();
  $('btn-redo').disabled = !h?.canRedo();
  $('btn-delete').disabled = !app.selection;
  $('btn-save').disabled = !app.model;
  $('btn-saveas').disabled = !app.model;
  $('dirty').hidden = !dirty;
  $('filename').textContent = app.file ? app.file.name : '尚未開啟報告';
  document.title = app.file ? `${dirty ? '● ' : ''}${app.file.name} — HTML Report Editor` : 'HTML Report Editor';

  const crumbs = $('crumbs');
  const mode = $('mode');
  const sel = app.selection;
  const items = sel ? sel.path.slice(1).map(labelOf) : ['點選報告中的任何文字或區塊'];
  crumbs.replaceChildren(...items.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  const kind = app.editing ? 'editing' : sel ? (sel.editable ? 'editable' : 'locked') : '';
  mode.textContent = { editing: '編輯中：Enter 完成，Esc 取消', editable: '雙擊即可改字', locked: '可刪除・不可改字', '': '' }[kind];
  mode.dataset.kind = kind;
}

// ---------- document lifecycle ----------
async function loadReport(file) {
  if (!file) return;
  if (app.history?.dirty() && !window.confirm('目前的修改尚未儲存，確定要開啟其他報告？')) return;
  app.model = parseReport(file.text);
  app.file = { name: file.name, handle: file.handle ?? null };
  app.selection = null;
  document.body.classList.add('has-doc');
  $('empty').hidden = true;
  const iframe = $('report');
  iframe.hidden = false;
  app.view = await mountView(iframe, app.model, {
    onSelect: (info) => { app.selection = info; refresh(); },
    onEdit: (op) => { app.history.push(op); refresh(); },
    onNotice: (msg) => toast(msg),
    onEditState: (on) => { app.editing = on; refresh(); },
    onKey: handleKey,
  });
  app.history = createHistory(app.model, app.view);
  iframe.contentDocument.addEventListener('dragenter', showDragCover, true);
  refresh();
  toast(`已開啟 ${file.name}`);
}

async function loadSample() {
  const text = typeof window.__HED_SAMPLE__ === 'string'
    ? window.__HED_SAMPLE__
    : await (await fetch('../samples/ai-report.html')).text();
  await loadReport({ name: 'ai-report.html', text, handle: null });
}

const fail = (e) => toast(e.message || String(e), 'error');
const openFile = () => openViaPicker().then(loadReport).catch(fail);

// ---------- actions ----------
function undo() {
  if (!app.history) return;
  app.view.commit();
  const op = app.history.peek();
  if (app.history.undo()) app.view.select(op?.id ?? null);
  refresh();
}
function redo() {
  if (!app.history) return;
  app.view.commit();
  if (app.history.redo()) {
    const op = app.history.peek();
    app.view.select(op?.type === 'edit' ? op.id : null);
  }
  refresh();
}
function removeSelection() {
  if (!app.selection) return;
  app.view.commit();
  const { id, label } = app.selection;
  try {
    app.history.push(deleteElement(app.model, app.view, id));
    toast(`已刪除${label}，按 ⌘Z 可復原`);
  } catch (e) { fail(e); }
  refresh();
}
async function saveReport() {
  if (!app.model) return;
  app.view.commit();
  try {
    const result = await save(exportHtml(app.model), app.file);
    app.history.markSaved();
    toast(result === 'overwritten' ? `已儲存到 ${app.file.name}` : `已下載 ${app.file.name}`, 'ok');
  } catch (e) { toast(`儲存失敗：${e.message}`, 'error'); }
  refresh();
}
async function saveReportAs() {
  if (!app.model) return;
  app.view.commit();
  try {
    const r = await saveAs(exportHtml(app.model), app.file.name);
    if (!r) return;
    if (r.handle) app.file = { name: r.name, handle: r.handle };
    app.history.markSaved();
    toast(r.status === 'saved' ? `已另存為 ${r.name}` : `已下載 ${r.name}`, 'ok');
  } catch (e) { toast(`儲存失敗：${e.message}`, 'error'); }
  refresh();
}

// ---------- keyboard (from the editor page and from inside the report) ----------
function handleKey(ev) {
  if (!app.model) return;
  const mod = ev.metaKey || ev.ctrlKey;
  const key = ev.key.toLowerCase();
  if (mod && key === 'z') { ev.preventDefault(); (ev.shiftKey ? redo : undo)(); return; }
  if (mod && key === 'y') { ev.preventDefault(); redo(); return; }
  if (mod && key === 's') { ev.preventDefault(); (ev.shiftKey ? saveReportAs : saveReport)(); return; }
  if (mod || ev.altKey) return;
  if ((key === 'delete' || key === 'backspace') && app.selection) { ev.preventDefault(); removeSelection(); return; }
  if (key === 'arrowup' && app.selection) { ev.preventDefault(); app.view.selectParent(); return; }
  if (key === 'escape') app.view.select(null);
}
window.addEventListener('keydown', handleKey);

// ---------- drag & drop ----------
function showDragCover(ev) {
  if ([...(ev.dataTransfer?.types || [])].includes('Files')) $('dragcover').hidden = false;
}
window.addEventListener('dragenter', showDragCover);
window.addEventListener('dragover', (ev) => ev.preventDefault());
$('dragcover').addEventListener('dragleave', () => { $('dragcover').hidden = true; });
window.addEventListener('drop', (ev) => {
  ev.preventDefault();
  $('dragcover').hidden = true;
  readDropped(ev.dataTransfer).then(loadReport).catch(fail);
});

// ---------- buttons ----------
$('btn-open').addEventListener('click', openFile);
$('btn-open-empty').addEventListener('click', openFile);
$('btn-sample').addEventListener('click', () => loadSample().catch(fail));
$('btn-undo').addEventListener('click', undo);
$('btn-redo').addEventListener('click', redo);
$('btn-delete').addEventListener('click', removeSelection);
$('btn-save').addEventListener('click', saveReport);
$('btn-saveas').addEventListener('click', saveReportAs);

window.addEventListener('beforeunload', (ev) => {
  if (app.history?.dirty()) { ev.preventDefault(); ev.returnValue = ''; }
});

// Test/automation hook (read-only view of the current state).
window.__hed = {
  get model() { return app.model; },
  get history() { return app.history; },
  get view() { return app.view; },
  exportHtml: () => (app.model ? exportHtml(app.model) : ''),
};

refresh();
