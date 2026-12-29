# 隐私政策 · 刷停 · 抖音网页净化（非官方）

生效日期：2026-12-29

本隐私政策说明“刷停 · 抖音网页净化（非官方）”（英文名 ShuaTing · Douyin Web Cleaner (Unofficial)，以下简称“本扩展”）如何处理你的信息。本扩展是与抖音（douyin.com）、TikTok（tiktok.com）官方无关的第三方开源工具，遵循“数据只留在本机”的原则。

## 1. 总体原则

- 本扩展没有自建服务器，不向维护者或任何第三方发送、出售、共享任何数据。
- 不包含统计分析、追踪、广告或远程代码；扩展本身不发起任何网络请求（fetch / XHR / WebSocket / 上报都没有）。
- 不收集个人身份信息、账号密码、支付信息、位置信息或通讯录。
- 所有净化、隐藏、暂停与缓冲释放都只发生在你的设备上。

## 2. 本扩展会读取哪些信息（仅在本机使用）

1. **抖音 / TikTok 页面上的内容**：在你浏览 `www.douyin.com` 或 `www.tiktok.com` 页面时，本扩展会读取页面上的卡片与文字信息（标题、描述、角标文案、作者名、封面尺寸、页面结构等），用于判断某张卡片是否为广告 / 直播 / 命中关键词、是否需要隐藏，以及某个视频是否位于视口内。这些信息只在本机内存中比对，不会离开你的设备。
2. **页面中的视频元素状态**：为了实现切标签暂停、离屏暂停与缓冲释放，本扩展会读取页面里 `<video>` 元素的播放状态、是否静音、倍速、当前进度与视频源地址（`src` / `currentSrc`），并在本机暂停、移除视频源并调用 `load()` 释放缓冲，回到视口或回到标签页时恢复。不会下载、上传或保存视频内容。
3. **页面 DOM 与样式**：本扩展通过隐藏元素（添加类名或注入样式表）实现净化，只改动本机浏览器里显示的页面，不向抖音 / TikTok 发送任何修改请求，不写平台黑名单，不改动你的账号数据。
4. **你主动输入的内容**：你在弹窗里填写的关键词（含 `/正则/` 写法）只保存在本机，用于本机卡片文字匹配。

## 3. 网络请求说明

本扩展**不发起任何网络请求**，也不加载远程脚本、远程样式或远程配置；所有代码、规则与样式都打包在扩展安装包内。

抖音 / TikTok 页面自身产生的请求（登录、视频播放、推荐等）由页面按平台自己的隐私政策发起，与本扩展无关；本扩展不会拦截、篡改或转发这些请求。

## 4. 本地存储

| 存储位置 | 内容 | 用途 | 清除方式 |
|---|---|---|---|
| `chrome.storage.local`（键 `stConfig`） | 开关设置（11 个开关 + 总开关）与关键词列表（最多 100 个，单个最长 48 字） | 记住你的配置 | 卸载扩展，或在弹窗中删除关键词 / 恢复默认 |
| 页面 `sessionStorage`（键 `st:watch:<视频ID>`） | `1` 标记 | 记住你在视频详情页点了「仍然观看」，当前标签页内不再对同一视频提示 | 关闭标签页即失效 |

以上数据都保存在你的设备上，不包含个人身份信息，卸载扩展后由浏览器清除。本扩展不申请 `cookies`、`history`、`downloads`、`tabs` 等任何额外权限。

## 5. 权限用途

- **storage**：在本机保存上述开关设置与关键词列表。
- **访问 `https://www.douyin.com/*` 与 `https://www.tiktok.com/*`**：只在这两个站点运行净化脚本、样式与视频守卫脚本。本扩展不会在其他网站上运行，也不申请任何与净化无关的权限（如麦克风、摄像头、下载、历史记录等）。

## 6. 第三方

抖音 / TikTok 页面本身的功能（登录、播放、推荐等）由平台按其自身隐私政策提供，与本扩展无关。本扩展不会把你的数据提供给抖音、TikTok 或任何其他方。

## 7. 联系方式与政策变更

- 联系方式：请通过本项目 GitHub 仓库的 Issues 联系维护者：<https://github.com/shilibushiyang/douyin-cleaner/issues>
- 如本政策有更新，将在本页面发布并更新生效日期。

---

## English Summary

ShuaTing · Douyin Web Cleaner (Unofficial) is a free, open-source extension that cleans Douyin / TikTok web pages and saves video resources locally in your browser.

- **No data collection, no tracking, no remote code, no network requests.** All filtering and video handling happen on your device. There is no maintainer server.
- **Local processing only.** The extension reads card text and layout on douyin.com / tiktok.com pages solely to decide what to hide, and reads `<video>` state (playback status, muted, rate, current time, source URL) solely to pause off-screen/background videos and release their buffers. Nothing is transmitted to us or any third party.
- **No platform changes.** Hiding is done by adding local CSS classes / styles in your browser. The extension never writes to Douyin or TikTok, never touches your account, and never calls platform APIs.
- **Local storage.** Switches and the keyword list (max 100) are stored in `chrome.storage.local` (key `stConfig`); a “watch anyway” dismissal flag is stored in the page's `sessionStorage`. Uninstalling the extension clears them.
- **Permissions.** Only `storage`; host access limited to `https://www.douyin.com/*` and `https://www.tiktok.com/*`.
- **Contact.** Please open an issue at <https://github.com/shilibushiyang/douyin-cleaner/issues>.