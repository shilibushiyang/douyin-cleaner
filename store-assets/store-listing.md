# Microsoft Edge 插件商店上传资料 — v0.3.6（首次上架）

对应扩展：**刷停 · 抖音网页净化（非官方）** / **ShuaTing · Douyin Web Cleaner (Unofficial)**（v0.3.6）
商店上传包：`store-assets\douyin-cleaner-edge-v0.3.6-store.zip`（**根目录直接是 manifest.json**，只给 Partner Center 上传用）
> 注意：`dist\` 里的 `douyin-cleaner-edge-v0.3.6.zip` 多套了一层文件夹，是给「加载解压缩的扩展」手动安装 / GitHub Releases 用的，**不要拿它上传商店**。

本版目标：
1. 首次上架 Edge 加载项商店（Public，所有市场），中文（简体）为主列表、English (United States) 附带；
2. 搜索词覆盖用户指定关联词「轻量抖音 / 轻量tiktok」（英文列表对应 lightweight douyin / lightweight tiktok）；
3. 上传包 = v0.3.6 验收通过版本（仅补了 manifest `homepage_url`，功能代码零改动）。

---

## 1. 上传后预期语言

上传后 **Store listings** 应出现两种语言：

- Chinese (Simplified)（中文（简体））← `default_locale: "zh_CN"`，**主列表，必须填中文文案**
- English (United States) ← 可选，附带提供

如果只出现英文、没有中文条目：检查 zip 根目录的 manifest.json 是否有 `"default_locale": "zh_CN"`，以及 `_locales/zh_CN/messages.json` 里是否有 `extName / extShortName / extDescription / actionTitle` 四个键。

---

## 2. 中文（简体）商店列表

### Extension name（自动取自 manifest，无需手填）

刷停 · 抖音网页净化（非官方）

### Short description（自动取自 manifest description，无需手填）

抖音 / TikTok 网页版本地净化（广告/直播卡片、登录弹窗、下载提示）与离屏视频暂停、缓冲释放；不联网、不收集数据。

### Description（复制以下正文）

刷停 · 抖音网页净化（非官方）是一款只在你的浏览器本地运行的抖音 / TikTok 网页版清爽浏览扩展：隐藏广告卡片、直播卡片、登录弹窗、下载入口与红点角标，并在切走标签页或视频滑出屏幕时自动暂停、释放视频缓冲，省内存也更省流量。所有处理都在本机完成，不联网、不收集数据、不改你的账号。

主要功能：
• 网页净化（5 个开关，可分别关闭）：下载与推广（隐藏客户端下载入口、下载横幅与「获取应用」提示）、弹窗与引导（关掉登录弹窗与「我知道了」新手引导遮罩）、广告卡片（隐藏带「广告 / Ad / Sponsored」角标的卡片）、直播卡片（隐藏「直播中 / 正在直播 / LIVE」卡片）、红点角标（隐藏导航、通知与小游戏的未读红点）。
• 关键词屏蔽：在弹窗里输入关键词并点「添加」即可生效，也可以在弹窗里写成 /关键词/ 或 /关键词/i 正则；命中卡片即时隐藏，最多 100 个。详情页当前视频命中关键词时，会在顶部提示并暂停视频，可点「仍然观看」放行。
• 视频省资源（6 个开关）：切标签时暂停、离屏时暂停、离屏释放缓冲（移除非流媒体视频的 src 并 load()，释放内存与解码器）、回来自动恢复、防无操作暂停、禁悬停预览。
• 实时反馈：弹窗显示当前页已隐藏卡片数、已释放缓冲数与已暂停数；页面左下角轻提示告诉你刚刚隐藏了什么；工具栏图标上的数字角标一眼可见。
• 一屏到底的紧凑弹窗：384px 宽，默认状态下 11 个开关在中英文界面都无需滚动、一屏全部可见；右上角 EN / 中文一键切换；右上角电源键为总开关，关闭后立即恢复页面原样。

使用方式：
1. 安装后打开 www.douyin.com 或 www.tiktok.com，扩展会自动在页面生效。
2. 点击工具栏的「刷停」图标，在弹窗里按需开关各项功能或添加关键词；改动即时生效，不用刷新页面。
3. 安装或更新前就已经打开的标签页，点一下扩展图标会自动补注入。

隐私与权限：
• 只在本机隐藏与暂停：所有判断、隐藏与视频处理都发生在你的浏览器里，不向抖音 / TikTok 写入任何数据，不改账号，不发起任何网络请求。
• 不收集、不上传：没有服务器，不包含统计、追踪或广告代码，不使用远程代码。
• storage：在本机保存开关设置与关键词列表。
• 访问 www.douyin.com 与 www.tiktok.com：只在这两个站点运行净化与视频脚本，不会在其他网站运行。

说明：本扩展是与抖音、TikTok 官方无关的第三方开源工具，与官方无任何关联或背书。页面结构改版后个别卡片可能暂时漏拦，会随版本更新维护。本项目以 PolyForm Noncommercial 1.0.0 许可证免费开源，官方发布渠道只有 Microsoft Edge 加载项商店和 GitHub 仓库（github.com/shilibushiyang/douyin-cleaner）；如果你是在其他渠道付费购买的，说明你被骗了，请立即申请退款并向平台举报。

### Search terms（中文，最多 7 个，每个 ≤30 字符）

轻量抖音
轻量tiktok
抖音净化
抖音去广告
抖音网页版
抖音视频暂停
tiktok 去广告

---

## 3. English (United States) Store listing

### Extension name（自动取自 `_locales/en`）

ShuaTing · Douyin Web Cleaner (Unofficial)

### Short description（自动取自 `_locales/en`）

Local-only cleaner for Douyin & TikTok web feeds (ads, live cards, login popups, download prompts) plus offscreen video pause and buffer release. No network requests, no data collection.

### Description（复制以下正文）

ShuaTing · Douyin Web Cleaner (Unofficial) is a local-only browser extension that keeps Douyin and TikTok web clean: it hides ad cards, live cards, login popups, download prompts and red-dot badges, then pauses off-screen videos and frees their buffers to save memory and bandwidth. Everything runs inside your browser: no network requests, no data collection, no account changes.

Features:
• Page cleanup (5 switches, each can be turned off): Download prompts (client download links, banners and "Get apps" prompts), Popups & guides (dismisses login popups and "Got it" onboarding overlays), Ad cards (hides cards marked Ad / Sponsored), Live cards (hides cards marked 直播中 / LIVE), Red dot badges (hides unread dots on navigation, notifications and mini games).
• Keyword blocking: type a keyword in the popup and click Add, or write /keyword/ or /keyword/i for regular expressions. Matching cards hide instantly; up to 100 keywords. When the current video on a detail page matches, a notice appears and the video pauses — click "Watch anyway" to keep watching.
• Video savings (6 switches): Pause in background (pause and release videos when the tab is in the background), Pause off-screen, Free buffers (removes src and calls load() on non-stream videos to release memory and decoders), Auto-resume, Skip idle pause, and No hover preview.
• Live feedback: the popup shows hidden cards, buffers freed and paused counts for the current page; a small toast at the bottom-left explains what just changed; the toolbar badge shows the hidden card count.
• Compact one-screen popup: 384px wide; all 11 switches fit without scrolling in both Chinese and English; Chinese / English toggle at the top right; the power icon is a master switch that restores the page instantly.

How to use:
1. Install the extension, then open www.douyin.com or www.tiktok.com — it runs automatically on the page.
2. Click the toolbar icon to flip switches or add keywords. Changes apply immediately without reloading the page.
3. Tabs that were opened before install or update are injected automatically when you click the icon.

Privacy and permissions:
• Local only: all matching, hiding and video handling happen in your browser. Nothing is written to Douyin or TikTok, no account changes, no network requests.
• No collection, no tracking, no ads, no remote code, no server.
• storage: saves your switches and keyword list locally.
• Host access is limited to www.douyin.com and www.tiktok.com; the extension does not run on any other site.

Notes: not affiliated with Douyin or TikTok. Page layouts change from time to time; if a specific card slips through, it will be fixed in updates. Free and open source under the PolyForm Noncommercial License 1.0.0. The only official channels are Microsoft Edge Add-ons and https://github.com/shilibushiyang/douyin-cleaner — if you paid for it somewhere else, you were scammed; please request a refund and report the seller.

### Search terms（English，最多 7 个，每个 ≤30 字符）

lightweight douyin
lightweight tiktok
douyin cleaner
douyin web
tiktok cleaner
tiktok web
video pause

---

## 4. 单一用途说明（Single Purpose，≤1000 字符）

中文：
在抖音（douyin.com）与 TikTok（tiktok.com）网页版页面内，按用户开关本地隐藏广告卡片、直播卡片、登录弹窗、下载入口与未读红点，按关键词隐藏卡片，并在视频离开视口或标签页切到后台时暂停并释放视频缓冲；所有处理都在本机页面完成，不上传、不写入任何数据。

English:
Locally hide ad cards, live cards, login popups, download prompts and red-dot badges, hide keyword-matched cards, and pause/free off-screen or background videos on Douyin and TikTok web pages according to user switches. Everything happens inside the local page; no data is uploaded or written to any server.

---

## 5. 权限用途说明（Permission justification，逐项填）

- **storage** — Save the user's switches and keyword list (max 100 keywords) in chrome.storage.local so settings persist between pages. Never leaves the device.
- **Host permission `https://www.douyin.com/*`** — Run the page cleanup script and video guard on Douyin web pages, where the cleanup is meant to work.
- **Host permission `https://www.tiktok.com/*`** — Run the same cleanup and video guard on TikTok web pages.
- **Remote code** — No. All code, rules and styles are bundled in the package; no remote scripts, no eval, no remote configuration.
- **Other permissions** — None requested. Only `storage` is declared in permissions; no tabs, activeTab, scripting, webRequest, cookies, history, downloads, clipboard or microphone/camera permissions.

