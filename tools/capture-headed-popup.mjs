#!/usr/bin/env node
/* 在真实有界面（headed）Edge + 真实抖音网页上验收工具栏弹窗（独立临时 profile，不碰用户个人浏览器） */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_EXT = path.resolve(ROOT, 'dist/douyin-cleaner-edge-v0.3.6');
const OUT = path.join(ROOT, 'tests', 'artifacts');
const TAG = 'v0.3.6';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}
async function httpJson(url) {
  const r = await fetch(url);
  return r.json();
}
class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (e) => reject(new Error('ws error'));
      this.ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(JSON.stringify(msg.error)));
          else res(msg.result);
        }
      };
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('CDP timeout: ' + method));
        }
      }, 15000);
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  }
  close() {
    try { this.ws.close(); } catch (e) {}
  }
}

const stamp = Date.now().toString(36);
const profile = path.join(os.tmpdir(), `st_headed_prof_${stamp}`);
const testExt = path.join(os.tmpdir(), `st_headed_ext_${stamp}`);
copyDir(SRC_EXT, testExt);
fs.mkdirSync(profile, { recursive: true });

function findEdge() {
  const candidates = [
    process.env['ProgramFiles(x86)'] + '\\Microsoft\\Edge\\Application\\msedge.exe',
    process.env.ProgramFiles + '\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('msedge.exe not found');
}

const proc = spawn(findEdge(), [
  `--user-data-dir=${profile}`,
  `--load-extension=${testExt}`,
  `--disable-extensions-except=${testExt}`,
  '--no-first-run', '--no-default-browser-check',
  '--no-proxy-server',
  '--disable-blink-features=AutomationControlled',
  '--window-size=1440,900', '--window-position=40,40',
  '--remote-debugging-port=0',
  'https://www.douyin.com/jingxuan',
], { stdio: 'ignore' });

const out = { headed: true, steps: {} };
let devPort = 0;
const conns = [];
const extraConns = [];

async function browserCdp() {
  const ver = await httpJson(`http://127.0.0.1:${devPort}/json/version`);
  const c = new CDP(ver.webSocketDebuggerUrl);
  await c.open();
  return c;
}
async function targets() {
  const b = await browserCdp();
  try {
    await b.send('Target.setDiscoverTargets', { discover: true });
    await sleep(200);
    const r = await b.send('Target.getTargets');
    return r.targetInfos || [];
  } finally { b.close(); }
}
async function connectTarget(targetId) {
  const c = new CDP(`ws://127.0.0.1:${devPort}/devtools/page/${targetId}`);
  await c.open();
  extraConns.push(c);
  return c;
}
async function waitFor(fn, timeout = 15000, interval = 300) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(interval);
  }
  return null;
}
async function measurePopup(pc) {
  await pc.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }).catch(() => {});
  await sleep(750);
  return pc.eval(`(() => {
    const sws = Array.from(document.querySelectorAll('.row[data-path] .switch'));
    const main = document.querySelector('.main');
    const mr = main.getBoundingClientRect();
    const footer = document.querySelector('.footer').getBoundingClientRect();
    const app = document.getElementById('app').getBoundingClientRect();
    return {
      innerW: window.innerWidth, innerH: window.innerHeight,
      appRect: { w: Math.round(app.width), h: Math.round(app.height) },
      mainClientH: Math.round(mr.height), mainScrollH: main.scrollHeight,
      mainScrollable: main.scrollHeight > main.clientHeight + 1,
      visibleInMain: sws.filter((s) => { const r = s.getBoundingClientRect(); return r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1 && r.bottom <= window.innerHeight + 1; }).length,
      lastSwitchBottom: Math.round(sws[sws.length - 1].getBoundingClientRect().bottom),
      footerBottom: Math.round(footer.bottom),
      siteText: document.getElementById('siteText').textContent,
      pageStats: document.getElementById('pageStats').textContent,
      statClean: document.getElementById('statClean').textContent,
      statReleased: document.getElementById('statReleased').textContent,
      statPaused: document.getElementById('statPaused').textContent,
      chipTexts: Array.from(document.querySelectorAll('#keywordChips .chip-text')).map((x) => x.textContent),
      switches: sws.length,
    };
  })()`);
}
async function closeOpenPopups() {
  for (const t of await targets()) {
    if (t.type === 'page' && t.url && t.url.includes('/popup/popup.html')) {
      try {
        const pc = await connectTarget(t.targetId);
        await pc.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }).catch(() => {});
        await pc.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }).catch(() => {});
        pc.close();
      } catch (e) {}
    }
  }
  await waitFor(async () => !(await targets()).some((t) => t.url && t.url.includes('/popup/popup.html')), 3000);
  await sleep(300);
}
async function openToolbarPopupCapture(name) {
  await closeOpenPopups();
  await activateDouyin();
  await sleep(350);
  const d = await drvCdp();
  const r = await d.send('Runtime.evaluate', {
    expression: `chrome.action.openPopup().then(() => 'ok', (e) => String(e))`,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  const openVal = r && r.result ? r.result.value : String(r);
  const ti = await waitFor(async () => (await targets()).find((t) => t.type === 'page' && t.url && t.url.includes('/popup/popup.html')), 8000);
  if (!ti) return { openFailed: true, openVal };
  const pc = await connectTarget(ti.targetId);
  await pc.send('Page.enable');
  await pc.send('Runtime.enable');
  await waitFor(() => pc.eval(`(() => { const t = document.getElementById('siteText').textContent; return t && t !== '读取当前页面…' && !document.getElementById('statClean').textContent.includes('—'); })()`), 8000, 200);
  await sleep(400);
  const m = await measurePopup(pc);
  m.openVal = openVal;
  const s = await pc.send('Page.captureScreenshot', { format: 'png' });
  if (s && s.data) fs.writeFileSync(path.join(OUT, `${name}-${TAG}.png`), Buffer.from(s.data, 'base64'));
  // 先发 Escape 正常关闭原生弹窗，不断开连接
  await pc.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }).catch(() => {});
  await pc.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }).catch(() => {});
  await sleep(600);
  pc.close();
  await waitFor(async () => !(await targets()).some((t) => t.url && t.url.includes('/popup/popup.html')), 3000);
  return m;
}
async function closeTarget(targetId) {
  const b = await browserCdp();
  try { await b.send('Target.closeTarget', { targetId }); } catch (e) {}
  b.close();
}
let drvConn = null;
let cachedExtId = '';
async function drvCdp() {
  if (drvConn) return drvConn;
  cachedExtId = await waitFor(async () => {
    const list = await httpJson(`http://127.0.0.1:${devPort}/json/list`).catch(() => []);
    const sws = list.filter((t) => t.type === 'service_worker' && (t.url || '').includes('/background.js'));
    for (const s of sws) {
      const id = new URL(s.url).host;
      const cand = new CDP(s.webSocketDebuggerUrl);
      try {
        await cand.open();
        const ver = await cand.eval(`chrome.runtime.getManifest().version`);
        cand.close();
        if (ver === '0.3.6') return id;
      } catch (e) { cand.close(); }
    }
    return null;
  }, 20000);
  if (!cachedExtId) throw new Error('找不到扩展 service_worker');
  const r = await fetch(`http://127.0.0.1:${devPort}/json/new?${encodeURIComponent('chrome-extension://' + cachedExtId + '/manifest.json')}`, { method: 'PUT' });
  const t = await r.json();
  drvConn = new CDP(t.webSocketDebuggerUrl);
  await drvConn.open();
  await drvConn.send('Page.enable');
  await drvConn.send('Runtime.enable');
  extraConns.push(drvConn);
  await sleep(800);
  return drvConn;
}
async function getStateFromExt(substr) {
  const d = await drvCdp();
  return d.eval(`(async () => {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find((x) => (x.url || '').includes(${JSON.stringify(substr)}));
    if (!t) return { ok: false, err: 'no tab' };
    try { return await chrome.tabs.sendMessage(t.id, { type: 'ST_GET_STATE' }); } catch (e) { return { ok: false, err: String(e) }; }
  })()`);
}
async function activateDouyin() {
  const d = await drvCdp();
  await d.eval(`(async () => { const ts = await chrome.tabs.query({}); const t = ts.find((x) => (x.url || '').includes('douyin.com')); if (t) { await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); } })()`);
}
async function setCfg(patch) {
  const d = await drvCdp();
  await d.eval(`(async () => {
    const cur = (await chrome.storage.local.get('stConfig')).stConfig || {};
    const patch = ${JSON.stringify(patch)};
    for (const k of Object.keys(patch)) {
      if (patch[k] && typeof patch[k] === 'object') cur[k] = Object.assign({}, cur[k] || {}, patch[k]);
      else cur[k] = patch[k];
    }
    await chrome.storage.local.set({ stConfig: cur });
  })()`);
}

