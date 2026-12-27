import assert from 'node:assert/strict';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from '../../feedback-worker/index.mjs';

const origin = 'https://p95.qainsights.com';
const sample = { id: crypto.randomUUID(), vote: 'up', section: 'score', board: 'overall', reason: null };

function fixture(t) {
  // Exercise the Worker SQL with SQLite using D1's statement interface.
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../feedback-worker/migration.sql', import.meta.url), 'utf8'));
  t.after(() => db.close());
  // Workers provides timingSafeEqual on SubtleCrypto. Node exports it separately.
  crypto.subtle.timingSafeEqual = timingSafeEqual;
  t.after(() => { delete crypto.subtle.timingSafeEqual; });
  const env = {
    OWNER_TOKEN: crypto.randomUUID(),
    VOTE_LIMIT: { limit: async () => ({ success: true }) },
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        return { bind: (...args) => ({
          run: () => stmt.run(...args),
          all: () => ({ results: stmt.all(...args) }),
        }) };
      },
    },
  };
  const get = (path, cookie = '') => worker.fetch(new Request(origin + path, { headers: { cookie } }), env);
  const send = (data, from = origin) => {
    const body = JSON.stringify(data);
    return worker.fetch(new Request(origin + '/api/feedback', {
      method: 'POST',
      body,
      headers: { Origin: from, 'Content-Length': Buffer.byteLength(body), 'Content-Type': 'application/json' },
    }), env);
  };
  const login = () => get('/stats?token=' + env.OWNER_TOKEN);
  return { db, env, get, send, login };
}

test('owner login redirects, hides credentials and only accepts signed sessions', async t => {
  const { env, get, login } = fixture(t);
  for (const path of ['/stats', '/stats/', '/stats/data', '/api/feedback', '/stats?token=' + crypto.randomUUID()]) {
    assert.equal((await get(path)).status, 404);
  }
  const response = await login();
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/stats');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const cookie = response.headers.get('set-cookie');
  assert.ok(!cookie.includes(env.OWNER_TOKEN));
  assert.match(cookie, /Secure; HttpOnly; SameSite=Lax/);
  const session = cookie.split(';')[0];
  const page = await get('/stats', session);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('cache-control'), /no-store/);
  assert.match(await page.text(), /No votes yet/);
  assert.equal((await get('/stats', session.replace(/\d{10}/, '9999999999'))).status, 404);
  assert.equal((await get('/stats', session.replace(/\d{10}/, '1000000000'))).status, 404);
  env.OWNER_TOKEN = crypto.randomUUID();
  assert.equal((await get('/stats', session)).status, 404);
  delete env.OWNER_TOKEN;
  assert.equal((await get('/stats?token=undefined')).status, 404);
});

test('votes update across sections, retain one optional reason and undo by deleting the row', async t => {
  const { db, send, login, get } = fixture(t);
  const rows = () => db.prepare('SELECT * FROM feedback').all();
  assert.equal((await send(sample)).status, 204);
  assert.equal((await send({ ...sample, reason: 'Realistic tasks' })).status, 204);
  assert.equal(rows()[0].reason, 'Realistic tasks');
  assert.notEqual(rows()[0].voter, sample.id);
  const change = { ...sample, section: 'rankings', board: 'k6', vote: 'down' };
  await send(change);
  await send(change);
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].reason, null);
  assert.equal(rows()[0].section, 'rankings');
  await send({ ...sample, id: crypto.randomUUID() });
  const session = (await login()).headers.get('set-cookie').split(';')[0];
  const stats = async query => (await get('/stats?' + query, session)).text();
  const html = await stats('days=7');
  assert.match(html, />50%<\/strong>/);
  assert.equal(html.match(/role="img"/g).length, 7);
  assert.ok(!html.includes(rows()[0].voter));
  assert.match(await stats('board=k6'), />0%<\/strong>/);
  db.exec("UPDATE feedback SET day = date('now', '-7 day') WHERE vote = 'down'");
  assert.match(await stats('days=7'), />100%<\/strong>/);
  assert.match(await stats('days=30'), />50%<\/strong>/);
  assert.equal((await send({ id: sample.id, vote: null })).status, 204);
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].vote, 'up');
});

