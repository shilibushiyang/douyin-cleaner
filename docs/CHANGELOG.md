# 更新日志

## v0.3.6 — 2026-12-29（启动/性能/占用优化 + 弹窗美学与痛点功能；首个发布版）

> 本版本按用户要求只升一个小版本（v0.3.5 → v0.3.6）并在本地完成测试与真机验收；用户验收通过后于 2026-12-29 发布：GitHub 仓库 `shilibushiyang/douyin-cleaner`（main、tag / Release v0.3.6）并提交 Microsoft Edge 加载项商店首次上架审核（v0.3.6）。

### 痛点根因与修复

1. **“视频开关点了页面没任何变化 / 切标签暂停疑似没生效”**
   - 精选网格页（`/jingxuan`）未点开卡片前是封面网格，页面只有一个 `1440×0` 的预创建 `<video>`，没有真在播主视频，因此视频开关在该页确实无画面可动。v0.3.6 在切换任意视频开关时立即弹出左下角深色提示条：显示具体改动（如 `离屏时暂停：关`）+ 当前页可处理视频数；网格页明确写 `网格页暂无在播视频（点开视频详情生效）`。
   - 恢复逻辑死角：当暂时不能恢复（如 `autoResume` 开但视频暂不在视口、或 `pauseOffscreen` 关闭瞬间仍在屏外）时，保留 `pausedByUs` 与 `data-st-paused` 标记（`keepForLater`），滚入视口后再续播；`core/video-policy.js` 新增纯函数 `Policy.canResume` 统一判定恢复矩阵。关闭 `pauseWhenHidden` 后切后台确实继续播放（真实抖音已验证后台时间码持续增长）。

2. **“下载/登录弹窗有延迟闪现，开关切完闪烁或反复横跳”**
   - 首帧防闪：`content.js` 在 `await Config.loadConfig()` 之前同步给 `<html>` 挂上基础隐藏类 `st-on st-hide-download st-hide-login st-hide-reddot`，再按配置校正。
   - 隐藏卡片振荡 bug 根治：增量 `reconcileHidden` 差分更新 `data-st-hidden` 不再先全清再重挂；新增 `WeakMap` 卡片尺寸缓存（隐藏后 `getBoundingClientRect` 变为 0 时仍用缓存尺寸校验，不会把已隐藏卡判无效而取消隐藏造成 256 次/12s 的删了重挂振荡）；`isRelevantMutation` 忽略自身浮层、`head` 非 title、播放器进度条 class 与纯时间码文本，避免高频无关 DOM 变化触发无效重扫。

### 性能与资源占用优化

- `DOWNLOAD_SELECTORS` 从 12 条含多层嵌套 `:has()` 的长链精简为 **11 条轻量选择器**（全部保留在 `content.css` 并同步单测断言），由 `scanPromos` 增量给实际命中的小外框补 `data-st-promo="1"`（带粘性保留，防 rect 归零向内层 `<a>` 漂移）。
- `cleaner.js` 改为读写分离 + 增量差分，`cardTotal` 直接取本次识别到的有效卡片数 `validCards.length`；标注与收集顺序保持广告/直播优先于关键词，避免一张卡被算成两类。
- `video-guard.js` 的全文档定时 `querySelectorAll('video')` 从 800ms 降为**只遍历已登记视频**（2000ms 一次），新增节点 150ms 合并扫描。

### 弹窗与品牌美学（v0.3.6 重排）

- 配色统一为深色 `#161823` + 玫红 `#FE2C55` + 青色 `#25F4EE`（替换旧版青绿 `#0f766e` 与 B 站粉 `#fb7299`）；顶栏 2px 青→玫红渐变条、玫红电源圆钮与开关、玫红工具栏角标、深色页面 toast/视频浮层、左上角小写 t `icon48.png`（32px）。
- 尺寸与布局：宽 **384px**、自然高度 **557px**（0 词条；带 1 行关键词药丸约 **584px**，上限 600px）；固定头部（图标 + 标题 + `EN/中文` + 右上电源）+ 可滚动 `.main` + 固定底部声明（`免费开源 · 禁止倒卖或付费出售 · v0.3.6`）。**默认中文与英文界面均 11/11 开关在 `.main` 可视框内且 `mainScrollHeight == mainClientHeight`（零内部滚动）**；超长时只滚动主体。
- 11 行顺序：`clean.downloadPrompts`、`clean.loginPopup`（弹窗与引导）、`clean.ads`、`clean.liveCards`、`clean.redDots`（红点角标）、`video.pauseWhenHidden`（切标签时暂停）、`video.pauseOffscreen`（离屏时暂停）、`video.releaseBuffer`（离屏释放缓冲）、`video.autoResume`（回来自动恢复）、`video.keepIdleAlive`（防无操作暂停，默认关）、`video.noHoverPreview`（禁悬停预览，默认关）。每行保留完整 `.row-name` 与 `.row-desc`，长说明单行省略并放父行 `title` 悬浮查看。
- 状态卡新增 `#rescanBtn`「重扫 / Rescan」按钮（点击发 `ST_RESCAN`，成功才显示 `✓ 已扫 / ✓ Done`，2.5s 无响应显示 `未响应` 并恢复，不假报成功）；状态查询与重扫全部加 `withTimeout` 超时保护（`tabs.query` 1.5s、`sendMessage` 2s），不会因页面跳转丢回调而永久卡在「读取当前页面…」。状态刷新改为 `focus` / `visibilitychange` 即时刷新 + `ST_PAGE_STATS` 推送 250ms 防抖 + 3s 慢轮询。

