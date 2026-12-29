#!/usr/bin/env node
/*
 * 刷停 · 抖音网页净化（非官方）—— 商店宣传图 / 截图生成脚本
 *
 * 用无头 Microsoft Edge 把 HTML 排版渲染成 PNG：
 *   store-assets/screenshot-01-overview.png    1280×800
 *   store-assets/screenshot-02-cleanup.png     1280×800
 *   store-assets/screenshot-03-video.png       1280×800
 *   store-assets/screenshot-04-bilingual.png   1280×800
 *   store-assets/promo-440x280.png             440×280
 *   store-assets/promo-1400x560.png            1400×560
 *
 * 截图素材全部来自本项目 tests/artifacts/ 下的真实弹窗截图（v0.3.6）；
 * 页面部分为原创抽象界面示意（占位卡片 / 占位域名 www.xxx.com），
 * 不含真实网站页面、真实人物或任何第三方商标 / 图片。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'store-assets');
const ART = path.join(ROOT, 'tests', 'artifacts');
const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const EDGE = process.env.EDGE_PATH || EDGE_CANDIDATES.find((p) => fs.existsSync(p));
if (!EDGE) throw new Error('找不到 Microsoft Edge，可用 EDGE_PATH 环境变量指定 msedge.exe');

const FONT = `"Microsoft YaHei", "Segoe UI", "PingFang SC", Arial, sans-serif`;

const dataUrl = (rel) => 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, rel)).toString('base64');
const ICON = dataUrl('extension/icons/icon128.png');
const POPUP_GRID = dataUrl('tests/artifacts/headed-popup-zh-grid-v0.3.6.png');
const POPUP_KW = dataUrl('tests/artifacts/headed-popup-zh-keyword-v0.3.6.png');
const POPUP_EN = dataUrl('tests/artifacts/headed-popup-en-detail-v0.3.6.png');

// 公共深色底与光晕
const STAGE_BG = `
  background:
    radial-gradient(620px 460px at 88% 4%, rgba(254,44,85,.22), transparent 66%),
    radial-gradient(560px 440px at 98% 100%, rgba(37,244,238,.15), transparent 66%),
    linear-gradient(135deg, #0c0e15 0%, #151926 55%, #1a1220 100%);
`;

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: __W__px; height: __H__px; overflow: hidden; }
  body { font-family: ${FONT}; color: #f2f5fa; -webkit-font-smoothing: antialiased; background: #0c0e15; }
`;

function page(width, height, css, body) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS.replace('__W__', width).replace('__H__', height)}${css}</style></head><body>${body}</body></html>`;
}

/* ------------------------------------------------------------------ */
/* 01 · 总览（右侧真实弹窗截图）                                         */
/* ------------------------------------------------------------------ */
const s1Css = `
  .stage { position: relative; width: 1280px; height: 800px; padding: 0 62px; display: flex; align-items: center; gap: 30px; overflow: hidden; ${STAGE_BG} }
  .left { width: 636px; flex: 0 0 auto; }
  .brand { display: flex; align-items: center; gap: 16px; margin-bottom: 28px; }
  .brand img { width: 66px; height: 66px; border-radius: 16px; box-shadow: 0 10px 28px rgba(254,44,85,.28); }
  .name { font-size: 33px; font-weight: 800; letter-spacing: 3px; line-height: 1.12; }
  .brandEn { font-size: 13px; color: #98a0b6; letter-spacing: .6px; margin-top: 5px; }
  .pill { display: inline-flex; align-items: center; gap: 8px; padding: 7px 14px; border-radius: 999px; border: 1px solid rgba(37,244,238,.38); background: rgba(37,244,238,.09); color: #8ff6f2; font-size: 14px; font-weight: 600; margin-bottom: 20px; }
  .pill i { width: 7px; height: 7px; border-radius: 50%; background: #25f4ee; }
  h1 { font-size: 55px; line-height: 1.2; font-weight: 800; letter-spacing: 1px; margin-bottom: 18px; }
  h1 em { font-style: normal; background: linear-gradient(95deg, #25f4ee, #7be9ff 32%, #fe2c55 92%); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .lead { font-size: 18px; line-height: 1.74; color: #b6bdcf; margin-bottom: 24px; }
  .feats { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 18px; width: 600px; margin-bottom: 28px; }
  .feat { display: flex; align-items: center; gap: 10px; font-size: 16px; color: #e6e9f2; font-weight: 500; }
  .tick { width: 22px; height: 22px; border-radius: 50%; background: rgba(37,244,238,.14); color: #25f4ee; font-size: 13px; font-weight: 800; display: flex; align-items: center; justify-content: center; flex: none; }
  .foot { font-size: 13px; color: #737b90; letter-spacing: .3px; }
  .right { flex: 1; display: flex; justify-content: center; align-items: center; }
  .phone { display: block; width: 468px; border-radius: 22px; box-shadow: 0 34px 90px rgba(0,0,0,.62), 0 0 0 1px rgba(255,255,255,.12); }
`;

