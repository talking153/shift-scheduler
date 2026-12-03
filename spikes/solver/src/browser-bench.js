// Candidate C', in-browser: HiGHS WASM in a module Web Worker, measured in headless Chromium (Microsoft Edge,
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
  send(method, params = {}, sessionId) { const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params, sessionId })); return new Promise((res, rej) => this.pending.set(id, { res, rej })); }
}

async function launch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-spike-'));
  const proc = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--enable-blink-features=ForceEagerMeasureMemory', 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const cdp = new CDP(ws);
  const ver = await cdp.send('Browser.getVersion');
  return { cdp, proc, dir, version: ver.product };
}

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
  await cdp.send('Target.closeTarget', { targetId });
  return { ...result, driverMs, workerThrottle };
}

// ---- main ----
const { server, port } = await serve(ROOT);
const { cdp, proc, dir, version } = await launch();
log('browser', version, 'server port', port);
const instDir = path.join(ROOT, 'results', 'instances', 'browser');
fs.mkdirSync(instDir, { recursive: true });
const insts = [...[1, 2, 3, 4, 5].slice(0, QUICK ? 1 : 5).map((seed) => generateInstance({ seed })), generateInstance({ seed: 1, variant: 'tight' })];
const out = { meta: { date: new Date().toISOString(), browser: version, cpu: os.cpus()[0].model, cores: os.cpus().length, ramGb: Math.round(os.totalmem() / 2 ** 30), nodes: NODES,
  wasmRawBytes: fs.statSync(path.join(ROOT, 'node_modules/highs/build/highs.wasm')).size }, nodeRef: {}, runs: [] };
const zlib = await import('node:zlib');
out.meta.wasmGzipBytes = zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'node_modules/highs/build/highs.wasm')), { level: 9 }).length;
out.meta.wasmBrotliBytes = zlib.brotliCompressSync(fs.readFileSync(path.join(ROOT, 'node_modules/highs/build/highs.wasm'))).length;

for (const inst of insts) {
  const model = buildModel(inst);
  const f = path.join(instDir, `${inst.id}.json`);
  fs.writeFileSync(f, JSON.stringify({ inst, model }));
  // Node reference with the same deterministic budget -> cross-platform identity check.
  const mf = path.join(instDir, `${inst.id}.model.json`);
  fs.writeFileSync(mf, JSON.stringify(model));
  const of = path.join(os.tmpdir(), `bref-${inst.id}.json`);
  spawnSync(process.execPath, [path.join(ROOT, 'src/run-one.js'), 'highs', mf, of, '--time', '60', '--nodes', String(NODES)]);
  const ref = JSON.parse(fs.readFileSync(of, 'utf8'));
  if (!ref.assignments?.length) throw new Error(`Node reference for ${inst.id} returned an empty schedule`);
  out.nodeRef[inst.id] = { hash: canon(ref), assigned: ref.assignments.length, objective: ref.objective, solveMs: ref.stats.solveMs };
  const profiles = QUICK ? PROFILES.slice(0, 3) : PROFILES;
  for (const profile of profiles) {
    if (inst.variant === 'tight' && profile.name.startsWith('stress')) continue;
    for (const [mode, thread] of [['cold', 'worker'], ['warm', 'worker'], ['warm', 'main']]) {
      const url = `http://127.0.0.1:${port}/browser/index.html?inst=/results/instances/browser/${inst.id}.json&nodes=${NODES}&thread=${thread}`;
      if (mode === 'warm') await runPage(cdp, url, { cpu: 1, net: null }, { cacheDisabled: false }); // prime HTTP + wasm code cache
      else await cdp.send('Storage.clearDataForOrigin', { origin: `http://127.0.0.1:${port}`, storageTypes: 'all' }).catch(() => {});
      const r = await runPage(cdp, url, profile, { cacheDisabled: mode === 'cold' });
      if (r.error || !r.assignments) { log('ERROR', inst.id, profile.name, mode, r.error); out.runs.push({ instance: inst.id, profile: profile.name, mode, thread, error: r.error || 'timeout' }); continue; }
      const row = {
        instance: inst.id, profile: profile.name, cpu: profile.cpu, mode, thread,
        readyMs: r.timing.workerReady, solveMs: r.stats.solveMs, explainMs: r.explainMs,
        resultMs: r.timing.result, driverMs: r.driverMs,
        objective: r.objective, bound: r.bound, status: r.status, unfilled: r.unfilled, honesty: r.honesty,
        violations: validate(inst, r.assignments).length, objectiveMatchesEval: Math.abs(r.objective - r.evalObjective) < 1e-6,
        assigned: r.assignments.length,
        // equality only counts for non-empty schedules on both sides
        hash: canon(r), sameAsNode: r.assignments.length > 0 && out.nodeRef[inst.id].assigned > 0 && canon(r) === out.nodeRef[inst.id].hash,
        wasmLinearMemoryMb: r.wasmBytes / 2 ** 20, uaMemoryMb: typeof r.uaMemoryBytes === 'number' ? r.uaMemoryBytes / 2 ** 20 : r.uaMemoryBytes,
        workerThrottle: r.workerThrottle,
      };
      out.runs.push(row);
      log(inst.id, profile.name, mode, thread, `ready=${row.readyMs.toFixed(0)} solve=${row.solveMs.toFixed(0)} explain=${row.explainMs.toFixed(0)} total=${row.resultMs.toFixed(0)}ms obj=${row.objective} sameAsNode=${row.sameAsNode} wasm=${row.wasmLinearMemoryMb}MB ua=${typeof row.uaMemoryMb === 'number' ? row.uaMemoryMb.toFixed(1) : row.uaMemoryMb} workerThrottle=${row.workerThrottle}`);
    }
  }
}
fs.writeFileSync(path.join(ROOT, 'results', QUICK ? 'browser-results-quick.json' : 'browser-results.json'), JSON.stringify(out, null, 1));
proc.kill();
server.close();
try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* edge may hold files briefly */ }
log('done');
process.exit(0);
