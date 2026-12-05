import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker, { markdownAssetPath, parseAcceptQuality, prefersMarkdown } from '../public/_worker.js';

const SITE_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST_DIR = join(SITE_DIR, 'dist');

before(async () => {
  try {
    await access(join(DIST_DIR, '404.html'));
    await access(join(DIST_DIR, 'developers.md'));
  } catch {
    execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
      cwd: SITE_DIR,
      stdio: 'pipe',
    });
  }
});

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

function createDistEnv() {
  return {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        let pathname = decodeURIComponent(url.pathname);
        if (pathname.endsWith('/')) pathname += 'index.html';
        else if (!extname(pathname)) pathname += '/index.html';
        const filePath = join(DIST_DIR, pathname.replace(/^\/+/, ''));
        try {
          const content = await readFile(filePath);
          const contentType = MIME_BY_EXT[extname(filePath).toLowerCase()] || 'application/octet-stream';
          return new Response(request.method === 'HEAD' ? null : content, {
            status: 200,
            headers: { 'Content-Type': contentType },
          });
        } catch {
          try {
            const notFoundHtml = await readFile(join(DIST_DIR, '404.html'));
            return new Response(request.method === 'HEAD' ? null : notFoundHtml, {
              status: 404,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            });
          } catch {
            return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
          }
        }
      },
    },
  };
}

function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function headingLevels(html) {
  return [...html.matchAll(/<h([1-6])\b/gi)].map(m => Number(m[1]));
}

test('prefersMarkdown respects RFC 9110 media-type quality factors', () => {
  assert.equal(prefersMarkdown('text/markdown'), true);
  assert.equal(prefersMarkdown('text/markdown, text/html;q=0.9'), true);
  assert.equal(prefersMarkdown('text/html;q=0.9, text/markdown;q=1.0'), true);
  assert.equal(prefersMarkdown('text/markdown, text/html'), true);
  assert.equal(prefersMarkdown('text/html, text/markdown'), false);
  assert.equal(prefersMarkdown('text/html, text/markdown;q=0.5'), false);
  assert.equal(prefersMarkdown('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'), false);
  assert.equal(prefersMarkdown('*/*'), false);
  assert.equal(prefersMarkdown('text/markdown;q=0'), false);
  assert.equal(prefersMarkdown(''), false);
  assert.equal(parseAcceptQuality('text/markdown; charset=utf-8; q=0.8', 'text/markdown').q, 0.8);
});

test('markdownAssetPath maps HTML routes to .md files and ignores static assets', () => {
  assert.equal(markdownAssetPath('/'), '/index.md');
  assert.equal(markdownAssetPath('/index.html'), '/index.md');
  assert.equal(markdownAssetPath('/tasks'), '/tasks.md');
  assert.equal(markdownAssetPath('/tasks/'), '/tasks.md');
  assert.equal(markdownAssetPath('/tools/k6/'), '/tools/k6.md');
  assert.equal(markdownAssetPath('/models/gpt-6-1-terra/'), '/models/gpt-6-1-terra.md');
  assert.equal(markdownAssetPath('/llms.txt'), null);
  assert.equal(markdownAssetPath('/robots.txt'), null);
  assert.equal(markdownAssetPath('/sitemap.xml'), null);
  assert.equal(markdownAssetPath('/index.md'), null);
});

test('Cloudflare Pages worker negotiates text/markdown and text/html with Vary: Accept on built dist', async () => {
  const env = createDistEnv();
  const routes = ['/', '/tasks/', '/developers/', '/about/', '/contact/', '/privacy/', '/tools/k6/', '/models/gpt-6-1-terra/'];

  for (const route of routes) {
    const mdRes = await worker.fetch(new Request(`https://p95.qainsights.com${route}`, {
      headers: { Accept: 'text/markdown' },
    }), env);
    assert.equal(mdRes.status, 200, `expected 200 for markdown ${route}`);
    assert.match(mdRes.headers.get('Content-Type') || '', /^text\/markdown\b/i);
    assert.match(mdRes.headers.get('Vary') || '', /\bAccept\b/i);
    const mdBody = await mdRes.text();
    assert.ok(mdBody.startsWith('# '), `expected Markdown heading for ${route}`);
    assert.ok(mdBody.length > 300, `expected substantial Markdown body for ${route}`);

    const htmlRes = await worker.fetch(new Request(`https://p95.qainsights.com${route}`, {
      headers: { Accept: 'text/html' },
    }), env);
    assert.equal(htmlRes.status, 200, `expected 200 for html ${route}`);
    assert.match(htmlRes.headers.get('Content-Type') || '', /^text\/html\b/i);
    assert.match(htmlRes.headers.get('Vary') || '', /\bAccept\b/i);
    const htmlBody = await htmlRes.text();
    assert.match(htmlBody, /<!doctype html>/i);
  }

  const headRes = await worker.fetch(new Request('https://p95.qainsights.com/', {
    method: 'HEAD',
    headers: { Accept: 'text/markdown' },
  }), env);
  assert.equal(headRes.status, 200);
  assert.match(headRes.headers.get('Content-Type') || '', /^text\/markdown\b/i);
  assert.match(headRes.headers.get('Vary') || '', /\bAccept\b/i);
  assert.equal(await headRes.text(), '');

  const llmsRes = await worker.fetch(new Request('https://p95.qainsights.com/llms.txt', {
    headers: { Accept: 'text/markdown' },
  }), env);
  assert.equal(llmsRes.status, 200);
  assert.match(await llmsRes.text(), /Free & Self-Serve Access/);
});

