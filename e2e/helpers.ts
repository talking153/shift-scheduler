import { expect, type Page } from '@playwright/test';

/** The current week's Sunday (what the board opens on). Never a fixed date: links of a past week are expired. */
export const WEEK = (() => { const d = new Date(); const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); x.setUTCDate(x.getUTCDate() - x.getUTCDay()); return x.toISOString().slice(0, 10); })();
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

/** Fills the first open slot (of `scope`, default the board) that offers someone with this status; returns who and where. */
export async function fillSlot(page: Page, status: 'ok' | 'warn' = 'ok', skip = 0) {
  const slots = page.getByTestId('empty-slot');
  const n = await slots.count();
  for (let i = skip; i < n; i++) {
    const slot = slots.nth(i);
    const shift = (await slot.locator('xpath=ancestor::article').getAttribute('data-key'))!;
    await slot.click();
    const sheet = page.locator('dialog.sheet');
    await expect(sheet).toBeVisible();
    const option = sheet.locator(`[data-testid="fill-option"][data-status="${status}"]`).first();
    if (await option.count()) {
      const name = (await option.locator('span').first().innerText()).trim();
      await option.click();
      return { name, shift };
    }
    await sheet.getByRole('button').first().click(); // close, try the next slot
    await expect(sheet).toHaveCount(0);
  }
  throw new Error(`no open slot offers a "${status}" person`);
}
export const saved = (page: Page) => expect(page.getByTestId('save-state')).toHaveText(/^(Saved|נשמר)$/, { timeout: 15_000 });
export async function publishNow(page: Page) {
  await page.getByTestId('publish-btn').click();
  await expect(page.getByTestId('publish-sheet')).toBeVisible();
  if (await page.getByTestId('ack').count()) await page.getByTestId('ack').check();
  await page.getByTestId('publish-confirm').click();
  await expect(page.getByTestId('pub-done')).toBeVisible();
}
/** Reset, theme and (when the toolbar is tight) the links are in the toolbar's menu. */
export const openMenu = async (page: Page) => { await page.getByTestId('more-menu').click(); await expect(page.getByTestId('theme-toggle')).toBeVisible(); };
/** The send list is collapsed when it is long: open it. */
export async function openSendList(page: Page) {
  const d = page.getByTestId('send-list');
  if (!(await d.evaluate((x) => (x as HTMLDetailsElement).open))) await d.locator('summary').click();
}
