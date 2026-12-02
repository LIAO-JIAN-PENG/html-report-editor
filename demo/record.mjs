// Scripted product demo → demo/raw/*.webm (convert with ffmpeg, see README).
// Run: npm run build && node demo/tts.mjs <provider> && node demo/record.mjs && node demo/mix.mjs
// Each segment holds at least as long as its narration (demo/audio/vo/durations.json);
// demo/raw/timeline.json records segment starts and sound-effect cues for the mixer.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const W = 1440, H = 900;
const rawDir = path.join(root, 'demo/raw');
rmSync(rawDir, { recursive: true, force: true });
mkdirSync(rawDir, { recursive: true });
const sample = readFileSync(path.join(root, 'samples/ai-report.html'), 'utf8');
const savedPath = path.join(rawDir, 'saved.html');

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: rawDir, size: { width: W, height: H } }, acceptDownloads: true });
const page = await context.newPage();
const t0 = Date.now(); // the recorded video starts with the page
const timeline = { segments: [], sfx: [] };
const mark = (type, extra = {}) => timeline.sfx.push({ t: Date.now() - t0, type, ...extra });
const narration = JSON.parse(readFileSync(path.join(root, 'demo/narration.json'), 'utf8'));
let voDur = {};
try { voDur = JSON.parse(readFileSync(path.join(root, 'demo/audio/vo/durations.json'), 'utf8')).durations; } catch { /* silent cut */ }
await page.addInitScript(() => { window.__HED_FORCE_DOWNLOAD = true; });
page.on('download', (d) => d.saveAs(savedPath));
await page.goto(pathToFileURL(path.join(root, 'editor.html')).href);
const frame = page.frameLocator('#report');
const wait = (ms) => page.waitForTimeout(ms);

// ---------- overlay: cursor, captions, key badges, title cards ----------
await page.evaluate(() => {
  const css = document.createElement('style');
  css.textContent = `
  #demo-cursor{position:fixed;z-index:99999;width:22px;height:22px;margin:-3px 0 0 -3px;pointer-events:none;
    left:720px;top:450px;transition:transform .12s}
  #demo-cursor svg{filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
  #demo-cursor.down{transform:scale(.82)}
  .demo-ripple{position:fixed;z-index:99998;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;
    border:3px solid #3355e0;pointer-events:none;animation:rip .5s ease-out forwards}
  @keyframes rip{from{opacity:.9;transform:scale(.3)}to{opacity:0;transform:scale(1.6)}}
  #demo-caption{position:fixed;z-index:99997;left:50%;bottom:64px;transform:translateX(-50%);pointer-events:none;
    background:rgba(20,28,48,.92);color:#fff;font:600 24px/1.4 -apple-system,"PingFang TC",sans-serif;
    padding:14px 28px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.25);opacity:0;transition:opacity .3s;white-space:nowrap}
  #demo-caption.show{opacity:1}
  #demo-key{position:fixed;z-index:99997;right:28px;bottom:64px;pointer-events:none;opacity:0;transition:opacity .2s;
    background:#fff;color:#1c2740;border:1px solid #c9d1e0;border-bottom-width:3px;border-radius:8px;
    font:700 20px/1 -apple-system,sans-serif;padding:10px 16px}
  #demo-key.show{opacity:1}
  #demo-card{position:fixed;inset:0;z-index:100000;background:#1c2740;color:#fff;display:grid;place-content:center;
    text-align:center;font-family:-apple-system,"PingFang TC",sans-serif;transition:opacity .6s}
  #demo-card h1{font-size:54px;margin:0 0 14px;font-weight:750}
  #demo-card p{font-size:24px;margin:0;color:#b9c4dd}
  #demo-card.hide{opacity:0;pointer-events:none}`;
  document.head.appendChild(css);
  document.body.insertAdjacentHTML('beforeend', `
    <div id="demo-cursor"><svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2l17 11-8 1.5L7 23z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></div>
    <div id="demo-caption"></div><div id="demo-key"></div>
    <div id="demo-card"><div><h1>HTML Report Editor</h1><p>AI 報告的最後一哩，自己改就好</p></div></div>`);
});