const s1Body = `
<div class="stage">
  <div class="left">
    <div class="brand"><img src="${ICON}" alt=""><div><div class="name">刷停</div><div class="brandEn">ShuaTing · 抖音 / TikTok 网页净化（非官方）</div></div></div>
    <div class="pill"><i></i>本地运行 · 不联网 · 不收集数据</div>
    <h1>把网页版抖音 / TikTok<br><em>打扫干净</em></h1>
    <p class="lead">广告卡片、直播卡片、登录弹窗、下载入口与红点一次隐藏；<br>视频切后台自动暂停，离屏释放缓冲，省内存更省电。</p>
    <div class="feats">
      <div class="feat"><span class="tick">✓</span>11 项开关 · 一屏看全</div>
      <div class="feat"><span class="tick">✓</span>中英双语界面</div>
      <div class="feat"><span class="tick">✓</span>关键词与 /正则/i 屏蔽</div>
      <div class="feat"><span class="tick">✓</span>仅 storage 权限 · 无网络请求</div>
    </div>
    <div class="foot">PolyForm Noncommercial 1.0.0 · v0.3.6 · 右键菜单/弹窗可切换全部开关</div>
  </div>
  <div class="right"><img class="phone" src="${POPUP_GRID}" alt=""></div>
</div>`;