### 新功能

- `clean.redDots`（默认开）：识别左侧导航 / 通知 / 小游戏等位置 4–14px 近方形、无子元素、背景色近玫红（`r>=210 && g<=95 && b<=130`）的未读小圆点并打 `data-st-dot` 隐藏（另配 `[data-e2e="notice-entry"]` 内 `.semi-badge-dot` 规则）。
- 「弹窗与引导」（`clean.loginPopup`）扩展：自动点掉首次进入视频详情的「我知道了 / 知道了 / Got it」新手引导（限定 `position:fixed` 且含「滚动/键盘上下键/滚轮」等小容器文案，用 `WeakSet` 每按钮只点一次，由 React 自行卸载）。
- `video.keepIdleAlive`（防无操作暂停，默认关）：前台 `visibilityState==='visible'` 且非详情拦截态、8 秒冷却下，查找含「长时间无操作 / 已暂停播放」的小容器，只点精确文本为 `继续播放` / `Keep playing` / `Continue watching` 的按钮，**绝不点击「使用客户端免弹窗」**（E2E 专门断言客户端按钮点击数为 0）。
- `video.noHoverPreview`（禁悬停预览，默认关）：拦截卡片预览容器（如 `.discover-video-card-item`）内视频的自动播放（标记 `hoverPaused` 与 `data-st-hover-paused="1"`，不计入暂停统计、不释放缓冲），不影响详情主播放器。

### 验证结果（全部在最终代码上重跑通过）

- 单元测试：**20 / 20 PASS**（含 `Policy.canResume` 矩阵、11 条下载选择器与 CSS 同步、无 `:has` 卡片基础选择器等）。
- 离线夹具 E2E：抖音 **149 / 149 PASS**（含 12 项 v0.3.6 新功能断言与 384×600 `.main` 无内滚断言），TikTok **28 / 28 PASS**。
- 清理测试残留后台浏览器后的干净机器上，同机背靠背 12s 高压离线基准（220 张普通卡 + 8 张广告/直播卡 + 24 张 TikTok 搜索卡 + 2500 隐藏填充 + 每 40ms 播放器进度 class/时间码改写 + 每 120ms 列表增删，`benchmark-cmp-v035.json` vs `benchmark-cmp-v036.json`，汇总表 `benchmark-compare-clean.json`）：
  - 无关键词组：主线程任务 `taskMs` **2449 → 1593（−35.0%）**、`scriptMs` **818 → 187（−77.1%）**、`layoutMs` **126 → 33（−73.8%）**、`layoutCount` **629 → 360（−42.8%）**、`recalcStyleCount` **474 → 201（−57.6%）**、`mutations` **1298 → 803（−38.1%）**、`clearAndRemountEvents` **248 → 0（−100%）**、隐藏卡数始终 8 张无误伤。
  - 30 关键词（含 5 正则）组：`taskMs` **2200 → 1775（−19.3%）**、`scriptMs` **772 → 221（−71.4%）**、`layoutMs` **104 → 38（−63.5%）**、`recalcStyleCount` **473 → 200（−57.7%）**、`mutations` **1297 → 802（−38.2%）**、`clearAndRemountEvents` **248 → 0**。
  - 弹窗 384×600 基线对比：v0.3.5 `scrollHeight=895`、只有 4/11 开关首屏可见、视频面板顶边 609px、主色绿 `rgb(15,118,110)`；v0.3.6 `mainClientH=489 / mainScrollH=489`（主体不内滚）、11/11 开关可见、最后开关底边 528px、页脚底边 560px、主色玫红 `rgb(254,44,85)`。
- **真实有界面（headed）Edge 抖音验收**（独立全新临时 profile + 临时扩展目录、`--no-proxy-server` 直连，不触碰用户本人浏览器）：
  - 工具栏原生弹窗（`chrome.action.openPopup()` 真实弹出）：网格页自动高 **557px**（11 开关零内滚全可见，`已隐藏 1/18 张卡片 · 直播 1`）；加真实中文关键词 `美食` 后自动高 **584px**（`美食` 药丸、`已隐藏 2/6 张卡片 · 直播 1 · 关键词 1`、11 开关零内滚全可见）；详情页英文界面 `384×557` 同样 11 开关全可见（`Douyin web · Connected`）。
  - 在真实工具栏弹窗里点击「重扫」：按钮真实变为 `✓ 已扫` 并在 1.1s 后恢复为 `重扫`。
  - 精选页开关切换 toast：实测显示 `'视频开关已生效 · 离屏时暂停：关 · 网格页暂无在播视频（点开视频详情生效）'`。
  - 下载入口与红点：顶栏「客户端」与「下载抖音」均为 `display:none`，关闭 `downloadPrompts` 恢复显示、再开恢复隐藏；小游戏红点 `[data-st-dot]` 与 `.semi-badge-dot` 隐藏。
  - 详情页：自动点掉登录弹窗与「我知道了」新手引导（页面上不再残留该按钮），主视频正常播放，禁悬停预览不误伤详情；真实关键词命中隐藏并弹左下角 toast，清空恢复。
  - 切标签暂停铁证（真实详情主视频）：切后台前在播（`paused:false, t=9.4`）→ 切后台立即暂停（`paused:true, t=9.51`），再过 800ms 时间仍冻结在 `9.51` → 切回自动续播（`t=12.07`）；把 `pauseWhenHidden / pauseOffscreen / releaseBuffer` 全关后再切后台，视频在后台继续播放（`paused:false, t=15.22`）——证明暂停/续播确由插件开关控制，而非平台默认行为。
