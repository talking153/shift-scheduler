// Candidates B' and C', in-browser: the JS heuristic and HiGHS WASM in a module Web Worker (and on the main thread), measured in headless Chromium (Microsoft Edge,
// already installed) over the Chrome DevTools Protocol. No new dependency: Node's built-in WebSocket is the CDP client.
// Profiles follow Lighthouse's published presets (docs/throttling.md):
//   desktop = 1x CPU, 40 ms RTT, 10,240 Kbps;  mobile = 4x CPU, DevTools "Slow 4G" 562.5 ms RTT, 1,474.56 Kbps down, 675 Kbps up.
// CPU throttling is RELATIVE TO THIS HOST (see results meta for the CPU model).
// Usage: node src/browser-bench.js [--quick]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { serve } from './serve.js';
import { generateInstance, buildModel } from './generate.js';
import { validate } from './validate.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const QUICK = process.argv.includes('--quick');
const NODES = Number(process.env.HIGHS_NODES || 50);
const ITERS = Number(process.env.HEUR_ITERS || 1000000);
const SOLVERS = (process.env.BROWSER_SOLVERS || 'highs,heuristic').split(',');
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const kbps = (k) => (k * 1024) / 8; // Lighthouse uses 1024-based Kbps
const PROFILES = [
  { name: 'host-1x-nonet', cpu: 1, net: null },
  { name: 'desktop (LH: 1x, 40ms, 10Mbps)', cpu: 1, net: { latency: 40, downloadThroughput: kbps(10240), uploadThroughput: kbps(10240) } },
  { name: 'mobile (LH: 4x, Slow 4G)', cpu: 4, net: { latency: 562.5, downloadThroughput: kbps(1474.56), uploadThroughput: kbps(675) } },
  { name: 'stress (6x, Slow 4G)', cpu: 6, net: { latency: 562.5, downloadThroughput: kbps(1474.56), uploadThroughput: kbps(675) } },
];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const canon = (r) => createHash('sha256').update(JSON.stringify({ a: r.assignments.map((x) => `${x.e}|${x.s}|${x.role}`).sort(), obj: r.objective, bound: r.bound, status: r.status })).digest('hex').slice(0, 16);

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = []; ws.onmessage = (m) => this.onMsg(JSON.parse(m.data)); }
  onMsg(msg) {
    if (msg.id && this.pending.has(msg.id)) { const { res, rej } = this.pending.get(msg.id); this.pending.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result); }
    else for (const l of this.listeners) l(msg);
  }
  // Every call has a timeout, so a dead browser fails the run instead of hanging it forever.
  send(method, params = {}, sessionId, timeoutMs = 60000) {
    const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((res, rej) => {
      const timer = setTimeout(() => { this.pending.delete(id); rej(new Error(`CDP ${method} timed out after ${timeoutMs} ms`)); }, timeoutMs);
      this.pending.set(id, { res: (v) => { clearTimeout(timer); res(v); }, rej: (e) => { clearTimeout(timer); rej(e); } });
    });
  }
}

let shuttingDown = false;
/** PIDs of every Edge process whose command line contains this run's user-data-dir (Windows: CIM query). */
function edgePids(dir) {
  if (process.platform !== 'win32') { const r = spawnSync('pgrep', ['-f', dir], { encoding: 'utf8' }); return r.stdout.split(/\s+/).filter(Boolean).map(Number); }
  const leaf = path.basename(dir).replace(/'/g, "''");
  const r = spawnSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${leaf}*' } | ForEach-Object { $_.ProcessId }`], { encoding: 'utf8' });
  return r.stdout.split(/\s+/).filter(Boolean).map(Number);
}
/** Startup sweep: kill Edge processes left by an earlier run whose node owner no longer exists (hard kill, crash). */
function sweepOrphans() {
  if (process.platform !== 'win32') return 0;
  const ps = String.raw`Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | ForEach-Object { if ($_.CommandLine -match 'edge-spike-(\d+)-') { "$($_.ProcessId) $($Matches[1])" } }`;
  const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
  let n = 0;
  for (const line of r.stdout.split(/\r?\n/).filter(Boolean)) {
    const [pid, owner] = line.trim().split(/\s+/).map(Number);
    let alive = true; try { process.kill(owner, 0); } catch { alive = false; }
    if (!alive) { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']); n++; }
  }
  return n;
}
function killEdge(dir) {
  if (!dir) return [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const pids = edgePids(dir);
    if (!pids.length) return [];
    for (const pid of pids) spawnSync(process.platform === 'win32' ? 'taskkill' : 'kill', process.platform === 'win32' ? ['/PID', String(pid), '/T', '/F'] : ['-9', String(pid)]);
  }
  return edgePids(dir);
}
async function launch() {
  // The dir name carries the owning node PID, so a later run can find Edge processes whose owner died hard.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `edge-spike-${process.pid}-`));
  const proc = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--enable-blink-features=ForceEagerMeasureMemory', 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
  // Cleanup that cannot miss: Edge re-parents its renderer/GPU/utility children, so killing the launcher's tree
  // (taskkill /T on proc.pid) leaves orphans once the launcher is gone. Every process of THIS run carries our unique
  // --user-data-dir on its command line, so we find and kill them by that marker. (A Windows Job Object would need a
  // native addon = a new dependency.) Runs on normal exit, error, CDP timeout, SIGINT/SIGTERM.
  edgeDirs.add(dir);
  let closing = false;
  proc.on('exit', (code) => { if (!closing && !shuttingDown) { console.error(`Edge exited unexpectedly (code ${code})`); process.exit(1); } });
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const cdp = new CDP(ws);
  const ver = await cdp.send('Browser.getVersion');
  // One fresh browser per measurement: closing a tab whose worker ran WASM sometimes never returns
  // (Target.closeTarget timed out twice), so the whole browser is killed instead and nothing is shared between runs.
  const close = () => { closing = true; try { ws.close(); } catch { /* ignore */ } const left = killEdge(dir); edgeDirs.delete(dir); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* files may be held briefly */ } if (left.length) throw new Error(`Edge processes survived close: ${left.join(', ')}`); };
  return { cdp, proc, dir, version: ver.product, close };
}
const edgeDirs = new Set();
process.on('exit', () => { for (const d of edgeDirs) killEdge(d); });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => process.exit(130));
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });

