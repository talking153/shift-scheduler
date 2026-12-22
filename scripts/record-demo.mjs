// Records the README demo (docs/demo.gif): landing -> build -> the draft -> the improved
// schedule and what changed -> drag a legal swap -> publish version 1.
//
//   node scripts/record-demo.mjs [output.gif]
//
// Needs ffmpeg on the PATH (or its full path in FFMPEG); it is not a project dependency. KEEP_FRAMES=1 keeps the PNG frames.
// It builds the web app and starts its own API (in memory) and web server on their own ports, so a running
// `npm run dev` or e2e run is not disturbed and every recording starts from a fresh demo.
//
// The video is a sequence of screenshots at a fixed rate. Nothing is captured while the app loads, and the wait
// between the draft and the improved schedule is shortened; everything on screen is the real app and the real solver's result. The cursor is drawn by this script (headless Chromium shows none).
import { execFileSync, execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'docs/demo.gif'));
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const API_PORT = 3131, WEB_PORT = 4193;
const FPS = 12.5, WIDTH = 1000; // 12.5 fps = 8 hundredths of a second per frame, which GIF timing stores exactly
const VIEW = { width: 1280, height: 800 };

execFileSync(FFMPEG, ['-version'], { stdio: 'ignore' }); // fail early, before the recording
execSync('npm run build -w @shift-scheduler/web', { cwd: ROOT, stdio: 'ignore' });

