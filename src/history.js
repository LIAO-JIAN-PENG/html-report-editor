// Delete + undo/redo, applied to BOTH the source model and the live view.
//
// History is linear, so when an op is replayed its parent is in exactly the
// state it was in when the op was recorded. Deletes therefore snapshot the
// parent's source innerHTML before/after and replay by id — never by a stored
// node reference, which goes stale as soon as an edit re-parses the parent.
// In the live view a parent that holds rendered output (canvas/svg/script
// text) must not be re-parsed, so there the detached rendered node is
// re-inserted next to its recorded sibling instead.

import { getSource, ID_ATTR } from './model.js';

const RENDERED = 'canvas,svg,iframe,video,object,embed';
const detachedLive = new WeakMap(); // op -> last removed live node (keeps rendering)
const normText = (s) => (s || '').replace(/\s+/g, ' ').trim();

/** Live parent can be rebuilt from source HTML without losing rendered/generated content. */
function isPlain(liveParent, srcParent) {
  return !!liveParent && !!srcParent && !liveParent.querySelector(RENDERED)
    && normText(liveParent.textContent) === normText(srcParent.textContent);
}

/** @returns {{type:'delete', id, parentId, nextSiblingId, html, parentBefore, parentAfter}} */
export function deleteElement(model, view, id) {
  const src = getSource(model, id);
  if (!src) throw new Error(`no element ${id}`);
  if (src === model.doc.body || src === model.doc.documentElement) throw new Error('cannot delete body');
  const srcParent = src.parentElement;
  const live = view.liveById(id);
  const liveParent = live?.parentElement;
  const plain = isPlain(liveParent, srcParent);
  const op = {
    type: 'delete', id,
    parentId: srcParent.getAttribute(ID_ATTR),
    nextSiblingId: src.nextElementSibling?.getAttribute(ID_ATTR) ?? null,
    html: src.outerHTML,
    parentBefore: srcParent.innerHTML,
    // Decided once, while the deleted node is still present: a parent holding
    // rendered output (e.g. the chart being deleted) must never be re-parsed.
    livePlain: plain,
  };
  if (view.selectedId?.() === id) view.select(null);
  view.clearHover?.();
  src.remove();
  op.parentAfter = srcParent.innerHTML;
  if (live) {
    if (plain) liveParent.innerHTML = op.parentAfter;
    else { detachedLive.set(op, live); live.remove(); }
  }
  return op;
}

function replayDelete(model, view, op, direction) {
  const srcParent = getSource(model, op.parentId);
  const liveParent = view.liveById(op.parentId);
  const plain = op.livePlain;
  if (srcParent) srcParent.innerHTML = direction === 'undo' ? op.parentBefore : op.parentAfter;
  if (!liveParent) return;
  if (plain) { liveParent.innerHTML = direction === 'undo' ? op.parentBefore : op.parentAfter; return; }
  if (direction === 'redo') {
    const live = view.liveById(op.id);
    if (view.selectedId?.() === op.id) view.select(null);
    if (live) { detachedLive.set(op, live); live.remove(); }
    return;
  }
  const node = detachedLive.get(op);
  if (!node || view.liveById(op.id)) return;
  const next = op.nextSiblingId ? view.liveById(op.nextSiblingId) : null;
  if (next && next.parentElement === liveParent) liveParent.insertBefore(node, next);
  else liveParent.appendChild(node);
}

function applyOp(model, view, op, direction) {
  if (op.type === 'edit') {
    const html = direction === 'undo' ? op.before : op.after;
    const src = getSource(model, op.id);
    const live = view.liveById(op.id);
    if (src) src.innerHTML = html;
    if (live) live.innerHTML = html;
  } else if (op.type === 'delete') {
    replayDelete(model, view, op, direction);
  }
}

export function createHistory(model, view) {
  const stack = [];
  let pos = 0; // number of applied ops
  let savedPos = 0;
  return {
    push(op) {
      stack.length = pos;
      if (savedPos > pos) savedPos = -1; // saved state is no longer reachable
      stack.push(op);
      pos += 1;
    },
    undo() {
      if (pos === 0) return false;
      pos -= 1;
      applyOp(model, view, stack[pos], 'undo');
      return true;
    },
    redo() {
      if (pos === stack.length) return false;
      applyOp(model, view, stack[pos], 'redo');
      pos += 1;
      return true;
    },
    canUndo: () => pos > 0,
    canRedo: () => pos < stack.length,
    dirty: () => pos !== savedPos,
    markSaved() { savedPos = pos; },
    peek: () => stack[pos - 1] ?? null,
  };
}
