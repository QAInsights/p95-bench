import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const siteDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const distDir = join(siteDir, 'dist');

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function chromeExecutable() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  try {
    return execFileSync('which', ['google-chrome'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

async function serveStatic() {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      let file = normalize(join(distDir, pathname === '/' ? 'index.html' : pathname));
      if (!file.startsWith(distDir)) throw new Error('outside dist');
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': contentTypes[extname(file)] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end('not found');
    }
  });
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  return server;
}

const executablePath = chromeExecutable();
let server;
let browser;
let baseUrl;

before(async () => {
  if (!executablePath) return;
  execFileSync('npm', ['run', 'build'], { cwd: siteDir, stdio: 'pipe' });
  server = await serveStatic();
  browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
});

after(async () => {
  await browser?.close();
  if (server) await new Promise(resolveClose => server.close(resolveClose));
});

const canvasImage = page => page.locator('#tail canvas').evaluate(canvas => canvas.toDataURL());

async function stableCanvasImage(page) {
  let previous = await canvasImage(page);
  let stableReads = 0;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await page.waitForTimeout(40);
    const current = await canvasImage(page);
    stableReads = current === previous ? stableReads + 1 : 0;
    if (stableReads === 2) return current;
    previous = current;
  }
  throw new Error('Canvas did not stabilize');
}

async function waitForCanvasChange(page, previous) {
  await page.waitForFunction(
    beforeImage => document.querySelector('#tail canvas').toDataURL() !== beforeImage,
    previous,
    { timeout: 1500 },
  );
  return canvasImage(page);
}

async function waitForCanvasPlayback(page, previous) {
  const firstChange = await waitForCanvasChange(page, previous);
  return waitForCanvasChange(page, firstChange);
}

const disableAnimationFrames = page => page.addInitScript(() => {
  window.requestAnimationFrame = () => 0;
  window.cancelAnimationFrame = () => {};
});

async function controlledHeroImage(url) {
  const page = await browser.newPage();
  await disableAnimationFrames(page);
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const image = await canvasImage(page);
  await page.close();
  return image;
}

test('the score chart fits a phone while rankings scroll inside the table', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  t.after(() => page.close());
  await page.goto(baseUrl);
  const widths = await page.evaluate(async () => {
    await document.fonts.ready;
    const wrapper = document.querySelector('#rankings .table-wrap');
    return {
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth,
      table: wrapper.scrollWidth,
      wrapper: wrapper.clientWidth,
    };
  });
  assert.equal(widths.page, widths.viewport);
  assert.ok(widths.table > widths.wrapper);
});

test('feedback is one shared toggle across data sections and leaderboards', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(4000);
  const votes = [];
  await page.route('**/api/feedback', route => {
    votes.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await page.goto(baseUrl);
  assert.equal(await page.locator('.section-head [data-vote]').count(), 14);
  const up = page.locator('#score [data-vote="up"]');
  await up.hover();
  await up.locator('.tip').waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await up.locator('.tip').isHidden());
  await up.click();
  await page.getByText('Realistic tasks', { exact: true }).click();
  await page.getByText('Feedback saved').waitFor();
  assert.equal(votes.length, 2);
  assert.equal(votes[0].section, 'score');
  assert.equal(votes[1].reason, 'Realistic tasks');
  assert.equal(await page.locator('[data-vote="up"][aria-pressed="true"]').count(), 8);
  await page.goto(baseUrl + 'tools/k6/');
  await page.locator('[data-vote="up"][aria-pressed="true"]').waitFor();
  const down = page.locator('[data-vote="down"]');
  await down.focus();
  await down.locator('.tip').waitFor();
  await page.keyboard.press('Enter');
  await page.getByText('Missing models', { exact: true }).waitFor();
  assert.deepEqual(votes[2], { id: votes[0].id, board: 'k6', section: 'rankings', vote: 'down', reason: null, model: null });
  await down.click();
  await page.getByText('Vote removed').waitFor();
  assert.deepEqual(votes[3], { id: votes[0].id, vote: null });
  await down.click();
  await page.getByText('Missing models', { exact: true }).waitFor();
  await page.evaluate(() => localStorage.clear());
  await down.click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('p95-feedback'))?.vote === 'down');
  assert.notEqual(votes[5].id, votes[0].id);
  assert.equal(votes[5].vote, 'down');
});

