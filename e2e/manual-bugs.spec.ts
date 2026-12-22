import { expect, test, type Page } from '@playwright/test';
import { boardReady, fillSlot, loadDemo, noHorizontalOverflow, openMenu, openSendList, publishNow, saved, SIZES, solveBoard, WEEK } from './helpers';

// Regressions found by the owner's manual test (2026-12-22).

test.describe('names on the assignment cards', () => {
  for (const lang of ['he', 'en'] as const) {
    test(`full, untruncated, not overlapped, with the role, at every width (${lang})`, async ({ page }) => {
      await page.setViewportSize(SIZES.desktop);
      await loadDemo(page);
      await boardReady(page, lang);
      await solveBoard(page);
      const { employees, business } = await (await page.request.get('/api/v1/setup')).json();
      const names = employees.map((e: { name: string }) => e.name) as string[];
      const roles = business.roles.map((r: { label: Record<string, string> }) => r.label[lang]) as string[];
      for (const width of [375, 768, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const problems = await page.evaluate(({ names, roles }) => {
          const out: string[] = [];
          const chips = [...document.querySelectorAll<HTMLElement>('[data-testid="chip"]')];
          if (!chips.length) out.push('no chips');
          // The box the text really paints in, not the element's box (which hides an overflow).
          const ink = (el: Element) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
          const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
          const inside = (a: DOMRect, b: DOMRect) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
          for (const c of chips) {
            const nm = c.querySelector<HTMLElement>('.nm'), role = c.querySelector<HTMLElement>('[data-testid="chip-role"]');
            const who = nm?.textContent ?? '(none)';
            if (!nm || !names.includes(who)) { out.push(`${who}: not a full name`); continue; }
            if (!role || !roles.includes(role.textContent ?? '')) { out.push(`${who}: no role shown`); continue; }
            // In a narrow day the role is its sign (icon, with the name as tooltip, for screen readers and in the legend); elsewhere it is text.
            const signOnly = getComputedStyle(role).position === 'absolute', sign = c.querySelector<HTMLElement>('.mk')!;
            if (signOnly && (sign.title !== role.textContent || ink(sign).width < 10 || !document.querySelector('.legend')?.textContent?.includes(sign.title))) out.push(`${who}: no role sign`);
            const box = c.getBoundingClientRect(), n = ink(nm), r = signOnly ? sign.getBoundingClientRect() : ink(role);
            const cs = getComputedStyle(nm);
            if (n.width < 10 || n.height < 10 || cs.visibility !== 'visible') out.push(`${who}: invisible`);
            if (nm.scrollWidth > nm.clientWidth + 1 || nm.scrollHeight > nm.clientHeight + 1) out.push(`${who}: truncated`);
            if (!inside(n, box)) out.push(`${who}: name leaves the card`);
            if (!inside(r, box)) out.push(`${who}: role leaves the card`);
            // A word is never broken in the middle: no more lines than words.
            const lines = new Set([...(() => { const g = document.createRange(); g.selectNodeContents(nm); return g.getClientRects(); })()].map((x) => Math.round(x.top))).size;
            if (lines > who.split(' ').length) out.push(`${who}: broken inside a word`);
            const others: [string, DOMRect][] = [['role', r], ...[...c.querySelectorAll('button')].map((b) => [b.dataset.testid ?? 'button', b.getBoundingClientRect()] as [string, DOMRect])];
            for (const [what, b] of others) if (hit(n, b)) out.push(`${who}: name overlaps ${what}`);
            for (const [what, b] of others.slice(1)) if (hit(r, b)) out.push(`${who}: role overlaps ${what}`);
            // Nothing else is painted over the middle of the name.
            nm.scrollIntoView({ block: 'center', inline: 'center' });
            const v = ink(nm); const top = document.elementFromPoint(v.left + v.width / 2, v.top + v.height / 4);
            if (!top || !c.contains(top)) out.push(`${who}: covered`);
          }
          return [...new Set(out)].slice(0, 8);
        }, { names, roles });
        expect(problems, `${lang} ${width}px`).toEqual([]);
        expect(await noHorizontalOverflow(page), `${lang} ${width}px overflow`).toBe(true);
      }
      const menu = page.getByTestId('menu-btn').first();
      expect(await menu.getAttribute('aria-label')).toBeTruthy();
      expect((await menu.innerText()).trim()).toBe(''); // an icon button
      expect((await menu.boundingBox())!.width).toBeGreaterThanOrEqual(24);
    });
  }
});

test.describe('empty week', () => {
  for (const lang of ['he', 'en'] as const) for (const [size, vp] of Object.entries(SIZES)) {
    test(`"fill by hand" hides the empty state, focuses the first open slot and shows a one-line hint (${lang}, ${size})`, async ({ page }) => {
      await page.setViewportSize(vp);
      await loadDemo(page);
      await boardReady(page, lang);
      await page.getByTestId('fill-manually').click();
      await expect(page.getByTestId('empty')).toHaveCount(0);
      await expect(page.getByTestId('empty-slot').first()).toBeFocused();
      await expect(page.getByTestId('empty-slot').first()).toBeInViewport();
      const hint = page.getByTestId('manual-hint');
      await expect(hint).toBeInViewport();
      expect((await hint.boundingBox())!.height).toBeLessThan(30); // one line
      await page.keyboard.press('Enter');
      await expect(page.locator('dialog.sheet')).toBeVisible();
    });
  }

  test('what is missing is a summary by day, collapsed, and never says to add a role while qualified people are free (en)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'en');
    const panel = page.getByTestId('unfilled');
    await expect(panel).toBeVisible();
    const days = panel.getByTestId('unfilled-day');
    expect(await days.count()).toBeGreaterThan(0);
    expect(await days.count()).toBeLessThanOrEqual(7);
    await expect(panel.getByTestId('unfilled-item').first()).toBeHidden();
    expect((await panel.boundingBox())!.height).toBeLessThan(600);
    const total = Number((await page.getByTestId('coverage').innerText()).match(/\/(\d+)/)![1]);
    await expect(days.first()).toContainText(/: \d+ open/);
    const perDay = await days.locator('summary').allInnerTexts();
    expect(perDay.reduce((n, s) => n + Number(s.match(/\d+/)![0]), 0)).toBe(total);
    await days.first().locator('summary').click();
    await expect(days.first().getByTestId('unfilled-item').first()).toBeVisible();
    await expect(panel.getByText('Checking…')).toHaveCount(0);
    expect(await panel.evaluate((p) => p.textContent)).not.toMatch(/Give .* the role/);
  });
});

