/*
 * 刷停 · 抖音网页净化（非官方）— service worker
 * - 首次安装时写入默认配置；
 * - 接收内容脚本的页面统计，把「本页已隐藏数量」显示在工具栏图标角标上（粉色数字，0 时不显示）；
 * 不做任何网络请求。
 */
importScripts('core/config.js');

const BADGE_BG = '#FE2C55';
const BADGE_FG = '#ffffff';

function quiet(promise) {
  if (promise && typeof promise.catch === 'function') promise.catch(() => {});
}

function setBadge(tabId, text) {
  if (tabId == null) return;
  try {
    if (text) {
      quiet(chrome.action.setBadgeText({ tabId, text: String(text).slice(0, 4) }));
      quiet(chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_BG }));
      if (typeof chrome.action.setBadgeTextColor === 'function') {
        quiet(chrome.action.setBadgeTextColor({ tabId, color: BADGE_FG }));
      }
    } else {
      quiet(chrome.action.setBadgeText({ tabId, text: '' }));
    }
  } catch (err) {
    /* ignore */
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const key = globalThis.STConfig.STORAGE_KEY;
    const data = await chrome.storage.local.get(key);
    if (!data || !data[key]) {
      await chrome.storage.local.set({ [key]: globalThis.STConfig.normalizeConfig(null) });
    }
  } catch (err) {
    /* ignore */
  }
});

// 内容脚本每次扫描后汇报：hidden = 本页隐藏的卡片数，blocked = 详情页被拦截的视频（0 / 1）
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== 'ST_PAGE_STATS') return;
  const tabId = sender && sender.tab ? sender.tab.id : null;
  if (tabId == null) return;
  const direct = Number(msg.hidden) || 0;
  const blocked = Number(msg.blocked) || 0;
  const n = typeof msg.badge === 'number' ? msg.badge : direct + blocked;
  setBadge(tabId, n > 0 ? String(n) : '');
});

// 标签页被关闭 / 跳到别的网站时清掉角标，避免数字留在原地
chrome.tabs.onRemoved.addListener((tabId) => setBadge(tabId, ''));

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== 'loading') return;
  const url = changeInfo.url;
  // 没有 host 权限的网站读不到 url（undefined）→ 一定不是抖音 / TikTok，清掉
  if (!url || !/^https:\/\/www\.(?:douyin|tiktok)\.com\//.test(url)) setBadge(tabId, '');
});