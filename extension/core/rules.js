/*
 * 刷停 · 抖音网页净化（非官方）— 净化规则
 *
 * 说明：
 * - CSS 级隐藏规则（下载提示 / 登录弹窗）在 content/content.css 中维护；
 * - 本文件放「卡片级」识别规则与常量，供内容脚本和单元测试共用。
 * - 选择器与页面结构参考了公开项目（见 NOTICE.txt），实现为独立编写。
 */
(function (root) {
  'use strict';

  // 列表 / 搜索 / 相关推荐 / 精选页里的「卡片」候选容器
  // .discover-video-card-item：douyin.com/jingxuan 精选页瀑布流卡片（外层容器，带 data-aweme-id）。
  // 内层 .jingxuanVideoCard 是它的子节点，挂外层就够，避免同一张卡被算两次。
  // 以下 data-e2e 选择器为 TikTok 网页版（www.tiktok.com，2026-12-27 真实页面实测）：
  // - explore-item：探索页 /explore 卡片（网格里的一张视频卡）
  // - explore-hero-card-N：探索页顶部大图 hero 卡片（section[data-e2e="explore-hero-section"] 的子节点）
  // - video-detail-related-video：视频详情页右侧「猜你喜欢」卡片
  // - search-card-container：搜索结果视频卡（旧版结构预留）
  // - div:has(> [data-e2e="search-card-desc"])：搜索结果视频卡（2026-12-28 Edge 已登录真实页面实测，
  //   卡片容器为无稳定类名的 div，直接子节点含 data-e2e="search-card-desc"）
  const CARD_SELECTORS = [
    'li',
    '.search-result-card',
    '.card-item',
    '.discover-video-card-item',
    '[data-e2e="search-result-card"]',
    '[data-e2e="related-video-card"]',
    '[data-e2e="video-card"]',
    '[data-e2e="user-post-item"]',
    '[data-e2e="feed-item"]',
    '[data-e2e="explore-item"]',
    '[data-e2e^="explore-hero-card-"]',
    '[data-e2e="video-detail-related-video"]',
    '[data-e2e="search-card-container"]',
    'div:has(> [data-e2e="search-card-desc"])'
  ].join(',');

  // 只在卡片范围内识别的角标文案（完整短文案才算）
  // 注意：直播只认「直播中 / 直播预告 / 正在直播」，不认单独的「直播」——
  // 顶部导航、搜索分类选项、按钮里到处都有「直播」两个字，认它会把导航和整列搜索结果都误隐藏。
  // 「正在直播」是精选页直播卡片上的实际角标文案（2026-12-27 Chrome 实测）。
  // 英文 / 海外版（TikTok）角标：Ad / Sponsored / LIVE（大小写不敏感）。
  const LABELS = Object.freeze({
    ad: Object.freeze(['广告', '赞助', '赞助内容', 'Ad', 'Ads', 'Sponsored', '推广']),
    live: Object.freeze(['直播中', '直播预告', '正在直播', 'LIVE', 'Live now'])
  });

  // 这些界面区域（导航 / 分类选项 / 搜索工具条）里的文字属于页面功能入口，绝不当作卡片角标
  const LABEL_FORBIDDEN_ZONES = [
    'header',
    'nav',
    '[role="navigation"]',
    '[role="banner"]',
    '[role="tablist"]',
    '[data-e2e="douyin-navigation"]',
    '#douyin-navigation',
    '#search-toolbar-container'
  ].join(',');

  // 卡片容器内部如果还套着「卡片候选」，说明它是列表 / 整页容器，不是一张卡片
  const NESTED_CARD_SELECTORS = [
    '.search-result-card',
    '.card-item',
    '.discover-video-card-item',
    '[data-e2e="search-result-card"]',
    '[data-e2e="related-video-card"]',
    '[data-e2e="video-card"]',
    '[data-e2e="user-post-item"]',
    '[data-e2e="feed-item"]',
    '[data-e2e="explore-item"]',
    '[data-e2e^="explore-hero-card-"]',
    '[data-e2e="video-detail-related-video"]',
    '[data-e2e="search-card-container"]',
    'div:has(> [data-e2e="search-card-desc"])'
  ].join(',');

  // 轻量无 :has() 版本：运行期批量 querySelectorAll / closest 使用，避免 Blink 反复评估 :has() 失效集
  // 搜索结果卡片（div 直接子节点为 search-card-desc）由 JS 通过 parentElement 精确补齐，结果与 :has() 完全等价。
  const CARD_DESC_SELECTOR = '[data-e2e="search-card-desc"]';
  const CARD_BASE_SELECTORS = CARD_SELECTORS.replace(',div:has(> [data-e2e="search-card-desc"])', '');
  const NESTED_CARD_BASE_SELECTORS = NESTED_CARD_SELECTORS.replace(',div:has(> [data-e2e="search-card-desc"])', '');

  // 卡片尺寸护栏：太小的（标签、按钮）和太大的（整页 / 信息流全屏页）都不算卡片
  const CARD_MIN_WIDTH = 120;
  const CARD_MIN_HEIGHT = 100;
  const CARD_MAX_VIEWPORT_RATIO = 0.92;

  // CSS 首帧直接隐藏（v0.3.6 精简：去掉 12 条多层嵌套 :has() 链，全部保留的选择器左侧范围都很窄，
  // 降低播放器频繁改 class 时触发的全页样式重算；更外层的微小容器由 cleaner.js 的 scanPromos 增量补齐）
  const DOWNLOAD_SELECTORS = Object.freeze([
    '#douyin-web-download-guide-container',
    '[data-popupid]:has(a[download*="douyin-downloader"])',
    'div:has(> a[download*="douyin-downloade"])',
    'a[download*="douyin-downloade"]',
    'a[href*="/downloadpage/pc"]',
    '.jx-pill',
    'div:has(> div > img[src*="jxWeakBtnBg"])',
    '[data-e2e="douyin-navigation"] div:has(> div > img[src*="douyin-pc-web"])',
    '[data-e2e="douyin-navigation"] div:has(> div:only-child > img[src*="douyin-pc-web"])',
    '[data-e2e="douyin-navigation"] div:only-child:has(> img[src*="/webcast/douyin_live/media/"])',
    // TikTok 网页版左侧导航底部的「获取应用」下载入口（2026-12-27 实测）
    '[data-e2e="side-nav-utilities-get-app"]'
  ]);

  // JS 增量清理下载入口外层小容器（只查少量链接/图片节点，不用 :has()）
  const DOWNLOAD_PROMO_ANCHOR_SELECTOR = [
    'a[download*="douyin-downloade"]',
    'a[href*="/downloadpage/pc"]',
    'img[src*="jxWeakBtnBg"]'
  ].join(',');

  // 登录弹窗容器：抖音之外，TikTok 网页版为 #login-modal（外层）与 [data-e2e="login-modal"]（role=dialog 内层）
  const LOGIN_SELECTORS = Object.freeze([
    'div[id^="login-full-panel-"]',
    '.douyin_login_iframe:has(iframe)',
    '[id^="related-video-card-login-guide"]',
    '#login-modal',
    '[data-e2e="login-modal"]'
  ]);

  // 登录弹窗自带关闭按钮：老结构是 .dy-account-close；新结构的关闭按钮没有稳定类名，
  // 只能按它独有的叉号 svg path 前缀识别（点击后由抖音自己的逻辑关闭弹窗、释放页面滚动与焦点）。
  const LOGIN_CLOSE_SELECTORS = Object.freeze([
    '.dy-account-close',
    'div:has(>svg path[d^="M12.7929 22.2426"])'
  ]);

  // TikTok 登录弹窗：只点它自带的关闭按钮（data-e2e="modal-close-inner-button"，aria-label="关闭"），
  // 不绕过登录；关掉后由 TikTok 自己解除遮罩与滚动锁定。
  const TIKTOK_LOGIN_SELECTORS = Object.freeze([
    '#login-modal',
    '[data-e2e="login-modal"]'
  ]);

  const TIKTOK_LOGIN_CLOSE_SELECTORS = Object.freeze([
    '[data-e2e="modal-close-inner-button"]',
    '[role="button"][aria-label="关闭"]',
    '[role="button"][aria-label="Close"]'
  ]);

  // TikTok 未登录时的年龄/登录提示弹窗（#login-modal 的另一种形态，hide_close_btn=1）：
  // 没有叉号，只有弹窗自带的「跳过 / Skip」按钮；点它等同于关闭提示，不登录、不绕过验证。
  const TIKTOK_LOGIN_SKIP_LABELS = Object.freeze(['跳过', '跳過', 'Skip']);

  // 评论区登录遮罩层的关闭按钮
  const COMMENT_GUIDE_CLOSE_SELECTOR = '.related-video-card-login-guide__footer-close';

  function normalizeLabel(text) {
    return String(text || '')
      .replace(/\s+/g, '')
      .trim();
  }

  function isAdLabel(text) {
    // 只认完整角标文案：避免把「广告投放技巧分享」这类标题误判成广告角标
    const t = normalizeLabel(text).toLowerCase();
    if (!t || t.length > 12) return false;
    return LABELS.ad.some((w) => normalizeLabel(w).toLowerCase() === t);
  }

  function isLiveLabel(text) {
    const t = normalizeLabel(text).toLowerCase();
    if (!t || t.length > 8) return false;
    return LABELS.live.some((w) => normalizeLabel(w).toLowerCase() === t);
  }

  function isCardSized(rect, viewportWidth, viewportHeight) {
    if (!rect) return false;
    if (rect.width < CARD_MIN_WIDTH || rect.height < CARD_MIN_HEIGHT) return false;
    const maxW = viewportWidth * CARD_MAX_VIEWPORT_RATIO;
    const maxH = viewportHeight * CARD_MAX_VIEWPORT_RATIO;
    if (viewportWidth && rect.width > maxW) return false;
    if (viewportHeight && rect.height > maxH) return false;
    return true;
  }

  const api = {
    CARD_SELECTORS,
    CARD_BASE_SELECTORS,
    CARD_DESC_SELECTOR,
    LABELS,
    LABEL_FORBIDDEN_ZONES,
    NESTED_CARD_SELECTORS,
    NESTED_CARD_BASE_SELECTORS,
    CARD_MIN_WIDTH,
    CARD_MIN_HEIGHT,
    CARD_MAX_VIEWPORT_RATIO,
    DOWNLOAD_SELECTORS,
    DOWNLOAD_PROMO_ANCHOR_SELECTOR,
    LOGIN_SELECTORS,
    LOGIN_CLOSE_SELECTORS,
    TIKTOK_LOGIN_SELECTORS,
    TIKTOK_LOGIN_CLOSE_SELECTORS,
    TIKTOK_LOGIN_SKIP_LABELS,
    COMMENT_GUIDE_CLOSE_SELECTOR,
    normalizeLabel,
    isAdLabel,
    isLiveLabel,
    isCardSized
  };

  root.STRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);