let cx = 720, cy = 450;
async function moveTo(x, y, ms = 650) {
  const steps = Math.max(8, Math.round(ms / 16));
  const sx = cx, sy = cy;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, e = t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    cx = sx + (x - sx) * e; cy = sy + (y - sy) * e;
    await page.mouse.move(cx, cy);
    await page.evaluate(([x, y]) => { const c = document.getElementById('demo-cursor'); c.style.left = `${x}px`; c.style.top = `${y}px`; }, [cx, cy]);
  }
}
async function ripple() {
  mark('click');
  await page.evaluate(([x, y]) => {
    const r = Object.assign(document.createElement('div'), { className: 'demo-ripple' });
    r.style.left = `${x}px`; r.style.top = `${y}px`; document.body.appendChild(r); setTimeout(() => r.remove(), 600);
    const c = document.getElementById('demo-cursor'); c.classList.add('down'); setTimeout(() => c.classList.remove('down'), 140);
  }, [cx, cy]);
}
async function center(locator, dx = 0) {
  const b = await locator.boundingBox();
  return [b.x + Math.min(b.width / 2, 160) + dx, b.y + b.height / 2];
}
async function click(locator, { double = false, dx = 0 } = {}) {
  const [x, y] = await center(locator, dx);
  await moveTo(x, y);
  await wait(180);
  await ripple();
  if (double) await page.mouse.dblclick(x, y); else await page.mouse.click(x, y);
  await wait(250);
}
async function caption(text, hold = 0) {
  mark('whoosh');
  await page.evaluate((t) => { const c = document.getElementById('demo-caption'); c.textContent = t; c.classList.add('show'); }, text);
  if (hold) await wait(hold);
}
async function key(combo, label) {
  await page.evaluate((l) => { const k = document.getElementById('demo-key'); k.textContent = l; k.classList.add('show'); }, label);
  await wait(350);
  mark('key');
  await page.keyboard.press(combo);
  await wait(700);
  await page.evaluate(() => document.getElementById('demo-key').classList.remove('show'));
}
async function typeSlow(text) {
  const start = Date.now() - t0;
  await page.keyboard.type(text, { delay: 75 });
  mark('typing', { t: start, dur: Date.now() - t0 - start });
}
async function scrollReport(selector) {
  await frame.locator(selector).evaluate((el) => {
    const top = el.getBoundingClientRect().top + el.ownerDocument.defaultView.scrollY - 140;
    el.ownerDocument.defaultView.scrollTo({ top, behavior: 'smooth' });
  });
  await wait(1500);
}
async function dropFile(name, text) {
  await page.evaluate(([name, text]) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], name, { type: 'text/html' }));
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
    window.__demoDrop = () => document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, [name, text]);
  await wait(1500);
  await page.evaluate(() => window.__demoDrop());
  await frame.locator('h1').waitFor();
}

// ---------- the story: one action per narration segment ----------
const VO_LEAD = 250, VO_TAIL = 650; // narration starts 250ms into a segment; breathe after it
const actions = {
  async hook() { await wait(800); },
  async open() {
    await moveTo(720, 470, 900);
    await wait(500);
    await dropFile('q3-report.html', sample);
    await frame.locator('#flow svg').waitFor({ timeout: 20000 });
    await wait(900);
  },
  async title() {
    await click(frame.locator('h1'), { double: true });
    await page.keyboard.press('ControlOrMeta+A');
    await typeSlow('Lumen Notes Q3 營運報告（主管簡報版）');
    await key('Enter', 'Enter');
  },
  async caption() {
    await scrollReport('#chart');
    await click(frame.locator('#chart figcaption'), { double: true });
    await page.keyboard.press('ControlOrMeta+A');
    await typeSlow('圖 1：1–9 月 MAU（萬人）。AI 摘要上線後連續三個月創新高。');
    await key('Enter', 'Enter');
  },
  async table() {
    await scrollReport('#kpi');
    await click(frame.locator('tbody tr:nth-child(3) td:nth-child(3)'), { double: true });
    await page.keyboard.press('ControlOrMeta+A');
    await typeSlow('26%');
    await key('Enter', 'Enter');
    await click(frame.locator('tbody tr:nth-child(3) td:nth-child(4)'), { double: true });
    await page.keyboard.press('ControlOrMeta+A');
    await typeSlow('-5pt');
    await key('Enter', 'Enter');
  },
  async para() {
    await scrollReport('#growth > p');
    await click(frame.locator('#growth > p'));
    await wait(500);
    await key('Delete', 'Delete');
  },
  async chart() {
    await scrollReport('#flow');
    await click(frame.locator('#flow svg').first());
    await wait(400);
    await key('ArrowUp', '↑');
    await wait(300);
    await key('Delete', 'Delete');
  },
  async undo() {
    await wait(300);
    await key('ControlOrMeta+Z', '⌘ Z');
    await frame.locator('#flow svg').waitFor();
    await wait(600);
  },
  async save() {
    await click(page.locator('#btn-save'));
    await wait(1200);
    for (let i = 0; i < 20 && !existsSync(savedPath); i++) await wait(200);
    await dropFile('q3-report.html', readFileSync(savedPath, 'utf8'));
    await frame.locator('#flow svg').waitFor({ timeout: 20000 });
    await scrollReport('#growth');
    await wait(700);
    await scrollReport('#flow');
  },
  async outro() { await wait(400); },
};

await wait(1600);
mark('swell');
await page.evaluate(() => document.getElementById('demo-card').classList.add('hide'));
await wait(700);

for (const seg of narration.segments) {
  const start = Date.now() - t0;
  timeline.segments.push({ id: seg.id, t: start, voAt: start + VO_LEAD });
  await caption(seg.caption);
  await actions[seg.id]();
  const need = VO_LEAD + (voDur[seg.id] || 2000) + VO_TAIL;
  const spent = Date.now() - t0 - start;
  if (spent < need) await wait(need - spent);
}

mark('swell');
await page.evaluate(() => {
  const c = document.getElementById('demo-card');
  c.querySelector('p').textContent = '單一檔案・免安裝・圖表原樣保留';
  c.classList.remove('hide');
});
await wait(3200);
timeline.end = Date.now() - t0;

const video = await page.video().path();
await context.close();
await browser.close();
writeFileSync(path.join(rawDir, 'timeline.json'), JSON.stringify({ video, ...timeline }, null, 2));
console.log(`video: ${video}  (${(timeline.end / 1000).toFixed(1)}s, ${timeline.sfx.length} sfx cues)`);
