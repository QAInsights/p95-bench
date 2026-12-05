/**
 * Cloudflare Pages Advanced Mode Worker for P95 Bench.
 * Implements HTTP content negotiation for `Accept: text/markdown` (acceptmarkdown.com),
 * sets `Vary: Accept` on negotiated routes, and returns real HTTP 404 responses
 * (including Markdown error bodies when `Accept: text/markdown` is requested).
 */

const MARKDOWN_MEDIA_TYPE = 'text/markdown';
const HTML_MEDIA_TYPE = 'text/html';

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

export function prefersMarkdown(acceptHeader) {
  const md = parseAcceptQuality(acceptHeader, MARKDOWN_MEDIA_TYPE);
  if (md.q <= 0) return false;
  const html = parseAcceptQuality(acceptHeader, HTML_MEDIA_TYPE);
  if (html.q <= 0) return true;
  if (md.q !== html.q) return md.q > html.q;
  return md.index < html.index;
}

export function markdownAssetPath(pathname) {
  if (pathname === '/' || pathname === '/index.html') return '/index.md';
  const trimmed = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  if (/\/[^/]+\.[a-z0-9]+$/i.test(trimmed)) return null;
  return `${trimmed}.md`;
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

export default {
  async fetch(request, env) {
    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return env.ASSETS.fetch(request);
    }

    const url = new URL(request.url);
    const accept = request.headers.get('Accept') || '';
    const wantsMarkdown = prefersMarkdown(accept);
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
    if (assetResponse.status === 404 && wantsMarkdown) {
      const headers = new Headers({
        'Content-Type': 'text/markdown; charset=utf-8',
        'Vary': 'Accept',
        'Cache-Control': 'no-store',
      });
      return new Response(method === 'HEAD' ? null : markdownNotFoundBody(url.pathname), {
        status: 404,
        statusText: 'Not Found',
        headers,
      });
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
