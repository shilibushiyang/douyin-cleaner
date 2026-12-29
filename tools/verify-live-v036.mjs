#!/usr/bin/env node
/*
 * v0.3.6 真实站点端到端验收（独立全新临时 profile，绝不动用户默认浏览器）
 * 用法：
 *   node tools/verify-live-v036.mjs --mode douyin
 *   node tools/verify-live-v036.mjs --mode tiktok
 * 说明：抖音直连（--no-proxy-server），TikTok 显式走 http://127.0.0.1:7890；统一使用正常非 Headless UA。
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argVal = (k, d) => {
  const i = process.argv.indexOf(k);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d;
};
const EXT_SRC = argVal('--ext', path.join(ROOT, 'dist', 'douyin-cleaner-edge-v0.3.6'));
const MODE = argVal('--mode', 'douyin');
const TAG = argVal('--tag', 'v0.3.6');
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.4402.78';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = path.join(ROOT, 'tests', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });

function copyDirSync(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDirSync(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}
async function httpJson(url, method = 'GET') {
  const r = await fetch(url, { method });
  const t = await r.text();
  try { return JSON.parse(t); } catch (e) { return t; }
}
async function waitFor(fn, ms = 20000, gap = 300) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {}
    await sleep(gap);
  }
  return null;
}

class CDP {
  constructor(ws) {
    this.ws = new WebSocket(ws);
    this.id = 0;
    this.p = new Map();
  }
  async open() {
    await new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = rej;
    });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (!m.id) return;
      const h = this.p.get(m.id);
      if (!h) return;
      this.p.delete(m.id);
      m.error ? h.reject(new Error(m.error.message)) : h.resolve(m.result);
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.p.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  close() {
    try { this.ws.close(); } catch (e) {}
  }
}

const stamp = Date.now();
const testExt = path.join(os.tmpdir(), `st_verify_ext_${MODE}_${stamp}`);
copyDirSync(EXT_SRC, testExt);
const profile = path.join(os.tmpdir(), `st_verify_prof_${MODE}_${stamp}`);
const netArgs = MODE === 'tiktok' ? ['--proxy-server=http://127.0.0.1:7890'] : ['--no-proxy-server'];

const proc = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-blink-features=AutomationControlled',
  '--disable-features=DisableLoadExtensionCommandLineSwitch',
  `--user-data-dir=${profile}`,
  `--disable-extensions-except=${testExt}`,
  `--load-extension=${testExt}`,
  `--user-agent=${UA}`,
  '--remote-debugging-port=0', '--window-size=1440,960', '--lang=zh-CN',
  '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ...netArgs,
  'about:blank',
], { stdio: 'ignore' });

const out = { mode: MODE, tag: TAG, extSrc: EXT_SRC, steps: {} };
const outFile = path.join(OUT, `verify-live-${MODE}-${TAG}.json`);
const save = () => { try { fs.writeFileSync(outFile, JSON.stringify(out, null, 2)); } catch (e) {} };

let devPort = 0;
let extId = '';
let drv = null; // 扩展上下文驱动页（chrome-extension://<id>/manifest.json），常驻不休眠，可直接用 chrome.tabs/storage/action
const extraCdp = [];
const drvCdp = () => {
  if (drv) return Promise.resolve(drv);
  return (async () => {
    // 先通过 service_worker 找扩展 ID
    const findId = await waitFor(async () => {
      const list = await httpJson(`http://127.0.0.1:${devPort}/json/list`).catch(() => []);
      const sws = list.filter((t) => t.type === 'service_worker' && (t.url || '').includes('/background.js'));
      for (const s of sws) {
        const id = new URL(s.url).host;
        const cand = new CDP(s.webSocketDebuggerUrl);
        try {
          await cand.open();
          const ver = await cand.eval(`chrome.runtime.getManifest().version`);
          cand.close();
          if (ver === JSON.parse(fs.readFileSync(path.join(EXT_SRC, 'manifest.json'), 'utf8')).version) return id;
        } catch (e) {
          cand.close();
        }
      }
      return null;
    }, 25000);
    if (!findId) throw new Error('找不到扩展 service_worker');
    extId = findId;
    const t = await httpJson(`http://127.0.0.1:${devPort}/json/new?${encodeURIComponent('chrome-extension://' + extId + '/manifest.json')}`, 'PUT');
    drv = new CDP(t.webSocketDebuggerUrl);
    await drv.open();
    await drv.send('Runtime.enable');
    extraCdp.push(drv);
    await sleep(600);
    return drv;
  })();
};

async function pageCdp(urlPrefix, createUrl) {
  if (createUrl) {
    await (await drvCdp()).eval(`chrome.tabs.create({ url: ${JSON.stringify(createUrl)} }).then(t => t.id)`);
  }
  return waitFor(async () => {
    const list = await httpJson(`http://127.0.0.1:${devPort}/json/list`).catch(() => []);
    const t = list.find((x) => x.type === 'page' && (x.url || '').startsWith(urlPrefix));
    if (!t) return null;
    const c = new CDP(t.webSocketDebuggerUrl);
    try {
      await c.open();
      await c.send('Page.enable');
      await c.send('Runtime.enable');
      extraCdp.push(c);
      return c;
    } catch (e) {
      c.close();
      return null;
    }
  }, 20000);
}

async function getStateFromExt(urlSubstr) {
  const d = await drvCdp();
  return d.eval(`(async () => {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find((x) => (x.url || '').includes(${JSON.stringify(urlSubstr)}));
    if (!t) return { ok: false, err: 'tab not found' };
    try { return await chrome.tabs.sendMessage(t.id, { type: 'ST_GET_STATE' }); }
    catch (e) { return { ok: false, err: String(e) }; }
  })()`);
}
async function setCfgFromExt(patch) {
  const d = await drvCdp();
  return d.eval(`(async () => {
    const key = 'stConfig';
    const cur = ((await chrome.storage.local.get(key))[key]) || {};
    const next = JSON.parse(JSON.stringify(cur));
    const patch = ${JSON.stringify(patch)};
    for (const k of Object.keys(patch)) {
      const v = patch[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) next[k] = Object.assign({}, next[k] || {}, v);
      else next[k] = v;
    }
    await chrome.storage.local.set({ [key]: next });
    return next;
  })()`);
}
async function activateUrl(urlSubstr) {
  const d = await drvCdp();
  return d.eval(`(async () => {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find((x) => (x.url || '').includes(${JSON.stringify(urlSubstr)}));
    if (!t) return false;
    await chrome.tabs.update(t.id, { active: true });
    return true;
  })()`);
}
async function shot(c, name) {
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 3, y: 3 }).catch(() => {});
  await sleep(120);
  const s = await c.send('Page.captureScreenshot', { format: 'png' });
  if (s && s.data) fs.writeFileSync(path.join(OUT, `${name}-${TAG}.png`), Buffer.from(s.data, 'base64'));
}

async function browserTargets() {
  const ver = await httpJson(`http://127.0.0.1:${devPort}/json/version`);
  const bws = new CDP(ver.webSocketDebuggerUrl);
  await bws.open();
  try {
    await bws.send('Target.setDiscoverTargets', { discover: true });
    await sleep(300);
    const res = await bws.send('Target.getTargets');
    return res.targetInfos || [];
  } finally {
    bws.close();
  }
}
async function closeTargetById(targetId) {
  const ver = await httpJson(`http://127.0.0.1:${devPort}/json/version`);
  const bws = new CDP(ver.webSocketDebuggerUrl);
  try {
    await bws.open();
    await bws.send('Target.closeTarget', { targetId });
  } catch (e) {}
  bws.close();
}
async function captureToolbarPopup(name, viewportH = 600) {
  const d = await drvCdp();
  const openRes = await d.eval(`(async () => {
    try { await chrome.action.openPopup(); return { ok: true }; }
    catch (e) { return { ok: false, err: String(e) }; }
  })()`);
  out.steps.popupOpen = openRes;
  let popupCdp = null;
  let foundId = '';
  if (openRes.ok) {
    const targetInfo = await waitFor(async () => {
      const infos = await browserTargets().catch(() => []);
      return infos.find((t) => t.url && t.url.includes('/popup/popup.html'));
    }, 8000);
    if (targetInfo) {
      foundId = targetInfo.targetId;
      popupCdp = new CDP(`ws://127.0.0.1:${devPort}/devtools/page/${targetInfo.targetId}`);
      try {
        await popupCdp.open();
      } catch (e) {
        popupCdp = null;
      }
    }
  }
  out.steps.popupTargetFound = Boolean(popupCdp);
  if (popupCdp) {
    await popupCdp.send('Page.enable');
    await popupCdp.send('Runtime.enable');
    await sleep(1200);
    // 先测内容自然高度（max-height 600 内 .main 的完整 scrollHeight + 固定头尾）
    const natural = await popupCdp.eval(`(() => {
      const app = document.getElementById('app');
      let h = 0;
      for (const ch of app.children) {
        if (ch.classList.contains('main')) h += ch.scrollHeight;
        else if (!ch.hidden && getComputedStyle(ch).display !== 'none') h += ch.getBoundingClientRect().height;
      }
      return Math.min(600, Math.ceil(h));
    })()`);
    const targetH = Math.max(480, Math.min(600, natural));
    // 用浏览器级 CDP 把原生弹窗窗口本身调到目标高度，再设置视口一致，避免 514px 初始窗口裁切与 captureBeyondViewport 重影
    try {
      const ver = await httpJson(`http://127.0.0.1:${devPort}/json/version`);
      const bws = new CDP(ver.webSocketDebuggerUrl);
      await bws.open();
      const w = await bws.send('Browser.getWindowForTarget', { targetId: foundId });
      if (w && w.windowId) {
        await bws.send('Browser.setWindowBounds', { windowId: w.windowId, bounds: { windowState: 'normal', left: 60, top: 30, width: 384, height: targetH } });
      }
      bws.close();
    } catch (e) { out.steps.resizeWinErr = String(e && e.message || e); }
    await sleep(300);
    await popupCdp.send('Emulation.setDeviceMetricsOverride', { width: 384, height: targetH, deviceScaleFactor: 1, mobile: false }).catch(() => {});
    await sleep(300);
    await popupCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }).catch(() => {});
    await sleep(650);
    const info = await popupCdp.eval(`(() => {
      const sws = Array.from(document.querySelectorAll('.row[data-path] .switch'));
      const main = document.querySelector('.main');
      const mr = main.getBoundingClientRect();
      const footer = document.querySelector('.footer').getBoundingClientRect();
      return {
        innerH: window.innerHeight,
        siteText: document.getElementById('siteText').textContent,
        pageStats: document.getElementById('pageStats').textContent,
        statClean: document.getElementById('statClean').textContent,
        statReleased: document.getElementById('statReleased').textContent,
        statPaused: document.getElementById('statPaused').textContent,
        switches: sws.length,
        docH: document.documentElement.scrollHeight,
        mainClientH: Math.round(mr.height),
        mainScrollH: main.scrollHeight,
        mainScrollable: main.scrollHeight > main.clientHeight + 1,
        visibleInMain: sws.filter((s) => { const r = s.getBoundingClientRect(); return r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1; }).length,
        lastSwitchBottom: Math.round(sws[sws.length - 1].getBoundingClientRect().bottom),
        footerBottom: Math.round(footer.bottom),
      };
    })()`);
    out.steps.toolbarPopupInfo = info;
    const h = targetH;
    const s = await popupCdp.send('Page.captureScreenshot', { format: 'png' });
    if (s && s.data) fs.writeFileSync(path.join(OUT, `${name}-${TAG}.png`), Buffer.from(s.data, 'base64'));
    popupCdp.close();
    if (foundId) await closeTargetById(foundId);
  }
}

try {
  devPort = await waitFor(() => {
    const f = path.join(profile, 'DevToolsActivePort');
    if (!fs.existsSync(f)) return null;
    const l = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/);
    return l[0] ? Number(l[0]) : null;
  });
  if (!devPort) throw new Error('未拿到 DevTools 端口');
  await drvCdp();
  out.extId = extId;

  if (MODE === 'douyin') {
    const dy = await pageCdp('https://www.douyin.com/jingxuan', 'https://www.douyin.com/jingxuan');
    await activateUrl('douyin.com/jingxuan');
    await sleep(9000);

    out.steps.initialState = await getStateFromExt('douyin.com/jingxuan');
    out.steps.jingxuanDom = await dy.eval(`(() => {
      const htmlCls = document.documentElement.className;
      const promoNodes = Array.from(document.querySelectorAll('[data-st-promo]')).map((el) => ({ tag: el.tagName, text: (el.innerText || '').trim().slice(0, 30), disp: getComputedStyle(el).display }));
      const dlLinks = Array.from(document.querySelectorAll('a[href*="download"], a[download]')).slice(0, 12).map((a) => {
        const r = a.getBoundingClientRect();
        return { text: (a.innerText || '').trim().slice(0, 24), href: (a.getAttribute('href') || '').slice(0, 55), hasDl: a.hasAttribute('download'), disp: getComputedStyle(a).display, w: Math.round(r.width), h: Math.round(r.height), promoAnc: !!a.closest('[data-st-promo]') };
      });
      const dotNodes = Array.from(document.querySelectorAll('[data-st-dot]')).map((el) => ({ tag: el.tagName, disp: getComputedStyle(el).display }));
      const semiDots = Array.from(document.querySelectorAll('.semi-badge-dot')).map((el) => ({ disp: getComputedStyle(el).display, w: Math.round(el.getBoundingClientRect().width), nav: !!el.closest('[data-e2e="douyin-navigation"], nav, header') }));
      return { htmlCls, promoNodes, dlLinks, dotNodes, semiDots, cards: document.querySelectorAll('.discover-video-card-item').length };
    })()`);
    await shot(dy, 'verify-dy-jingxuan-clean');

    // 开关真实生效验证：关下载净化 → 下载入口恢复显示；再开启 → 再隐藏
    await setCfgFromExt({ clean: { downloadPrompts: false } });
    await sleep(1000);
    out.steps.downloadToggleOff = await dy.eval(`Array.from(document.querySelectorAll('a[href*="/downloadpage/pc"]')).map((a) => { const r = a.getBoundingClientRect(); return { disp: getComputedStyle(a).display, w: Math.round(r.width), h: Math.round(r.height) }; })`);
    await setCfgFromExt({ clean: { downloadPrompts: true } });
    await sleep(1000);
    out.steps.downloadToggleOn = await dy.eval(`Array.from(document.querySelectorAll('a[href*="/downloadpage/pc"]')).map((a) => { const r = a.getBoundingClientRect(); return { disp: getComputedStyle(a).display, w: Math.round(r.width), h: Math.round(r.height) }; })`);

    // 视频开关在网格页给出可见反馈 toast（解释网格页与详情页差异）
    await setCfgFromExt({ video: { pauseOffscreen: false } });
    await sleep(500);
    out.steps.gridVideoToggleToast = await dy.eval(`(() => { const t = document.querySelector('#st-toast'); const txt = document.querySelector('#st-toast .st-toast-text'); return { text: txt ? txt.textContent : '', opacity: t ? getComputedStyle(t).opacity : '', display: t ? getComputedStyle(t).display : '' }; })()`);
    await shot(dy, 'verify-dy-grid-toast');
    await setCfgFromExt({ video: { pauseOffscreen: true } });

    // 真实关键词屏蔽：从卡片文案挑一个词测试隐藏→清空恢复
    const kwPick = await dy.eval(`(() => {
      const cards = Array.from(document.querySelectorAll('.discover-video-card-item')).slice(0, 8);
      const texts = cards.map((c) => (c.innerText || '').replace(/\\s+/g, ' ').trim());
      const stop = /^(抖音|精选|推荐|关注|朋友|我的|直播|客户端)$/;
      for (let i = 0; i < texts.length; i++) {
        const lines = (cards[i].innerText || '').split('\\n').map((s) => s.trim()).filter((s) => s.length >= 2 && s.length <= 4 && !/^\\d/.test(s) && !stop.test(s) && !/赞|评论|分享/.test(s));
        for (const w of lines) {
          const hit = texts.filter((t) => t.includes(w)).length;
          if (hit >= 1 && hit <= 4) return w;
        }
      }
      return null;
    })()`);
    out.steps.kwPick = kwPick;
    if (kwPick) {
      await setCfgFromExt({ clean: { keywords: kwPick } });
      await sleep(1200);
      out.steps.kwApplied = await dy.eval(`({ hiddenKw: document.querySelectorAll('[data-st-hidden="keyword"]').length, visibleHits: Array.from(document.querySelectorAll('.discover-video-card-item')).filter((c) => !c.hasAttribute('data-st-hidden') && (c.innerText || '').includes(${JSON.stringify(kwPick)})).length })`);
      out.steps.kwToast = await dy.eval(`(() => { const t = document.querySelector('#st-toast .st-toast-text'); return t ? t.textContent : ''; })()`);
      await setCfgFromExt({ clean: { keywords: '' } });
      await sleep(1000);
      out.steps.kwCleared = await dy.eval(`document.querySelectorAll('[data-st-hidden="keyword"]').length`);
    }

    // 禁悬停预览验证：开启后悬停第 2 张卡片，预览视频应被暂停；关闭后正常
    const hoverCheck = async () => dy.eval(`Array.from(document.querySelectorAll('.discover-video-card-item video')).map((v) => { const r = v.getBoundingClientRect(); return { w: Math.round(r.width), paused: v.paused, hoverPaused: v.getAttribute('data-st-hover-paused') === '1' }; }).filter((x) => x.w > 100)`);
    const cardPt = await dy.eval(`(() => { const c = document.querySelectorAll('.discover-video-card-item')[1] || document.querySelector('.discover-video-card-item'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(100, r.height / 3) }; })()`);
    await setCfgFromExt({ video: { noHoverPreview: true } });
    await sleep(400);
    if (cardPt) {
      await dy.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cardPt.x, y: cardPt.y });
      await sleep(2200);
    }
    out.steps.hoverWithGuardOn = await hoverCheck();
    await dy.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 450 }).catch(() => {});
    await setCfgFromExt({ video: { noHoverPreview: false } });
    await sleep(300);
    if (cardPt) {
      await dy.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cardPt.x, y: cardPt.y });
      await sleep(2200);
    }
    out.steps.hoverWithGuardOff = await hoverCheck();
    await dy.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 450 }).catch(() => {});
    await sleep(500);

    // 点开卡片进入详情：主播放器播放 + 新手引导自动关闭
    const firstPt = await dy.eval(`(() => { const c = document.querySelector('.discover-video-card-item'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(100, r.height / 3) }; })()`);
    if (firstPt) {
      await dy.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: firstPt.x, y: firstPt.y, button: 'left', clickCount: 1 });
      await sleep(80);
      await dy.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: firstPt.x, y: firstPt.y, button: 'left', clickCount: 1 });
    }
    await sleep(6500);
    await dy.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 300 }).catch(() => {});
    await sleep(600);

    out.steps.detailState = await getStateFromExt('modal_id=');
    out.steps.detailDom = await dy.eval(`(() => {
      const vids = Array.from(document.querySelectorAll('video')).map((v) => { const r = v.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), paused: v.paused, t: +v.currentTime.toFixed(2), hoverPaused: v.getAttribute('data-st-hover-paused') === '1' }; });
      const guides = Array.from(document.querySelectorAll('div')).filter((d) => { const s = getComputedStyle(d); return s.position === 'fixed' && Number(s.zIndex) >= 900 && (d.innerText || '').includes('我知道了'); }).map((d) => ({ z: getComputedStyle(d).zIndex, disp: getComputedStyle(d).display, text: (d.innerText || '').slice(0, 80) }));
      const iKnowBtns = Array.from(document.querySelectorAll('button')).filter((b) => (b.textContent || '').trim() === '我知道了').map((b) => ({ vis: b.getBoundingClientRect().width > 0, disp: getComputedStyle(b).display }));
      return { href: location.href, vis: document.visibilityState, vids, guidesLeft: guides, iKnowBtns };
    })()`);
    await shot(dy, 'verify-dy-detail');

    // 真实工具栏弹窗截图（若 openPopup 被自动化策略拦截则记录原因）
    await captureToolbarPopup('verify-popup-toolbar-zh');

    // 切标签暂停真实验证（开启默认配置，先等主视频在播，新标签后台打开避免提前切走）
    await activateUrl('douyin.com');
    const mainVidInfo = () => dy.eval(`(() => {
      const vids = Array.from(document.querySelectorAll('video')).filter((v) => { const r = v.getBoundingClientRect(); return r.width > 200 && r.height > 150; });
      const v = vids.find((x) => !x.paused) || vids[0];
      return v ? { count: vids.length, paused: v.paused, t: +v.currentTime.toFixed(2), srcType: (v.currentSrc || v.src || '').split(':')[0] } : { count: 0 };
    })()`);
    await waitFor(async () => { const s = await mainVidInfo(); return s.count > 0 && !s.paused ? s : null; }, 10000, 300);
    out.steps.beforeSwitchTab = await mainVidInfo();
    const otherId = await (await drvCdp()).eval(`chrome.tabs.create({ url: 'about:blank', active: false }).then(t => t.id)`);
    await (await drvCdp()).eval(`chrome.tabs.update(${otherId}, { active: true })`);
    await sleep(2600);
    out.steps.afterSwitchAway = await mainVidInfo();
    await sleep(800);
    out.steps.afterSwitchAway2 = await mainVidInfo();
    await activateUrl('douyin.com');
    await sleep(2600);
    out.steps.afterSwitchBack = await mainVidInfo();

    // 关掉切标签暂停后再切走，验证开关确实控制行为（若站点自己也暂停则如实记录）
    await setCfgFromExt({ video: { pauseWhenHidden: false, pauseOffscreen: false, releaseBuffer: false } });
    await sleep(700);
    await (await drvCdp()).eval(`chrome.tabs.update(${otherId}, { active: true })`);
    await sleep(2400);
    out.steps.afterSwitchAwayWithSwitchOff = await mainVidInfo();
    await activateUrl('douyin.com');
    await sleep(2000);
    await setCfgFromExt({ video: { pauseWhenHidden: true, pauseOffscreen: true, releaseBuffer: true, autoResume: true } });

    // 再截一张真实工具栏弹窗（带 1 个命中关键词药丸与非零统计数字，验证加 1 行药丸仍 <=600px）
    const popKw = kwPick || '抖音';
    await setCfgFromExt({ clean: { keywords: popKw } });
    await sleep(1500);
    await captureToolbarPopup('verify-popup-toolbar-detail');
    await setCfgFromExt({ clean: { keywords: '' } });
    await sleep(600);

    // 英文界面弹窗单独渲染验证（打开 popup 独立页切 EN，不影响 activeTab 判断也可验文案宽度）
    const pt = await httpJson(`http://127.0.0.1:${devPort}/json/new?${encodeURIComponent('chrome-extension://' + extId + '/popup/popup.html')}`, 'PUT');
    const pc = new CDP(pt.webSocketDebuggerUrl);
    await pc.open(); await pc.send('Page.enable'); await pc.send('Runtime.enable');
    await sleep(700);
    await pc.eval(`document.getElementById('langToggle').click(); true`);
    await sleep(300);
    await pc.send('Emulation.setDeviceMetricsOverride', { width: 384, height: 600, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await pc.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }).catch(() => {});
    out.steps.enPopupFit = await pc.eval(`(() => {
      const main = document.querySelector('.main');
      const mr = main.getBoundingClientRect();
      const sws = Array.from(document.querySelectorAll('.row[data-path] .switch'));
      return { lang: document.documentElement.lang, docH: document.documentElement.scrollHeight, switches: sws.length, cleanTitle: document.getElementById('cleanTitle').textContent, mainClientH: Math.round(mr.height), mainScrollH: main.scrollHeight, visibleInMain: sws.filter((s) => { const r = s.getBoundingClientRect(); return r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1; }).length, lastSwitchBottom: Math.round(sws[sws.length - 1].getBoundingClientRect().bottom) };
    })()`);
    const sp = await pc.send('Page.captureScreenshot', { format: 'png' });
    if (sp && sp.data) fs.writeFileSync(path.join(OUT, `verify-popup-en-${TAG}.png`), Buffer.from(sp.data, 'base64'));
    pc.close();
  } else {
    // TikTok 探索页 + 真实关键词屏蔽 + 开关提示
    const tt = await pageCdp('https://www.tiktok.com/explore', 'https://www.tiktok.com/explore');
    await activateUrl('tiktok.com/explore');
    await sleep(10000);
    await tt.eval(`window.scrollTo(0, 700); true`);
    await sleep(3000);
    await tt.eval(`window.scrollTo(0, 300); true`);
    await waitFor(() => tt.eval(`document.querySelectorAll('[data-e2e="explore-item"], [data-e2e^="explore-hero-card-"]').length >= 3`), 20000, 400);
    await sleep(1500);
    out.steps.ttState = await getStateFromExt('tiktok.com/explore');
    out.steps.ttDom = await tt.eval(`(() => {
      const getApp = document.querySelector('[data-e2e="side-nav-utilities-get-app"]');
      const r = getApp ? getApp.getBoundingClientRect() : null;
      const login = Array.from(document.querySelectorAll('#login-modal, [data-e2e="login-modal"]')).map((el) => ({ disp: getComputedStyle(el).display, w: Math.round(el.getBoundingClientRect().width) }));
      const texts = Array.from(document.querySelectorAll('[data-e2e="explore-card-desc-text"], [data-e2e="desc-span-0"], [data-e2e="explore-item"]')).slice(0, 12).map((el) => (el.innerText || '').trim()).filter(Boolean).slice(0, 8);
      return { href: location.href, htmlCls: document.documentElement.className, getApp: getApp ? { disp: getComputedStyle(getApp).display, w: Math.round(r.width), h: Math.round(r.height) } : 'absent', loginModals: login, exploreItems: document.querySelectorAll('[data-e2e="explore-item"]').length, sampleTexts: texts };
    })()`);
    await shot(tt, 'verify-tt-explore-clean');

    // 挑一个真实关键词测试屏蔽→恢复
    const pick = await tt.eval(`(() => {
      const cards = Array.from(document.querySelectorAll('[data-e2e="explore-item"], [data-e2e^="explore-hero-card-"]')).filter((c) => c.getBoundingClientRect().width > 100).slice(0, 15);
      const texts = cards.map((c) => (c.innerText || '') + ' ' + Array.from(c.querySelectorAll('[aria-label]')).map((e) => e.getAttribute('aria-label') || '').join(' '));
      const words = new Set();
      for (const t of texts) for (const m of t.match(/[A-Za-z]{4,10}/g) || []) words.add(m.toLowerCase());
      for (const w of words) {
        const n = texts.filter((t) => t.toLowerCase().includes(w)).length;
        if (n >= 1 && n <= 4) return w;
      }
      return null;
    })()`);
    out.steps.ttKwPick = pick;
    if (pick) {
      await setCfgFromExt({ clean: { keywords: pick } });
      await sleep(1500);
      out.steps.ttKwApplied = await tt.eval(`({ hiddenKw: document.querySelectorAll('[data-st-hidden="keyword"]').length, st: (window.__stKwState = Array.from(document.querySelectorAll('[data-st-hidden="keyword"]')).length), toast: (document.querySelector('#st-toast .st-toast-text') || {}).textContent || '' })`);
      await shot(tt, 'verify-tt-kw-hit');
      await setCfgFromExt({ clean: { keywords: '' } });
      await sleep(1200);
      out.steps.ttKwCleared = await tt.eval(`document.querySelectorAll('[data-st-hidden="keyword"]').length`);
    }
    await setCfgFromExt({ clean: { downloadPrompts: true } });
    await sleep(800);
    await tt.eval(`window.scrollTo(0, 0); true`);
    await sleep(800);
    await shot(tt, 'verify-tt-explore-final');
  }
} catch (err) {
  out.fatalError = String(err && err.stack || err);
} finally {
  save();
  for (const c of extraCdp) c.close();
  try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
  await sleep(600);
  for (const p of [testExt, profile]) {
    try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 }); } catch (e) {}
  }
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
  process.exit(0);
}