test('missing slots by day read as missing, not as free employees (he)', async ({ page }) => {
  await page.setViewportSize(SIZES.desktop);
  await loadDemo(page);
  await boardReady(page, 'he');
  const day = page.getByTestId('unfilled-day').first().locator('summary');
  await expect(day).toHaveText(/חסרים \d+$/);
  await expect(day).not.toContainText('פנויים');
});

test.describe('setup changes under a full week', () => {
  type Tpl = { id: string; staffing: Record<string, number> }; type Emp = { id: string; name: string; roles: string[] };
  type A = { shift: string; role: string; employeeId: string };
  const setup = async (page: Page) => (await (await page.request.get('/api/v1/setup')).json()) as { templates: Tpl[]; employees: Emp[] };
  const stored = async (page: Page) => (await (await page.request.get(`/api/v1/weeks/${WEEK}/board`)).json()).input.week.assignments as A[];
  const full = async (page: Page) => { await page.setViewportSize(SIZES.desktop); await loadDemo(page); await boardReady(page, 'he'); await solveBoard(page); };
  const removeFrom = async (page: Page, shift: string, nth = 0) => {
    const before = await page.getByTestId('chip').count();
    await page.locator(`[data-key="${shift}"]`).getByTestId('menu-btn').nth(nth).click();
    await page.getByTestId('remove-btn').click();
    await saved(page);
    await expect(page.getByTestId('chip')).toHaveCount(before - 1);
    await expect(page.getByTestId('notice')).toHaveCount(0);
  };

  for (const need of [1, 0]) test(`morning baristas 2 -> ${need} in setup: the board stays editable, publishing waits and says what to fix`, async ({ page }) => {
    await full(page);
    const total = await page.getByTestId('chip').count();
    await page.getByTestId('to-setup').click();
    await page.locator('#tab-templates').click();
    await page.locator('li').filter({ hasText: '07:00–15:00' }).getByRole('button', { name: 'עריכה' }).click();
    await page.locator('form').getByLabel('בריסטה').fill(String(need));
    await page.locator('form button[type="submit"]').click();
    await expect(page.getByTestId('saved-note')).toHaveText('נשמר');
    await page.getByTestId('to-board').click();
    await expect(page.getByTestId('chip')).toHaveCount(total); // the extra people are visible, also when the role is not needed at all
    await removeFrom(page, '6:sat-morning'); // unrelated shift
    const blocked = page.getByTestId('publish-blocked');
    await expect(blocked).toContainText('בוקר');
    await expect(blocked).toContainText('בריסטה');
    await expect(page.getByTestId('publish-btn')).toBeDisabled();
    const extra = (await stored(page)).filter((a) => a.shift.endsWith(':wd-morning') && a.role === 'barista');
    const items = page.getByTestId('publish-blocked-item');
    await expect(items).toHaveCount(5);
    for (const day of [0, 1, 2, 3, 4]) {
      const here = extra.filter((a) => a.shift === `${day}:wd-morning`);
      for (let i = need; i < here.length; i++) {
        const chips = page.locator(`[data-key="${day}:wd-morning"] [data-testid="chip"]`).filter({ has: page.getByTestId('chip-role').getByText('בריסטה', { exact: true }) });
        await chips.last().getByTestId('menu-btn').click();
        await page.getByTestId('remove-btn').click();
        await saved(page);
      }
      await expect(items).toHaveCount(4 - day);
    }
    await publishNow(page);
  });

  test('a role taken from a scheduled employee: the board stays editable, publishing names the person and the shift', async ({ page }) => {
    await full(page);
    const { employees } = await setup(page);
    const list = await stored(page);
    const count = (e: Emp, r: string) => list.filter((a) => a.employeeId === e.id && a.role === r).length;
    const who = employees.find((e) => e.roles.length > 1 && e.roles.some((r) => count(e, r) > 1))!;
    const role = who.roles.find((r) => count(who, r) > 1)!;
    const { id, ...body } = who;
    expect((await page.request.put(`/api/v1/employees/${id}`, { data: { ...body, roles: who.roles.filter((r) => r !== role) } })).ok()).toBe(true);
    await page.reload();
    await expect(page.getByTestId('chip')).toHaveCount(list.length);
    const other = list.find((a) => a.employeeId !== id && !list.some((b) => b.shift === a.shift && b.employeeId === id))!;
    await removeFrom(page, other.shift);
    const items = page.getByTestId('publish-blocked-item');
    await expect(items).toHaveCount(count(who, role));
    await expect(items.first()).toContainText(who.name);
    await expect(page.getByTestId('publish-btn')).toBeDisabled();
  });

  test('two minors\' violations after a setup change can be removed one by one on the board', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    const { templates } = await setup(page) as unknown as { templates: { id: string }[] };
    const at = (shift: string, employeeId: string) => ({ shift, role: 'waiter', employeeId, locked: true });
    const minors = [at('1:wd-afternoon', 'dana'), at('3:wd-afternoon', 'noa')];
    expect((await page.request.put(`/api/v1/weeks/${WEEK}/board`, { data: { assignments: minors } })).ok()).toBe(true);
    const { id: _id, ...tpl } = templates.find((x) => x.id === 'wd-afternoon')!;
    expect((await page.request.put('/api/v1/templates/wd-afternoon', { data: { ...tpl, end: 25 * 60 } })).ok()).toBe(true);
    await boardReady(page, 'he');
    await expect(page.getByTestId('chip')).toHaveCount(2);
    await expect(page.getByTestId('publish-btn')).toBeDisabled();
    await removeFrom(page, '1:wd-afternoon');
    await removeFrom(page, '3:wd-afternoon');
    await page.reload();
    await expect(page.getByTestId('empty')).toBeVisible();
  });
});

