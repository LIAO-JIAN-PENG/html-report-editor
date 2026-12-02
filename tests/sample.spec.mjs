import { test, expect } from '@playwright/test';
import { fileUrl } from './helpers.mjs';

test('sample renders charts', async ({ page }) => {
  await page.goto(fileUrl('samples/ai-report.html'));
  await expect(page.locator('#flow svg')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.locator('#chart canvas').evaluate((c) => c.toDataURL().length)).toBeGreaterThan(5000);
  await expect(page.locator('#updated')).not.toBeEmpty();
});