/* ------------------------------------------------------------------ */
/* 02 · 网页净化（原创抽象界面示意，无真实网站页面 / 人物）                 */
/* ------------------------------------------------------------------ */
const s2Css = `
  .stage { position: relative; width: 1280px; height: 800px; padding: 48px 62px 0; overflow: hidden; ${STAGE_BG} display: flex; flex-direction: column; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 24px; }
  .kicker { font-size: 13px; font-weight: 700; letter-spacing: 2.6px; color: #25f4ee; margin-bottom: 8px; }
  h2 { font-size: 40px; font-weight: 800; letter-spacing: .6px; line-height: 1.2; }
  h2 em { font-style: normal; color: #fe2c55; }
  .note { font-size: 13px; color: #7c849a; padding-bottom: 6px; }
  .body { flex: 1; display: flex; gap: 32px; align-items: center; padding-bottom: 34px; }
  .win { flex: 0 0 auto; width: 820px; border-radius: 16px; overflow: hidden; border: 1px solid rgba(255,255,255,.13); box-shadow: 0 26px 60px rgba(0,0,0,.5); background: #0b0d13; }
  .bar { height: 34px; display: flex; align-items: center; gap: 7px; padding: 0 14px; background: #1b2030; }
  .bar i { width: 10px; height: 10px; border-radius: 50%; }
  .bar .r { background: #fe5f57; } .bar .y { background: #febc2e; } .bar .g { background: #28c840; }
  .addr { margin-left: 12px; flex: 1; font-size: 12px; color: #a8afc2; background: #0f1320; border-radius: 8px; padding: 4px 12px; }
  .chipok { font-size: 11px; color: #25f4ee; border: 1px solid rgba(37,244,238,.45); border-radius: 999px; padding: 2px 9px; font-weight: 600; }
  .page { padding: 13px 16px 15px; background: #141721; }
  .nav { display: flex; align-items: center; gap: 9px; margin-bottom: 12px; }
  .nav .lg { width: 24px; height: 24px; border-radius: 7px; background: linear-gradient(135deg, #25f4ee, #fe2c55); flex: none; }
  .nav .tab { font-size: 11.5px; color: #98a0b6; padding: 3px 9px; border-radius: 999px; background: rgba(255,255,255,.05); white-space: nowrap; }
  .nav .tab.on { color: #fff; background: rgba(254,44,85,.22); font-weight: 700; }
  .nav .sr { margin-left: auto; font-size: 11.5px; color: #7d8599; background: #0e111a; border-radius: 8px; padding: 4px 12px; width: 148px; }
  .nav .bell { font-size: 11.5px; color: #7d8599; display: flex; align-items: center; gap: 5px; white-space: nowrap; }
  .nav .bell s { text-decoration-color: #fe2c55; color: #677089; }
  .banner { height: 42px; border-radius: 10px; border: 1.5px dashed rgba(37,244,238,.55); background: rgba(37,244,238,.06); color: #8ff6f2; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 600; margin-bottom: 13px; letter-spacing: .5px; }
  .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px 14px; }
  .card .th { position: relative; height: 118px; border-radius: 10px; overflow: hidden; display: flex; align-items: center; justify-content: center; }
  .card .th .play { width: 28px; height: 28px; border-radius: 50%; background: rgba(0,0,0,.38); border: 1.5px solid rgba(255,255,255,.72); display: flex; align-items: center; justify-content: center; }
  .card .th .play::after { content: ''; border-left: 9px solid #fff; border-top: 5.5px solid transparent; border-bottom: 5.5px solid transparent; margin-left: 3px; }
  .card .ln { height: 7px; border-radius: 4px; background: #2a3043; margin-top: 7px; width: 86%; }
  .card .ln.s { width: 58%; margin-top: 5px; background: #232838; }
  .c1 .th { background: linear-gradient(135deg, #2f4e8f, #6c8fe0); }
  .c2 .th { background: linear-gradient(135deg, #5a3c8c, #a47ae0); }
  .c3 .th { background: linear-gradient(135deg, #1f6f78, #4fc3c7); }
  .c4 .th { background: linear-gradient(135deg, #8c4a2f, #e0a06c); }
  .c5 .th { background: linear-gradient(135deg, #7a3558, #d97aa8); }
  .card.off .th { background: rgba(254,44,85,.07); border: 1.5px dashed rgba(254,44,85,.65); color: #ff8aa1; font-size: 12.5px; font-weight: 700; letter-spacing: .3px; }
  .card.off .ln { background: #1d2130; }
  .features { flex: 1; display: flex; flex-direction: column; gap: 13px; padding-top: 2px; }
  .f { background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.09); border-radius: 14px; padding: 12px 15px; }
  .f b { display: flex; align-items: center; gap: 8px; font-size: 17px; font-weight: 700; }
  .f b i { width: 8px; height: 8px; border-radius: 50%; background: #fe2c55; flex: none; }
  .f span { display: block; margin-top: 5px; font-size: 12.5px; color: #a6aec4; line-height: 1.5; }
  .legend { font-size: 11.5px; color: #6f778c; margin-top: 10px; }
`;

