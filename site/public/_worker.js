/**
 * Cloudflare Pages Advanced Mode Worker for P95 Bench.
 * - Implements RFC 9110 `Accept: text/markdown` content negotiation with `Vary: Accept`.
 * - Serves read-only JSON API routes under `/api/v1/*` (extensionless or `.json`).
 * - Returns structured JSON errors (`code`, `status`, `message`, `hint`, `docs_url`)
 *   for `/api/*` errors and `Accept: application/json` 404s.
 * - Returns real HTTP 404 responses with Markdown or HTML bodies on unknown page paths.
 * - Sets RFC 9727 media type on `/.well-known/api-catalog`.
 */

const MARKDOWN_MEDIA_TYPE = 'text/markdown';
const HTML_MEDIA_TYPE = 'text/html';
const JSON_MEDIA_TYPE = 'application/json';
const OPENAPI_URL = 'https://p95.qainsights.com/openapi.json';

export function parseAcceptQuality(acceptHeader, targetType) {
  if (!acceptHeader || typeof acceptHeader !== 'string') return { q: 0, index: Infinity };
  const parts = acceptHeader.split(',');
  let bestQ = 0;
  let bestIndex = Infinity;
  const target = targetType.toLowerCase();

  for (let i = 0; i < parts.length; i++) {
    const tokens = parts[i].trim().split(';').map(t => t.trim());
    const mediaType = (tokens[0] || '').toLowerCase();
    if (mediaType !== target) continue;

    let q = 1;
    for (const param of tokens.slice(1)) {
      const [k, v] = param.split('=').map(s => s.trim());
      if (k && k.toLowerCase() === 'q' && v !== undefined) {
        const parsed = Number.parseFloat(v);
        if (Number.isFinite(parsed)) q = Math.max(0, Math.min(1, parsed));
      }
    }
    if (q > bestQ) {
      bestQ = q;
      bestIndex = i;
    }
  }
  return { q: bestQ, index: bestIndex };
}

export function prefersMediaType(acceptHeader, targetType) {
  const target = parseAcceptQuality(acceptHeader, targetType);
  if (target.q <= 0) return false;
  const html = parseAcceptQuality(acceptHeader, HTML_MEDIA_TYPE);
  if (html.q <= 0) return true;
  if (target.q !== html.q) return target.q > html.q;
  return target.index < html.index;
}

export function prefersMarkdown(acceptHeader) {
  return prefersMediaType(acceptHeader, MARKDOWN_MEDIA_TYPE);
}

export function prefersJson(acceptHeader) {
  return prefersMediaType(acceptHeader, JSON_MEDIA_TYPE);
}

export function markdownAssetPath(pathname) {
  if (pathname === '/' || pathname === '/index.html') return '/index.md';
  const trimmed = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  if (/\/[^/]+\.[a-z0-9]+$/i.test(trimmed)) return null;
  return `${trimmed}.md`;
}

export function apiAssetPath(pathname) {
  if (!pathname.startsWith('/api/')) return null;
  const trimmed = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  if (trimmed.endsWith('.json')) return trimmed;
  if (/\/[^/]+\.[a-z0-9]+$/i.test(trimmed)) return null;
  return `${trimmed}.json`;
}

export function jsonErrorResponse({ status, code, message, hint, method = 'GET', extraHeaders = {} }) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    ...extraHeaders,
  });
  const body = JSON.stringify({
    error: { code, status, message, hint, docs_url: OPENAPI_URL },
  }, null, 2);
  return new Response(method === 'HEAD' ? null : body, { status, headers });
}

export function markdownNotFoundBody(pathname) {
  return [
    '# 404 Not Found',
    '',
    `The requested path \`${pathname}\` does not exist on P95 Bench (https://p95.qainsights.com).`,
    '',
    '## Valid Endpoints',
    '- [Leaderboard & 3D Pareto Chamber](https://p95.qainsights.com/)',
    '- [Developer Portal & CLI Docs](https://p95.qainsights.com/developers/)',
    '- [OpenAPI 3.1 Specification](https://p95.qainsights.com/openapi.json)',
    '- [Public Task Catalog](https://p95.qainsights.com/tasks/)',
    '- [llms.txt](https://p95.qainsights.com/llms.txt)',
    '- [sitemap.xml](https://p95.qainsights.com/sitemap.xml)',
    '',
  ].join('\n');
}

