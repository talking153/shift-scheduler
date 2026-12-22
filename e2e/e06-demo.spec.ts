import { expect, test } from '@playwright/test';
import { noHorizontalOverflow, openMenu, SIZES, WEEK } from './helpers';

// E06: a cold visitor, no login, builds a schedule in one click, in both languages; reset; language toggle everywhere.
const built = async (page: import('@playwright/test').Page) => {
  await expect(page.getByTestId('week-title')).toBeVisible();
  await expect(page.getByTestId('save-state')).toHaveText(/\S/, { timeout: 90_000 }); // the first schedule was built and saved on arrival
  await expect(page.getByTestId('chip').first()).toBeVisible();
};

test.describe('E06 public demo', () => {
  for (const [lang, name, size] of [['he', 'mobile', SIZES.mobile], ['en', 'desktop', SIZES.desktop]] as const) {
    test(`cold visit: one click builds a schedule (${lang}, ${name})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto(`/?lang=${lang}`);
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr');
      expect(await noHorizontalOverflow(page)).toBe(true);
      await page.getByTestId('build').click();
      await built(page);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      expect(await page.evaluate(() => location.search)).not.toContain('build'); // the one-shot flag is removed
      expect(await noHorizontalOverflow(page)).toBe(true);
    });
  }

  test('reset demo returns to a fresh seeded café; the old sandbox is gone (en)', async ({ page }) => {
    await page.goto('/?lang=en');
    await page.getByTestId('build').click();
    await built(page);
    const before = (await (await page.request.get('/api/v1/setup')).json()).business.id as string;
    await openMenu(page);
    await page.getByTestId('reset-demo').click();
    await expect(page.getByTestId('reset-demo-confirm')).toBeVisible();
    await page.getByTestId('reset-demo-yes').click();
    await expect(page.getByTestId('week-title')).toBeVisible();
    await expect(page.getByTestId('solve')).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByTestId('chip')).toHaveCount(0); // fresh café, nothing scheduled
    const after = (await (await page.request.get('/api/v1/setup')).json()).business.id as string;
    expect(after).not.toBe(before);
    const week = await (await page.request.get(`/api/v1/weeks/${WEEK}/board`)).json();
    expect(week.input.week.assignments).toEqual([]);
  });

  test('language toggle on every screen: text and direction switch and are remembered (he to en)', async ({ page, browser }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.getByTestId('lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByTestId('build')).toHaveText('Build a schedule');
    await page.getByTestId('build').click();
    await expect(page.getByTestId('week-title')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en'); // remembered across routes, no ?lang= in the link
    for (const path of ['/manager/setup', '/manager/links']) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByTestId('lang-toggle')).toHaveText('עברית');
    }
    await page.getByTestId('lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
    // employee page, in a phone context of its own
    const emp = ((await (await page.request.get('/api/v1/setup')).json()).employees as { id: string }[])[0]!.id;
    const token = (await (await page.request.post(`/api/v1/weeks/${WEEK}/links`, { data: { employeeId: emp } })).json()).links[0].token as string;
    const phone = await (await browser.newContext({ viewport: SIZES.mobile })).newPage();
    await phone.goto(`/e/${token}`);
    await expect(phone.locator('html')).toHaveAttribute('dir', 'rtl');
    await phone.getByTestId('lang-toggle').click();
    await expect(phone.locator('html')).toHaveAttribute('dir', 'ltr');
    expect(await noHorizontalOverflow(phone)).toBe(true);
    await phone.close();
  });
});