const s2Body = `
<div class="stage">
  <div class="head">
    <div><div class="kicker">01 · 网页净化</div><h2>只留内容，<em>不留干扰</em></h2></div>
    <div class="note">功能示意图 · 抽象占位页面 · 虚线 = 已隐藏内容 · v0.3.6</div>
  </div>
  <div class="body">
    <div class="win">
      <div class="bar"><i class="r"></i><i class="y"></i><i class="g"></i><span class="addr">www.xxx.com</span><span class="chipok">已净化</span></div>
      <div class="page">
        <div class="nav"><span class="lg"></span><span class="tab on">精选</span><span class="tab">推荐</span><span class="tab">关注</span><span class="tab">直播</span><span class="tab">小游戏</span><span class="bell"><s>红点</s>已隐藏</span><span class="sr">搜索你感兴趣的内容</span></div>
        <div class="banner">下载客户端横幅 · 已隐藏</div>
        <div class="cards">
          <div class="card c1"><div class="th"><span class="play"></span></div><div class="ln"></div><div class="ln s"></div></div>
          <div class="card c2"><div class="th"><span class="play"></span></div><div class="ln"></div><div class="ln s"></div></div>
          <div class="card off"><div class="th">直播卡片 · 已隐藏</div><div class="ln"></div><div class="ln s"></div></div>
          <div class="card c3"><div class="th"><span class="play"></span></div><div class="ln"></div><div class="ln s"></div></div>
          <div class="card c4"><div class="th"><span class="play"></span></div><div class="ln"></div><div class="ln s"></div></div>
          <div class="card off"><div class="th">广告卡片 · 已隐藏</div><div class="ln"></div><div class="ln s"></div></div>
          <div class="card c5"><div class="th"><span class="play"></span></div><div class="ln"></div><div class="ln s"></div></div>
          <div class="card c1"><div class="th"><span class="play"></span></div><div class="ln"></div><div class="ln s"></div></div>
        </div>
      </div>
    </div>
    <div class="features">
      <div class="f"><b><i></i>下载与推广</b><span>隐藏客户端下载入口、下载横幅与「获取应用」提示</span></div>
      <div class="f"><b><i></i>弹窗与引导</b><span>关掉登录弹窗与「我知道了」新手引导遮罩</span></div>
      <div class="f"><b><i></i>广告卡片</b><span>隐藏带「广告 / Ad / Sponsored」角标的卡片</span></div>
      <div class="f"><b><i></i>直播卡片</b><span>隐藏「直播中 / 正在直播 / LIVE」卡片</span></div>
      <div class="f"><b><i></i>红点角标</b><span>隐藏导航、通知与小游戏等未读红点</span></div>
      <div class="legend">页面版式与卡片均为抽象占位示意，不是真实网站截图。</div>
    </div>
  </div>
</div>`;