try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 80 && !fs.existsSync(portFile); i++) await sleep(200);
  devPort = Number(fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0]);
  // 给扩展加载时间
  const dyTarget = await waitFor(async () => (await targets()).find((t) => t.type === 'page' && t.url && t.url.includes('douyin.com')), 25000);
  const pc = await connectTarget(dyTarget.targetId);
  await pc.send('Page.enable');
  await pc.send('Runtime.enable');
  await pc.send('Page.bringToFront').catch(() => {});
  await waitFor(() => pc.eval(`document.querySelectorAll('.discover-video-card-item, a[href*="/video/"]').length >= 6`), 20000);
  await sleep(3500);
  out.steps.gridState = await getStateFromExt('douyin.com');
  await activateDouyin();
  await sleep(500);
  // 网格页真实工具栏弹窗
  out.steps.popupGridZh = await openToolbarPopupCapture('headed-popup-zh-grid');

  // 挑一个能命中 1~3 张卡片的中文关键词（排除纯数字/时间码），展示药丸 + 非零隐藏统计
  const kwPick = await pc.eval(`(() => {
    const cs = Array.from(document.querySelectorAll('.discover-video-card-item')).filter((c) => c.getBoundingClientRect().width > 150);
    const texts = cs.map((c) => (c.innerText || '').replace(/\\s+/g, ' '));
    const words = new Set();
    for (const t of texts) {
      for (const m of t.match(/[\\u4e00-\\u9fa5]{2,4}/g) || []) words.add(m);
    }
    for (const w of words) {
      if (/^(的|我们|一个|这个|可以|没有|就是|什么|视频|直播)/.test(w) && w.length <= 2) continue;
      const n = texts.filter((t) => t.includes(w)).length;
      if (n >= 1 && n <= 3) return w;
    }
    return null;
  })()`);
  if (kwPick) {
    await setCfg({ clean: { keywords: kwPick } });
    await sleep(1300);
    await activateDouyin();
    await sleep(300);
    out.steps.popupGridKwZh = await openToolbarPopupCapture('headed-popup-zh-keyword');
    await setCfg({ clean: { keywords: '' } });
    await sleep(800);
  }
  out.steps.kwPick = kwPick;

  await pc.eval(`(() => {
    const cs = Array.from(document.querySelectorAll('.discover-video-card-item')).filter((c) => c.getBoundingClientRect().width > 150);
    const c = cs[Math.min(1, cs.length - 1)];
    const a = c.querySelector('a[href*="/video/"]') || c;
    a.click();
    return true;
  })()`);
  await sleep(6500);
  out.steps.detailState = await getStateFromExt('douyin.com');
  await pc.eval(`(() => { const vs = Array.from(document.querySelectorAll('video')).filter((v) => { const r = v.getBoundingClientRect(); return r.width > 300 && r.height > 200; }); if (vs[0] && vs[0].paused) vs[0].play().catch(() => {}); return vs.length; })()`);
  await sleep(1200);
  // 详情页默认中文弹窗（不带关键词，0 词条态）
  await activateDouyin();
  await sleep(400);
  out.steps.popupDetailZh = await openToolbarPopupCapture('headed-popup-zh-detail');

  // 详情页带 1 个关键词药丸（若网格页未命中则换一个真实中文词）
  await setCfg({ clean: { keywords: kwPick || '的' } });
  await sleep(1400);
  await activateDouyin();
  await sleep(300);
  out.steps.popupDetailKwZh = await openToolbarPopupCapture('headed-popup-detail-keyword');

  // 切英文界面看英文弹窗在真实工具栏弹窗中的高度
  await setCfg({ clean: { keywords: '' }, lang: 'en' });
  await sleep(800);
  await activateDouyin();
  await sleep(300);
  out.steps.popupDetailEn = await openToolbarPopupCapture('headed-popup-en-detail');
  // 恢复中文默认配置
  await setCfg({ lang: 'zh', clean: { keywords: '' } });
} catch (e) {
  out.fatal = String(e && e.stack || e);
} finally {
  for (const c of extraConns) c.close();
  try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
  await sleep(800);
  for (const p of [testExt, profile]) {
    try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch (e) {}
  }
  fs.writeFileSync(path.join(OUT, `headed-popup-verify-${TAG}.json`), JSON.stringify(out, null, 2));
  console.log(JSON.stringify({
    kwPick: out.steps.kwPick,
    grid: out.steps.popupGridZh,
    gridKw: out.steps.popupGridKwZh,
    detail: out.steps.popupDetailZh,
    en: out.steps.popupDetailEn,
    fatal: out.fatal || null,
  }, null, 2));
  process.exit(0);
}