- **真实海外 TikTok `/explore` 验收**（独立临时 profile、代理 `127.0.0.1:7890`、**不加 `--enable-automation`** 以免 TikTok 检测 webdriver 挂骨架屏）：识别约 16–18 张卡片、单次扫描约 **2.3ms**、真实关键词 `'tong'` 命中隐藏 1 张并弹 toast `'本页已隐藏 1 张卡片（共 18 张） · 关键词 1'`，清空恢复 0；`ttState.ok=true`、版本 `0.3.6`、无页面报错。

### 构建产物与发布

- `dist/douyin-cleaner-edge-v0.3.6/`（19 个文件）与 `dist/douyin-cleaner-edge-v0.3.6.zip`（**62,885 B**，约 61.4 KB，SHA256 `A16BA51C4B6B2759ECD8E286FC204E39ADBFF4CA9BECD5CC2F1F159B43E54375`）。
- 权限保持最小：仅 `storage`；站点仅 `https://www.douyin.com/*` 与 `https://www.tiktok.com/*`。
- 保留历史产物 `dist/douyin-cleaner-edge-v0.3.5/` 与 `.zip` 未动；测试脚本新增 `tools/verify-live-v036.mjs`、`tools/capture-headed-popup.mjs`、`tools/capture-keyword-popup.mjs` 便于复现验收。
- **发布（2026-12-29）**：GitHub <https://github.com/shilibushiyang/douyin-cleaner>（main、tag `v0.3.6`、Release 附件 `douyin-cleaner-edge-v0.3.6.zip`）；GitHub Pages 隐私页 <https://shilibushiyang.github.io/douyin-cleaner/privacy.html>；商店上传包 `store-assets/douyin-cleaner-edge-v0.3.6-store.zip`（根目录直接 `manifest.json`，与 dist zip 内容相同但少顶层文件夹）。manifest 仅新增 `homepage_url` 指向 GitHub 仓库，功能代码零改动，单测 20/20 重跑通过。
- **Edge 商店提交（2026-12-29）**：Partner Center 首次上架提交成功，状态「正在审阅」（预计 7 个工作日）。Store ID `0RDCKBMGBBMS`，CRX ID `ljlfhhpihccnhfhofcnihpifaljcoepk`，Product ID `fa51c9bd-8151-4aa7-933a-1291c9d6408f`；可见性 公用（241 市场）、类别 高效工作、语言 中文(中国)+英语（双语 description、各 7 个搜索词，中文含「轻量抖音」「轻量tiktok」）、认证说明 1947 字符；商店链接待审核通过后生效：<https://microsoftedge.microsoft.com/addons/detail/ljlfhhpihccnhfhofcnihpifaljcoepk>（提交详情见 `store-assets/store-listing.md` 商店提交历史）。

## v0.3.5 — 2026-12-28（弹窗左上角品牌图标同步为小写 t 新图标）

### 修复

- 弹窗左上角 `.logo` 仍显示旧版青绿底暂停双条 SVG，与工具栏新图标不一致（用户截图反馈）。改为直接引用 `../icons/icon48.png`（32px 显示），与 16 / 32 / 48 / 128 四档工具栏图标保持同一张图；删除旧 SVG 与依赖 `currentColor` 的样式。
- `manifest.json`、弹窗版本号同步升为 `0.3.5`；`tests/e2e-cdp.mjs` 新增 1 项弹窗品牌图标断言（src、naturalWidth、32×32）。保留 v0.3.4 历史产物。
- 产物：`dist/douyin-cleaner-edge-v0.3.5/` 与 `dist/douyin-cleaner-edge-v0.3.5.zip`；未推送 GitHub / 未提交商店（需用户明确批准）。

## v0.3.4 — 2026-12-28（图标更换为抖音配色小写 t · B1「白字双色影」）

### 变更

- 扩展图标替换为 T/t 候选 **B1「白字双色影」**：深色圆角方块底 + 白色粗体小写字母 t + 青 `#25F4EE` / 玫红 `#FE2C55` 错位影；仅使用抖音配色与通用字母 t（Montserrat Black，SIL OFL），不使用音符标志、官方图标轮廓或字标。
- `tools/make-icons.ps1` 改为生成小写 t 的 B1 方案并重出 `extension/icons/icon16|32|48|128.png`；`manifest.json`、弹窗版本号同步升为 `0.3.4`，保留 `dist/douyin-cleaner-edge-v0.3.3` 历史产物。

### 验证

- 单元测试 19 / 19、抖音结构 E2E 136 / 136、TikTok 结构夹具 E2E 28 / 28 通过。
- 产物：`dist/douyin-cleaner-edge-v0.3.4/` 与 `dist/douyin-cleaner-edge-v0.3.4.zip`；未推送 GitHub / 未提交商店（需用户明确批准）。

## v0.3.3 — 2026-12-28（图标更换为抖音配色 C · B1「白字双色影」）

### 变更

