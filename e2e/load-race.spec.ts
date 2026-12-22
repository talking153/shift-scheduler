import { expect, test } from '@playwright/test';
import { boardReady, fillSlot, loadDemo, saved, SIZES, WEEK } from './helpers';

// Overlapping board loads: only the newest may touch the screen. Production build; the StrictMode pair is in dev-smoke.
const next = (() => { const d = new Date(`${WEEK}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); })();
const failed = (page: import('@playwright/test').Page) => page.getByText("We could not load the schedule");

test.beforeEach(async ({ page }) => { await page.setViewportSize(SIZES.desktop); });

for (const [how, late] of [['fails', 'abort'], ['succeeds', 'ok']] as const) {
  test(`a slow load of the week before that ${how} late does not replace the week on screen`, async ({ page }) => {
    await loadDemo(page);
    await boardReady(page, 'en');
    await fillSlot(page); // one person this week, nobody next week
    await saved(page);
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    let answered = false;
    await page.route(`**/weeks/${WEEK}/board`, async (route) => {
      await held;
      await (late === 'abort' ? route.abort('connectionreset') : route.continue()).catch(() => {}); // already aborted by the page: fine
      answered = true;
    });
    await page.reload();
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(page.getByTestId('empty')).toBeVisible();
    release();
    await expect.poll(() => answered).toBe(true);
    await page.waitForTimeout(500);
    expect(page.url()).toContain(next);
    await expect(failed(page)).toHaveCount(0);
    await expect(page.getByTestId('chip')).toHaveCount(0); // not the other week's person
    await expect(page.getByTestId('empty')).toBeVisible();
  });
}

test('new visitor, first load fails: Retry loads the board and the requested build still starts', async ({ page }) => {
  let n = 0;
  await page.route('**/board', (route) => (n++ === 0 ? route.abort('connectionreset') : route.continue()));
  await page.goto('/?lang=en');
  await page.getByTestId('build').click();
  await expect(failed(page)).toBeVisible();
  expect(page.url()).toContain('build=1');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('improved')).toBeVisible({ timeout: 90_000 });
  expect(page.url()).not.toContain('build=1');
});