test('Missing models opens the request form and saves a model in the compact receipt', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');
  const page = await browser.newPage({ viewport: { width: 1160, height: 760 } });
  t.after(() => page.close());
  page.setDefaultTimeout(4000);
  const votes = [];
  await page.route('**/api/feedback', route => {
    votes.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await page.goto(baseUrl);
  const thumb = page.locator('[data-feedback="leaders"] [data-vote="down"]');
  await thumb.click();
  const before = await thumb.boundingBox();
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const panel = page.locator('.vote-panel');
  await panel.getByRole('button', { name: 'Missing models' }).click();
  const input = panel.locator('#feedback-model');
  await input.waitFor({ state: 'visible' });
  assert.equal(await input.evaluate(el => el === document.activeElement), true);
  const bounds = await page.evaluate(() => {
    const panel = document.querySelector('.vote-panel').getBoundingClientRect();
    const close = document.querySelector('.vote-panel .close').getBoundingClientRect();
    const input = document.querySelector('#feedback-model').getBoundingClientRect();
    return {
      height: window.innerHeight,
      panel: { top: panel.top, bottom: panel.bottom },
      close: { top: close.top, bottom: close.bottom },
      input: { top: input.top, bottom: input.bottom },
      scrollTop: document.querySelector('.vote-panel').scrollTop,
    };
  });
  assert.equal(bounds.scrollTop, 0);
  assert.ok(bounds.close.top >= 0 && bounds.close.bottom <= bounds.height);
  assert.ok(bounds.close.top >= bounds.panel.top && bounds.close.bottom <= bounds.panel.bottom);
  assert.ok(bounds.input.top >= 0 && bounds.input.bottom <= bounds.height);
  assert.ok(bounds.input.top >= bounds.panel.top && bounds.input.bottom <= bounds.panel.bottom);
  await input.fill('Example Model');
  await input.press('Enter');
  await page.waitForFunction(() => document.querySelector('.caption span')?.textContent === 'Requested Example Model');
  assert.equal(votes.at(-1).model, 'Example Model');
  assert.equal(votes.at(-1).reason, 'Missing models');
  const after = await thumb.boundingBox();
  const scrollAfter = await page.evaluate(() => window.scrollY);
  assert.equal(after.x, before.x);
  assert.equal(after.width, before.width);
  assert.equal(after.height, before.height);
  assert.ok(Math.abs(before.y - after.y - (scrollAfter - scrollBefore)) < 1);
  const edit = panel.getByRole('button', { name: 'Edit', exact: true });
  await edit.waitFor({ state: 'visible' });
  await edit.click();
  const toggle = panel.locator('.request-toggle');
  await toggle.waitFor({ state: 'visible' });
  assert.equal(await toggle.locator('.label').textContent(), 'Requested Example Model');
  assert.equal(await toggle.locator('.go').textContent(), 'Change');
});

test('request toggle opens for an existing vote and model survives a vote change', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(4000);
  const votes = [];
  await page.route('**/api/feedback', route => {
    votes.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await page.goto(baseUrl);
  await page.locator('#score [data-vote="up"]').click();
  const panel = page.locator('.vote-panel');
  await panel.getByRole('button', { name: 'Suggest a model to benchmark Optional' }).click();
  const input = panel.locator('#feedback-model');
  await input.fill('Example Model');
  await input.press('Enter');
  await page.waitForFunction(() => document.querySelector('.caption span')?.textContent === 'Requested Example Model');
  await panel.getByRole('button', { name: 'Edit', exact: true }).waitFor({ state: 'visible' });
  await page.locator('#score [data-vote="down"]').click();
  await page.getByText('Feedback saved').waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('p95-feedback'))?.vote === 'down');
  assert.equal(votes.at(-1).vote, 'down');
  assert.equal(votes.at(-1).model, 'Example Model');
});

