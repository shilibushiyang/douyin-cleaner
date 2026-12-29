/*
 * 刷停 · 抖音网页净化（非官方）— 视频省资源策略（纯函数，便于单元测试）
 */
(function (root) {
  'use strict';

  const MIN_VIDEO_SIDE = 80;

  /**
   * 只有 http(s)（或同源相对路径）的渐进式媒体才适合「释放缓冲后重新加载」。
   * blob: / data: / mediastream: 通常是 MediaSource 直播流或内存流，释放后无法可靠恢复，只暂停不释放。
   */
  function isReleasableSrc(src) {
    if (typeof src !== 'string') return false;
    const s = src.trim();
    if (!s) return false;
    if (/^(blob:|data:|mediastream:)/i.test(s)) return false;
    return /^https?:\/\//i.test(s) || /^\.{0,2}\//.test(s);
  }

  /**
   * 是否应该暂停 / 释放某个视频：
   * - 页面被切到后台（标签页不可见）：只要 pauseWhenHidden 打开就处理（无论是否在视口内）；
   * - 否则：只有不在视口内且 pauseOffscreen 打开才处理。
   * 两个开关互不吞掉：关掉「离屏暂停」时，切后台暂停仍然生效。
   */
  function shouldRelease({ visible, pageHidden, pauseOffscreen, pauseWhenHidden }) {
    if (pageHidden && pauseWhenHidden) return true;
    if (!visible) return Boolean(pauseOffscreen);
    return false;
  }

  /**
   * 是否允许自动恢复播放：只在页面可见、视频回到视口、且开启 autoResume 时。
   */
  function canAutoResume({ visible, pageHidden, autoResume }) {
    return Boolean(visible && !pageHidden && autoResume);
  }

  /**
   * 带暂停原因与离屏开关的恢复判断（修复切后台/离屏交叉开关后的恢复死角）：
   * - 页面仍在后台或 autoResume 关闭：不自动播放；
   * - 视频当前在视口内：可自动播放；
   * - 视频不在视口内，但用户已关闭「离屏时暂停」（允许离屏播放）：也可恢复（如切后台暂停回来的视频、刚关闭离屏暂停）；
   * - 其余情况（暂停原因是 offscreen 且离屏暂停仍开）：保持暂停，等进入视口再恢复。
   */
  function canResume({ pauseReason, visible, pageHidden, pauseOffscreen, autoResume }) {
    if (!autoResume || pageHidden) return false;
    if (visible) return true;
    if (!pauseOffscreen) return true;
    return false;
  }

  function isBigEnough(rect) {
    if (!rect) return false;
    return rect.width >= MIN_VIDEO_SIDE && rect.height >= MIN_VIDEO_SIDE;
  }

  const api = {
    MIN_VIDEO_SIDE,
    isReleasableSrc,
    shouldRelease,
    canAutoResume,
    canResume,
    isBigEnough
  };

  root.STVideoPolicy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);