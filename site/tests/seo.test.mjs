import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { canonicalUrl, SITE_URL } from '../src/lib/seo.mjs';

test('canonicalUrl normalizes page paths with trailing slash and preserves file extensions', () => {
  assert.equal(canonicalUrl('/'), `${SITE_URL}/`);
  assert.equal(canonicalUrl('/tasks'), `${SITE_URL}/tasks/`);
  assert.equal(canonicalUrl('/tasks/'), `${SITE_URL}/tasks/`);
  assert.equal(canonicalUrl('models/gemini-4-neon'), `${SITE_URL}/models/gemini-4-neon/`);
  assert.equal(canonicalUrl('/tools/jmeter'), `${SITE_URL}/tools/jmeter/`);
  assert.equal(canonicalUrl('/sitemap.xml'), `${SITE_URL}/sitemap.xml`);
  assert.equal(canonicalUrl('/rss.xml'), `${SITE_URL}/rss.xml`);
  assert.equal(canonicalUrl('/llms.txt'), `${SITE_URL}/llms.txt`);
});

test('robots.txt disallows Cloudflare /cdn-cgi/ endpoints for all user agents', async () => {
  const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
  const blocks = robots.split(/\r?\n\r?\n/).filter(block => block.includes('User-agent:'));
  assert.ok(blocks.length >= 5, 'expected default and AI crawler blocks');
  for (const block of blocks) {
    assert.match(block, /^Disallow:\s*\/cdn-cgi\/$/m, `missing Disallow: /cdn-cgi/ in:\n${block}`);
  }
});

test('model page uses trailing-slash canonical and rel="nofollow" on parameterized home links', async () => {
  const modelPage = await readFile(new URL('../src/pages/models/[slug].astro', import.meta.url), 'utf8');
  assert.match(modelPage, /canonicalUrl\(`\/models\/\$\{slug\}\/`\)/);
  assert.match(modelPage, /path=\{`\/models\/\$\{slug\}\/`\}/);
  const queryLinks = modelPage.match(/<a\s+[^>]*href=\{`\/\?model=\$\{slug\}#tradeoffs`\}[^>]*>/g) ?? [];
  assert.equal(queryLinks.length, 2);
  for (const link of queryLinks) {
    assert.match(link, /rel="nofollow"/);
  }
});
