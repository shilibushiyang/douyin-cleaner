#!/usr/bin/env node
/*
 * 刷停 · 抖音网页净化（非官方）— 构建 / 打包脚本
 *
 * 做三件事：
 *   1. 校验 extension/：manifest 引用文件齐全、图标为 PNG、locale 文案齐全、所有 JS 语法可解析；
 *   2. 复制 extension/ 到 dist/douyin-cleaner-edge-v<version>/（Edge「加载解压缩的扩展」直接指向它）；
 *   3. 打出 dist/douyin-cleaner-edge-v<version>.zip（含顶层文件夹，手动安装 / 备份用）。
 *
 * 用法：node tools/build.mjs [--no-zip]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const EXT = path.join(ROOT, 'extension');
const DIST = path.join(ROOT, 'dist');
const NAME = 'douyin-cleaner';
const NO_ZIP = process.argv.includes('--no-zip');

function stampNow() {
  const d = new Date();
  return {
    time: ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((Math.floor(d.getSeconds() / 2)) & 0x1f),
    date: (((Math.max(1980, d.getFullYear()) - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f),
  };
}

let crcTable = null;
function crc32(buffer) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) crc = crcTable[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** 不依赖第三方库的最小 zip 打包器（deflate，UTF-8 文件名）。 */
function writeZip(zipPath, entries) {
  const { time, date } = stampNow();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = crc32(data);
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  fs.writeFileSync(zipPath, Buffer.concat([...locals, centralBuf, eocd]));
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === '.DS_Store' || entry.name === 'Thumbs.db') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else if (entry.isFile()) out.push({ full, rel: path.relative(base, full).replace(/\\/g, '/') });
  }
  return out;
}

function validateExtension() {
  const problems = [];
  const manifestPath = path.join(EXT, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  if (manifest.manifest_version !== 3) problems.push('manifest_version 必须为 3');
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version || '')) problems.push('version 格式非法：' + manifest.version);
  if (JSON.stringify(manifest.permissions) !== JSON.stringify(['storage'])) problems.push('权限应仅为 ["storage"]，实际：' + JSON.stringify(manifest.permissions));
  if (JSON.stringify(manifest.host_permissions) !== JSON.stringify(['https://www.douyin.com/*', 'https://www.tiktok.com/*'])) problems.push('host_permissions 应仅限 https://www.douyin.com/* 与 https://www.tiktok.com/*');
  if (manifest.default_locale !== 'zh_CN') problems.push('default_locale 应为 zh_CN');

  const mustExist = [];
  for (const key of Object.keys(manifest.icons || {})) mustExist.push(manifest.icons[key]);
  for (const key of Object.keys((manifest.action && manifest.action.default_icon) || {})) mustExist.push(manifest.action.default_icon[key]);
  if (manifest.action && manifest.action.default_popup) mustExist.push(manifest.action.default_popup);
  if (manifest.background && manifest.background.service_worker) mustExist.push(manifest.background.service_worker);
  for (const cs of manifest.content_scripts || []) {
    for (const f of cs.js || []) mustExist.push(f);
    for (const f of cs.css || []) mustExist.push(f);
  }
  for (const rel of new Set(mustExist)) {
    const full = path.join(EXT, rel);
    if (!fs.existsSync(full)) problems.push('manifest 引用的文件不存在：' + rel);
  }

  // 图标必须是合法 PNG（签名 + 尺寸与文件名一致）
  for (const size of [16, 32, 48, 128]) {
    const icon = path.join(EXT, 'icons', `icon${size}.png`);
    if (!fs.existsSync(icon)) {
      problems.push(`缺少 icons/icon${size}.png`);
      continue;
    }
    const buf = fs.readFileSync(icon);
    const isPng = buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a;
    if (!isPng) {
      problems.push(`icon${size}.png 不是合法 PNG`);
      continue;
    }
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w !== size || h !== size) problems.push(`icon${size}.png 尺寸为 ${w}x${h}，应为 ${size}x${size}`);
  }

  // 所有 JS 做一次语法检查
  for (const file of listFiles(EXT).filter((f) => f.rel.endsWith('.js'))) {
    const r = spawnSync(process.execPath, ['--check', file.full], { encoding: 'utf8' });
    if (r.status !== 0) problems.push(`JS 语法错误 ${file.rel}：${(r.stderr || '').trim().split(/\r?\n/).slice(0, 3).join(' | ')}`);
  }

  // locale 文案齐全
  for (const locale of ['zh_CN', 'en']) {
    const p = path.join(EXT, '_locales', locale, 'messages.json');
    if (!fs.existsSync(p)) {
      problems.push(`缺少 _locales/${locale}/messages.json`);
      continue;
    }
    let messages;
    try {
      messages = JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (err) {
      problems.push(`_locales/${locale}/messages.json 不是合法 JSON`);
      continue;
    }
    for (const key of ['extName', 'extShortName', 'extDescription', 'actionTitle']) {
      if (!messages[key] || typeof messages[key].message !== 'string' || !messages[key].message.trim()) problems.push(`_locales/${locale} 缺少 ${key}`);
    }
  }

  if (problems.length) throw new Error('扩展校验失败：\n - ' + problems.join('\n - '));
  return manifest;
}

function main() {
  const manifest = validateExtension();
  const version = manifest.version;
  const label = `${NAME}-edge-v${version}`;
  console.log(`✓ 扩展校验通过：v${version}，权限仅 storage，站点仅 www.douyin.com 与 www.tiktok.com`);

  fs.mkdirSync(DIST, { recursive: true });
  const targetDir = path.join(DIST, label);
  fs.rmSync(targetDir, { recursive: true, force: true });
  for (const file of listFiles(EXT)) {
    const dest = path.join(targetDir, ...file.rel.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(file.full, dest);
  }
  const copied = listFiles(targetDir);
  console.log(`✓ 已复制扩展目录：${path.relative(ROOT, targetDir)}（${copied.length} 个文件）`);

  if (NO_ZIP) return;

  const extensionFiles = listFiles(EXT);
  const manualZip = path.join(DIST, `${label}.zip`);
  fs.rmSync(manualZip, { force: true });
  writeZip(manualZip, extensionFiles.map((f) => ({ name: `${label}/${f.rel}`, data: fs.readFileSync(f.full) })));
  const kb = (p) => (fs.statSync(p).size / 1024).toFixed(1) + ' KB';
  console.log(`✓ 手动安装包：${path.relative(ROOT, manualZip)}（${kb(manualZip)}）`);

  // Edge 商店上传包：根目录直接是 manifest.json（不套顶层文件夹），只给 Partner Center 上传用
  const storeDir = path.join(ROOT, 'store-assets');
  fs.mkdirSync(storeDir, { recursive: true });
  const storeZip = path.join(storeDir, `${label}-store.zip`);
  fs.rmSync(storeZip, { force: true });
  writeZip(storeZip, extensionFiles.map((f) => ({ name: f.rel, data: fs.readFileSync(f.full) })));
  console.log(`✓ 商店上传包：${path.relative(ROOT, storeZip)}（${kb(storeZip)}）`);
}

try {
  main();
} catch (err) {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
}