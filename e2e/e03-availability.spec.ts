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
      await page.locator('button[aria-pressed]').filter({ hasText: /^(לא יכול|לא יכולה|Can't|Can’t|Cannot|No)/ }).first().click();
      await page.getByTestId('send').click();
      await expect(page.getByTestId('status')).toContainText(/\S/);
      await page.reload();
      await expect(page.locator('button[aria-pressed="true"]').filter({ hasText: /^(לא יכול|לא יכולה|Can't|Can’t|Cannot|No)/ })).toHaveCount(1);
    });
  }

  test('an unknown token shows the invalid message', async ({ page }) => {
    await page.goto('/e/not-a-token?lang=en');
    await expect(page.getByRole('alert')).toBeVisible();
  });
});
