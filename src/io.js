// File in/out. Chromium: File System Access API (open + overwrite in place).
// Everywhere else (or when forced for tests): <input type=file> + download.

const HTML_TYPES = [{ description: 'HTML 報告', accept: { 'text/html': ['.html', '.htm'] } }];
export const NOT_HTML = '請選擇 .html 檔案';
const isHtmlName = (name) => /\.html?$/i.test(name || '');
const forceDownload = () => !!window.__HED_FORCE_DOWNLOAD;

async function fromFile(file, handle) {
  if (!file || !isHtmlName(file.name)) throw new Error(NOT_HTML);
  return { name: file.name, text: await file.text(), handle: handle ?? null };
}

/** @returns {Promise<{name:string,text:string,handle:any}|null>} null when cancelled */
export async function openViaPicker() {
  if (window.showOpenFilePicker && !forceDownload()) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: HTML_TYPES });
      return fromFile(await handle.getFile(), handle);
    } catch (e) {
      if (e.name === 'AbortError') return null;
      if (e.message === NOT_HTML) throw e;
    }
  }
  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.html,.htm,text/html' });
    input.addEventListener('change', () => fromFile(input.files[0], null).then(resolve, reject));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Must be called synchronously inside the drop handler (handles expire after it). */
export function readDropped(dataTransfer) {
  const item = [...(dataTransfer?.items || [])].find((i) => i.kind === 'file');
  if (!item) return Promise.reject(new Error(NOT_HTML));
  const handlePromise = item.getAsFileSystemHandle ? item.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null);
  const file = item.getAsFile();
  return handlePromise.then((h) => fromFile(file, h && h.kind === 'file' ? h : null));
}

function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/html;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function writeTo(handle, text) {
  if (handle.queryPermission && (await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('沒有寫入權限');
  }
  const w = await handle.createWritable();
  await w.write(new Blob([text], { type: 'text/html;charset=utf-8' }));
  await w.close();
}

/** @returns {Promise<'overwritten'|'downloaded'>} */
export async function save(text, { name, handle }) {
  if (handle?.createWritable && !forceDownload()) {
    await writeTo(handle, text);
    return 'overwritten';
  }
  download(text, name);
  return 'downloaded';
}

export const editedName = (name) => name.replace(/(\.html?)?$/i, (ext) => `-edited${ext || '.html'}`);

/** @returns {Promise<{status:'saved'|'downloaded', name:string, handle:any}|null>} */
export async function saveAs(text, name) {
  const suggested = editedName(name);
  if (window.showSaveFilePicker && !forceDownload()) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: suggested, types: HTML_TYPES });
      await writeTo(handle, text);
      return { status: 'saved', name: handle.name, handle };
    } catch (e) {
      if (e.name === 'AbortError') return null;
      throw e;
    }
  }
  download(text, suggested);
  return { status: 'downloaded', name: suggested, handle: null };
}