test.describe('publish panel', () => {
  test('after the first publish the long send list is collapsed and the board is still on screen (he)', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'he');
    await solveBoard(page);
    await publishNow(page);
    expect(await page.getByTestId('affected-row').count()).toBeGreaterThan(10);
    await expect(page.getByTestId('affected-row').first()).toBeHidden();
    await expect(page.getByTestId('board')).toBeInViewport({ ratio: 0.05 });
    await openSendList(page);
    await expect(page.getByTestId('affected-row').first()).toBeVisible();
  });

  for (const [lang, stops, same] of [['he', /מפסיק|קישור חדש/, /אותו קישור/], ['en', /stops working|fresh link|new link/i, /same link/i]] as const) {
    test(`the panel says the link stays the same, which is what the server does (${lang})`, async ({ page }) => {
      await page.setViewportSize(SIZES.desktop);
      await loadDemo(page);
      await boardReady(page, lang);
      await fillSlot(page);
      await saved(page);
      const id = (await (await page.request.get(`/api/v1/weeks/${WEEK}/board`)).json()).input.week.assignments[0].employeeId as string;
      const link = async () => (await (await page.request.post(`/api/v1/weeks/${WEEK}/links`, { data: { employeeId: id } })).json()).links[0].token as string;
      const before = await link();
      await publishNow(page);
      await openSendList(page);
      const text = await page.getByTestId('publish').innerText();
      expect(text).not.toMatch(stops);
      expect(text).toMatch(same);
      await page.getByTestId('prepare-link').first().click();
      expect(decodeURIComponent((await page.getByTestId('wa-link').getAttribute('href'))!)).toContain(before);
      expect((await page.request.get(`/api/v1/link/${before}`)).status()).toBe(200); // the old link still works
    });
  }
});

