import { expect, test, type Page } from '@playwright/test';
import { boardReady, loadDemo, openMenu, SIZES, solveBoard, WEEK } from './helpers';

// A build belongs to one week of one café. Changing the week, resetting the demo or leaving the board cancels it: a late
// result is never shown on, or saved to, anything else. Checked on the screen and in what the server stores.
const NEXT = (() => { const d = new Date(`${WEEK}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); })();
const LATE = 2500; // the solver's messages reach the page this much later, so every test acts in the middle of a run
const OVER = LATE + 6000; // by now the run would be finished and saved

const storedIn = async (page: Page, week: string): Promise<number> => (await (await page.request.get(`/api/v1/weeks/${week}/board`)).json()).input.week.assignments.length;
const chips = (page: Page) => page.getByTestId('chip');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(SIZES.desktop);
  await page.addInitScript((late) => {
    const Real = window.Worker;
    window.Worker = class extends Real {
      override addEventListener(type: string, listener: any) {
        super.addEventListener(type, (e: any) => { if (e.data && 'id' in e.data) setTimeout(() => listener(e), late); else listener(e); });
      }
    } as typeof Worker;
  }, LATE);
  await loadDemo(page);
});

test('changing the week during a build cancels it: nothing on or in either week, and going back works', async ({ page }) => {
  await boardReady(page, 'en');
  await page.getByTestId('solve').click();
  await expect(page.getByTestId('phase')).toBeVisible();
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByTestId('empty')).toBeVisible();
  await page.waitForTimeout(OVER);
  expect(page.url()).toContain(NEXT);
  await expect(chips(page)).toHaveCount(0);
  await expect(page.getByTestId('empty')).toBeVisible();
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'idle');
  expect([await storedIn(page, WEEK), await storedIn(page, NEXT)]).toEqual([0, 0]);

  await page.goBack();
  await expect(page.getByTestId('empty')).toBeVisible();
  await expect(chips(page)).toHaveCount(0);
  await solveBoard(page); // the solver still works, for this week only
  await expect(page.getByTestId('improved')).toBeVisible();
  const n = await chips(page).count();
  expect(n).toBeGreaterThan(0);
  expect([await storedIn(page, WEEK), await storedIn(page, NEXT)]).toEqual([n, 0]);
});

test('a rebuild cancelled by changing the week leaves the stored schedule as it was', async ({ page }) => {
  await boardReady(page, 'en');
  await solveBoard(page);
  const n = await chips(page).count();
  await page.getByTestId('solve').click();
  await expect(page.getByTestId('phase')).toBeVisible();
  await page.getByRole('button', { name: 'Next week' }).click();
  await page.waitForTimeout(OVER);
  await expect(chips(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(chips(page)).toHaveCount(n);
  expect([await storedIn(page, WEEK), await storedIn(page, NEXT)]).toEqual([n, 0]);
});

for (const answer of ['accepted', 'refused'] as const) {
  test(`a save that is ${answer} after the week changed does not touch the week on screen`, async ({ page }) => {
    await boardReady(page, 'en');
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    let answered = false;
    await page.route(`**/weeks/${WEEK}/board`, async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      await held;
      await (answer === 'accepted' ? route.continue() : route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', params: {} } } }));
      answered = true;
    });
    const put = page.waitForRequest((r) => r.method() === 'PUT');
    await page.getByTestId('solve').click();
    await put;
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(page.getByTestId('empty')).toBeVisible();
    release();
    await expect.poll(() => answered).toBe(true);
    await page.waitForTimeout(500);
    await expect(chips(page)).toHaveCount(0);
    await expect(page.getByTestId('notice')).toHaveCount(0);
    await expect(page.getByTestId('save-state')).toHaveText('');
    expect(await storedIn(page, NEXT)).toBe(0);
  });
}

test('resetting the demo during a build cancels it: nothing is saved to the new demo', async ({ page }) => {
  await boardReady(page, 'en');
  // The server has replaced the café, and its answer is slow to arrive: the run would finish in between.
  await page.route('**/demo/reset', async (route) => { const r = await route.fetch(); await new Promise((d) => setTimeout(d, OVER)); await route.fulfill({ response: r }); });
  await page.getByTestId('solve').click();
  await expect(page.getByTestId('phase')).toBeVisible();
  await openMenu(page);
  await page.getByTestId('reset-demo').click();
  const reloaded = page.waitForEvent('load');
  await page.getByTestId('reset-demo-yes').click();
  await reloaded;
  await expect(page.getByTestId('empty')).toBeVisible();
  await expect(chips(page)).toHaveCount(0);
  expect(await storedIn(page, WEEK)).toBe(0);
});

test('a reset that fails during a build brings the stored week back, ready to build', async ({ page }) => {
  await boardReady(page, 'en');
  await page.route('**/demo/reset', (route) => route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', params: {} } } }));
  await page.getByTestId('solve').click();
  await expect(page.getByTestId('phase')).toBeVisible();
  await openMenu(page);
  await page.getByTestId('reset-demo').click();
  await page.getByTestId('reset-demo-yes').click();
  await expect(page.getByTestId('reset-demo-msg')).toBeVisible();
  await page.waitForTimeout(OVER);
  await expect(chips(page)).toHaveCount(0);
  expect(await storedIn(page, WEEK)).toBe(0);
  await expect(page.getByTestId('solve')).toBeEnabled();
});

test('leaving the board during a build cancels it', async ({ page }) => {
  await boardReady(page, 'en');
  await page.getByTestId('solve').click();
  await expect(page.getByTestId('phase')).toBeVisible();
  await page.getByTestId('to-setup').click();
  await expect(page).toHaveURL(/manager\/setup/);
  await page.waitForTimeout(OVER);
  expect(await storedIn(page, WEEK)).toBe(0);
  expect(page.workers()).toHaveLength(0); // no solver left running behind the page
  await page.goBack();
  await expect(page.getByTestId('empty')).toBeVisible();
});

test('a build asked for on the landing page does not start on another week', async ({ page }) => {
  let solverReady = () => {};
  const held = new Promise<void>((r) => { solverReady = r; });
  await page.route('**/*.wasm', async (route) => { await held; await route.continue(); }); // the week changes before the solver has loaded
  await page.goto(`/manager/week?week=${WEEK}&lang=en&build=1`);
  await expect(page.getByTestId('empty')).toBeVisible();
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByTestId('empty')).toBeVisible();
  solverReady();
  await page.waitForTimeout(OVER);
  await expect(chips(page)).toHaveCount(0);
  expect([await storedIn(page, WEEK), await storedIn(page, NEXT)]).toEqual([0, 0]);
});
