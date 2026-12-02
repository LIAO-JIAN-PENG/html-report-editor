// Source model: the report's HTML parsed WITHOUT running scripts.
// It is the single source of truth; the rendered iframe is only a view.

const ID_ATTR = 'data-hed-id';

/** @typedef {{ doc: Document, doctype: string, seq: number }} Model */

/** @returns {Model} */
export function parseReport(html) {
  const m = /^\s*(<!doctype[^>]*>)/i.exec(html);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const model = { doc, doctype: m ? m[1] : '', seq: 0 }; // no doctype stays no doctype (quirks mode)
  for (const el of [doc.body, ...doc.body.querySelectorAll('*')]) {
    el.setAttribute(ID_ATTR, nextId(model));
  }
  return model;
}

export function nextId(model) {
  model.seq += 1;
  return String(model.seq);
}

export function getSource(model, id) {
  if (id == null) return null;
  return model.doc.querySelector(`[${ID_ATTR}="${CSS.escape(String(id))}"]`);
}

/** Serialized source including ids — what the iframe renders. */
export function sourceForView(model) {
  return serialize(model, model.doc.documentElement);
}

// Everything at document level, in order: doctype as written, comments, <html>.
function serialize(model, root) {
  const parts = [];
  for (const n of model.doc.childNodes) {
    if (n.nodeType === Node.DOCUMENT_TYPE_NODE) { if (model.doctype) parts.push(model.doctype); }
    else if (n.nodeType === Node.COMMENT_NODE) parts.push(`<!--${n.data}-->`);
    else if (n === model.doc.documentElement) parts.push(root.outerHTML);
  }
  return parts.join('\n');
}

/** Clean HTML for saving: ids stripped, charset guaranteed. */
export function exportHtml(model) {
  const root = model.doc.documentElement.cloneNode(true);
  for (const el of root.querySelectorAll(`[${ID_ATTR}]`)) el.removeAttribute(ID_ATTR);
  const head = root.querySelector('head');
  const hasCharset = head && head.querySelector('meta[charset], meta[http-equiv="content-type" i]');
  if (head && !hasCharset) {
    const meta = model.doc.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    head.prepend(meta);
  }
  return serialize(model, root);
}

export { ID_ATTR };