async function runPage(cdp, url, profile, { cacheDisabled }) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => cdp.send(m, p, sessionId);
  await s('Network.enable');
  await s('Runtime.enable');
  // Auto-attach to the worker so the same throttling can be attempted there too.
  const workerThrottle = [];
  const onAttach = async (msg) => {
    if (msg.method === 'Target.attachedToTarget' && msg.sessionId === sessionId) {
      const ws = msg.params.sessionId;
      try { await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu }, ws); workerThrottle.push('cpu ok'); } catch (e) { workerThrottle.push('cpu n/a'); }
      try {
        await cdp.send('Network.enable', {}, ws);
        await cdp.send('Network.setCacheDisabled', { cacheDisabled }, ws);
        if (profile.net) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...profile.net }, ws);
        workerThrottle.push('net ok');
      } catch (e) { workerThrottle.push('net n/a: ' + e.message); }
      try { await cdp.send('Runtime.runIfWaitingForDebugger', {}, ws); } catch { /* ignore */ }
    }
  };
  cdp.listeners.push(onAttach);
  await s('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  await s('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  if (profile.net) await s('Network.emulateNetworkConditions', { offline: false, ...profile.net });
  await s('Network.setCacheDisabled', { cacheDisabled });
  const t0 = performance.now();
  await s('Page.navigate', { url });
  let result = null;
  while (!result && performance.now() - t0 < 180000) {
    await sleep(100);
    const r = await s('Runtime.evaluate', { expression: 'JSON.stringify(window.__result || null)', returnByValue: true }).catch(() => null);
    if (r?.result?.value && r.result.value !== 'null') result = JSON.parse(r.result.value);
  }
  const driverMs = performance.now() - t0;
  cdp.listeners.splice(cdp.listeners.indexOf(onAttach), 1);
  return { ...result, driverMs, workerThrottle };
}

// ---- main ----
const swept = sweepOrphans();
if (swept) log(`startup sweep: killed ${swept} orphaned Edge process(es) from dead earlier runs`);
const { server, port } = await serve(ROOT);
const probe = await launch();
const version = probe.version;
probe.close();
log('browser', version, 'server port', port);
const instDir = path.join(ROOT, 'results', 'instances', 'browser');
fs.mkdirSync(instDir, { recursive: true });
const insts = [...[1, 2, 3, 4, 5].slice(0, QUICK ? 1 : 5).map((seed) => generateInstance({ seed })), generateInstance({ seed: 1, variant: 'tight' })];
const out = { meta: { date: new Date().toISOString(), browser: version, cpu: os.cpus()[0].model, cores: os.cpus().length, ramGb: Math.round(os.totalmem() / 2 ** 30), nodes: NODES, iters: ITERS, solvers: SOLVERS,
  wasmRawBytes: fs.statSync(path.join(ROOT, 'node_modules/highs/build/highs.wasm')).size }, nodeRef: {}, runs: [] };
const zlib = await import('node:zlib');
out.meta.wasmGzipBytes = zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'node_modules/highs/build/highs.wasm')), { level: 9 }).length;
// JS the heuristic page needs (solver + shared model/evaluate/explain modules), as shipped unminified.
const heurJs = Buffer.concat(['src/solvers/heuristic.js', 'src/rng.js', 'src/generate.js', 'src/evaluate.js', 'src/explain.js', 'browser/core.js', 'browser/worker.js'].map((f) => fs.readFileSync(path.join(ROOT, f))));
out.meta.heuristicJsRawBytes = heurJs.length;
out.meta.heuristicJsGzipBytes = zlib.gzipSync(heurJs, { level: 9 }).length;
out.meta.wasmBrotliBytes = zlib.brotliCompressSync(fs.readFileSync(path.join(ROOT, 'node_modules/highs/build/highs.wasm'))).length;

