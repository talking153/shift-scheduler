import { expect, test } from '@playwright/test';
import { boardReady, loadDemo, noHorizontalOverflow, SIZES, solveBoard } from './helpers';

test.describe('E04 week board', () => {
  test.beforeEach(async ({ page }) => { await loadDemo(page); });

  for (const lang of ['he', 'en'] as const) for (const [name, size] of Object.entries(SIZES)) for (const theme of ['light', 'dark'] as const) {
    test(`renders the saved setup, solves, persists and fits (${lang}, ${name}, ${theme})`, async ({ page }) => {
      await page.setViewportSize(size);
      await boardReady(page, lang, theme);
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr');
      if (name === 'desktop' && theme === 'light') {
        await solveBoard(page);
        await expect(page.getByTestId('coverage')).toContainText(/\d+\/\d+/);
        expect(await page.getByTestId('chip').count()).toBeGreaterThan(0);
        await page.reload();
        await expect(page.getByTestId('chip').first()).toBeVisible(); // reloaded from the stored week
      }
      expect(await noHorizontalOverflow(page)).toBe(true);
      expect(await page.getByTestId('ticket').count()).toBeGreaterThan(0);
    });
  }

  test('why button opens an explanation note', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await boardReady(page, 'en');
    await solveBoard(page);
    await page.locator('[data-testid="why-btn"]:visible').first().click(); // shown where the day is wide enough; elsewhere the name itself opens the note
    await expect(page.getByRole('note').or(page.locator('[data-testid="why-note"]')).first()).toBeVisible();
  });

  test('move menu lists targets for a chip (alternative to dragging)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await boardReady(page, 'en');
    await solveBoard(page);
    const before = await page.getByTestId('chip').count();
    await page.getByTestId('menu-btn').first().click();
    const opts = page.getByTestId('move-target');
    expect(await opts.count()).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    expect(await page.getByTestId('chip').count()).toBe(before);
  });

  test('pointer drag shows a live hint and announces the target', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await boardReady(page, 'en');
    await solveBoard(page);
    const grip = page.locator('.grip').first();
    const target = page.getByTestId('ticket').nth(3);
    const g = (await grip.boundingBox())!; const t = (await target.boundingBox())!;
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2 + 12, g.y + g.height / 2 + 12, { steps: 4 });
    await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 12 });
    await expect(page.getByTestId('drag-live')).toContainText(/Over|Not possible|same|ok/i);
    const hint = await page.getByTestId('drag-live').innerText();
    expect(hint.length).toBeGreaterThan(0);
    await page.mouse.up();
  });

  test('keyboard drag: lift, move target with arrows (announced), cancel, then drop', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await boardReady(page, 'en');
    await solveBoard(page);
    const live = page.getByTestId('drag-live');
    const grip = page.locator('.grip').first();
    await grip.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const moved = await live.innerText();
    expect(moved).toMatch(/Over/);
    await page.keyboard.press('Escape');
    await grip.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space'); // drop
    await expect(page.locator('[role="status"], [aria-live]').first()).toBeAttached();
    // The board must still be intact after a drop attempt (valid move, warning, or refusal).
    await expect(page.getByTestId('board')).toBeVisible();
  });

  test('a rule-breaking move through the menu asks for confirmation before it is kept', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await boardReady(page, 'en');
    await solveBoard(page);
    const confirm = page.getByTestId('confirm');
    outer: for (let c = 0; c < 12; c++) {
      await page.getByTestId('menu-btn').nth(c).click();
      const n = await page.getByTestId('move-target').count();
      for (let i = 0; i < n; i++) {
        const o = page.getByTestId('move-target').nth(i);
        if (!(await o.isEnabled())) continue;
        await o.click();
        if (await confirm.isVisible().catch(() => false)) break outer;
        await page.getByTestId('menu-btn').nth(c).click();
      }
      await page.keyboard.press('Escape');
    }
    await expect(confirm).toBeVisible();
    await expect(page.getByTestId('confirm-keep')).toBeVisible();
  });
});

test.describe('E04 shift labels name the day once', () => {
  for (const [lang, twice, shown] of [
    ['en', /(Friday|Saturday)\W+(\w+\W+)?\1/i, 'Saturday morning'],
    ['he', /(שישי|שבת)[^\p{L}]+(\p{L}+[^\p{L}]+)?(יום )?\1/u, 'שבת בוקר'],
  ] as const) {
    test(`missing list, fill sheet, ticket names, drag message (${lang})`, async ({ page }) => {
      await page.setViewportSize(SIZES.desktop);
      await loadDemo(page);
      await boardReady(page, lang);
      const sat = page.locator('[data-testid="ticket"][data-key="6:sat-morning"]');
      for (const key of ['5:fri-morning', '5:fri-short', '6:sat-morning', '6:sat-closing']) {
        expect(await page.locator(`[data-testid="ticket"][data-key="${key}"]`).getAttribute('aria-label')).not.toMatch(twice);
      }
      await sat.getByTestId('empty-slot').first().click();
      const title = await page.locator('dialog.sheet').getAttribute('aria-label');
      expect(title).toContain(shown);
      expect(title).not.toMatch(twice);
      await page.keyboard.press('Escape');
      await solveBoard(page);
      // take one person off Saturday morning: the missing list names that shift
      await sat.getByTestId('menu-btn').first().click();
      await page.getByTestId('remove-btn').click();
      const item = page.getByRole('button', { name: shown, includeHidden: true }).and(page.locator('.underline')).first();
      await expect(item).toBeAttached();
      expect(await item.textContent()).not.toMatch(twice);
      // drag a Saturday person over another Saturday shift
      const grip = sat.locator('.grip').first();
      await grip.scrollIntoViewIfNeeded();
      await grip.focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowDown');
      await expect(page.getByTestId('drag-hint')).toContainText(lang === 'en' ? 'Saturday' : 'שבת');
      expect(await page.getByTestId('drag-hint').innerText()).not.toMatch(twice);
      expect(await page.getByTestId('drag-live').innerText()).not.toMatch(twice);
      await page.keyboard.press('Escape');
    });
  }
});

test.describe('E04 week board, touch', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } });
  test('touch drag (long press, then move) shows the live hint and drops', async ({ page }) => {
    await loadDemo(page);
    await boardReady(page, 'en');
    await solveBoard(page);
    const grip = page.locator('.grip').first();
    await grip.scrollIntoViewIfNeeded();
    const target = page.getByTestId('ticket').nth(3);
    const g = (await grip.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const x = g.x + g.width / 2, y = g.y + g.height / 2;
    await touch('touchStart', x, y);
    await page.waitForTimeout(400); // longer than the 220 ms activation delay
    await touch('touchMove', x + 4, y + 4);
    await target.scrollIntoViewIfNeeded();
    const t = (await target.boundingBox())!;
    const tx = t.x + t.width / 2, ty = t.y + t.height / 2;
    for (let i = 1; i <= 8; i++) await touch('touchMove', x + (tx - x) * i / 8, y + (ty - y) * i / 8);
    await expect(page.getByTestId('drag-live')).toContainText(/\S/);
    expect((await page.getByTestId('drag-live').innerText()).length).toBeGreaterThan(0);
    await touch('touchEnd', tx, ty);
    await expect(page.getByTestId('save-state')).toHaveText(/\S/);
  });
});
