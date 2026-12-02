import { test, expect } from '@playwright/test';

const NOTICE = '此區塊由程式產生，可刪除但無法直接編輯文字';

async function setup(page) {
  await page.goto('/tests/harness.html');
  await page.waitForFunction(() => window.hedReady);
  await page.evaluate(async () => {
    const html = await (await fetch('/samples/ai-report.html')).text();
    await window.mount(html);
  });
  return page.frameLocator('#view');
}
const src = (page, sel) => page.evaluate((s) => window.m.doc.querySelector(s).innerHTML, sel);
const events = (page) => page.evaluate(() => window.events);
const selectAll = (page) => page.keyboard.press('ControlOrMeta+A');

test('click selects with label and path', async ({ page }) => {
  const f = await setup(page);
  await f.locator('h1').click();
  const { select } = await events(page);
  const info = select.at(-1);
  expect(info).toMatchObject({ tag: 'h1', label: '標題', editable: true });
  expect(info.path.at(-1)).toBe('h1');
  await expect(f.locator('h1')).toHaveClass(/hed-selected/);
});

test('dblclick paragraph edits source', async ({ page }) => {
  const f = await setup(page);
  await f.locator('#intro').dblclick();
  await selectAll(page);
  await page.keyboard.type('新的導言');
  await page.keyboard.press('Enter');
  expect(await src(page, '#intro')).toBe('新的導言');
  expect((await events(page)).edit).toHaveLength(1);
  await expect(f.locator('#intro')).not.toHaveAttribute('contenteditable');
});

test('IME enter does not commit', async ({ page }) => {
  const f = await setup(page);
  await f.locator('#intro').dblclick();
  await f.locator('#intro').evaluate((el) =>
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
  await expect(f.locator('#intro')).toHaveAttribute('contenteditable', 'true');
  expect((await events(page)).edit).toHaveLength(0);
});

test('Esc cancels', async ({ page }) => {
  const f = await setup(page);
  const before = await src(page, 'h1');
  await f.locator('h1').dblclick();
  await page.keyboard.type('XYZ');
  await page.keyboard.press('Escape');
  expect(await src(page, 'h1')).toBe(before);
  await expect(f.locator('h1')).toHaveText(before);
  expect((await events(page)).edit).toHaveLength(0);
});

test('inline markup preserved', async ({ page }) => {
  const f = await setup(page);
  await f.locator('#intro').dblclick();
  await f.locator('#intro').evaluate((el) => {
    const r = el.ownerDocument.createRange(); r.selectNodeContents(el); r.collapse(false);
    const s = el.ownerDocument.getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await page.keyboard.type('！');
  await page.keyboard.press('Enter');
  const html = await src(page, '#intro');
  expect(html).toMatch(/<strong[^>]*>48 萬<\/strong>/);
  expect(html.endsWith('！')).toBe(true);
});

test('paste is plain text', async ({ page }) => {
  const f = await setup(page);
  await f.locator('#intro').dblclick();
  await selectAll(page);
  await f.locator('#intro').evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData('text/html', '<b style="color:red">X</b>');
    dt.setData('text/plain', 'X');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.keyboard.press('Enter');
  expect(await src(page, '#intro')).toBe('X');
});

test('script-mutated is not editable', async ({ page }) => {
  const f = await setup(page);
  await f.locator('#updated').click();
  expect((await events(page)).select.at(-1)).toMatchObject({ tag: 'span', editable: false });
  await f.locator('#updated').dblclick();
  await expect(f.locator('#updated')).not.toHaveAttribute('contenteditable');
});

test('mermaid text is delete-only', async ({ page }) => {
  const f = await setup(page);
  const label = f.locator('#flow svg .nodeLabel, #flow svg text').first();
  await expect(label).toBeVisible({ timeout: 15000 });
  await label.dblclick();
  const ev = await events(page);
  expect(ev.notice).toContain(NOTICE);
  const preId = await f.locator('#flow pre.mermaid').getAttribute('data-hed-id');
  expect(await page.evaluate(() => window.v.selectedId())).toBe(preId);
});

test('table cell edit', async ({ page }) => {
  const f = await setup(page);
  const cell = f.locator('tbody tr:nth-child(1) td:nth-child(3)');
  await cell.dblclick();
  await selectAll(page);
  await page.keyboard.type('42%');
  await page.keyboard.press('Enter');
  expect(await src(page, 'tbody tr:nth-child(1) td:nth-child(3)')).toBe('42%');
});

test('select parent and keys forwarded', async ({ page }) => {
  const f = await setup(page);
  await f.locator('tbody tr:nth-child(2) td:nth-child(1)').click();
  await page.evaluate(() => window.v.selectParent());
  expect((await events(page)).select.at(-1)).toMatchObject({ tag: 'tr', label: '表格列', editable: false });
  await page.keyboard.press('Delete');
  expect((await events(page)).key).toContain('Delete');
});

test('interactive before slow report scripts finish loading', async ({ page }) => {
  await page.route('**/mermaid*/**', async (route) => { await new Promise((r) => setTimeout(r, 4000)); await route.continue(); });
  await page.goto('/tests/harness.html');
  await page.waitForFunction(() => window.hedReady);
  const ms = await page.evaluate(async () => {
    const html = await (await fetch('/samples/ai-report.html')).text();
    const t = performance.now();
    await window.mount(html);
    return performance.now() - t;
  });
  expect(ms).toBeLessThan(2000);
  await page.frameLocator('#view').locator('h1').click();
  expect((await events(page)).select.at(-1)).toMatchObject({ tag: 'h1' });
});
