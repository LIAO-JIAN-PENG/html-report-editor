import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from './helpers.mjs';

const sample = readFileSync(path.join(root, 'samples/ai-report.html'), 'utf8');

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/harness.html');
  await page.waitForFunction(() => window.hedReady);
});

test('roundtrip strips ids', async ({ page }) => {
  const out = await page.evaluate((html) => window.hed.exportHtml(window.hed.parseReport(html)), sample);
  expect(out).not.toContain('data-hed-id');
  expect(out.match(/<script/g).length).toBe(sample.match(/<script/g).length);
  expect(out.startsWith('<!DOCTYPE html>')).toBe(true);
  expect(out).toContain('flowchart LR');
});

test('ids only in body', async ({ page }) => {
  const r = await page.evaluate((html) => {
    const m = window.hed.parseReport(html);
    const all = [m.doc.body, ...m.doc.body.querySelectorAll('*')];
    return {
      headHas: !!m.doc.head.querySelector('[data-hed-id]'),
      missing: all.filter((e) => !e.hasAttribute('data-hed-id')).length,
      found: window.hed.getSource(m, m.doc.querySelector('h1').dataset.hedId)?.tagName,
      viewHasIds: window.hed.sourceForView(m).includes('data-hed-id'),
    };
  }, sample);
  expect(r).toEqual({ headHas: false, missing: 0, found: 'H1', viewHasIds: true });
});

test('charset added when missing', async ({ page }) => {
  const [a, b] = await page.evaluate(() => [
    window.hed.exportHtml(window.hed.parseReport('<html><head></head><body><p>中文</p></body></html>')),
    window.hed.exportHtml(window.hed.parseReport('<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body><p>中文</p></body></html>')),
  ]);
  expect(a.match(/<meta charset="utf-8">/g)?.length).toBe(1);
  expect(b.match(/charset/gi).length).toBe(1);
});
