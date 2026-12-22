import { expect, test, type Page } from '@playwright/test';
import { boardReady, loadDemo, solveBoard, WEEK } from './helpers';

// The phone's day strip opens on today, and no day header is cut off. The clock is set to the Tuesday of the current
// week, so the result does not depend on the day the tests run.
const TUESDAY = 2;
const plus = (n: number) => { const d = new Date(`${WEEK}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** The day in the middle of the strip, and the day whose button is marked. They must agree. */
const dayShown = (page: Page) => page.evaluate(() => {
  const off = [...document.querySelector('[data-testid="board"]')!.children].map((e) => { const r = e.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - innerWidth / 2); });
  return { centre: off.indexOf(Math.min(...off)), button: [...document.querySelectorAll('.days button')].findIndex((b) => b.getAttribute('aria-current') === 'true') };
});
const on = (d: number) => ({ centre: d, button: d });

test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date(`${plus(TUESDAY)}T12:00:00`)); await loadDemo(page); });

for (const lang of ['he', 'en'] as const) for (const width of [360, 375]) {
  test(`the strip opens on today, or on the first day of another week (${lang}, ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await boardReady(page, lang);
    await page.waitForTimeout(300);
    expect(await dayShown(page), 'without a build').toEqual(on(TUESDAY));
    await page.locator('.days button').nth(TUESDAY).click(); // the day that is already there
    await page.waitForTimeout(700);
    expect(await dayShown(page), 'after tapping today').toEqual(on(TUESDAY));
    await page.locator('.week-nav button').last().click();
    await expect(page).toHaveURL(new RegExp(plus(7)));
    await expect(page.getByTestId('empty')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await dayShown(page), 'another week').toEqual(on(0));
    await page.locator('.week-nav button').first().click();
    await expect(page).toHaveURL(new RegExp(WEEK));
    await expect(page.getByTestId('empty')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await dayShown(page), 'back to this week').toEqual(on(TUESDAY));
    await solveBoard(page);
    expect(await dayShown(page), 'after a build').toEqual(on(TUESDAY));
    await page.reload();
    await expect(page.getByTestId('chip').first()).toBeAttached();
    await page.waitForTimeout(300);
    expect(await dayShown(page), 'a built week, opened again').toEqual(on(TUESDAY));
  });
}

test('a new visitor on a phone sees today during and after the first build', async ({ page }) => {
  await page.context().clearCookies();
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/?lang=he');
  await page.getByTestId('build').click();
  await expect(page.getByTestId('chip').first()).toBeAttached({ timeout: 60_000 });
  expect(await dayShown(page)).toEqual(on(TUESDAY));
  await expect(page.getByTestId('improved')).toBeVisible({ timeout: 60_000 });
  expect(await dayShown(page)).toEqual(on(TUESDAY));
});

test('a window that becomes narrow shows today, and keeps the chosen day when it is resized again', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 812 });
  await boardReady(page, 'en');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(400);
  expect(await dayShown(page)).toEqual(on(TUESDAY));
  await page.locator('.days button').nth(5).click();
  await page.waitForTimeout(900);
  await page.setViewportSize({ width: 1280, height: 812 });
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(400);
  expect(await dayShown(page)).toEqual(on(5));
});

const WIDTHS = [1024, 1060, 1100, 1140, 1180, 1220, 1240, 1241, 1280, 1320, 1340, 1341, 1380, 1440];
for (const lang of ['he', 'en'] as const) {
  test(`no day header is cut off or runs together, 1024 to 1440 (${lang})`, async ({ page }) => {
    /** Text that leaves the padded header, or a date that touches the name. */
    const bad = () => page.evaluate(() => [...document.querySelectorAll('.bon > header')].flatMap((h) => {
      const text = (e: Element) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
      const box = h.getBoundingClientRect(), cs = getComputedStyle(h), [name, date] = [...h.children].map(text); // the landing's headers have no date
      const left = box.left + parseFloat(cs.paddingLeft), right = box.right - parseFloat(cs.paddingRight);
      const inside = [name!, date ?? name!].every((r) => r.left >= left - 7 && r.right <= right + 7); // 7: today's marker stroke reaches 6px into the padding
      const apart = !date || name!.bottom <= date!.top + 6 || name!.right <= date!.left - 2 || date!.right <= name!.left - 2;
      return inside && apart ? [] : [`${innerWidth}: ${h.textContent}`];
    }));
    const out: string[] = [];
    for (const path of [`/manager/week?week=${WEEK}&lang=${lang}`, `/manager/week?week=${plus(7)}&lang=${lang}`, `/?lang=${lang}`]) {
      await page.goto(path);
      await expect(page.locator('.bon > header').first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const width of WIDTHS) { await page.setViewportSize({ width, height: 900 }); out.push(...await bad()); }
    }
    expect(out).toEqual([]);
  });
}