/* ------------------------------------------------------------------ */
/* 03 · 视频省资源（原创抽象界面示意，无真实网站页面 / 人物）                 */
/* ------------------------------------------------------------------ */
const s3Css = `
  .stage { position: relative; width: 1280px; height: 800px; padding: 48px 62px 0; overflow: hidden; ${STAGE_BG} display: flex; flex-direction: column; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 24px; }
  .kicker { font-size: 13px; font-weight: 700; letter-spacing: 2.6px; color: #25f4ee; margin-bottom: 8px; }
  h2 { font-size: 40px; font-weight: 800; letter-spacing: .6px; line-height: 1.2; }
  h2 em { font-style: normal; color: #fe2c55; }
  .note { font-size: 13px; color: #7c849a; padding-bottom: 6px; }
  .body { flex: 1; display: flex; gap: 32px; align-items: center; padding-bottom: 34px; }
  .win { flex: 0 0 auto; width: 820px; border-radius: 16px; overflow: hidden; border: 1px solid rgba(255,255,255,.13); box-shadow: 0 26px 60px rgba(0,0,0,.5); background: #0b0d13; }
  .bar { height: 34px; display: flex; align-items: center; gap: 7px; padding: 0 14px; background: #1b2030; }
  .bar i { width: 10px; height: 10px; border-radius: 50%; }
  .bar .r { background: #fe5f57; } .bar .y { background: #febc2e; } .bar .g { background: #28c840; }
  .addr { margin-left: 12px; flex: 1; font-size: 12px; color: #a8afc2; background: #0f1320; border-radius: 8px; padding: 4px 12px; }
  .chipok { font-size: 11px; color: #25f4ee; border: 1px solid rgba(37,244,238,.45); border-radius: 999px; padding: 2px 9px; font-weight: 600; }
  .vpage { position: relative; background: #141721; padding: 16px; display: flex; gap: 16px; height: 410px; }
  .player { position: relative; width: 500px; height: 281px; border-radius: 12px; background: radial-gradient(circle at 30% 25%, #33427a, #1b2140 60%, #12162a); overflow: hidden; flex: none; align-self: flex-start; }
  .player .playbig { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 62px; height: 62px; border-radius: 50%; background: rgba(0,0,0,.35); border: 2px solid rgba(255,255,255,.7); display: flex; align-items: center; justify-content: center; }
  .player .playbig::after { content: ''; border-left: 19px solid #fff; border-top: 11px solid transparent; border-bottom: 11px solid transparent; margin-left: 4px; }
  .player .state { position: absolute; left: 12px; top: 12px; font-size: 12px; font-weight: 700; padding: 4px 11px; border-radius: 999px; background: rgba(254,44,85,.22); border: 1px solid rgba(254,44,85,.6); color: #ff8aa1; }
  .player .ctrl { position: absolute; left: 0; right: 0; bottom: 0; height: 40px; background: linear-gradient(transparent, rgba(0,0,0,.68)); display: flex; align-items: center; gap: 9px; padding: 0 12px; font-size: 11px; color: #cbd2e2; }
  .player .ctrl .pbar { flex: 1; height: 4px; border-radius: 2px; background: rgba(255,255,255,.2); }
  .player .ctrl .pbar i { display: block; width: 26%; height: 100%; border-radius: 2px; background: #fe2c55; }
  .vside { flex: 1; display: flex; flex-direction: column; gap: 9px; }
  .vrow { display: flex; align-items: center; gap: 9px; padding: 7px 9px; border-radius: 10px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.07); }
  .vrow .av { width: 26px; height: 26px; border-radius: 50%; background: linear-gradient(135deg, #3a4b8c, #6f7bd6); flex: none; }
  .vrow > div { flex: 1; }
  .vrow .av.p { background: linear-gradient(135deg, #8c3a5c, #d67aa0); }
  .vrow .b1 { height: 7px; border-radius: 4px; background: #2b3247; width: 82%; }
  .vrow .b2 { height: 6px; border-radius: 4px; background: #232838; width: 56%; margin-top: 5px; }
  .vchips { display: flex; flex-direction: column; gap: 7px; margin-top: 1px; }
  .vchip { font-size: 12px; font-weight: 600; color: #8ff6f2; background: rgba(37,244,238,.08); border: 1px solid rgba(37,244,238,.35); border-radius: 8px; padding: 6px 10px; }
  .vchip.pink { color: #ff8aa1; background: rgba(254,44,85,.09); border-color: rgba(254,44,85,.45); }
  .toast { position: absolute; left: 16px; bottom: 13px; display: flex; align-items: center; gap: 8px; background: #0f1118; border-radius: 10px; padding: 9px 14px 9px 12px; box-shadow: 0 10px 26px rgba(0,0,0,.55); border-left: 3px solid #fe2c55; font-size: 12px; color: #d7dce8; }
  .toast b { color: #25f4ee; font-weight: 700; }
  .legend { font-size: 11.5px; color: #6f778c; padding-left: 16px; padding-top: 2px; }
  .features { flex: 1; display: flex; flex-direction: column; gap: 9px; padding-top: 2px; }
  .f { background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.09); border-radius: 12px; padding: 9px 13px; }
  .f b { display: flex; align-items: center; gap: 8px; font-size: 15.5px; font-weight: 700; }
  .f b i { width: 7px; height: 7px; border-radius: 50%; background: #25f4ee; flex: none; }
  .f span { display: block; margin-top: 3px; font-size: 12px; color: #a6aec4; line-height: 1.45; }
`;

