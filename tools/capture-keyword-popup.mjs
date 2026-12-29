#!/usr/bin/env node
/* 有界面 Edge：自然词关键词药丸弹窗截图 + 真实点击“重扫”按钮验证反馈 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_EXT = path.join(ROOT, 'dist/douyin-cleaner-edge-v0.3.6');
const OUT = path.join(ROOT, 'tests/artifacts');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}
async function httpJson(url) { return (await fetch(url)).json(); }
class CDP {
  constructor(u) { this.u = u; this.i = 0; this.p = new Map(); }
  open() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(this.u);
      this.ws.onopen = () => res();
      this.ws.onerror = () => rej(new Error('ws err'));
      this.ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.id && this.p.has(m.id)) {
          const { r, j } = this.p.get(m.id);
          this.p.delete(m.id);
          m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
        }
      };
    });
  }
  send(method, params = {}) {
    const id = ++this.i;
    return new Promise((r, j) => {
      this.p.set(id, { r, j });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.p.has(id)) { this.p.delete(id); j(new Error('timeout ' + method)); } }, 12000);
    });
  }
  async eval(expression, userGesture = false) {
    const x = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
    if (x.exceptionDetails) throw new Error(JSON.stringify(x.exceptionDetails).slice(0, 300));
    return x.result.value;
  }
  close() { try { this.ws.close(); } catch (e) {} }
}
const stamp = Date.now().toString(36);
const profile = path.join(os.tmpdir(), `st_kwp_prof_${stamp}`);
const testExt = path.join(os.tmpdir(), `st_kwp_ext_${stamp}`);
copyDir(SRC_EXT, testExt);
fs.mkdirSync(profile, { recursive: true });
const edge = (process.env['ProgramFiles(x86)'] || process.env.ProgramFiles) + '\\Microsoft\\Edge\\Application\\msedge.exe';
const proc = spawn(edge, [
  `--user-data-dir=${profile}`, `--load-extension=${testExt}`, `--disable-extensions-except=${testExt}`,
  '--no-first-run', '--no-default-browser-check', '--no-proxy-server', '--disable-blink-features=AutomationControlled',
  '--window-size=1440,900', '--window-position=40,40', '--remote-debugging-port=0', 'https://www.douyin.com/jingxuan',
], { stdio: 'ignore' });

const conns = [];
const out = {};
try {
  const pf = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 80 && !fs.existsSync(pf); i++) await sleep(200);
  const port = Number(fs.readFileSync(pf, 'utf8').split(/\r?\n/)[0]);
  const bwsInfo = await httpJson(`http://127.0.0.1:${port}/json/version`);
  const bws = new CDP(bwsInfo.webSocketDebuggerUrl);
  await bws.open();
  conns.push(bws);
  const allTargets = async () => { await bws.send('Target.setDiscoverTargets', { discover: true }); await sleep(150); return (await bws.send('Target.getTargets')).targetInfos || []; };
  // 等抖音加载
  let dyT = null;
  for (let i = 0; i < 60; i++) { dyT = (await allTargets()).find((t) => t.type === 'page' && t.url && t.url.includes('douyin.com')); if (dyT) break; await sleep(400); }
  const pc = new CDP(`ws://127.0.0.1:${port}/devtools/page/${dyT.targetId}`);
  await pc.open(); await pc.send('Runtime.enable'); conns.push(pc);
  for (let i = 0; i < 40; i++) { const n = await pc.eval(`document.querySelectorAll('.discover-video-card-item').length`).catch(() => 0); if (n >= 10) break; await sleep(400); }
  await sleep(3000);

  // 找 service_worker 拿 extId 并验证后台版本
  const list = await httpJson(`http://127.0.0.1:${port}/json/list`);
  const sw = list.find((t) => t.type === 'service_worker' && (t.url || '').includes('/background.js'));
  const extId = new URL(sw.url).host;
  const nr = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`chrome-extension://${extId}/manifest.json`)}`, { method: 'PUT' });
  const nt = await nr.json();
  const dc = new CDP(nt.webSocketDebuggerUrl);
  await dc.open(); await dc.send('Runtime.enable'); conns.push(dc);
  await sleep(600);

  // 挑自然词
  const candidates = ['游戏', '美食', '日常', '搞笑', '影视', '音乐', '旅行', '教程', '好物', '穿搭', '萌宠', '舞蹈'];
  const kw = await pc.eval(`(() => {
    const cs = Array.from(document.querySelectorAll('.discover-video-card-item')).filter((c) => c.getBoundingClientRect().width > 150);
    const texts = cs.map((c) => (c.innerText || ''));
    const cand = ${JSON.stringify(candidates)};
    for (const w of cand) { const n = texts.filter((t) => t.includes(w)).length; if (n >= 1 && n <= 6) return w; }
    for (const w of cand) { if (texts.some((t) => t.includes(w))) return w; }
    return null;
  })()`);
  out.kw = kw;
  if (kw) {
    await dc.eval(`(async () => { const cur = (await chrome.storage.local.get('stConfig')).stConfig || {}; cur.clean = Object.assign({}, cur.clean, { keywords: ${JSON.stringify(kw)} }); await chrome.storage.local.set({ stConfig: cur }); })()`);
  }
  await sleep(1300);
  // 激活抖音标签
  await dc.eval(`(async () => { const ts = await chrome.tabs.query({}); const t = ts.find((x) => (x.url || '').includes('douyin.com')); await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); })()`);
  await sleep(600);
  const openRes = await dc.eval(`chrome.action.openPopup().then(() => 'ok', (e) => String(e))`, true);
  out.openRes = openRes;
  let popT = null;
  for (let i = 0; i < 25; i++) { popT = (await allTargets()).find((t) => t.type === 'page' && t.url && t.url.includes('/popup/popup.html')); if (popT) break; await sleep(300); }
  if (popT) {
    const popC = new CDP(`ws://127.0.0.1:${port}/devtools/page/${popT.targetId}`);
    await popC.open(); await popC.send('Runtime.enable'); conns.push(popC);
    for (let i = 0; i < 25; i++) { const ok = await popC.eval(`document.getElementById('siteText').textContent !== '读取当前页面…' && !document.getElementById('statClean').textContent.includes('—')`).catch(() => false); if (ok) break; await sleep(300); }
    await sleep(500);
    // 点一次“重扫”按钮，验证 ✓ 已扫 反馈
    await popC.eval(`document.getElementById('rescanBtn').click(); true`, true);
    await sleep(500);
    out.rescanAfterClick = await popC.eval(`({ label: document.getElementById('rescanBtn').textContent, disabled: document.getElementById('rescanBtn').disabled })`);
    // 等按钮恢复“重扫”后截干净的图
    await sleep(1400);
    await popC.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }).catch(() => {});
    await sleep(600);
    out.popupFinal = await popC.eval(`(() => {
      const sws = Array.from(document.querySelectorAll('.row[data-path] .switch'));
      const main = document.querySelector('.main'); const mr = main.getBoundingClientRect();
      return {
        innerW: window.innerWidth, innerH: window.innerHeight,
        siteText: document.getElementById('siteText').textContent,
        pageStats: document.getElementById('pageStats').textContent,
        statClean: document.getElementById('statClean').textContent,
        rescanLabel: document.getElementById('rescanBtn').textContent,
        chips: Array.from(document.querySelectorAll('#keywordChips .chip-text')).map((e) => e.textContent),
        visibleInMain: sws.filter((s) => { const r = s.getBoundingClientRect(); return r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1; }).length,
        mainScrollable: main.scrollHeight > main.clientHeight + 1,
        footerBottom: Math.round(document.querySelector('.footer').getBoundingClientRect().bottom),
      };
    })()`);
    const s = await popC.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, 'headed-popup-zh-keyword-v0.3.6.png'), Buffer.from(s.data, 'base64'));
    await popC.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => {});
    await popC.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => {});
  }
  fs.writeFileSync(path.join(OUT, 'headed-keyword-popup-check.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
} catch (e) {
  console.error('ERR', e);
} finally {
  for (const c of conns) c.close();
  try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
  await sleep(700);
  for (const p of [testExt, profile]) { try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }); } catch (e) {} }
  process.exit(0);
}
