// View: renders the source model inside an iframe (scripts run there) and
// turns pointer/keyboard input into selection, in-place text edits and keys.
// Every visual decision lives in VIEW_CSS tokens so the look can be upgraded
// without touching behaviour.

import { getSource, sourceForView, ID_ATTR } from './model.js';

export const GENERATED_NOTICE = '此區塊由程式產生，可刪除但無法直接編輯文字';

const LABELS = {
  h1: '標題', h2: '標題', h3: '標題', h4: '標題', h5: '標題', h6: '標題',
  p: '段落', li: '清單項目', td: '儲存格', th: '儲存格', tr: '表格列',
  table: '表格', thead: '表頭', tbody: '表格內容', ul: '清單', ol: '清單',
  figure: '圖表區塊', figcaption: '圖說', img: '圖片', svg: '圖表', canvas: '圖表',
  section: '章節', header: '頁首', footer: '頁尾', blockquote: '引言', pre: '程式區塊',
  span: '文字', strong: '粗體', em: '斜體', a: '連結', div: '區塊', main: '主內容',
};
const NEVER_EDIT = new Set(['script', 'style', 'svg', 'canvas', 'table', 'thead', 'tbody', 'tfoot',
  'tr', 'ul', 'ol', 'section', 'figure', 'body', 'main', 'pre', 'img', 'iframe', 'video']);
const BLOCK_CHILD = 'table,canvas,svg,figure,ul,ol,p,h1,h2,h3,h4,h5,h6,div,section,img,pre,blockquote,iframe,video';

const VIEW_CSS = `
:root { --hed-accent:#3355e0; --hed-edit:#d97706; --hed-hover:rgba(51,85,224,.55); }
.hed-hover { outline:1px dashed var(--hed-hover) !important; outline-offset:2px; }
.hed-selected { outline:2px solid var(--hed-accent) !important; outline-offset:2px; }
.hed-editing { outline:2px solid var(--hed-edit) !important; outline-offset:3px; cursor:text !important;
  background-color:rgba(217,119,6,.06) !important; }
#hed-label { position:absolute; z-index:2147483647; pointer-events:none; display:none;
  font:600 11px/1 -apple-system,"PingFang TC",system-ui,sans-serif; letter-spacing:.02em;
  color:#fff; background:var(--hed-accent); padding:4px 6px; border-radius:4px 4px 4px 0;
  transform:translateY(-100%); white-space:nowrap; }
#hed-label[data-mode="edit"] { background:var(--hed-edit); }
`;

const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
const tagOf = (el) => el.tagName.toLowerCase();
export const labelOf = (tag) => LABELS[tag] || tag;

/**
 * @param {HTMLIFrameElement} iframe
 * @param {import('./model.js').Model} model
 * @param {{onSelect?:Function,onEdit?:Function,onNotice?:Function,onKey?:Function}} cb
 */
export function mountView(iframe, model, cb = {}) {
  // A one-line bootstrap script, injected first in <head> of the VIEW copy only
  // (never into the source), hands the report window to us before any report
  // script runs. So our listeners are registered first, and we do not wait
  // for `load`, which would block on the report's CDN scripts.
  const token = `__hedAttach_${Math.random().toString(36).slice(2)}`;
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
  return new Promise((resolve) => {
    window[token] = () => { delete window[token]; resolve(attach(iframe, model, cb)); };
    const boot = `<script id="hed-boot">parent[${JSON.stringify(token)}]&&parent[${JSON.stringify(token)}]()<\/script>`;
    iframe.srcdoc = sourceForView(model).replace(/<head(\s[^>]*)?>/i, (m) => m + boot);
  });
}

