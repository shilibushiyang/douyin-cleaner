/*
 * 刷停 · 抖音网页净化（非官方）— 内容脚本入口
 */
(function () {
  'use strict';

  const Config = globalThis.STConfig;
  if (!Config || !globalThis.STCleaner || !globalThis.STVideoGuard) return;

  // 启动防闪：在 await storage 读配置之前先同步挂上默认开启类名。
  // 用户若关过某项，loadConfig 返回后会由 cleaner.applyClasses() 立即校正（默认配置零闪烁）。
  const preRoot = document.documentElement;
  if (preRoot) {
    preRoot.classList.add('st-on', 'st-hide-download', 'st-hide-login', 'st-hide-reddot');
  }

  const VIDEO_LABELS = [
    ['pauseWhenHidden', 'videoHiddenName'],
    ['pauseOffscreen', 'videoPauseOffscreenName'],
    ['releaseBuffer', 'videoReleaseName'],
    ['autoResume', 'videoResumeName'],
    ['keepIdleAlive', 'videoKeepIdleName'],
    ['noHoverPreview', 'videoHoverName']
  ];

  function translate(key, vars, lang) {
    return globalThis.STI18n ? globalThis.STI18n.t(key, vars, lang) : key;
  }

  Config.loadConfig().then((initial) => {
    let config = initial;
    const getConfig = () => config;

    const cleaner = new globalThis.STCleaner({ getConfig });
    const guard = new globalThis.STVideoGuard({
      getConfig,
      notify: (message) => cleaner.showToast(message, 2600)
    });

    cleaner.start();
    guard.start();

    // 弹窗修改设置 → storage.onChanged → 即时生效，无需刷新页面
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[Config.STORAGE_KEY]) return;
      const prev = config;
      config = Config.normalizeConfig(changes[Config.STORAGE_KEY].newValue);
      try {
        cleaner.updateConfig();
      } catch (err) {
        /* ignore */
      }
      try {
        guard.updateConfig();
      } catch (err) {
        /* ignore */
      }

      // 视频开关变化时给出「本页能处理几个视频」的明确反馈，解释网格页与详情页的差异
      if (!config.enabled || prev.lang !== config.lang || prev.enabled !== config.enabled) return;
      const cleanChanged = JSON.stringify(prev.clean) !== JSON.stringify(config.clean);
      if (cleanChanged) return; // 净化开关提示已由 cleaner.updateConfig 弹出
      const changed = [];
      for (const [key, labelKey] of VIDEO_LABELS) {
        if (prev.video[key] !== config.video[key]) {
          const zh = config.lang !== 'en';
          const on = config.video[key];
          changed.push(translate(labelKey, null, config.lang) + (zh ? (on ? '：开' : '：关') : (on ? ': ON' : ': OFF')));
        }
      }
      if (!changed.length) return;
      const join = translate('joinComma', null, config.lang);
      const labels = changed.join(join);
      const active = guard.getStats().activeTotal || 0;
      const msg =
        active > 0
          ? translate('videoToastOk', { labels, n: active }, config.lang)
          : translate('videoToastNoVideo', { labels }, config.lang);
      cleaner.showToast(msg, 3800);
    });

    // 弹窗读取状态 / 手动重扫
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg) return;
      if (msg.type === 'ST_GET_STATE') {
        let clean = { ad: 0, live: 0, keyword: 0, total: 0, cards: 0, blocked: '', loginClosed: 0 };
        let video = { total: 0, activeTotal: 0, released: 0, pausedOnly: 0, fragile: 0, restoredCount: 0 };
        try {
          clean = cleaner.getStats();
        } catch (err) {
          /* ignore */
        }
        try {
          video = guard.getStats();
        } catch (err) {
          /* ignore */
        }
        sendResponse({
          ok: true,
          version: chrome.runtime.getManifest().version,
          href: location.href,
          host: location.hostname,
          config,
          clean,
          video
        });
        return;
      }
      if (msg.type === 'ST_RESCAN') {
        let clean = {};
        let video = {};
        try {
          clean = cleaner.manualRescan();
        } catch (err) {
          /* ignore */
        }
        try {
          guard.evaluateAll();
          video = guard.getStats();
        } catch (err) {
          /* ignore */
        }
        sendResponse({
          ok: true,
          version: chrome.runtime.getManifest().version,
          href: location.href,
          host: location.hostname,
          clean,
          video
        });
      }
    });

    // 抖音 / TikTok 是单页应用：popstate 立即响应 + 轻量 1.5s URL 比对兜底
    window.addEventListener(
      'popstate',
      () => {
        cleaner.schedule();
      },
      true
    );
    let lastHref = location.href;
    setInterval(() => {
      if (location.href === lastHref) return;
      lastHref = location.href;
      try {
        cleaner.schedule();
      } catch (err) {
        /* ignore */
      }
    }, 1500);
  });
})();
