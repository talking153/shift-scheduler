import { expect, type Page } from '@playwright/test';

export const WEEK = '2026-12-06';
export const SIZES = { desktop: { width: 1280, height: 900 }, mobile: { width: 375, height: 812 } } as const;

/** Loads the demo café into the page's session (cookie is shared with page.request). */
export async function loadDemo(page: Page) {
  const r = await page.request.post('/api/v1/business/demo');
  expect(r.ok()).toBe(true);
}

export async function boardReady(page: Page, lang: 'he' | 'en', theme: 'light' | 'dark' = 'light') {
  await page.goto(`/manager/week?week=${WEEK}&lang=${lang}&theme=${theme}`);
  await expect(page.getByTestId('week-title')).toBeVisible();
  await expect(page.getByTestId('solve')).toBeEnabled({ timeout: 30_000 });
}

/** Presses "build schedule" and waits until the result is saved. */
export async function solveBoard(page: Page) {
  await page.getByTestId('solve').click();
  await expect(page.getByTestId('save-state')).toHaveText(/\S/, { timeout: 90_000 });
  await expect(page.getByTestId('solve')).toBeEnabled({ timeout: 90_000 });
}

export const noHorizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
