import { boards, pagesOrigin, reasons, sections } from '../site/src/lib/feedback.mjs';
import { dashboard } from './dashboard.mjs';

const headers = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const hidden = () => new Response('Not found', { status: 404, headers });
const encoder = new TextEncoder();
const sessionName = '__Host-p95-owner';
const lifetime = 12 * 60 * 60;

async function owner(request, url, env) {
  if (!env.OWNER_TOKEN || request.method !== 'GET' || url.protocol !== 'https:') return hidden();
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.OWNER_TOKEN),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const token = url.searchParams.get('token');
  if (token !== null) {
    const supplied = encoder.encode(token);
    const expected = encoder.encode(env.OWNER_TOKEN);
    if (supplied.length !== expected.length || !crypto.subtle.timingSafeEqual(supplied, expected)) return hidden();
    const expires = Math.floor(Date.now() / 1000) + lifetime;
    const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(String(expires)));
    const value = expires + '.' + btoa(String.fromCharCode(...new Uint8Array(signature)));
    return new Response(null, { status: 303, headers: {
      ...headers,
      Location: '/stats',
      'Set-Cookie': `${sessionName}=${value}; Max-Age=${lifetime}; Path=/; Secure; HttpOnly; SameSite=Lax`,
    } });
  }

  const cookie = request.headers.get('Cookie')?.split(/;\s*/).find(c => c.startsWith(sessionName + '='));
  const match = cookie?.slice(sessionName.length + 1).match(/^(\d{10})\.([A-Za-z0-9+/]{43}=)$/);
  if (!match || Number(match[1]) <= Date.now() / 1000) return hidden();
  const signature = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
  if (!await crypto.subtle.verify('HMAC', key, signature, encoder.encode(match[1]))) return hidden();

  const html = await dashboard(env.DB, url.searchParams);
  return new Response(html, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}

function validFeedback({ vote, reason, board, section }, model) {
  return (vote === 'up' || vote === 'down')
    && typeof board === 'string' && Object.hasOwn(boards, board)
    && typeof section === 'string' && Object.hasOwn(sections, section)
    && (board === 'overall' || section === 'rankings')
    && (reason === null || reasons[vote].includes(reason))
    && (model === null || (typeof model === 'string'
      && model.length > 0 && model.length <= 80 && !/[\u0000-\u001f\u007f]/.test(model)));
}

async function feedback(request, url, env) {
  const origin = request.headers.get('Origin');
  if (origin !== url.origin && origin !== pagesOrigin) return hidden();
  const responseHeaders = origin === pagesOrigin ? { ...headers, 'Access-Control-Allow-Origin': pagesOrigin } : headers;
  if (request.method === 'OPTIONS' && origin === pagesOrigin) {
    return new Response(null, { status: 204, headers: {
      ...responseHeaders,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type',
    } });
  }
  if (request.method !== 'POST') return hidden();
  const invalid = () => new Response(null, { status: 400, headers });
  const size = Number(request.headers.get('Content-Length'));
  if (!(size > 0 && size <= 1024) || request.headers.get('Content-Type') !== 'application/json') return invalid();
  const { success } = await env.VOTE_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' });
  if (!success) return new Response(null, { status: 429, headers });

  const data = await request.json().catch(() => null);
  if (typeof data?.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.id)) return invalid();
  const model = data.model == null ? null
    : typeof data.model === 'string' ? data.model.trim().replace(/\s+/g, ' ') : data.model;
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(data.id));
  const voter = btoa(String.fromCharCode(...new Uint8Array(digest)));
  if (data.vote === null) {
    await env.DB.prepare('DELETE FROM feedback WHERE voter = ?').bind(voter).run();
  } else {
    if (!validFeedback(data, model)) return invalid();
    await env.DB.prepare(`
      INSERT INTO feedback (voter, vote, section, board, reason, model) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(voter) DO UPDATE SET
        vote = excluded.vote, section = excluded.section, board = excluded.board, reason = excluded.reason,
        model = CASE WHEN ? THEN feedback.model ELSE excluded.model END,
        day = CASE WHEN feedback.vote = excluded.vote THEN feedback.day ELSE excluded.day END
    `).bind(voter, data.vote, data.section, data.board, data.reason, model, data.model === undefined ? 1 : 0).run();
  }
  return new Response(null, { status: 204, headers: responseHeaders });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/stats') return await owner(request, url, env);
      if (url.pathname === '/api/feedback') return await feedback(request, url, env);
      return hidden();
    } catch {
      return new Response(null, { status: 503, headers });
    }
  },
};
