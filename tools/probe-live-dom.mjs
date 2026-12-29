#!/usr/bin/env node
/* 真实站点 DOM 探针（独立 profile，不动用户浏览器会话；抖音直连，TikTok 走系统代理） */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argVal = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const EXT_DIR = argVal('--ext', path.join(ROOT, 'extension'));
const TAG = argVal('--tag', 'run');
const MODE = argVal('--mode', 'douyin');
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.4402.78';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
async function waitFor(fn, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const v = await fn(); if (v) return v; } catch (e) {}
    await sleep(250);
  }
  return null;
}
class CDP {
  constructor(ws) { this.ws = new WebSocket(ws); this.id = 0; this.p = new Map(); }
  async open() {
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (!m.id) return;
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

const testExt = path.join(os.tmpdir(), 'st_dom_ext_' + Date.now());
copyDirSync(EXT_DIR, testExt);
const m = JSON.parse(fs.readFileSync(path.join(testExt, 'manifest.json'), 'utf8'));
// 让弹窗可以通过扩展页加载，页面按真实域名注入（抖音直连、TikTok 走代理）
fs.writeFileSync(path.join(testExt, 'manifest.json'), JSON.stringify(m, null, 2));

const profile = path.join(os.tmpdir(), `st_live_${MODE}_profile`);
const netArgs = MODE === 'tiktok'
  ? ['--proxy-server=http://127.0.0.1:7890']
  : ['--no-proxy-server'];
const proc = spawn(EDGE, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled',
  '--disable-features=DisableLoadExtensionCommandLineSwitch',
  `--user-data-dir=${profile}`, `--disable-extensions-except=${testExt}`, `--load-extension=${testExt}`,
  `--user-agent=${UA}`,
  '--remote-debugging-port=0', '--window-size=1440,960', '--lang=zh-CN',
  '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ...netArgs,
  'about:blank',
], { stdio: 'ignore' });

let c = null;
const outFile = path.join(ROOT, `tests/artifacts/probe-${MODE}-${TAG}.json`);
const out = { mode: MODE, netArgs };

try {
  const port = await waitFor(() => {
    const f = path.join(profile, 'DevToolsActivePort');
    if (!fs.existsSync(f)) return null;
    const l = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/);
    return l[0] ? Number(l[0]) : null;
  });
  const base = `http://127.0.0.1:${port}`;
  const targets = await httpJson(`${base}/json/list`);
  const pageT = targets.find((t) => t.type === 'page');
  c = new CDP(pageT.webSocketDebuggerUrl);
  await c.open();
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  const go = async (url, waitMs) => {
    await c.send('Page.navigate', { url }).catch(() => {});
    await sleep(waitMs);
    await waitFor(() => c.eval(`!!(document.body && document.documentElement && document.querySelectorAll('a').length > 5)`), 8000);
  };
  const shot = async (name) => {
    const s = await c.send('Page.captureScreenshot', { format: 'png' }).catch(() => null);
    if (s && s.data) fs.writeFileSync(path.join(ROOT, `tests/artifacts/probe-${name}-${TAG}.png`), Buffer.from(s.data, 'base64'));
  };
  const save = () => fs.writeFileSync(outFile, JSON.stringify(out, null, 2));