---

## 6. 隐私页其他栏位（Partner Center → Privacy）

- **是否使用远程代码？** 选「**否，我没有使用远程代码**」。
- **数据使用（你计划现在或将来从用户收集哪些用户数据？）**：本扩展不向开发者或第三方传输任何数据，全部在本机处理 → **不勾选任何数据类型**（若表单要求至少选一项才能保存，只需勾选「网站内容 / Website content」并在说明中强调仅本机处理、不上传；隐私政策第 2 节已对应写明）。
- **证明声明**：勾选「我证明以下披露是真实的」等全部声明项。
- **隐私政策 URL**：`https://shilibushiyang.github.io/douyin-cleaner/privacy.html`（对应仓库 `docs/privacy.html`，正文与 `store-assets/privacy-policy.md` 一致）。

---

## 7. 图片素材（均已生成在 `store-assets\`，直接上传）

| 栏位 | 要求 | 文件 |
|---|---|---|
| Extension logo | 300×300，1:1 | `store-assets\logo-300.png` |
| Screenshots（最多 6 张） | 1280×800 | `store-assets\screenshot-01-overview.png`（功能总览 + 扩展弹窗实拍）<br>`store-assets\screenshot-02-cleanup.png`（网页净化功能示意，抽象占位、非真实网站截图）<br>`store-assets\screenshot-03-video.png`（视频省资源功能示意，抽象占位、非真实网站截图）<br>`store-assets\screenshot-04-bilingual.png`（中英双语与关键词，弹窗实拍 ×2） |
| Small promotional tile | 440×280 | `store-assets\promo-440x280.png` |
| Large promotional tile | 1400×560 | `store-assets\promo-1400x560.png` |

