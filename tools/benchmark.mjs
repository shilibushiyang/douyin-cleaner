#!/usr/bin/env node
/*
 * 刷停 · 性能 / 启动防闪 / 弹窗尺寸基准测量工具
 *
 * 离线确定性测量（不依赖外网）：
 *   node tools/benchmark.mjs --label v0.3.5
 * 真实站点 DOM 诊断（可选，需联网）：
 *   node tools/benchmark.mjs --label v0.3.5 --live
 *
 * 输出 JSON 到 tests/artifacts/benchmark-<label>[-live].json，并打印摘要。
 */
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFixtureServer } from '../tests/fixtures/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EXT = path.join(ROOT, 'extension');
const OUT = path.join(ROOT, 'tests', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });

const args = process.argv.slice(2);
const argVal = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const LABEL = argVal('--label', 'run');
const LIVE = args.includes('--live');
const EXT_DIR = argVal('--ext', EXT);
const VERSION = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8')).version;
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (msg) => { try { fs.appendFileSync(path.join(OUT, 'bench-steps.log'), new Date().toISOString() + ' ' + msg + '\n'); } catch (e) {} };

function buildStressHtml() {
  const cards = [];
  // 220 张普通卡片 + 12 张广告/直播 + 若干 TikTok 结构卡片，模拟真实瀑布流规模
  for (let i = 0; i < 220; i += 1) {
    const cls = i % 2 === 0 ? 'search-result-card' : 'discover-video-card-item';
    cards.push(`<div class="${cls}" id="c${i}" style="width:220px;height:260px;display:inline-block;margin:6px;vertical-align:top;border:1px solid #ddd">
      <img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="200" height="180">
      <div class="title">日常分享视频 第 ${i} 条</div>
      <span class="author">作者${i}</span>
    </div>`);
  }
  for (let i = 0; i < 8; i += 1) {
    cards.push(`<div class="search-result-card" id="ad${i}" style="width:220px;height:260px;display:inline-block;margin:6px">
      <img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="200" height="180">
      <span class="badge">${i % 2 === 0 ? '广告' : '直播中'}</span><div>推广内容 ${i}</div>
    </div>`);
  }
  for (let i = 0; i < 24; i += 1) {
    cards.push(`<div class="tt-wrap" style="width:220px;height:260px;display:inline-block;margin:6px">
      <div data-e2e="search-card-desc">TikTok title ${i}</div>
      <img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="200" height="180">
    </div>`);
  }
  const fillers = Array.from({ length: 2500 }, (_, i) => `<span class="filler-${i % 7}" data-k="${i}">文本${i}</span>`).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>stress</title>
  <style>body{margin:0;font:12px sans-serif}.progress{width:120px;height:3px;background:#eee}.progress i{display:block;height:100%;width:40%;background:#fe2c55}</style></head>
  <body>
    <header><nav id="nav"><a href="/">首页</a><span id="liveNav">直播</span><span class="dot-badge">3</span></nav></header>
    <div id="douyin-web-download-guide-container" style="height:48px;background:#eee">下载抖音电脑版</div>
    <div id="churnBox"><div class="player"><div class="progress"><i id="bar"></i></div><span id="timeText">00:01</span></div></div>
    <main id="cards">${cards.join('\n')}</main>
    <div id="fillers" style="display:none">${fillers}</div>
    <div id="bottomSpace" style="height:1200px"></div>
    <video id="offV" src="/test.webm" muted preload="auto" style="width:240px;height:180px;display:block"></video>
    <script>
      window.__churn = { mutations: 0, markMutations: 0, removeAddCycles: 0, frames: 0, bannerVisibleFrames: 0, t0: performance.now() };
      const mo = new MutationObserver((ms) => {
        window.__churn.mutations += ms.length;
        for (const m of ms) {
          if (m.type === 'attributes' && m.target && m.target.hasAttribute && m.target.hasAttribute('data-st-hidden')) {
            window.__churn.markMutations += 1;
          }
        }
      });
      mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'data-st-hidden'] });
      const dl = document.getElementById('douyin-web-download-guide-container');
      function frame(t) {
        window.__churn.frames += 1;
        if (dl && getComputedStyle(dl).display !== 'none' && t < 1500) window.__churn.bannerVisibleFrames += 1;
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
      // 模拟抖音播放器进度条 class / 文本 / 节点高频变动（每 40ms 一次 class，每 120ms 一次节点增删）
      let n = 0;
      setInterval(() => {
        n += 1;
        const bar = document.getElementById('bar');
        if (bar) bar.className = 'p-' + (n % 30);
        const tt = document.getElementById('timeText');
        if (tt) tt.firstChild.nodeValue = '00:' + String(n % 60).padStart(2, '0');
      }, 40);
      setInterval(() => {
        const box = document.getElementById('churnBox');
        if (!box) return;
        const d = document.createElement('div');
        d.className = 'toast-item';
        d.textContent = 'x' + Math.random();
        box.appendChild(d);
        setTimeout(() => d.remove(), 60);
      }, 120);
    </script>
  </body></html>`;
}

function startStressServer(fixtureBase) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/stress.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(buildStressHtml());
        return;
      }
      // 代理视频等媒体请求到 fixture server
      const target = fixtureBase + (req.url || '/');
      fetch(target, { headers: req.headers.range ? { range: req.headers.range } : {} })
        .then(async (r) => {
          const buf = Buffer.from(await r.arrayBuffer());
          const headers = { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
          const cr = r.headers.get('content-range');
          if (cr) headers['Content-Range'] = cr;
          res.writeHead(r.status, headers);
          res.end(buf);
        })
        .catch(() => { res.writeHead(502); res.end(); });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function httpJson(url, method = 'GET') {
  const res = await fetch(url, { method });
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { return text; }
}

async function waitFor(fn, timeoutMs = 15000, interval = 150) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) { /* retry */ }
    await sleep(interval);
  }
  return null;
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.logs = [];
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('ws error'));
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.logs.push('EXC: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || ''));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.logs.push('ERR: ' + (msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

function copyDirSync(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDirSync(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

function makeTestExt() {
  const dir = path.join(os.tmpdir(), 'st_bench_ext_' + Date.now());
  copyDirSync(EXT_DIR, dir);
  const m = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  m.content_scripts[0].matches = ['http://127.0.0.1/*', 'https://www.douyin.com/*', 'https://www.tiktok.com/*'];
  m.host_permissions = ['https://www.douyin.com/*', 'https://www.tiktok.com/*', 'http://127.0.0.1/*'];
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m, null, 2));
  return dir;
}

async function metricMap(cdp) {
  await cdp.send('Performance.enable');
  const { metrics } = await cdp.send('Performance.getMetrics');
  const out = {};
  for (const m of metrics) out[m.name] = m.value;
  return out;
}

function diffMetrics(a, b, seconds) {
  const pick = (k) => +((b[k] || 0) - (a[k] || 0)).toFixed(4);
  return {
    windowSec: +seconds.toFixed(2),
    taskMs: Math.round(pick('TaskDuration') * 1000),
    scriptMs: Math.round(pick('ScriptDuration') * 1000),
    layoutMs: Math.round(pick('LayoutDuration') * 1000),
    recalcStyleMs: Math.round(pick('RecalcStyleDuration') * 1000),
    layoutCount: pick('LayoutCount'),
    recalcStyleCount: pick('RecalcStyleCount'),
    jsHeapDeltaKB: Math.round(pick('JSHeapUsedSize') / 1024),
    jsHeapUsedMB: +((b.JSHeapUsedSize || 0) / 1048576).toFixed(2),
  };
}

async function run() {
  step('enter run');
  const fixture = await startFixtureServer();
  step('fixture ok');
  const fixtureBase = `http://127.0.0.1:${fixture.port}`;
  const stress = await startStressServer(fixtureBase);
  step('stress server ok');
  const stressBase = `http://127.0.0.1:${stress.port}`;
  const testExt = makeTestExt();
  step('makeTestExt ok');
  const profile = path.join(os.tmpdir(), 'st_bench_prof_' + Date.now());
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-features=DisableLoadExtensionCommandLineSwitch',
    `--user-data-dir=${profile}`,
    `--disable-extensions-except=${testExt}`,
    `--load-extension=${testExt}`,
    '--remote-debugging-port=0', '--no-proxy-server',
    '--window-size=1440,960', '--lang=zh-CN',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    'about:blank',
  ], { stdio: 'ignore' });

  step('spawned edge pid=' + proc.pid + ' testExt=' + testExt);
  const report = { label: LABEL, version: VERSION, offline: {}, live: {} };
  let page = null;
  let popup = null;
  try {
    const port = await waitFor(() => {
      const f = path.join(profile, 'DevToolsActivePort');
      if (!fs.existsSync(f)) return null;
      const l = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/);
      return l[0] ? Number(l[0]) : null;
    }, 20000);
    const baseUrl = `http://127.0.0.1:${port}`;
    const newTarget = (url) => httpJson(`${baseUrl}/json/new?${encodeURIComponent(url)}`, 'PUT');

    // 找扩展 ID
    let extId = '';
    const deadline = Date.now() + 20000;
    while (!extId && Date.now() < deadline) {
      const list = await httpJson(`${baseUrl}/json/list`);
      const ids = [...new Set(list.filter((t) => (t.url || '').startsWith('chrome-extension://')).map((t) => new URL(t.url).host))];
      for (const id of ids) {
        const t = await newTarget(`chrome-extension://${id}/popup/popup.html`);
        const c = new CDP(t.webSocketDebuggerUrl);
        await c.open();
        await sleep(350);
        const ok = await c.eval(`!!document.getElementById('siteHost') && chrome.runtime.getManifest().version === ${JSON.stringify(VERSION)}`).catch(() => false);
        if (ok) {
          extId = id;
          popup = c;
          popup.targetId = t.id;
          break;
        }
        c.close();
        await httpJson(`${baseUrl}/json/close/${t.id}`);
      }
      if (!extId) await sleep(300);
    }
    if (!extId) throw new Error('extension popup not found');

    step('found extId=' + extId);
    const pt = await newTarget('about:blank');
    page = new CDP(pt.webSocketDebuggerUrl);
    await page.open();
    await page.send('Page.enable');
    await page.send('Runtime.enable');

    // ---------- 1. 重负载页面 12 秒持续测量 ----------
    await page.send('Page.navigate', { url: `${stressBase}/stress.html` });
    await waitFor(() => page.eval(`document.readyState === 'complete' && !!document.getElementById('ad0')`), 10000);
    await sleep(1200); // 等扩展首轮扫描完成

    step('stress loaded');
    const beforeReset = await page.eval(`(() => {
      window.__churn.mutations = 0; window.__churn.markMutations = 0;
      document.querySelectorAll('[data-st-hidden]').forEach(el => el.__seenMark = true);
      return document.querySelectorAll('[data-st-hidden]').length;
    })()`);
    // 统计重扫中“先移除再挂回”的次数：hook 页面 MutationObserver 记录 removeAttribute 序列
    await page.eval(`(() => {
      window.__attrRemovals = 0;
      const orig = Element.prototype.removeAttribute;
      // 主世界 hook 不影响隔离世界，这里用 MO 观察 attribute 新旧值（attributeOldValue）统计隐藏标记被清空的次数
      window.__clearEvents = 0;
      const mo = new MutationObserver((ms) => {
        for (const m of ms) {
          if (m.attributeName === 'data-st-hidden' && m.oldValue && m.target.getAttribute('data-st-hidden') === m.oldValue) window.__clearEvents += 1;
          else if (m.attributeName === 'data-st-hidden' && m.oldValue) window.__clearEvents += 1;
        }
      });
      mo.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-st-hidden'], attributeOldValue: true });
      window.__moClear = mo;
    })()`);
    await page.send('Performance.enable');
    const m0 = await metricMap(page);
    const dc0 = await page.send('Memory.getDOMCounters');
    const t0 = Date.now();
    await sleep(12000);
    const elapsed = (Date.now() - t0) / 1000;
    const m1 = await metricMap(page);
    const dc1 = await page.send('Memory.getDOMCounters');
    const churn = await page.eval(`(() => {
      window.__moClear.disconnect();
      return { mutations: window.__churn.mutations, clearAndRemountEvents: window.__clearEvents, hiddenNow: document.querySelectorAll('[data-st-hidden]').length, bannerVisibleFrames: window.__churn.bannerVisibleFrames, initialHidden: ${beforeReset} };
    })()`);
    report.offline.stress12s = { ...diffMetrics(m0, m1, elapsed), domNodes: dc1.nodes, jsEventListenersDelta: dc1.jsEventListeners - dc0.jsEventListeners, ...churn };

    step('stress12s done');
    // 关键词打开后的压力（30 个关键词，含 5 个正则）
    const kws = Array.from({ length: 25 }, (_, i) => '不存在词' + i).concat(['/^第\\d+集/', '/好物/i', '/^EP\\d+$/', '推广', '测评']);
    await page.eval(`(async () => { await chrome.storage.local.set({ stConfig: Object.assign({}, ((await chrome.storage.local.get('stConfig')).stConfig), { clean: Object.assign({}, (await chrome.storage.local.get('stConfig')).stConfig.clean, { keywords: ${JSON.stringify(kws.join('\n'))}) }) }); })()`).catch(() => {});
    // 在 popup 上下文设置 storage（页面上下文无 chrome.storage）
    await popup.eval(`(async () => { const { stConfig } = await chrome.storage.local.get('stConfig'); stConfig.clean.keywords = ${JSON.stringify(kws.join('\n'))}; await chrome.storage.local.set({ stConfig }); })()`);
    await sleep(900);
    await page.eval(`(() => { window.__clearEvents = 0; window.__churn.mutations = 0; const mo = new MutationObserver((ms) => { for (const m of ms) if (m.attributeName === 'data-st-hidden' && m.oldValue) window.__clearEvents += 1; }); mo.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-st-hidden'], attributeOldValue: true }); window.__moClear = mo; })()`);
    const kw0 = await metricMap(page);
    const kt0 = Date.now();
    await sleep(12000);
    const kwElapsed = (Date.now() - kt0) / 1000;
    const kw1 = await metricMap(page);
    report.offline.stressWithKeywords12s = {
      ...diffMetrics(kw0, kw1, kwElapsed),
      ...await page.eval(`(() => { window.__moClear.disconnect(); return { mutations: window.__churn.mutations, clearAndRemountEvents: window.__clearEvents, hiddenNow: document.querySelectorAll('[data-st-hidden]').length }; })()`),
    };
    // 恢复空关键词
    await popup.eval(`(async () => { const { stConfig } = await chrome.storage.local.get('stConfig'); stConfig.clean.keywords = ''; await chrome.storage.local.set({ stConfig }); })()`);

    step('kw stress done');
    // ---------- 2. 弹窗在真实 384×600 视口约束下的表现与打开耗时 ----------
    // 重新以普通标签打开一个弹窗测量脚本就绪与首屏渲染耗时
    await page.send('Emulation.setDeviceMetricsOverride', { width: 384, height: 600, deviceScaleFactor: 1, mobile: false });
    const pTarget = await newTarget(`chrome-extension://${extId}/popup/popup.html`);
    const p2 = new CDP(pTarget.webSocketDebuggerUrl);
    await p2.open();
    await p2.send('Page.enable');
    await p2.send('Runtime.enable');
    await p2.send('Emulation.setDeviceMetricsOverride', { width: 384, height: 600, deviceScaleFactor: 1, mobile: false });
    await p2.send('Page.navigate', { url: `chrome-extension://${extId}/popup/popup.html?bench=${Date.now()}` });
    await waitFor(() => p2.eval(`document.readyState === 'complete' && document.getElementById('versionLabel') && document.getElementById('versionLabel').textContent !== ''`), 8000, 50);
    await sleep(1200);
    report.offline.popup600 = await p2.eval(`(() => {
      const de = document.documentElement;
      const main = document.querySelector('.main');
      const mr = main.getBoundingClientRect();
      const footer = document.querySelector('.footer');
      const lastSwitch = Array.from(document.querySelectorAll('.row[data-path] .switch')).pop();
      const rOf = (el) => el ? Math.round(el.getBoundingClientRect().bottom) : null;
      const sws = Array.from(document.querySelectorAll('.row[data-path] .switch'));
      return {
        scrollHeight: de.scrollHeight,
        clientHeight: de.clientHeight,
        scrollable: de.scrollHeight > de.clientHeight + 1,
        mainClientH: Math.round(mr.height),
        mainScrollH: main.scrollHeight,
        mainScrollable: main.scrollHeight > main.clientHeight + 1,
        footerBottom: rOf(footer),
        videoPanelTop: (() => { const el = document.getElementById('videoTitle'); return el ? Math.round(el.getBoundingClientRect().top) : null; })(),
        lastSwitchBottom: rOf(lastSwitch),
        visibleSwitchCountAt600: sws.filter((s) => { const r = s.getBoundingClientRect(); return r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1 && r.bottom <= 600; }).length,
        bgColor: getComputedStyle(document.body).backgroundColor,
        accentColor: getComputedStyle(document.querySelector('.switch[aria-checked="true"]')).backgroundColor,
      };
    })()`);
    const shot = await p2.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, `benchmark-popup-${LABEL}.png`), Buffer.from(shot.data, 'base64'));
    await httpJson(`${baseUrl}/json/close/${pTarget.id}`);
    p2.close();

    step('popup600 done');
    // ---------- 3. 真实站点诊断（可选） ----------
    if (LIVE) {
      const inspectPage = async (url, name, waitMs = 7000) => {
        const t = await newTarget(url);
        const c = new CDP(t.webSocketDebuggerUrl);
        await c.open();
        await c.send('Page.enable');
        await c.send('Runtime.enable');
        await sleep(waitMs);
        const info = await c.eval(`(async () => {
          const vids = Array.from(document.querySelectorAll('video')).map(v => {
            const r = v.getBoundingClientRect();
            let card = null;
            try { card = v.closest('.discover-video-card-item, .search-result-card, [data-e2e="search-card-container"], li'); } catch (e) {}
            return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), paused: v.paused, muted: v.muted, vol: +Number(v.volume).toFixed(2), src: (v.currentSrc || v.src || '').slice(0, 28), inCard: !!card, readyState: v.readyState };
          });
          const htmlCls = document.documentElement.className;
          const badges = Array.from(document.querySelectorAll('header *, nav *, [data-e2e="douyin-navigation"] *')).filter(el => el.children.length === 0 && /^\\d{1,2}$/.test((el.textContent || '').trim())).slice(0, 8).map(el => ({ text: el.textContent.trim(), cls: (el.className || '').toString().slice(0, 60), tag: el.tagName }));
          const dlCandidates = Array.from(document.querySelectorAll('a[download], [data-e2e="side-nav-utilities-get-app"], #douyin-web-download-guide-container')).map(el => ({ tag: el.tagName, download: el.getAttribute('download'), display: getComputedStyle(el).display }));
          return {
            href: location.href, title: document.title.slice(0, 60), htmlCls,
            domElements: document.getElementsByTagName('*').length,
            liCount: document.getElementsByTagName('li').length,
            videos: vids,
            hiddenBySt: Array.from(document.querySelectorAll('[data-st-hidden]')).map(el => ({ type: el.getAttribute('data-st-hidden'), reason: el.getAttribute('data-st-reason') })),
            cards: { discover: document.querySelectorAll('.discover-video-card-item').length, searchCard: document.querySelectorAll('.search-result-card').length, li: document.querySelectorAll('li').length, ttDescParent: document.querySelectorAll('div:has(> [data-e2e="search-card-desc"])').length, exploreItem: document.querySelectorAll('[data-e2e="explore-item"]').length },
            numericBadgesInNav: badges,
            downloadEls: dlCandidates,
            e2eSample: Array.from(document.querySelectorAll('[data-e2e]')).slice(0, 30).map(el => el.getAttribute('data-e2e')),
          };
        })()`).catch((e) => ({ error: String(e) }));
        // 测离屏/后台前指标 6 秒空闲开销
        const mA = await metricMap(c);
        const tA = Date.now();
        await sleep(6000);
        const mB = await metricMap(c);
        const dc = await c.send('Memory.getDOMCounters').catch(() => ({}));
        const idle6s = diffMetrics(mA, mB, (Date.now() - tA) / 1000);
        const shot = await c.send('Page.captureScreenshot', { format: 'png' }).catch(() => null);
        if (shot) fs.writeFileSync(path.join(OUT, `live-${name}-${LABEL}.png`), Buffer.from(shot.data, 'base64'));
        await httpJson(`${baseUrl}/json/close/${t.id}`);
        c.close();
        return { ...info, idle6s, domCounters: dc };
      };
      report.live.douyinHome = await inspectPage('https://www.douyin.com/', 'douyin-home', 9000);
      report.live.jingxuan = await inspectPage('https://www.douyin.com/jingxuan', 'douyin-jingxuan', 8000);
      report.live.tiktokExplore = await inspectPage('https://www.tiktok.com/explore', 'tiktok-explore', 9000);
    }

    report.offline.pageErrors = page.logs;
    report.offline.popupErrors = popup.logs;
  } catch (err) { step('CAUGHT ' + (err && err.stack || err)); throw err; } finally {
    step('entering finally');
    try { if (popup) await popup.send('Browser.close'); } catch (e) {}
    try { if (page) await page.send('Browser.close'); } catch (e) {}
    await sleep(800);
    try { if (page) page.close(); } catch (e) {}
    try { if (popup) popup.close(); } catch (e) {}
    try {
      if (proc && proc.pid) spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
      // Edge 启动器可能自重启换 PID：按临时 user-data-dir 目录名查找真实根浏览器进程并结束进程树
      const profBase = path.basename(profile).replace(/'/g, '');
      if (profBase && process.platform === 'win32') {
        const q = `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' -and $_.CommandLine -like '*${profBase}*' } | ForEach-Object { $_.ProcessId }`;
        const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', q], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        for (const line of out.split(/\r?\n/)) {
          const pid = Number(String(line).trim());
          if (pid > 0) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
        }
      }
    } catch (e) {}
    try { fixture.server.closeAllConnections && fixture.server.closeAllConnections(); fixture.server.close(); } catch (e) {}
    try { stress.server.closeAllConnections && stress.server.closeAllConnections(); stress.server.close(); } catch (e) {}
    await sleep(600);
    try { fs.rmSync(testExt, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) {}
    step('killed & closed');
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) {}
  }

  step('finally done');
  const outFile = path.join(OUT, `benchmark-${LABEL}${LIVE ? '-live' : ''}.json`);
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log('saved:', outFile);
}

run().catch((e) => { console.error(e); process.exit(1); });