test('links page: opens on the week the manager came from and leads back to that week (also through setup)', async ({ page }) => {
  await page.setViewportSize(SIZES.desktop);
  await loadDemo(page);
  await boardReady(page, 'he');
  await page.getByRole('button', { name: 'השבוע הבא' }).click();
  await page.getByRole('button', { name: 'השבוע הבא' }).click();
  const week = new URL(page.url()).searchParams.get('week')!;
  expect(week).not.toBe(WEEK);
  await page.getByTestId('to-links').click();
  await expect(page.locator('input[type="date"]')).toHaveValue(week);
  await page.getByTestId('to-board').click();
  await expect(page).toHaveURL(new RegExp(`/manager/week\\?.*week=${week}`));
  await page.getByTestId('to-setup').click();
  await page.getByTestId('to-links').click();
  await expect(page.locator('input[type="date"]')).toHaveValue(week);
  // Another week picked here is the week the board opens on; a reload keeps it.
  await page.locator('input[type="date"]').fill(WEEK);
  await page.reload();
  await expect(page.locator('input[type="date"]')).toHaveValue(WEEK);
  await page.getByTestId('to-board').click();
  await expect(page).toHaveURL(new RegExp(`week=${WEEK}`));
});

test.describe('setup', () => {
  const tab = (page: Page, id: string) => page.locator(`#tab-${id}`).click();
  const note = (page: Page) => page.getByTestId('saved-note');
  const day = (n: number) => new Intl.DateTimeFormat('he-IL', { weekday: 'long' }).format(new Date(2026, 11, 6 + n));

  test('create, edit and delete a role, an employee and a shift; every save says "נשמר" (he)', async ({ page }) => {
    page.on('dialog', (d) => void d.accept());
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await page.goto('/manager/setup?lang=he');

    await tab(page, 'roles');
    const addRole = page.locator('form').last();
    await addRole.locator('input').nth(0).fill('שוטף רצפה');
    await addRole.locator('input').nth(1).fill('Cleaner');
    await addRole.getByRole('button').click();
    await expect(note(page)).toHaveText('נשמר');

    await tab(page, 'employees');
    await expect(note(page)).toHaveText('');
    await page.getByRole('button', { name: 'עובד/ת חדש/ה' }).click();
    const form = page.locator('form');
    await form.getByLabel('שם', { exact: false }).first().fill('עובדת בדיקה');
    await form.getByLabel('שוטף רצפה').check();
    await form.locator('input[type="date"]').fill('1995-05-05');
    await form.locator('button[type="submit"]').click();
    await expect(form).toHaveCount(0);
    await expect(note(page)).toHaveText('נשמר');
    const editing = page.locator('li').filter({ has: page.locator('form') }); // the name is an input value while editing
    const row = page.locator('li').filter({ hasText: 'עובדת בדיקה' });
    await row.getByRole('button', { name: 'עריכה' }).click();
    await expect(note(page)).toHaveText('');
    await editing.locator('button[type="submit"]').click();
    await expect(row.getByTestId('saved-row')).toBeInViewport(); // next to the row, not only at the top of a long list
    await expect(row.getByTestId('saved-row')).toHaveText('נשמר');

    await tab(page, 'templates');
    await page.getByRole('button', { name: 'משמרת חדשה' }).click();
    await form.locator('input').nth(0).fill('משמרת בדיקה');
    await form.locator('input').nth(1).fill('Test shift');
    await form.getByLabel(day(0)).check();
    await form.getByLabel('שוטף רצפה').fill('1');
    await form.locator('button[type="submit"]').click();
    await expect(form).toHaveCount(0);
    await expect(note(page)).toHaveText('נשמר');
    const tpl = page.locator('li').filter({ hasText: 'משמרת בדיקה' });
    await tpl.getByRole('button', { name: 'עריכה' }).click();
    await editing.locator('button[type="submit"]').click();
    await expect(tpl.getByTestId('saved-row')).toHaveText('נשמר');

    // A role in use is refused with a reason; after its users are gone it can be deleted.
    await tab(page, 'roles');
    const role = page.locator('li').filter({ has: page.locator('input[value="שוטף רצפה"]') });
    await role.getByRole('button', { name: 'מחיקה' }).click();
    await expect(page.getByRole('alert')).toContainText('התפקיד בשימוש');
    await tab(page, 'templates');
    await tpl.getByRole('button', { name: 'עריכה' }).click();
    await editing.getByRole('button', { name: 'מחיקה' }).click();
    await expect(tpl).toHaveCount(0);
    await tab(page, 'employees');
    await row.getByRole('button', { name: 'עריכה' }).click();
    await editing.getByRole('button', { name: 'מחיקה' }).click();
    await expect(row).toHaveCount(0);
    await tab(page, 'roles');
    await role.getByRole('button', { name: 'מחיקה' }).click();
    await expect(role).toHaveCount(0);
    await page.reload();
    await tab(page, 'roles');
    await expect(role).toHaveCount(0);
  });

  test('deleting employees and a shift type that are on the board leaves a board that still saves and publishes', async ({ page }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'he');
    await solveBoard(page);
    await publishNow(page);
    const board = async () => (await (await page.request.get(`/api/v1/weeks/${WEEK}/board`)).json()).input.week.assignments as { shift: string; employeeId: string }[];
    const all = await board();
    const [a, b] = [...new Set(all.map((x) => x.employeeId))] as [string, string];
    const tpl = all.find((x) => x.employeeId !== a && x.employeeId !== b)!.shift.split(':')[1]!;
    for (const url of [`employees/${a}`, `employees/${b}`, `templates/${tpl}`]) expect((await page.request.delete(`/api/v1/${url}`)).ok()).toBe(true);
    await page.reload();
    await expect(page.getByTestId('pub-state')).toHaveAttribute('data-state', 'editing');
    const left = await page.getByTestId('chip').count();
    expect(left).toBe(all.filter((x) => x.employeeId !== a && x.employeeId !== b && x.shift.split(':')[1] !== tpl).length);
    await page.getByTestId('menu-btn').first().click();
    await page.getByTestId('remove-btn').click();
    await saved(page);
    await expect(page.getByTestId('chip')).toHaveCount(left - 1);
    await publishNow(page);
    await expect(page.getByTestId('pub-done')).toContainText('2');
  });

  test('"load the demo café" in setup replaces the current setup, as its question says', async ({ page }) => {
    page.on('dialog', (d) => void d.accept());
    await page.goto('/manager/setup?lang=en');
    await page.getByRole('button', { name: 'blank' }).click();
    await expect(page.getByTestId('business-name')).toBeVisible();
    const before = await page.getByTestId('business-name').innerText();
    await page.getByRole('button', { name: 'Load the demo café' }).click();
    await expect(page.getByTestId('business-name')).not.toHaveText(before);
    await page.locator('#tab-employees').click();
    expect(await page.locator('li').count()).toBeGreaterThan(10);
  });
});