const servers = [];
const start = (args, env) => {
  const p = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'inherit'] });
  servers.push(p);
  return p;
};
/** Waits for a URL, and fails if our own server died (a busy port must not lead to recording someone else's server). */
async function up(url, proc) {
  for (let i = 0; i < 150; i++) {
    if (proc.exitCode !== null) throw new Error(`the server for ${url} exited (is the port in use?)`);
    try { if ((await fetch(url)).status < 500) return; } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no answer from ${url}`);
}

const frames = fs.mkdtempSync(path.join(os.tmpdir(), 'shift-demo-'));
let browser;
try {
  const api = start(['--import', './apps/api/src/register.mjs', 'apps/api/src/server.ts'], { PORT: String(API_PORT), MONGODB_URI: '' });
  const web = start(['node_modules/vite/bin/vite.js', 'preview', 'apps/web', '--port', String(WEB_PORT), '--strictPort', '--host', '127.0.0.1'], { API_ORIGIN: `http://localhost:${API_PORT}` });
  await up(`http://localhost:${API_PORT}/`, api);
  await up(`http://127.0.0.1:${WEB_PORT}/`, web);

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: VIEW, colorScheme: 'light', locale: 'en-US' });
  const id = (x) => page.getByTestId(x);

  // --- frames and cursor ---------------------------------------------------------------------------------------------
  const mouse = { x: 900, y: 560 };
  let n = 0, due = 0, pressed = false;
  const frame = async () => {
    await page.evaluate(({ x, y, pressed }) => {
      let c = document.getElementById('demo-cursor');
      if (!c) {
        c = Object.assign(document.createElement('div'), { id: 'demo-cursor', popover: 'manual' });
        c.innerHTML = '<i></i><svg width="30" height="36" viewBox="0 0 20 24"><path d="M2 1v18l4.6-4.3 3 7 3.4-1.5-3-6.8h6.3z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        c.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;overflow:visible;pointer-events:none;width:30px;height:36px';
        c.firstChild.style.cssText = 'position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:50%;background:#ffe33899;border:3px solid #161917;box-sizing:border-box';
        c.lastChild.style.cssText = 'position:absolute;left:-3px;top:-1px;filter:drop-shadow(0 1px 2px #0006)';
        document.documentElement.append(c);
      }
      // The top layer paints in opening order: reopen the cursor when a dialog has opened after it.
      const dialogs = String(document.querySelectorAll('dialog[open]').length);
      if (c.dataset.dialogs !== dialogs) { if (c.matches(':popover-open')) c.hidePopover(); c.showPopover(); c.dataset.dialogs = dialogs; }
      c.style.left = `${x}px`; c.style.top = `${y}px`;
      c.firstChild.style.display = pressed ? 'block' : 'none';
    }, { ...mouse, pressed });
    const wait = due - performance.now(); // real-time pace, so the app's own transitions look natural
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    due = Math.max(due, performance.now()) + 1000 / FPS;
    await page.screenshot({ path: path.join(frames, `${String(n++).padStart(5, '0')}.png`) });
  };
  const count = (sec) => Math.max(1, Math.round(sec * FPS));
  const ease = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
  const hold = async (sec) => { for (let i = count(sec); i > 0; i--) await frame(); };
  const moveTo = async (to, sec) => {
    const from = { ...mouse };
    for (let i = 1, k = count(sec); i <= k; i++) {
      mouse.x = from.x + (to.x - from.x) * ease(i / k);
      mouse.y = from.y + (to.y - from.y) * ease(i / k);
      await page.mouse.move(mouse.x, mouse.y);
      await frame();
    }
  };
  const center = async (locator) => { const b = await locator.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const click = async (locator, sec) => {
    await moveTo(await center(locator), sec);
    await hold(0.15);
    pressed = true; await page.mouse.down(); await hold(0.2);
    pressed = false; await page.mouse.up();
  };

  // --- the swap: found off camera by asking the app's own live rule check ----------------------------------------------
  const chips = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="chip"]')].map((el) => {
    const g = el.querySelector('.grip').getBoundingClientRect();
    const name = el.querySelector('.nm').textContent.trim();
    return { name, role: el.querySelector('[data-testid="chip-role"]').textContent.trim(), shift: el.closest('[data-key]').dataset.key, x: g.right - 14, // right of the name, so the cursor never covers it
      y: g.y + g.height / 2 };
  }));
  const findSwap = async () => {
    const all = (await chips()).filter((c) => c.y > 200 && c.y < VIEW.height - 90);
    const seen = (c) => all.filter((x) => x.name === c.name).length;
    const pairs = all.flatMap((a) => all.map((b) => ({ a, b, dx: b.x - a.x })))
      .filter(({ a, b, dx }) => a.role === b.role && a.name !== b.name && dx > 300 && dx < 800) // 2-4 days apart: a clearly visible drag
      .sort((p, q) => seen(p.a) + seen(p.b) - seen(q.a) - seen(q.b) || p.dx - q.dx); // people shown once make the swap easy to follow
    for (const { a, b } of pairs) {
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(a.x + 10, a.y + 4, { steps: 2 });
      await page.mouse.move(b.x, b.y, { steps: 3 });
      await page.waitForTimeout(60);
      const legal = await id('drag-hint').locator('.text-success').count();
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await id('drag-hint').waitFor({ state: 'detached' });
      if (legal) { await page.waitForTimeout(400); return { a, b }; }
    }
    throw new Error('no legal swap between the visible people');
  };

  // --- the story -----------------------------------------------------------------------------------------------------
  await page.goto(`http://127.0.0.1:${WEB_PORT}/?lang=en&theme=light`);
  await id('build').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(mouse.x, mouse.y);
  await hold(1.1);
  await click(id('build'), 0.9);

  // Cut: loading. The draft is on the board, and the rail says the solver is still improving it.
  await id('chip').first().waitFor({ timeout: 90_000 });
  if (await id('improved').count()) throw new Error('the draft was never on screen');
  await hold(2);
  // Cut: the rest of the solver's work. From the moment the improved schedule arrives, everything is captured.
  await id('improved').waitFor({ timeout: 90_000 });
  await hold(4);
  const settled = () => page.waitForFunction(() => document.querySelector('[data-testid="save-state"]')?.textContent.trim() === 'Saved'
    && !document.querySelector('[data-testid="solve"]').disabled, null, { timeout: 90_000 });
  await settled();
  await click(id('only-changes'), 0.9);
  await hold(1.8);
  await click(id('only-changes'), 0.1);
  await hold(0.5);

  const { a, b } = await findSwap();
  await page.evaluate(() => document.activeElement?.blur()); // no focus ring left over from the search
  await page.mouse.move(mouse.x, mouse.y);
  await moveTo(a, 0.9);
  await hold(0.3);
  pressed = true; await page.mouse.down(); await hold(0.3);
  await moveTo(b, 2.8);
  await hold(0.9);
  pressed = false; await page.mouse.up();
  await hold(1.3);
  await settled();
  const after = await chips();
  const has = (name, shift) => after.some((c) => c.name === name && c.shift === shift);
  if (!has(a.name, b.shift) || !has(b.name, a.shift) || await id('confirm').count()) throw new Error('the swap did not go through');

  await click(id('publish-btn'), 1);
  await id('publish-sheet').waitFor();
  await hold(0.9);
  await click(id('publish-confirm'), 0.7);
  await id('pub-done').waitFor();
  await hold(2.4);
  const done = (await id('pub-done').innerText()).trim();
  if (!/version 1\b/i.test(done)) throw new Error(`unexpected result: ${done}`);

  // --- encode --------------------------------------------------------------------------------------------------------
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  execFileSync(FFMPEG, ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(frames, '%05d.png'),
    '-vf', `scale=${WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`,
    '-loop', '0', OUT], { stdio: 'inherit' });
  console.log(`${OUT}: ${n} frames, ${(n / FPS).toFixed(1)} s, ${(fs.statSync(OUT).size / 1024 / 1024).toFixed(2)} MB (${done})`);
} finally {
  await browser?.close();
  for (const p of servers) p.kill();
  if (process.env.KEEP_FRAMES) console.log(`frames: ${frames}`);
  else fs.rmSync(frames, { recursive: true, force: true });
}