- 扩展图标替换为候选 **B1「白字双色影」**：深色圆角方块底 + 白色粗体字母 C + 青 `#25F4EE` / 玫红 `#FE2C55` 错位影；仅采用抖音配色与通用字母 C（Montserrat Black，SIL OFL），不使用音符标志、官方图标轮廓或字标。
- `tools/make-icons.ps1` 改为生成 B1 方案并重出 `extension/icons/icon16|32|48|128.png`；`manifest.json`、弹窗版本号同步升为 `0.3.3`，保留 `dist/douyin-cleaner-edge-v0.3.2` 历史产物。

### 验证

- 单元测试 19 / 19、抖音结构 E2E 136 / 136、TikTok 结构夹具 E2E 28 / 28 通过。
- 产物：`dist/douyin-cleaner-edge-v0.3.3/` 与 `dist/douyin-cleaner-edge-v0.3.3.zip`；未推送 GitHub / 未提交商店（需用户明确批准）。

## v0.3.2 — 2026-12-28（后台角标 Promise 报错修复 + TikTok 登录后搜索页卡片选择器 + 真机复测）

### 修复

- **扩展页红色「错误」：`Uncaught (in promise) Error: No tab with id`**：`background.js` 的 `setBadgeText / setBadgeBackgroundColor / setBadgeTextColor` 在标签页已关闭后拒绝的 Promise 未捕获；新增 `quiet(promise)` 包裹所有角标调用，避免遗留未处理拒绝。
- **TikTok 已登录搜索页卡片不参与关键词屏蔽**：2026-12-28 Edge 已登录真实搜索页（`/search?q=cat`）实测发现旧选择器 `[data-e2e="search-card-container"]` 匹配不到卡片，真实搜索视频卡容器为无稳定语义类名的 `div`，直接子节点包含 `[data-e2e="search-card-desc"]`。`rules.js` 的 `CARD_SELECTORS` 与 `NESTED_CARD_SELECTORS` 新增 `div:has(> [data-e2e="search-card-desc"])`（保留旧选择器兼容旧结构）。

### 验证

- 新增离线夹具 `tests/fixtures/tiktok-search.html`（模拟搜索视频卡结构），TikTok E2E 新增 3 项搜索页断言。
- 单元测试 19 / 19 通过；抖音结构 E2E 136 / 136 通过；TikTok 结构夹具 E2E 28 / 28 通过。
- Edge（已登录，v0.3.2，ID `mojkobpcgappgmkhjephlgdfempobggi`）TikTok 搜索页 `cat`：弹窗显示 `本页已隐藏 85 张卡片（共 101 张）· 关键词 85`、工具栏角标 `85`，含 `cat` 的视频卡隐藏；删除关键词后恢复 `本页共 101 张卡片，暂无命中屏蔽规则`（测试关键词已清空）。
- Edge 扩展页重新加载后不再出现 v0.3.1 的 badge Promise 报错卡片。
- Chrome 从 v0.3.1 升级为 `dist/douyin-cleaner-edge-v0.3.2`（同一扩展 ID `mojkobpcgappgmkhjephlgdfempobggi`）：未登录 TikTok 详情页添加关键词 `Новогоднему` → 遮罩 + 顶部提示条 + 暂停并显示 `当前视频已屏蔽`，删除后恢复；未登录抖音精选页弹窗显示 `抖音网页版 · 已连接`、已点掉登录弹窗 1 次；测试关键词已清空，页面无报错。
- 产物：`dist/douyin-cleaner-edge-v0.3.2/`（19 个文件）与 `dist/douyin-cleaner-edge-v0.3.2.zip`（50,401 B，约 49.2 KB）；保留 v0.3.0 / v0.3.1 产物；未推送 GitHub / 未提交商店（需用户明确批准）。

## v0.3.1 — 2026-12-28（暂停能力修复 + 中英切换 + 累计统计 + 真机四组矩阵验证）

### 修复

- **「切标签暂停 / 暂停功能好像都没用」根因**：旧版弹窗总开关关闭时，仅右上角电源图标变灰、下方开关仍显示绿色、状态卡仍显示卡片统计，但内容脚本实际收到 `enabled:false` 后直接返回——所有暂停与释放逻辑都不执行。v0.3.1 在总开关关闭时显示顶部横幅「总开关已关闭，下方净化与暂停功能暂未生效。」+「开启全部」按钮，并将下方开关与关键词输入禁用置灰，总开关状态一眼可见。
- **页面失焦时保留播放意图**：`video-guard.js` 的 `onPause` 在 `!document.hasFocus()` 时忽略站点自身触发的 `pause` 事件，避免切标签时站点先暂停把 `wantPlay` 清掉、切回来无法自动续播。
- **`srcObject` 视频识别**：`hasAttachedSource` 增加 `video.srcObject` 检查；`release()` 明确 `!video.srcObject` 才可释放，`srcObject` 视频只暂停不释放。
- **累计统计**：`getStats()` 新增 `pausedCount / releasedCount / hiddenCycles / restoredCount`；弹窗顶部「已暂停 / 已释放缓冲」改为累计计数，视频区显示 `本页 N 个视频 · 累计暂停 X 次 · 已恢复 Y 次`；非释放分支与释放分支都正确累计，`tryResume` / `restore` 成功后计入恢复次数。
- **恢复播放 toast**：每轮后台暂停后恢复播放时，页面左下角弹 `刷停 已从后台恢复播放（累计暂停 N 次 / 已恢复 N 次）`（约 2.6 秒）。

### 新增

