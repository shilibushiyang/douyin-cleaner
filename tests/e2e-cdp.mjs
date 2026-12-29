#!/usr/bin/env node
/*
 * 刷停 · 抖音网页净化（非官方）— 无头 Edge 端到端验证
 *
 * 完全离线：本地 HTTP 夹具（127.0.0.1）+ 一份改写了 matches 的测试扩展副本。
 * 运行：node tests/e2e-cdp.mjs
 *
 * 覆盖：
 *   - 净化：下载提示 / 登录弹窗隐藏、登录关闭按钮只点一次、广告/直播角标卡片隐藏、正常卡片与标题不误伤
 *   - 关键词：大小写不敏感、即时生效与清除
 *   - 视频：离屏释放缓冲（src / source 两种）、回到视口恢复进度并续播、blob 只暂停不释放
 *   - 配置热更新：总开关、关离屏暂停、关自动恢复、关释放缓冲、切后台暂停
 *   - 弹窗：版本号与声明、11 个开关、600px 一屏可见、总开关、开关写回 storage、关键词计数、v0.3.6 新功能
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFixtureServer } from './fixtures/server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const EXT = path.join(ROOT, 'extension');
const VERSION = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version;
const OUT = path.join(__dirname, 'artifacts');
fs.mkdirSync(OUT, { recursive: true });

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passCount = 0;
let failCount = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) {
    passCount += 1;
    console.log('  PASS', name, detail !== undefined ? '→ ' + JSON.stringify(detail) : '');
  } else {
    failCount += 1;
    failures.push({ name, detail });
    console.log('  FAIL', name, detail !== undefined ? '→ ' + JSON.stringify(detail) : '');
  }
}
function section(title) {
  console.log('\n== ' + title + ' ==');
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

async function httpJson(url, method = 'GET') {
  const res = await fetch(url, { method });
  return res.json();
}

async function waitFor(fn, timeoutMs = 8000, interval = 150) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    try {
      last = await fn();
      if (last) return last;
    } catch (err) {
      last = err && err.message ? err.message : String(err);
    }
    await sleep(interval);
  }
  return null;
}

class CDP {
  constructor(wsUrl, label) {
    this.ws = new WebSocket(wsUrl);
    this.label = label;
    this.id = 0;
    this.pending = new Map();
    this.consoleLogs = [];
    this.closed = false;
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('ws error ' + this.label));
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        this.consoleLogs.push(msg.params.type + ': ' + text);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleLogs.push('EXCEPTION: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || ''));
      }
    };
    this.ws.onclose = () => {
      this.closed = true;
      for (const p of this.pending.values()) p.reject(new Error('CDP closed: ' + this.label));
      this.pending.clear();
    };
  }
  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('CDP closed: ' + this.label));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error('evaluate failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result.value;
  }
  async screenshot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }
  close() {
    try { this.ws.close(); } catch (err) { /* ignore */ }
  }
}