  if (MODE === 'douyin') {
    await go('https://www.douyin.com/jingxuan', 8000);
    await c.send('Page.bringToFront').catch(() => {});
    out.jingxuan = await c.eval(`(() => {
      const cards = Array.from(document.querySelectorAll('.discover-video-card-item'));
      const first = cards[0];
      const texts = Array.from(document.querySelectorAll('a, button, [role="button"]')).map(el => ({ tag: el.tagName, text: (el.innerText || '').trim().slice(0, 30), e2e: el.getAttribute('data-e2e'), href: (el.getAttribute('href') || '').slice(0, 60), cls: (el.className || '').toString().slice(0, 60), hidden: getComputedStyle(el).display === 'none' })).filter(x => x.text && x.text.length <= 20);
      const dlRelated = texts.filter(x => /下载|客户端|电脑版|获取应用|壁纸/.test(x.text));
      return {
        title: document.title, href: location.href, cardCount: cards.length,
        firstCardHtml: first ? first.outerHTML.slice(0, 1600) : '',
        bodyOverflow: document.body ? getComputedStyle(document.body).overflow : 'no-body',
        loginPanels: document.querySelectorAll('div[id^="login-full-panel-"]').length,
        dlRelated: dlRelated.slice(0, 20),
        allE2e: Array.from(new Set(Array.from(document.querySelectorAll('[data-e2e]')).map(e => e.getAttribute('data-e2e')))).slice(0, 80),
        hiddenBySt: document.querySelectorAll('[data-st-hidden]').length,
      };
    })()`).catch(e => ({ err: String(e) }));
    save();

    const rect2 = await c.eval(`(() => { const c = document.querySelectorAll('.discover-video-card-item')[1]; if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + Math.min(120, r.height/2) }; })()`).catch(() => null);
    if (rect2) {
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect2.x, y: rect2.y });
      await sleep(2400);
      out.jingxuanHover = await c.eval(`(() => {
        const cards = Array.from(document.querySelectorAll('.discover-video-card-item'));
        const c = cards[1];
        const allV = Array.from(document.querySelectorAll('video')).map(v => { const r = v.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), paused: v.paused, muted: v.muted, vol: +Number(v.volume).toFixed(2), rs: v.readyState, src: (v.currentSrc || v.src || '').slice(0, 30), cls: (v.className || '').toString().slice(0, 60) }; });
        return { cardHtmlAfterHover: c ? c.outerHTML.slice(0, 2200) : '', cardCanvasCount: c ? c.querySelectorAll('canvas').length : 0, allVideos: allV };
      })()`).catch(e => ({ err: String(e) }));
    }
    await shot('jingxuan-hover');
    save();

    // 推荐流首页（/recommend 或 /?recommend）
    await go('https://www.douyin.com/discover', 8000);
    out.recommend = await c.eval(`(() => {
      const vids = Array.from(document.querySelectorAll('video')).map(v => { const r = v.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), paused: v.paused, muted: v.muted, vol: +Number(v.volume).toFixed(2), rs: v.readyState, src: (v.currentSrc || v.src || '').slice(0, 24), cls: (v.className || '').toString().slice(0, 60), parentCls: (v.parentElement && v.parentElement.className || '').toString().slice(0, 80) }; });
      return {
        title: document.title, href: location.href,
        bodyOverflow: document.body ? getComputedStyle(document.body).overflow : 'no-body',
        loginPanels: document.querySelectorAll('div[id^="login-full-panel-"]').length,
        loginIframe: document.querySelectorAll('.douyin_login_iframe').length,
        bodyStyle: document.body ? document.body.getAttribute('style') : '',
        videos: vids,
        e2e: Array.from(new Set(Array.from(document.querySelectorAll('[data-e2e]')).map(e => e.getAttribute('data-e2e')))).slice(0, 80),
        hiddenBySt: document.querySelectorAll('[data-st-hidden]').length,
      };
    })()`).catch(e => ({ err: String(e) }));
    await shot('recommend');
    save();

    // 搜索页（看登录弹窗是否自动关闭、页面是否可交互）
    await go('https://www.douyin.com/search/%E7%8C%AB', 9500);
    await c.send('Page.bringToFront').catch(() => {});
    out.search = await c.eval(`(() => {
      const fixed = Array.from(document.querySelectorAll('div')).filter(d => { const s = getComputedStyle(d); return (s.position === 'fixed' || s.position === 'absolute') && s.zIndex !== 'auto' && Number(s.zIndex) > 1000 && d.getBoundingClientRect().width > 300; }).slice(0, 8).map(d => ({ id: d.id, cls: (d.className || '').toString().slice(0, 80), z: getComputedStyle(d).zIndex, w: Math.round(d.getBoundingClientRect().width), h: Math.round(d.getBoundingClientRect().height), text: (d.innerText || '').slice(0, 80), display: getComputedStyle(d).display }));
      return {
        title: document.title, href: location.href,
        bodyOverflow: document.body ? getComputedStyle(document.body).overflow : 'no-body', bodyStyle: document.body ? document.body.getAttribute('style') : '',
        loginPanelCount: document.querySelectorAll('div[id^="login-full-panel-"]').length,
        loginIframeCount: document.querySelectorAll('.douyin_login_iframe').length,
        highZFixed: fixed,
        e2e: Array.from(new Set(Array.from(document.querySelectorAll('[data-e2e]')).map(e => e.getAttribute('data-e2e')))).slice(0, 80),
        searchResultCards: document.querySelectorAll('.search-result-card').length,
        liCount: document.querySelectorAll('li').length,
        liSamples: Array.from(document.querySelectorAll('li')).slice(0, 10).map(li => ({ cls: (li.className || '').toString().slice(0, 60), text: (li.innerText || '').slice(0, 40), hasImg: !!li.querySelector('img,video,canvas') })),
        scrollHeight: document.documentElement.scrollHeight,
        scrollTest: (() => { const y0 = window.scrollY; window.scrollTo(0, 300); const y1 = window.scrollY; window.scrollTo(0, y0); return { y0, y1 }; })(),
      };
    })()`).catch(e => ({ err: String(e) }));
    await shot('search');
    save();

    // 侧边栏结构与入口
    out.sidebar = await c.eval(`(() => {
      const imgs = Array.from(document.querySelectorAll('img[src*="jxWeakBtnBg"]')).map(i => ({ src: (i.src || '').slice(0, 80), parentCls: (i.parentElement && i.parentElement.className || '').toString().slice(0, 60) }));
      const svgPaths = Array.from(document.querySelectorAll('svg path[d^="M12.7929 22.2426"]')).map(p => ({ hiddenBySt: !!p.closest('[data-st-hidden]'), parentCls: p.closest('div') ? (p.closest('div').className || '').toString().slice(0, 50) : '' }));
      const navLinks = Array.from(document.querySelectorAll('a[href]')).filter(a => /jingxuan|follow|friend|user\\/self|live\\.douyin|download|discover/.test(a.getAttribute('href') || '') || /客户端|下载|直播|消息/.test((a.innerText || '').trim())).slice(0, 20).map(a => ({ href: (a.getAttribute('href') || '').slice(0, 50), text: (a.innerText || '').trim().slice(0, 30), e2e: a.getAttribute('data-e2e'), hiddenBySt: !!a.closest('[data-st-hidden]'), display: getComputedStyle(a).display, html: a.outerHTML.slice(0, 450) }));
      return { imgs, svgPaths, navLinks, downloadContainer: (() => { const el = document.getElementById('douyin-web-download-guide-container'); return el ? { display: getComputedStyle(el).display, h: el.getBoundingClientRect().height } : null; })() };
    })()`).catch(e => ({ err: String(e) }));
    save();
  } else {
    await go('https://www.tiktok.com/explore', 10000);
    await c.send('Page.bringToFront').catch(() => {});
    out.explore = await c.eval(`(() => ({
      href: location.href, title: document.title,
      exploreItems: document.querySelectorAll('[data-e2e="explore-item"]').length,
      heroCards: document.querySelectorAll('[data-e2e^="explore-hero-card-"]').length,
      videos: Array.from(document.querySelectorAll('video')).map(v => ({ w: Math.round(v.getBoundingClientRect().width), h: Math.round(v.getBoundingClientRect().height), paused: v.paused, muted: v.muted, vol: +Number(v.volume).toFixed(2), rs: v.readyState })),
      getAppDisplay: (() => { const el = document.querySelector('[data-e2e="side-nav-utilities-get-app"]'); return el ? getComputedStyle(el).display : 'absent'; })(),
      loginModalCount: document.querySelectorAll('#login-modal, [data-e2e="login-modal"]').length,
      bodyOverflow: document.body ? getComputedStyle(document.body).overflow : '',
      e2e: Array.from(new Set(Array.from(document.querySelectorAll('[data-e2e]')).map(e => e.getAttribute('data-e2e')))).slice(0, 60),
    }))()`).catch(e => ({ err: String(e) }));
    await shot('tiktok-explore');
    save();

    await go('https://www.tiktok.com/search?q=cat', 10000);
    await c.send('Page.bringToFront').catch(() => {});
    out.search = await c.eval(`(() => ({
      href: location.href, title: document.title,
      descCards: document.querySelectorAll('div:has(> [data-e2e="search-card-desc"])').length,
      oldSearchCards: document.querySelectorAll('[data-e2e="search-card-container"]').length,
      videos: Array.from(document.querySelectorAll('video')).map(v => ({ w: Math.round(v.getBoundingClientRect().width), h: Math.round(v.getBoundingClientRect().height), paused: v.paused, muted: v.muted, vol: +Number(v.volume).toFixed(2) })),
      loginModalCount: document.querySelectorAll('#login-modal, [data-e2e="login-modal"]').length,
      bodyOverflow: document.body ? getComputedStyle(document.body).overflow : '',
      e2e: Array.from(new Set(Array.from(document.querySelectorAll('[data-e2e]')).map(e => e.getAttribute('data-e2e')))).slice(0, 60),
    }))()`).catch(e => ({ err: String(e) }));
    await shot('tiktok-search');
    save();
  }

  console.log('saved', outFile);
} catch (err) {
  console.error('PROBE ERROR:', err && err.stack || err);
  out.error = String(err && err.stack || err);
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
} finally {
  try { if (c) c.close(); } catch (e) {}
  try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
  await sleep(500);
  try { fs.rmSync(testExt, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) {}
  process.exit(0);
}
