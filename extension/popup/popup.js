/*
 * 刷停 · 抖音网页净化（非官方）— 弹窗逻辑
 */
(function () {
  'use strict';

  const Config = globalThis.STConfig;
  const I18n = globalThis.STI18n;
  const KEY = Config.STORAGE_KEY;
  const $ = (id) => document.getElementById(id);

  const els = {
    app: $('app'),
    masterToggle: $('masterToggle'),
    masterBanner: $('masterBanner'),
    masterEnable: $('masterEnable'),
    langToggle: $('langToggle'),
    siteDot: $('siteDot'),
    siteText: $('siteText'),
    siteHost: $('siteHost'),
    openSite: $('openSite'),
    rescanBtn: $('rescanBtn'),
    reloadTab: $('reloadTab'),
    statClean: $('statClean'),
    statReleased: $('statReleased'),
    statPaused: $('statPaused'),
    pageStats: $('pageStats'),
    statusNote: $('statusNote'),
    videoSummary: $('videoSummary'),
    keywordInput: $('keywordInput'),
    keywordAdd: $('keywordAdd'),
    keywordError: $('keywordError'),
    keywordChips: $('keywordChips'),
    keywordCount: $('keywordCount'),
    versionLabel: $('versionLabel')
  };

  let config = Config.normalizeConfig(null);
  let activeTab = null;
  let saveTimer = 0;
  let pushRefreshTimer = 0;
  let editingIndex = -1;
  let lastState = null;

  function lang() {
    return I18n ? I18n.normLang(config.lang) : 'zh';
  }

  function t(key, vars) {
    return I18n ? I18n.t(key, vars, lang()) : key;
  }

  function getPath(obj, path) {
    return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
  }

  function setPath(obj, path, value) {
    const keys = path.split('.');
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i += 1) cur = cur[keys[i]];
    cur[keys[keys.length - 1]] = value;
  }

  function applyVersion(version) {
    if (!version) return;
    els.versionLabel.textContent = 'v' + version;
    document.title = t('appTitle', { version });
  }

  /* ---------- 中英切换 ---------- */

  function applyLanguage() {
    const cur = lang();
    document.documentElement.lang = cur === 'en' ? 'en' : 'zh-CN';
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.placeholder = t(el.dataset.i18nPlaceholder);
    });
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      el.setAttribute('aria-label', t(el.dataset.i18nAria));
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
    });
    if (els.keywordChips) els.keywordChips.dataset.empty = t('keywordEmpty');
    if (els.langToggle) {
      els.langToggle.textContent = t('langButton');
      const aria = t('langAria');
      els.langToggle.title = aria;
      els.langToggle.setAttribute('aria-label', aria);
    }
    applyVersion(chrome.runtime.getManifest().version);
  }

  function localizeKeywordError(res) {
    if (!res || res.ok) return '';
    switch (res.code) {
      case 'empty':
        return t('errEmpty');
      case 'too_long':
        return t('errTooLong', { max: res.detail || Config.MAX_KEYWORD_LEN });
      case 'regex_format':
        return t('errRegexFormat');
      case 'regex_invalid':
        return t('errRegexInvalid', { msg: res.detail || res.error || '' });
      case 'duplicate':
        return t('errDuplicate');
      case 'too_many':
        return t('errTooMany', { max: res.detail || Config.MAX_KEYWORDS });
      case 'not_found':
        return t('errNotFound');
      default:
        return res.error || '';
    }
  }

  /* ---------- 关键词：输入框 + 添加按钮 + 药丸词条 ---------- */

  function currentKeywords() {
    return String((config.clean && config.clean.keywords) || '');
  }

  function setKeywordError(msg) {
    if (!msg) {
      els.keywordError.hidden = true;
      els.keywordError.textContent = '';
    } else {
      els.keywordError.textContent = msg;
      els.keywordError.hidden = false;
    }
  }

  function updateKeywordCount() {
    const words = Config.parseKeywords(currentKeywords());
    els.keywordCount.textContent = t('keywordCount', { n: words.length });
  }

  function renderChips() {
    const words = Config.parseKeywords(currentKeywords());
    els.keywordChips.textContent = '';
    els.keywordChips.dataset.empty = t('keywordEmpty');
    words.forEach((word, index) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.dataset.index = String(index);

      if (index === editingIndex) {
        chip.classList.add('is-editing');
        const input = document.createElement('input');
        input.className = 'chip-input';
        input.type = 'text';
        input.value = word;
        input.maxLength = 60;
        input.spellcheck = false;
        input.setAttribute('aria-label', t('keywordEditAria'));
        input.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            finishEdit(index, input.value);
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            cancelEdit();
          }
        });
        input.addEventListener('blur', () => {
          setTimeout(() => {
            if (editingIndex === index && document.activeElement !== input) cancelEdit();
          }, 120);
        });
        const ok = document.createElement('button');
        ok.type = 'button';
        ok.className = 'chip-ok';
        ok.title = t('keywordSave');
        ok.setAttribute('aria-label', t('keywordSaveAria'));
        ok.textContent = '✓';
        ok.addEventListener('mousedown', (ev) => ev.preventDefault());
        ok.addEventListener('click', () => finishEdit(index, input.value));
        chip.append(input, ok);
        els.keywordChips.appendChild(chip);
        setTimeout(() => {
          input.focus();
          input.select();
        }, 0);
        return;
      }

      const text = document.createElement('button');
      text.type = 'button';
      text.className = 'chip-text';
      text.title = t('keywordEditTip');
      text.textContent = word;
      text.addEventListener('click', () => {
        editingIndex = index;
        setKeywordError('');
        renderChips();
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'chip-x';
      del.title = t('keywordDelete');
      del.setAttribute('aria-label', t('keywordDeleteAria', { word }));
      del.textContent = '×';
      del.addEventListener('click', () => {
        editingIndex = -1;
        setKeywordError('');
        commitKeywords(Config.removeKeyword(currentKeywords(), index));
      });
      chip.append(text, del);
      els.keywordChips.appendChild(chip);
    });
  }

  function commitKeywords(value) {
    config.clean.keywords = value;
    updateKeywordCount();
    renderChips();
    persist();
  }

  function addFromInput() {
    if (!config.enabled) return;
    const raw = els.keywordInput.value;
    const res = Config.addKeyword(currentKeywords(), raw);
    if (!res.ok) {
      setKeywordError(localizeKeywordError(res));
      els.keywordInput.focus();
      return;
    }
    els.keywordInput.value = '';
    setKeywordError('');
    editingIndex = -1;
    commitKeywords(res.value);
    els.keywordInput.focus();
  }

  function finishEdit(index, text) {
    if (editingIndex !== index) return;
    const words = Config.parseKeywords(currentKeywords());
    const cur = words[index];
    if (cur === undefined) {
      editingIndex = -1;
      renderChips();
      return;
    }
    if (text.trim().replace(/\s+/g, ' ') === cur) {
      cancelEdit();
      return;
    }
    const res = Config.replaceKeyword(currentKeywords(), index, text);
    if (!res.ok) {
      setKeywordError(localizeKeywordError(res));
      return;
    }
    editingIndex = -1;
    setKeywordError('');
    commitKeywords(res.value);
  }

  function cancelEdit() {
    editingIndex = -1;
    setKeywordError('');
    renderChips();
  }

  /* ---------- 配置渲染 ---------- */

  function renderConfig() {
    els.app.classList.toggle('is-off', !config.enabled);
    if (els.masterBanner) els.masterBanner.hidden = Boolean(config.enabled);

    applyLanguage();

    els.masterToggle.setAttribute('aria-checked', String(Boolean(config.enabled)));
    els.masterToggle.title = config.enabled ? t('masterTipOn') : t('masterTipOff');
    els.masterToggle.setAttribute('aria-label', t('masterAria'));

    document.querySelectorAll('.row[data-path]').forEach((row) => {
      const sw = row.querySelector('.switch');
      if (!sw) return;
      const on = Boolean(getPath(config, row.dataset.path));
      sw.setAttribute('aria-checked', String(on));
      sw.disabled = !config.enabled;
    });

    els.keywordInput.disabled = !config.enabled;
    els.keywordAdd.disabled = !config.enabled;

    updateKeywordCount();
    if (editingIndex < 0) renderChips();
  }

  async function persist() {
    try {
      await chrome.storage.local.set({ [KEY]: Config.normalizeConfig(config) });
    } catch (err) {
      /* ignore */
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(refreshState, 180);
  }

  /* ---------- 当前页面状态 ---------- */

  function setDot(className) {
    els.siteDot.className = 'dot' + (className ? ' ' + className : '');
  }

  function hostOf(url) {
    try {
      return new URL(url).host;
    } catch (err) {
      return url;
    }
  }

  function composePageStats(clean) {
    const c = clean || {};
    const total = Number(c.total) || 0;
    const cards = Number(c.cards) || 0;
    const parts = [];
    if (total > 0) {
      const br = [];
      if (c.ad) br.push(t('pageBreakdownAd', { n: c.ad }));
      if (c.live) br.push(t('pageBreakdownLive', { n: c.live }));
      if (c.keyword) br.push(t('pageBreakdownKeyword', { n: c.keyword }));
      parts.push(
        t('pageHiddenSummary', { total, cards }) + (br.length ? ` · ${br.join(' · ')}` : '')
      );
    } else if (cards > 0) {
      parts.push(t('pageNoHit', { cards }));
    }
    if (c.blocked) {
      parts.push(t('pageBlocked', { hit: c.blocked }));
    } else if (total === 0 && cards === 0) {
      parts.push(t('pageNoCards'));
    }
    return parts.join(lang() === 'en' ? '; ' : '；');
  }

  function siteKindOf(url) {
    if (/^https:\/\/www\.douyin\.com\//.test(url)) return 'douyin';
    if (/^https:\/\/www\.tiktok\.com\//.test(url)) return 'tiktok';
    return '';
  }

  function applyStateView(st, siteKind) {
    lastState = st;
    setDot('is-on');
    els.siteText.textContent = t('siteConnected', {
      site: siteKind === 'tiktok' ? t('siteTiktok') : t('siteDouyin')
    });
    if (st.href) {
      els.siteHost.textContent = hostOf(st.href);
      els.siteHost.hidden = false;
      els.siteHost.title = els.siteHost.textContent;
    }
    const v = st.video || {};
    const released = Number.isFinite(v.releasedCount) ? v.releasedCount : v.released || 0;
    const paused = Number.isFinite(v.pausedCount) ? v.pausedCount : v.pausedOnly || 0;
    els.statClean.textContent = String((st.clean && st.clean.total) || 0);
    els.statReleased.textContent = String(released);
    els.statPaused.textContent = String(paused);
    els.videoSummary.textContent = t('videoSummary', {
      total: v.activeTotal != null ? v.activeTotal : v.total || 0,
      paused,
      restored: v.restoredCount || 0
    });

    const line = composePageStats(st.clean);
    let note = t('statusPrivacy');
    if (v.fragile > 0) note += t('statusFragile', { n: v.fragile });
    if (st.clean && st.clean.loginClosed > 0) note += t('statusLoginClosed', { n: st.clean.loginClosed });
    if (st.clean && st.clean.guideClosed > 0) note += lang() === 'zh' ? ` 已关新手引导 ${st.clean.guideClosed} 次。` : ` Closed ${st.clean.guideClosed} guide(s).`;

    els.statusNote.textContent = note;
    els.statusNote.title = note;
    els.statusNote.classList.remove('is-warn');
    els.statusNote.hidden = true;

    els.pageStats.textContent = line;
    els.pageStats.title = line;
    els.pageStats.hidden = false;
    els.pageStats.classList.toggle(
      'is-hit',
      Boolean(line && ((st.clean && st.clean.total > 0) || (st.clean && st.clean.blocked)))
    );

    els.openSite.hidden = true;
    els.reloadTab.hidden = true;
    if (els.rescanBtn) els.rescanBtn.hidden = false;
    if (st.version) applyVersion(st.version);
  }

  function showOffsite(tab) {
    lastState = null;
    const url = tab && typeof tab.url === 'string' ? tab.url : '';
    setDot('');
    els.siteText.textContent = t('offsiteTitle');
    els.siteText.title = t('offsiteTitle');
    if (/^https?:\/\//i.test(url)) els.siteHost.textContent = hostOf(url);
    else if (url) els.siteHost.textContent = t('offsiteBuiltin');
    else els.siteHost.textContent = t('offsiteHost');
    els.siteHost.hidden = true;
    els.statClean.textContent = '—';
    els.statReleased.textContent = '—';
    els.statPaused.textContent = '—';
    els.videoSummary.textContent = '';
    els.pageStats.textContent = '';
    els.pageStats.hidden = true;
    els.pageStats.classList.remove('is-hit');
    els.statusNote.textContent = t('offsiteNote');
    els.statusNote.title = t('offsiteNote');
    els.statusNote.hidden = false;
    els.statusNote.classList.remove('is-warn');
    els.openSite.hidden = false;
    els.reloadTab.hidden = true;
    if (els.rescanBtn) els.rescanBtn.hidden = true;
  }

  function withTimeout(promise, ms) {
    let timer = null;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]).finally(() => { if (timer) clearTimeout(timer); });
  }

  let refreshing = false;
  async function refreshState() {
    if (refreshing) return;
    refreshing = true;
    try {
      let tab = null;
      try {
        [tab] = await withTimeout(chrome.tabs.query({ active: true, currentWindow: true }), 1500);
      } catch (err) {
        showOffsite(null);
        return;
      }
      activeTab = tab || null;
      const url = tab && typeof tab.url === 'string' ? tab.url : '';
      const siteKind = siteKindOf(url);

      if (!siteKind) {
        showOffsite(tab);
        return;
      }

      els.openSite.hidden = true;
      els.siteHost.textContent = hostOf(url);

      try {
        const st = await withTimeout(chrome.tabs.sendMessage(tab.id, { type: 'ST_GET_STATE' }), 2000);
        if (!st || !st.ok) throw new Error('bad state');
        applyStateView(st, siteKind);
      } catch (err) {
        lastState = null;
        setDot('is-warn');
        els.siteText.textContent = t('siteNotConnected');
        els.siteText.title = t('siteNotConnected');
        els.statClean.textContent = '—';
        els.statReleased.textContent = '—';
        els.statPaused.textContent = '—';
        els.videoSummary.textContent = '';
        els.siteHost.hidden = true;
        els.pageStats.textContent = '';
        els.pageStats.hidden = true;
        els.pageStats.classList.remove('is-hit');
        els.statusNote.textContent = t('statusNotConnected');
        els.statusNote.title = t('statusNotConnected');
        els.statusNote.hidden = false;
        els.statusNote.classList.add('is-warn');
        els.reloadTab.hidden = false;
        if (els.rescanBtn) els.rescanBtn.hidden = true;
      }
    } finally {
      refreshing = false;
    }
  }

  document.querySelectorAll('.row[data-path] .switch').forEach((sw) => {
    sw.addEventListener('click', () => {
      if (!config.enabled) return;
      const row = sw.closest('.row');
      if (!row) return;
      const path = row.dataset.path;
      setPath(config, path, !getPath(config, path));
      renderConfig();
      persist();
    });
  });

  els.masterToggle.addEventListener('click', () => {
    config.enabled = !config.enabled;
    renderConfig();
    persist();
    refreshState();
  });

  if (els.masterEnable) {
    els.masterEnable.addEventListener('click', () => {
      config.enabled = true;
      renderConfig();
      persist();
      refreshState();
    });
  }

  if (els.langToggle) {
    els.langToggle.addEventListener('click', () => {
      config.lang = lang() === 'zh' ? 'en' : 'zh';
      editingIndex = -1;
      setKeywordError('');
      renderConfig();
      persist();
      refreshState();
    });
  }

  if (els.rescanBtn) {
    els.rescanBtn.addEventListener('click', () => {
      if (!activeTab || activeTab.id == null || els.rescanBtn.disabled) return;
      els.rescanBtn.disabled = true;
      let done = false;
      const finish = (st) => {
        if (done) return;
        done = true;
        if (st && st.ok) {
          applyStateView(st, siteKindOf((st.href || (activeTab && activeTab.url)) || ''));
          els.rescanBtn.textContent = lang() === 'zh' ? '✓ 已扫' : '✓ Done';
          els.rescanBtn.classList.add('is-done');
        } else {
          els.rescanBtn.textContent = lang() === 'zh' ? '未响应' : 'No reply';
        }
        setTimeout(() => {
          els.rescanBtn.textContent = t('rescan');
          els.rescanBtn.classList.remove('is-done');
          els.rescanBtn.disabled = false;
        }, 1100);
      };
      const timer = setTimeout(() => finish(null), 2500);
      try {
        chrome.tabs.sendMessage(activeTab.id, { type: 'ST_RESCAN' }, (st) => {
          clearTimeout(timer);
          void chrome.runtime.lastError;
          finish(st);
        });
      } catch (err) {
        clearTimeout(timer);
        finish(null);
      }
    });
  }

  els.keywordAdd.addEventListener('click', addFromInput);
  els.keywordInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      addFromInput();
    }
  });
  els.keywordInput.addEventListener('input', () => setKeywordError(''));

  els.openSite.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://www.douyin.com/' });
    window.close();
  });

  els.reloadTab.addEventListener('click', () => {
    if (activeTab && activeTab.id != null) {
      chrome.tabs.reload(activeTab.id);
      window.close();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[KEY]) return;
    const next = Config.normalizeConfig(changes[KEY].newValue);
    // 内容完全相同的 storage 回声不重绘 chips，避免打字/编辑中丢焦点
    if (JSON.stringify(next) === JSON.stringify(Config.normalizeConfig(config))) return;
    config = next;
    renderConfig();
    refreshState();
  });

  // 页面内容脚本上报实时统计 → 弹窗立即刷新（防抖 250ms），不必等慢轮询
  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || msg.type !== 'ST_PAGE_STATS') return;
    if (!activeTab || activeTab.id == null) return;
    if (sender && sender.tab && sender.tab.id !== activeTab.id) return;
    clearTimeout(pushRefreshTimer);
    pushRefreshTimer = setTimeout(() => {
      refreshState();
    }, 250);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshState();
  });
  window.addEventListener('focus', () => {
    refreshState();
  });

  (async function init() {
    try {
      const data = await chrome.storage.local.get(KEY);
      config = Config.normalizeConfig(data ? data[KEY] : null);
    } catch (err) {
      config = Config.normalizeConfig(null);
    }
    renderConfig();
    await refreshState();
    setInterval(() => {
      if (!document.hidden) refreshState();
    }, 3000);
  })();
})();