for (const inst of insts) {
  const model = buildModel(inst);
  const f = path.join(instDir, `${inst.id}.json`);
  fs.writeFileSync(f, JSON.stringify({ inst, model }));
  const mf = path.join(instDir, `${inst.id}.model.json`);
  fs.writeFileSync(mf, JSON.stringify(model));
  for (const solver of SOLVERS) {
  // Node reference with the same deterministic budget -> cross-platform identity check.
  const key = `${solver}:${inst.id}`;
  const of = path.join(os.tmpdir(), `bref-${solver}-${inst.id}.json`);
  spawnSync(process.execPath, [path.join(ROOT, 'src/run-one.js'), solver, mf, of, '--time', '60', '--nodes', String(NODES), '--iters', String(ITERS)]);
  const ref = JSON.parse(fs.readFileSync(of, 'utf8'));
  if (!ref.assignments?.length) throw new Error(`Node reference for ${key} returned an empty schedule`);
  out.nodeRef[key] = { hash: canon(ref), assigned: ref.assignments.length, objective: ref.objective, solveMs: ref.stats.solveMs };
  const profiles = QUICK ? PROFILES.slice(0, 3) : PROFILES;
  for (const profile of profiles) {
    if (inst.variant === 'tight' && profile.name.startsWith('stress')) continue;
    for (const [mode, thread] of [['cold', 'worker'], ['warm', 'worker'], ['warm', 'main']]) {
      const url = `http://127.0.0.1:${port}/browser/index.html?inst=/results/instances/browser/${inst.id}.json&solver=${solver}&nodes=${NODES}&iters=${ITERS}&thread=${thread}`;
      const b = await launch(); // fresh profile dir = empty cache for "cold"; "warm" primes it in this same browser
      if (mode === 'warm') await runPage(b.cdp, url, { cpu: 1, net: null }, { cacheDisabled: false }); // prime HTTP + wasm code cache
      const r = await runPage(b.cdp, url, profile, { cacheDisabled: mode === 'cold' });
      b.close();
      if (r.error || !r.assignments) { log('ERROR', solver, inst.id, profile.name, mode, r.error); out.runs.push({ solver, instance: inst.id, profile: profile.name, mode, thread, error: r.error || 'timeout' }); continue; }
      const row = {
        solver, instance: inst.id, profile: profile.name, cpu: profile.cpu, mode, thread,
        readyMs: r.timing.workerReady, solveMs: r.stats.solveMs, explainMs: r.explainMs,
        resultMs: r.timing.result, driverMs: r.driverMs,
        objective: r.objective, bound: r.bound, status: r.status, unfilled: r.unfilled, honesty: r.honesty,
        violations: validate(inst, r.assignments).length, objectiveMatchesEval: Math.abs(r.objective - r.evalObjective) < 1e-6,
        assigned: r.assignments.length,
        // equality only counts for non-empty schedules on both sides
        hash: canon(r), sameAsNode: r.assignments.length > 0 && out.nodeRef[key].assigned > 0 && canon(r) === out.nodeRef[key].hash,
        wasmLinearMemoryMb: r.wasmBytes == null ? null : r.wasmBytes / 2 ** 20, uaMemoryMb: typeof r.uaMemoryBytes === 'number' ? r.uaMemoryBytes / 2 ** 20 : r.uaMemoryBytes,
        workerThrottle: r.workerThrottle, firstMs: r.first?.ms ?? null, firstObjective: r.first?.objective ?? null,
      };
      out.runs.push(row);
      log(solver, inst.id, profile.name, mode, thread, `ready=${row.readyMs.toFixed(0)} solve=${row.solveMs.toFixed(0)} explain=${row.explainMs.toFixed(0)} total=${row.resultMs.toFixed(0)}ms obj=${row.objective} sameAsNode=${row.sameAsNode} wasm=${row.wasmLinearMemoryMb}MB ua=${typeof row.uaMemoryMb === 'number' ? row.uaMemoryMb.toFixed(1) : row.uaMemoryMb} workerThrottle=${row.workerThrottle}`);
    }
  }
  }
}
fs.writeFileSync(path.join(ROOT, 'results', process.env.BROWSER_OUT || (QUICK ? 'browser-results-quick.json' : 'browser-results.json')), JSON.stringify(out, null, 1));
shuttingDown = true;
server.close();
// Post-run check: no Edge process of this run may survive. Fail loudly if one does.
const survivors = killEdge(path.join(os.tmpdir(), `edge-spike-${process.pid}-`)); // every browser this run launched
if (survivors.length) { console.error(`FATAL: ${survivors.length} Edge process(es) of this run survived cleanup: ${survivors.join(', ')}`); process.exit(2); }
log('cleanup ok: no Edge process of this run is alive');
log('done');
process.exit(0);