const s3Body = `
<div class="stage">
  <div class="head">
    <div><div class="kicker">02 · 视频省资源</div><h2>切走就<em>暂停</em>，离屏就<em>释放</em></h2></div>
    <div class="note">功能示意图 · 抽象占位页面 · 非真实网站截图 · v0.3.6</div>
  </div>
  <div class="body">
    <div class="win">
      <div class="bar"><i class="r"></i><i class="y"></i><i class="g"></i><span class="addr">www.xxx.com</span><span class="chipok">省资源模式</span></div>
      <div class="vpage">
        <div class="player">
          <div class="state">已暂停 · 缓冲已释放</div>
          <div class="playbig"></div>
          <div class="ctrl"><span>▶</span><span class="pbar"><i></i></span><span>00:12 / 05:12</span></div>
        </div>
        <div class="vside">
          <div class="vrow"><span class="av"></span><div><div class="b1"></div><div class="b2"></div></div></div>
          <div class="vrow"><span class="av p"></span><div><div class="b1"></div><div class="b2"></div></div></div>
          <div class="vrow"><span class="av"></span><div><div class="b1"></div><div class="b2"></div></div></div>
          <div class="vchips">
            <div class="vchip">切到其他标签页 → 自动暂停并释放视频</div>
            <div class="vchip pink">滑出屏幕 → 暂停；滑回来 → 自动继续</div>
          </div>
        </div>
        <div class="toast"><b>刷停</b><span>视频开关已生效 · 已暂停并释放缓冲</span></div>
      </div>
    </div>
    <div class="features">
      <div class="f"><b><i></i>切标签时暂停</b><span>切到其他标签页自动暂停并释放视频</span></div>
      <div class="f"><b><i></i>离屏时暂停</b><span>滑出屏幕自动暂停，滑回来继续播放</span></div>
      <div class="f"><b><i></i>离屏释放缓冲</b><span>移除 src 并 load()，释放内存与解码资源</span></div>
      <div class="f"><b><i></i>回来自动恢复</b><span>回到屏幕的视频自动继续播放（可关）</span></div>
      <div class="f"><b><i></i>防无操作暂停</b><span>被官方「长时间无操作」暂停时自动点继续</span></div>
      <div class="f"><b><i></i>禁悬停预览</b><span>鼠标划过精选 / 探索卡片不再自动播放预览</span></div>
    </div>
  </div>
</div>`;

/* ------------------------------------------------------------------ */
/* 04 · 双语与关键词（真实弹窗截图 × 2）                                  */
/* ------------------------------------------------------------------ */
const s4Css = `
  .stage { position: relative; width: 1280px; height: 800px; padding: 44px 62px 0; overflow: hidden; ${STAGE_BG} display: flex; flex-direction: column; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 18px; }
  .kicker { font-size: 13px; font-weight: 700; letter-spacing: 2.6px; color: #25f4ee; margin-bottom: 8px; }
  h2 { font-size: 40px; font-weight: 800; letter-spacing: .6px; line-height: 1.2; }
  h2 em { font-style: normal; color: #fe2c55; }
  .note { font-size: 13px; color: #7c849a; padding-bottom: 6px; }
  .shots { flex: 1; display: flex; justify-content: center; align-items: flex-start; gap: 36px; }
  .shots img { display: block; height: 520px; width: auto; border-radius: 18px; box-shadow: 0 26px 66px rgba(0,0,0,.58), 0 0 0 1px rgba(255,255,255,.12); }
  .chips { display: flex; justify-content: center; gap: 14px; padding: 14px 0 22px; }
  .chip { padding: 8px 16px; border-radius: 999px; font-size: 14px; font-weight: 600; color: #dfe4f0; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12); }
  .chip b { color: #25f4ee; margin-right: 6px; }
`;

const s4Body = `
<div class="stage">
  <div class="head">
    <div><div class="kicker">03 · 双语与关键词</div><h2>中文 / English <em>一键切换</em></h2></div>
    <div class="note">真实弹窗截图 · 左：中文+关键词 · 右：English · v0.3.6</div>
  </div>
  <div class="shots"><img src="${POPUP_KW}" alt=""><img src="${POPUP_EN}" alt=""></div>
  <div class="chips">
    <div class="chip"><b>关键词</b>支持 /正则/i，药丸点按可改、× 可删</div>
    <div class="chip"><b>中英双语</b>右上角一键切换，设置与状态同步</div>
    <div class="chip"><b>实时计数</b>已隐藏 / 已释放缓冲 / 已暂停，一眼可见</div>
  </div>
</div>`;

