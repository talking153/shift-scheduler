import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { SIZES, WEEK } from './helpers';

// Accessibility gate: axe (WCAG 2.2 AA tags) on every main screen, he/en x 375/1280 x light/dark,
// plus one keyboard-only journey (no pointer) through the main flow. Serious and critical findings fail.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function scan(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const text = bad.map((v) => `${label}: [${v.impact}] ${v.id} - ${v.help}\n` + v.nodes.slice(0, 4).map((n) => `    ${n.target.join(' ')} :: ${(n.failureSummary ?? '').split('\n').slice(1, 3).join(' | ')}`).join('\n')).join('\n');
  expect(text).toBe("");
}

const built = async (page: Page) => {
  await expect(page.getByTestId('week-title')).toBeVisible();
  await expect(page.getByTestId('save-state')).toHaveText(/\S/, { timeout: 90_000 });
  await expect(page.getByTestId('chip').first()).toBeVisible();
};

test.describe('accessibility (axe)', () => {
  for (const lang of ['he', 'en'] as const) {
    for (const [name, size] of [['375', SIZES.mobile], ['1280', SIZES.desktop]] as const) {
      for (const theme of ['light', 'dark'] as const) {
        test(`all screens: ${lang} ${name} ${theme}`, async ({ page, browser }) => {
          const tag = `${lang}/${name}/${theme}`;
          await page.setViewportSize(size);
          await page.goto(`/?lang=${lang}&theme=${theme}`);
          await scan(page, `${tag} landing`);
          await page.getByTestId('build').click();
          await built(page);
          await scan(page, `${tag} board`);

          // the employee form exists only before the first publish (afterwards the link opens on my shifts)
          const emp = ((await (await page.request.get('/api/v1/setup')).json()).employees as { id: string }[])[0]!.id;
          const token = (await (await page.request.post(`/api/v1/weeks/${WEEK}/links`, { data: { employeeId: emp } })).json()).links[0].token as string;
          const phone = await (await browser.newContext({ viewport: size })).newPage();
          await phone.goto(`/e/${token}?lang=${lang}&theme=${theme}`);
          await expect(phone.getByTestId('availability')).toBeVisible();
          await scan(phone, `${tag} availability form`);

          await page.getByTestId('publish-btn').click();
          await expect(page.getByTestId('publish-sheet')).toBeVisible();
          await scan(page, `${tag} publish sheet`);
          const ack = page.getByTestId('ack');
          if (await ack.count()) await ack.check();
          await page.getByTestId('publish-confirm').click();
          await expect(page.getByTestId('pub-done')).toBeVisible();
          await scan(page, `${tag} after publish`);

          await phone.reload();
          await expect(phone.getByTestId('my-shifts')).toBeVisible();
          await scan(phone, `${tag} my shifts`);

          await page.goto(`/manager/setup?lang=${lang}`);
          await expect(page.getByTestId('business-name')).toBeVisible();
          await scan(page, `${tag} setup`);
          await page.goto(`/manager/links?lang=${lang}`);
          await expect(page.getByTestId('get-link').first()).toBeVisible();
          await scan(page, `${tag} links`);

          await phone.context().close();
        });
      }
    }
  }
});

test.describe('keyboard-only main journey', () => {
  /** Tab until the element is focused (the whole path must be reachable by Tab alone). */
  async function tabTo(page: Page, testId: string, max = 80) {
    for (let i = 0; i < max; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate((id) => document.activeElement?.getAttribute('data-testid') === id, testId)) return;
    }
    throw new Error(`could not reach [data-testid=${testId}] with Tab in ${max} presses`);
  }

  for (const lang of ['he', 'en'] as const) {
    test(`landing to published schedule with the keyboard only (${lang}, 375)`, async ({ page }) => {
      await page.setViewportSize(SIZES.mobile);
      await page.goto(`/?lang=${lang}`);
      await tabTo(page, 'build');
      await page.keyboard.press('Enter');
      await built(page);
      await tabTo(page, 'publish-btn');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('publish-sheet')).toBeVisible();
      if (await page.getByTestId('ack').count()) {
        await tabTo(page, 'ack');
        await page.keyboard.press('Space');
      }
      await tabTo(page, 'publish-confirm');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('pub-state')).toHaveAttribute('data-state', 'published');
      // the focus ring is visible on the focused control
      await page.keyboard.press('Tab');
      const outline = await page.evaluate(() => { const s = getComputedStyle(document.activeElement!); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; });
      expect(outline).toBe(true);
    });
  }
});
