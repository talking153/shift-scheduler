import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { boardReady, fillSlot, loadDemo, noHorizontalOverflow, openMenu, saved, SIZES, solveBoard, WEEK } from './helpers';

// The board's visible result, its settling marks, the names as controls, and the states around them.
/** `only` limits the scan to a note that lies over the board (what it covers cannot be reached anyway). */
const axe = async (page: Page, only?: string) => {
  const all = new AxeBuilder({ page });
  const { violations } = await (only ? all.include(only) : all).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
};
const finished = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSAnimation) || a.playState === 'finished'), null, { timeout: 15_000 });
const changed = (page: Page) => page.locator('[data-testid="chip"][data-changed="true"]');

test.describe('the result of a solve', () => {
  test('says who was missing, then roles and changes; points and the plain numbers are in the details (en)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'en');
    await solveBoard(page);
    const line = page.getByTestId('improved');
    await expect(line).toContainText('The missing dishwasher on Tuesday was filled');
    await expect(line).toContainText('118 of 118 roles filled');
    await expect(line).toContainText(/\d+ changes from the draft/);
    await expect(line).not.toContainText(/point|request|fair/i); // nothing is claimed that did not improve
    await page.getByTestId('result-details').click();
    const note = page.getByTestId('result-note');
    await expect(note).toContainText(/improved by [\d,]+ points/);
    // draft and final side by side, also where the final schedule is worse
    const cells = (await note.locator('tr', { hasText: 'Shift requests granted' }).locator('td').allInnerTexts()).map(Number);
    expect(cells[1]!).toBeLessThanOrEqual(cells[0]!);
    expect(await axe(page, '.pop')).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(note).toHaveCount(0);
    await expect(page.getByTestId('result-details')).toBeFocused();
    // an edit by hand makes the sentence history: it goes, the board's own numbers stay
    await page.getByTestId('menu-btn').first().click();
    await page.getByTestId('remove-btn').click();
    await expect(line).toHaveCount(0);
    await expect(page.getByTestId('coverage')).toContainText('117/118');
  });

  test('marks play once, settle, can be the only thing shown, and can be cleared (he)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'he');
    await solveBoard(page);
    const n = await changed(page).count();
    expect(n).toBeGreaterThan(0);
    await finished(page);
    const height = () => changed(page).first().locator('.mark').evaluate((e) => getComputedStyle(e).backgroundSize);
    expect(await height()).toBe('100% 24%'); // a thin line, not a filled block
    const only = page.getByTestId('only-changes');
    await only.click();
    await expect(only).toHaveAttribute('aria-pressed', 'true');
    expect(await height()).toBe('100% 86%');
    expect(await axe(page)).toEqual([]);
    await only.click();
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation && a.animationName === 'stroke').length)).toBe(0); // the strokes do not play again
    await page.getByTestId('clear-changes').click();
    await expect(changed(page)).toHaveCount(0);
    await expect(only).toHaveCount(0);
  });

  test('with reduced motion the marks are simply there', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'en');
    await solveBoard(page);
    await expect(changed(page).first()).toBeVisible();
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation).length)).toBe(0);
  });
});

test.describe('names are controls', () => {
  test('grip and actions appear on hover and on focus; a click or Enter opens the reasons (1280)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'en');
    await solveBoard(page);
    const chip = page.getByTestId('chip').nth(1), grip = chip.locator('.grip');
    await page.mouse.move(2, 2);
    const opacity = (s: string) => chip.locator(s).evaluate((e) => getComputedStyle(e).opacity);
    expect(await opacity('.act')).toBe('0');
    await chip.hover();
    expect([await opacity('.act'), await opacity('.dots')]).toEqual(['1', '1']);
    await page.mouse.move(2, 2);
    await grip.focus();
    expect([await opacity('.act'), await opacity('.dots')]).toEqual(['1', '1']);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('why-note')).toBeVisible();
    await expect(page.getByTestId('why-note')).toContainText('Has the role');
    expect(await axe(page, '.pop')).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(grip).toBeFocused();
    await grip.click();
    await expect(page.getByTestId('why-note')).toBeVisible();
  });

  test('while dragging, the places that work are marked and every mark is true (1280)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'en');
    await solveBoard(page);
    const grips = page.locator('.grip');
    let ok = 0;
    for (let i = 0; i < 12 && !ok; i++) {
      const g = (await grips.nth(i).boundingBox())!;
      await page.mouse.move(g.x + 20, g.y + g.height / 2);
      await page.mouse.down();
      await page.mouse.move(g.x + 32, g.y + g.height / 2 + 8, { steps: 3 });
      await expect(page.getByTestId('board')).toHaveAttribute('data-lifting', 'true');
      const target = page.locator('[data-testid="chip"][data-can="ok"]');
      ok = await target.count();
      if (ok) {
        const t = (await target.first().boundingBox())!;
        await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 5 });
        await expect(target.first()).toHaveAttribute('data-swap', 'ok');
        await expect(page.getByTestId('drag-hint').locator('.text-success')).toBeVisible();
      }
      await page.keyboard.press('Escape');
      await page.mouse.up();
    }
    expect(ok).toBeGreaterThan(0);
    await expect(page.locator('[data-can]')).toHaveCount(0);
  });

  test('on a phone a name that gets focus is on screen, in every day (375, keyboard)', async ({ page }) => {
    await page.setViewportSize(SIZES.mobile);
    await loadDemo(page);
    await boardReady(page, 'he');
    await solveBoard(page);
    const days = page.locator('[data-testid="board"] .bon');
    expect(await days.count()).toBe(7);
    await page.keyboard.press('Tab'); // the keyboard is in use, so focus counts as keyboard focus
    for (let d = 0; d < 7; d++) {
      const grip = days.nth(d).locator('.grip').first();
      await grip.focus();
      await page.waitForTimeout(250); // let the strip settle on a day
      expect(await grip.evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), `day ${d}`).toBe(true);
    }
  });

  test.describe('touch', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: SIZES.mobile });
    test('grip, reasons and menu are always visible, and every target is at least 44 px high (375)', async ({ page }) => {
      await loadDemo(page);
      await boardReady(page, 'he');
      await solveBoard(page);
      const today = page.locator('[data-day="today"]');
      await expect(today).toBeInViewport({ ratio: 0.3 }); // the strip opens on today
      const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main summary, main a.txt, main .grip')].flatMap((e) => {
        const r = e.getBoundingClientRect();
        return r.width && r.height < 43.5 ? [`${e.className || e.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`] : [];
      }));
      expect([...new Set(small)]).toEqual([]);
      expect(await today.locator('.act, .dots').evaluateAll((all) => all.every((e) => getComputedStyle(e).opacity === '1'))).toBe(true);
      expect(await noHorizontalOverflow(page)).toBe(true);
      await page.locator('nav.days button').nth(6).tap();
      await expect(page.locator('nav.days button').nth(6)).toHaveAttribute('aria-current', 'true');
    });
  });
});