test('demo reset from the board: asks, clears the week and keeps the board usable (he)', async ({ page }) => {
  await page.setViewportSize(SIZES.desktop);
  await loadDemo(page);
  await boardReady(page, 'he');
  await fillSlot(page);
  await saved(page);
  await openMenu(page);
  await page.getByTestId('reset-demo').click();
  await page.getByTestId('reset-demo-yes').click();
  await expect(page.getByTestId('chip')).toHaveCount(0);
  await expect(page.getByTestId('empty')).toBeVisible();
  await fillSlot(page);
  await saved(page);
});

test('dark mode: the toggle switches colours and native controls, survives a reload (also with ?theme= in the URL) and follows to setup', async ({ page }) => {
  await page.setViewportSize(SIZES.desktop);
  await loadDemo(page);
  await boardReady(page, 'he', 'light');
  const look = () => page.evaluate(() => ({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, scheme: getComputedStyle(document.documentElement).colorScheme }));
  const light = await look();
  await openMenu(page);
  await page.getByTestId('theme-toggle').click();
  const dark = await look();
  expect(dark.theme).toBe('dark');
  expect(dark.bg).not.toBe(light.bg);
  expect(dark.scheme).toBe('dark');
  await page.reload();
  expect(await look()).toEqual(dark);
  await page.goto('/manager/setup');
  expect(await look()).toEqual(dark);
});

