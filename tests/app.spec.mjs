import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileUrl, root, canvasSize } from './helpers.mjs';

const EDITOR = fileUrl('editor.html');
const sample = readFileSync(path.join(root, 'samples/ai-report.html'), 'utf8');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { window.__HED_FORCE_DOWNLOAD = true; });
  await page.goto(EDITOR);
});

async function loadSample(page) {
  await page.getByRole('button', { name: '載入範例報告' }).click();
  const f = page.frameLocator('#report');
  await expect(f.locator('h1')).toBeVisible();
  return f;
}

test('empty state', async ({ page }) => {
  await expect(page.getByText('把 AI 生成的 HTML 報告拖到這裡')).toBeVisible();
  await expect(page.locator('#btn-open')).toBeHidden();
  await expect(page.locator('#report')).toBeHidden();
});

test('load sample, edit, delete, save roundtrip', async ({ page, context }, info) => {
  const f = await loadSample(page);
  await f.locator('h1').dblclick();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Q3 產品報告（修訂版）');
  await page.keyboard.press('Enter');
  await f.locator('#next li:first-child').click();
  await page.keyboard.press('Delete');
  await expect(f.locator('#next li')).toHaveCount(3);

  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '另存新檔' }).click()]);
  const out = info.outputPath('saved.html');
  await dl.saveAs(out);
  const text = readFileSync(out, 'utf8');
  expect(text).not.toMatch(/data-hed-id|hed-|contenteditable/);
  expect(text).toContain('Q3 產品報告（修訂版）');
  expect(text).not.toContain('延長企業試用期至 30 天，並設定');

  const p2 = await context.newPage();
  await p2.goto(fileUrl(path.relative(root, out)));
  await expect(p2.locator('h1')).toHaveText('Q3 產品報告（修訂版）');
  await expect(p2.locator('#next li')).toHaveCount(3);
  await expect(p2.locator('#flow svg')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => canvasSize(p2.locator('#chart canvas'))).toBeGreaterThan(5000);
});

test('dirty badge and shortcuts', async ({ page }) => {
  const f = await loadSample(page);
  const original = await f.locator('h1').textContent();
  await expect(page.locator('#dirty')).toBeHidden();
  await f.locator('h1').dblclick();
  await expect(page.locator('#mode')).toHaveText('編輯中：Enter 完成，Esc 取消');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('改過的標題');
  await page.keyboard.press('Enter');
  await expect(page.locator('#dirty')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(f.locator('h1')).toHaveText(original);
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect(f.locator('h1')).toHaveText('改過的標題');
  await f.locator('#intro').click();
  await page.keyboard.press('Delete');
  await expect(f.locator('#intro')).toHaveCount(0);
  await f.locator('tbody tr:nth-child(2) td:nth-child(1)').click();
  await expect(page.locator('#crumbs li').last()).toHaveText('儲存格');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#crumbs li').last()).toHaveText('表格列');
});

test('toolbar delete and generated notice', async ({ page }) => {
  const f = await loadSample(page);
  await expect(page.getByRole('button', { name: '刪除' })).toBeDisabled();
  const label = f.locator('#flow svg .nodeLabel, #flow svg text').first();
  await expect(label).toBeVisible({ timeout: 15000 });
  await label.dblclick();
  await expect(page.locator('#toast')).toContainText('此區塊由程式產生，可刪除但無法直接編輯文字');
  await page.getByRole('button', { name: '刪除' }).click();
  await expect(f.locator('#flow pre')).toHaveCount(0);
});

test('drop file', async ({ page }) => {
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'report.html', { type: 'text/html' }));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, sample);
  await expect(page.frameLocator('#report').locator('h1')).toBeVisible();
  await expect(page.locator('#filename')).toHaveText('report.html');
});

test('drop non-html shows error', async ({ page }) => {
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' }));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('#toast')).toContainText('請選擇 .html 檔案');
});