/** 测试副本：把内容脚本注入范围扩到 http://127.0.0.1/*，并允许扩展读取该源标签页 URL */
function makeManifestTestCopy() {
  const testDir = path.join(os.tmpdir(), 'st_e2e_ext_' + Date.now());
  copyDir(EXT, testDir);
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  manifest.content_scripts[0].matches = ['http://127.0.0.1/*', 'https://www.douyin.com/*', 'https://www.tiktok.com/*'];
  manifest.host_permissions = ['https://www.douyin.com/*', 'https://www.tiktok.com/*', 'http://127.0.0.1/*'];
  fs.writeFileSync(path.join(testDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return testDir;
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  check('生产 manifest 权限仅 storage，站点限定 www.douyin.com 与 www.tiktok.com', JSON.stringify(manifest.permissions) === JSON.stringify(['storage']) && JSON.stringify(manifest.host_permissions) === JSON.stringify(['https://www.douyin.com/*', 'https://www.tiktok.com/*']), manifest.permissions);
  check('生产 manifest 不申请 tabs / webRequest 等额外权限', !manifest.permissions.includes('tabs') && !manifest.permissions.includes('webRequest'));

  const server = await startFixtureServer();
  const port = server.port;
  const base = `http://127.0.0.1:${port}`;
  const TEST_EXT = makeManifestTestCopy();
  const profile = path.join(os.tmpdir(), 'st_e2e_profile_' + Date.now());
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-features=DisableLoadExtensionCommandLineSwitch',
    `--user-data-dir=${profile}`,
    `--disable-extensions-except=${TEST_EXT}`,
    `--load-extension=${TEST_EXT}`,
    '--remote-debugging-port=0',
    '--no-proxy-server',
    '--window-size=1300,1000',
    '--lang=zh-CN',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    'about:blank',
  ], { stdio: 'ignore' });

  let page = null;
  let popup = null;
  let devPort = 0;
  let extId = '';

  try {
    const activePortFile = path.join(profile, 'DevToolsActivePort');
    const activePort = await waitFor(() => {
      if (fs.existsSync(activePortFile)) {
        const lines = fs.readFileSync(activePortFile, 'utf8').trim().split(/\r?\n/);
        if (lines[0] && Number(lines[0])) return Number(lines[0]);
      }
      return null;
    }, 20000, 200);
    if (!activePort) throw new Error('Edge DevToolsActivePort 未生成');
    devPort = activePort;
    const ver = await waitFor(async () => {
      const v = await httpJson(`http://127.0.0.1:${devPort}/json/version`);
      return v && v.webSocketDebuggerUrl ? v : null;
    }, 10000, 200);
    if (!ver) throw new Error('Edge DevTools 不可达');

    const newTarget = (url) => httpJson(`http://127.0.0.1:${devPort}/json/new?${encodeURIComponent(url)}`, 'PUT');

    // 1) 找到扩展：浏览器里可能同时有自带扩展 target，逐个打开 popup 按版本号与页面结构确认
    const triedExtIds = new Set();
    const extDeadline = Date.now() + 25000;
    while (!popup && Date.now() < extDeadline) {
      let list = [];
      try { list = await httpJson(`http://127.0.0.1:${devPort}/json/list`); } catch (err) { list = []; }
      const ids = [...new Set(list
        .filter((t) => t.url && t.url.startsWith('chrome-extension://'))
        .map((t) => new URL(t.url).host))];
      for (const id of ids) {
        if (triedExtIds.has(id)) continue;
        triedExtIds.add(id);
        let candidateTarget = null;
        try { candidateTarget = await newTarget(`chrome-extension://${id}/popup/popup.html`); } catch (err) { continue; }
        const cand = new CDP(candidateTarget.webSocketDebuggerUrl, 'popup-candidate-' + id);
        try {
          await cand.open();
          await cand.send('Page.enable');
          await cand.send('Runtime.enable');
          await sleep(600);
          const info = await cand.evaluate(`(() => {
            try {
              const m = chrome.runtime.getManifest();
              return { isPopup: !!document.getElementById('siteHost'), version: m.version, hasStorage: !!(chrome.storage && chrome.storage.local) };
            } catch (err) { return { error: String(err) }; }
          })()`);
          if (info && info.isPopup && info.version === manifest.version && info.hasStorage) {
            extId = id;
            popup = cand;
            break;
          }
        } catch (err) { /* 不是目标扩展 */ }
        if (!popup) {
          cand.close();
          try { await httpJson(`http://127.0.0.1:${devPort}/json/close/${candidateTarget.id}`); } catch (err) { /* ignore */ }
        }
      }
      if (!popup) await sleep(350);
    }
    if (!popup) {
      const list = await httpJson(`http://127.0.0.1:${devPort}/json/list`);
      throw new Error('未找到刷停扩展 popup（候选：' + [...triedExtIds].join(', ') + '）：' + JSON.stringify(list.map((t) => ({ type: t.type, url: (t.url || '').slice(0, 100) }))));
    }
    console.log('extension:', extId, 'fixture:', base);

    // 3) 夹具页面
    const pageTarget = await newTarget('about:blank');
    page = new CDP(pageTarget.webSocketDebuggerUrl, 'page');
    await page.open();
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Page.navigate', { url: base + '/page.html' });
    await waitFor(() => page.evaluate(`document.readyState === 'complete' && !!document.getElementById('videoA')`), 10000, 150);
    await waitFor(() => page.evaluate(`window.__fixture && (window.__fixture.blobReady || window.__fixture.blobError)`), 8000, 150);
    await page.send('Page.bringToFront');
    await sleep(300);

    // ---------- 工具函数 ----------
    const setConfig = (patch) =>
      popup.evaluate(`(async () => {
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
        return ((await chrome.storage.local.get(key))[key]);
      })()`);

    const getStoredConfig = () => popup.evaluate(`(async () => (await chrome.storage.local.get('stConfig')).stConfig)()`);

    const getState = () =>
      popup.evaluate(`(async () => {
        const tabs = await chrome.tabs.query({});
        const t = tabs.find((x) => (x.url || '').startsWith(${JSON.stringify(base + '/')}));
        if (!t) return { error: 'no fixture tab', tabs: tabs.map((x) => x.url) };
        try { return await chrome.tabs.sendMessage(t.id, { type: 'ST_GET_STATE' }); }
        catch (err) { return { error: String(err) }; }
      })()`);

    const vinfo = (id) =>
      page.evaluate(`(() => {
        const v = document.getElementById(${JSON.stringify(id)});
        if (!v) return null;
        const r = v.getBoundingClientRect();
        return {
          paused: v.paused, readyState: v.readyState, networkState: v.networkState, currentTime: +Number(v.currentTime).toFixed(2),
          duration: Number.isFinite(v.duration) ? +v.duration.toFixed(2) : String(v.duration),
          srcAttr: v.getAttribute('src'), currentSrc: (v.currentSrc || '').slice(0, 60),
          preload: v.getAttribute('preload'),
          released: v.getAttribute('data-st-released'), pausedAttr: v.getAttribute('data-st-paused'),
          savedTime: v.getAttribute('data-st-saved-time'), fragile: v.getAttribute('data-st-fragile'),
          sourceCount: v.querySelectorAll(':scope > source').length, muted: v.muted,
          inView: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && r.width > 0 && r.height > 0,
          top: Math.round(r.top), bottom: Math.round(r.bottom),
          scrollY: Math.round(scrollY), innerHeight, visibility: document.visibilityState,
        };
      })()`);

    const cardInfo = (id) =>
      page.evaluate(`(() => {
        const el = document.getElementById(${JSON.stringify(id)});
        if (!el) return null;
        return { hidden: el.getAttribute('data-st-hidden'), reason: el.getAttribute('data-st-reason'), display: getComputedStyle(el).display };
      })()`);

    const htmlClasses = () => page.evaluate(`document.documentElement.className.split(/\\s+/).filter(Boolean)`);
    const scrollToTop = () => page.evaluate(`window.scrollTo(0, 0); true`);
    const scrollToBottom = () => page.evaluate(`document.getElementById('stageBottom').scrollIntoView({ block: 'center' }); true`);

    // 初始配置应为默认值
    const cfg0 = await getStoredConfig();
    check('首次加载默认配置已写入 storage 且全部开启', cfg0 && cfg0.enabled === true && cfg0.clean.ads === true && cfg0.video.releaseBuffer === true && cfg0.video.pauseOffscreen === true, cfg0);

    // ============================================================
    section('A. 网页净化（初始状态）');
    const classes0 = await htmlClasses();
    check('html 挂载 st-on / st-hide-download / st-hide-login', ['st-on', 'st-hide-download', 'st-hide-login'].every((c) => classes0.includes(c)), classes0);

    const disp = (sel) => page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? getComputedStyle(el).display : null; })()`);
    check('下载客户端横幅被隐藏', (await disp('#douyin-web-download-guide-container')) === 'none');
    check('导航栏下载入口被隐藏', (await disp('#navDownload')) === 'none');
    check('下载链接弹层被隐藏', (await disp('#dlByLink')) === 'none');
    check('搜索页右上角「客户端」下载入口被隐藏（data-popupid 结构）', (await disp('#navClientEntry')) === 'none');
    check('搜索页左下角「下载抖音精选」悬浮按钮被隐藏（jxWeakBtnBg 结构）', (await disp('#jxPillWrap')) === 'none');
    check('登录弹窗被点掉关闭按钮（页面自己移除面板，不再锁页面）', (await page.evaluate(`document.getElementById('login-full-panel-abc') === null`)) === true);
    check('新版 svg 叉号登录弹窗也被点掉关闭（面板节点已移除）', (await page.evaluate(`document.getElementById('login-full-panel-new1') === null`)) === true);
    check('评论区登录遮罩的关闭按钮被点击并移除', (await page.evaluate(`document.getElementById('related-video-card-login-guide-1') === null`)) === true);

    const ad = await cardInfo('cardAd');
    const sponsor = await cardInfo('cardSponsor');
    const live = await cardInfo('cardLive');
    const livePreview = await cardInfo('cardLivePreview');
    const normal = await cardInfo('cardNormal');
    const adLike = await cardInfo('cardAdLikeText');
    const kw = await cardInfo('cardKw');
    const kw2 = await cardInfo('cardKw2');
    check('「广告」角标卡片被隐藏', ad.hidden === 'ad' && ad.display === 'none' && ad.reason === '广告', ad);
    check('「赞助」角标卡片（含空白）被隐藏', sponsor.hidden === 'ad' && sponsor.display === 'none' && sponsor.reason === '赞助', sponsor);
    check('「直播中」角标卡片被隐藏', live.hidden === 'live' && live.display === 'none', live);
    check('「直播预告」角标卡片被隐藏', livePreview.hidden === 'live' && livePreview.display === 'none', livePreview);
    check('正常卡片不隐藏', normal.hidden === null && normal.display !== 'none', normal);
    check('标题「广告投放技巧分享」不被误判为广告角标', adLike.hidden === null && adLike.display !== 'none', adLike);
    check('未设关键词时关键词卡片不隐藏', kw.hidden === null && kw2.hidden === null, [kw, kw2]);
    const pillDisplay = await page.evaluate(`getComputedStyle(document.getElementById('livePill')).display`);
    const pillHidden = await page.evaluate(`document.getElementById('livePill').hasAttribute('data-st-hidden') || !!document.getElementById('livePill').closest('[data-st-hidden]')`);
    check('工具栏「直播」小按钮不被误伤', pillDisplay !== 'none' && pillHidden === false, { pillDisplay, pillHidden });

    // 真实站点回归：导航里的「直播」曾把整条导航栏隐藏
    const navInfo = await page.evaluate(`(() => {
      const el = document.querySelector('[data-e2e="douyin-navigation"]');
      const span = document.getElementById('navLiveEntry');
      return { navHidden: !!el.closest('[data-st-hidden]'), navHasAttr: el.hasAttribute('data-st-hidden'), navDisplay: getComputedStyle(el).display, spanHidden: !!span.closest('[data-st-hidden]') };
    })()`);
    check('导航栏里的「直播」字样不误伤导航栏', navInfo.navHidden === false && navInfo.navHasAttr === false && navInfo.navDisplay !== 'none' && navInfo.spanHidden === false, navInfo);

    // 真实站点回归：搜索分类选项里的「直播」曾把整列搜索结果隐藏
    const toolbarInfo = await page.evaluate(`(() => {
      const el = document.getElementById('search-toolbar-container');
      const all = [el, ...el.querySelectorAll('*')];
      return { anyHidden: all.some((n) => n.hasAttribute('data-st-hidden')), display: getComputedStyle(el).display };
    })()`);
    check('搜索分类选项里的「直播」不误伤选项卡容器', toolbarInfo.anyHidden === false && toolbarInfo.display !== 'none', toolbarInfo);

    // 真实站点回归：不在卡片里的「直播中」字样不再向上乱爬祖先去隐藏外层容器
    const promoInfo = await page.evaluate(`(() => {
      const w = document.getElementById('promoWrap');
      return { wrapHidden: w.hasAttribute('data-st-hidden') || getComputedStyle(w).display === 'none', badgeHidden: !!document.getElementById('promoLiveBadge').closest('[data-st-hidden]'), cardHidden: !!document.getElementById('cardInPromo').closest('[data-st-hidden]') };
    })()`);
    check('页面其他区域的「直播中」字样不误伤周围容器和普通卡片', promoInfo.wrapHidden === false && promoInfo.badgeHidden === false && promoInfo.cardHidden === false, promoInfo);

    await sleep(200);
    const closeClicks0 = await page.evaluate(`({ a: window.__closeClicks, b: window.__newCloseClicks, c: window.__guideCloseClicks })`);
    check('三种登录弹窗/遮罩关闭按钮各只点击一次', closeClicks0.a === 1 && closeClicks0.b === 1 && closeClicks0.c === 1, closeClicks0);

    let st = await getState();
    check(`ST_GET_STATE 可响应且版本为 ${VERSION}`, st && st.ok === true && st.version === VERSION && st.host === '127.0.0.1', st && { ok: st.ok, version: st.version, host: st.host, error: st.error });
    check('净化统计：广告 2、直播 2、关键词 0、总计 4、已关弹窗 3', st && st.clean && st.clean.ad === 2 && st.clean.live === 2 && st.clean.keyword === 0 && st.clean.total === 4 && st.clean.loginClosed === 3, st && st.clean);

    // ============================================================
    section('A2. 节点复用（模拟抖音 React 原地换内容：旧标记必须自动失效）');
    await page.evaluate(`(() => { document.querySelector('#cardLive .badge').firstChild.nodeValue = '热门'; return true; })()`);
    const liveStale = await waitFor(async () => {
      const live = await cardInfo('cardLive');
      return live.hidden === null && live.display !== 'none' ? live : null;
    }, 3000, 150);
    check('卡片文字被原地替换成普通内容（characterData 变化）后，旧「直播中」标记自动失效、卡片恢复显示', !!liveStale, liveStale);
    await sleep(250);
    st = await getState();
    check('旧标记失效后统计：直播 1、总计 3', st && st.clean && st.clean.live === 1 && st.clean.total === 3, st && st.clean);
    await page.evaluate(`(() => { document.querySelector('#cardLive .badge').firstChild.nodeValue = '直播中'; return true; })()`);
    const liveBack = await waitFor(async () => {
      const live = await cardInfo('cardLive');
      return live.hidden === 'live' && live.display === 'none' ? live : null;
    }, 3000, 150);
    check('换回「直播中」角标后卡片重新被隐藏', !!liveBack, liveBack);
    await sleep(250);
    st = await getState();
    check('恢复后统计回到：直播 2、总计 4', st && st.clean && st.clean.live === 2 && st.clean.total === 4, st && st.clean);

    // ============================================================
    section('B. 视频离屏释放（初始：A 在视口，B / source / blob 在 2600px 之外）');
    const a0 = await vinfo('videoA');
    check('视口高度足够且 videoA 完整在视口内', a0.inView && a0.top >= 0 && a0.bottom <= a0.innerHeight && a0.innerHeight >= 700, { top: a0.top, bottom: a0.bottom, innerHeight: a0.innerHeight });
    check('页面初始可见', a0.visibility === 'visible', a0.visibility);

    // 播放 A 并跳到 4 秒
    await page.evaluate(`(async () => { const v = document.getElementById('videoA'); v.muted = true; await v.play(); v.currentTime = 4; return true; })()`);
    const aPlaying = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.readyState >= 2 && !v.paused && v.currentTime >= 3.8 ? v : null;
    }, 6000, 150);
    check('videoA 在视口内正常播放并定位到 4 秒', !!aPlaying, aPlaying && { paused: aPlaying.paused, t: aPlaying.currentTime, rs: aPlaying.readyState });
    await sleep(900);
    const aStable = await vinfo('videoA');
    check('视口内 videoA 不被暂停或释放', aStable.released === null && aStable.paused === false, { released: aStable.released, paused: aStable.paused, t: aStable.currentTime });

    const bRel = await waitFor(async () => {
      const v = await vinfo('videoB');
      return v.released === '1' ? v : null;
    }, 6000, 150);
    check('离屏 videoB（src 属性）被释放：无 src、preload=none、暂停、网络与缓冲清空（readyState/networkState=0）', !!bRel && bRel.srcAttr === null && bRel.preload === 'none' && bRel.paused === true && bRel.readyState === 0 && bRel.networkState === 0, bRel && { srcAttr: bRel.srcAttr, preload: bRel.preload, paused: bRel.paused, rs: bRel.readyState, ns: bRel.networkState });
    check('离屏 videoB 未被标记为脆弱', bRel && bRel.fragile === null);

    const sRel = await waitFor(async () => {
      const v = await vinfo('videoSource');
      return v.released === '1' ? v : null;
    }, 6000, 150);
    check('离屏 videoSource（<source> 子节点）被释放：source 被移除', !!sRel && sRel.sourceCount === 0 && sRel.paused === true && sRel.srcAttr === null, sRel && { sourceCount: sRel.sourceCount, paused: sRel.paused, srcAttr: sRel.srcAttr });

    const blob0 = await vinfo('videoBlob');
    check('离屏 videoBlob 只暂停不释放（blob: 源保留）', blob0.released === null && /^blob:/.test(blob0.srcAttr || '') && blob0.paused === true, { released: blob0.released, srcAttr: (blob0.srcAttr || '').slice(0, 20), paused: blob0.paused });

    st = await getState();
    check('视频统计：共 4 个，已释放 2，仅暂停 0，脆弱 0', st && st.video && st.video.total === 4 && st.video.released === 2 && st.video.pausedOnly === 0 && st.video.fragile === 0, st && st.video);

    // ============================================================
    section('C. 关键词屏蔽（热更新）');
    await setConfig({ clean: { keywords: '原神\npython' } });
    const kwApplied = await waitFor(async () => {
      const a = await cardInfo('cardKw');
      const b = await cardInfo('cardKw2');
      return a.hidden === 'keyword' && b.hidden === 'keyword' ? { a, b } : null;
    }, 4000, 150);
    const kw3 = await cardInfo('cardKw3');
    check('关键词「原神」命中卡片被隐藏', !!kwApplied && kwApplied.a.reason === '原神' && kwApplied.a.display === 'none', kwApplied && kwApplied.a);
    check('关键词「python」不区分大小写命中 Python 卡片', !!kwApplied && kwApplied.b.reason === 'python' && kwApplied.b.display === 'none', kwApplied && kwApplied.b);
    check('未命中关键词的卡片不受影响', kw3.hidden === null && kw3.display !== 'none', kw3);
    await sleep(300);
    st = await getState();
    check('净化统计：关键词 2、总计 6', st && st.clean && st.clean.keyword === 2 && st.clean.total === 6, st && st.clean);

    await setConfig({ clean: { keywords: '' } });
    const kwCleared = await waitFor(async () => {
      const a = await cardInfo('cardKw');
      const b = await cardInfo('cardKw2');
      return a.hidden === null && b.hidden === null && a.display !== 'none' && b.display !== 'none' ? { a, b } : null;
    }, 4000, 150);
    check('清空关键词后卡片立即恢复显示', !!kwCleared, kwCleared);
    await sleep(300);
    st = await getState();
    check('净化统计回到 4', st && st.clean && st.clean.keyword === 0 && st.clean.total === 4, st && st.clean);

    // ============================================================
    section('D. 总开关（关闭恢复一切，重开重新生效）');
    await setConfig({ enabled: false });
    const offApplied = await waitFor(async () => {
      const cls = await htmlClasses();
      const hiddenCount = await page.evaluate(`document.querySelectorAll('[data-st-hidden]').length`);
      const v = await vinfo('videoB');
      return !cls.includes('st-on') && hiddenCount === 0 && v.released === null ? { cls, hiddenCount, v } : null;
    }, 6000, 150);
    check('关闭总开关：html 类名移除、所有卡片恢复显示', !!offApplied && !offApplied.cls.includes('st-on') && !offApplied.cls.includes('st-hide-download'), offApplied && offApplied.cls);
    check('关闭总开关：下载横幅恢复显示', (await disp('#douyin-web-download-guide-container')) !== 'none');
    check('关闭总开关：离屏 videoB 被恢复（重新挂上 src 并停止释放）', !!offApplied && offApplied.v.srcAttr === '/test.webm' && offApplied.v.released === null, offApplied && { srcAttr: offApplied.v.srcAttr, released: offApplied.v.released, rs: offApplied.v.readyState });
    const srcBack = await vinfo('videoSource');
    check('关闭总开关：离屏 videoSource 也已恢复 <source>', srcBack.sourceCount === 1 && srcBack.released === null, { sourceCount: srcBack.sourceCount, released: srcBack.released });
    const aOff = await vinfo('videoA');
    check('关闭总开关：正在播放的 videoA 不受影响', aOff.paused === false && aOff.released === null, { paused: aOff.paused });

    await setConfig({ enabled: true });
    const onAgain = await waitFor(async () => {
      const cls = await htmlClasses();
      const adCard = await cardInfo('cardAd');
      const liveCard = await cardInfo('cardLive');
      return cls.includes('st-on') && adCard.hidden === 'ad' && liveCard.hidden === 'live' ? { cls, adCard, liveCard } : null;
    }, 4000, 150);
    check('重新开启总开关：类名与卡片净化立即恢复', !!onAgain, onAgain && { ad: onAgain.adCard.hidden, live: onAgain.liveCard.hidden });
    const bRelAgain = await waitFor(async () => {
      const v = await vinfo('videoB');
      return v.released === '1' && v.srcAttr === null ? v : null;
    }, 6000, 150);
    check('重新开启总开关：离屏 videoB 再次被释放', !!bRelAgain);
    const sRelAgain = await waitFor(async () => {
      const v = await vinfo('videoSource');
      return v.released === '1' && v.sourceCount === 0 ? v : null;
    }, 6000, 150);
    check('重新开启总开关：离屏 videoSource 再次被释放', !!sRelAgain);

    // ============================================================
    section('E. 关闭「离屏时暂停视频」：离屏视频恢复且不再被处理');
    await setConfig({ video: { pauseOffscreen: false } });
    const offscreenRestored = await waitFor(async () => {
      const b = await vinfo('videoB');
      const s = await vinfo('videoSource');
      return b.released === null && b.srcAttr === '/test.webm' && s.released === null && s.sourceCount === 1 ? { b, s } : null;
    }, 6000, 150);
    check('关闭离屏暂停：videoB / videoSource 立即恢复', !!offscreenRestored, offscreenRestored && { b: { src: offscreenRestored.b.srcAttr, rs: offscreenRestored.b.readyState }, s: { sources: offscreenRestored.s.sourceCount } });
    await sleep(1900);
    const bAfter = await vinfo('videoB');
    const sAfter = await vinfo('videoSource');
    check('关闭离屏暂停后 1.9 秒内不再释放（多个 tick 后仍保持）', bAfter.released === null && bAfter.srcAttr === '/test.webm' && sAfter.released === null && sAfter.sourceCount === 1, { b: { released: bAfter.released, src: bAfter.srcAttr, paused: bAfter.paused }, s: { released: sAfter.released, sources: sAfter.sourceCount } });
    const aDuringE = await vinfo('videoA');
    check('videoA 在视口继续播放', aDuringE.paused === false, { paused: aDuringE.paused, t: aDuringE.currentTime });
    st = await getState();
    check('关闭离屏暂停后统计：已释放 0、脆弱 0', st && st.video && st.video.released === 0 && st.video.fragile === 0, st && st.video);

    await setConfig({ video: { pauseOffscreen: true } });
    const relAgain2 = await waitFor(async () => {
      const b = await vinfo('videoB');
      const s = await vinfo('videoSource');
      return b.released === '1' && s.released === '1' ? { b, s } : null;
    }, 6000, 150);
    check('重新开启离屏暂停：离屏视频再次释放', !!relAgain2, relAgain2 && { b: relAgain2.b.released, s: relAgain2.s.released });
    await sleep(300);

    // ============================================================
    section('F. 滚动往返：释放 → 恢复进度并续播（含 blob 只暂停）');
    const beforeScroll = await vinfo('videoA');
    await scrollToBottom();
    const aRel = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.released === '1' && v.srcAttr === null ? v : null;
    }, 6000, 150);
    const savedT = aRel ? Number(aRel.savedTime) : NaN;
    check('滚出视口的 videoA 被释放，记录播放进度', !!aRel && aRel.paused === true && aRel.readyState === 0 && savedT >= Math.max(3.3, beforeScroll.currentTime - 0.8) && savedT <= beforeScroll.currentTime + 0.5, aRel && { savedTime: aRel.savedTime, before: beforeScroll.currentTime, paused: aRel.paused, rs: aRel.readyState });

    const bVis = await waitFor(async () => {
      const v = await vinfo('videoB');
      return v.inView && v.released === null && v.srcAttr === '/test.webm' && v.readyState >= 1 ? v : null;
    }, 6000, 150);
    check('滚入视口的 videoB 自动恢复源与元数据', !!bVis, bVis && { srcAttr: bVis.srcAttr, rs: bVis.readyState, paused: bVis.paused });
    const sVis = await waitFor(async () => {
      const v = await vinfo('videoSource');
      return v.inView && v.released === null && v.sourceCount === 1 && v.readyState >= 1 ? v : null;
    }, 6000, 150);
    check('滚入视口的 videoSource 恢复 <source> 子节点', !!sVis, sVis && { sourceCount: sVis.sourceCount, rs: sVis.readyState });

    // blob：视口内播放，不被处理
    await page.evaluate(`(async () => { const v = document.getElementById('videoBlob'); v.muted = true; await v.play(); return true; })()`);
    const blobPlay = await waitFor(async () => {
      const v = await vinfo('videoBlob');
      return !v.paused && v.currentTime > 0.3 ? v : null;
    }, 5000, 150);
    check('blob 视频在视口内可正常播放', !!blobPlay, blobPlay && { paused: blobPlay.paused, t: blobPlay.currentTime });
    await sleep(1400);
    const blobStable = await vinfo('videoBlob');
    check('视口内的 blob 视频不被暂停或释放', blobStable.paused === false && blobStable.released === null && blobStable.pausedAttr === null && /^blob:/.test(blobStable.srcAttr || ''), { paused: blobStable.paused, released: blobStable.released, pausedAttr: blobStable.pausedAttr });

    // 在视口内播放 videoB 并定位到 2 秒
    await page.evaluate(`(async () => { const v = document.getElementById('videoB'); v.muted = true; await v.play(); v.currentTime = 2; return true; })()`);
    const bPlay = await waitFor(async () => {
      const v = await vinfo('videoB');
      return !v.paused && v.currentTime >= 1.7 ? v : null;
    }, 5000, 150);
    check('videoB 在视口内播放并定位到 2 秒', !!bPlay, bPlay && { paused: bPlay.paused, t: bPlay.currentTime });

    // 滚回顶部
    await scrollToTop();
    const aBack = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.released === null && v.srcAttr === '/test.webm' && v.readyState >= 1 ? v : null;
    }, 6000, 150);
    check('回到视口：videoA 恢复 src、移除释放标记、saved-time 清理', !!aBack && aBack.savedTime === null && aBack.fragile === null, aBack && { srcAttr: aBack.srcAttr, rs: aBack.readyState, savedTime: aBack.savedTime });
    const aResumed = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.paused === false && v.currentTime >= 3.3 ? v : null;
    }, 6000, 150);
    if (!aResumed) console.log('DEBUG aResumed', JSON.stringify(await vinfo('videoA')), 'savedT', savedT, 'before', beforeScroll.currentTime);
    check('回到视口：videoA 从原进度附近自动续播（muted 保持）', !!aResumed && aResumed.muted === true && aResumed.currentTime <= savedT + 3.5, aResumed && { paused: aResumed.paused, t: aResumed.currentTime, savedT, muted: aResumed.muted });

    const bRel2 = await waitFor(async () => {
      const v = await vinfo('videoB');
      return v.released === '1' && v.srcAttr === null ? v : null;
    }, 6000, 150);
    if (!bRel2) console.log('DEBUG bRel2 missing; videoB', JSON.stringify(await vinfo('videoB')), 'blob', JSON.stringify(await vinfo('videoBlob')), 'source', JSON.stringify(await vinfo('videoSource')), 'scroll', await page.evaluate('scrollY'));
    check('滚出视口的 videoB 被释放，保留 2 秒附近进度', !!bRel2 && Number(bRel2.savedTime) >= 1.6 && Number(bRel2.savedTime) <= 7, bRel2 && { savedTime: bRel2.savedTime, paused: bRel2.paused });
    const blobPaused = await waitFor(async () => {
      const v = await vinfo('videoBlob');
      return v.pausedAttr === '1' ? v : null;
    }, 6000, 150);
    check('滚出视口的 blob 视频只暂停不释放（保留 blob 源）', !!blobPaused && blobPaused.released === null && blobPaused.paused === true && /^blob:/.test(blobPaused.srcAttr || '') && blobPaused.fragile === null, blobPaused && { paused: blobPaused.paused, released: blobPaused.released, pausedAttr: blobPaused.pausedAttr, src: (blobPaused.srcAttr || '').slice(0, 20) });
    const sRel2 = await waitFor(async () => {
      const v = await vinfo('videoSource');
      return v.released === '1' && v.sourceCount === 0 ? v : null;
    }, 6000, 150);
    check('滚出视口的 videoSource 再次被释放', !!sRel2);

    await sleep(300);
    st = await getState();
    check('统计：回到顶部后已释放 2（B / source）、仅暂停 1（blob）、共 4、脆弱 0、已恢复次数 ≥ 4', st && st.video && st.video.total === 4 && st.video.released === 2 && st.video.pausedOnly === 1 && st.video.fragile === 0 && st.video.restoredCount >= 4, st && st.video);

    // 再滚到底部
    await scrollToBottom();
    const bBackPlay = await waitFor(async () => {
      const v = await vinfo('videoB');
      return v.released === null && v.paused === false && v.currentTime >= 1.6 ? v : null;
    }, 7000, 150);
    check('再次滚入视口：videoB 恢复并自动续播（进度 ≥ 1.6 秒）', !!bBackPlay, bBackPlay && { paused: bBackPlay.paused, t: bBackPlay.currentTime, savedTime: bBackPlay.savedTime });
    const blobBack = await waitFor(async () => {
      const v = await vinfo('videoBlob');
      return v.pausedAttr === null && v.released === null && v.paused === false ? v : null;
    }, 7000, 150);
    check('再次滚入视口：blob 视频恢复播放（仅暂停后被续播）', !!blobBack && /^blob:/.test(blobBack.srcAttr || '') && blobBack.currentTime > 0.2, blobBack && { paused: blobBack.paused, t: blobBack.currentTime });
    const aRelAgain = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.released === '1' ? v : null;
    }, 6000, 150);
    check('videoA 再次滚出视口后被释放', !!aRelAgain && aRelAgain.srcAttr === null, aRelAgain && { savedTime: aRelAgain.savedTime });
    await sleep(300);
    st = await getState();
    check('往返后仍无脆弱视频（fragile = 0）', st && st.video && st.video.fragile === 0, st && st.video);

    // ============================================================
    section('G. 关闭「回到视口自动恢复播放」：恢复源与进度但保持暂停');
    await scrollToTop();
    const aAgain = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.released === null && v.paused === false && v.readyState >= 2 ? v : null;
    }, 7000, 150);
    check('回到顶部：videoA 先正常恢复播放', !!aAgain, aAgain && { paused: aAgain.paused, t: aAgain.currentTime });
    await setConfig({ video: { autoResume: false } });
    await scrollToBottom();
    const aRelG = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.released === '1' && v.srcAttr === null ? v : null;
    }, 6000, 150);
    const savedG = aRelG ? Number(aRelG.savedTime) : NaN;
    check('关闭自动恢复前，videoA 离屏仍正常释放', !!aRelG && savedG >= 1, aRelG && { savedTime: aRelG.savedTime });
    await scrollToTop();
    const aRestoredG = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.released === null && v.srcAttr === '/test.webm' && v.readyState >= 1 ? v : null;
    }, 6000, 150);
    check('关闭自动恢复：videoA 回到视口后仍恢复 src 与元数据', !!aRestoredG && aRestoredG.fragile === null, aRestoredG && { srcAttr: aRestoredG.srcAttr, rs: aRestoredG.readyState });
    await sleep(1600);
    const aPausedG = await vinfo('videoA');
    check('关闭自动恢复：videoA 保持暂停、进度保留在原位', aPausedG.paused === true && Math.abs(aPausedG.currentTime - savedG) <= 0.6 && aPausedG.readyState >= 1, { paused: aPausedG.paused, t: aPausedG.currentTime, savedG, rs: aPausedG.readyState });
    await setConfig({ video: { autoResume: true } });

    // ============================================================
    section('H. 关闭「离屏后释放缓冲」：离屏只暂停，不卸载 src');
    await page.evaluate(`(async () => { const v = document.getElementById('videoA'); v.muted = true; await v.play(); return true; })()`);
    const aPlayH = await waitFor(async () => {
      const v = await vinfo('videoA');
      return !v.paused && v.readyState >= 2 ? v : null;
    }, 5000, 150);
    check('手动播放 videoA 成功（为 H 段做准备）', !!aPlayH);
    await setConfig({ video: { releaseBuffer: false } });
    await sleep(250);
    await scrollToBottom();
    const aPausedH = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.pausedAttr === '1' ? v : null;
    }, 6000, 150);
    check('关闭释放缓冲：离屏 videoA 只被暂停并标记 data-st-paused', !!aPausedH && aPausedH.paused === true && aPausedH.released === null && aPausedH.srcAttr === '/test.webm' && aPausedH.fragile === null, aPausedH && { paused: aPausedH.paused, pausedAttr: aPausedH.pausedAttr, released: aPausedH.released, srcAttr: aPausedH.srcAttr });
    await sleep(1200);
    const aPausedH2 = await vinfo('videoA');
    check('关闭释放缓冲：保持暂停且未释放 src', aPausedH2.paused === true && aPausedH2.pausedAttr === '1' && aPausedH2.released === null && aPausedH2.srcAttr === '/test.webm', { paused: aPausedH2.paused, pausedAttr: aPausedH2.pausedAttr, released: aPausedH2.released });

    await scrollToTop();
    const aResumedH = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.pausedAttr === null && v.paused === false ? v : null;
    }, 6000, 150);
    check('关闭释放缓冲：回到视口后从仅暂停状态恢复播放', !!aResumedH && aResumedH.released === null, aResumedH && { paused: aResumedH.paused, pausedAttr: aResumedH.pausedAttr, t: aResumedH.currentTime });
    await setConfig({ video: { releaseBuffer: true } });
    await sleep(400);

    // ============================================================
    section('I. 切到其他标签页时暂停 / 释放（pauseWhenHidden）');
    await page.send('Page.bringToFront');
    await scrollToTop();
    await page.evaluate(`(async () => { const v = document.getElementById('videoA'); v.muted = true; await v.play(); return true; })()`);
    const aPlayI = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.visibility === 'visible' && v.paused === false && v.readyState >= 2 ? v : null;
    }, 6000, 150);
    check('切后台前：页面可见、videoA 正在播放', !!aPlayI, aPlayI && { vis: aPlayI.visibility, paused: aPlayI.paused, t: aPlayI.currentTime });
    const savedI = aPlayI ? Number((await vinfo('videoA')).currentTime) : NaN;
    // 把弹窗标签页切到前台 → 夹具页面变成后台标签
    await popup.send('Page.bringToFront');
    const hiddenA = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.visibility === 'hidden' && v.released === '1' ? v : null;
    }, 7000, 150);
    check('切到其他标签页：视口内的 videoA 也被释放并保存进度', !!hiddenA && hiddenA.srcAttr === null && Number(hiddenA.savedTime) >= Math.max(1, savedI - 1.5), hiddenA && { vis: hiddenA.visibility, released: hiddenA.released, savedTime: hiddenA.savedTime, savedI });
    // 切回夹具页面
    await page.send('Page.bringToFront');
    const visibleA = await waitFor(async () => {
      const v = await vinfo('videoA');
      return v.visibility === 'visible' && v.released === null && v.srcAttr === '/test.webm' && v.paused === false && v.readyState >= 2 ? v : null;
    }, 8000, 150);
    if (!visibleA) console.log('DEBUG visibleA', JSON.stringify(await vinfo('videoA')), 'logs', page.consoleLogs.slice(-6));
    check('切回标签页：videoA 自动恢复并继续播放', !!visibleA && visibleA.fragile === null, visibleA && { vis: visibleA.visibility, paused: visibleA.paused, t: visibleA.currentTime, rs: visibleA.readyState });

    // ============================================================
    section('J. 弹窗 UI 与交互');
    await popup.send('Page.bringToFront');
    await sleep(450);

    const popupInfo = await popup.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('.row[data-path]'));
      const text = (id) => (document.getElementById(id) || {}).textContent || '';
      return {
        version: text('versionLabel').trim(),
        footer: (document.querySelector('.footer-notice') || {}).textContent || '',
        rowPaths: rows.map((r) => r.dataset.path),
        switchCount: document.querySelectorAll('.row[data-path] .switch').length,
        switchRoles: Array.from(document.querySelectorAll('.row[data-path] .switch')).every((s) => s.getAttribute('role') === 'switch' && s.hasAttribute('aria-checked')),
        masterRole: document.getElementById('masterToggle').getAttribute('role'),
        masterChecked: document.getElementById('masterToggle').getAttribute('aria-checked'),
        siteText: text('siteText').trim(),
        hasPageStats: !!document.getElementById('pageStats'),
        openSiteHidden: document.getElementById('openSite').hidden,
        reloadHidden: document.getElementById('reloadTab').hidden,
        bodyWidth: document.body.getBoundingClientRect().width,
        title: document.title,
        logoImg: (() => {
          const img = document.querySelector('.logo img');
          if (!img) return null;
          const r = img.getBoundingClientRect();
          return { src: img.getAttribute('src'), w: r.width, h: r.height, natural: img.naturalWidth };
        })(),
      };
    })()`);
    check(`弹窗版本号显示 v${VERSION}`, popupInfo.version === 'v' + VERSION && popupInfo.title.includes('v' + VERSION), { version: popupInfo.version, title: popupInfo.title });
    check('弹窗底部声明：免费开源 · 禁止倒卖或付费出售', popupInfo.footer.includes('免费开源 · 禁止倒卖或付费出售') && popupInfo.footer.includes('v' + VERSION), popupInfo.footer.trim());
    check('弹窗左上角品牌图标使用同一套新图标（icon48.png，32px）', !!popupInfo.logoImg && popupInfo.logoImg.src === '../icons/icon48.png' && popupInfo.logoImg.natural > 0 && popupInfo.logoImg.w === 32 && popupInfo.logoImg.h === 32, popupInfo.logoImg);
    check('状态卡片有「本页已隐藏」提示位', popupInfo.hasPageStats);
    check('弹窗 11 个开关顺序与配置路径正确', JSON.stringify(popupInfo.rowPaths) === JSON.stringify(['clean.downloadPrompts', 'clean.loginPopup', 'clean.ads', 'clean.liveCards', 'clean.redDots', 'video.pauseWhenHidden', 'video.pauseOffscreen', 'video.releaseBuffer', 'video.autoResume', 'video.keepIdleAlive', 'video.noHoverPreview']) && popupInfo.switchCount === 11 && popupInfo.switchRoles, popupInfo.rowPaths);
    check('总开关是右上角 role=switch 的按钮且当前开启', popupInfo.masterRole === 'switch' && popupInfo.masterChecked === 'true');
    check('弹窗宽度 384px', popupInfo.bodyWidth === 384, popupInfo.bodyWidth);
    check('当前标签不是抖音网页版时给出提示与「打开抖音网页版」按钮', popupInfo.siteText.includes('不是抖音') && popupInfo.openSiteHidden === false && popupInfo.reloadHidden === true, { siteText: popupInfo.siteText, openSiteHidden: popupInfo.openSiteHidden });

    // 开关写回 storage
    await popup.evaluate(`document.querySelector('.row[data-path="clean.ads"] .switch').click()`);
    const toggled = await waitFor(async () => {
      const c = await getStoredConfig();
      const aria = await popup.evaluate(`document.querySelector('.row[data-path="clean.ads"] .switch').getAttribute('aria-checked')`);
      return c && c.clean && c.clean.ads === false && aria === 'false' ? { c, aria } : null;
    }, 3000, 100);
    check('弹窗点击「广告卡片」开关：写回 storage 为 false 且 aria-checked=false', !!toggled, toggled && { ads: toggled.c.clean.ads, aria: toggled.aria });
    const fixtureAfterAdOff = await waitFor(async () => {
      const adCard = await cardInfo('cardAd');
      const sponsor = await cardInfo('cardSponsor');
      return adCard.hidden === null && sponsor.hidden === null && adCard.display !== 'none' ? { adCard, sponsor } : null;
    }, 3000, 150);
    check('弹窗关闭「广告卡片」后：夹具页面的广告卡片即时恢复（热更新）', !!fixtureAfterAdOff, fixtureAfterAdOff && { ad: fixtureAfterAdOff.adCard.hidden, sponsor: fixtureAfterAdOff.sponsor.hidden });
    await popup.evaluate(`document.querySelector('.row[data-path="clean.ads"] .switch').click()`);
    const toggledBack = await waitFor(async () => {
      const c = await getStoredConfig();
      const adCard = await cardInfo('cardAd');
      return c && c.clean && c.clean.ads === true && adCard.hidden === 'ad' ? { c, adCard } : null;
    }, 4000, 150);
    check('再次点击「广告卡片」恢复开启：storage=true 且广告卡片重新隐藏', !!toggledBack, toggledBack && { ads: toggledBack.c.clean.ads, hidden: toggledBack.adCard.hidden });

    // 总开关
    await popup.evaluate(`document.getElementById('masterToggle').click()`);
    const masterOff = await waitFor(async () => {
      const c = await getStoredConfig();
      const isOff = await popup.evaluate(`document.getElementById('app').classList.contains('is-off')`);
      return c && c.enabled === false && isOff ? { c, isOff } : null;
    }, 3000, 100);
    check('弹窗点击总开关：storage.enabled=false，弹窗进入关闭态', !!masterOff, masterOff && { enabled: masterOff.c.enabled, isOff: masterOff.isOff });
    const bannerOff = await popup.evaluate(`(() => { const b = document.getElementById('masterBanner'); const sw = document.querySelector('.row[data-path="clean.ads"] .switch'); const inp = document.getElementById('keywordInput'); return { hidden: b.hidden, text: b.textContent.trim(), swDisabled: sw.disabled, inputDisabled: inp.disabled }; })()`);
    check('总开关关闭时显示醒目提示条并禁用下方开关与关键词输入', bannerOff.hidden === false && /总开关已关闭/.test(bannerOff.text) && bannerOff.swDisabled === true && bannerOff.inputDisabled === true, bannerOff);
    await popup.send('Page.bringToFront');
    await popup.evaluate(`document.getElementById('masterToggle').click()`);
    const masterOn = await waitFor(async () => {
      const c = await getStoredConfig();
      const isOff = await popup.evaluate(`document.getElementById('app').classList.contains('is-off')`);
      return c && c.enabled === true && !isOff ? { c, isOff } : null;
    }, 3000, 100);
    check('再次点击总开关恢复开启', !!masterOn, masterOn && { enabled: masterOn.c.enabled, isOff: masterOn.isOff });
    const bannerOn = await popup.evaluate(`(() => { const b = document.getElementById('masterBanner'); const sw = document.querySelector('.row[data-path="clean.ads"] .switch'); return { hidden: b.hidden, swDisabled: sw.disabled }; })()`);
    check('总开关开启后提示条隐藏，开关恢复可用', bannerOn.hidden === true && bannerOn.swDisabled === false, bannerOn);

    // 关键词：输入框 + 「添加」按钮 + 药丸词条（参考 B站标签屏蔽的交互）
    const reKw = '/^第\\d+集/';
    const kwUi = await popup.evaluate(`(() => ({ input: !!document.getElementById('keywordInput'), add: !!document.getElementById('keywordAdd'), chips: !!document.getElementById('keywordChips'), oldTextarea: !!document.getElementById('keywords') }))()`);
    check('关键词区是 输入框 + 添加按钮 + 词条容器（旧 textarea 已换成药丸交互）', kwUi.input && kwUi.add && kwUi.chips && !kwUi.oldTextarea, kwUi);

    await popup.evaluate(`(() => { const i = document.getElementById('keywordInput'); i.value = '测试词'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('keywordAdd').click(); return true; })()`);
    const kwPop1 = await waitFor(async () => {
      const c = await getStoredConfig();
      const ui = await popup.evaluate(`(() => ({ chips: Array.from(document.querySelectorAll('#keywordChips .chip-text')).map((el) => el.textContent), count: document.getElementById('keywordCount').textContent.trim(), inputVal: document.getElementById('keywordInput').value }))()`);
      return c && c.clean.keywords === '测试词' && ui.chips.length === 1 && ui.chips[0] === '测试词' && ui.count === '1 个' && ui.inputVal === '' ? ui : null;
    }, 3000, 120);
    check('点「添加」：写入 storage、出现药丸词条、计数「1 个」、输入框清空', !!kwPop1, kwPop1);

    await popup.evaluate(`(() => { const i = document.getElementById('keywordInput'); i.value = ${JSON.stringify(reKw)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
    const kwPop2 = await waitFor(async () => {
      const c = await getStoredConfig();
      return c && c.clean.keywords === '测试词\n' + reKw ? c : null;
    }, 3000, 120);
    check('输入框回车也能添加；/正则/ 词条原样保存', !!kwPop2, kwPop2 && kwPop2.clean.keywords);

    await popup.evaluate(`(() => { const i = document.getElementById('keywordInput'); i.value = '/['; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('keywordAdd').click(); return true; })()`);
    const kwErr = await waitFor(() => popup.evaluate(`(() => { const e = document.getElementById('keywordError'); return e && !e.hidden ? e.textContent : null; })()`), 2000, 100);
    const kwAfterErr = await getStoredConfig();
    check('无效正则给出错误提示且不写入', !!kwErr && /正则/.test(kwErr) && kwAfterErr.clean.keywords === '测试词\n' + reKw, { kwErr, saved: kwAfterErr.clean.keywords });
    await popup.evaluate(`(() => { const i = document.getElementById('keywordInput'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

    // 删除第一个词条
    await popup.evaluate(`document.querySelectorAll('#keywordChips .chip')[0].querySelector('.chip-x').click()`);
    const kwPop3 = await waitFor(async () => {
      const c = await getStoredConfig();
      return c && c.clean.keywords === reKw ? c : null;
    }, 3000, 120);
    check('点词条 × 删除：storage 只剩正则词条', !!kwPop3, kwPop3 && kwPop3.clean.keywords);

    // 点词条改名
    await popup.evaluate(`document.querySelector('#keywordChips .chip-text').click()`);
    const editOpen = await waitFor(() => popup.evaluate(`!!document.querySelector('#keywordChips .chip.is-editing .chip-input')`), 2000, 80);
    await popup.evaluate(`(() => { const i = document.querySelector('#keywordChips .chip-input'); i.value = '开箱'; document.querySelector('#keywordChips .chip-ok').click(); return true; })()`);
    const kwPop4 = await waitFor(async () => {
      const c = await getStoredConfig();
      const chips = await popup.evaluate(`Array.from(document.querySelectorAll('#keywordChips .chip-text')).map((el) => el.textContent)`);
      return c && c.clean.keywords === '开箱' && chips.length === 1 && chips[0] === '开箱' ? { saved: c.clean.keywords, chips } : null;
    }, 3000, 120);
    check('点词条可改名（内联编辑 + ✓ 保存）', !!editOpen && !!kwPop4, kwPop4);

    // 清空
    await popup.evaluate(`document.querySelector('#keywordChips .chip-x').click()`);
    const kwEmptySaved = await waitFor(async () => {
      const c = await getStoredConfig();
      return c && c.clean && c.clean.keywords === '' ? c : null;
    }, 3000, 120);
    check('删除最后一个词条后 storage 关键词为空', !!kwEmptySaved);

    // 中英切换
    await popup.evaluate(`document.getElementById('langToggle').click()`);
    const enUi = await waitFor(async () => {
      const c = await getStoredConfig();
      const ui = await popup.evaluate(`(() => ({ htmlLang: document.documentElement.lang, brandSub: document.querySelector('.brand-text p').textContent, panelClean: document.getElementById('cleanTitle').textContent, langBtn: document.getElementById('langToggle').textContent, rowName: document.querySelector('.row[data-path="clean.ads"] .row-name').textContent, rowDesc: document.querySelector('.row[data-path="clean.ads"] .row-desc').textContent, statusNote: document.getElementById('statusNote').textContent, title: document.title }))()`);
      return c && c.lang === 'en' && ui.panelClean === 'Page cleanup' ? { c, ui } : null;
    }, 3000, 120);
    check('切换英文：storage.lang=en，弹窗标题/开关/说明即时变英文', !!enUi && enUi.ui.htmlLang === 'en' && enUi.ui.langBtn === '中文' && enUi.ui.rowName === 'Ad cards' && enUi.ui.rowDesc.includes('Ad / Sponsored') && /Open Douyin/.test(enUi.ui.statusNote) && /Web Cleaner \(Unofficial\)/.test(enUi.ui.title), enUi && enUi.ui);
    await popup.evaluate(`document.getElementById('masterToggle').click()`);
    const enToast = await waitFor(() => page.evaluate(`(() => { const t = document.querySelector('#st-toast .st-toast-text'); return t ? t.textContent : ''; })()`), 3000, 100);
    check('英文模式下页面左下角提示条也显示英文', /Restored|hidden on this page|All features paused|no change on this page/i.test(enToast || ''), enToast);
    const bannerEn = await waitFor(() => popup.evaluate(`(() => { const b = document.getElementById('masterBanner'); return { hidden: b.hidden, text: b.textContent.trim() }; })()`), 2000, 100);
    check('英文模式下总开关提示条为英文 + 「Turn all on」', bannerEn.hidden === false && /Master switch is off/.test(bannerEn.text) && /Turn all on/.test(bannerEn.text), bannerEn);
    await popup.evaluate(`document.getElementById('masterEnable').click()`);
    const enBackOn = await waitFor(async () => {
      const c = await getStoredConfig();
      return c && c.lang === 'en' && c.enabled === true ? c : null;
    }, 3000, 100);
    check('英文模式下点「Turn all on」一键恢复开启', !!enBackOn, enBackOn && { lang: enBackOn.lang, enabled: enBackOn.enabled });
    await popup.evaluate(`document.getElementById('langToggle').click()`);
    const zhBack = await waitFor(async () => {
      const c = await getStoredConfig();
      const ui = await popup.evaluate(`({ panelClean: document.getElementById('cleanTitle').textContent, langBtn: document.getElementById('langToggle').textContent, htmlLang: document.documentElement.lang })`);
      return c && c.lang === 'zh' && ui.panelClean === '网页净化' && ui.langBtn === 'EN' && ui.htmlLang === 'zh-CN' ? ui : null;
    }, 3000, 120);
    check('切回中文：文案与按钮恢复中文，storage.lang=zh', !!zhBack, zhBack);

    // 384×600 真实浏览器弹窗视口：默认 0 词条时全部开关在首屏可见且文档不超出 600px
    await popup.send('Emulation.setDeviceMetricsOverride', { width: 384, height: 600, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    const fit600 = await popup.evaluate(`(() => {
      const sws = Array.from(document.querySelectorAll('.row[data-path] .switch'));
      const main = document.querySelector('.main');
      const mr = main.getBoundingClientRect();
      const rects = sws.map((s) => { const r = s.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
      return {
        innerH: window.innerHeight,
        docScrollH: document.documentElement.scrollHeight,
        appH: Math.round(document.getElementById('app').getBoundingClientRect().height),
        mainClientH: Math.round(mr.height),
        mainScrollH: main.scrollHeight,
        count: sws.length,
        allInView: rects.every((r) => r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1 && r.bottom <= 600) && main.scrollHeight <= main.clientHeight + 1,
        lastBottom: rects.length ? rects[rects.length - 1].bottom : 0,
        bg: getComputedStyle(document.body).backgroundColor,
        switchOnBg: getComputedStyle(document.querySelector('.row[data-path="clean.ads"] .switch')).backgroundColor,
      };
    })()`);
    check('384×600 弹窗首屏露出全部 11 个开关、文档高度 ≤600px 且主色为抖音玫红', fit600.innerH === 600 && fit600.docScrollH <= 600 && fit600.allInView && fit600.count === 11 && fit600.switchOnBg === 'rgb(254, 44, 85)', fit600);
    await popup.screenshot(path.join(OUT, 'popup-600.png'));
    await popup.send('Emulation.clearDeviceMetricsOverride');
    await sleep(150);

    await popup.screenshot(path.join(OUT, 'popup.png'));
    await page.send('Page.bringToFront');
    await scrollToTop();
    await sleep(700);
    await page.screenshot(path.join(OUT, 'fixture-page.png'));

    // ============================================================
    section('L. 精选页（jingxuan）卡片净化');
    await page.send('Page.navigate', { url: base + '/jingxuan.html' });
    const jxReady = await waitFor(() => page.evaluate(`document.readyState === 'complete' && !!document.getElementById('jxLive')`), 10000, 150);
    check('精选页夹具加载完成', !!jxReady);
    const jxInfo = (id) => page.evaluate(`(() => { const el = document.getElementById(${JSON.stringify(id)}); if (!el) return null; return { hidden: el.getAttribute('data-st-hidden'), reason: el.getAttribute('data-st-reason'), display: getComputedStyle(el).display }; })()`);
    const jxLive = await waitFor(async () => { const c = await jxInfo('jxLive'); return c && c.hidden === 'live' && c.display === 'none' ? c : null; }, 4000, 150);
    check('精选页「正在直播」角标卡片被隐藏', !!jxLive, jxLive);
    const jxAd = await waitFor(async () => { const c = await jxInfo('jxAd'); return c && c.hidden === 'ad' && c.display === 'none' ? c : null; }, 4000, 150);
    check('精选页「广告」角标卡片被隐藏', !!jxAd, jxAd);
    const jxNormal = await jxInfo('jxNormal');
    check('精选页普通卡片不隐藏', !!(jxNormal && jxNormal.hidden === null && jxNormal.display !== 'none'), jxNormal);
    const jxTitle = await jxInfo('jxLiveLike');
    check('标题里含「正在直播」字样的卡片不被误判', !!(jxTitle && jxTitle.hidden === null), jxTitle);
    const jxPromo = await page.evaluate(`(() => { const w = document.getElementById('jxPromoWrap'); return { hidden: w.hasAttribute('data-st-hidden') || getComputedStyle(w).display === 'none', textHidden: !!document.getElementById('jxPromoLive').closest('[data-st-hidden]') }; })()`);
    check('卡片外的「正在直播」文字不误伤周围容器', jxPromo.hidden === false && jxPromo.textHidden === false, jxPromo);
    st = await getState();
    check('精选页统计：广告 1、直播 1、关键词 0、总计 2', !!(st && st.clean && st.clean.ad === 1 && st.clean.live === 1 && st.clean.keyword === 0 && st.clean.total === 2), st && st.clean);

    await setConfig({ clean: { keywords: '测试词' } });
    const jxKw = await waitFor(async () => { const c = await jxInfo('jxKw'); return c && c.hidden === 'keyword' && c.display === 'none' ? c : null; }, 4000, 150);
    check('精选页关键词「测试词」屏蔽卡片生效', !!(jxKw && jxKw.reason === '测试词'), jxKw);
    st = await getState();
    check('精选页关键词统计：关键词 1、总计 3', !!(st && st.clean && st.clean.keyword === 1 && st.clean.total === 3), st && st.clean);
    await setConfig({ clean: { keywords: '' } });
    const jxKwBack = await waitFor(async () => { const c = await jxInfo('jxKw'); return c && c.hidden === null ? c : null; }, 4000, 150);
    check('清空关键词后精选页卡片恢复显示', !!jxKwBack, jxKwBack);

    // ============================================================
    section('M. 隐藏提示（页面浮层 / 统计 / 详情页关键词拦截）');
    await page.send('Page.navigate', { url: base + '/page.html' });
    await waitFor(() => page.evaluate(`document.readyState === 'complete' && !!document.getElementById('videoA')`), 10000, 150);
    await sleep(900); // 等首轮 rescan + 左下角提示

    const toast1 = await page.evaluate(`(() => { const t = document.getElementById('st-toast'); if (!t) return null; return { text: t.textContent, brand: (t.querySelector('.st-toast-brand') || {}).textContent || '', role: t.getAttribute('role'), pe: getComputedStyle(t).pointerEvents, pos: getComputedStyle(t).position }; })()`);
    check('页面左下角出现「刷停」隐藏提示浮层（本页已隐藏 N 张卡片（共 M 张））', !!toast1 && toast1.brand === '刷停' && /本页已隐藏 \d+ 张卡片（共 \d+ 张）/.test(toast1.text) && toast1.pos === 'fixed' && toast1.pe === 'none', toast1);

    st = await getState();
    check('状态包含卡片总数 cards 与 blocked 字段；cards ≥ 已隐藏数且 > 0', !!(st && st.clean && st.clean.cards > 0 && st.clean.cards >= st.clean.total && st.clean.total > 0 && st.clean.blocked === ''), st && st.clean);

    // 提示浮层几秒后自动消失，不会一直挡着页面
    const toastGone = await waitFor(() => page.evaluate(`!document.getElementById('st-toast')`), 6000, 200);
    check('提示浮层约 4 秒后自动消失', !!toastGone);

    // 详情页（/video/<id>）标题命中关键词 → 提示条 + 遮罩 + 暂停，可点「仍然观看」放行
    await setConfig({ clean: { keywords: '测试词' } });
    await sleep(300);
    const detailPath = await page.evaluate(`(() => { document.title = '测试词 视频标题 - 抖音'; history.replaceState({}, '', '/video/7722050277402053938'); return location.pathname; })()`);
    check('已切换为视频详情页地址（SPA replaceState）', detailPath === '/video/7722050277402053938', detailPath);

    const blockUi = await waitFor(() => page.evaluate(`(() => {
      const n = document.getElementById('st-video-notice');
      const veil = document.getElementById('st-video-veil');
      const video = document.getElementById('videoA');
      if (!n || !veil || !video) return null;
      const vr = veil.getBoundingClientRect();
      return {
        badge: (n.querySelector('.st-vn-badge') || {}).textContent || '',
        title: (n.querySelector('.st-vn-title') || {}).textContent || '',
        reason: (n.querySelector('.st-vn-reason') || {}).textContent || '',
        hint: (n.querySelector('.st-vn-hint') || {}).textContent || '',
        noticeFixed: getComputedStyle(n).position,
        veilDisplay: getComputedStyle(veil).display,
        veilW: Math.round(vr.width), veilH: Math.round(vr.height),
        paused: video.paused,
        watchText: (veil.querySelector('.st-veil-watch') || {}).textContent || '',
      };
    })()`), 8000, 150);
    check('详情页命中关键词：顶部提示条（已屏蔽 / 命中关键词「测试词」/ 修改规则提示）', !!blockUi && blockUi.badge === '已屏蔽' && blockUi.title.includes('该视频已被刷停屏蔽') && blockUi.reason === '命中关键词「测试词」' && blockUi.hint.includes('刷停图标') && blockUi.noticeFixed === 'fixed', blockUi);
    check('详情页命中关键词：视频被遮罩盖住并暂停，遮罩上有「仍然观看」', !!blockUi && blockUi.veilDisplay === 'flex' && blockUi.veilW >= 300 && blockUi.veilH >= 180 && blockUi.paused === true && blockUi.watchText === '仍然观看', blockUi);

    st = await getState();
    check('状态 clean.blocked 报告命中关键词', !!(st && st.clean && st.clean.blocked === '测试词'), st && st.clean);

    const watchClicked = await page.evaluate(`(() => { const b = document.querySelector('#st-video-veil .st-veil-watch'); if (!b) return false; b.click(); return true; })()`);
    check('点击遮罩上的「仍然观看」', watchClicked === true);
    await sleep(900);
    const afterWatch = await page.evaluate(`(() => ({ notice: !!document.getElementById('st-video-notice'), veil: !!document.getElementById('st-video-veil'), flag: sessionStorage.getItem('st:watch:7722050277402053938') }))()`);
    check('点「仍然观看」后提示条与遮罩消失，并记住本条放行', afterWatch.notice === false && afterWatch.veil === false && afterWatch.flag === '1', afterWatch);
    await sleep(1400); // 跨过至少一次重扫，确认不会又被拦回去
    const stillOpen = await page.evaluate(`!document.getElementById('st-video-notice') && !document.getElementById('st-video-veil')`);
    check('放行后重扫不会再拦截同一条视频', stillOpen === true);
    st = await getState();
    check('放行后状态里 blocked 清空', !!(st && st.clean && st.clean.blocked === ''), st && st.clean);

    // 恢复夹具页与原标题、清空关键词
    await setConfig({ clean: { keywords: '' } });
    await page.evaluate(`(() => { history.replaceState({}, '', '/page.html'); document.title = '刷停夹具页'; return true; })()`);
    await sleep(1500);
    const restoredUi = await page.evaluate(`!document.getElementById('st-video-notice') && !document.getElementById('st-video-veil')`);
    check('离开详情页 / 清空关键词后无拦截残留', restoredUi === true);
    st = await getState();
    check('恢复后状态 blocked 为空、total 与隐藏数一致', !!(st && st.clean && st.clean.blocked === '' && st.clean.total > 0), st && st.clean);

    // ============================================================
    section('N. v0.3.6 新功能（红点 / 新手引导 / 防无操作暂停 / 禁悬停预览 / 手动重扫）');
    await page.send('Page.bringToFront');
    await sleep(300);

    // N1. 导航红点：JS 标记小尺寸红圆点，开关切换即时生效且关闭时完全移除
    await page.evaluate(`(() => {
      const nav = document.querySelector('[data-e2e="douyin-navigation"]') || document.body;
      const d = document.createElement('div');
      d.id = 'testRedDot';
      d.style.cssText = 'width:8px;height:8px;background-color:rgb(254,44,85);border-radius:50%;';
      nav.appendChild(d);
      return true;
    })()`);
    const dotOn = await waitFor(async () => page.evaluate(`(() => { const d = document.getElementById('testRedDot'); return d && d.getAttribute('data-st-dot') === '1' && getComputedStyle(d).display === 'none' ? { attr: true } : null; })()`), 4000, 120);
    check('红点角标开启：导航内 8×8 玫红圆点被标记 data-st-dot 并隐藏', !!dotOn, dotOn);
    await setConfig({ clean: { redDots: false } });
    const dotOff = await waitFor(async () => page.evaluate(`(() => { const d = document.getElementById('testRedDot'); return d && !d.hasAttribute('data-st-dot') && getComputedStyle(d).display !== 'none' ? { disp: getComputedStyle(d).display } : null; })()`), 4000, 120);
    check('红点角标关闭：标记移除且红点恢复显示', !!dotOff, dotOff);
    await setConfig({ clean: { redDots: true } });
    const dotBack = await waitFor(async () => page.evaluate(`document.getElementById('testRedDot').getAttribute('data-st-dot') === '1' ? true : null`), 3000, 120);
    check('重新开启红点角标：红点再次隐藏', !!dotBack);
    await page.evaluate(`document.getElementById('testRedDot').remove(); true`);

    // N2. 新手引导「我知道了」自动点击（带 position:fixed 容器与滚动教学文案，绝不点普通区域按钮）
    await page.evaluate(`(() => {
      window.__guideClicks = 0;
      const box = document.createElement('div');
      box.id = 'fakeGuideOverlay';
      box.style.cssText = 'position:fixed;inset:0;z-index:1001;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;';
      const inner = document.createElement('div');
      inner.style.cssText = 'background:#161823;color:#fff;padding:24px;border-radius:12px;text-align:center;';
      const p1 = document.createElement('p'); p1.textContent = '滚动“鼠标”或点按“键盘上下键”查看更多推荐视频';
      const p2 = document.createElement('p'); p2.textContent = '同时支持点击屏幕上的「上下按钮」切换视频';
      const b = document.createElement('button'); b.id = 'fakeGuideBtn'; b.className = 'semi-button semi-button-primary'; b.type = 'button'; b.textContent = '我知道了';
      b.addEventListener('click', () => { window.__guideClicks += 1; box.remove(); });
      inner.append(p1, p2, b); box.appendChild(inner); document.body.appendChild(box);
      return true;
    })()`);
    const guideGone = await waitFor(() => page.evaluate(`document.getElementById('fakeGuideOverlay') === null && window.__guideClicks === 1`), 4000, 120);
    st = await getState();
    check('弹窗与引导开启：自动点「我知道了」关闭 fixed 新手教学层，且只点一次', !!guideGone && st && st.clean.guideClosed >= 1, { guideGone, guideClosed: st && st.clean && st.clean.guideClosed });

    // N3. 防无操作自动暂停（默认关：先验证不会误点；开启后只点「继续播放」，绝不点「使用客户端免弹窗」）
    await page.evaluate(`(() => {
      window.__idleResumeClicks = 0;
      window.__clientClicks = 0;
      const box = document.createElement('div');
      box.id = 'fakeIdleDlg';
      box.style.cssText = 'position:fixed;top:120px;left:160px;z-index:1200;background:#161823;color:#fff;padding:18px;border-radius:12px;width:280px;';
      box.innerHTML = '<div>长时间无操作，<span>已</span>暂停播放</div><div style="color:#aaa;font-size:12px;margin-top:6px">累计节能 2 分钟</div>' +
        '<div id="idleFooter" style="margin-top:12px"><div id="idleResumeBtn" style="display:inline-block;background:#fe2c55;padding:4px 12px;border-radius:6px;cursor:pointer">继续播放</div>' +
        '<div id="idleClientBtn" style="display:inline-block;margin-left:10px;background:#333;padding:4px 10px;border-radius:6px">使用客户端免弹窗</div></div>';
      box.querySelector('#idleResumeBtn').addEventListener('click', () => { window.__idleResumeClicks += 1; box.remove(); });
      box.querySelector('#idleClientBtn').addEventListener('click', () => { window.__clientClicks += 1; });
      document.body.appendChild(box);
      return true;
    })()`);
    await sleep(1800); // 跨过一次 1.5s 兜底轮询（默认 keepIdleAlive=false）
    const idleDefault = await page.evaluate(`({ clicks: window.__idleResumeClicks, exists: !!document.getElementById('fakeIdleDlg') })`);
    check('防无操作暂停默认关闭：不自动点「继续播放」，保持用户/平台原状态', idleDefault.exists === true && idleDefault.clicks === 0, idleDefault);

    await setConfig({ video: { keepIdleAlive: true } });
    const idleKept = await waitFor(() => page.evaluate(`window.__idleResumeClicks === 1 && !document.getElementById('fakeIdleDlg') ? { clicks: window.__idleResumeClicks, client: window.__clientClicks } : null`), 5000, 150);
    check('防无操作暂停开启：自动点「继续播放」恢复，且绝不点「使用客户端免弹窗」', !!idleKept && idleKept.client === 0, idleKept);
    st = await getState();
    check('防无操作暂停计数 idleKeepCount ≥ 1', !!(st && st.clean && st.clean.idleKeepCount >= 1), st && st.clean && { idleKeepCount: st.clean.idleKeepCount });
    await setConfig({ video: { keepIdleAlive: false } });

    // N4. 禁悬停预览（卡片内视频播放即被暂停；卡片外详情播放器不受影响）
    await page.evaluate(`(() => {
      const card = document.createElement('div');
      card.id = 'hoverCardX';
      card.className = 'discover-video-card-item';
      card.style.cssText = 'position:fixed;bottom:80px;left:20px;width:300px;height:200px;z-index:50;background:#111;';
      const v = document.createElement('video');
      v.id = 'hoverVx';
      v.src = '/test.webm';
      v.muted = true;
      v.loop = true;
      v.style.cssText = 'width:300px;height:200px;';
      card.appendChild(v);
      document.body.appendChild(card);
      return true;
    })()`);
    await sleep(400);
    await setConfig({ video: { noHoverPreview: true } });
    await page.evaluate(`document.getElementById('hoverVx').play().catch(() => {}); true`);
    const hoverStopped = await waitFor(async () => page.evaluate(`(() => { const v = document.getElementById('hoverVx'); return v && v.paused && v.getAttribute('data-st-hover-paused') === '1' ? { paused: true } : null; })()`), 3000, 120);
    check('禁悬停预览开启：卡片内自动播放的预览视频被立即暂停并打标记', !!hoverStopped, hoverStopped);
    await page.evaluate(`document.getElementById('videoA').muted = true; document.getElementById('videoA').play().catch(() => {}); true`);
    await sleep(500);
    const mainStillPlays = await page.evaluate(`!document.getElementById('videoA').paused`);
    check('禁悬停预览不误伤卡片外的详情播放器（videoA 继续播放）', mainStillPlays === true);
    await setConfig({ video: { noHoverPreview: false } });
    await page.evaluate(`document.getElementById('hoverVx').play().catch(() => {}); true`);
    const hoverAllowed = await waitFor(async () => page.evaluate(`(() => { const v = document.getElementById('hoverVx'); return v && !v.paused && !v.hasAttribute('data-st-hover-paused') ? { paused: v.paused } : null; })()`), 3000, 120);
    check('禁悬停预览关闭：卡片预览恢复正常播放、标记清除', !!hoverAllowed, hoverAllowed);
    await page.evaluate(`document.getElementById('hoverVx').pause(); document.getElementById('hoverCardX').remove(); true`);

    // N5. ST_RESCAN 手动重扫消息：弹窗按钮调用的同一通道，在页面弹出「已重扫」反馈
    const rescanRes = await popup.evaluate(`(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || tab.id == null) return { ok: false, err: 'no active tab' };
      try {
        const st = await chrome.tabs.sendMessage(tab.id, { type: 'ST_RESCAN' });
        return st || { ok: false, err: 'empty response' };
      } catch (e) {
        return { ok: false, err: String(e) };
      }
    })()`);
    const rescanToast = await waitFor(() => page.evaluate(`(() => { const t = document.querySelector('#st-toast .st-toast-text'); return t && t.textContent.includes('已重扫') ? t.textContent : null; })()`), 3000, 100);
    check('ST_RESCAN 消息返回最新统计并在页面弹出「已重扫」可见提示', !!(rescanRes && rescanRes.ok && rescanRes.clean && rescanToast), { ok: rescanRes && rescanRes.ok, toast: rescanToast });

    await setConfig({ enabled: true, clean: { downloadPrompts: true, loginPopup: true, ads: true, liveCards: true, redDots: true, keywords: '' }, video: { pauseOffscreen: true, releaseBuffer: true, pauseWhenHidden: true, autoResume: true, keepIdleAlive: false, noHoverPreview: false } });
    await sleep(600);

    // ============================================================
    section('K. 运行期错误检查');
    const popupErrors = popup.consoleLogs.filter((l) => l.startsWith('error:') || l.startsWith('EXCEPTION:'));
    const pageErrors = page.consoleLogs.filter((l) => l.startsWith('error:') || l.startsWith('EXCEPTION:'));
    check('弹窗上下文无 console error / 未捕获异常', popupErrors.length === 0, popupErrors.slice(0, 5));
    check('夹具页面（含内容脚本）无 console error / 未捕获异常', pageErrors.length === 0, pageErrors.slice(0, 5));

    st = await getState();
    console.log('\n最终状态：', JSON.stringify(st && { ok: st.ok, clean: st.clean, video: st.video, config: st.config }));
  } finally {
    try { if (page) page.close(); } catch (err) { /* ignore */ }
    try { if (popup) popup.close(); } catch (err) { /* ignore */ }
    try {
      if (proc && proc.pid) {
        if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
        else proc.kill('SIGKILL');
      }
    } catch (err) { /* ignore */ }
    try {
      if (server.closeAllConnections) server.closeAllConnections();
      server.close();
    } catch (err) { /* ignore */ }
    await sleep(800);
    try { fs.rmSync(TEST_EXT, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }); } catch (err) { /* ignore */ }
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }); } catch (err) { /* ignore */ }
  }

  console.log(`\n========== E2E 结果：PASS ${passCount} / FAIL ${failCount} ==========`);
  if (failCount > 0) {
    console.log('失败列表：');
    for (const f of failures) console.log(' -', f.name, f.detail !== undefined ? '→ ' + JSON.stringify(f.detail) : '');
  }
  process.exit(failCount > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('E2E 运行异常：', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