test.describe('states', () => {
  for (const [lang, width, theme] of [['he', 1024, 'light'], ['en', 1024, 'dark'], ['en', 375, 'light']] as const) {
    test(`empty week, by hand, exception and menu pass axe and fit (${lang}, ${width}, ${theme})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await loadDemo(page);
      await boardReady(page, lang, theme);
      await expect(page.getByTestId('empty')).toContainText(lang === 'he' ? '30 מתוך 30' : '30 of 30');
      expect(await axe(page)).toEqual([]);
      await page.getByTestId('fill-manually').click();
      await expect(page.getByTestId('manual-hint')).toBeVisible();
      await fillSlot(page); await saved(page);
      await fillSlot(page, 'warn');
      await expect(page.getByTestId('confirm')).toBeVisible();
      expect(await axe(page)).toEqual([]);
      await page.getByTestId('confirm-keep').click(); await saved(page);
      await expect(page.locator('[data-testid="ticket"][data-problem="override"]').first()).toBeVisible();
      await expect(page.locator('.slot-empty[data-planned="true"]')).toHaveCount(0); // two people in: the rest of the week is not a list of errors yet
      expect(await axe(page)).toEqual([]);
      await openMenu(page);
      expect(await axe(page, '.pop')).toEqual([]);
      expect(await noHorizontalOverflow(page)).toBe(true);
    });
  }

  test('when nothing can beat the draft, the board says so and marks nothing (he)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'he');
    await solveBoard(page);
    // every place is fixed by the manager: the real solver has nothing left to improve
    const { assignments } = (await (await page.request.get(`/api/v1/weeks/${WEEK}/board`)).json()).input.week;
    expect((await page.request.put(`/api/v1/weeks/${WEEK}/board`, { data: { assignments: assignments.map((a: object) => ({ ...a, locked: true })) } })).ok()).toBe(true);
    await page.reload();
    await expect(page.getByTestId('chip')).toHaveCount(assignments.length);
    await solveBoard(page);
    await expect(page.getByTestId('kept')).toBeVisible();
    await expect(page.getByTestId('improved')).toHaveCount(0);
    await expect(changed(page)).toHaveCount(0);
    await expect(page.getByTestId('only-changes')).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/k-kept.png` });
  });

  test('opening the publish sheet does not move the week behind it (en)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'en');
    await fillSlot(page); await saved(page);
    const top = async () => (await page.getByTestId('board').locator('.bon').first().boundingBox())!.y;
    const before = await top();
    await page.getByTestId('publish-btn').click();
    await expect(page.getByTestId('publish-sheet')).toBeVisible();
    expect(await top()).toBe(before);
  });

  test('an open slot in a filled week stands out, and the notice opens with its sources (en)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'en');
    await solveBoard(page);
    await page.getByTestId('menu-btn').first().click();
    await page.getByTestId('remove-btn').click();
    await saved(page);
    await expect(page.locator('.slot-empty[data-planned="true"]')).toHaveText(/Missing/);
    const notice = page.getByTestId('rest-day');
    expect((await notice.boundingBox())!.height).toBeLessThan(40); // one line
    await notice.locator('summary').click();
    await expect(notice).toContainText(/A2P/);
    await expect(notice.getByRole('link').first()).toBeVisible();
  });
});

test('landing: the three examples line up, and nothing is promised in exact seconds', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const lang of ['he', 'en']) {
    await page.goto(`/?lang=${lang}`);
    const boxes = await page.locator('.proofs .slip').evaluateAll((all) => all.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }));
    expect(boxes).toHaveLength(3);
    expect(new Set(boxes.map(String)).size).toBe(1);
    await expect(page.locator('.hero')).toContainText(lang === 'he' ? 'תוך שניות' : 'within seconds');
    expect(await page.locator('main').innerText()).not.toMatch(/\d+\s*(seconds|שניות)/);
  }
});