/* ------------------------------------------------------------------ */
/* 小宣传图 440×280                                                    */
/* ------------------------------------------------------------------ */
const p440Css = `
  .stage { position: relative; width: 440px; height: 280px; padding: 22px 22px; overflow: hidden; ${STAGE_BG} }
  .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
  .brand img { width: 40px; height: 40px; border-radius: 10px; }
  .name { font-size: 23px; font-weight: 800; letter-spacing: 2px; line-height: 1.05; }
  .sub { font-size: 10.5px; color: #98a0b6; margin-top: 3px; }
  h1 { font-size: 30px; line-height: 1.22; font-weight: 800; margin-bottom: 9px; letter-spacing: .5px; }
  h1 em { font-style: normal; color: #fe2c55; }
  .desc { font-size: 12px; color: #aeb6ca; line-height: 1.6; margin-bottom: 12px; width: 250px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; border: 1px solid rgba(37,244,238,.38); background: rgba(37,244,238,.09); color: #8ff6f2; font-size: 11px; font-weight: 600; }
  .pill i { width: 6px; height: 6px; border-radius: 50%; background: #25f4ee; }
  .art { position: absolute; right: 18px; top: 34px; width: 128px; height: 212px; }
  .ac { position: absolute; border-radius: 12px; }
  .ac.a { left: 14px; top: 0; width: 100px; height: 128px; background: linear-gradient(150deg, #2f4e8f, #6c8fe0); box-shadow: 0 14px 30px rgba(0,0,0,.45); transform: rotate(6deg); }
  .ac.a::after { content: ''; position: absolute; left: 50%; top: 50%; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%; background: rgba(0,0,0,.32); border: 1.5px solid rgba(255,255,255,.75); }
  .ac.a::before { content: ''; position: absolute; left: 50%; top: 50%; width: 0; height: 0; margin: -7px 0 0 -4px; border-left: 11px solid #fff; border-top: 7px solid transparent; border-bottom: 7px solid transparent; z-index: 1; }
  .ac.b { left: 0; bottom: 4px; width: 128px; height: 54px; border: 1.5px dashed rgba(254,44,85,.7); background: rgba(254,44,85,.1); color: #ff8aa1; font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: center; transform: rotate(-4deg); }
`;

const p440Body = `
<div class="stage">
  <div class="brand"><img src="${ICON}" alt=""><div><div class="name">刷停</div><div class="sub">抖音 / TikTok 网页净化 · 非官方</div></div></div>
  <h1>只留内容，<br><em>不留干扰。</em></h1>
  <div class="desc">隐藏广告、直播卡、登录弹窗与下载入口；<br>切标签暂停视频，离屏释放缓冲。</div>
  <div class="pill"><i></i>本地运行 · 不联网 · 中英双语 · v0.3.6</div>
  <div class="art"><div class="ac a"></div><div class="ac b">已隐藏</div></div>
</div>`;

/* ------------------------------------------------------------------ */
/* 大宣传图 1400×560                                                   */
/* ------------------------------------------------------------------ */
const p1400Css = `
  .stage { position: relative; width: 1400px; height: 560px; padding: 0 70px; display: flex; align-items: center; gap: 40px; overflow: hidden; ${STAGE_BG} }
  .left { width: 650px; flex: 0 0 auto; }
  .brand { display: flex; align-items: center; gap: 16px; margin-bottom: 26px; }
  .brand img { width: 62px; height: 62px; border-radius: 15px; box-shadow: 0 10px 28px rgba(254,44,85,.28); }
  .name { font-size: 30px; font-weight: 800; letter-spacing: 3px; line-height: 1.12; }
  .brandEn { font-size: 12.5px; color: #98a0b6; letter-spacing: .6px; margin-top: 4px; }
  .pill { display: inline-flex; align-items: center; gap: 8px; padding: 6px 14px; border-radius: 999px; border: 1px solid rgba(37,244,238,.38); background: rgba(37,244,238,.09); color: #8ff6f2; font-size: 13px; font-weight: 600; margin-bottom: 18px; }
  .pill i { width: 7px; height: 7px; border-radius: 50%; background: #25f4ee; }
  h1 { font-size: 56px; line-height: 1.18; font-weight: 800; letter-spacing: 1px; margin-bottom: 16px; }
  h1 em { font-style: normal; background: linear-gradient(95deg, #25f4ee, #7be9ff 32%, #fe2c55 92%); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .lead { font-size: 17px; line-height: 1.7; color: #b6bdcf; margin-bottom: 20px; }
  .feats { display: flex; gap: 22px; font-size: 15px; color: #e6e9f2; font-weight: 500; }
  .feats span { display: flex; align-items: center; gap: 8px; }
  .feats i { font-style: normal; width: 20px; height: 20px; border-radius: 50%; background: rgba(37,244,238,.14); color: #25f4ee; font-size: 12px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
  .right { flex: 1; display: flex; justify-content: center; align-items: center; gap: 14px; overflow: hidden; }
  .right img { display: block; border-radius: 18px; box-shadow: 0 30px 80px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.12); }
  .right img.a { height: 420px; }
  .right img.b { height: 388px; }
`;

