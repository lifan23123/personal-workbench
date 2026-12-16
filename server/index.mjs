import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchTopAiReposByRange } from '../scripts/fetch-ai-trending.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');
const DIST_DIR = join(ROOT_DIR, 'dist');
const PORT = Number.parseInt(process.env.PORT || '3001', 10);
const SERVE_STATIC = process.argv.includes('--serve');
const CACHE_TTL_MS = 30 * 60 * 1000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const rangeCache = new Map();

const sendJson = (res, statusCode, data) => {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
};

const serveStaticFile = async (reqPath, res) => {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const targetPath = join(DIST_DIR, safePath.replace(/^\/+/, ''));

  if (!targetPath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const fileStat = await stat(targetPath);
    if (fileStat.isFile()) {
      const content = await readFile(targetPath);
      const ext = extname(targetPath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      });
      res.end(content);
      return;
    }
  } catch {
    // Fallback to index.html for SPA routes
  }

  try {
    const indexHtml = await readFile(join(DIST_DIR, 'index.html'));
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
    res.end(indexHtml);
  } catch {
    res.writeHead(404);
    res.end('Not Found - run npm run build first');
  }
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
    });
    res.end();
    return;
  }

  if (url.pathname === '/api/health') {
    sendJson(res, 200, { ok: true, mode: 'local-server', now: new Date().toISOString() });
    return;
  }

  if (url.pathname === '/api/ai-trending') {
    const rawSince = url.searchParams.get('since') || 'daily';
    const since = ['daily', 'weekly', 'monthly'].includes(rawSince)
      ? rawSince
      : 'daily';
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const cachedEntry = rangeCache.get(since);
    const isCacheValid =
      cachedEntry && Date.now() - cachedEntry.timestamp < CACHE_TTL_MS;

    if (!forceRefresh && isCacheValid) {
      sendJson(res, 200, { ...cachedEntry.data, cached: true });
      return;
    }

    try {
      const data = await fetchTopAiReposByRange(since);
      if (data.items.length > 0) {
        rangeCache.set(since, { timestamp: Date.now(), data });
      }
      sendJson(res, 200, { ...data, cached: false });
    } catch (error) {
      if (cachedEntry) {
        sendJson(res, 200, {
          ...cachedEntry.data,
          cached: true,
          stale: true,
          warnings: [error?.message || 'Refresh failed, serving cached data'],
        });
        return;
      }
      sendJson(res, 502, {
        error: '获取 GitHub AI 热门项目失败',
        detail: error?.message || 'Unknown error',
      });
    }
    return;
  }

  if (SERVE_STATIC) {
    await serveStaticFile(url.pathname, res);
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(
    `[workbench-server] Running at http://localhost:${PORT}${
      SERVE_STATIC ? ' (serving dist + API)' : ' (API mode)'
    }`
  );
});
