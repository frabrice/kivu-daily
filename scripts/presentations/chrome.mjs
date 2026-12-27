// A small driver for the Chrome already on this computer (no packages): opens
// pages in parallel, takes pictures, prints PDFs. Used by build.mjs.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PATHS = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'];

export async function launch() {
  const exe = PATHS.find((p) => p && existsSync(p));
  if (!exe) throw new Error('Chrome not found. Set CHROME to its path.');
  const dir = mkdtempSync(join(tmpdir(), 'kr-pres-'));
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--hide-scrollbars', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--allow-file-access-from-files', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => {
    let s = '';
    const t = setTimeout(() => no(new Error('Chrome did not start')), 20000);
    proc.stderr.on('data', (d) => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) { clearTimeout(t); ok(m[0]); } });
  });
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0; const wait = new Map(); const subs = new Set();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result); }
    else for (const f of subs) f(m);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const n = ++id; wait.set(n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });

  async function page(w, h, scale = 1) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    await s('Page.enable'); await s('Runtime.enable');
    await s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false });
    const evaluate = async (expression) => {
      const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    return {
      send: s, evaluate,
      async goto(u) {
        const loaded = new Promise((ok) => { const f = (m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') { subs.delete(f); ok(); } }; subs.add(f); });
        await s('Page.navigate', { url: u }); await loaded;
        await evaluate('document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode().catch(() => 0)))).then(() => new Promise((r) => setTimeout(r, 120))).then(() => 1)');
      },
      shot: async (o = {}) => Buffer.from((await s('Page.captureScreenshot', { format: 'jpeg', quality: 88, ...o })).data, 'base64'),
      pdf: async (o) => Buffer.from((await s('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, ...o })).data, 'base64'),
      close: () => send('Target.closeTarget', { targetId }),
    };
  }
  // The answer to Browser.close can be lost when Chrome goes first: never wait for it without a limit.
  const gone = new Promise((r) => proc.once('exit', r));
  const close = async () => { send('Browser.close').catch(() => 0); const t = setTimeout(() => proc.kill(), 5000); await gone; clearTimeout(t); ws.close(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temp folder */ } };
  return { page, close };
}

/** Run fn over the list, a few at a time. */
export async function pool(list, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } }));
  return out;
}
