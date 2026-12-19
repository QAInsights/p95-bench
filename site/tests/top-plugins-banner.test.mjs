import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const banner = await readFile(path.join(root, 'src/components/TopPluginsBanner.astro'), 'utf8');

async function astroPages(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await astroPages(fullPath));
    if (entry.isFile() && entry.name.endsWith('.astro')) files.push(fullPath);
  }
  return files;
}

test('Top 10 JMeter Plugins banner links to the ranking page with p95 attribution', () => {
  assert.match(banner, /https:\/\/plugins\.jmeter\.ai\/top-jmeter-plugins-2026\/\?utm_source=p95\.qainsights\.com&utm_medium=banner&utm_campaign=top-plugins-2026/);
});

test('Top 10 JMeter Plugins banner is dismissible, persistent, and accessible', () => {
  assert.match(banner, /aria-label="Dismiss announcement"/);
  assert.match(banner, /jmai-banner-top-plugins-2026/);
  assert.match(banner, /2027-02-01T00:00:00Z/);
  assert.match(banner, /role="region" aria-label="Announcement"/);
});

test('every rendered Astro page includes the announcement banner before the site header', async () => {
  const pages = await astroPages(path.join(root, 'src/pages'));
  assert.ok(pages.length >= 9, 'expected all static and dynamic Astro pages to be checked');
  for (const page of pages) {
    const source = await readFile(page, 'utf8');
    assert.match(source, /<body>\s*<TopPluginsBanner \/>\s*<header class="top">/, `${path.relative(root, page)} does not render the banner before the header`);
  }
});