test('dismissing the feedback panel preserves the saved vote and reason', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  t.after(() => page.close());
  page.setDefaultTimeout(4000);
  const votes = [];
  await page.route('**/api/feedback', route => {
    votes.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await page.goto(baseUrl);
  const up = page.locator('#score [data-vote="up"]');
  const panel = page.locator('.vote-panel');
  const close = page.getByRole('button', { name: 'Dismiss feedback' });
  await up.click();
  await panel.getByText('Realistic tasks', { exact: true }).waitFor();
  const timing = () => panel.evaluate(el => el.getAnimations().find(a => a.id === 'dismiss-feedback').effect.getTiming());
  assert.equal((await timing()).delay, 8000);
  await close.click();
  await panel.waitFor({ state: 'detached' });
  assert.equal(await up.getAttribute('aria-pressed'), 'true');
  assert.equal(votes.length, 1);

  const down = page.locator('#score [data-vote="down"]');
  await down.click();
  await panel.getByRole('button', { name: 'Unclear scores' }).click();
  await panel.getByText('Feedback saved').waitFor();
  const expanded = await panel.boundingBox();
  await panel.getByRole('button', { name: 'Edit', exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('.vote-panel').offsetHeight < 100);
  assert.ok((await panel.boundingBox()).height < expanded.height / 2);
  assert.equal(await panel.getByRole('button').count(), 2);
  assert.equal((await timing()).delay, 3000);
  assert.ok((await timing()).duration > 0);
  await panel.evaluate(el => el.getAnimations().find(a => a.id === 'dismiss-feedback').finish());
  await panel.waitFor({ state: 'detached' });
  assert.equal(await down.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('p95-feedback')).reason), 'Scoring is unclear');
  assert.equal(votes.length, 3);

  await page.getByRole('button', { name: 'Edit feedback reason' }).click();
  const selected = panel.getByRole('button', { name: 'Unclear scores' });
  assert.equal(await selected.getAttribute('aria-pressed'), 'true');
  assert.equal(votes.length, 3);
  await selected.click();
  await panel.getByText('Vote saved').waitFor();
  assert.deepEqual(votes[3], { ...votes[2], reason: null });
  await close.click();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await down.click();
  await panel.getByText('Vote removed').waitFor();
  assert.equal((await timing()).duration, 0);
  await page.keyboard.press('Tab');
  assert.ok(await close.evaluate(el => el === document.activeElement));
  assert.equal(await panel.evaluate(el => el.getAnimations()[0].playState), 'paused');
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  assert.ok(await down.evaluate(el => el === document.activeElement));
});

test('feedback floats beside the thumbs without moving results on narrow touchscreens', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce',
  });
  t.after(() => page.close());
  page.setDefaultTimeout(4000);
  await page.route('**/api/feedback', route => route.fulfill({ status: 204 }));
  await page.goto(baseUrl);
  await page.evaluate(() => document.fonts.ready);
  const panel = page.locator('.vote-panel');
  for (const [index, group] of (await page.locator('[data-feedback]').all()).entries()) {
    const thumb = group.locator(index % 2 ? '[data-vote="down"]' : '[data-vote="up"]');
    await thumb.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const before = await thumb.boundingBox();
    await thumb.tap();
    await panel.getByText('Vote saved').waitFor();
    assert.deepEqual(await thumb.boundingBox(), before);
    const bounds = await panel.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320);
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 568);
    assert.equal(await panel.getByRole('group', { name: 'Optional reason' }).getByRole('button').count(), 4);
    await panel.locator('.request-toggle').click();
    const input = panel.locator('#feedback-model');
    await input.waitFor({ state: 'visible' });
    const requestLayout = await page.evaluate(() => {
      const panelBounds = document.querySelector('.vote-panel').getBoundingClientRect();
      const inputBounds = document.querySelector('#feedback-model').getBoundingClientRect();
      return {
        viewport: document.documentElement.clientWidth,
        page: document.documentElement.scrollWidth,
        panel: { left: panelBounds.left, right: panelBounds.right, top: panelBounds.top, bottom: panelBounds.bottom },
        inputHeight: inputBounds.height,
      };
    });
    assert.equal(requestLayout.page, requestLayout.viewport);
    assert.ok(requestLayout.panel.left >= 0 && requestLayout.panel.right <= 320);
    assert.ok(requestLayout.panel.top >= 0 && requestLayout.panel.bottom <= 568);
    assert.ok(requestLayout.inputHeight >= 44);
    await page.touchscreen.tap(5, 5);
    await panel.waitFor({ state: 'detached' });
    assert.equal(await thumb.getAttribute('aria-pressed'), 'true');
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
});

test('editing a saved bottom-row reason keeps keyboard focus visible in a short viewport', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');
  const page = await browser.newPage({ viewport: { width: 740, height: 320 } });
  t.after(() => page.close());
  page.setDefaultTimeout(4000);
  await page.route('**/api/feedback', route => route.fulfill({ status: 204 }));
  await page.goto(baseUrl);
  await page.evaluate(() => document.fonts.ready);
  const up = page.locator('#score [data-vote="up"]');
  await up.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await up.click();
  const card = page.getByRole('button', { name: 'Realistic tasks' });
  await card.click();
  const edit = page.getByRole('button', { name: 'Edit', exact: true });
  await edit.press('Enter');
  const checkFocus = () => page.waitForFunction(() => {
    const selected = document.querySelector('.choices button:focus[aria-pressed="true"]');
    if (!selected) return false;
    const bounds = selected.getBoundingClientRect();
    const panel = selected.closest('.vote-panel').getBoundingClientRect();
    return bounds.top >= panel.top && bounds.bottom <= panel.bottom;
  });
  await checkFocus();
  await page.keyboard.press('Escape');
  await page.locator('.vote-panel').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Edit feedback reason' }).press('Enter');
  await checkFocus();
});

