/*
 * 刷停 · 抖音网页净化（非官方）— 网页净化（DOM 层，只改本地显示）
 *
 * 负责：
 * 1) 按开关给 <html> 挂类名，配合 content.css 在首帧隐藏「下载推广 / 登录遮罩 / 红点」；
 * 2) 增量识别并隐藏「广告 / 直播」角标卡片与用户关键词命中的卡片（差分更新，不先清后挂，无闪烁）；
 * 3) 视频详情页（/video/<id> 或 /@用户/video/<id>）标题命中关键词时：提示条 + 遮罩 + 暂停视频，可点「仍然观看」；
 * 4) 点掉登录弹窗自带关闭按钮、自动点掉首次进详情的「我知道了」新手引导（不绕过登录）；
 * 5) 增量补齐下载推广外层容器与导航哈希类名红点、可选的「无操作自动暂停」点「继续播放」；
 * 6) 每次扫描后汇报后台角标与弹窗，并在页面左下角弹可见提示。
 *
 * 不修改网络请求、不调用平台接口、不发送任何数据。
 */
(function (root) {
  'use strict';

  const Rules = root.STRules;
  const Config = root.STConfig;
  const I18n = root.STI18n;

  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
    'SVG',
    'LINK',
    'TEXTAREA',
    'INPUT',
    'SELECT',
    'OPTION',
    'CODE',
    'PRE'
  ]);

  const OWN_IDS = ['st-toast', 'st-video-notice', 'st-video-veil'];
  const OWN_SELECTOR = OWN_IDS.map((id) => '#' + id).join(',');

  const CLEAN_LABELS = [
    ['downloadPrompts', 'cleanDownloadName'],
    ['loginPopup', 'cleanLoginName'],
    ['ads', 'cleanAdsName'],
    ['liveCards', 'cleanLiveName'],
    ['redDots', 'cleanRedDotName']
  ];

  function mk(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }

  function snapshotClean(cfg) {
    if (!cfg) return null;
    return {
      enabled: Boolean(cfg.enabled),
      lang: cfg.lang || 'zh',
      clean: {
        downloadPrompts: Boolean(cfg.clean.downloadPrompts),
        loginPopup: Boolean(cfg.clean.loginPopup),
        ads: Boolean(cfg.clean.ads),
        liveCards: Boolean(cfg.clean.liveCards),
        redDots: Boolean(cfg.clean.redDots),
        keywords: String(cfg.clean.keywords || '')
      }
    };
  }

  function isRedRgb(bg) {
    const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(String(bg || ''));
    if (!m) return false;
    const r = Number(m[1]);
    const g = Number(m[2]);
    const b = Number(m[3]);
    return r >= 210 && g <= 95 && b <= 130;
  }

  class Cleaner {
    constructor(options) {
      this.getConfig = options.getConfig;
      this.observer = null;
      this.pending = false;
      this.timer = 0;
      this.lastScanAt = 0;
      this.clickedClose = new WeakSet();
      this.clickedGuide = new WeakSet();
      this.loginClosed = 0;
      this.guideClosed = 0;
      this.idleKeepCount = 0;
      this.lastIdleClickAt = 0;
      this.idleTimer = 0;
      this.started = false;

      // 增量标记映射（el -> type 字符串，及 Set 集合），避免全清重挂
      this.marked = new Map();
      this.promoEls = new Set();
      this.dotEls = new Set();
      // 卡片可见时的宽高缓存：display:none 后 rect 为 0，用缓存防止「隐藏→判无效→取消隐藏」振荡
      this.cardRects = new WeakMap();

      this.cardTotal = 0;
      this.lastTotal = -1;
      this.delta = 0;
      this.dotDelta = 0;
      this.rescanCount = 0;
      this.lastScanMs = 0;

      this.toastEl = null;
      this.toastTextEl = null;
      this.toastTimer = 0;

      this.videoBlock = null; // { id, hit }
      this.noticeEl = null;
      this.veilEl = null;
      this.veilTimer = 0;
      this.lastVeilRectKey = '';
      this.pausedByUs = null;
      this.prevCfg = null;
    }

    start() {
      if (this.started) return;
      this.started = true;
      this.applyClasses();
      if (document.documentElement) {
        this.observer = new MutationObserver((mutations) => this.onMutations(mutations));
        // 不监听 src（懒加载图片频繁换 src 与屏蔽规则无关）；
        // class 变化在回调里过滤掉 <html>/<body>/播放器进度条/隐藏卡片内部的变化。
        this.observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['class', 'href']
        });
      }
      this.prevCfg = snapshotClean(this.getConfig());
      this.rescan();
      // 防无操作自动暂停兜底轮询：开关关闭时只做两个布尔判断立即返回，开销接近 0
      this.idleTimer = setInterval(() => this.checkIdleAutoPause(), 1500);
    }

    t(key, vars) {
      const cfg = this.getConfig() || {};
      return I18n ? I18n.t(key, vars, cfg.lang) : key;
    }

    updateConfig() {
      const prev = this.prevCfg;
      const cfg = this.getConfig();
      const langChanged = Boolean(prev && cfg && prev.lang !== String(cfg.lang || 'zh'));
      if (langChanged && this.videoBlock) {
        this.removeVideoBlock(false);
      }
      this.applyClasses();
      this.rescan();
      this.prevCfg = snapshotClean(cfg);
      this.checkIdleAutoPause();
      if (!prev || !cfg) return;
      if (langChanged) return;
      const changes = [];
      if (prev.enabled !== Boolean(cfg.enabled)) {
        changes.push(this.t(cfg.enabled ? 'toggleAllOn' : 'toggleAllOff'));
      } else {
        for (const [key, labelKey] of CLEAN_LABELS) {
          if (prev.clean[key] !== Boolean(cfg.clean[key])) {
            changes.push(this.t(cfg.clean[key] ? 'rowOn' : 'rowOff', { label: this.t(labelKey) }));
          }
        }
        if (prev.clean.keywords !== String(cfg.clean.keywords || '')) {
          const n = Config.parseKeywords(cfg.clean.keywords).length;
          changes.push(n > 0 ? this.t('keywordsUpdated', { n }) : this.t('keywordsCleared'));
        }
      }
      // 隐藏/恢复卡片数量有变化时 rescan 的 report() 已弹具体数量；其余情况也给出明确原因，避免「点了没反应」体感
      if (changes.length > 0 && this.delta === 0 && this.dotDelta === 0) {
        const extra = this.cardTotal > 0 ? this.t('toastNoHitCards', { cards: this.cardTotal }) : this.t('toastNoChange');
        this.showToast(`${changes.join(this.t('joinComma'))} · ${extra}`);
      } else if (changes.length > 0 && this.delta === 0) {
        this.showToast(changes.join(this.t('joinComma')));
      }
    }

    applyClasses() {
      const rootEl = document.documentElement;
      if (!rootEl) return;
      const cfg = this.getConfig();
      const on = Boolean(cfg && cfg.enabled);
      rootEl.classList.toggle('st-on', on);
      rootEl.classList.toggle('st-hide-download', on && Boolean(cfg.clean.downloadPrompts));
      rootEl.classList.toggle('st-hide-login', on && Boolean(cfg.clean.loginPopup));
      rootEl.classList.toggle('st-hide-reddot', on && Boolean(cfg.clean.redDots));
    }

    onMutations(mutations) {
      for (const m of mutations) {
        if (this.isRelevantMutation(m)) {
          this.schedule();
          return;
        }
      }
    }

    isRelevantMutation(m) {
      if (this.isOwnMutation(m)) return false;
      const target = m.target;
      const el = target && target.nodeType === 1 ? target : target && target.parentElement;
      if (!el || el.nodeType !== 1) return false;

      // 我们自己的提示条/遮罩，以及 <head> 里非 title 的脚本/样式插入不触发重扫
      try {
        if (this.isOwnEl(el)) return false;
        if (m.type === 'childList' && el !== document.head && el.closest('head') && !el.closest('title')) return false;
      } catch (err) {
        /* ignore */
      }

      if (m.type === 'attributes') {
        if (el === document.documentElement || el === document.body) return false;
        if (m.attributeName === 'class') {
          const cls = typeof el.className === 'string' ? el.className : '';
          // 播放器进度条/音量/滑块类名每帧都在变，过滤掉
          if (/progress|xgplayer|slider|volume-bar|play-bar/i.test(cls)) return false;
          try {
            if (el.matches(Rules.CARD_BASE_SELECTORS)) return true;
            if (el.children.length === 0 && this.isNearCard(el)) return true;
            if (el.matches('dialog, [role="dialog"], .semi-modal, .semi-portal, [class*="guide" i]')) return true;
          } catch (err) {
            return false;
          }
          return false;
        }
        // title / aria-label 变化（卡片角标或链接标题更新）或卡片附近 href/src 变化
        if (m.attributeName === 'title' || m.attributeName === 'aria-label') return true;
        return this.isNearCard(el);
      }

      if (m.type === 'characterData') {
        if (el.tagName === 'TITLE' || el.closest('title')) return true;
        if (SKIP_TAGS.has(el.tagName)) return false;
        const txt = String((m.target && m.target.data) || '').trim();
        if (!txt) return false;
        // 播放时间码 / 进度百分比（如 02:31、12%）高频变化忽略；其余非纯数字文本（含角标原地改字、关键词、倒计时提示）重扫
        if (/^[\d:：\s./%·-]+$/.test(txt)) return false;
        return true;
      }

      if (m.type === 'childList') {
        if (el.tagName === 'HEAD') return false;
        // 播放器内部进度/控制层子节点频繁增删忽略
        try {
          if (el.closest && el.closest('.xgplayer-progress, .xgplayer-slider, .xgplayer-volume, [data-e2e="video-progress"]')) return false;
        } catch (err) {
          /* ignore */
        }
        if (this.isNearCard(el)) return true;
        if (el.closest && el.closest('[data-e2e="douyin-navigation"], nav, [role="navigation"], [role="dialog"], dialog')) return true;

        for (const list of [m.addedNodes, m.removedNodes]) {
          for (const n of list || []) {
            if (n.nodeType === 3) {
              const t = String(n.data || '').trim();
              if (t && !/^[\d:：\s./%·-]+$/.test(t)) return true;
              continue;
            }
            if (n.nodeType !== 1 || SKIP_TAGS.has(n.tagName)) continue;
            if (this.isOwnEl(n)) continue;
            try {
              if (n.matches && (n.matches(Rules.CARD_BASE_SELECTORS) || n.matches(Rules.CARD_DESC_SELECTOR))) return true;
              if (n.matches && /^(IMG|VIDEO|CANVAS|DIALOG|BUTTON|A|H1)$/.test(n.tagName)) return true;
              if (n.querySelector && n.querySelector('video, img, [data-e2e], button')) return true;
              const nt = (n.textContent || '').trim();
              // 新增的小块文本节点（引导弹层文案、通知条、角标容器等）
              if (nt && nt.length <= 200 && !/^[\d:：\s./%·-]+$/.test(nt)) return true;
            } catch (err) {
              /* ignore */
            }
          }
        }
        return false;
      }
      return false;
    }

    isNearCard(el) {
      if (!el || typeof el.closest !== 'function') return false;
      try {
        if (el.closest(Rules.CARD_BASE_SELECTORS)) return true;
        if (el.closest(Rules.CARD_DESC_SELECTOR)) return true;
        if (el.querySelector && el.querySelector(Rules.CARD_DESC_SELECTOR)) return true;
      } catch (err) {
        return false;
      }
      return false;
    }

    schedule() {
      if (this.pending) return;
      this.pending = true;
      const hidden = document.visibilityState === 'hidden';
      const minGap = hidden ? 1500 : 600;
      const baseDelay = hidden ? 900 : 260;
      const wait = Math.max(baseDelay, minGap - (Date.now() - this.lastScanAt), 60);
      this.timer = setTimeout(() => {
        this.pending = false;
        this.timer = 0;
        this.rescan();
      }, wait);
    }

    /* ---------- 自己的 DOM 节点不参与扫描 ---------- */

    isOwnEl(el) {
      if (!el || el.nodeType !== 1) return false;
      try {
        return OWN_IDS.includes(el.id) || Boolean(el.closest(OWN_SELECTOR));
      } catch (err) {
        return false;
      }
    }

    isOwnMutation(m) {
      if (m.type === 'attributes' || m.type === 'characterData') {
        const node = m.target;
        const el = node && node.nodeType === 1 ? node : node && node.parentElement;
        return this.isOwnEl(el);
      }
      const nodes = [];
      for (const n of m.addedNodes || []) nodes.push(n);
      for (const n of m.removedNodes || []) nodes.push(n);
      if (nodes.length === 0) return true;
      return nodes.every((n) => {
        if (n.nodeType === 3 || n.nodeType === 8) return this.isOwnEl(n.parentElement);
        return this.isOwnEl(n);
      });
    }

    clearMarks(type) {
      for (const [el, info] of Array.from(this.marked.entries())) {
        const curType = typeof info === 'string' ? info : info && info.type;
        if (type && curType !== type) continue;
        if (el.isConnected) {
          el.removeAttribute('data-st-hidden');
          el.removeAttribute('data-st-reason');
        }
        this.marked.delete(el);
      }
      if (!type) {
        for (const el of document.querySelectorAll('[data-st-hidden]')) {
          el.removeAttribute('data-st-hidden');
          el.removeAttribute('data-st-reason');
        }
        this.marked.clear();
      }
    }

    /* ---------- 主扫描：先集中读取，再差分写入 ---------- */

    rescan() {
      const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      this.applyClasses();
      const cfg = this.getConfig();
      if (!cfg || !document.body) return;

      if (!cfg.enabled) {
        this.clearMarks();
        this.reconcileFlagSet(this.promoEls, new Set(), 'data-st-promo');
        this.promoEls = new Set();
        this.reconcileFlagSet(this.dotEls, new Set(), 'data-st-dot');
        this.dotEls = new Set();
        this.dotDelta = 0;
        this.removeVideoBlock(true);
        this.cardTotal = this.collectCards().validCards.length;
        this.report();
        this.lastScanAt = Date.now();
        return;
      }

      const clean = cfg.clean;
      const { validCards } = this.collectCards();

      // —— 读阶段（无任何 DOM 写，避免读写交错导致强制同步布局）——
      const nextMarks = new Map();
      const liveEnabled = Boolean(clean.liveCards) && !this.isLiveTabActive();
      if (clean.ads || liveEnabled) this.collectLabelMarks(validCards, Boolean(clean.ads), liveEnabled, nextMarks);

      const keywords = Config.parseKeywords(clean.keywords);
      if (keywords.length > 0) this.collectKeywordMarks(validCards, keywords, nextMarks);

      // —— 写阶段（只改有差异的节点）——
      this.reconcileHidden(nextMarks);
      this.scanDetailVideo(keywords);
      if (clean.loginPopup) {
        this.closeLoginDialog();
        this.closeGuideOverlay();
      }
      this.scanPromos(Boolean(clean.downloadPrompts));
      this.scanRedDots(Boolean(clean.redDots));
      this.checkIdleAutoPause();

      this.cardTotal = validCards.length;
      this.lastScanAt = Date.now();
      this.rescanCount += 1;
      this.report();

      const t1 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      this.lastScanMs = Math.round((t1 - t0) * 100) / 100;
    }

    manualRescan() {
      this.rescan();
      const st = this.getHiddenCounts();
      this.showToast(this.t('toastRescan', { cards: this.cardTotal, hidden: st.total }), 3200);
      return this.getStats();
    }

    reconcileHidden(nextMarks) {
      for (const [el] of Array.from(this.marked.entries())) {
        if (!nextMarks.has(el)) {
          if (el.isConnected) {
            el.removeAttribute('data-st-hidden');
            el.removeAttribute('data-st-reason');
          }
          this.marked.delete(el);
        }
      }
      for (const [el, info] of nextMarks) {
        const prevType = this.marked.get(el);
        const reason = String(info.reason || '').slice(0, 40);
        if (prevType === info.type && el.getAttribute('data-st-hidden') === info.type) {
          if (el.getAttribute('data-st-reason') !== reason) el.setAttribute('data-st-reason', reason);
          continue;
        }
        el.setAttribute('data-st-hidden', info.type);
        el.setAttribute('data-st-reason', reason);
        this.marked.set(el, info.type);
      }
    }

    reconcileFlagSet(prevSet, nextSet, attr) {
      for (const el of prevSet) {
        if (!nextSet.has(el)) {
          if (el.isConnected) el.removeAttribute(attr);
          prevSet.delete(el);
        }
      }
      for (const el of nextSet) {
        if (el.getAttribute(attr) !== '1') el.setAttribute(attr, '1');
      }
    }

    /* ---------- 统计与提示 ---------- */

    getHiddenCounts() {
      let ad = 0;
      let live = 0;
      let keyword = 0;
      for (const [el, type] of this.marked) {
        if (!el.isConnected) continue;
        if (type === 'ad') ad += 1;
        else if (type === 'live') live += 1;
        else if (type === 'keyword') keyword += 1;
      }
      return { ad, live, keyword, total: ad + live + keyword };
    }

    countVisibleCards() {
      const { validCards } = this.collectCards();
      let n = 0;
      for (const card of validCards) {
        if (card.hasAttribute('data-st-hidden')) continue;
        n += 1;
      }
      return n;
    }

    breakdownText(st) {
      const parts = [];
      if (st.ad) parts.push(this.t('pageBreakdownAd', { n: st.ad }));
      if (st.live) parts.push(this.t('pageBreakdownLive', { n: st.live }));
      if (st.keyword) parts.push(this.t('pageBreakdownKeyword', { n: st.keyword }));
      return parts.length ? ` · ${parts.join(' · ')}` : '';
    }

    report() {
      if (!document.body) return;
      const st = this.getHiddenCounts();
      const blocked = this.videoBlock ? this.videoBlock.hit : '';
      const prev = this.lastTotal;
      this.lastTotal = st.total;
      this.delta = 0;
      if (prev < 0) {
        if (st.total > 0) {
          this.showToast(
            this.t('toastHidden', { total: st.total, cards: this.cardTotal, breakdown: this.breakdownText(st) })
          );
        }
      } else {
        this.delta = st.total - prev;
        if (this.delta > 0) {
          this.showToast(
            this.t('toastHidden', { total: st.total, cards: this.cardTotal, breakdown: this.breakdownText(st) })
          );
        } else if (this.delta < 0) {
          this.showToast(this.t('toastRestored', { back: -this.delta, total: st.total }));
        }
      }
      const badge = st.total + (blocked ? 1 : 0);
      try {
        chrome.runtime.sendMessage(
          { type: 'ST_PAGE_STATS', hidden: st.total, cards: this.cardTotal, blocked: blocked ? 1 : 0, badge },
          () => {
            void chrome.runtime.lastError;
          }
        );
      } catch (err) {
        /* ignore */
      }
    }

    showToast(message, ms) {
      if (!document.body) return;
      const life = typeof ms === 'number' ? ms : 3800;
      if (!this.toastEl || !this.toastEl.isConnected) {
        this.toastEl = mk('div', null, null);
        this.toastEl.id = 'st-toast';
        this.toastEl.setAttribute('role', 'status');
        const brand = mk('span', 'st-toast-brand', '刷停');
        this.toastTextEl = mk('span', 'st-toast-text', '');
        this.toastEl.append(brand, this.toastTextEl);
        document.body.appendChild(this.toastEl);
      }
      if (this.toastTextEl.textContent !== message) this.toastTextEl.textContent = message;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => {
        if (this.toastEl) this.toastEl.remove();
        this.toastEl = null;
        this.toastTextEl = null;
      }, life);
    }

    /* ---------- 卡片识别（轻量选择器 + 当轮缓存） ---------- */

    isLiveTabActive() {
      try {
        return new URLSearchParams(window.location.search).get('type') === 'live';
      } catch (err) {
        return false;
      }
    }

    collectCards() {
      const set = new Set();
      try {
        for (const el of document.querySelectorAll(Rules.CARD_BASE_SELECTORS)) set.add(el);
        // 与 div:has(> [data-e2e="search-card-desc"]) 完全等价的父节点补齐（无 :has()）
        for (const desc of document.querySelectorAll(Rules.CARD_DESC_SELECTOR)) {
          const p = desc.parentElement;
          if (p && p.tagName === 'DIV') set.add(p);
        }
      } catch (err) {
        return { allCards: [], validCards: [] };
      }
      const allCards = Array.from(set);
      const validCards = [];
      const cache = new Map();
      this._cardValidCache = cache;
      for (const card of allCards) {
        if (this.isCardValidCached(card)) validCards.push(card);
      }
      return { allCards, validCards };
    }

    isCardValidCached(card) {
      const cache = this._cardValidCache;
      if (cache && cache.has(card)) return cache.get(card);
      const ok = this.isValidCardCandidate(card);
      if (cache) cache.set(card, ok);
      return ok;
    }

    isValidCardCandidate(el) {
      if (!el || el === document.body || el === document.documentElement) return false;
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      const r = el.getBoundingClientRect();
      if (r.width > 0) {
        this.cardRects.set(el, { width: r.width, height: r.height });
        if (!Rules.isCardSized(r, vw, vh)) return false;
      } else if (el.hasAttribute('data-st-hidden') && this.cardRects.has(el)) {
        // 被我们隐藏（display:none）的卡片 rect 全 0，沿用隐藏前的可见尺寸缓存继续判定，避免闪烁振荡
        if (!Rules.isCardSized(this.cardRects.get(el), vw, vh)) return false;
      } else {
        return false;
      }
      try {
        if (el.matches(Rules.LABEL_FORBIDDEN_ZONES) || el.closest(Rules.LABEL_FORBIDDEN_ZONES)) return false;
        if (el.querySelector(Rules.LABEL_FORBIDDEN_ZONES)) return false;
        if (el.querySelector(Rules.NESTED_CARD_BASE_SELECTORS)) return false;
        // 仅对「非标准卡片选择器、靠 search-card-desc 父节点补齐」的元素，确认它是 desc 的直系父卡片而非列表大容器
        if (!el.matches(Rules.CARD_BASE_SELECTORS)) {
          for (const desc of el.querySelectorAll(Rules.CARD_DESC_SELECTOR)) {
            if (desc.parentElement !== el) return false;
          }
        }
      } catch (err) {
        return false;
      }
      if (!el.querySelector('video, img, canvas')) return false;
      return true;
    }

    findCardContainer(el) {
      if (!el || typeof el.closest !== 'function') return null;
      try {
        if (el.closest(Rules.LABEL_FORBIDDEN_ZONES)) return null;
        let candidate = el.closest(Rules.CARD_BASE_SELECTORS);
        if (!candidate) {
          const desc = el.closest(Rules.CARD_DESC_SELECTOR);
          if (desc && desc.parentElement && desc.parentElement.tagName === 'DIV') candidate = desc.parentElement;
        }
        if (candidate && this.isCardValidCached(candidate)) return candidate;
      } catch (err) {
        return null;
      }
      return null;
    }

    collectLabelMarks(validCards, adsOn, liveEnabled, outMap) {
      for (const card of validCards) {
        if (outMap.has(card)) continue;
        let foundType = '';
        let foundReason = '';
        const walker = document.createTreeWalker(card, NodeFilter.SHOW_ELEMENT, {
          acceptNode: (node) => {
            if (node !== card && (node.tagName === 'LI' || node.hasAttribute('data-st-hidden'))) return NodeFilter.FILTER_REJECT;
            if (SKIP_TAGS.has(node.tagName)) return NodeFilter.FILTER_REJECT;
            if (node.children && node.children.length > 0) return NodeFilter.FILTER_SKIP;
            return NodeFilter.FILTER_ACCEPT;
          }
        });

        let el = walker.nextNode();
        while (el) {
          if (!this.isOwnEl(el)) {
            const raw = el.textContent || '';
            if (raw.length <= 16) {
              const trimmed = raw.trim();
              if (trimmed && trimmed.length <= 12 && trimmed.replace(/\s+/g, '').length <= 12) {
                if (adsOn && Rules.isAdLabel(trimmed)) {
                  foundType = 'ad';
                  foundReason = trimmed;
                  break;
                }
                if (liveEnabled && Rules.isLiveLabel(trimmed)) {
                  foundType = 'live';
                  foundReason = trimmed;
                  break;
                }
              }
            }
          }
          el = walker.nextNode();
        }
        if (foundType) outMap.set(card, { type: foundType, reason: foundReason });
      }
    }

    cardTextOf(card) {
      // display:none 的元素走 textContent，保证已隐藏卡片被 React 换内容后关键词仍能重新判定
      let text = card.hasAttribute('data-st-hidden') ? (card.textContent || '') : (card.innerText || card.textContent || '');
      try {
        let extra = '';
        let n = 0;
        for (const el of card.querySelectorAll('[title], [aria-label]')) {
          const v = el.getAttribute('title') || el.getAttribute('aria-label');
          if (v && v.length > 2) {
            extra += '\n' + v;
            n += 1;
            if (n >= 6) break;
          }
        }
        if (extra) text += extra;
      } catch (err) {
        /* ignore */
      }
      return text.slice(0, 1600);
    }

    collectKeywordMarks(validCards, keywords, outMap) {
      if (!keywords || keywords.length === 0) return;
      for (const card of validCards) {
        if (outMap.has(card)) continue;
        const hit = Config.matchesKeywords(this.cardTextOf(card), keywords);
        if (hit) outMap.set(card, { type: 'keyword', reason: hit });
      }
    }

    /* ---------- 视频详情页：命中的视频直接拦截并提示（可放行） ---------- */

    currentVideoId() {
      const m = /^\/(?:@[^/]+\/)?video\/(\d+)/.exec(location.pathname || '');
      return m ? m[1] : '';
    }

    dismissKey(id) {
      return 'st:watch:' + id;
    }

    isDismissed(id) {
      try {
        return sessionStorage.getItem(this.dismissKey(id)) === '1';
      } catch (err) {
        return false;
      }
    }

    dismissVideo(id) {
      try {
        sessionStorage.setItem(this.dismissKey(id), '1');
      } catch (err) {
        /* ignore */
      }
    }

    detailTitleText() {
      const parts = [];
      if (document.title) parts.push(document.title);
      const hs = document.querySelectorAll('h1');
      let n = 0;
      for (const h of hs) {
        if (n >= 3) break;
        const t = (h.innerText || h.textContent || '').trim();
        if (t) {
          parts.push(t);
          n += 1;
        }
      }
      try {
        const vh = window.innerHeight || 0;
        const descs = document.querySelectorAll('[data-e2e="video-desc"]');
        let got = false;
        for (const d of descs) {
          const r = d.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= vh) continue;
          const t = (d.innerText || d.textContent || '').trim();
          if (t) {
            parts.push(t.slice(0, 400));
            got = true;
            break;
          }
        }
        if (!got) {
          const main = this.findMainVideo();
          const scope = main && typeof main.closest === 'function' ? main.closest('article, section') : null;
          const link = scope ? scope.querySelector('a[href*="/video/"][title]') : null;
          const tt = link ? (link.getAttribute('title') || '').trim() : '';
          if (tt) parts.push(tt.slice(0, 200));
        }
      } catch (err) {
        /* ignore */
      }
      return parts.join('\n').slice(0, 900);
    }

    findMainVideo() {
      let best = null;
      let bestArea = 0;
      let videos = [];
      try {
        videos = document.querySelectorAll('video');
      } catch (err) {
        return null;
      }
      const vh = window.innerHeight || 0;
      for (const v of videos) {
        if (!(v instanceof HTMLVideoElement)) continue;
        if (this.isOwnEl(v)) continue;
        const r = v.getBoundingClientRect();
        if (r.width < 300 || r.height < 180) continue;
        if (r.bottom <= 0 || r.top >= vh) continue;
        const area = r.width * r.height;
        if (area > bestArea) {
          bestArea = area;
          best = v;
        }
      }
      return best;
    }

    syncVeil() {
      const veil = this.veilEl;
      if (!veil || !veil.isConnected) return;
      const v = this.findMainVideo();
      if (!v) {
        if (veil.style.display !== 'none') {
          veil.style.setProperty('display', 'none', 'important');
          this.lastVeilRectKey = 'none';
        }
        return;
      }
      const r = v.getBoundingClientRect();
      const key = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',');
      if (key !== this.lastVeilRectKey) {
        const s = veil.style;
        s.setProperty('display', 'flex', 'important');
        s.left = Math.round(r.left) + 'px';
        s.top = Math.round(r.top) + 'px';
        s.width = Math.round(r.width) + 'px';
        s.height = Math.round(r.height) + 'px';
        this.lastVeilRectKey = key;
      }
      if (!v.paused) {
        try {
          v.pause();
        } catch (err) {
          /* ignore */
        }
      }
    }

    scanDetailVideo(keywords) {
      const id = this.currentVideoId();
      if (!id || this.isDismissed(id) || !keywords || keywords.length === 0) {
        if (this.videoBlock) this.removeVideoBlock(keywords && keywords.length === 0);
        return;
      }
      const hit = Config.matchesKeywords(this.detailTitleText(), keywords);
      if (!hit) {
        if (this.videoBlock) this.removeVideoBlock(true);
        return;
      }
      this.showVideoBlock(id, hit);
    }

    showVideoBlock(id, hit) {
      if (
        this.videoBlock &&
        this.videoBlock.id === id &&
        this.videoBlock.hit === hit &&
        this.noticeEl &&
        this.noticeEl.isConnected &&
        this.veilEl &&
        this.veilEl.isConnected
      ) {
        const cur = this.findMainVideo();
        if (cur && !cur.paused) {
          try {
            cur.pause();
          } catch (err) {
            /* ignore */
          }
        }
        return;
      }
      this.removeVideoBlock(false);
      if (!document.body) return;

      const close = () => this.dismissCurrent(id);

      const bar = mk('div', null, null);
      bar.id = 'st-video-notice';
      bar.setAttribute('role', 'alert');
      const badge = mk('span', 'st-vn-badge', this.t('blockBadge'));
      const body = mk('div', 'st-vn-body', null);
      const title = mk('strong', 'st-vn-title', this.t('blockTitle'));
      const reason = mk('span', 'st-vn-reason', this.t('blockReason', { hit }));
      const hint = mk('span', 'st-vn-hint', this.t('blockHint'));
      body.append(title, reason, hint);
      const watch = mk('button', 'st-vn-watch', this.t('watchAnyway'));
      watch.type = 'button';
      watch.addEventListener('click', close);
      bar.append(badge, body, watch);
      document.body.appendChild(bar);

      const veil = mk('div', null, null);
      veil.id = 'st-video-veil';
      const vTitle = mk('div', 'st-veil-title', this.t('veilTitle'));
      const vReason = mk('div', 'st-veil-reason', this.t('blockReason', { hit }));
      const vHint = mk(
        'div',
        'st-veil-hint',
        this.t(/tiktok\./i.test(location.hostname) ? 'veilHintTiktok' : 'veilHintDouyin')
      );
      const vWatch = mk('button', 'st-veil-watch', this.t('watchAnyway'));
      vWatch.type = 'button';
      vWatch.addEventListener('click', close);
      veil.append(vTitle, vReason, vHint, vWatch);
      document.body.appendChild(veil);

      this.noticeEl = bar;
      this.veilEl = veil;
      this.videoBlock = { id, hit };
      this.lastVeilRectKey = '';

      const v = this.findMainVideo();
      if (v) {
        this.pausedByUs = v;
        try {
          v.pause();
        } catch (err) {
          /* ignore */
        }
      }
      this.syncVeil();
      clearInterval(this.veilTimer);
      this.veilTimer = setInterval(() => this.syncVeil(), 400);
    }

    removeVideoBlock(resume) {
      clearInterval(this.veilTimer);
      this.veilTimer = 0;
      if (this.noticeEl) this.noticeEl.remove();
      if (this.veilEl) this.veilEl.remove();
      this.noticeEl = null;
      this.veilEl = null;
      this.videoBlock = null;
      this.lastVeilRectKey = '';
      const v = this.pausedByUs;
      this.pausedByUs = null;
      if (resume && v && v.isConnected && v.paused) {
        try {
          const p = v.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (err) {
          /* ignore */
        }
      }
    }

    dismissCurrent(id) {
      this.dismissVideo(id);
      const v = this.findMainVideo();
      this.removeVideoBlock(false);
      if (v && v.paused) {
        try {
          const p = v.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (err) {
          /* ignore */
        }
      }
      this.report();
    }

    /* ---------- 登录弹窗与新手引导（只点页面自带按钮） ---------- */

    clickCloseButton(rootEl, selectors) {
      if (!rootEl) return false;
      for (const sel of selectors) {
        let btn = null;
        try {
          btn = rootEl.querySelector(sel);
        } catch (err) {
          continue;
        }
        if (!btn || this.clickedClose.has(btn)) continue;
        this.clickedClose.add(btn);
        try {
          btn.click();
          this.loginClosed += 1;
        } catch (err) {
          /* 失败时由 CSS 兜底隐藏 */
        }
        return true;
      }
      return false;
    }

    closeLoginDialog() {
      for (const panel of document.querySelectorAll('div[id^="login-full-panel-"]')) {
        this.clickCloseButton(panel, Rules.LOGIN_CLOSE_SELECTORS);
      }
      for (const guide of document.querySelectorAll('[id^="related-video-card-login-guide"]')) {
        this.clickCloseButton(guide, [Rules.COMMENT_GUIDE_CLOSE_SELECTOR]);
      }
      for (const modal of document.querySelectorAll(Rules.TIKTOK_LOGIN_SELECTORS.join(','))) {
        if (this.clickCloseButton(modal, Rules.TIKTOK_LOGIN_CLOSE_SELECTORS)) continue;
        this.clickTikTokSkipButton(modal);
      }
    }

    clickTikTokSkipButton(modal) {
      if (!modal) return false;
      const skipLabels = (Rules.TIKTOK_LOGIN_SKIP_LABELS || [])
        .map((w) => Rules.normalizeLabel(w).toLowerCase())
        .filter(Boolean);
      if (!skipLabels.length) return false;
      for (const btn of modal.querySelectorAll('button, [role="button"]')) {
        if (this.clickedClose.has(btn)) continue;
        const rawText = btn.textContent || btn.getAttribute('aria-label') || '';
        const label = Rules.normalizeLabel(rawText).toLowerCase();
        if (!label || !skipLabels.includes(label)) continue;
        this.clickedClose.add(btn);
        try {
          btn.click();
          this.loginClosed += 1;
        } catch (err) {
          /* 点不到就保持原样，不强行隐藏 */
        }
        return true;
      }
      return false;
    }

    /**
     * 首次打开详情弹层时抖音会盖一层 position:fixed 的新手操作教学（「滚动鼠标…」「我知道了」按钮）。
     * 找到 fixed 引导层里自带的确切文案按钮点一下，让 React 自己卸载遮罩（只 CSS 隐藏会残留拦截层）。
     */
    closeGuideOverlay() {
      for (const btn of document.querySelectorAll('button, [role="button"]')) {
        const label = (btn.textContent || '').trim();
        if (label !== '我知道了' && label !== '知道了' && label !== 'Got it') continue;
        if (this.clickedGuide.has(btn) || this.isOwnEl(btn)) continue;

        let fixedBox = null;
        let cur = btn.parentElement;
        for (let i = 0; i < 6 && cur && cur !== document.body; i++, cur = cur.parentElement) {
          try {
            if (getComputedStyle(cur).position === 'fixed') {
              fixedBox = cur;
              break;
            }
          } catch (err) {
            break;
          }
        }
        if (!fixedBox) continue;
        const txt = fixedBox.textContent || '';
        if (txt.length > 400) continue;
        const looksGuide =
          /滚动|键盘上下键|上下按钮|滚轮/.test(txt) || (/scroll/i.test(txt) && /mouse|key|click/i.test(txt));
        if (!looksGuide) continue;

        this.clickedGuide.add(btn);
        try {
          btn.click();
          this.guideClosed += 1;
          this.showToast(this.t('toastGuideClosed'), 3400);
        } catch (err) {
          /* ignore */
        }
      }
    }

    /* ---------- 下载推广外框与红点增量标记 ---------- */

    scanPromos(enabled) {
      const next = new Set();
      if (enabled) {
        let links = [];
        try {
          links = document.querySelectorAll(Rules.DOWNLOAD_PROMO_ANCHOR_SELECTOR);
        } catch (err) {
          links = [];
        }
        for (const el of links) {
          if (this.isOwnEl(el)) continue;
          // 已被标记隐藏的祖先直接保留标记，防止 display:none 后 rect 变 0 导致标记向内层 <a> 漂移振荡
          const markedAnc = el.closest && el.closest('[data-st-promo]');
          if (markedAnc) {
            next.add(markedAnc);
            continue;
          }
          let target = el;
          // 向上最多 3 层收拢「刚好包住这个小入口」的小容器，清掉残留占位，不碰导航列表本体
          for (let i = 0; i < 3; i += 1) {
            const p = target.parentElement;
            if (!p || p === document.body || /^(UL|NAV|HEADER|MAIN|BODY)$/.test(p.tagName)) break;
            const r = p.getBoundingClientRect();
            if (r.width < 8 || r.height < 8 || r.width > 160 || r.height > 110) break;
            if (((p.textContent || '').trim()).length > 16) break;
            target = p;
          }
          next.add(target);
        }
      }
      const prev = this.promoEls;
      this.reconcileFlagSet(prev, next, 'data-st-promo');
      this.promoEls = next;
    }

    scanRedDots(enabled) {
      const next = new Set();
      if (enabled) {
        let scopes = [];
        try {
          scopes = document.querySelectorAll('[data-e2e="douyin-navigation"], nav, [role="navigation"]');
        } catch (err) {
          scopes = [];
        }
        for (const scope of scopes) {
          let nodes = [];
          try {
            nodes = scope.querySelectorAll('div, span, i');
          } catch (err) {
            continue;
          }
          for (const el of nodes) {
            if (el.childElementCount !== 0) continue;
            if ((el.textContent || '').trim() !== '') continue;
            if (el.hasAttribute('data-st-dot')) {
              // 已隐藏的节点 rect 为 0，凭旧标记保留，等关闭开关或离开导航再清理
              next.add(el);
              continue;
            }
            if (this.isOwnEl(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 4 || r.width > 14 || r.height < 4 || r.height > 14) continue;
            const ratio = Math.max(r.width, r.height) / Math.min(r.width, r.height);
            if (ratio > 1.4) continue;
            let bg = '';
            try {
              bg = getComputedStyle(el).backgroundColor;
            } catch (err) {
              bg = '';
            }
            if (isRedRgb(bg)) next.add(el);
          }
        }
      }
      const prevCount = this.dotEls.size;
      this.reconcileFlagSet(this.dotEls, next, 'data-st-dot');
      this.dotEls = next;
      this.dotDelta = next.size - prevCount;
    }

    /* ---------- 防「长时间无操作」自动暂停（opt-in，前台才生效） ---------- */

    checkIdleAutoPause() {
      const cfg = this.getConfig();
      if (!cfg || !cfg.enabled || !cfg.video || !cfg.video.keepIdleAlive) return;
      if (document.visibilityState !== 'visible' || !document.body || this.videoBlock) return;
      if (Date.now() - this.lastIdleClickAt < 8000) return;

      // 用原生 TreeWalker 找文本节点（C++ 层遍历，只命中第一个即停），避免 querySelectorAll 全量匹配文本
      let textNode = null;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => {
          const p = node.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (SKIP_TAGS.has(p.tagName)) return NodeFilter.FILTER_REJECT;
          if (this.isOwnEl(p) || p.closest('[data-st-hidden]')) return NodeFilter.FILTER_REJECT;
          const data = node.data || '';
          if (data.includes('长时间无操作') || /paused due to inactivity|inactive for/i.test(data)) {
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_REJECT;
        }
      });
      textNode = walker.nextNode();
      if (!textNode) return;

      let box = textNode.parentElement;
      let targetBtn = null;
      let sawPausedText = false;
      for (let i = 0; i < 8 && box && box !== document.body; i++, box = box.parentElement) {
        const txt = box.textContent || '';
        if (txt.length > 600) break;
        if (txt.includes('已暂停播放') || /paused due to inactivity/i.test(txt)) sawPausedText = true;
        if (!sawPausedText) {
          if (txt.length > 240) break;
          continue;
        }
        for (const el of box.querySelectorAll('button, div, span, a, [role="button"]')) {
          if (this.isOwnEl(el)) continue;
          // 节点自身精确等于「继续播放」，绝不匹配「使用客户端免弹窗」或其父容器
          const label = (el.textContent || '').trim();
          if (label !== '继续播放' && label !== 'Keep playing' && label !== 'Continue watching') continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            targetBtn = el;
            break;
          }
        }
        if (targetBtn) break;
      }
      if (!targetBtn) return;

      this.lastIdleClickAt = Date.now();
      try {
        targetBtn.click();
        this.idleKeepCount += 1;
        this.showToast(this.t('toastIdleResumed'), 3200);
      } catch (err) {
        /* ignore */
      }
    }

    getStats() {
      const st = this.getHiddenCounts();
      return {
        ad: st.ad,
        live: st.live,
        keyword: st.keyword,
        total: st.total,
        cards: this.cardTotal,
        blocked: this.videoBlock ? this.videoBlock.hit : '',
        loginClosed: this.loginClosed,
        guideClosed: this.guideClosed,
        idleKeepCount: this.idleKeepCount,
        promoCount: this.promoEls.size,
        redDotCount: this.dotEls.size,
        rescanCount: this.rescanCount,
        lastScanMs: this.lastScanMs
      };
    }
  }

  root.STCleaner = Cleaner;
})(typeof globalThis !== 'undefined' ? globalThis : this);
