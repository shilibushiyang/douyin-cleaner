/*
 * 刷停 · 抖音网页净化（非官方）— 离屏/切后台视频暂停 + 缓冲释放 + 悬停预览管控
 *
 * 做什么：
 * - 监听页面上的 <video>，滑出视口（或切到后台标签页）后暂停；
 * - 对 http(s) 渐进式视频，在暂停后移除 src / source 并 load()，释放解码器与已缓冲数据；
 * - 回到视口（或开启离屏播放后回到前台）时恢复原 src、播放进度、静音与倍速状态，并按开关自动恢复播放；
 * - blob:（直播 / MediaSource）视频只暂停不释放，避免无法恢复；
 * - 全屏 / 画中画里的视频不动；
 * - 可选「禁悬停预览」：卡片容器内的预览视频一播放即暂停（详情弹层主播放器不受影响）。
 *
 * v0.3.6 优化：记录暂停原因（hidden / offscreen），修复交叉开关下的恢复死角；MutationObserver 合并扫描、
 * 兜底心跳从 800ms 降为 2000ms 且不再重复 querySelectorAll('video')。
 */
(function (root) {
  'use strict';

  const Policy = root.STVideoPolicy;
  const I18n = root.STI18n;

  // 列表 / 瀑布流 / 探索页卡片容器（不含详情弹层播放器）
  const PREVIEW_CARD_SELECTOR = [
    '.discover-video-card-item',
    '.card-item',
    '.search-result-card',
    '[data-e2e="search-result-card"]',
    '[data-e2e="video-card"]',
    '[data-e2e="user-post-item"]',
    '[data-e2e="feed-item"]',
    '[data-e2e="explore-item"]',
    '[data-e2e^="explore-hero-card-"]',
    '[data-e2e="search-card-container"]'
  ].join(',');

  class VideoGuard {
    constructor(options) {
      this.getConfig = options.getConfig;
      this.notify = typeof options.notify === 'function' ? options.notify : null;
      this.states = new WeakMap();
      this.videos = new Set();
      this.fragile = new WeakSet();
      this.io = null;
      this.mo = null;
      this.scanTimer = 0;
      this.tickTimer = 0;
      this.timers = new WeakMap();
      this.started = false;
      this.restoredCount = 0;
      this.pausedCount = 0;
      this.releasedCount = 0;
      this.hoverBlockedCount = 0;
      this.hiddenCycles = 0;
      this.hiddenNoticePending = false;
    }

    t(key, vars) {
      const cfg = this.getConfig() || {};
      return I18n ? I18n.t(key, vars, cfg.lang) : key;
    }

    noteResumed() {
      if (!this.hiddenNoticePending || document.visibilityState === 'hidden') return;
      this.hiddenNoticePending = false;
      if (this.notify) {
        try {
          this.notify(this.t('toastResumed', { paused: this.pausedCount, restored: this.restoredCount }));
        } catch (err) {
          /* ignore */
        }
      }
    }

    start() {
      if (this.started) return;
      this.started = true;

      if (typeof IntersectionObserver !== 'undefined') {
        this.io = new IntersectionObserver((entries) => this.onIntersect(entries), {
          root: null,
          threshold: [0, 0.04, 0.2, 0.5, 0.9]
        });
      }

      if (typeof MutationObserver !== 'undefined' && document.documentElement) {
        this.mo = new MutationObserver((mutations) => this.onDomMutations(mutations));
        this.mo.observe(document.documentElement, { childList: true, subtree: true });
      }

      document.addEventListener('visibilitychange', this.onVisibilityChange, true);
      this.scan();
      this.tickTimer = setInterval(() => this.tick(), 2000);
    }

    onDomMutations(mutations) {
      let shouldScan = false;
      for (const m of mutations) {
        for (const n of m.addedNodes || []) {
          if (n.nodeType !== 1) continue;
          if (n.tagName === 'VIDEO') {
            shouldScan = true;
            break;
          }
          // 大容器插入时才查子树 video；普通 <script>/<style> 跳过
          if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.tagName === 'LINK') continue;
          if (n.querySelector && n.querySelector('video')) {
            shouldScan = true;
            break;
          }
        }
        if (shouldScan) break;
      }
      if (!shouldScan || this.scanTimer) return;
      // 合并同一批 React 渲染产生的多次 DOM 插入，150ms 内最多扫一次
      this.scanTimer = setTimeout(() => {
        this.scanTimer = 0;
        this.scan();
      }, 150);
    }

    stop() {
      if (!this.started) return;
      this.started = false;
      clearInterval(this.tickTimer);
      clearTimeout(this.scanTimer);
      if (this.io) this.io.disconnect();
      if (this.mo) this.mo.disconnect();
      document.removeEventListener('visibilitychange', this.onVisibilityChange, true);
      for (const video of Array.from(this.videos)) {
        const st = this.states.get(video);
        if (st && st.released) this.restore(video, st, true);
      }
    }

    // ---------- 注册 / 扫描 ----------

    scan() {
      const found = document.querySelectorAll('video');
      for (const video of found) {
        if (!this.videos.has(video)) this.register(video);
      }
      for (const video of Array.from(this.videos)) {
        if (!video.isConnected) this.unregister(video);
      }
    }

    register(video) {
      const st = {
        el: video,
        visible: this.isInViewport(video),
        released: false,
        pausedByUs: false,
        wasPlaying: false,
        pauseReason: '', // 'hidden' | 'offscreen' — 最近一次由插件暂停/释放的原因
        hoverPaused: false,
        wantPlay: !video.paused && !video.ended,
        restoring: false,
        restoreToken: 0,
        saved: null,
        retries: []
      };
      st.onPlay = () => {
        const cfg = this.getConfig();
        if (
          cfg &&
          cfg.enabled &&
          cfg.video &&
          cfg.video.noHoverPreview &&
          this.isHoverPreviewVideo(video)
        ) {
          st.wantPlay = false;
          this.pauseHoverPreview(video, st);
          return;
        }
        st.wantPlay = true;
      };
      st.onPause = () => {
        if (st.restoring || st.released || st.pausedByUs || st.hoverPaused) return;
        if (document.visibilityState === 'hidden' || !document.hasFocus()) return;
        st.wantPlay = false;
      };
      st.onEnded = () => {
        st.wantPlay = false;
      };
      try {
        video.addEventListener('play', st.onPlay);
        video.addEventListener('playing', st.onPlay);
        video.addEventListener('pause', st.onPause);
        video.addEventListener('emptied', st.onPause);
        video.addEventListener('ended', st.onEnded);
      } catch (err) {
        /* ignore */
      }
      this.states.set(video, st);
      this.videos.add(video);
      if (this.io) {
        try {
          this.io.observe(video);
        } catch (err) {
          /* ignore */
        }
      }
      this.scheduleEvaluate(video, 120);
    }

    unregister(video) {
      const st = this.states.get(video);
      if (st) {
        try {
          video.removeEventListener('play', st.onPlay);
          video.removeEventListener('playing', st.onPlay);
          video.removeEventListener('pause', st.onPause);
          video.removeEventListener('emptied', st.onPause);
          video.removeEventListener('ended', st.onEnded);
        } catch (err) {
          /* ignore */
        }
      }
      if (this.io) {
        try {
          this.io.unobserve(video);
        } catch (err) {
          /* ignore */
        }
      }
      this.videos.delete(video);
    }

    isInViewport(video) {
      try {
        const rect = video.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const vw = window.innerWidth || document.documentElement.clientWidth || 0;
        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
        return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
      } catch (err) {
        return false;
      }
    }

    // ---------- 事件 ----------

    onIntersect(entries) {
      for (const entry of entries) {
        const video = entry.target;
        const st = this.states.get(video);
        if (!st) continue;
        const visibleNow = entry.isIntersecting && entry.intersectionRatio >= 0.04;
        st.visible = visibleNow;
        this.clearPending(video);
        this.scheduleEvaluate(video, visibleNow ? 30 : 450);
      }
    }

    onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') this.hiddenCycles += 1;
      for (const video of this.videos) {
        this.clearPending(video);
        this.scheduleEvaluate(video, 40);
      }
    };

    clearPending(video) {
      const timer = this.timers.get(video);
      if (timer) {
        clearTimeout(timer);
        this.timers.delete(video);
      }
    }

    scheduleEvaluate(video, delay) {
      this.clearPending(video);
      const timer = setTimeout(() => {
        this.timers.delete(video);
        this.evaluate(video);
      }, delay);
      this.timers.set(video, timer);
    }

    tick() {
      if (!this.started) return;
      // 轻量心跳：不再每 2s querySelectorAll 全文档，只处理已登记集合里的断连与状态复核
      for (const video of Array.from(this.videos)) {
        if (!video.isConnected) this.unregister(video);
      }
      for (const video of Array.from(this.videos)) this.evaluate(video);
    }

    evaluateAll() {
      this.scan();
      for (const video of Array.from(this.videos)) this.evaluate(video);
    }

    // ---------- 配置变更 ----------

    updateConfig() {
      const cfg = this.getConfig();
      if (!cfg) return;
      for (const video of Array.from(this.videos)) {
        const st = this.states.get(video);
        if (!st) continue;
        if (!cfg.enabled) {
          if (st.released) this.restore(video, st, true);
          if (st.pausedByUs) this.tryResume(video, st, true, true);
          if (st.hoverPaused) {
            st.hoverPaused = false;
            video.removeAttribute('data-st-hover-paused');
          }
        } else if (st.released && !cfg.video.releaseBuffer) {
          this.restore(video, st, true);
        }
        if (st.hoverPaused && !cfg.video.noHoverPreview) {
          st.hoverPaused = false;
          video.removeAttribute('data-st-hover-paused');
        }
      }
      this.evaluateAll();
    }

    // ---------- 核心判断 ----------

    hasAttachedSource(video) {
      if (video.getAttribute('src')) return true;
      try {
        if (video.srcObject) return true;
      } catch (err) {
        /* ignore */
      }
      return Boolean(video.querySelector(':scope > source'));
    }

    isProtectedPlayback(video) {
      try {
        if (document.pictureInPictureElement === video) return true;
        const fs = document.fullscreenElement || document.webkitFullscreenElement;
        if (fs && (fs === video || fs.contains(video))) return true;
        if (video.webkitDisplayingFullscreen) return true;
      } catch (err) {
        /* ignore */
      }
      return false;
    }

    isHoverPreviewVideo(video) {
      if (!video || typeof video.closest !== 'function') return false;
      try {
        if (video.closest(PREVIEW_CARD_SELECTOR)) return true;
        let node = video.parentElement;
        for (let i = 0; i < 4 && node; i += 1, node = node.parentElement) {
          if (node.querySelector(':scope > [data-e2e="search-card-desc"]')) return true;
        }
      } catch (err) {
        return false;
      }
      return false;
    }

    pauseHoverPreview(video, st) {
      try {
        if (!video.paused) video.pause();
        st.hoverPaused = true;
        st.wantPlay = false;
        if (video.getAttribute('data-st-hover-paused') !== '1') {
          video.setAttribute('data-st-hover-paused', '1');
          this.hoverBlockedCount += 1;
        }
      } catch (err) {
        /* ignore */
      }
    }

    canResumeNow(st, cfg) {
      return Policy.canResume({
        pauseReason: st.pauseReason,
        visible: st.visible,
        pageHidden: document.visibilityState === 'hidden',
        pauseOffscreen: Boolean(cfg && cfg.video && cfg.video.pauseOffscreen),
        autoResume: Boolean(cfg && cfg.video && cfg.video.autoResume)
      });
    }

    evaluate(video) {
      const st = this.states.get(video);
      if (!st || st.restoring || !video.isConnected) return;

      const cfg = this.getConfig();
      if (!cfg) return;
      const vcfg = cfg.video;

      if (!cfg.enabled) return;

      // 禁悬停预览优先级最高：卡片里的预览视频保持暂停，不走释放缓冲（避免播放器反复重建 src）
      if (vcfg.noHoverPreview && this.isHoverPreviewVideo(video)) {
        this.pauseHoverPreview(video, st);
        return;
      } else if (st.hoverPaused) {
        st.hoverPaused = false;
        video.removeAttribute('data-st-hover-paused');
      }

      if (this.fragile.has(video)) return;

      const rect = video.getBoundingClientRect();
      if (!Policy.isBigEnough(rect)) return;
      if (this.isProtectedPlayback(video)) return;

      const pageHidden = document.visibilityState === 'hidden';
      const wantRelease = Policy.shouldRelease({
        visible: st.visible,
        pageHidden,
        pauseOffscreen: vcfg.pauseOffscreen,
        pauseWhenHidden: vcfg.pauseWhenHidden
      });

      if (wantRelease) {
        st.pauseReason = pageHidden ? 'hidden' : 'offscreen';
        if (st.released) {
          if (this.hasAttachedSource(video)) {
            const now = Date.now();
            st.retries = st.retries.filter((t) => now - t < 15000);
            if (st.retries.length < 6) {
              st.retries.push(now);
              this.release(video, st, true);
            } else {
              this.fragile.add(video);
              video.setAttribute('data-st-fragile', '1');
              try {
                video.pause();
              } catch (err) {
                /* ignore */
              }
            }
          }
          return;
        }

        // 已由我们「仅暂停」且仍然暂停着（如 blob 流）：保持现状，不覆盖 wasPlaying
        if (st.pausedByUs && video.paused) return;

        const hasSource = this.hasAttachedSource(video);
        if (!hasSource) return;
        if (video.paused && video.readyState === 0) return;

        this.release(video, st, false);
        return;
      }

      // 当前不需要因规则暂停
      if (pageHidden) {
        // 用户关了「切后台暂停」：若之前被我们释放/暂停过，恢复源但不强求后台出声播放
        if (st.released) this.restore(video, st, true);
        return;
      }

      if (st.released) {
        this.restore(video, st, true);
      } else if (st.pausedByUs) {
        this.tryResume(video, st, true);
      }
    }

    // ---------- 释放缓冲 ----------

    release(video, st, isRetry) {
      const cfg = this.getConfig();
      if (!cfg) return;

      let currentSrc = '';
      try {
        currentSrc = video.currentSrc || video.src || '';
      } catch (err) {
        currentSrc = '';
      }
      const attrSrc = video.getAttribute('src');
      const sourceEls = Array.from(video.querySelectorAll(':scope > source')).map((s) => ({
        src: s.getAttribute('src'),
        type: s.getAttribute('type'),
        media: s.getAttribute('media')
      }));
      const srcForPolicy = currentSrc || attrSrc || (sourceEls[0] && sourceEls[0].src) || '';

      let wasPlaying = false;
      try {
        wasPlaying = Boolean(st.wantPlay) || (!video.paused && !video.ended);
      } catch (err) {
        wasPlaying = Boolean(st.wantPlay);
      }

      if (!isRetry || !st.saved) {
        st.pauseReason = document.visibilityState === 'hidden' ? 'hidden' : 'offscreen';
        let time = 0;
        try {
          time = Number.isFinite(video.currentTime) ? video.currentTime : 0;
        } catch (err) {
          time = 0;
        }
        st.wasPlaying = wasPlaying;
        st.saved = {
          srcAttr: attrSrc,
          currentSrc,
          sources: sourceEls,
          time,
          muted: Boolean(video.muted),
          rate: video.playbackRate || 1,
          preload: video.getAttribute('preload')
        };
      } else {
        st.saved.srcAttr = attrSrc;
        st.saved.currentSrc = currentSrc || st.saved.currentSrc;
        st.saved.sources = sourceEls.length ? sourceEls : st.saved.sources;
      }

      try {
        video.pause();
      } catch (err) {
        /* ignore */
      }

      const pageHidden = document.visibilityState === 'hidden';

      let releasable = false;
      try {
        releasable =
          Boolean(cfg.video.releaseBuffer) &&
          Policy.isReleasableSrc(srcForPolicy) &&
          video.duration !== Infinity &&
          !video.srcObject &&
          !this.isProtectedPlayback(video);
      } catch (err) {
        releasable = false;
      }

      if (!releasable) {
        const willPause = Boolean(st.wasPlaying);
        const newlyPaused = willPause && !st.pausedByUs;
        st.released = false;
        st.pausedByUs = willPause;
        if (newlyPaused) {
          this.pausedCount += 1;
          if (pageHidden) this.hiddenNoticePending = true;
        }
        video.removeAttribute('data-st-released');
        if (st.pausedByUs) video.setAttribute('data-st-paused', '1');
        else video.removeAttribute('data-st-paused');
        return;
      }

      try {
        for (const s of Array.from(video.querySelectorAll(':scope > source'))) s.remove();
        video.removeAttribute('src');
        video.setAttribute('preload', 'none');
        video.load();
        st.released = true;
        st.pausedByUs = false;
        this.releasedCount += 1;
        if (wasPlaying) {
          this.pausedCount += 1;
          if (pageHidden) this.hiddenNoticePending = true;
        }
        video.setAttribute('data-st-released', '1');
        video.removeAttribute('data-st-paused');
        video.removeAttribute('data-st-fragile');
        if (st.saved && st.saved.time > 0.05) {
          video.setAttribute('data-st-saved-time', st.saved.time.toFixed(2));
        } else {
          video.removeAttribute('data-st-saved-time');
        }
      } catch (err) {
        st.released = false;
        this.fragile.add(video);
        video.setAttribute('data-st-fragile', '1');
      }
    }

    // ---------- 恢复播放 ----------

    restore(video, st, allowAutoplay) {
      if (!st || !st.saved || st.restoring) return;
      const cfg = this.getConfig();
      if (!cfg) return;

      st.restoring = true;
      st.restoreToken += 1;
      const token = st.restoreToken;
      const saved = st.saved;

      const finish = (ok) => {
        if (token !== st.restoreToken) return;
        st.restoring = false;
        if (!ok) {
          this.fragile.add(video);
          video.setAttribute('data-st-fragile', '1');
          return;
        }
        try {
          let d = NaN;
          try {
            d = video.duration;
          } catch (err) {
            d = NaN;
          }
          if (saved.time > 0.05) {
            let t = saved.time;
            if (Number.isFinite(d) && d > 0) t = Math.min(saved.time, Math.max(0, d - 0.15));
            try {
              video.currentTime = t;
            } catch (err) {
              /* ignore */
            }
          }
          try {
            video.muted = Boolean(saved.muted);
          } catch (err) {
            /* ignore */
          }
          if (saved.rate && saved.rate !== 1) {
            try {
              video.playbackRate = saved.rate;
            } catch (err) {
              /* ignore */
            }
          }

          const shouldPlay = Boolean(st.wasPlaying && allowAutoplay && this.canResumeNow(st, cfg));
          // 只是暂时不在视口且仍允许自动恢复：保留「由我们暂停」标记，滚进视口后再续播
          const keepForLater = Boolean(
            !shouldPlay &&
              st.wasPlaying &&
              allowAutoplay &&
              cfg.enabled &&
              cfg.video.autoResume &&
              document.visibilityState !== 'hidden'
          );

          if (shouldPlay) {
            st.pausedByUs = false;
            video.removeAttribute('data-st-paused');
            try {
              const p = video.play();
              if (p && typeof p.catch === 'function') p.catch(() => {});
            } catch (err) {
              /* 自动播放被拦截时保持恢复后的暂停状态 */
            }
          } else if (keepForLater) {
            st.pausedByUs = true;
            video.setAttribute('data-st-paused', '1');
          } else {
            st.pausedByUs = false;
            video.removeAttribute('data-st-paused');
          }

          video.removeAttribute('data-st-saved-time');
          this.restoredCount += 1;
          if (shouldPlay) this.noteResumed();
        } catch (err) {
          this.fragile.add(video);
          video.setAttribute('data-st-fragile', '1');
        }
      };

      try {
        video.removeAttribute('data-st-released');
        video.removeAttribute('data-st-paused');

        if (!this.hasAttachedSource(video)) {
          if (saved.srcAttr != null) {
            video.setAttribute('src', saved.srcAttr);
          } else if (saved.sources && saved.sources.length) {
            for (const s of saved.sources) {
              const source = document.createElement('source');
              if (s.src) source.setAttribute('src', s.src);
              if (s.type) source.setAttribute('type', s.type);
              if (s.media) source.setAttribute('media', s.media);
              video.appendChild(source);
            }
          } else if (saved.currentSrc) {
            video.setAttribute('src', saved.currentSrc);
          }
        }

        if (saved.preload != null) video.setAttribute('preload', saved.preload);
        else video.setAttribute('preload', 'auto');

        st.released = false;
        st.pausedByUs = false;

        const onMeta = () => finish(true);
        const onError = () => finish(false);
        video.addEventListener('loadedmetadata', onMeta, { once: true });
        video.addEventListener('error', onError, { once: true });
        setTimeout(() => {
          if (token !== st.restoreToken || !st.restoring) return;
          video.removeEventListener('loadedmetadata', onMeta);
          video.removeEventListener('error', onError);
          finish(video.readyState >= 1);
        }, 4000);

        video.load();
      } catch (err) {
        st.restoring = false;
        st.released = false;
        this.fragile.add(video);
        video.setAttribute('data-st-fragile', '1');
      }
    }

    tryResume(video, st, allowAutoplay, forceClear) {
      if (!st.pausedByUs) return;
      const cfg = this.getConfig();
      const shouldPlay = Boolean(cfg && allowAutoplay && st.wasPlaying && this.canResumeNow(st, cfg));
      const keepForLater = Boolean(
        !shouldPlay &&
          !forceClear &&
          st.wasPlaying &&
          allowAutoplay &&
          cfg.enabled &&
          cfg.video.autoResume &&
          document.visibilityState !== 'hidden'
      );
      if (keepForLater) return;

      st.pausedByUs = false;
      video.removeAttribute('data-st-paused');
      if (!shouldPlay) return;
      try {
        const p = video.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            this.restoredCount += 1;
            this.noteResumed();
          }).catch(() => {});
        } else {
          this.restoredCount += 1;
          this.noteResumed();
        }
      } catch (err) {
        /* ignore */
      }
    }

    // ---------- 统计 ----------

    getStats() {
      let total = 0;
      let activeTotal = 0;
      let released = 0;
      let pausedOnly = 0;
      let fragile = 0;
      for (const video of this.videos) {
        if (!video.isConnected) continue;
        total += 1;
        try {
          if (Policy.isBigEnough(video.getBoundingClientRect())) activeTotal += 1;
        } catch (err) {
          /* ignore */
        }
        const st = this.states.get(video);
        if (!st) continue;
        if (st.released) released += 1;
        else if (st.pausedByUs) pausedOnly += 1;
        if (this.fragile.has(video)) fragile += 1;
      }
      return {
        total,
        activeTotal,
        released,
        pausedOnly,
        fragile,
        restoredCount: this.restoredCount,
        pausedCount: this.pausedCount,
        releasedCount: this.releasedCount,
        hoverBlockedCount: this.hoverBlockedCount,
        hiddenCycles: this.hiddenCycles
      };
    }
  }

  root.STVideoGuard = VideoGuard;
})(typeof globalThis !== 'undefined' ? globalThis : this);