上传截图时按 01→04 顺序。中文条目填完后，可在各图片下用 Duplicate 复制到 English 条目（两张 1280×800 功能示意与 logo / 宣传图可直接共用；第 4 张含中文弹窗与英文弹窗各一张，两语言条目均可共用）。

---

## 8. 属性页（Properties）

- **类别（Category）**：选「生产力 / Productivity」。
- **网站（Website）**：`https://github.com/shilibushiyang/douyin-cleaner`
- **支持联系人详细信息**：`https://github.com/shilibushiyang/douyin-cleaner/issues`
- **成人内容**：不勾选。

---

## 9. 可用性（Availability）

- **可见性**：Public（公开）。
- **市场（Markets）**：保持默认「所有市场」；没有地区限制。

---

## 10. 认证测试备注（Notes for certification，英文，<2000 字符，直接复制）

```
Notes for certification (v0.3.6):
- No login, account or credentials are required. The extension works on public pages without signing in; signing in is optional.
- Page cleanup: open https://www.douyin.com/ in a new tab and wait a few seconds. Client download entries/banners, login/guide overlays, ad and live cards and red-dot badges are hidden while normal cards remain. Click the toolbar icon: the popup shows "抖音网页版 · 已连接" with hidden/freed/paused counts and 11 switches. The toolbar badge shows the hidden card count.
- Switches: 5 page-cleanup switches (下载与推广 / 弹窗与引导 / 广告卡片 / 直播卡片 / 红点角标) and 6 video switches (切标签时暂停 / 离屏时暂停 / 离屏释放缓冲 / 回来自动恢复 / 防无操作暂停 / 禁悬停预览). Turning one off restores the affected items immediately on the page. The power icon at top right is the master switch; turning it off restores every hidden card and paused video.
- Keywords: in the popup, type a keyword such as "美食" and click "添加" (or press Enter). Matching cards hide without reload; the keyword becomes a pill you can edit or delete with ×. /regex/i syntax is supported; up to 100 keywords.
- Video savings: open a video detail page. Switching to another tab pauses and releases the video; returning restores it. Scrolling a video out of the viewport pauses it and releases its buffer; scrolling back resumes it. TikTok videos use blob: streams and are paused but never released (expected).
- Feedback: a small toast at the bottom-left of the page explains what was hidden or paused. The popup has a "重扫 / Rescan" button and an EN / 中文 toggle at the top right.
- Scope: runs only on https://www.douyin.com/* and https://www.tiktok.com/*. It does nothing on other sites (expected).
- Permissions and privacy: only the "storage" permission; host access limited to www.douyin.com and www.tiktok.com; no network requests, no remote code, no data collection. All processing is local DOM / CSS / video-element handling; no account changes, no platform API calls.
```

