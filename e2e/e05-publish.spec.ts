import { expect, test, type Page } from '@playwright/test';
import { boardReady, loadDemo, noHorizontalOverflow, openSendList, SIZES, solveBoard, WEEK } from './helpers';

type A = { shift: string; role: string; employeeId: string; locked: boolean };
const board = async (page: Page) => (await (await page.request.get(`/api/v1/weeks/${WEEK}/board`)).json()).input.week.assignments as A[];
const shiftsOf = async (page: Page) => page.getByTestId('my-shift').count();
/** The employee URL inside the wa.me link of an affected row (prepare, then read, never click through to WhatsApp). */
async function employeeUrl(page: Page, employeeId: string) {
  await openSendList(page);
  const row = page.locator(`[data-testid="affected-row"][data-employee="${employeeId}"]`);
  await row.getByTestId('prepare-link').click();
  const href = await row.getByTestId('wa-link').getAttribute('href');
  const text = decodeURIComponent(href!.split('text=')[1]!);
  return text.match(/https?:\/\/\S+/)![0];
}

test.describe('E05 publish and personal view', () => {
  test('before the first publish the link opens on the availability form, with no shifts tab (375)', async ({ page }) => {
    await page.setViewportSize(SIZES.mobile);
    await loadDemo(page);
    const emp = ((await (await page.request.get('/api/v1/setup')).json()).employees as { id: string }[])[0]!.id;
    const token = (await (await page.request.post(`/api/v1/weeks/${WEEK}/links`, { data: { employeeId: emp } })).json()).links[0].token as string;
    // No version yet, so the link opens on the availability form (the shifts view needs a published version).
    await page.goto(`/e/${token}`);
    await expect(page.getByTestId('availability')).toBeVisible();
    await expect(page.getByTestId('to-shifts')).toHaveCount(0);
  });

  test('publish, personal view, edit after publish stays private, republish lists who changed (en desktop, he mobile)', async ({ page, browser }) => {
    await page.setViewportSize(SIZES.desktop);
    await loadDemo(page);
    await boardReady(page, 'en');
    await solveBoard(page);
    await expect(page.getByTestId('pub-state')).toHaveAttribute('data-state', 'unpublished');

    await test.step('publish version 1 through the sheet', async () => {
      await page.getByTestId('publish-btn').click();
      const ack = page.getByTestId('ack');
      if (await ack.count()) await ack.check();
      await page.getByTestId('publish-confirm').click();
      await expect(page.getByTestId('pub-state')).toHaveAttribute('data-state', 'published');
      await expect(page.getByTestId('pub-done')).toContainText('1');
      await expect(page.getByTestId('publish-btn')).toBeDisabled(); // identical to the live version
    });

    const assignments = await board(page);
    const gone = assignments[0]!;
    const mine = assignments.filter((a) => a.employeeId === gone.employeeId).length;
    let url = '';
    await test.step('the affected employee opens their link on a phone (Hebrew) and sees exactly their shifts', async () => {
      url = await employeeUrl(page, gone.employeeId);
      const phone = await (await browser.newContext({ viewport: SIZES.mobile })).newPage();
      await phone.goto(url.replace('?lang=en', ''));
      await expect(phone.getByTestId('my-shifts')).toBeVisible();
      await expect(phone.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(phone.getByTestId('version')).toHaveAttribute('data-n', '1');
      expect(await shiftsOf(phone)).toBe(mine);
      expect(await noHorizontalOverflow(phone)).toBe(true);
      await phone.close();
    });

    await test.step('editing after publish changes the draft only; the employee still sees version 1', async () => {
      const save = await page.request.put(`/api/v1/weeks/${WEEK}/board`, { data: { assignments: assignments.filter((a) => a !== gone) } });
      expect(save.ok()).toBe(true);
      await page.reload();
      await expect(page.getByTestId('pub-state')).toHaveAttribute('data-state', 'editing');
      const phone = await (await browser.newContext({ viewport: SIZES.mobile })).newPage();
      await phone.goto(url);
      await expect(phone.getByTestId('version')).toHaveAttribute('data-n', '1');
      expect(await shiftsOf(phone)).toBe(mine);
      await phone.close();
    });

    await test.step('republish: version 2 lists only the person who changed, who then sees the update', async () => {
      await page.getByTestId('publish-btn').click();
      const ack = page.getByTestId('ack');
      if (await ack.count()) await ack.check();
      await page.getByTestId('publish-confirm').click();
      await expect(page.getByTestId('pub-done')).toContainText('2');
      const rows = page.getByTestId('affected-row');
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toHaveAttribute('data-employee', gone.employeeId);
      const fresh = await employeeUrl(page, gone.employeeId); // the link is stable: the same URL now carries version 2
      expect(fresh).toBe(url);
      const phone = await (await browser.newContext({ viewport: SIZES.mobile })).newPage();
      await phone.goto(fresh);
      await expect(phone.getByTestId('version')).toHaveAttribute('data-n', '2');
      expect(await shiftsOf(phone)).toBe(mine - 1);
      await phone.close();
      // Only an explicit reset (links page) cancels the link.
      const reset = await page.request.post(`/api/v1/weeks/${WEEK}/links/${gone.employeeId}/reset`, { data: {} });
      expect(reset.ok()).toBe(true);
      const old = await (await browser.newContext()).newPage();
      await old.goto(url);
      await expect(old.getByRole('alert')).toBeVisible();
      await old.close();
    });
  });
});
