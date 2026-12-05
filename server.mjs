/**
 * GoScout 现场检索代理（零依赖，仅 Node 标准库）
 *
 * 为什么需要这一层：
 *   知乎 API 虽然 CORS 放开，但 Access Secret 必须留在服务端。
 *   若写进前端，任何人 F12 就能拿到凭证，会刷爆额度甚至导致账号被封。
 *   所以前端只调本服务，本服务持密钥转发。
 *
 * 安全设计：
 *   1. 密钥只从环境变量 ZHIHU_ACCESS_SECRET 读，不落盘、不回显
 *   2. 按 IP 限流，防止评委或爬虫刷爆 5000 次额度
 *   3. 相同查询 10 分钟内走内存缓存，不重复消耗额度
 *   4. 只代理全网搜索这一个只读接口，不开放任何写操作
 *
 * 启动：
 *   ZHIHU_ACCESS_SECRET=xxx node server.mjs
 *   或 Windows: set ZHIHU_ACCESS_SECRET=xxx && node server.mjs
 *   默认端口 3000，可用 PORT 环境变量覆盖
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const SECRET = process.env.ZHIHU_ACCESS_SECRET || '';
const ZHIHU_ENDPOINT = 'https://developer.zhihu.com/api/v1/content/global_search';

/* ------------------------------ 限流与缓存 ------------------------------ */

const RATE_LIMIT = 8;           // 每个 IP 每分钟最多 8 次真实检索
const RATE_WINDOW_MS = 60_000;
const CACHE_TTL_MS = 10 * 60_000;

const hits = new Map();   // ip -> number[]（时间戳）
const cache = new Map();  // query -> { at, body }

function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (arr.length >= RATE_LIMIT) {
    hits.set(ip, arr);
    return true;
  }
  arr.push(now);
  hits.set(ip, arr);
  return false;
}

function cached(query) {
  const hit = cache.get(query);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.body;
  return null;
}

/* ------------------------------ 知乎检索 ------------------------------ */

async function searchZhihu(query, count) {
  const ts = Math.floor(Date.now() / 1000);
  const url = new URL(ZHIHU_ENDPOINT);
  url.searchParams.set('Query', query);
  url.searchParams.set('Count', String(count));

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${SECRET}`,
      'X-Request-Timestamp': String(ts),
      'Content-Type': 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`ZHIHU_HTTP_${res.status}`);
  }

  const raw = await res.json();
  if (raw.Code !== 0) {
    throw new Error(`ZHIHU_CODE_${raw.Code}`);
  }

  const items = (raw.Data?.Items || []).map((it) => ({
    title: (it.Title || '').trim(),
    url: it.Url || '',
    site: (() => {
      try {
        return new URL(it.Url).hostname.replace(/^www\./, '');
      } catch {
        return '';
      }
    })(),
    snippet: String(it.ContentText || '').replace(/\s+/g, ' ').trim().slice(0, 240),
    authority: Number(it.AuthorityLevel || 0),
    date: it.EditTime ? new Date(Number(it.EditTime) * 1000).toISOString().slice(0, 10) : '',
  }));

  return { query, count: items.length, items };
}

/* ------------------------------ 静态文件 ------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

async function serveStatic(pathname, res) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = normalize(join(ROOT, rel));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  try {
    const buf = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(buf);
  } catch {
    res.writeHead(404).end('not found');
  }
}

/* ------------------------------ 路由 ------------------------------ */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({ ok: true, secretConfigured: Boolean(SECRET) }),
    );
    return;
  }

  if (pathname === '/api/search') {
    if (req.method !== 'GET') {
      res.writeHead(405).end('method not allowed');
      return;
    }
    if (!SECRET) {
      res.writeHead(503, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({ ok: false, error: 'SECRET_NOT_CONFIGURED' }),
      );
      return;
    }

    const q = (url.searchParams.get('q') || '').trim();
    const count = Math.min(20, Math.max(1, Number(url.searchParams.get('count') || 10)));
    if (!q) {
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({ ok: false, error: 'EMPTY_QUERY' }),
      );
      return;
    }

    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
    if (rateLimited(ip)) {
      res.writeHead(429, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({ ok: false, error: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试。' }),
      );
      return;
    }

    const key = `${q}::${count}`;
    const hit = cached(key);
    if (hit) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Cache': 'HIT' }).end(
        JSON.stringify(hit),
      );
      return;
    }

    try {
      const body = await searchZhihu(q, count);
      cache.set(key, { at: Date.now(), body });
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Cache': 'MISS' }).end(
        JSON.stringify(body),
      );
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({ ok: false, error: String(err.message || err) }),
      );
    }
    return;
  }

  if (pathname.startsWith('/api/')) {
    res.writeHead(404).end('not found');
    return;
  }

  await serveStatic(pathname, res);
});

server.listen(PORT, () => {
  console.log(`GoScout live server on http://127.0.0.1:${PORT}`);
  console.log(`secret configured: ${SECRET ? 'yes' : 'NO — /api/search will return 503'}`);
});