function attach(iframe, model, cb) {
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  const style = doc.createElement('style');
  style.id = 'hed-style';
  style.textContent = VIEW_CSS;
  (doc.head || doc.documentElement).appendChild(style);
  const tag = doc.createElement('div');
  tag.id = 'hed-label';
  doc.documentElement.appendChild(tag);

  let hovered = null;
  let selected = null;
  let editing = null; // { el, id, before }

  const resolveTarget = (node) => {
    let el = node && node.nodeType === 1 ? node : node?.parentElement;
    if (!el || el === tag) return null;
    let found = el.closest(`[${ID_ATTR}]`);
    let cloned = false;
    while (found && !isUnique(found)) { cloned = true; found = found.parentElement?.closest(`[${ID_ATTR}]`); }
    if (!found || found === doc.body) return null;
    return { el: found, generated: cloned || (found !== el && isGenerated(el, found)) };
  };
  // Scripts that cloneNode() copy our ids; a duplicated id is not addressable.
  const isUnique = (el) => doc.querySelectorAll(`[${ID_ATTR}="${CSS.escape(el.getAttribute(ID_ATTR))}"]`).length === 1;
  // A node inside an id'd element is "generated" when it has no id itself and
  // any element between it and the id'd ancestor lacks one too.
  const isGenerated = (el, found) => {
    for (let n = el; n && n !== found; n = n.parentElement) if (!n.hasAttribute(ID_ATTR)) return true;
    return false;
  };

  const isEditable = (el) => {
    const t = tagOf(el);
    if (NEVER_EDIT.has(t) || el.querySelector(BLOCK_CHILD)) return false;
    const src = getSource(model, el.getAttribute(ID_ATTR));
    if (!src || !isUnique(el) || norm(el.textContent) === '') return false;
    // Any markup a report script added at runtime would otherwise be saved.
    return cleanHtml(el) === src.innerHTML;
  };

  const pathOf = (el) => {
    const out = [];
    for (let n = el; n && n !== doc.documentElement; n = n.parentElement) out.unshift(tagOf(n));
    return out;
  };
  const infoOf = (el) => ({
    id: el.getAttribute(ID_ATTR), tag: tagOf(el), label: labelOf(tagOf(el)),
    editable: isEditable(el), path: pathOf(el),
  });

  const placeLabel = (el, mode) => {
    if (!el || !el.isConnected) { tag.style.display = 'none'; return; }
    const r = el.getBoundingClientRect();
    tag.textContent = mode === 'edit' ? `編輯中・${labelOf(tagOf(el))}` : labelOf(tagOf(el));
    tag.dataset.mode = mode;
    tag.style.left = `${r.left + win.scrollX - 2}px`;
    tag.style.top = `${r.top + win.scrollY - 3}px`;
    tag.style.display = 'block';
  };
  const refreshLabel = () => {
    if (editing) placeLabel(editing.el, 'edit');
    else if (hovered) placeLabel(hovered, 'hover');
    else if (selected) placeLabel(selected, 'select');
    else placeLabel(null);
  };

  const setHover = (el) => {
    if (hovered === el) return;
    hovered?.classList.remove('hed-hover');
    hovered = el;
    if (el && el !== selected && !editing) el.classList.add('hed-hover');
    refreshLabel();
  };

  const selectEl = (el) => {
    if (editing && editing.el !== el) commit();
    selected?.classList.remove('hed-selected');
    selected = el && el.isConnected ? el : null;
    if (selected) { selected.classList.remove('hed-hover'); selected.classList.add('hed-selected'); }
    refreshLabel();
    cb.onSelect?.(selected ? infoOf(selected) : null);
  };

  const startEdit = (el) => {
    if (editing?.el === el) return;
    if (editing) commit();
    if (selected !== el) selectEl(el);
    editing = { el, id: el.getAttribute(ID_ATTR), before: el.innerHTML, clean: cleanHtml(el) };
    el.setAttribute('contenteditable', 'true');
    el.classList.add('hed-editing');
    el.focus();
    refreshLabel();
    cb.onEditState?.(true);
  };

  const finish = () => {
    const e = editing;
    editing = null;
    e.el.removeAttribute('contenteditable');
    e.el.classList.remove('hed-editing');
    refreshLabel();
    cb.onEditState?.(false);
    return e;
  };

  function commit() {
    if (!editing) return;
    const e = finish();
    const after = cleanHtml(e.el);
    if (after === e.clean) return;
    const src = getSource(model, e.id);
    const before = src.innerHTML;
    src.innerHTML = after;
    cb.onEdit?.({ type: 'edit', id: e.id, before, after });
  }
  function cancel() {
    if (!editing) return;
    const e = finish();
    e.el.innerHTML = e.before;
  }

  // ---- input wiring (capture phase so report scripts cannot swallow it) ----
  doc.addEventListener('mouseover', (ev) => {
    const t = resolveTarget(ev.target);
    setHover(t ? t.el : null);
  }, true);
  doc.addEventListener('mouseleave', () => setHover(null), true);
  doc.documentElement.addEventListener('mouseleave', () => setHover(null));

  const own = (ev) => ev.stopImmediatePropagation();
  win.addEventListener('click', (ev) => {
    if (ev.altKey && !editing) return; // Alt/Option+click: let the report's own widget react
    own(ev);
    if (editing && editing.el.contains(ev.target)) return; // caret placement
    if (ev.target.closest?.('a')) ev.preventDefault();
    const t = resolveTarget(ev.target);
    if (!t) { selectEl(null); return; }
    if (t.el === selected && !t.generated && ev.detail === 1 && isEditable(t.el)) { startEdit(t.el); return; }
    selectEl(t.el);
  }, true);

  win.addEventListener('dblclick', (ev) => {
    if (ev.altKey && !editing) return;
    own(ev);
    if (editing && editing.el.contains(ev.target)) return;
    const t = resolveTarget(ev.target);
    if (!t) return;
    if (!t.generated && isEditable(t.el)) { startEdit(t.el); return; }
    selectEl(t.el);
    cb.onNotice?.(GENERATED_NOTICE);
  }, true);

  win.addEventListener('keyup', own, true);
  win.addEventListener('keypress', own, true);
  win.addEventListener('keydown', (ev) => {
    own(ev);
    if (editing) {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && ev.keyCode !== 229) {
        ev.preventDefault(); commit(); return;
      }
      if (ev.key === 'Escape' && !ev.isComposing) { ev.preventDefault(); cancel(); return; }
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); commit(); cb.onKey?.(ev); }
      return; // all other keys edit text
    }
    cb.onKey?.(ev);
  }, true);

  doc.addEventListener('paste', (ev) => {
    if (!editing) return;
    ev.preventDefault();
    const text = ev.clipboardData?.getData('text/plain') ?? '';
    doc.execCommand('insertText', false, text);
  }, true);

  doc.addEventListener('focusout', (ev) => {
    if (editing && ev.target === editing.el) commit();
  }, true);

  win.addEventListener('scroll', refreshLabel, { passive: true });
  win.addEventListener('resize', refreshLabel);

  return {
    doc,
    select(id) { selectEl(id == null ? null : doc.querySelector(`[${ID_ATTR}="${CSS.escape(String(id))}"]`)); },
    selectedId: () => selected?.getAttribute(ID_ATTR) ?? null,
    selectParent() {
      const p = selected?.parentElement?.closest(`[${ID_ATTR}]`);
      if (p && p !== doc.body) selectEl(p);
    },
    liveById: (id) => doc.querySelector(`[${ID_ATTR}="${CSS.escape(String(id))}"]`),
    isEditing: () => !!editing,
    commit,
    clearHover: () => setHover(null),
    destroy() { tag.remove(); style.remove(); },
  };
}

/** innerHTML of a live element with every editor trace removed. */
export function cleanHtml(el) {
  const c = el.cloneNode(true);
  for (const n of [c, ...c.querySelectorAll('*')]) {
    n.removeAttribute('contenteditable');
    if (n.classList?.length) {
      [...n.classList].filter((k) => k.startsWith('hed-')).forEach((k) => n.classList.remove(k));
      if (!n.classList.length) n.removeAttribute('class');
    }
  }
  return c.innerHTML;
}
