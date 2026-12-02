// Delete + undo/redo. Every operation is applied to BOTH the source model and
// the live view. Deleted nodes are kept detached (not re-parsed) so that a
// restored chart/diagram comes back already rendered.

import { getSource, ID_ATTR } from './model.js';

const detached = new WeakMap(); // op -> { src, live, srcNext, liveNext, srcParent, liveParent }

/** @returns {{type:'delete', id:string, parentId:string, nextSiblingId:string|null, html:string}} */
export function deleteElement(model, view, id) {
  const src = getSource(model, id);
  if (!src) throw new Error(`no element ${id}`);
  if (src === model.doc.body || src === model.doc.documentElement) throw new Error('cannot delete body');
  const live = view.liveById(id);
  const op = {
    type: 'delete', id,
    parentId: src.parentElement.getAttribute(ID_ATTR),
    nextSiblingId: src.nextElementSibling?.getAttribute(ID_ATTR) ?? null,
    html: src.outerHTML,
  };
  detached.set(op, {
    src, srcParent: src.parentNode, srcNext: src.nextSibling,
    live, liveParent: live?.parentNode, liveNext: live?.nextSibling,
  });
  if (view.selectedId?.() === id) view.select(null);
  view.clearHover?.();
  src.remove();
  live?.remove();
  return op;
}

function reinsert(node, parent, next) {
  if (!node || !parent) return;
  if (next && next.parentNode === parent) parent.insertBefore(node, next);
  else parent.appendChild(node);
}

function applyOp(model, view, op, direction) {
  if (op.type === 'edit') {
    const html = direction === 'undo' ? op.before : op.after;
    const src = getSource(model, op.id);
    const live = view.liveById(op.id);
    if (src) src.innerHTML = html;
    if (live) live.innerHTML = html;
    return;
  }
  if (op.type === 'delete') {
    const d = detached.get(op);
    if (direction === 'undo') {
      reinsert(d.src, d.srcParent, d.srcNext);
      reinsert(d.live, d.liveParent, d.liveNext);
    } else {
      if (view.selectedId?.() === op.id) view.select(null);
      d.src.remove();
      d.live?.remove();
    }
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
    /** id touched by the op that the next undo would revert (for re-selecting). */
    peek: () => stack[pos - 1] ?? null,
  };
}
