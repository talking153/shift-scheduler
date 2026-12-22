import { expect, test } from '@playwright/test';
import { loadDemo, noHorizontalOverflow, SIZES, WEEK } from './helpers';

test.describe('E03 employee availability link', () => {
  for (const lang of ['he', 'en'] as const) {
    test(`minor sees blocked shifts with a rule id, adult submits and it persists (${lang}, 375)`, async ({ page }) => {
      await page.setViewportSize(SIZES.mobile);
      await loadDemo(page);
      const setup = (await (await page.request.get('/api/v1/setup')).json()).employees as { id: string; birthDate: string; active: boolean }[];
      const age = (b: string) => Math.floor((Date.parse(`${WEEK}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 31557600000);
      const minor = setup.find((e) => age(e.birthDate) < 18)!;
      const adult = setup.find((e) => age(e.birthDate) >= 18 && e.active)!;
      const issue = async (id: string) => ((await (await page.request.post(`/api/v1/weeks/${WEEK}/links`, { data: { employeeId: id } })).json()).links[0].token as string);

      await page.goto(`/e/${await issue(minor.id)}?lang=${lang}`);
      await expect(page.getByTestId('availability')).toBeVisible();
      const blocked = page.locator('[data-testid^="blocked-"]');
      expect(await blocked.count()).toBeGreaterThan(0);
      await expect(blocked.first()).toContainText(/Y\d+/);
      expect(await noHorizontalOverflow(page)).toBe(true);

      await page.goto(`/e/${await issue(adult.id)}?lang=${lang}`);
      await expect(page.getByTestId('availability')).toBeVisible();
      const cant = (pressed: boolean) => page.locator(`button[aria-pressed="${pressed}"]`).filter({ hasText: /^(לא יכול|לא יכולה|Can't|Can’t|Cannot|No)/ });
      const before = await cant(true).count(); // the demo café's people have already answered
      await cant(false).first().click();
      await page.getByTestId('send').click();
      await expect(page.getByTestId('status')).toContainText(/\S/);
      await page.reload();
      await expect(cant(true)).toHaveCount(before + 1);
    });
  }

  test('an unknown token shows the invalid message', async ({ page }) => {
    await page.goto('/e/not-a-token?lang=en');
    await expect(page.getByRole('alert')).toBeVisible();
  });

  test('manager links page: the link stays the same after a reload; only a confirmed reset changes it (en)', async ({ page }) => {
    await loadDemo(page);
    await page.request.post(`/api/v1/weeks/${WEEK}/links`, { data: {} });
    const open = async () => { await page.goto('/manager/links?lang=en'); await page.locator('input[type="date"]').fill(WEEK); };
    await open();
    const row = page.locator('[data-testid="link-url"]').first();
    await expect(row).toBeVisible();
    const before = await row.inputValue();
    await open();
    await expect(page.locator('[data-testid="link-url"]').first()).toHaveValue(before);
    await page.getByTestId('reset-link').first().click();
    await expect(page.getByTestId('reset-confirm')).toBeVisible();
    await page.getByTestId('reset-yes').click();
    await expect(page.locator('[data-testid="link-url"]').first()).not.toHaveValue(before);
    const old = await page.request.get(`/api/v1/link/${before.split('/e/')[1]!.split('?')[0]}`);
    expect(old.status()).toBe(404);
  });
});