- **中英切换**：新建 `core/i18n.js` 中英字典（弹窗全部文案 + 页面 toast / 详情页关键词拦截条 / 视频恢复 toast）；`config.js` 新增 `lang: 'zh' | 'en'`；弹窗右上角 `EN / 中文` 胶囊按钮即时切换并持久化；英文模式下文案切为 `Page cleanup / Download prompts / Total ...` 等。
- **关键词错误码**：`validateKeyword / addKeyword / replaceKeyword` 失败时带 `code`（empty / too_long / regex_format / regex_invalid / duplicate / too_many / not_found），弹窗按当前语言本地化错误提示。
- **总开关 `masterEnable` 一键开启**：横幅里的「开启全部」按钮，点击后恢复所有开关并热更新页面。

### 验证

- 单元测试 19 项通过（新增 i18n 字典键一致性、lang 规范化、关键词错误码、版本号 0.3.1 断言）
- 抖音结构 E2E 136 项通过 / 0 失败（新增总开关横幅与禁用、`masterEnable`、中英切换、英文页面 toast 断言）
- TikTok 结构夹具 E2E 25 项通过 / 0 失败
- **真机实测（2026-12-28，用户本机 Edge 已登录 + Chrome 未登录）**：
  - Edge 与 Chrome 均移除旧 v0.3.0 并重载 `dist/douyin-cleaner-edge-v0.3.1`（新 ID `falhddklmhfeppbafmmifkmoomihpdeg`）；Chrome 未登录抖音精选页自动点掉登录弹窗 1 次，弹窗显示 v0.3.1 已连接。
  - 弹窗中英切换：点 `EN` 即时变英文（`Page cleanup / Download prompts / 65 card(s) on this page — nothing matched the hide rules`），切回中文正常。
  - 总开关关闭横幅：Edge 关闭总开关 → 顶部横幅与「开启全部」出现、下方开关/关键词输入禁用置灰；点「开启全部」恢复。
  - 切标签暂停四组全部通过：Edge 已登录抖音推荐流（`/?recommend=1`）→ 切走 4 秒切回出现 `已从后台恢复播放（累计暂停 1 次 / 已恢复 1 次）` 并续播；Edge 已登录 TikTok 推荐流、Chrome 未登录抖音推荐流、Chrome 未登录 TikTok 视频详情页（未登录访问首页会跳 `/explore`，经探索页视频链接进入详情页）同样全部出现累计暂停 1 次 / 已恢复 1 次并自动续播。
  - 弹窗顶部累计统计：Edge 抖音推荐流测试后显示 `已释放缓冲 1 / 已暂停 1`，视频区 `本页 N 个视频 · 累计暂停 1 次 · 已恢复 1 次`。
- 产物：`dist/douyin-cleaner-edge-v0.3.1/`（19 个文件）与 `dist/douyin-cleaner-edge-v0.3.1.zip`（49.1 KB）；保留 v0.3.0 产物；未推送 GitHub / 未提交商店（需用户明确批准）。

### 已知边界

- 抖音精选页（`/jingxuan`）卡片悬停预览由站内非标准播放器实现（主文档仅一个隐藏 `<video>`），这类预览不在暂停拦截范围内；主推荐流与 TikTok 视频详情页（标准 `<video>` / MSE 流）正常生效。
- TikTok `blob:` 流仍只暂停不释放，累计已释放缓冲保持 0。

## v0.3.0 — 2026-12-27（海外版 TikTok 适配 + 真机接管实测）

### 新增

- **TikTok 网页版（`https://www.tiktok.com/*`）适配**，与抖音共用同一套开关 / 关键词 / 弹窗：
  - 探索页：网格卡片 `[data-e2e="explore-item"]`、hero 卡片 `[data-e2e^="explore-hero-card-"]`（标题只在 `aria-label` 里也能命中关键词）；允许 `canvas` 缩略图；卡片文字收集兼容 `[title]` / `[aria-label]`
  - 详情页 `/@user/video/<id>`：主视频当前描述只取视口内 `[data-e2e="video-desc"]`，不被下一条预加载描述误伤；遮罩底部品牌行按域名显示「刷停 · TikTok 网页净化」
  - 相关推荐：`[data-e2e="video-detail-related-video"]`（按 `a[title]` 做关键词匹配）、`[data-e2e="search-card-container"]` 预留
  - 角标：广告 `Ad` / `Ads` / `Sponsored` / `推广`；直播 `LIVE` / `Live now`（`isAdLabel` / `isLiveLabel` 改为大小写不敏感 + 长度护栏）
  - 登录弹窗：`#login-modal` / `[data-e2e="login-modal"]`，关闭按钮 `[data-e2e="modal-close-inner-button"]`、`[role="button"][aria-label="关闭"]`、`[role="button"][aria-label="Close"]`
  - **年龄/登录提示变体（`hide_close_btn=1`，无叉号只有「跳过」）**：`closeLoginDialog()` 找不到关闭按钮时，在弹窗内点页面自带的「跳过 / 跳過 / Skip」按钮（新增规则常量 `TIKTOK_LOGIN_SKIP_LABELS`）
  - 下载入口：左侧导航底部 `[data-e2e="side-nav-utilities-get-app"]`
  - 弹窗：连接状态 `TikTok · 已连接` + 实际域名 `www.tiktok.com`；非站点页提示「当前不是抖音 / TikTok 网页版」；副标题「抖音 / TikTok 网页净化 · 非官方」；中英文 `_locales` 描述更新
  - 角标清理正则覆盖 `www.tiktok.com`；构建校验 `host_permissions` 同时含两个站点

### 验证

