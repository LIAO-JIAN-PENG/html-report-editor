import { test, expect } from '@playwright/test';
import { canvasSize } from './helpers.mjs';

async function setup(page) {
  await page.goto('/tests/harness.html');
  await page.waitForFunction(() => window.hedReady);
  await page.evaluate(async () => {
    const html = await (await fetch('/samples/ai-report.html')).text();
    await window.mount(html);
    window.H = await import('/src/history.js');
    window.h = window.H.createHistory(window.m, window.v);
  });
  return page.frameLocator('#view');
}
const idOf = (f, sel) => f.locator(sel).getAttribute('data-hed-id');
const del = (page, id) => page.evaluate((id) => window.h.push(window.H.deleteElement(window.m, window.v, id)), id);

test('delete table row', async ({ page }) => {
  const f = await setup(page);
  await del(page, await idOf(f, 'tbody tr:nth-child(2)'));
  expect(await page.evaluate(() => window.m.doc.querySelectorAll('tbody tr').length)).toBe(4);
  await expect(f.locator('tbody tr')).toHaveCount(4);
  expect(await page.evaluate(() => window.hed.exportHtml(window.m))).not.toContain('+0.2pt');
});

test('delete body throws', async ({ page }) => {
  await setup(page);
  const msg = await page.evaluate(() => {
    try { window.H.deleteElement(window.m, window.v, window.m.doc.body.dataset.hedId); return 'no'; } catch (e) { return 'threw'; }
  });
  expect(msg).toBe('threw');
});

test('delete chart figure then undo', async ({ page }) => {
  const f = await setup(page);
  await expect.poll(() => canvasSize(f.locator('#chart canvas'))).toBeGreaterThan(5000);
  await del(page, await idOf(f, '#chart'));
  await expect(f.locator('#chart')).toHaveCount(0);
  expect(await page.evaluate(() => window.m.doc.querySelector('#chart'))).toBeNull();
  expect(await page.evaluate(() => window.h.undo())).toBe(true);
  await expect(f.locator('#growth > h2 + #chart + p')).toHaveCount(1);
  expect(await canvasSize(f.locator('#chart canvas'))).toBeGreaterThan(5000);
  expect(await page.evaluate(() => !!window.m.doc.querySelector('#growth > h2 + #chart + p'))).toBe(true);
  expect(await page.evaluate(() => window.h.redo())).toBe(true);
  await expect(f.locator('#chart')).toHaveCount(0);
});

test('undo/redo edit', async ({ page }) => {
  const f = await setup(page);
  const original = await f.locator('h1').textContent();
  await f.locator('h1').dblclick();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('新標題');
  await page.keyboard.press('Enter');
  await page.evaluate(() => window.h.push(window.events.edit[0]));
  await page.evaluate(() => window.h.undo());
  await expect(f.locator('h1')).toHaveText(original);
  expect(await page.evaluate(() => window.m.doc.querySelector('h1').textContent)).toBe(original);
  await page.evaluate(() => window.h.redo());
  await expect(f.locator('h1')).toHaveText('新標題');
  expect(await page.evaluate(() => window.m.doc.querySelector('h1').textContent)).toBe('新標題');
});

test('dirty tracking', async ({ page }) => {
  const f = await setup(page);
  const r = [];
  r.push(await page.evaluate(() => window.h.dirty()));
  await del(page, await idOf(f, '#next li:first-child'));
  r.push(await page.evaluate(() => window.h.dirty()));
  r.push(await page.evaluate(() => { window.h.markSaved(); return window.h.dirty(); }));
  r.push(await page.evaluate(() => { window.h.undo(); return window.h.dirty(); }));
  r.push(await page.evaluate(() => [window.h.canUndo(), window.h.canRedo()]));
  expect(r).toEqual([false, true, false, true, [false, true]]);
});