test('rankings sorting and filtering work in a browser', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');

  const page = await browser.newPage();
  await page.goto(baseUrl);
  const visibleModels = () => page.$$eval('#rankings-table tbody tr', rows =>
    rows.filter(row => !row.hidden).map(row => row.cells[1].textContent.trim()));

  const totalRows = (await visibleModels()).length;

  await page.click('#rankings-table thead th:nth-child(8) button');
  assert.equal(await page.getAttribute('#rankings-table thead th:nth-child(8)', 'aria-sort'), 'ascending');
  assert.match((await visibleModels())[0], /^Muse Ember 1\.1/);

  await page.click('#rankings-table thead th:nth-child(5) button');
  assert.match((await visibleModels())[0], /^Inkling 2 Mini/);
  await page.click('#rankings-table thead th:nth-child(5) button');
  assert.equal(await page.getAttribute('#rankings-table thead th:nth-child(5)', 'aria-sort'), 'descending');
  assert.match((await visibleModels())[0], /^SubQ Savant 1\.5/);

  await page.fill('#model-filter', 'neon');
  assert.deepEqual(await visibleModels(), ['Gemini 4 Neon Google']);
  await page.fill('#model-filter', '');
  assert.equal((await visibleModels()).length, totalRows);
  await page.close();
});

test('hero pause freezes playback and play resumes it', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');

  const page = await browser.newPage();
  await page.goto(`${baseUrl}?t=500`);
  await page.waitForSelector('#tail .pause', { state: 'visible' });
  const first = await canvasImage(page);
  await waitForCanvasPlayback(page, first);

  await page.click('#tail .pause');
  assert.equal(await page.textContent('#tail .pause'), 'Play');
  const paused = await canvasImage(page);
  await page.waitForTimeout(180);
  assert.equal(await canvasImage(page), paused);

  await page.click('#tail .pause');
  assert.equal(await page.textContent('#tail .pause'), 'Pause');
  await waitForCanvasPlayback(page, paused);
  await page.close();
});

test('hero keeps controls and motion in sync with reduced-motion changes', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');

  const page = await browser.newPage();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(baseUrl);
  assert.equal(await page.locator('#tail .pause').isVisible(), false);
  const reduced = await canvasImage(page);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await page.locator('#tail .pause').isVisible(), true);
  await waitForCanvasPlayback(page, reduced);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.locator('#tail .pause').isVisible(), false);
  await page.waitForTimeout(80);
  const frozen = await canvasImage(page);
  await page.waitForTimeout(180);
  assert.equal(await canvasImage(page), frozen);
  await page.close();
});

test('hero does not wrap precise offsets at the scenario cycle', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');

  const firstCycle = await controlledHeroImage(`${baseUrl}?t=500`);
  const laterCycle = await controlledHeroImage(`${baseUrl}?t=20500`);
  assert.notEqual(laterCycle, firstCycle);
});

test('reduced motion preserves the requested playback offset', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');

  const control = await browser.newPage();
  await disableAnimationFrames(control);
  await control.goto(`${baseUrl}?t=500`);
  await control.evaluate(() => document.fonts.ready.then(() => undefined));
  const expected = await stableCanvasImage(control);
  await control.close();

  const page = await browser.newPage();
  await disableAnimationFrames(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${baseUrl}?t=500`);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  assert.notEqual(await stableCanvasImage(page), expected);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await stableCanvasImage(page), expected);
  await page.close();
});

test('explicit still mode hides the inert pause control', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');

  const page = await browser.newPage();
  await page.goto(`${baseUrl}?still=1`);
  await page.waitForSelector('#tail canvas');
  assert.equal(await page.locator('#tail .pause').isVisible(), false);
  await page.close();
});

test('oversized time offsets still animate', async t => {
  if (!executablePath) return t.skip('Chrome is unavailable');

  const page = await browser.newPage();
  await page.goto(`${baseUrl}?t=1e18`);
  await page.waitForSelector('#tail canvas');
  const first = await canvasImage(page);
  await waitForCanvasPlayback(page, first);
  await page.close();
});