- 单元测试 18 项通过（新增 TikTok 规则 / 角标 / 版本 / 双站点 manifest 断言）
- 原抖音结构 E2E 129 项通过 / 0 失败（`tests/e2e-cdp.mjs`）
- 新增 TikTok 结构夹具 E2E 25 项通过 / 0 失败（`tests/e2e-tiktok-cdp.mjs`：`tiktok-explore.html`、`tiktok-explore-agegate.html`、`tiktok-detail.html`；含「跳过」弹窗变体 2 项）
- Chrome 真机（`geoobmjbbdegllehangffhlandmpehpg`，未登录 + 系统代理，2026-12-27）：探索页 35 张卡片、`cat` 隐藏 4 张、总开关关 0 / 开 4、获取应用入口隐藏；详情页相关推荐命中、当前描述 `#fyp` 命中 → 遮罩 + 提示条 + 暂停 → 仍然观看放行；搜索页登录弹窗被点掉；`blob:` 流只暂停不释放
- Edge 真机（移除旧 v0.2.0 后重载 v0.3.0，2026-12-27）：TikTok 探索页弹窗 `TikTok · 已连接 / www.tiktok.com / 本页共 30 张卡片，暂无命中屏蔽规则`；随后偶发「登录 TikTok」年龄提示（无叉号、只有「跳过」）→ 已补「跳过」逻辑并由夹具 E2E 覆盖
- 产物：`dist/douyin-cleaner-edge-v0.3.0/`（18 个文件）与 `dist/douyin-cleaner-edge-v0.3.0.zip`（43544 B）；未推送 GitHub / 未提交商店（需用户明确批准）

### 已知边界

- TikTok 视频为 `blob:` 流 → 只暂停不释放，`已释放缓冲` 为 0
- TikTok 登录后的搜索视频 / 主页作品页选择器仅按公开结构预留，未登录真机未验证；登录弹窗只点页面自带关闭 / 跳过按钮，不绕过登录与验证码

## v0.2.0 — 2026-12-27（屏蔽有提示 + 关键词药丸交互 + 详情页拦截 + 修掉“点了开关没变化”）

### 新增

- **三处提示，屏蔽是否生效一眼可见**：
  - 页面左下角浮层 `#st-toast`（约 3.8 秒消失）：`刷停 本页已隐藏 N 张卡片（共 M 张）· 广告 a · 直播 l · 关键词 k`；恢复时 `已恢复显示 N 张卡片（本页仍隐藏 M 张）`
  - 弹窗状态卡新增明细行 `#pageStats`：`本页已隐藏 N 张卡片（共 M 张）· …` / `本页共 M 张卡片，暂无命中屏蔽规则` / `当前视频已屏蔽：命中关键词「x」`
  - 工具栏图标角标（粉底白字）：隐藏卡片数 + 被拦截视频数；`background.js` 收到 `ST_PAGE_STATS` 更新，切换 / 关闭标签清空
  - 切换开关、改 / 删关键词而本页没有命中变化时提示 `xxx 已关闭 · 本页暂无变化`
- **关键词药丸标签 UI**（交互参考用户自己的 B 站标签与 UP 主屏蔽插件）：输入框 + 「添加」按钮 + 药丸 chip；点词条内联改名（✓ 保存 / Esc 取消）、点 × 删除；重复词、非法正则给出错误提示；支持 `/正则/`、`/正则/i` 写法（无效正则自动降级为普通文字）；上限 100 词条、单个最长 48 字
- **详情页（`/video/<id>`）关键词拦截**：标题命中关键词时显示顶部提示条（已屏蔽 / 该视频已被刷停屏蔽 / 命中关键词「x」/ 修改规则：点击浏览器右上角的刷停图标 / 仍然观看）+ 视频区遮罩 `#st-video-veil` + 强制暂停；点「仍然观看」用 sessionStorage 本次会话记住放行并续播；关闭总开关时自动解除
- `core/config.js` 新增 `validateKeyword / addKeyword / removeKeyword / replaceKeyword / compileKeywords`，并缓存已编译关键词

### 修复

- **“点开关页面没任何变化”**：扩展自己插入的浮层 / 遮罩节点（`#st-toast`、`#st-video-notice`、`#st-video-veil`）触发的 DOM 变动曾被当成页面变化反复重扫；现在按归属节点忽略，每次配置变化都会对比前后计数并给出提示
- 弹窗状态卡标签 `已净化卡片` → `本页已隐藏`，与页面浮层口径一致
- `cleaner.js` 重写：`countVisibleCards()` 统计可见合法卡片，`cards` = 可见 + 已隐藏总数，`getStats()` 新增 `cards` / `blocked` 字段

### 验证

