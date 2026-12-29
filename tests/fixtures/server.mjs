/*
 * 刷停 · 离线测试夹具服务器（仅 127.0.0.1，支持 Range 以便视频 seek）
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webm': 'video/webm',
  '.png': 'image/png',
};

/** 把 /test.webm 等请求映射到夹具目录，禁止目录穿越 */
export function resolveFixtureFile(urlPath) {
  const clean = decodeURIComponent(String(urlPath || '/').split('?')[0]);
  const rel = clean === '/' ? 'page.html' : clean.replace(/^\/+/, '');
  // 海外版（TikTok）结构夹具：/explore 与 /@user/video/<id> 路径映射到对应夹具页面
  if (rel === 'explore') return path.join(__dirname, 'tiktok-explore.html');
  if (rel === 'explore-agegate') return path.join(__dirname, 'tiktok-explore-agegate.html');
  if (rel === 'search') return path.join(__dirname, 'tiktok-search.html');
  if (/^@[^/]+\/video\/\d+$/.test(rel)) return path.join(__dirname, 'tiktok-detail.html');
  const full = path.resolve(__dirname, rel);
  if (!full.startsWith(__dirname + path.sep)) return null;
  return full;
}

export function startFixtureServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const file = resolveFixtureFile(req.url);
        if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        const stat = fs.statSync(file);
        const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
        const range = req.headers.range;
        if (range && /^bytes=\d*-\d*$/.test(range)) {
          const [rawStart, rawEnd] = range.replace('bytes=', '').split('-');
          let start = rawStart === '' ? null : Number(rawStart);
          let end = rawEnd === '' ? null : Number(rawEnd);
          if (start === null && end !== null) {
            start = Math.max(0, stat.size - end);
            end = stat.size - 1;
          } else {
            if (start === null) start = 0;
            if (end === null || end >= stat.size) end = stat.size - 1;
          }
          if (start > end || start >= stat.size) {
            res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
            res.end();
            return;
          }
          const buf = Buffer.alloc(end - start + 1);
          const fd = fs.openSync(file, 'r');
          fs.readSync(fd, buf, 0, buf.length, start);
          fs.closeSync(fd);
          res.writeHead(206, {
            'Content-Type': type,
            'Content-Length': buf.length,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
          });
          res.end(buf);
          return;
        }
        res.writeHead(200, {
          'Content-Type': type,
          'Content-Length': stat.size,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(file).pipe(res);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('server error: ' + (err && err.message));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, base: `http://127.0.0.1:${port}` });
    });
  });
}