---

## 11. Partner Center 操作顺序

1. 登录 Partner Center → Edge → 「创建新扩展」，上传 `store-assets\douyin-cleaner-edge-v0.3.6-store.zip`，等待包校验通过。
2. 打开 **Availability**：Visibility 选 Public，Markets 保持全部。
3. 打开 **Properties**：类别选 Productivity；Website / Support contact 填 GitHub 链接；成人内容不勾。
4. 打开 **Privacy**：按第 4、5、6 节填单一用途、逐项权限理由、远程代码选「否」、数据使用按第 6 节、填隐私政策 URL。
5. 打开 **Store listings**：确认同时有 Chinese (Simplified) 与 English (United States) 两行；中文行点 Edit details，粘贴第 2 节 Description 与 7 个中文搜索词（含「轻量抖音」「轻量tiktok」），上传 logo-300 与 4 张截图，再上传小 / 大宣传图；英文行用第 3 节文案与 7 个英文搜索词。
6. 打开 **Notes for certification**：粘贴第 10 节英文备注。
7. 检查左侧各步骤都变成绿色对勾 → **Publish** 提交审核（审核一般 1–7 个工作日）。
8. 审核通过后：把 Edge 商店链接补进 README / GitHub 仓库 About 网站字段，并在 `store-listing.md` 记录商店 Store ID / 链接。

---

## 商店提交历史

- **v0.3.6**：2026-12-29 首次提交，Partner Center 状态「正在审阅」（预计 7 个工作日）。Store ID `0RDCKBMGBBMS`；CRX ID `ljlfhhpihccnhfhofcnihpifaljcoepk`；Product ID `fa51c9bd-8151-4aa7-933a-1291c9d6408f`；商店链接（审核通过后生效）：<https://microsoftedge.microsoft.com/addons/detail/ljlfhhpihccnhfhofcnihpifaljcoepk>。提交内容：程序包 0.3.6（`douyin-cleaner-edge-v0.3.6-store.zip`，61,859 B，SHA256 `C6C1C837F9AE3D5AA128332640617F38051A42D8C115A86C441C4F784ACF3D42`）/ 可用性 公用（241/241 市场，未来市场未勾）/ 属性 高效工作、网站 https://github.com/shilibushiyang/douyin-cleaner、支持 https://github.com/shilibushiyang/douyin-cleaner/issues、成人内容未勾 / 隐私：单一用途 446/1000、storage 理由 144/1000、主机权限理由 210/1000、远程代码「否」、数据使用未勾、隐私政策 URL https://shilibushiyang.github.io/douyin-cleaner/privacy.html、三项披露声明勾选 / Store 一览：中文(中国) 1268 字符 + 英语 2946 字符 description，各 7 个搜索词（中文：轻量抖音、轻量tiktok、抖音净化、抖音去广告、抖音网页版、抖音视频暂停、tiktok 去广告；英文：lightweight douyin、lightweight tiktok、douyin cleaner、douyin web、tiktok cleaner、tiktok web、video pause），logo-300、promo-440x280、4 张 1280×800 截图、promo-1400x560 / 认证说明：testerInfoYes、「认证说明」1947 字符英文（第 10 节全文）。提交后左侧五步均为已完成。