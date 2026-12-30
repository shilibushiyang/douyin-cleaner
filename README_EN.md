# ShuaTing · Douyin Web Cleaner (Unofficial)

[简体中文](README.md) | English

A local-only extension for Edge / Chromium (Manifest V3, v0.3.6) that cleans up the Douyin / TikTok web experience: **page cleanup**, **off-screen video pausing** and **buffer release**.
No network requests, no data collection, no request modification, no platform APIs, no login bypass.

- GitHub repository: <https://github.com/shilibushiyang/douyin-cleaner>
- Download v0.3.6 (manual install zip): <https://github.com/shilibushiyang/douyin-cleaner/releases/tag/v0.3.6>
- Privacy policy: <https://shilibushiyang.github.io/douyin-cleaner/privacy.html>
- Microsoft Edge Add-ons store: first submission is **in review** (Store ID `0RDCKBMGBBMS`; store link once approved: <https://microsoftedge.microsoft.com/addons/detail/ljlfhhpihccnhfhofcnihpifaljcoepk>)

> Unofficial project, not affiliated with Douyin / TikTok or their affiliates; it only changes page visibility and video playback state inside your own browser.

## What it does

**Page cleanup (local display only)**

| Switch (popup row) | Effect |
| --- | --- |
| Download & promo | Hides the Douyin web "download desktop / 抖音精选 / client" prompts and banners, plus the TikTok sidebar "Get app" download entry (11 lightweight CSS selectors + a small JS wrapper as incremental fallback, on by default) |
| Popups & onboarding | Clicks the built-in close button of login popups / comment overlays, and auto-dismisses the "Got it / 我知道了 / 知道了" onboarding tips the first time you open a Douyin video detail page (each button is clicked once so the page unloads the dialog itself, restoring scroll and focus); never bypasses login, never handles CAPTCHAs |
| Ad cards | Hides cards with "广告 / 赞助 / 赞助内容" badges on Douyin search / list / related / featured pages, and cards with "Ad / Sponsored" badges in TikTok explore pages and detail-page related lists |
| Live cards | Hides cards with "直播中 / 直播预告 / 正在直播 / LIVE" badges; the word "直播" in the navigation bar or search category tabs is not a badge and is never touched |
| Red-dot badges (new in v0.3.6, on by default) | Hides rose-red unread dots on the left sidebar, notifications and mini-game entries (only 4–14px near-square, text-empty, childless rose-red dots; buttons and avatars are left alone) |
| Keyword blocking | Hides Douyin search / list / related / featured cards and TikTok search / explore / detail-related cards whose text matches a keyword; **type a keyword in the popup and press "Add" to turn it into a pill tag** (click a tag to edit, click × to delete), or use `/keyword/` / `/keyword/i` for regex; up to 100 keywords, 48 characters each, case-insensitive. **When the current video's title or description on a detail page matches**, a top banner + video overlay + pause appear, with a "仍然观看 / Watch anyway" button to allow it |

**Video resource saver**

| Switch (popup row) | Default | Effect |
| --- | --- | --- |
| Pause on tab switch | On | Pauses and handles videos as soon as you switch to another tab; turn off to keep playing in background tabs |
| Pause off-screen | On | Auto-pauses videos scrolled out of the viewport; if auto-resume is off, the pending-resume mark is kept so the video resumes when scrolled back |
| Release buffer off-screen | On | On top of pausing, removes `src` / `<source>` for non-`blob:` sources, sets `preload="none"` and calls `load()` to free decoders, memory and bandwidth (`blob:` streams are only paused, never detached, so they can always resume) |
| Auto-resume on return | On | When off, videos returned to the viewport stay paused until you press play |
| Anti-idle pause (new in v0.3.6) | Off | When Douyin pauses playback after long mouse/keyboard inactivity ("长时间无操作，已暂停播放"), automatically clicks "继续播放 / Continue playing"; **never clicks "使用客户端免弹窗"** (never launches or downloads the desktop client for you) |
| Block hover preview (new in v0.3.6) | Off | Stops grid cards (featured / search) from auto-playing preview videos on hover (the detail-page main player is unaffected) |

- Before releasing, the extension saves `src`, playback position, muted state, playback rate, `preload` and whether the video was playing; on return it restores the source and continues from the same position (when `autoResume` is on).
- `blob:` / `data:` / `mediastream:` sources (live streams, MediaSource) and videos attached via `srcObject` are **paused but never released**, so they can never get stuck.
- Fullscreen and picture-in-picture videos are skipped; tiny videos (< 80px side) are skipped; failed resumes are marked `data-st-fragile` and skipped afterwards.
- If the Douyin player re-attaches `src`, the extension releases it again (up to 6 times per 15 seconds, then only pauses).

**On-page feedback (new in v0.2.0 — "did hiding actually work?")**

- Bottom-left overlay (fades in ~4 seconds): `刷停 本页已隐藏 N 张卡片（共 M 张）· 广告 a · 直播 l · 关键词 k`; when a keyword is removed or a switch turns off, it shows `已恢复显示 N 张卡片（本页仍隐藏 M 张）`.
- Popup status card: a "hidden on this page" number plus one detail line (e.g. `本页已隐藏 3 张卡片（共 30 张）· 直播 1 · 关键词 2`; when nothing matched: `本页共 M 张卡片，暂无命中屏蔽规则`; when a detail video is blocked: `当前视频已屏蔽：命中关键词「x」`).
- Toolbar badge: hidden card count + blocked videos, cleared when switching away from the page or closing the tab.
- If toggling a switch changes nothing on the current page, a toast still says `xxx 已关闭 · 本页暂无变化`, so a switch never feels dead.
- **Instant feedback for video switches (v0.3.6)**: toggling any video switch immediately shows a toast at the bottom-left stating which switch was turned on/off and how many videos on the page can be handled; on grid pages (only thumbnails, no main player until you open a video) it explicitly says "网格页暂无在播视频（点开视频详情生效）" so the switch does not look broken.
- **Resume feedback (v0.3.1)**: whenever a video resumes after a background pause, a toast shows `刷停 已从后台恢复播放（累计暂停 N 次 / 已恢复 N 次）` (~2.6 seconds).

**Popup (rebuilt in v0.3.6 as a compact one-screen Douyin-style panel)**

- 384px wide, natural height about **557px** (about **584px** with one row of keyword pills, capped at 600px); **by default all 11 switches fit on one screen without scrolling in both Chinese and English** (internal scroll test `mainScrollHeight == mainClientHeight`). Above 600px only the middle section scrolls; the header / power button and the footer notice stay fixed.
- Colors follow the Douyin palette: dark text `#161823` + rose-red switches `#FE2C55` + a cyan-to-red top accent bar, consistent across popup / toast / badge / icon; the top-left uses the lowercase t `icons/icon48.png` (32px), and the `EN / 中文` toggle sits just left of the power button at the top right.
- A "Rescan / 重扫" button next to the status card rescans the page immediately and briefly shows `✓ 已扫 / ✓ Done` (shows `未响应` after 2.5s with no reply — never fakes success or hangs the button). All popup queries have timeouts; when the page is navigating it degrades gracefully and retries every 3 seconds instead of being stuck on "reading the current page…".
- Top-right power button = master switch; turning it off immediately restores every hidden card and released video, and shows a master-off banner with an "Enable all" button.
- Live status: connection state (e.g. `抖音网页版 · 已连接` / `TikTok · 已连接`), three number cards (`hidden on this page` / `buffers released` / `paused`) and one detail line; the video panel header shows `N videos · paused X · restored Y`.
- All settings apply instantly (`chrome.storage.onChanged` hot reload), no page refresh needed; stored only in local `chrome.storage.local`, with zero network requests.
- Fixed footer notice: `免费开源 · 禁止倒卖或付费出售 · v0.3.6` (English: `Free & open source · Not for resale · v0.3.6`) and `本地运行` (`Local only`).

## Overseas TikTok (new in v0.3.0)

The site scope includes `https://www.tiktok.com/*` and shares the same switches and keywords with Douyin (master switch and every switch apply to both sites). Adapted against the real English TikTok page structure as of 2026-12-27:

| Page | TikTok adaptation |
| --- | --- |
| Explore `/explore` | Grid cards `[data-e2e="explore-item"]`, top hero cards `[data-e2e^="explore-hero-card-"]` (keywords are matched even when the title is only in `aria-label`); supports `img` / `canvas` thumbnails |
| Detail `/@user/video/<id>` | Current video description `[data-e2e="video-desc"]` (only the one in the viewport, so preloaded next-video descriptions are not caught); when the title matches, the overlay brand line shows "刷停 · TikTok 网页净化" |
| Related list | Detail-page right column `[data-e2e="video-detail-related-video"]` cards matched by `title` for keyword hiding |
| Search (v0.3.2) | Search video cards `div:has(> [data-e2e="search-card-desc"])` (containers have no stable class name, so they are matched by the direct child `data-e2e="search-card-desc"`); signed-in real search results can be hidden by keyword |
| Login modal | The close button of `#login-modal` (`[data-e2e="modal-close-inner-button"]`); age/login prompt variants without an X but with a "Skip" button get the page's own "Skip" clicked |
| Download entry | Sidebar bottom "Get app" `[data-e2e="side-nav-utilities-get-app"]` |
| Badges | Ads: `Ad` / `Ads` / `Sponsored` / `推广`; live: `LIVE` / `Live now` |
| Popup | Connection state shows `TikTok · 已连接` / `www.tiktok.com`; non-Douyin / TikTok pages show the matching hint |

Known boundaries:

- TikTok web videos are `blob:` streams, so per the safe policy they are **paused but never released** (the popup "buffers released" stays 0); off-screen pause, tab-switch pause and resume behave the same as on Douyin.
- Signed-out `/search?q=` pops a login dialog (the extension clicks the close button but never bypasses login); **signed-in** search video cards are covered since v0.3.2 (`div:has(> [data-e2e="search-card-desc"])`, tested on a real signed-in Edge session); user profile posts `[data-e2e="user-post-item"]` remain pre-adapted to the public structure and are not yet verified on a real machine.

## Known boundaries and version notes

- **v0.3.6 (startup / performance / memory, one-screen polish and new features; first public release)**:
  1. First-frame anti-flash and incremental diff cleanup: the content script attaches the base hiding classes synchronously before config loads, so download entries / login layers never flash; hidden marks are maintained by incremental diff plus a card-size cache (hidden cards are no longer un-hidden by a 0-rect and re-marked every round). On a clean machine after removing leftover background test processes, the same-machine back-to-back 12s stress fixture measured: main-thread task time **2449 → 1593 ms (−35%)**, extension script time **818 → 187 ms (−77%)**, layout time **126 → 33 ms (−74%)**, style recalcs **474 → 201 (−58%)**, DOM mutations **1298 → 803 (−38%)**, hide-mark removals/re-adds **248 → 0**; steady-state JS heap stays around 2 MB, net event-listener delta 0.
  2. Slimmed download selectors (12 multi-layer `:has` long chains reduced to 11 lightweight rules + incremental JS tagging); full-document `<video>` polling replaced by evaluating only registered videos (every 2s) + batched scans of new nodes.
  3. Resume dead-ends fixed: turning a switch off and on again, or crossing tab-switch / off-screen cases, keeps the `pausedByUs` mark so scrolling back resumes properly; turning the background switch off really keeps playing in the background.
  4. New: `Red-dot badges` (on), `Anti-idle pause` (off; never clicks "use the desktop client"), `Block hover preview` (off; never affects the detail player), and auto-dismiss of "我知道了 / 知道了" onboarding tips.
  5. New popup "Rescan" button, page toasts for every video switch (with an explicit explanation on grid pages), query timeout protection, and rescan failures never claim `✓ 已扫`.
  6. Verification: unit tests 20/20, Douyin E2E 149/149, TikTok E2E 28/28 all pass; real headed Edge (separate temporary profile, personal profile untouched) on Douyin grid / detail / toolbar popup and overseas TikTok `/explore` all pass (details in `docs/CHANGELOG.md`). **Published: GitHub tag/Release v0.3.6, submitted for the first Microsoft Edge Add-ons review (v0.3.6).**
- **v0.3.5 (popup brand icon sync)**: the popup's top-left `.logo` now uses `icons/icon48.png` directly (32px), matching the toolbar lowercase-t icon; the old pause-bars SVG was removed.
- **v0.3.4 (lowercase t icon · B1 "white letter with dual-color shadow")**: dark rounded square + bold white lowercase t + cyan / rose offset shadows; only the Douyin palette and a plain letter are used, no note logo, official icon outline or wordmark. `tools/make-icons.ps1` reproducibly generates all 16 / 32 / 48 / 128 icons.
- **v0.3.3 (uppercase C icon)**: replaced by the v0.3.4 lowercase-t icon.
- **v0.3.2 (badge error fix + TikTok search cards)**: wraps every `chrome.action.setBadge*` promise in `quiet()` to fix `No tab with id` errors after a tab closes; adds the TikTok signed-in search card selector `div:has(> [data-e2e="search-card-desc"])` (a real session hid 85 / 101 cards with keyword `cat`, restoring after deletion).
- **v0.3.1 (pause fixes + bilingual toggle + cumulative stats)**: master-off banner with "Enable all" and disabled controls; ignores site-triggered `pause` while backgrounded (keeps `wantPlay`); detects `video.srcObject`; cumulative paused / released counters; `EN / 中文` toggle applied to popup, toasts, block banner and resume toast; resume toast after background pause.
- **v0.3.0 (overseas TikTok adaptation)**: explore cards (35 recognized, 4 hidden with keyword `cat`), two login-modal variants (close button / "Skip"), "Get app" entry hidden without touching other sidebar entries, `TIKTOK_LOGIN_SKIP_LABELS`, dual-site manifest / badge cleanup / popup copy.
- **v0.2.0 (feedback system + keyword pills + detail-page keyword blocking)**: bottom-left overlay, popup detail line and toolbar badge in sync; keyword pill tags with inline edit / delete and regex support; detail-page `/video/<id>` keyword hit shows top banner + overlay + forced pause with "Watch anyway"; self-inserted nodes no longer cause rescan loops; every change reports before/after counts.
- **v0.1.x (early real-site fixes)**: featured page (`/jingxuan`) waterfall cards included in cleanup; "正在直播" badge recognized; restored counter fixed for `blob:` streams; non-Douyin page hint wording; ad/live cards no longer hide whole columns (explicit card containers + guards against nav / tabs / toolbars); login popup closed by clicking its own close button instead of CSS-hiding it (so the page really unlocks scroll and focus); top-bar "客户端" exe link and bottom-left floating "下载抖音精选" button covered.

**Real-device verification notes (summarized; full logs and screenshots are in the Chinese README and `docs/CHANGELOG.md`)**:

- v0.3.2 on the user's own Edge (signed in) and Chrome (signed out): Douyin grid page and detail page popup show `抖音网页版 · 已连接`, login popup dismissed once, tabs-switch pause / resume verified with the toast; TikTok `/search?q=cat` keyword `cat` hid 85 / 101 search cards, deletion restored.
- v0.2.0 on Edge (signed in): search-page keyword `deepseek` hid 27 / 28 cards with overlay, popup count and badge in sync; detail video with `轰20` in the title blocked (overlay + pause) and resumed after "Watch anyway"; `blob:` videos on Douyin only pause and never show "buffers released".
- v0.1.2–v0.1.3: detail-page off-screen pause on real Douyin (pause after scrolling away, auto-resume with position kept).
- **Real-site verification boundaries**: automated tests cannot get past Douyin's login / CAPTCHA walls (and must not), so those steps were verified manually in a real browser with saved real DOM replays and offline fixtures.

- Featured page (`/jingxuan`) card hover previews are implemented by a non-standard in-page player (a single hidden `<video>`); such previews are out of scope. The main feed and TikTok detail pages (standard `<video>` / MSE) work.
- **Main recommendation feed (full-screen single-video page): ads / live cards are not hidden**: one item fills the viewport, and pure DOM heuristics cannot safely tell them apart from the player without risking hiding the whole screen. Card cleanup covers search / list / related / user-profile cards; download prompts and login popups apply site-wide.
- Card detection relies on badge text plus size guards (≥ 120×100 and no more than 92% of the viewport); when no suitable container is found nothing is touched — better to miss than to break the page.
- Hidden cards only change local DOM display; recommendation APIs are never intercepted and nothing in your account is modified.
- Real site structures may change with redesigns; report any misses or false positives with a screenshot / reproduction steps so selectors can be updated.

## Install (Edge, unpacked)

1. Run `node tools/build.mjs`, or use the `extension/` directory in the repo directly.
2. Open `edge://extensions/` → enable "Developer mode" (bottom left) → "Load unpacked".
3. Select the `dist/douyin-cleaner-edge-v0.3.6/` folder (or `extension/`).
4. Open <https://www.douyin.com/> or <https://www.tiktok.com/> and click the "刷停" toolbar icon to see status and switches.

> If a Douyin / TikTok tab was already open before installing or updating, click "刷新页面生效" in the popup or refresh the page once.
> From zip: unzip `dist/douyin-cleaner-edge-v0.3.6.zip` and pick the extracted folder in "Load unpacked".
> Upgrading: click "Reload" on the "刷停" card in `edge://extensions/` (or remove and re-select `dist/douyin-cleaner-edge-v0.3.6/`), then refresh the Douyin / TikTok tab.

## Permissions & privacy

- Permissions: only `storage` (saves switches and keywords); site scope is only `https://www.douyin.com/*` and `https://www.tiktok.com/*`.
- No `tabs`, `webRequest`, `declarativeNetRequest`, `scripting` or any extra permissions.
- No remote code, no telemetry, no network requests; all scripts ship inside the extension.

## Development & tests

```powershell
# Unit tests (pure functions: config normalization, keyword parsing, badge detection, card size guards, video policy)
node --test tests/unit-core.test.mjs

# End-to-end (headless Edge + local 127.0.0.1 fixtures, fully offline; 149 assertions)
node tests/e2e-cdp.mjs

# Overseas TikTok fixture E2E (headless Edge, fully offline; 28 assertions)
node tests/e2e-tiktok-cdp.mjs

# Validate + package into dist/
node tools/build.mjs

# Regenerate icons (requires Windows PowerShell + System.Drawing)
pwsh tools/make-icons.ps1
```

The E2E tests use a temporary copy of the extension whose content-script match is extended to `http://127.0.0.1/*`, covering:

- Cleanup: download prompts / login popup / comment overlay closed by clicking their own close buttons and removed from the DOM (each variant clicked once); ad / sponsored / "直播中" / "直播预告" cards hidden while normal cards and "广告投放技巧分享" titles are untouched; nav-bar and search-tab "直播" untouched; **regression**: in-place card text replacement (React node reuse) invalidates old marks.
- Keywords: hot update, case-insensitive, clearing restores.
- Video: off-screen release for both `src` and `<source>` (`readyState` / `networkState` zeroed), scroll-back resume with position, `blob:` paused but not released and resumed on return.
- Config hot reload: master switch, off-screen pause off, auto-resume off, release buffer off, tab-switch pause.
- Popup: version, footer notice, order of 11 switches, 384×600 first screen with 11 switches inside `.main` with zero inner scroll, switches / master switch / keyword writes back to `storage`, non-Douyin page hint, **Chinese / English toggle, master-off banner and disabled controls, `masterEnable` one-click enable, cumulative stats**.
- v0.3.6 specific: red-dot badge detection and hiding, "我知道了" onboarding auto-dismiss, anti-idle pause default off and clicking only "继续播放" (asserting the client button click count is 0), hover-preview blocking only on cards (detail player untouched), `ST_RESCAN` feedback.
- Featured page fixture (`div.discover-video-card-item` waterfall): "正在直播" / "广告" badge cards hidden, normal cards and long titles mentioning "正在直播" untouched, text outside cards untouched, keyword hide / clear restore, counts.
- No console errors / uncaught exceptions at runtime.
- TikTok fixtures (`tiktok-explore.html` / `tiktok-explore-agegate.html` / `tiktok-detail.html` / `tiktok-search.html`): explore "Get app" hidden, login modal (close-button and "Skip" variants) removed by the page itself, `Ad` / `Sponsored` / `LIVE` / canvas cards, `Adventure` not misjudged, `aria-label` hero title keyword hit, counts and badge; detail page not affected by the next preloaded description, related `title` hits, overlay brand line, "Watch anyway"; search cards with no stable class name matched via `div:has(> [data-e2e="search-card-desc"])`, normal cards untouched, counts correct.

## Project layout

```
extension/                 extension source (loadable as-is)
  manifest.json            MV3 manifest: storage + www.douyin.com + www.tiktok.com
  background.js            writes default config on install
  core/
    config.js              defaults, normalization, keyword parsing & matching
    i18n.js                Chinese / English dictionaries (popup / page toast / block banner)
    rules.js               card selectors, badge words, size guards, download/login selectors
    video-policy.js        releasable-source rules, off-screen / background matrix, auto-resume
  content/
    content.js             content-script entry: config load, hot reload, ST_GET_STATE
    cleaner.js             DOM cleanup: class switches, badge scan, keywords, popup closing
    video-guard.js         video guard: IntersectionObserver + event tracking + release / resume
    content.css            download prompts / login overlay / data-st-hidden styles
  popup/                   popup (HTML / CSS / JS)
  icons/                   16 / 32 / 48 / 128 icons
  _locales/                zh_CN / en
tests/
  unit-core.test.mjs       unit tests (20)
  e2e-cdp.mjs              headless Edge E2E (Douyin structure, 149 assertions)
  e2e-tiktok-cdp.mjs       headless Edge E2E (TikTok structure, 28 assertions)
  fixtures/                offline fixtures (incl. TikTok explore / age gate / detail), local HTTP server (Range support), 30s test video
tools/
  build.mjs                validate + copy dist + manual-install zip and store zip
  make-icons.ps1           generate icons
  make-store-logo.ps1      generate the 300×300 store logo
  make-store-images.mjs    generate 1280×800 store screenshots and 440×280 / 1400×560 promo tiles
store-assets/              Edge store upload material (logo / screenshots / promo tiles / store-listing.md / privacy policy / store zip)
docs/                      GitHub Pages (index.html, privacy.html) and CHANGELOG.md
.github/workflows/         unit-test CI
```

## Design notes

- Selector and page-structure research referenced public projects (see `NOTICE.txt`); the extension code is written independently and does not copy their source.
- Video release follows the standard `HTMLMediaElement.load()` behavior: `pause()`, save state, remove sources, `load()` so the browser frees decoders and buffers; on resume re-attach the source, `load()`, and on `loadedmetadata` restore position / muted / playback rate and play.
- Play intent is tracked with `play` / `pause` / `ended` events rather than only the `paused` flag at release time: when a tab is backgrounded the browser may auto-pause muted videos first, and event tracking guarantees resume follows your intent.
- Hiding is unified as a `data-st-hidden` attribute plus one CSS rule (`html.st-on [data-st-hidden]`); turning a switch or the master switch off just removes the attribute and everything restores instantly.

## License

[PolyForm Noncommercial License 1.0.0](LICENSE) — free and open source; **resale or paid sale is prohibited**; noncommercial use only.
Required Notice: Copyright (c) 2026 shilibushiyang (douyin-cleaner)

## Status & roadmap

- Current status: **v0.3.6 released on GitHub (tag/Release v0.3.6, privacy page live on GitHub Pages) and submitted to Microsoft Edge Add-ons for first review**; the store link and Store ID will be added once approved.
- Next candidates: verify and extend TikTok profile-post selectors; consider a cautious opt-in "main feed cleanup".
- A desktop companion (exe) is a later stage: it will only be built after this extension is verified on real pages; the core config / rules / policy modules are already split for reuse (`core/` is pure functions without DOM dependencies).