- 单元测试 16 项通过；E2E 129 项通过 / 0 失败（新增 J 段药丸 UI 全部交互、M 段浮层提示 / 详情页拦截 / 仍然观看放行）
- Chrome 真机（`jbpgahklnoocgmcbgjicnnoaggjfjkgi`，2026-12-27）：详情页输入关键词「轰20」→ 顶部提示条 + 遮罩 + 暂停 00:28 + 角标 1 + 弹窗 `当前视频已屏蔽：命中关键词「轰20」`；点「仍然观看」→ 浮层消失、00:32 → 00:33 续播；精选页显示 `本页已隐藏 1 张卡片（共 19 张）· 直播 1`，加关键词「中国」→ 左下角浮层 `本页已隐藏 N 张卡片（共 M 张）· 直播 1 · 关键词 2/3`、角标涨数、删词后恢复
- Edge 已登录真机（2026-12-27，旧 v0.1.2 移除后重载 v0.2.0 并固定到工具栏）：搜索页 `deepseek` 词 27/28 隐藏 → 恢复；开关 toast（`广告卡片已关闭 · 本页暂无变化` / `广告卡片已开启 · 本页暂无变化`）；总开关关→`已恢复显示 27 张卡片`、开→重新隐藏 27 张；推荐流正常播放（已释放缓冲 1）；精选页 `1/18 · 直播 1`、加「中国」→ `6/44 · 直播 1 · 关键词 5`、删词恢复 `已恢复显示 5 张卡片`；详情页「轰20」拦截（停 00:19、弹窗 `当前视频已屏蔽：命中关键词「轰20」`、角标 1）→ 点「仍然观看」续播 00:20→00:30；详情页下滚 3 屏 `已暂停 1` → 回顶部自动续播 00:45→00:46、已暂停回 0；测试词全部清除

## v0.1.3 — 2026-12-27（Chrome 未登录接管实测发现的问题修复）

### 修复

- **精选页（`douyin.com/jingxuan`）卡片不参与净化**：真实结构是 `div.discover-video-card-item[data-aweme-id]` > `div.jingxuanVideoCard`，此前不在 `CARD_SELECTORS`，该页的广告 / 直播 / 关键词都不生效
  - `CARD_SELECTORS`、`NESTED_CARD_SELECTORS` 加入 `.discover-video-card-item`（只挂外层，避免同一张卡算两次）
- **「正在直播」角标不识别**：精选页直播卡片上的实际角标文案是「正在直播」，此前直播词表只有「直播中 / 直播预告」
  - `LABELS.live` 加入「正在直播」；仍不认单独的「直播」，标题里含「正在直播」四字的长文案也不算角标
- **「已恢复 N 次」不涨**：`blob:`（MSE）流走「只暂停不释放」路径，回视口自动续播没有计入 `restoredCount`
  - `video-guard.js` 的 `tryResume()` 在 `play()` 成功后补计 `restoredCount`
- **非抖音页提示文案**：没有 `tabs` 权限时读不到其他站点标签页的网址，弹窗第二行此前显示「未检测到抖音网页版标签页」容易误解，改为「当前标签页不是 www.douyin.com」
- 弹窗说明文案同步：广告卡片 / 直播卡片 / 关键词屏蔽提到「精选页」，直播文案加「正在直播」；底部版本 v0.1.3

### 验证

- 单元测试 14 项通过；E2E 111 项通过 / 0 失败（新增 `tests/fixtures/jingxuan.html` 夹具与 L 段 10 项断言：精选页「正在直播」/「广告」角标卡片隐藏、普通卡片与标题含「正在直播」长文案不误伤、卡片外文字不误伤、关键词命中与清空恢复、统计数字）
- Chrome 未登录实测（v0.1.2）发现上述问题；v0.1.3 换载后复测（2026-12-27）：精选页已连接、登录弹窗自动点掉 1 次、客户端隐藏；关键词「音乐」→ 已净化卡片 0 → 1（带 #音乐种草计划 的卡片即时隐藏，清空回 0）；单视频详情页下滑 3 屏主视频暂停、滚回续播（00:17），弹窗显示「已恢复 1 次」（v0.1.2 为 0）；本轮 feed 无「正在直播」实卡，由离线夹具 E2E 覆盖

## v0.1.2 — 2026-12-27（真实已登录站点接管实测：补掉搜索页 / 推荐页漏掉的下载入口）

### 修复

- **搜索页 / 推荐页右上角「客户端」下载入口没被隐藏**：真实结构是 `data-popupid` 弹层槽位里套 4 层 `div` 再放 `a[download*="douyin-downloader"]`（exe 直链），旧选择器都没匹配到
  - 新增 `[data-popupid]:has(a[download*="douyin-downloader"])` 与 `div:has(> div > div > div > a[download*="douyin-downloader"])`
- **搜索页左下角「下载抖音精选」悬浮按钮没被隐藏**：外层以 `jxWeakBtnBg` 为背景图
  - 新增 `div:has(> div > img[src*="jxWeakBtnBg"])`
- `core/rules.js` 的 `DOWNLOAD_SELECTORS` 同步补齐（共 14 条），单元测试新增「rules.js 与 content.css 选择器一致」一致性检查
- 版本号 v0.1.2

### 验证

- 真实已登录抖音（用户本机 Edge）接管实测：
  - 搜索页弹窗显示已连接 / 已净化卡片 1（1 张「直播中」真直播卡）/ 本页 2 个视频
  - 弹窗输入关键词「大肥鱼」→ 已净化卡片 1 → 24（即时生效、页面 24 张卡片消失），清空 → 回落到 1
  - 推荐信息流向下滑 3 条视频 → 已暂停 0、已释放缓冲 0、本页 5 个视频：确认抖音同一时间只播一个视频（旧视频由抖音自己销毁）且全部是 `blob:`（MSE）流，视频省资源在信息流里没有可处理对象，「切到其他标签时暂停」仍生效
  - 实测发现「客户端」与「下载抖音精选」仍在 → 已修
- 真实保存 DOM 回放（搜索页 / 推荐页各一份）：注入更新后的 content.css，新选择器命中对象 display:none、`getClientRects().length === 0`
- 单元测试 14 项通过；E2E 101 项通过 / 0 失败（新增两个下载入口用例）

