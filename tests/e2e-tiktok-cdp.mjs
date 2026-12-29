#!/usr/bin/env node
/*
 * 刷停 · 海外版（TikTok 结构）离线端到端验证
 *
 * 完全离线：本地 HTTP 夹具（127.0.0.1）+ 一份改写了 matches 的测试扩展副本。
 * 夹具按 2026-12-27 在 www.tiktok.com 实测采集的 data-e2e 结构编写：
 *   - /explore                       → tiktok-explore.html（探索页：hero 卡 / 网格卡 / 登录弹窗 / 获取应用）
 *   - /@tester/video/<19 位数字>     → tiktok-detail.html（详情页：竖向 feed + 当前视频描述 + 相关推荐）
 * 运行：node tests/e2e-tiktok-cdp.mjs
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
function check(name, cond, detail) {
  if (cond) {
    passCount += 1;
    console.log('  PASS', name, detail !== undefined ? '→ ' + JSON.stringify(detail) : '');
  } else {
    failCount += 1;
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
    this.closed = false;
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('ws error ' + this.label));
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (!msg.id) return;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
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
  close() {
    try { this.ws.close(); } catch (err) { /* ignore */ }
  }
}

function makeManifestTestCopy() {
  const testDir = path.join(os.tmpdir(), 'st_e2e_tiktok_ext_' + Date.now());
  copyDir(EXT, testDir);
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  manifest.content_scripts[0].matches = ['http://127.0.0.1/*', 'https://www.douyin.com/*', 'https://www.tiktok.com/*'];
  manifest.host_permissions = ['https://www.douyin.com/*', 'https://www.tiktok.com/*', 'http://127.0.0.1/*'];
  fs.writeFileSync(path.join(testDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return testDir;
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  const server = await startFixtureServer();
  const base = `http://127.0.0.1:${server.port}`;
  const TEST_EXT = makeManifestTestCopy();
  const profile = path.join(os.tmpdir(), 'st_e2e_tiktok_profile_' + Date.now());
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
  let extId = '';
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    const devPort = await waitFor(() => {
      if (fs.existsSync(portFile)) {
        const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
        if (lines[0] && Number(lines[0])) return Number(lines[0]);
      }
      return null;
    }, 20000, 200);
    if (!devPort) throw new Error('Edge DevToolsActivePort 未生成');
    const ver = await waitFor(async () => {
      const v = await httpJson(`http://127.0.0.1:${devPort}/json/version`);
      return v && v.webSocketDebuggerUrl ? v : null;
    }, 10000, 200);
    if (!ver) throw new Error('Edge DevTools 不可达');
    const newTarget = (url) => httpJson(`http://127.0.0.1:${devPort}/json/new?${encodeURIComponent(url)}`, 'PUT');

    const tried = new Set();
    const deadline = Date.now() + 25000;
    while (!popup && Date.now() < deadline) {
      let list = [];
      try { list = await httpJson(`http://127.0.0.1:${devPort}/json/list`); } catch (err) { list = []; }
      const ids = [...new Set(list.filter((t) => t.url && t.url.startsWith('chrome-extension://')).map((t) => new URL(t.url).host))];
      for (const id of ids) {
        if (tried.has(id)) continue;
        tried.add(id);
        let target = null;
        try { target = await newTarget(`chrome-extension://${id}/popup/popup.html`); } catch (err) { continue; }
        const cand = new CDP(target.webSocketDebuggerUrl, 'popup-candidate-' + id);
        try {
          await cand.open();
          await cand.send('Page.enable');
          await cand.send('Runtime.enable');
          await sleep(500);
          const info = await cand.evaluate(`(() => { try { const m = chrome.runtime.getManifest(); return { isPopup: !!document.getElementById('siteHost'), version: m.version, hasStorage: !!(chrome.storage && chrome.storage.local) }; } catch (err) { return { error: String(err) }; } })()`);
          if (info && info.isPopup && info.version === manifest.version && info.hasStorage) {
            extId = id;
            popup = cand;
            break;
          }
        } catch (err) { /* 不是目标扩展 */ }
        if (!popup) cand.close();
      }
      if (!popup) await sleep(350);
    }
    if (!popup) throw new Error('未找到目标扩展 popup');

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

    const getState = () =>
      popup.evaluate(`(async () => {
        const tabs = await chrome.tabs.query({});
        const t = tabs.find((x) => (x.url || '').startsWith(${JSON.stringify(base + '/')}));
        if (!t) return { error: 'no fixture tab', tabs: tabs.map((x) => x.url) };
        try { return await chrome.tabs.sendMessage(t.id, { type: 'ST_GET_STATE' }); } catch (err) { return { error: String(err) }; }
      })()`);

    const getBadge = () =>
      popup.evaluate(`(async () => {
        const tabs = await chrome.tabs.query({});
        const t = tabs.find((x) => (x.url || '').startsWith(${JSON.stringify(base + '/')}));
        if (!t) return 'NO_TAB';
        try { return await chrome.action.getBadgeText({ tabId: t.id }); } catch (err) { return 'ERR:' + err; }
      })()`);

    const pageTarget = await newTarget('about:blank');
    page = new CDP(pageTarget.webSocketDebuggerUrl, 'page');
    await page.open();
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Page.navigate', { url: base + '/explore' });
    await waitFor(() => page.evaluate(`document.readyState === 'complete' && !!document.getElementById('cardAd')`), 10000, 150);
    await sleep(900);

    const disp = (sel) => page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? getComputedStyle(el).display : null; })()`);
    const cardInfo = (id) =>
      page.evaluate(`(() => {
        const el = document.getElementById(${JSON.stringify(id)});
        if (!el) return null;
        return { hidden: el.getAttribute('data-st-hidden'), reason: el.getAttribute('data-st-reason'), display: getComputedStyle(el).display };
      })()`);

    section('A. 探索页：下载入口 / 登录弹窗 / 英文角标 / canvas 卡片');
    const cls = await page.evaluate(`document.documentElement.className.split(/\\s+/).filter(Boolean)`);
    check('html 挂载 st-on / st-hide-download / st-hide-login', ['st-on', 'st-hide-download', 'st-hide-login'].every((c) => cls.includes(c)), cls);
    check('导航底部「获取应用」入口被隐藏', (await disp('[data-e2e="side-nav-utilities-get-app"]')) === 'none');
    const modalGone = await page.evaluate(`document.getElementById('login-modal') === null && window.__loginClosedByPage === true`);
    check('TikTok 登录弹窗被点掉自带关闭按钮（页面自己移除弹窗节点）', modalGone === true);

    const ad = await cardInfo('cardAd');
    const live = await cardInfo('cardLive');
    const sp = await cardInfo('cardSp');
    const canvasOnly = await cardInfo('cardCanvasOnly');
    const normal = await cardInfo('cardNormal');
    const adLike = await cardInfo('cardAdLike');
    const heroNormal = await cardInfo('heroNormal');
    check('「Ad」角标卡片（仅 canvas 缩略图）被隐藏', ad.hidden === 'ad' && ad.display === 'none', ad);
    check('「LIVE」角标卡片被隐藏', live.hidden === 'live' && live.display === 'none', live);
    check('「Sponsored」角标卡片被隐藏', sp.hidden === 'ad' && sp.display === 'none' && sp.reason === 'Sponsored', sp);
    check('无 img、仅 canvas 的普通探索卡片计为可处理卡片且不误伤', canvasOnly.hidden === null && canvasOnly.display !== 'none', canvasOnly);
    check('普通探索卡片不隐藏', normal.hidden === null && normal.display !== 'none', normal);
    check('文案「Adventure park vlog」不被误判为 Ad 角标', adLike.hidden === null && adLike.display !== 'none', adLike);
    check('普通 hero 卡片不隐藏', heroNormal.hidden === null && heroNormal.display !== 'none', heroNormal);

    section('B. 探索页：关键词屏蔽（含 aria-label 里的标题）');
    await setConfig({ clean: { keywords: 'cat' } });
    await sleep(1200);
    const kw = await cardInfo('cardKw');
    const heroKw = await cardInfo('heroKw');
    check('探索卡片描述含关键词被隐藏', kw.hidden === 'keyword' && kw.display === 'none' && kw.reason === 'cat', kw);
    check('hero 卡片标题只在 aria-label 里也能命中关键词', heroKw.hidden === 'keyword' && heroKw.display === 'none' && heroKw.reason === 'cat', heroKw);
    const stExplore = await getState();
    check(`ST_GET_STATE：版本 ${VERSION} / host / 统计正确`, stExplore && stExplore.ok && stExplore.version === VERSION && stExplore.host === '127.0.0.1', stExplore && { version: stExplore.version, host: stExplore.host, clean: stExplore.clean });
    check('探索页隐藏 5 张（广告 2 / 直播 1 / 关键词 2），共 9 张，登录弹窗已关 1 次', stExplore && stExplore.clean && stExplore.clean.ad === 2 && stExplore.clean.live === 1 && stExplore.clean.keyword === 2 && stExplore.clean.total === 5 && stExplore.clean.cards === 9 && stExplore.clean.loginClosed === 1, stExplore && stExplore.clean);
    check('工具栏角标数字 = 5', (await getBadge()) === '5', await getBadge());

    section('C. 年龄/登录提示变体（#login-modal 无叉号，只有「跳过」）：点页面自带「跳过」');
    await page.send('Page.navigate', { url: base + '/explore-agegate' });
    await waitFor(() => page.evaluate(`document.readyState === 'complete' && !!document.querySelector('#login-modal .skip-btn')`), 10000, 150);
    await sleep(1300);
    const ageGate = await page.evaluate(`({ gone: document.getElementById('login-modal') === null, skipped: window.__ageGateSkipped === true })`);
    check('点「跳过」后弹窗节点由页面自己移除', ageGate.gone && ageGate.skipped, ageGate);
    const stAgeGate = await getState();
    check('ST_GET_STATE：loginClosed 记为 1 次', stAgeGate && stAgeGate.ok && stAgeGate.clean && stAgeGate.clean.loginClosed === 1, stAgeGate && stAgeGate.clean);

    section('D. 详情页 /@user/video/<id>：当前视频描述与相关推荐');
    await page.send('Page.navigate', { url: base + '/@tester/video/7710194664908901640' });
    await waitFor(() => page.evaluate(`document.readyState === 'complete' && !!document.getElementById('mainVideo')`), 10000, 150);
    await sleep(1400);
    let stDetail = await getState();
    check('当前视频描述不含关键词：即使下一条预加载描述含关键词也不拦截', stDetail && stDetail.ok && stDetail.clean && stDetail.clean.blocked === '' && (await page.evaluate(`!document.getElementById('st-video-veil')`)) === true, stDetail && stDetail.clean);
    const relKw = await cardInfo('relKw');
    const relNormal = await cardInfo('relNormal');
    check('相关推荐卡片 title 属性含关键词被隐藏', relKw.hidden === 'keyword' && relKw.display === 'none' && relKw.reason === 'cat', relKw);
    check('相关推荐普通卡片不隐藏', relNormal.hidden === null && relNormal.display !== 'none', relNormal);
    check('详情页隐藏 1 张相关推荐，共 2 张', stDetail && stDetail.clean && stDetail.clean.total === 1 && stDetail.clean.cards === 2, stDetail && stDetail.clean);

    await page.evaluate(`document.getElementById('curDesc').textContent = 'cute cat dance'; true`);
    await waitFor(() => page.evaluate(`!!document.getElementById('st-video-veil')`), 5000, 150);
    await sleep(500);
    stDetail = await getState();
    const film = await page.evaluate(`(() => ({ veil: !!document.getElementById('st-video-veil'), notice: !!document.getElementById('st-video-notice'), paused: document.getElementById('mainVideo').paused, hint: (document.querySelector('#st-video-veil .st-veil-hint') || {}).textContent || '', reason: (document.querySelector('#st-video-veil .st-veil-reason') || {}).textContent || '' }))()`);
    check('当前视频描述命中关键词：出现遮罩 + 顶部提示条并暂停视频', film.veil && film.notice && film.paused === true && film.reason.includes('cat'), film);
    check('遮罩底部品牌行在 TikTok 域名下显示「TikTok 网页净化」', film.hint.includes('TikTok') || film.hint.includes('刷停'), film.hint);
    check('状态 blocked=cat，角标 = 隐藏 1 + 拦截 1 = 2', stDetail && stDetail.clean && stDetail.clean.blocked === 'cat' && (await getBadge()) === '2', { clean: stDetail && stDetail.clean, badge: await getBadge() });

    await page.evaluate(`document.querySelector('#st-video-veil .st-veil-watch').click(); true`);
    await waitFor(() => page.evaluate(`!document.getElementById('st-video-veil')`), 4000, 150);
    await sleep(600);
    stDetail = await getState();
    check('点「仍然观看」后遮罩消失、blocked 清空、视频恢复播放', stDetail && stDetail.clean && stDetail.clean.blocked === '' && (await page.evaluate(`document.getElementById('mainVideo').paused === false`)) === true, { clean: stDetail && stDetail.clean, paused: await page.evaluate(`document.getElementById('mainVideo').paused`) });

    section('E. 搜索页：无稳定类名的搜索视频卡（div:has(> [data-e2e="search-card-desc"])）');
    await setConfig({ clean: { keywords: 'cat' } });
    await page.send('Page.navigate', { url: base + '/search' });
    await waitFor(() => page.evaluate(`document.readyState === 'complete' && !!document.getElementById('searchKw')`), 10000, 150);
    await sleep(1300);
    const sKw = await cardInfo('searchKw');
    const sNormal = await cardInfo('searchNormal');
    const stSearch = await getState();
    check('搜索视频卡描述含关键词被隐藏', sKw.hidden === 'keyword' && sKw.display === 'none' && sKw.reason === 'cat', sKw);
    check('搜索普通视频卡不隐藏', sNormal.hidden === null && sNormal.display !== 'none', sNormal);
    check('搜索页统计：隐藏 1 / 共 2 张卡片', stSearch && stSearch.clean && stSearch.clean.total === 1 && stSearch.clean.cards === 2, stSearch && stSearch.clean);
  } finally {
    try { if (page) page.close(); } catch (err) { /* ignore */ }
    try { if (popup) popup.close(); } catch (err) { /* ignore */ }
    if (process.platform === 'win32' && proc.pid) { try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {} }
    else { try { proc.kill(); } catch (err) { /* ignore */ } }
    try { server.server.close(); } catch (err) { /* ignore */ }
  }
  console.log(`\n========== TikTok 夹具 E2E 结果：PASS ${passCount} / FAIL ${failCount} ==========`);
  if (failCount > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('E2E 异常：', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});