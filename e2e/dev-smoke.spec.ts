import { expect, test } from '@playwright/test';
import { boardReady, fillSlot, loadDemo, saved, SIZES, WEEK } from './helpers';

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

// StrictMode loads the board twice at once. Only the second load counts, whatever happens to the first, and whenever.
for (const how of ['no answer', 'an unreadable body'] as const) {
  test(`dev: the first of the two loads fails late with ${how}: the board stays`, async ({ page }) => {
    // At fetch itself, not on the network: the app cancels this request within milliseconds, and the point is that a late
    // answer is ignored even if the cancel did not stop it.
    await page.addInitScript((how) => {
      const real = window.fetch, w = window as unknown as { boardLoads: number; firstEnded: boolean };
      w.boardLoads = 0; w.firstEnded = false;
      let second = () => {}; const secondDone = new Promise<void>((r) => { second = r; });
      window.fetch = async (...a) => {
        if (!String(a[0]).endsWith('/board')) return real(...a);
        if (++w.boardLoads > 1) { const r = await real(...a); second(); return r; }
        await secondDone; await new Promise((r) => setTimeout(r, 500)); // the second load is on screen by now
        w.firstEnded = true;
        if (how === 'no answer') throw new TypeError('Failed to fetch');
        return new Response('{"input":', { status: 200 });
      };
    }, how);
    await page.reload();
    await page.waitForFunction(() => (window as unknown as { firstEnded: boolean }).firstEnded);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { boardLoads: number }).boardLoads)).toBe(2);
    await expect(page.getByTestId('empty')).toBeVisible();
    await expect(page.getByText('לא הצלחנו לטעון את הסידור')).toHaveCount(0);
  });
}

test('dev: when the load that counts fails, the console says why, and Retry works', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  let broken = true;
  await page.route('**/board', (route) => (broken ? route.fulfill({ status: 200, contentType: 'application/json', body: '{"input":' }) : route.continue()));
  await page.reload();
  await expect(page.getByText('לא הצלחנו לטעון את הסידור')).toBeVisible();
  await expect.poll(() => errors.filter((e) => /board/.test(e) && /SyntaxError/.test(e)).length).toBe(1); // once: the superseded load stays quiet
  broken = false;
  await page.getByRole('button', { name: 'ניסיון חוזר' }).click();
  await expect(page.getByTestId('empty')).toBeVisible();
});

// StrictMode runs the "scroll to today" effect twice; the second, a fraction of a pixel, used to snap to the next day.
for (const lang of ['he', 'en'] as const) for (const width of [360, 375]) {
  test(`dev: the phone's day strip opens on today (${lang}, ${width})`, async ({ page }) => {
    const tuesday = new Date(`${WEEK}T12:00:00`); tuesday.setDate(tuesday.getDate() + 2);
    await page.clock.setFixedTime(tuesday);
    await page.setViewportSize({ width, height: 812 });
    await loadDemo(page);
    await boardReady(page, lang);
    await page.waitForTimeout(300);
    const centre = await page.evaluate(() => { const off = [...document.querySelector('[data-testid="board"]')!.children].map((e) => { const r = e.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - innerWidth / 2); }); return off.indexOf(Math.min(...off)); });
    expect(centre).toBe(2);
    await expect(page.locator('.days button').nth(2)).toHaveAttribute('aria-current', 'true');
  });
}
