/*
 * 刷停 · 抖音网页净化（非官方）— 配置与纯工具函数
 * 全部本地运行，不联网、不收集数据。
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'stConfig';

  const DEFAULTS = Object.freeze({
    enabled: true,
    // 界面语言：zh（默认）/ en，可在弹窗右上角切换，切换后即时生效
    lang: 'zh',
    clean: Object.freeze({
      downloadPrompts: true,
      loginPopup: true,
      ads: true,
      liveCards: true,
      redDots: true,
      keywords: ''
    }),
    video: Object.freeze({
      pauseOffscreen: true,
      releaseBuffer: true,
      pauseWhenHidden: true,
      autoResume: true,
      keepIdleAlive: false,
      noHoverPreview: false
    })
  });

  function asBool(v, fallback) {
    return typeof v === 'boolean' ? v : fallback;
  }

  function asText(v, fallback) {
    return typeof v === 'string' ? v : fallback;
  }

  function normalizeConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const clean = src.clean && typeof src.clean === 'object' ? src.clean : {};
    const video = src.video && typeof src.video === 'object' ? src.video : {};
    return {
      enabled: asBool(src.enabled, DEFAULTS.enabled),
      lang: src.lang === 'en' ? 'en' : 'zh',
      clean: {
        downloadPrompts: asBool(clean.downloadPrompts, DEFAULTS.clean.downloadPrompts),
        loginPopup: asBool(clean.loginPopup, DEFAULTS.clean.loginPopup),
        ads: asBool(clean.ads, DEFAULTS.clean.ads),
        liveCards: asBool(clean.liveCards, DEFAULTS.clean.liveCards),
        redDots: asBool(clean.redDots, DEFAULTS.clean.redDots),
        keywords: asText(clean.keywords, DEFAULTS.clean.keywords)
      },
      video: {
        pauseOffscreen: asBool(video.pauseOffscreen, DEFAULTS.video.pauseOffscreen),
        releaseBuffer: asBool(video.releaseBuffer, DEFAULTS.video.releaseBuffer),
        pauseWhenHidden: asBool(video.pauseWhenHidden, DEFAULTS.video.pauseWhenHidden),
        autoResume: asBool(video.autoResume, DEFAULTS.video.autoResume),
        keepIdleAlive: asBool(video.keepIdleAlive, DEFAULTS.video.keepIdleAlive),
        noHoverPreview: asBool(video.noHoverPreview, DEFAULTS.video.noHoverPreview)
      }
    };
  }

  const MAX_KEYWORDS = 100;
  const MAX_KEYWORD_LEN = 48;
  // 正则写法：/关键词/flags（flags 只允许 i m s u，避免 g / y 这类带状态的写法）
  const REGEX_LITERAL_RE = /^\/(.+)\/([imsu]*)$/;

  function parseRegexLiteral(word) {
    const m = REGEX_LITERAL_RE.exec(word);
    if (!m) return null;
    try {
      return new RegExp(m[1], m[2]);
    } catch (err) {
      return null;
    }
  }

  /**
   * 关键词输入：每行一个；普通关键词所在行还可以用逗号 / 顿号 / 分号分隔。
   * 以 / 开头的词条按 /关键词/flags 正则处理，原样保留（不按逗号切）。
   * 去重（不区分大小写）、限长、最多 100 个。
   */
  function parseKeywords(text) {
    if (typeof text !== 'string') return [];
    const seen = new Set();
    const out = [];
    const push = (raw) => {
      let word = raw.trim().replace(/\s+/g, ' ');
      if (!word) return;
      if (word.length > MAX_KEYWORD_LEN) word = word.slice(0, MAX_KEYWORD_LEN).trim();
      if (!word) return;
      const key = word.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(word);
    };
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      if (t.startsWith('/')) {
        push(t);
        continue;
      }
      for (const part of t.split(/[,，、;；]+/)) push(part);
      if (out.length >= MAX_KEYWORDS) break;
    }
    return out.slice(0, MAX_KEYWORDS);
  }

  const compiledCache = new Map();

  function compileKeywords(keywords) {
    const cacheKey = keywords.join('\n');
    const cached = compiledCache.get(cacheKey);
    if (cached) return cached;
    const list = keywords.map((raw) => {
      const re = raw.startsWith('/') ? parseRegexLiteral(raw) : null;
      return { raw, re, needle: re ? '' : raw.toLowerCase() };
    });
    if (compiledCache.size > 30) compiledCache.clear();
    compiledCache.set(cacheKey, list);
    return list;
  }

  /**
   * 返回命中的关键词（原样，正则也返回 /../form）；没有命中返回 null。
   * 普通词：包含即命中，不区分大小写；/正则/：按正则 test。
   */
  function matchesKeywords(text, keywords) {
    if (!text || !Array.isArray(keywords) || keywords.length === 0) return null;
    const str = String(text);
    const hay = str.toLowerCase();
    for (const ent of compileKeywords(keywords)) {
      if (ent.re) {
        try {
          ent.re.lastIndex = 0;
          if (ent.re.test(str)) return ent.raw;
        } catch (err) {
          /* ignore */
        }
      } else if (ent.needle && hay.includes(ent.needle)) {
        return ent.raw;
      }
    }
    return null;
  }

  /**
   * 校验一条新输入的关键词/正则。返回 { ok, value } 或 { ok:false, error }。
   */
  function validateKeyword(input) {
    const raw = String(input == null ? '' : input).trim().replace(/\s+/g, ' ');
    if (!raw) return { ok: false, code: 'empty', error: '请输入关键词' };
    if (raw.length > MAX_KEYWORD_LEN) {
      return { ok: false, code: 'too_long', detail: MAX_KEYWORD_LEN, error: `太长了：单个关键词最多 ${MAX_KEYWORD_LEN} 字` };
    }
    if (raw.startsWith('/')) {
      const m = REGEX_LITERAL_RE.exec(raw);
      if (!m) return { ok: false, code: 'regex_format', error: '正则要写成 /关键词/ 或 /关键词/i' };
      try {
        // eslint-disable-next-line no-new
        new RegExp(m[1], m[2]);
      } catch (err) {
        return {
          ok: false,
          code: 'regex_invalid',
          detail: String((err && err.message) || err).slice(0, 48),
          error: '正则写法有误：' + String((err && err.message) || err).slice(0, 48)
        };
      }
    }
    return { ok: true, value: raw };
  }

  /** 追加一个关键词；返回 { ok, value }（value 是新的关键词文本）或 { ok:false, error }。 */
  function addKeyword(text, input) {
    const v = validateKeyword(input);
    if (!v.ok) return v;
    const list = parseKeywords(text);
    const key = v.value.toLowerCase();
    if (list.some((w) => w.toLowerCase() === key)) return { ok: false, code: 'duplicate', error: '已经在列表里了' };
    if (list.length >= MAX_KEYWORDS) {
      return { ok: false, code: 'too_many', detail: MAX_KEYWORDS, error: `最多 ${MAX_KEYWORDS} 个关键词` };
    }
    list.push(v.value);
    return { ok: true, value: list.join('\n') };
  }

  /** 删除第 index 个词条，返回新的关键词文本。 */
  function removeKeyword(text, index) {
    const list = parseKeywords(text);
    if (index < 0 || index >= list.length) return list.join('\n');
    list.splice(index, 1);
    return list.join('\n');
  }

  /** 把第 index 个词条改成 newText；返回 { ok, value } 或 { ok:false, error }。 */
  function replaceKeyword(text, index, newText) {
    const list = parseKeywords(text);
    if (index < 0 || index >= list.length) return { ok: false, code: 'not_found', error: '找不到这个词条' };
    const v = validateKeyword(newText);
    if (!v.ok) return v;
    const key = v.value.toLowerCase();
    if (list.some((w, i) => i !== index && w.toLowerCase() === key)) {
      return { ok: false, code: 'duplicate', error: '已经在列表里了' };
    }
    list[index] = v.value;
    return { ok: true, value: list.join('\n') };
  }

  async function loadConfig() {
    try {
      const data = await chrome.storage.local.get(STORAGE_KEY);
      return normalizeConfig(data ? data[STORAGE_KEY] : null);
    } catch (err) {
      return normalizeConfig(null);
    }
  }

  async function setConfig(cfg) {
    const normalized = normalizeConfig(cfg);
    await chrome.storage.local.set({ [STORAGE_KEY]: normalized });
    return normalized;
  }

  const api = {
    STORAGE_KEY,
    DEFAULTS,
    MAX_KEYWORDS,
    MAX_KEYWORD_LEN,
    normalizeConfig,
    parseKeywords,
    matchesKeywords,
    validateKeyword,
    addKeyword,
    removeKeyword,
    replaceKeyword,
    loadConfig,
    setConfig
  };

  root.STConfig = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);