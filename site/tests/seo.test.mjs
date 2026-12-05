import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { canonicalUrl, homeJsonLd, REPO_URL, SITE_URL } from '../src/lib/seo.mjs';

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

test('robots.txt explicitly allows major AI agent user-agents', async () => {
  const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
  for (const agent of ['ChatGPT-User', 'OAI-SearchBot', 'Claude-User', 'PerplexityBot', 'ClaudeBot', 'Google-Extended']) {
    const escaped = agent.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(robots, new RegExp(`User-agent:\\s*${escaped}\\r?\\nAllow:\\s*/\\r?\\nDisallow:\\s*/cdn-cgi/`), `missing allow block for ${agent}`);
  }
});

test('homeJsonLd includes Organization and free SoftwareApplication with offers, author, and sameAs', () => {
  const ld = homeJsonLd({
    models: [{ name: 'Model A', providerLabel: 'Acme', score: 91.2, cost: 1.25 }],
    taskTotal: 104,
    scenarioCount: 26,
    runDate: '2026-11-20T00:00:00Z',
  });
  const graph = ld['@graph'];
  assert.ok(Array.isArray(graph));

  const org = graph.find(node => node['@type'] === 'Organization');
  assert.ok(org, 'expected Organization node');
  assert.equal(org.name, 'QAInsights');
  assert.ok(Array.isArray(org.sameAs) && org.sameAs.includes(REPO_URL));
  assert.equal(org.contactPoint['@type'], 'ContactPoint');
  assert.equal(org.contactPoint.email, 'contact@qainsights.com');
  assert.equal(org.contactPoint.contactType, 'technical support');
  assert.equal(org.contactPoint.url, `${SITE_URL}/contact/`);
  assert.equal(org.address['@type'], 'PostalAddress');
  assert.equal(org.address.addressCountry, 'US');

  const app = graph.find(node => node['@type'] === 'SoftwareApplication');
  assert.ok(app, 'expected SoftwareApplication node');
  assert.equal(app.name, 'P95 Bench');
  assert.equal(app.url, `${SITE_URL}/`);
  assert.equal(app.isAccessibleForFree, true);
  assert.deepEqual(app.author, { '@id': org['@id'] });
  assert.ok(Array.isArray(app.sameAs) && app.sameAs.includes(REPO_URL));
  assert.equal(app.offers['@type'], 'Offer');
  assert.equal(app.offers.price, '0');
  assert.equal(app.offers.priceCurrency, 'USD');
});
