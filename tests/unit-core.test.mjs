#!/usr/bin/env node
/*
 * 刷停 · 单元测试（核心纯函数）
 * 运行：node --test tests/unit-core.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const Config = require(path.join(ROOT, 'extension/core/config.js'));
const I18n = require(path.join(ROOT, 'extension/core/i18n.js'));
const Rules = require(path.join(ROOT, 'extension/core/rules.js'));
const Policy = require(path.join(ROOT, 'extension/core/video-policy.js'));

test('配置：缺省值与规范化', () => {
  const d = Config.normalizeConfig(null);
  assert.deepEqual(d, {
    enabled: true,
    lang: 'zh',
    clean: { downloadPrompts: true, loginPopup: true, ads: true, liveCards: true, redDots: true, keywords: '' },
    video: { pauseOffscreen: true, releaseBuffer: true, pauseWhenHidden: true, autoResume: true, keepIdleAlive: false, noHoverPreview: false },
  });

  const bad = Config.normalizeConfig({ enabled: 'no', lang: 'fr', clean: { ads: 0, keywords: 123 }, video: null });
  assert.equal(bad.enabled, true);
  assert.equal(bad.lang, 'zh');
  assert.equal(bad.clean.ads, true);
  assert.equal(bad.clean.keywords, '');
  assert.equal(bad.video.releaseBuffer, true);

  const partial = Config.normalizeConfig({ enabled: false, lang: 'en', clean: { ads: false, keywords: '原神' }, video: { autoResume: false } });
  assert.equal(partial.enabled, false);
  assert.equal(partial.lang, 'en');
  assert.equal(partial.clean.ads, false);
  assert.equal(partial.clean.liveCards, true);
  assert.equal(partial.clean.keywords, '原神');
  assert.equal(partial.video.autoResume, false);
  assert.equal(partial.video.releaseBuffer, true);
  // 返回值是可修改的新对象
  partial.clean.ads = true;
  assert.equal(Config.DEFAULTS.clean.ads, true);
  assert.notEqual(partial.clean, Config.DEFAULTS.clean);
});

test('关键词：按行/逗号/顿号/分号切分、去重、限长、限量', () => {
  assert.deepEqual(Config.parseKeywords('原神\n  python  \n\n原神, 美食、探店；python;测试  关键词'), [
    '原神',
    'python',
    '美食',
    '探店',
    '测试 关键词',
  ]);
  assert.deepEqual(Config.parseKeywords(''), []);
  assert.deepEqual(Config.parseKeywords(null), []);
  assert.deepEqual(Config.parseKeywords('a'.repeat(80)).map((w) => w.length), [48]);

  const many = Array.from({ length: 130 }, (_, i) => 'k' + i).join('\n');
  assert.equal(Config.parseKeywords(many).length, 100);

  // 大小写不敏感去重，保留首次写法
  assert.deepEqual(Config.parseKeywords('Python\npython\nPYTHON'), ['Python']);
});

test('关键词：/正则/ 写法原样保留（内部逗号不切分）', () => {
  assert.deepEqual(Config.parseKeywords('/^第\\d{1,3}集/\n带货，广告'), ['/^第\\d{1,3}集/', '带货', '广告']);
  assert.deepEqual(Config.parseKeywords('/abc/i\n/ABC/'), ['/abc/i', '/ABC/']);
  // 正则匹配（i 忽略大小写；u 可用）
  const words = Config.parseKeywords('/^第\\d+集/\n/广告\\s*合作/i');
  assert.equal(Config.matchesKeywords('第229集 | 某某', words), '/^第\\d+集/');
  assert.equal(Config.matchesKeywords('某品牌 AD 推广 合作 内容', words), null);
  assert.equal(Config.matchesKeywords('品牌广告合作方案', words), '/广告\\s*合作/i');
  assert.equal(Config.matchesKeywords('普通标题', words), null);
  // 无效正则当普通文本处理，不抛异常
  const bad = Config.parseKeywords('/[unclosed/');
  assert.equal(bad.length, 1);
  assert.equal(Config.matchesKeywords('a/b[unclosed/x', bad), null);
  assert.equal(Config.matchesKeywords('前缀/[unclosed/后缀', bad), '/[unclosed/');
});

test('关键词：校验、添加、修改、删除（药丸输入用）', () => {
  assert.equal(Config.validateKeyword('').ok, false);
  assert.equal(Config.validateKeyword('   ').ok, false);
  assert.equal(Config.validateKeyword('a'.repeat(49)).ok, false);
  assert.equal(Config.validateKeyword('a'.repeat(48)).ok, true);
  assert.equal(Config.validateKeyword('/abc/').ok, true);
  assert.equal(Config.validateKeyword('/abc/i').ok, true);
  assert.equal(Config.validateKeyword('/abc').ok, false);
  assert.equal(Config.validateKeyword('/[/').ok, false);
  assert.equal(Config.validateKeyword('/abc/g').ok, false);

  let r = Config.addKeyword('', ' 带货 ');
  assert.deepEqual(r, { ok: true, value: '带货' });
  r = Config.addKeyword(r.value, '带货');
  assert.equal(r.ok, false);
  assert.match(r.error, /已经在列表/);
  r = Config.addKeyword(r.value || '带货', '/^第\\d+集/');
  assert.deepEqual(r, { ok: true, value: '带货\n/^第\\d+集/' });
  // 改名：保持位置
  const rep = Config.replaceKeyword('带货\n/^第\\d+集/\n测评', 1, '开箱');
  assert.deepEqual(rep, { ok: true, value: '带货\n开箱\n测评' });
  assert.equal(Config.replaceKeyword('带货\n测评', 0, '测评').ok, false);
  assert.equal(Config.replaceKeyword('带货', 0, '/[/').ok, false);
  assert.equal(Config.replaceKeyword('带货', 5, 'x').ok, false);
  // 删除
  assert.equal(Config.removeKeyword('a\nb\nc', 1), 'a\nc');
  assert.equal(Config.removeKeyword('a', 9), 'a');
});

test('关键词：匹配不区分大小写', () => {
  const words = Config.parseKeywords('原神, python');
  assert.equal(Config.matchesKeywords('原神新版本测评', words), '原神');
  assert.equal(Config.matchesKeywords('Python 入门教程', words), 'python');
  assert.equal(Config.matchesKeywords('周末美食探店', words), null);
  assert.equal(Config.matchesKeywords('', words), null);
  assert.equal(Config.matchesKeywords('原神', []), null);
  assert.equal(Config.matchesKeywords('原神', null), null);
});

test('角标：广告只认完整文案，标题不误伤', () => {
  for (const ok of ['广告', ' 广告 ', '赞 助', '赞助内容', '\n广告\t']) {
    assert.equal(Rules.isAdLabel(ok), true, JSON.stringify(ok));
  }
  for (const no of ['广告投放技巧分享', '广告合作', '广告位招租', '赞助商', '热门', '', '直播', '广告广告广告广告广告']) {
    assert.equal(Rules.isAdLabel(no), false, JSON.stringify(no));
  }
});

test('角标：直播文案（单独的「直播」不算角标）', () => {
  for (const ok of ['直播中', '直播预告', '正在直播', ' 直播中 ', ' 正在直播 ']) {
    assert.equal(Rules.isLiveLabel(ok), true, JSON.stringify(ok));
  }
  for (const no of ['直播', ' 直播 ', '直播回放', '直播带货技巧分享', '正在直播中', '预告', '', '广告']) {
    assert.equal(Rules.isLiveLabel(no), false, JSON.stringify(no));
  }
});

test('海外版（TikTok）角标：英文 Ad / Sponsored / LIVE 大小写不敏感', () => {
  for (const ok of ['Ad', 'AD', 'ads', 'Sponsored', 'SPONSORED', ' 赞助 ', '推广']) {
    assert.equal(Rules.isAdLabel(ok), true, JSON.stringify(ok));
  }
  for (const no of ['Adventure', 'Sponsored content long title', 'Sponsored by someone', '']) {
    assert.equal(Rules.isAdLabel(no), false, JSON.stringify(no));
  }
  for (const ok of ['LIVE', 'live', 'Live Now', 'LIVE NOW']) {
    assert.equal(Rules.isLiveLabel(ok), true, JSON.stringify(ok));
  }
  for (const no of ['live music', 'Live Stream Highlights', 'LIVER']) {
    assert.equal(Rules.isLiveLabel(no), false, JSON.stringify(no));
  }
});

test('海外版（TikTok）规则：探索页 / 详情页相关推荐 / 登录弹窗 / 获取应用', () => {
  for (const sel of ['[data-e2e="explore-item"]', '[data-e2e^="explore-hero-card-"]', '[data-e2e="video-detail-related-video"]', 'div:has(> [data-e2e="search-card-desc"])']) {
    assert.ok(Rules.CARD_SELECTORS.includes(sel), 'CARD_SELECTORS 缺少: ' + sel);
    assert.ok(Rules.NESTED_CARD_SELECTORS.includes(sel), 'NESTED_CARD_SELECTORS 缺少: ' + sel);
  }
  assert.ok(Rules.DOWNLOAD_SELECTORS.includes('[data-e2e="side-nav-utilities-get-app"]'));
  assert.ok(Rules.LOGIN_SELECTORS.includes('#login-modal'));
  assert.ok(Rules.LOGIN_SELECTORS.includes('[data-e2e="login-modal"]'));
  assert.ok(Rules.TIKTOK_LOGIN_CLOSE_SELECTORS.includes('[data-e2e="modal-close-inner-button"]'));
  assert.ok(Rules.TIKTOK_LOGIN_SKIP_LABELS.includes('跳过'));
  assert.ok(Rules.TIKTOK_LOGIN_SKIP_LABELS.includes('Skip'));
});

test('规则护栏：导航 / 选项卡 / 搜索工具条里的文字不当卡片角标；卡片内不再套卡片', () => {
  for (const sel of ['[data-e2e="douyin-navigation"]', '#search-toolbar-container', 'nav', '[role="navigation"]']) {
    assert.ok(Rules.LABEL_FORBIDDEN_ZONES.includes(sel), sel);
  }
  assert.ok(Rules.NESTED_CARD_SELECTORS.includes('.search-result-card'));
  // 精选页瀑布流卡片（真实 DOM：div.discover-video-card-item[data-aweme-id]）
  assert.ok(Rules.CARD_SELECTORS.includes('.discover-video-card-item'));
  assert.ok(Rules.NESTED_CARD_SELECTORS.includes('.discover-video-card-item'));
  assert.ok(Rules.LOGIN_CLOSE_SELECTORS.includes('.dy-account-close'));
  assert.ok(Rules.LOGIN_CLOSE_SELECTORS.some((s) => s.includes('M12.7929 22.2426')), '需要能识别新版登录弹窗的 svg 叉号关闭按钮');
  assert.equal(Rules.COMMENT_GUIDE_CLOSE_SELECTOR, '.related-video-card-login-guide__footer-close');
});

test('下载提示选择器：rules.js 与 content.css 一致，并覆盖真实搜索页 / 推荐页入口', () => {
  const css = fs.readFileSync(path.join(ROOT, 'extension/content/content.css'), 'utf8');
  for (const sel of Rules.DOWNLOAD_SELECTORS) {
    assert.ok(css.includes(sel), 'content.css 缺少选择器: ' + sel);
  }
  // 真实搜索页 / 推荐页右上角「客户端」exe 直链入口（data-popupid 弹层槽位）
  // 真实右上角「客户端」入口（窄左侧选择器，避免重型多层 :has()）与页脚 /downloadpage/pc 链接
  assert.ok(Rules.DOWNLOAD_SELECTORS.includes('[data-popupid]:has(a[download*="douyin-downloader"])'));
  assert.ok(Rules.DOWNLOAD_SELECTORS.includes('a[href*="/downloadpage/pc"]'));
  assert.ok(Rules.DOWNLOAD_SELECTORS.includes('a[download*="douyin-downloade"]'));
  assert.ok(Rules.DOWNLOAD_PROMO_ANCHOR_SELECTOR.includes('img[src*="jxWeakBtnBg"]'));
  assert.ok(!Rules.CARD_BASE_SELECTORS.includes(':has('), '运行期批量卡片查询选择器不应含 :has()');
  assert.ok(!Rules.NESTED_CARD_BASE_SELECTORS.includes(':has('), '运行期嵌套排除选择器不应含 :has()');
});

test('视频恢复策略（v0.3.6）：切后台与离屏交叉开关不再卡暂停', () => {
  const base = { pauseReason: 'hidden', visible: true, pageHidden: false, pauseOffscreen: true, autoResume: true };
  // 前台 + 在视口 + autoResume 开 → 恢复
  assert.equal(Policy.canResume(base), true);
  // 页面还在后台 / autoResume 关 → 不恢复
  assert.equal(Policy.canResume({ ...base, pageHidden: true }), false);
  assert.equal(Policy.canResume({ ...base, autoResume: false }), false);
  // 切后台暂停后回前台，若仍不在视口但用户关了「离屏暂停」（允许离屏播放）→ 恢复
  assert.equal(Policy.canResume({ ...base, visible: false, pauseOffscreen: false }), true);
  assert.equal(Policy.canResume({ ...base, pauseReason: 'offscreen', visible: false, pauseOffscreen: false }), true);
  // 离屏暂停仍开着且不在视口 → 保持暂停，等滚入视口
  assert.equal(Policy.canResume({ ...base, pauseReason: 'offscreen', visible: false, pauseOffscreen: true }), false);
  // 新开关默认关闭（opt-in），normalizeConfig 非布尔回退默认
  const n = Config.normalizeConfig({ clean: { redDots: false }, video: { keepIdleAlive: true, noHoverPreview: true } });
  assert.equal(n.clean.redDots, false);
  assert.equal(n.video.keepIdleAlive, true);
  assert.equal(n.video.noHoverPreview, true);
});

test('卡片尺寸护栏', () => {
  const vw = 1000;
  const vh = 800;
  assert.equal(Rules.isCardSized({ width: 120, height: 100 }, vw, vh), true);
  assert.equal(Rules.isCardSized({ width: 119, height: 150 }, vw, vh), false);
  assert.equal(Rules.isCardSized({ width: 200, height: 99 }, vw, vh), false);
  assert.equal(Rules.isCardSized({ width: 920, height: 200 }, vw, vh), true);
  assert.equal(Rules.isCardSized({ width: 921, height: 200 }, vw, vh), false);
  assert.equal(Rules.isCardSized({ width: 200, height: 736 }, vw, vh), true);
  assert.equal(Rules.isCardSized({ width: 200, height: 737 }, vw, vh), false);
  assert.equal(Rules.isCardSized(null, vw, vh), false);
  // 视口为 0（极端情况）时不做上限判断
  assert.equal(Rules.isCardSized({ width: 2000, height: 2000 }, 0, 0), true);
});

test('视频源：只有 http(s) 或相对路径才可释放', () => {
  for (const ok of ['https://v3-web.douyinvod.com/abc.mp4', 'http://127.0.0.1/test.webm', '/test.webm', './a.mp4', '../a.mp4']) {
    assert.equal(Policy.isReleasableSrc(ok), true, ok);
  }
  for (const no of ['blob:https://www.douyin.com/123', 'data:video/mp4;base64,AAAA', 'mediastream:abc', '', '   ', null, undefined, 'ftp://x/a.mp4']) {
    assert.equal(Policy.isReleasableSrc(no), false, String(no));
  }
});

test('视频策略：离屏 / 切后台 / 总开关矩阵', () => {
  const base = { visible: true, pageHidden: false, pauseOffscreen: true, pauseWhenHidden: true };
  assert.equal(Policy.shouldRelease(base), false);
  // 离屏：只看 pauseOffscreen
  assert.equal(Policy.shouldRelease({ ...base, visible: false }), true);
  assert.equal(Policy.shouldRelease({ ...base, visible: false, pauseOffscreen: false }), false);
  assert.equal(Policy.shouldRelease({ ...base, visible: false, pauseWhenHidden: false }), true);
  // 在视口但页面隐藏：只看 pauseWhenHidden
  assert.equal(Policy.shouldRelease({ ...base, pageHidden: true }), true);
  assert.equal(Policy.shouldRelease({ ...base, pageHidden: true, pauseWhenHidden: false }), false);
  assert.equal(Policy.shouldRelease({ ...base, pageHidden: true, pauseOffscreen: false }), true);
  // 离屏 + 页面隐藏：任一开关打开都处理
  assert.equal(Policy.shouldRelease({ ...base, visible: false, pageHidden: true, pauseOffscreen: false, pauseWhenHidden: false }), false);
  assert.equal(Policy.shouldRelease({ ...base, visible: false, pageHidden: true, pauseOffscreen: false }), true);
});

test('视频策略：自动恢复条件', () => {
  assert.equal(Policy.canAutoResume({ visible: true, pageHidden: false, autoResume: true }), true);
  assert.equal(Policy.canAutoResume({ visible: false, pageHidden: false, autoResume: true }), false);
  assert.equal(Policy.canAutoResume({ visible: true, pageHidden: true, autoResume: true }), false);
  assert.equal(Policy.canAutoResume({ visible: true, pageHidden: false, autoResume: false }), false);
});

test('视频尺寸门槛', () => {
  assert.equal(Policy.isBigEnough({ width: 80, height: 80 }), true);
  assert.equal(Policy.isBigEnough({ width: 79, height: 200 }), false);
  assert.equal(Policy.isBigEnough({ width: 200, height: 79 }), false);
  assert.equal(Policy.isBigEnough(null), false);
});

test('manifest 与文件完整性', () => {
  const ext = path.join(ROOT, 'extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '0.3.6');
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.deepEqual(manifest.host_permissions, ['https://www.douyin.com/*', 'https://www.tiktok.com/*']);
  for (const size of [16, 32, 48, 128]) {
    assert.ok(fs.existsSync(path.join(ext, manifest.icons[String(size)])), `icon${size}`);
  }
  for (const js of manifest.content_scripts[0].js) {
    assert.ok(fs.existsSync(path.join(ext, js)), js);
  }
  for (const css of manifest.content_scripts[0].css) {
    assert.ok(fs.existsSync(path.join(ext, css)), css);
  }
  assert.ok(fs.existsSync(path.join(ext, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(ext, manifest.action.default_popup)));
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://www.douyin.com/*', 'https://www.tiktok.com/*']);
  assert.equal(manifest.content_scripts[0].run_at, 'document_start');

  for (const locale of ['zh_CN', 'en']) {
    const messages = JSON.parse(fs.readFileSync(path.join(ext, '_locales', locale, 'messages.json'), 'utf8'));
    for (const key of ['extName', 'extShortName', 'extDescription', 'actionTitle']) {
      assert.ok(messages[key] && typeof messages[key].message === 'string' && messages[key].message.length > 0, `${locale}.${key}`);
    }
  }
});

test('中英文案：zh 默认 / en 切换 + 占位符 + 关键词错误码', () => {
  assert.equal(I18n.t('panelClean', null, 'zh'), '网页净化');
  assert.equal(I18n.t('panelClean', null, 'en'), 'Page cleanup');
  assert.equal(I18n.normLang('en'), 'en');
  assert.equal(I18n.normLang(undefined), 'zh');
  assert.match(I18n.t('toastHidden', { total: 3, cards: 10, breakdown: ' · 广告 3' }, 'zh'), /^本页已隐藏 3 张卡片（共 10 张） · 广告 3$/);
  assert.match(I18n.t('toastResumed', { paused: 2, restored: 1 }, 'en'), /2 paused \/ 1 resumed/);
  // 字典键集合保持一致
  const zhKeys = Object.keys(I18n.DICT.zh).sort();
  const enKeys = Object.keys(I18n.DICT.en).sort();
  assert.deepEqual(enKeys, zhKeys);
  // 关键词校验：保留中文 error 文案，同时给出可翻译的 code
  assert.equal(Config.validateKeyword('').code, 'empty');
  assert.equal(Config.validateKeyword('/abc').code, 'regex_format');
  assert.equal(Config.validateKeyword('/[/').code, 'regex_invalid');
  assert.equal(Config.addKeyword('带货', '带货').code, 'duplicate');
  assert.equal(Config.replaceKeyword('带货', 5, 'x').code, 'not_found');
  assert.match(Config.validateKeyword('').error, /请输入关键词/);
});

test('公开文案：不含真实站点名之外的第三方商标，含免费开源声明', () => {
  const ext = path.join(ROOT, 'extension');
  const popupHtml = fs.readFileSync(path.join(ext, 'popup/popup.html'), 'utf8');
  assert.match(popupHtml, /免费开源 · 禁止倒卖或付费出售/);
  // v0.2.0：关键词改成 输入框 + 添加按钮 + 药丸词条；并提供「本页已隐藏」提示位
  assert.match(popupHtml, /id="keywordInput"/);
  assert.match(popupHtml, /id="keywordAdd"/);
  assert.match(popupHtml, /id="keywordChips"/);
  assert.match(popupHtml, /id="pageStats"/);
  assert.match(popupHtml, /本页已隐藏/);
  const css = fs.readFileSync(path.join(ext, 'content/content.css'), 'utf8');
  for (const sel of ['#st-toast', '#st-video-notice', '#st-video-veil']) {
    assert.ok(css.includes(sel), 'content.css 缺少浮层样式: ' + sel);
  }
  const bg = fs.readFileSync(path.join(ext, 'background.js'), 'utf8');
  assert.match(bg, /ST_PAGE_STATS/);
  assert.match(bg, /setBadgeText/);
  const zh = JSON.parse(fs.readFileSync(path.join(ext, '_locales/zh_CN/messages.json'), 'utf8'));
  assert.match(zh.extName.message, /非官方/);
});