## v0.1.1 — 2026-12-27（修复真实站点实测反馈：卡片被过度净化 + 登录弹窗隐藏后页面不可操作）

### 修复

- **搜索页整列卡片被隐藏（实测“已净化卡片 21”但 18 张是普通视频卡）**
  - 角标识别不再向上乱爬祖先找容器：只认显式卡片容器（`li` / `.search-result-card` / `.card-item` / `data-e2e` 卡片），并加护栏——导航、搜索工具条、分类选项里的文字不算角标；候选容器内还套着卡片说明是列表/整页容器，不隐藏；容器必须带 `img` / `video`；尺寸护栏保留（≥120×100 且 ≤ 视口 92%）
  - 直播角标不再认单独的「直播」两个字（顶部导航、搜索分类选项里到处都是），只认「直播中」「直播预告」
  - 搜索页停在「直播」分类（URL `type=live`）时不隐藏直播卡片
  - 每次重扫先清掉全部旧标记再按当前 DOM 重判，并监听 `characterData` / `class` 变化：React 复用卡片节点换了内容后旧标记自动失效（修复搜索页切过「直播」分类后普通卡片一直带着 `data-st-hidden="live"` 的残留问题）
- **登录弹窗“隐藏没用、隐藏了也操作不了”**
  - 根因：v0.1.0 的 `closeLoginDialog()` 只找 `.dy-account-close`，新版登录弹窗的关闭按钮没有这个类（是一个带特定叉号 svg 的 div），所以从未真正点到；只用 CSS `display:none` 藏掉外观时，抖音仍以为弹窗开着 → `body` 滚动锁、焦点、加载更多都被锁住
  - 现在：按 `.dy-account-close` 或 `div:has(>svg path[d^="M12.7929 22.2426"])` 点击弹窗自带的关闭按钮，由抖音自己关闭弹窗（节点移除、滚动与焦点恢复）；评论区登录遮罩同时点击 `.related-video-card-login-guide__footer-close`
  - 全屏登录弹窗不再用 CSS 隐藏；CSS 只兜底没有可点按钮的 `.douyin_login_iframe` 与评论区遮罩
- 版本号 v0.1.1；弹窗「登录弹窗」「直播卡片」说明文案同步更新

### 验证

- 真实未登录精选页（无头 Edge 打开 www.douyin.com/jingxuan）：登录弹窗自动关闭、遮罩消失、`body` 恢复可滚动，无任何误伤标记
- 真实已登录搜索页保存 DOM 离线回放：修复前误标记 21 个 → 修复后只剩 1 个真直播卡（「直播中」），38 张卡片全部正常
- 单元测试 13 项通过；E2E 99 项通过 / 0 失败（新增导航「直播」不误伤、分类选项不误伤、活动区「直播中」不误伤、节点复用旧标记失效、新版 svg 叉号登录弹窗关闭等回归用例）

## v0.1.0 — 2026-12-26（首个可验证版本，Edge 本地加载）

### 新增

- **网页净化**（纯 DOM，本地显示层）
  - 下载客户端提示 / 导航下载入口 / 分享弹层隐藏
  - 登录弹窗与评论登录遮罩隐藏；点击弹窗自带关闭按钮（只点一次，不绕过登录）
  - 搜索 / 列表 / 相关推荐卡片：广告（「广告」「赞助」「赞助内容」）、直播（「直播中」「直播预告」）角标识别并隐藏
  - 关键词屏蔽：不区分大小写，最多 100 个，热更新
- **视频省资源**
  - 离屏暂停；离屏后释放缓冲（移除 `src` / `<source>`、`preload="none"`、`load()`）
  - 回到视口恢复源、进度、静音、倍速，并按开关自动续播
  - 切到其他标签页时按同样规则处理（`pauseWhenHidden`）
  - `blob:` / `data:` / `mediastream:` 只暂停不释放；全屏 / 画中画 / 过小视频不处理；恢复失败自动降级
- **弹窗**：右上角总开关、实时状态统计（已净化卡片 / 已释放缓冲 / 已暂停）、8 个开关、关键词输入、底部「免费开源 · 禁止倒卖或付费出售 · v0.1.0」
- 中英双语 `_locales`、图标（16/32/48/128）、`tools/build.mjs` 校验与打包

### 修复（开发期）

- `shouldRelease`：关闭「离屏暂停」时不再吞掉「切后台暂停」
- `release()`：修复 `srcAttr` 变量未定义的引用错误
- `restore()`：自动续播条件误读 `saved.wasPlaying` 导致恢复后不续播
- `evaluate()`：仅暂停（blob）视频被重复处理时 `wasPlaying` 被覆盖为 false，导致回到视口不续播
- 播放意图改为 `play` / `pause` / `ended` / `emptied` 事件跟踪，切后台时浏览器自动暂停静音视频后仍能按原意愿续播
- 广告角标只认完整文案，避免把「广告投放技巧分享」这类标题误判为广告

### 已知边界

- 主推荐流（全屏单条播放页）内的广告 / 直播暂不隐藏（避免误伤整屏播放器）
- 真实站点选择器需在正常 Edge 中实测反馈；自动化端到端基于离线夹具（91 项断言）与单元测试（12 项）

### 测试

- `node --test tests/unit-core.test.mjs`：12 项通过
- `node tests/e2e-cdp.mjs`：无头 Edge 离线夹具，91 项通过，0 失败