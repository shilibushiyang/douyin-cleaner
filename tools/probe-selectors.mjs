#!/usr/bin/env node
/* 精确选择器与文案探针：从真实抖音页面的 DOM 与已加载 JS 资源中提取（独立临时 profile） */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.4402.78';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function httpJson(url, method = 'GET') { const r = await fetch(url, { method }); return r.json(); }
async function waitFor(fn, ms = 20000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(250); } return null; }
class CDP {
  constructor(ws) { this.ws = new WebSocket(ws); this.id = 0; this.p = new Map(); this.reqIds = new Map(); }
  async open() {
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id) { const h = this.p.get(m.id); if (!h) return; this.p.delete(m.id); m.error ? h.reject(new Error(m.error.message)) : h.resolve(m.result); return; }
      if (m.method === 'Network.responseReceived') {
        const u = m.params.response?.url || '';
        if ((m.params.type === 'Script' || (m.params.response?.mimeType || '').includes('javascript')) && this.reqIds.size < 120) this.reqIds.set(m.params.requestId, u);
      }
    };
  }
  send(method, params = {}) { const id = ++this.id; return new Promise((res, rej) => { this.p.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
  close() { try { this.ws.close(); } catch (e) {} }
}

const profile = path.join(os.tmpdir(), 'st_selector_prof_' + Date.now());
const proc = spawn(EDGE, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled',
  `--user-data-dir=${profile}`, '--user-agent=' + UA, '--remote-debugging-port=0', '--window-size=1440,960', '--lang=zh-CN',
  '--autoplay-policy=no-user-gesture-required', '--no-proxy-server', 'about:blank',
], { stdio: 'ignore' });

try {
  const port = await waitFor(() => { const f = path.join(profile, 'DevToolsActivePort'); if (!fs.existsSync(f)) return null; return Number(fs.readFileSync(f, 'utf8').split(/\r?\n/)[0]) || null; });
  const base = `http://127.0.0.1:${port}`;
  const t = await httpJson(`${base}/json/new?${encodeURIComponent('https://www.douyin.com/jingxuan')}`, 'PUT');
  const c = new CDP(t.webSocketDebuggerUrl); await c.open(); await c.send('Page.enable'); await c.send('Runtime.enable'); await c.send('Network.enable');
  await c.send('Page.navigate', { url: 'https://www.douyin.com/jingxuan' });
  await sleep(9000);

  const domInfo = await c.eval(`(() => {
    const shortChain = (el) => {
      const arr = [];
      let cur = el;
      for (let i = 0; i < 6 && cur && cur !== document.body; i++, cur = cur.parentElement) {
        arr.push(cur.tagName.toLowerCase() + (cur.getAttribute('data-e2e') ? '[data-e2e=' + cur.getAttribute('data-e2e') + ']' : '') + '.' + (typeof cur.className === 'string' ? cur.className.trim().split(/\\s+/).slice(0, 3).join('.') : ''));
      }
      return arr;
    };
    // 小游戏红色点：找左侧导航里文本包含小游戏的元素向上找容器
    const allSpans = Array.from(document.querySelectorAll('span, div'));
    const miniGameLabel = allSpans.find(el => el.children.length === 0 && (el.textContent || '').trim() === '小游戏');
    let miniGameBox = miniGameLabel;
    for (let i = 0; i < 4 && miniGameBox; i++) {
      const html = miniGameBox.outerHTML || '';
      if (html.length > 900) break;
      miniGameBox = miniGameBox.parentElement;
    }
    // 小红点候选：左上角到 180px 范围内、尺寸 <= 14px、背景色偏红或 class 含 dot/badge/red
    const dotCandidates = allSpans.filter(el => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.width > 16 || r.height > 16 || r.left > 190 || r.top > 820) return false;
      const cs = getComputedStyle(el);
      return /badge|dot|red|notice|unread|point/i.test((el.className || '').toString()) || (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)');
    }).slice(0, 12).map(el => ({ html: el.outerHTML.slice(0, 300), chain: shortChain(el), rect: [Math.round(el.getBoundingClientRect().left), Math.round(el.getBoundingClientRect().top), Math.round(el.getBoundingClientRect().width)], bg: getComputedStyle(el).backgroundColor }));

    // 顶栏 充钻石 / 壁纸 / 通知 / 消息
    const topItems = ['充钻石', '壁纸', '通知', '消息', '投稿'].map(txt => {
      const el = allSpans.find(e => e.children.length === 0 && (e.textContent || '').trim() === txt);
      if (!el) return { txt, found: false };
      let box = el;
      for (let i = 0; i < 3 && box.parentElement && box.parentElement.innerText.trim().length <= 12; i++) box = box.parentElement;
      return { txt, found: true, html: box.outerHTML.slice(0, 600), chain: shortChain(box), e2e: box.getAttribute('data-e2e') || (box.parentElement && box.parentElement.getAttribute('data-e2e')) };
    });

    const dlLinks = Array.from(document.querySelectorAll('a')).filter(a => /下载抖音|客户端/.test((a.innerText || '').trim())).map(a => ({ text: a.innerText.trim().slice(0, 20), href: a.getAttribute('href'), chain: shortChain(a), html: a.outerHTML.slice(0, 400) }));

    return { title: document.title, miniGameHtml: miniGameBox ? miniGameBox.outerHTML.slice(0, 1200) : '', dotCandidates, topItems, dlLinks };
  })()`);
  console.log('=== DOM INFO ===');
  console.log(JSON.stringify(domInfo, null, 2));

  // 点击第一张卡片打开详情（点完取消教学层也抓一次教学层 DOM）
  const pt = await c.eval(`(() => { const c = document.querySelectorAll('.discover-video-card-item')[0]; const r = c.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height*0.3 }; })()`);
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await sleep(4500);
  const guideInfo = await c.eval(`(() => {
    const all = Array.from(document.querySelectorAll('button, div, span'));
    const btn = all.find(el => (el.tagName === 'BUTTON' || getComputedStyle(el).cursor === 'pointer') && /^(我知道了|知道了|立即体验|知道了，开始体验)$/.test((el.innerText || '').trim()));
    let guideBox = btn;
    for (let i = 0; i < 5 && guideBox && guideBox.parentElement; i++) {
      if (/滚动|键盘|鼠标|上下/.test(guideBox.innerText || '') && (guideBox.innerText || '').length < 200) break;
      guideBox = guideBox.parentElement;
    }
    const bottomControls = Array.from(document.querySelectorAll('div, span, button')).filter(el => el.children.length === 0 && /^(连播|清屏|智能|倍速|弹幕)$/.test((el.textContent || '').trim())).map(el => ({ text: el.textContent.trim(), html: (el.parentElement || el).outerHTML.slice(0, 450) }));
    return {
      guideBtnFound: !!btn,
      guideBtnOuter: btn ? btn.outerHTML.slice(0, 400) : '',
      guideBoxOuter: guideBox ? guideBox.outerHTML.slice(0, 2200) : '',
      bottomControls,
    };
  })()`);
  console.log('=== GUIDE & CONTROLS ===');
  console.log(JSON.stringify(guideInfo, null, 2));

  // 从加载的 JS 资源里找「长时间无操作」「自动暂停」「我知道了」的原始字符串上下文
  const needles = ['长时间无操作', '无操作', '继续播放', '继续观看', '我知道了'];
  const hits = [];
  let scanned = 0;
  for (const [reqId, url] of c.reqIds.entries()) {
    if (hits.length >= 25) break;
    try {
      const body = await c.send('Network.getResponseBody', { requestId: reqId });
      const text = body.body || '';
      if (text.length < 1000) continue;
      scanned += 1;
      for (const needle of needles) {
        let idx = text.indexOf(needle);
        let count = 0;
        while (idx >= 0 && count < 3 && hits.length < 25) {
          hits.push({ needle, url: url.slice(0, 110), context: text.slice(Math.max(0, idx - 280), idx + 320) });
          idx = text.indexOf(needle, idx + needle.length);
          count += 1;
        }
      }
    } catch (e) {}
  }
  console.log('=== JS STRING HITS (scanned ' + scanned + ' scripts) ===');
  fs.writeFileSync(path.join(ROOT, 'tests/artifacts/js-string-hits.json'), JSON.stringify(hits, null, 2));
  for (const h of hits.slice(0, 18)) console.log(`[${h.needle}] ${h.url}\n  ${h.context}\n`);
  c.close();
} finally {
  try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
  await sleep(500);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  process.exit(0);
}