for (const lang of ['he', 'en'] as const) {
  test(`full journey: empty week, add 3, move 1, remove 1, reload, publish, edit and publish again, employee view (${lang})`, async ({ page, browser }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, lang);
    const board = async () => (await (await page.request.get(`/api/v1/weeks/${WEEK}/board`)).json()).input.week.assignments as { shift: string; role: string; employeeId: string }[];
    const chips = page.getByTestId('chip');

    await page.getByTestId('fill-manually').click();
    for (let i = 1; i <= 3; i++) { await fillSlot(page); await expect(chips).toHaveCount(i); await saved(page); }
    const added = await board();
    expect(added).toHaveLength(3);

    // move the first one through its actions menu
    const mover = page.getByTestId('chip').first();
    const from = await mover.locator('xpath=ancestor::article').getAttribute('data-key');
    const name = await mover.locator('.nm').innerText();
    await mover.getByTestId('menu-btn').click();
    await page.locator('[data-testid="move-target"][data-status="ok"]:not([data-swap])').first().click();
    await expect.poll(async () => (await board()).filter((a) => !added.some((b) => b.shift === a.shift && b.employeeId === a.employeeId && b.role === a.role)).length).toBe(1);
    const moved = (await board()).find((a) => !added.some((b) => b.shift === a.shift && b.employeeId === a.employeeId && b.role === a.role))!;
    expect(moved.shift).not.toBe(from);
    await expect(page.locator(`[data-key="${moved.shift}"] .nm`)).toHaveText(name);
    await saved(page);

    // remove one of the others
    const other = (await board()).find((a) => a !== moved && a.employeeId !== moved.employeeId) ?? (await board()).find((a) => a.shift !== moved.shift)!;
    await page.locator(`[data-key="${other.shift}"]`).getByTestId('menu-btn').first().click();
    await page.getByTestId('remove-btn').click();
    await expect(chips).toHaveCount(2);
    await saved(page);

    await page.reload();
    await expect(chips).toHaveCount(2);
    await expect(page.locator(`[data-key="${moved.shift}"] .nm`)).toHaveText(name);
    const stored = await board();

    await publishNow(page);
    await openSendList(page);
    const row = page.locator(`[data-testid="affected-row"][data-employee="${moved.employeeId}"]`);
    await row.getByTestId('prepare-link').click();
    const url = decodeURIComponent((await row.getByTestId('wa-link').getAttribute('href'))!.split('text=')[1]!).match(/https?:\/\/\S+/)![0];
    const phone = await (await browser.newContext({ viewport: SIZES.mobile })).newPage();
    await phone.goto(url);
    await expect(phone.getByTestId('version')).toHaveAttribute('data-n', '1');
    await expect(phone.locator('h1')).toContainText(name);
    const mine = stored.filter((a) => a.employeeId === moved.employeeId).length;
    await expect(phone.getByTestId('my-shift')).toHaveCount(mine);

    // edit in the UI, publish again: the same link shows version 2
    await page.locator(`[data-key="${moved.shift}"]`).getByTestId('menu-btn').first().click();
    await page.getByTestId('remove-btn').click();
    await saved(page);
    await expect(page.getByTestId('pub-state')).toHaveAttribute('data-state', 'editing');
    await publishNow(page);
    await expect(page.getByTestId('pub-done')).toContainText('2');
    await expect(page.getByTestId('affected-row')).toHaveCount(1);
    await phone.reload();
    await expect(phone.getByTestId('version')).toHaveAttribute('data-n', '2');
    await expect(phone.getByTestId('my-shift')).toHaveCount(mine - 1);
    await phone.context().close();
  });
}
