#!/usr/bin/env node
/* 真实抖音详情弹层播放器 + 真实切标签页暂停验证（独立 profile，不碰用户浏览器） */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argVal = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const EXT_DIR = argVal('--ext', path.join(ROOT, 'extension'));
const TAG = argVal('--tag', 'v0.3.5');
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.4402.78';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function copyDirSync(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name); const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDirSync(s, d); else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}
async function httpJson(url, method = 'GET') {
  const r = await fetch(url, { method }); const t = await r.text();
  try { return JSON.parse(t); } catch (e) { return t; }
}
async function waitFor(fn, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(250); }
  return null;
}
class CDP {
  constructor(ws) { this.ws = new WebSocket(ws); this.id = 0; this.p = new Map(); }
  async open() {
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data); if (!m.id) return;
      const h = this.p.get(m.id); if (!h) return; this.p.delete(m.id);
      m.error ? h.reject(new Error(m.error.message)) : h.resolve(m.result);
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => { this.p.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

const testExt = path.join(os.tmpdir(), 'st_pb_ext_' + Date.now());
copyDirSync(EXT_DIR, testExt);
const profile = path.join(os.tmpdir(), `st_live_douyin_profile`);
const proc = spawn(EDGE, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled',
  '--disable-features=DisableLoadExtensionCommandLineSwitch',
  `--user-data-dir=${profile}`, `--disable-extensions-except=${testExt}`, `--load-extension=${testExt}`,
  `--user-agent=${UA}`, '--remote-debugging-port=0', '--window-size=1440,960', '--lang=zh-CN',
  '--autoplay-policy=no-user-gesture-required', '--no-proxy-server',
  'about:blank', // 不加 --disable-background-timer-throttling，模拟真实切标签环境
], { stdio: 'ignore' });

let c1 = null, c2 = null;
const out = { tag: TAG };
const outFile = path.join(ROOT, `tests/artifacts/probe-playback-${TAG}.json`);

try {
  const port = await waitFor(() => {
    const f = path.join(profile, 'DevToolsActivePort');
    if (!fs.existsSync(f)) return null;
    const l = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/);
    return l[0] ? Number(l[0]) : null;
  });
  const base = `http://127.0.0.1:${port}`;
  const t1 = await httpJson(`${base}/json/new?${encodeURIComponent('https://www.douyin.com/jingxuan')}`, 'PUT');
  c1 = new CDP(t1.webSocketDebuggerUrl); await c1.open(); await c1.send('Page.enable'); await c1.send('Runtime.enable');
  await c1.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await c1.send('Page.bringToFront');
  await sleep(8000);

  const snapV = (label) => c1.eval(`(() => {
    const vids = Array.from(document.querySelectorAll('video')).map((v, i) => {
      const r = v.getBoundingClientRect();
      return { i, w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left), paused: v.paused, ended: v.ended, muted: v.muted, t: +Number(v.currentTime || 0).toFixed(2), rs: v.readyState, src: (v.currentSrc || v.src || '').slice(0, 28) };
    });
    return { label: ${JSON.stringify(label)}, href: location.href, hidden: document.hidden, vis: document.visibilityState, vids, guards: (window.__stDebug || null) };
  })()`);

  out.initial = await snapV('initial');
  // 点击第一张卡片中央偏上（封面区域）
  const pt = await c1.eval(`(() => { const c = document.querySelectorAll('.discover-video-card-item')[0]; if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height*0.3 }; })()`);
  if (pt) {
    await c1.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    await c1.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  }
  await sleep(4000);
  out.afterClickA = await snapV('afterClickA');
  await sleep(2000);
  out.afterClickB = await snapV('afterClickB');

  // 打开扩展弹窗页查看统计
  const tPop = await httpJson(`${base}/json/new?about%3Ablank`, 'PUT');
  // 找扩展 ID
  const list1 = await httpJson(`${base}/json/list`);
  let extId = '';
  for (const t of list1) {
    if ((t.url || '').startsWith('chrome-extension://')) { extId = new URL(t.url).host; break; }
  }
  if (!extId) {
    // 从 service worker 列表找
    const sw = list1.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://'));
    if (sw) extId = new URL(sw.url).host;
  }
  out.extId = extId;
  const getStats = async () => {
    if (!extId) return null;
    const tp = await httpJson(`${base}/json/new?${encodeURIComponent(`chrome-extension://${extId}/popup/popup.html`)}`, 'PUT');
    const cp = new CDP(tp.webSocketDebuggerUrl); await cp.open(); await cp.send('Runtime.enable');
    await sleep(900);
    const v = await cp.eval(`(async () => {
      const cfg = await chrome.storage.local.get('stConfig');
      const tabs = await chrome.tabs.query({ url: ['https://www.douyin.com/*', 'https://www.tiktok.com/*'] });
      const tid = tabs.length ? tabs[tabs.length - 1].id : null;
      let st = null;
      if (tid != null) { try { st = await chrome.tabs.sendMessage(tid, { type: 'ST_GET_STATE' }); } catch (e) { st = String(e); } }
      return { cfg: cfg.stConfig, st };
    })()`).catch(e => ({ err: String(e) }));
    await httpJson(`${base}/json/close/${tp.id}`);
    cp.close();
    return v;
  };
  out.statsBeforeHide = await getStats();
  await c1.send('Page.bringToFront');

  // 打开第二个标签页并切过去（真实后台标签）
  const t2 = await httpJson(`${base}/json/new?${encodeURIComponent('https://example.com/')}`, 'PUT');
  await sleep(500);
  await fetch(`${base}/json/activate/${t2.id}`);
  c2 = new CDP(t2.webSocketDebuggerUrl); await c2.open(); await c2.send('Page.enable'); await c2.send('Runtime.enable');
  await c2.send('Page.bringToFront');
  await sleep(3500);
  out.whileHidden = await snapV('whileHidden');
  await sleep(2000);
  out.whileHidden2 = await snapV('whileHidden2');

  // 切回第一个标签
  await fetch(`${base}/json/activate/${t1.id}`);
  await c1.send('Page.bringToFront');
  await sleep(2200);
  out.afterReturn = await snapV('afterReturn');

  const shot = await c1.send('Page.captureScreenshot', { format: 'png' }).catch(() => null);
  if (shot && shot.data) fs.writeFileSync(path.join(ROOT, `tests/artifacts/probe-detail-${TAG}.png`), Buffer.from(shot.data, 'base64'));
} catch (err) {
  out.error = String(err && err.stack || err);
} finally {
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
  try { if (c1) c1.close(); if (c2) c2.close(); } catch (e) {}
  try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
  await sleep(500);
  try { fs.rmSync(testExt, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) {}
  process.exit(0);
}