function appendVaryAccept(headers) {
  const existing = headers.get('Vary');
  if (!existing) {
    headers.set('Vary', 'Accept');
    return;
  }
  const values = existing.split(',').map(v => v.trim()).filter(Boolean);
  if (!values.some(v => v.toLowerCase() === 'accept')) {
    values.push('Accept');
    headers.set('Vary', values.join(', '));
  }
}

async function handleApiRequest(request, env, url, method) {
  if (method !== 'GET' && method !== 'HEAD') {
    return jsonErrorResponse({
      status: 405,
      code: 'METHOD_NOT_ALLOWED',
      message: `HTTP ${method} is not supported on this read-only API endpoint.`,
      hint: 'Use HTTP GET or HEAD. Inspect /openapi.json for all supported read-only operations.',
      method,
      extraHeaders: { Allow: 'GET, HEAD' },
    });
  }

  const assetPath = apiAssetPath(url.pathname);
  if (assetPath) {
    const assetUrl = new URL(assetPath, url.origin);
    const assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: 'GET' }));
    if (assetRes.ok) {
      const headers = new Headers(assetRes.headers);
      headers.set('Content-Type', 'application/json; charset=utf-8');
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(method === 'HEAD' ? null : assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }
  }

  return jsonErrorResponse({
    status: 404,
    code: 'NOT_FOUND',
    message: `The requested API endpoint '${url.pathname}' does not exist.`,
    hint: 'Valid endpoints include /api/v1/leaderboard, /api/v1/tasks, /api/v1/tools/{tool}, and /api/v1/models/{slug}. See /openapi.json.',
    method,
  });
}

export default {
  async fetch(request, env) {
    const method = request.method.toUpperCase();
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env, url, method);
    }

    if (url.pathname === '/.well-known/api-catalog' && (method === 'GET' || method === 'HEAD')) {
      const res = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET' }));
      if (res.ok) {
        const headers = new Headers(res.headers);
        headers.set('Content-Type', 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"');
        headers.set('Access-Control-Allow-Origin', '*');
        return new Response(method === 'HEAD' ? null : res.body, { status: res.status, headers });
      }
    }

    if (url.pathname === '/openapi.json' && (method === 'GET' || method === 'HEAD')) {
      const res = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET' }));
      if (res.ok) {
        const headers = new Headers(res.headers);
        headers.set('Content-Type', 'application/json; charset=utf-8');
        headers.set('Access-Control-Allow-Origin', '*');
        return new Response(method === 'HEAD' ? null : res.body, { status: res.status, headers });
      }
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return env.ASSETS.fetch(request);
    }

    const accept = request.headers.get('Accept') || '';
    const wantsMarkdown = prefersMarkdown(accept);
    const wantsJson = !wantsMarkdown && prefersJson(accept);
    const mdPath = markdownAssetPath(url.pathname);

    if (wantsMarkdown && mdPath) {
      const mdUrl = new URL(mdPath, url.origin);
      const mdResponse = await env.ASSETS.fetch(new Request(mdUrl.toString(), { method: 'GET' }));
      if (mdResponse.ok) {
        const headers = new Headers(mdResponse.headers);
        headers.set('Content-Type', 'text/markdown; charset=utf-8');
        appendVaryAccept(headers);
        return new Response(method === 'HEAD' ? null : mdResponse.body, {
          status: mdResponse.status,
          statusText: mdResponse.statusText,
          headers,
        });
      }
    }

    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status === 404) {
      if (wantsMarkdown) {
        return new Response(method === 'HEAD' ? null : markdownNotFoundBody(url.pathname), {
          status: 404,
          statusText: 'Not Found',
          headers: {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Vary': 'Accept',
            'Cache-Control': 'no-store',
          },
        });
      }
      if (wantsJson) {
        return jsonErrorResponse({
          status: 404,
          code: 'NOT_FOUND',
          message: `The requested path '${url.pathname}' does not exist on P95 Bench.`,
          hint: 'Use /openapi.json for JSON API endpoints or /llms.txt and /sitemap.xml for site pages.',
          method,
          extraHeaders: { Vary: 'Accept' },
        });
      }
    }

    const contentType = assetResponse.headers.get('Content-Type') || '';
    if (mdPath && (contentType.toLowerCase().includes(HTML_MEDIA_TYPE) || assetResponse.status === 404)) {
      const headers = new Headers(assetResponse.headers);
      appendVaryAccept(headers);
      return new Response(method === 'HEAD' ? null : assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }
    return assetResponse;
  },
};
