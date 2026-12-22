import { expect, test } from '@playwright/test';
import { boardReady, fillSlot, loadDemo, saved, SIZES } from './helpers';

// Runs on the Vite DEV server (project `dev`). StrictMode mounts, unmounts and mounts again there, which the production
// build never does: every sheet once closed the moment it opened, in dev only.
test.beforeEach(async ({ page }) => {
  await page.setViewportSize(SIZES.desktop);
  await loadDemo(page);
  await boardReady(page, 'he');
});
/** A sheet must still be open after the async `close` event of the StrictMode remount has had time to fire. */
const staysOpen = async (page: import('@playwright/test').Page) => {
  await expect(page.locator('dialog.sheet')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator('dialog.sheet')).toBeVisible();
};

test('dev: the app really runs in StrictMode development', async ({ page }) => {
  expect(await page.locator('script[src^="/@vite/client"]').count()).toBe(1);
});

test('dev: add, actions and remove', async ({ page }) => {
  await page.getByTestId('empty-slot').first().click();
  await staysOpen(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.sheet')).toHaveCount(0);

  await fillSlot(page);
  await saved(page);
  await expect(page.getByTestId('chip')).toHaveCount(1);

  await page.getByTestId('menu-btn').click();
  await staysOpen(page);
  await page.getByTestId('remove-btn').click();
  await expect(page.locator('dialog.sheet')).toHaveCount(0);
  await expect(page.getByTestId('chip')).toHaveCount(0);
  await saved(page);
});

test('dev: override asks and is kept', async ({ page }) => {
  await fillSlot(page);
  await saved(page);
  await fillSlot(page, 'warn'); // for example a second shift on the same day
  await staysOpen(page);
  await page.getByTestId('confirm-keep').click();
  await expect(page.locator('dialog.sheet')).toHaveCount(0);
  await saved(page);
  await expect(page.locator('[data-testid="chip"][data-override="true"]')).toHaveCount(1);
});

test('dev: publish', async ({ page }) => {
  await fillSlot(page);
  await saved(page);
  await page.getByTestId('publish-btn').click();
  await staysOpen(page);
  await page.getByTestId('publish-confirm').click();
  await expect(page.getByTestId('pub-state')).toHaveAttribute('data-state', 'published');
});