test('Cloudflare Pages worker returns real HTTP 404 with Markdown or HTML body for unknown paths', async () => {
  const env = createDistEnv();

  const md404 = await worker.fetch(new Request('https://p95.qainsights.com/some-path-that-does-not-exist', {
    headers: { Accept: 'text/markdown' },
  }), env);
  assert.equal(md404.status, 404);
  assert.match(md404.headers.get('Content-Type') || '', /^text\/markdown\b/i);
  assert.match(md404.headers.get('Vary') || '', /\bAccept\b/i);
  const mdBody = await md404.text();
  assert.ok(mdBody.length >= 20);
  assert.match(mdBody, /# 404 Not Found/);
  assert.match(mdBody, /llms\.txt/);
  assert.match(mdBody, /sitemap\.xml/);

  const head404 = await worker.fetch(new Request('https://p95.qainsights.com/some-path-that-does-not-exist', {
    method: 'HEAD',
    headers: { Accept: 'text/markdown' },
  }), env);
  assert.equal(head404.status, 404);
  assert.match(head404.headers.get('Content-Type') || '', /^text\/markdown\b/i);
  assert.equal(await head404.text(), '');

  const html404 = await worker.fetch(new Request('https://p95.qainsights.com/some-path-that-does-not-exist', {
    headers: { Accept: 'text/html' },
  }), env);
  assert.equal(html404.status, 404);
  assert.match(html404.headers.get('Content-Type') || '', /^text\/html\b/i);
  assert.match(html404.headers.get('Vary') || '', /\bAccept\b/i);
  assert.match(await html404.text(), /404 Page not found|<title>404 Not Found/i);
});

test('built raw HTML pages have >=500 chars visible text, single H1, sequential headings, and homepage JSON-LD', async () => {
  const pages = [
    'index.html',
    'tasks/index.html',
    'developers/index.html',
    'about/index.html',
    'contact/index.html',
    'privacy/index.html',
    'tools/k6/index.html',
    'models/gpt-6-1-terra/index.html',
  ];

  for (const rel of pages) {
    const html = await readFile(join(DIST_DIR, rel), 'utf8');
    const text = visibleText(html);
    assert.ok(text.length >= 500, `expected >= 500 visible chars in ${rel}, got ${text.length}`);

    const levels = headingLevels(html);
    assert.equal(levels.filter(l => l === 1).length, 1, `expected exactly one H1 in ${rel}`);
    assert.equal(levels[0], 1, `expected first heading to be H1 in ${rel}`);
    for (let i = 1; i < levels.length; i++) {
      assert.ok(levels[i] <= levels[i - 1] + 1, `heading level skipped from h${levels[i - 1]} to h${levels[i]} in ${rel}`);
    }
  }

  const homeHtml = await readFile(join(DIST_DIR, 'index.html'), 'utf8');
  assert.match(homeHtml, /<link rel="alternate" type="text\/markdown"/);
  const ldMatch = homeHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'expected JSON-LD script in built homepage');
  const ld = JSON.parse(ldMatch[1]);
  const types = new Set(ld['@graph'].map(n => n['@type']));
  for (const expectedType of ['Organization', 'WebSite', 'SoftwareApplication', 'Dataset', 'ItemList', 'FAQPage']) {
    assert.ok(types.has(expectedType), `expected ${expectedType} in homepage JSON-LD`);
  }

  const sitemap = await readFile(join(DIST_DIR, 'sitemap.xml'), 'utf8');
  for (const route of ['/developers/', '/about/', '/contact/', '/privacy/']) {
    assert.ok(sitemap.includes(`https://p95.qainsights.com${route}`), `expected ${route} in sitemap.xml`);
  }
});