const p1400Body = `
<div class="stage">
  <div class="left">
    <div class="brand"><img src="${ICON}" alt=""><div><div class="name">刷停</div><div class="brandEn">ShuaTing · 抖音 / TikTok 网页净化（非官方）</div></div></div>
    <div class="pill"><i></i>本地运行 · 不联网 · 不收集数据 · 免费开源</div>
    <h1>把网页版抖音 / TikTok<br><em>打扫干净</em></h1>
    <p class="lead">广告卡片、直播卡片、登录弹窗、下载入口与红点一次隐藏；<br>视频切后台自动暂停，离屏释放缓冲，省内存更省电。</p>
    <div class="feats"><span><i>✓</i>11 项开关 · 一屏看全</span><span><i>✓</i>中英双语</span><span><i>✓</i>关键词 / 正则屏蔽</span><span><i>✓</i>仅 storage 权限</span></div>
  </div>
  <div class="right"><img class="a" src="${POPUP_GRID}" alt=""><img class="b" src="${POPUP_EN}" alt=""></div>
</div>`;

/* ------------------------------------------------------------------ */
function render(name, width, height, html) {
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dy-store-img-'));
  const htmlPath = path.join(tmp, 'page.html');
  const rawPng = path.join(tmp, 'out.png');
  const pngPath = path.join(OUT, name + '.png');
  fs.writeFileSync(htmlPath, html, 'utf8');
  fs.rmSync(pngPath, { force: true });
  const r = spawnSync(EDGE, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    `--window-size=${width},${height}`, `--user-data-dir=${path.join(tmp, 'profile')}`,
    `--screenshot=${rawPng}`, pathToFileURL(htmlPath).href,
  ], { timeout: 90000, encoding: 'utf8' });
  // Edge 的 --screenshot 是异步写盘的：spawnSync 返回时文件可能尚未出现，轮询等待。
  const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  let waited = 0;
  while (waited < 20000) {
    if (fs.existsSync(rawPng) && fs.statSync(rawPng).size > 100) break;
    sleep(150);
    waited += 150;
  }
  if (fs.existsSync(rawPng)) sleep(200);
  if (!fs.existsSync(rawPng)) throw new Error(`截图失败 ${name}: ${(r.stderr || r.stdout || '').slice(0, 500)}`);
  fs.renameSync(rawPng, pngPath);
  const buf = fs.readFileSync(pngPath);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== width || h !== height) throw new Error(`${name} 尺寸 ${w}x${h}，应为 ${width}x${height}`);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }); } catch { /* Edge 尚在退出，临时目录留给系统清理 */ }
  console.log(`✓ ${name}.png  ${w}x${h}  ${(buf.length / 1024).toFixed(1)} KB`);
}

const jobs = [
  ['screenshot-01-overview', 1280, 800, page(1280, 800, s1Css, s1Body)],
  ['screenshot-02-cleanup', 1280, 800, page(1280, 800, s2Css, s2Body)],
  ['screenshot-03-video', 1280, 800, page(1280, 800, s3Css, s3Body)],
  ['screenshot-04-bilingual', 1280, 800, page(1280, 800, s4Css, s4Body)],
  ['promo-440x280', 440, 280, page(440, 280, p440Css, p440Body)],
  ['promo-1400x560', 1400, 560, page(1400, 560, p1400Css, p1400Body)],
];

for (const [name, w, h, html] of jobs) render(name, w, h, html);
console.log('done ->', path.relative(ROOT, OUT));