test('model requests normalize, update with reasons, clear and delete with an undone vote', async t => {
  const { db, send } = fixture(t);
  const rows = () => db.prepare('SELECT * FROM feedback').all();
  assert.equal((await send({ ...sample, model: '  Example   Model  ' })).status, 204);
  assert.equal(rows()[0].model, 'Example Model');
  assert.equal((await send({ ...sample, reason: 'Realistic tasks', model: ' Example Model ' })).status, 204);
  assert.equal(rows()[0].reason, 'Realistic tasks');
  assert.equal(rows()[0].model, 'Example Model');
  assert.equal((await send({ ...sample, vote: 'down' })).status, 204);
  assert.equal(rows()[0].vote, 'down');
  assert.equal(rows()[0].model, 'Example Model');
  assert.equal((await send({ ...sample, vote: 'down', model: null, reason: null })).status, 204);
  assert.equal(rows()[0].model, null);
  assert.equal((await send({ ...sample, vote: 'down', model: 'Example Model' })).status, 204);
  assert.equal((await send({ id: sample.id, vote: null })).status, 204);
  assert.equal(rows().length, 0);
});

test('dashboard groups, filters and safely escapes requested models', async t => {
  const { db, send, login, get } = fixture(t);
  const session = (await login()).headers.get('set-cookie').split(';')[0];
  const stats = async query => (await get('/stats?' + query, session)).text();
  assert.match(await stats('days=30'), /No model requests yet\./);

  assert.equal((await send({ ...sample, model: 'Example Model' })).status, 204);
  assert.equal((await send({
    ...sample,
    id: crypto.randomUUID(),
    vote: 'down',
    section: 'rankings',
    board: 'k6',
    model: 'example model',
  })).status, 204);
  assert.equal((await send({
    ...sample,
    id: crypto.randomUUID(),
    model: '<script>alert(1)</script>',
  })).status, 204);

  const html = await stats('days=30');
  assert.match(html, /Requested models · 3 requests/);
  const requestSection = html.match(/<section class="wide"><h2>Requested models[\s\S]*?<\/section>/)[0];
  const requestRows = requestSection.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
  assert.equal((requestRows.match(/<tr>/g) ?? []).length, 2);
  assert.match(requestSection, /<th scope="row">(Example Model|example model)<\/th><td>2<\/td><td>1<\/td>/);
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

  const filtered = await stats('days=30&board=k6');
  assert.match(filtered, /Requested models · 1 requests/);
  assert.match(filtered, /<th scope="row">example model<\/th><td>1<\/td><td>1<\/td>/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM feedback').get().n, 3);
});

test('public submissions reject cross-origin, malformed, oversized and rate-limited votes', async t => {
  const { env, send, db } = fixture(t);
  assert.equal((await send(sample, 'https://example.com')).status, 404);
  for (const patch of [{ vote: 'yes' }, { id: 2 }, { section: 'constructor' }, { board: 'bad' },
    { reason: 'Missing models' }, { reason: 'x'.repeat(1024) },
    { model: 'x'.repeat(81) }, { model: 42 }, { model: 'bad\u0001model' }]) {
    assert.equal((await send({ ...sample, ...patch })).status, 400);
  }
  env.VOTE_LIMIT.limit = async () => ({ success: false });
  assert.equal((await send(sample)).status, 429);
  assert.equal(db.prepare('SELECT count(*) AS n FROM feedback').get().n, 0);
});

test('only the production Pages alias can submit cross-origin votes', async t => {
  const { env, send } = fixture(t);
  const pages = 'https://p95-bench.pages.dev';
  const preflight = from => worker.fetch(new Request(origin + '/api/feedback', {
    method: 'OPTIONS', headers: { Origin: from, 'Access-Control-Request-Method': 'POST' },
  }), env);
  assert.equal((await preflight('https://other.pages.dev')).status, 404);
  const allowed = await preflight(pages);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-methods'), 'POST');
  const response = await send(sample, pages);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), pages);
});
