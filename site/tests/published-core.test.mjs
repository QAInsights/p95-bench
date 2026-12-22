import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { buildData, loadTaskData } from '../scripts/build-data.mjs';
import { boardModels } from '../src/lib/board.mjs';

const data = JSON.parse(await readFile(new URL('../src/data/leaderboard-p95-core.json', import.meta.url)));
const runs = new URL('../../results/p95-core/', import.meta.url);
const budget = await readFile(new URL('../../packs/p95-core/efficiency-budgets.json', import.meta.url));
const budgetHash = createHash('sha256').update(budget).digest('hex');
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('Core regrades only fix-affected JMeter phases without inventing repairs', async () => {
  assert.match(data.publication_note, /beda2d5/);
  assert.match(data.publication_note, /only fix-affected/);
  for (const [directory, phases] of Object.entries({
    'claude-sonnet-5-5': 4, 'Qwen-Ambassador-Qwen4-Max': 0,
    'deepseek-v4-pro': 0,
  })) {
    const metadata = JSON.parse(await readFile(new URL(`${directory}/metadata.json`, runs)));
    const note = metadata.regraded.at(-1);
    assert.match(note.harness_commit, /^beda2d5/);
    assert.equal(note.grader, 'native_numeric_affected_phases');
    assert.equal(note.initial_attempts_scanned, 104);
    assert.equal(note.initial_attempts_regraded, phases);
    assert.equal(note.recorded_repairs_regraded, phases);
    const attempts = (await readFile(new URL(`${directory}/attempts.jsonl`, runs), 'utf8'))
      .trim().split('\n').map(JSON.parse);
    const affected = attempts.filter(attempt => attempt.offline_regrades?.length);
    assert.equal(affected.length, phases);
    assert.ok(affected.every(attempt => attempt.task_id.endsWith('-jmeter')
      && attempt.offline_regrades.at(-1).initial_regraded
      && attempt.offline_regrades.at(-1).recorded_repair_regraded));
  }
});

test('Core publishes complete public Sonnet, DeepSeek, Qwen and OpenAI runs with current provenance', async () => {
  assert.equal(data.pack_id, 'p95-core');
  assert.equal(data.pack_digest, 'f07f902e5bf1542afa91818eb962abbdb4873c8999983f17ff7a983a685fc9de');
  assert.equal(data.budget_file_sha256, budgetHash);
  assert.match(data.publication_note, /45066297860/);
  assert.match(data.publication_note, /final answer after the one allowed repair/);
  assert.doesNotMatch(JSON.stringify(data), /5a5d088256624100/);
  assert.deepEqual((await readdir(runs)).sort(), ['Qwen-Ambassador-Qwen4-Max', 'claude-haiku-5-5', 'claude-sonnet-5-5', 'deepseek-flash', 'deepseek-v4-pro', 'gemini-4-neon', 'gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'inkling-2-mini', 'inkling-2-small', 'mistral-5-flash', 'mistral-5-nano', 'muse-ember-1.1', 'subq-savant-1.4', 'subq-savant-1.5']);
  assert.deepEqual(data.models.map(model => model.model).sort(), ['Qwen-Ambassador/Qwen4-Max', 'claude-haiku-5-5', 'claude-sonnet-5-5', 'deepseek-flash', 'deepseek-v4-pro', 'gemini-4-neon', 'gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'mistral-5-flash', 'mistral-5-nano', 'muse-ember-1.1', 'subq-savant-1.4', 'subq-savant-1.5', 'thinkingmachines/Inkling-2-Mini', 'thinkingmachines/Inkling-2-Small']);
  const model = data.models.find(model => model.provider === 'anthropic');
  assert.equal(model.provider, 'anthropic');
  assert.equal(model.output_cap, 64000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.harness_commit === model.harness_commit));
  assert.match(model.cost_note, /list-price estimate/);
  assert.match(model.cost_note, /45066297860/);
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.cost, 19.925888);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 24);
  near(model.overall_score, 68.05146140886016);
  near(model.after_repair.overall_score, 84.54197789514849);
  near(model.overall_score, .95 * model.quality_score + .05 * model.efficiency_score);
  const displayed = boardModels(data).find(model => model.key === 'anthropic/claude-sonnet-5-5');
  assert.equal(displayed.score.toFixed(1), '84.5');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  assert.equal(displayed.score, model.after_repair.overall_score);
});

test('Core deepseek-v4-pro preserves matching manifest, public coverage, usage costs and after-repair display', async () => {
  const expected = {
    model: 'deepseek-v4-pro', first: 44.15576676321813, after: 48.24482914686975,
    cost: 14.505640776, repairs: 29,
  };
  const model = data.models.find(model => model.model === expected.model);
  assert.equal(model.provider, 'deepseek');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.output_cap, 64000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.match(data.publication_note, /45082823742/);
  assert.match(model.cost_note, /45082823742/);
  assert.ok(model.cost_note.includes(`${expected.repairs} repair responses`));
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.harness_commit === model.harness_commit));
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, expected.first);
  near(model.after_repair.overall_score, expected.after);
  near(model.cost, expected.cost);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, expected.repairs);
  const displayed = boardModels(data).find(model => model.key === `deepseek/${expected.model}`);
  assert.equal(displayed.score.toFixed(1), expected.after.toFixed(1));
  assert.equal(displayed.score, model.after_repair.overall_score);
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
});

test('Core deepseek-flash (DeepSeek-V4.1-Flash-1214) publishes complete streamed provenance and after-repair scoring', async () => {
  const model = data.models.find(model => model.model === 'deepseek-flash');
  assert.equal(model.provider, 'deepseek');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.harness_commit, '4d62a5dae944efdb1eff6eddf00eb4d37ae17cd9');
  assert.match(data.publication_note, /50213321500/);
  assert.match(model.cost_note, /50213321500/);
  assert.match(model.cost_note, /DeepSeek-V4\.1-Flash-1214/);
  assert.match(model.cost_note, /21 recorded repair responses/);
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.harness_commit === model.harness_commit
    && source.spend_cap_usd === null && source.run.startsWith('20261218T')));
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const rawAttempts = await readFile(new URL('deepseek-flash/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|DEEPSEEK_API_KEY/);
  const attempts = rawAttempts.trim().split('\n').map(JSON.parse);
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  assert.ok(attempts.every(attempt => attempt.price_per_million.input === .3
    && attempt.price_per_million.cached === .006 && attempt.price_per_million.output === 1.2));
  near(model.overall_score, 60.59508017842112);
  near(model.after_repair.overall_score, 71.84712990321202);
  near(model.cost, 6.378433536);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 21);
  const displayed = boardModels(data).find(model => model.key === 'deepseek/deepseek-flash');
  assert.equal(displayed.version, 'DeepSeek-V4.1-Flash-1214');
  assert.equal(displayed.score.toFixed(1), '71.8');
  assert.equal(displayed.score, model.after_repair.overall_score);
  assert.equal(displayed.weightType, 'open-weight');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, 1.9736358);
  near(displayed.toolCosts.k6, 1.3507107);
  near(displayed.toolCosts.locust, 1.393026516);
  near(displayed.toolCosts.gatling, 1.66106052);
});

test('Mistral 5 Flash Core publishes complete retry-merged provenance and cost accounting', async () => {
  const model = data.models.find(model => model.model === 'mistral-5-flash');
  assert.equal(model.provider, 'mistral');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.harness_commit, '7bb7f10ba566602c13497eb32c67cd9d7580a2bc');
  assert.match(data.publication_note, /50555199494/);
  assert.match(data.publication_note, /50576006572/);
  assert.match(model.cost_note, /35 recorded repair responses/);
  assert.match(model.cost_note, /Model is not available/);
  assert.equal(model.derived_from.length, 6);
  assert.ok(model.derived_from.every(source => source.harness_commit === model.harness_commit
    && source.spend_cap_usd === null));
  assert.ok(model.derived_from.some(source => source.run === '20261220T033238Z-5efae3fd'));
  assert.ok(model.derived_from.some(source => source.run === '20261220T033238Z-4b1a4c4e'));
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const rawAttempts = await readFile(new URL('mistral-5-flash/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|MISTRAL_API_KEY|reasoning_content|"type":\s*"thinking"/);
  const attempts = rawAttempts.trim().split('\n').map(JSON.parse);
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  assert.ok(attempts.every(attempt => attempt.price_per_million.input === .21
    && attempt.price_per_million.cached === .025 && attempt.price_per_million.output === .6));
  assert.ok(attempts.every(attempt => attempt.response.finish_reason !== 'length'
    && (attempt.repair?.response?.finish_reason ?? '') !== 'length'));
  near(model.overall_score, 49.4527424706122);
  near(model.after_repair.overall_score, 55.75470322137338);
  near(model.cost, 2.65431107);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 35);
  assert.equal(model.per_task_results.find(task => task.task_id === 'mx-r04-status-recovery-locust').passed, true);
  assert.equal(model.per_task_results.find(task => task.task_id === 'mx-w01-steady-starts-jmeter').passed, false);
  const displayed = boardModels(data).find(model => model.key === 'mistral/mistral-5-flash');
  assert.equal(displayed.score.toFixed(1), '55.8');
  assert.equal(displayed.score, model.after_repair.overall_score);
  assert.equal(displayed.weightType, 'open-weight');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, .89385581);
  near(displayed.toolCosts.k6, .44508482);
  near(displayed.toolCosts.locust, .56364624);
  near(displayed.toolCosts.gatling, .7517242);
});


test('Mistral 5 Nano Core publishes complete spending-limit retry provenance and cost accounting', async () => {
  const model = data.models.find(model => model.model === 'mistral-5-nano');
  assert.equal(model.provider, 'mistral');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.harness_commit, 'f9288302c022b132013e8914d9e5b757f872e7cf');
  assert.match(data.publication_note, /50582953935/);
  assert.match(data.publication_note, /50592853689/);
  assert.match(data.publication_note, /50591920909/);
  assert.match(model.cost_note, /52 recorded repair responses/);
  assert.match(model.cost_note, /monthly spending-limit HTTP 402/);
  assert.equal(model.derived_from.length, 8);
  assert.ok(model.derived_from.every(source => source.harness_commit === model.harness_commit
    && source.spend_cap_usd === null));
  assert.ok(model.derived_from.some(source => source.run === '20261220T045408Z-6bcaa24e'));
  assert.ok(model.derived_from.some(source => source.run === '20261220T064751Z-24566199'));
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const rawAttempts = await readFile(new URL('mistral-5-nano/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|MISTRAL_API_KEY|reasoning_content|"type":\s*"thinking"/);
  const attempts = rawAttempts.trim().split('\n').map(JSON.parse);
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  assert.ok(attempts.every(attempt => attempt.price_per_million.input === .105
    && attempt.price_per_million.cached === .0125 && attempt.price_per_million.output === .3));
  assert.ok(attempts.every(attempt => attempt.response.finish_reason !== 'length'
    && (attempt.repair?.response?.finish_reason ?? '') !== 'length'));
  near(model.overall_score, 37.55441780362689);
  near(model.after_repair.overall_score, 42.27375995143091);
  near(model.cost, 2.77371231);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 52);
  assert.equal(model.per_task_results.find(task => task.task_id === 'mx-w01-steady-starts-jmeter').passed, false);
  assert.equal(model.per_task_results.find(task => task.task_id === 'mx-w02-open-arrivals-k6').passed, false);
  const displayed = boardModels(data).find(model => model.key === 'mistral/mistral-5-nano');
  assert.equal(displayed.score.toFixed(1), '42.3');
  assert.equal(displayed.score, model.after_repair.overall_score);
  assert.equal(displayed.weightType, 'open-weight');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, .79120083);
  near(displayed.toolCosts.k6, .55267971);
  near(displayed.toolCosts.locust, .682820505);
  near(displayed.toolCosts.gatling, .747011265);
});

test('Qwen Core keeps public list pricing, complete coverage and after-repair scoring', async () => {
  const model = data.models.find(model => model.model === 'Qwen-Ambassador/Qwen4-Max');
  assert.equal(model.provider, 'qwen');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.output_cap, 64000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.harness_commit, '2d6e43f309d0ef51698fee94e503439cdb4b09a6');
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.spend_cap_usd === null && source.harness_commit === model.harness_commit));
  assert.match(model.cost_note, /ModelScope free tier/);
  assert.match(model.cost_note, /45113245263/);
  assert.match(data.publication_note, /Qwen ran uncapped/);
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, 69.41250924142483);
  near(model.after_repair.overall_score, 77.31725653059549);
  near(model.cost, 12.0328038);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 16);
  const displayed = boardModels(data).find(model => model.key === 'qwen/Qwen-Ambassador/Qwen4-Max');
  assert.equal(displayed.score.toFixed(1), '77.3');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, 4.8591948);
  near(displayed.toolCosts.k6, 1.7839137);
  near(displayed.toolCosts.locust, 1.7608776);
  near(displayed.toolCosts.gatling, 3.6288177);
});

test('OpenAI Core keeps high reasoning, complete coverage, output headroom and after-repair scoring', async () => {
  const model = data.models.find(model => model.model === 'gpt-6.2-sol');
  assert.equal(model.provider, 'openai');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.harness_commit, '9a664f881e7c78dfea26e54b71b0e0d8fc6fa514');
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.spend_cap_usd === 12.5 && source.harness_commit === model.harness_commit));
  assert.match(model.cost_note, /High reasoning with a 128,000-token output cap/);
  assert.match(model.cost_note, /no first try or repair ended at the output cap/);
  assert.match(model.cost_note, /45511510673/);
  assert.match(data.publication_note, /OpenAI and Tinker use a 128,000-token output cap/);
  assert.match(data.publication_note, /3 for GPT-6\.2 Sol/);
  assert.match(data.publication_note, /17 for GPT-6\.1 Terra/);
  assert.match(data.publication_note, /28 for GPT-6 Luna/);
  assert.match(data.publication_note, /14 for Claude Haiku 5\.5/);
  assert.match(data.publication_note, /Twenty-four Haiku first tries ended at the 64,000-token output cap/);
  const rawAttempts = await readFile(new URL('gpt-6.2-sol/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|OPENAI_API_KEY/);
  const responses = rawAttempts.trim().split('\n').map(JSON.parse)
    .flatMap(attempt => [attempt.response, attempt.repair?.response].filter(Boolean));
  assert.equal(responses.length, 107);
  assert.ok(responses.every(response => response.finish_reason === 'stop'));
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, 76.50256330828586);
  near(model.after_repair.overall_score, 78.23680860887244);
  near(model.cost, 9.463684);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 3);
  assert.ok(model.cost_attempts.every(attempt => !attempt.output_tokens || attempt.output_tokens < 128000));
  const displayed = boardModels(data).find(model => model.key === 'openai/gpt-6.2-sol');
  assert.equal(displayed.score.toFixed(1), '78.2');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, 4.185608);
  near(displayed.toolCosts.k6, 1.428906);
  near(displayed.toolCosts.locust, 1.717984);
  near(displayed.toolCosts.gatling, 2.131186);
});

test('Terra Core keeps high reasoning, complete coverage, cache-aware cost and output headroom', async () => {
  const model = data.models.find(model => model.model === 'gpt-6.1-terra');
  assert.equal(model.provider, 'openai');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.harness_commit, 'de0702215439bb0b7bf3f9dbe5ef383c57f18b82');
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.spend_cap_usd === 12.5 && source.harness_commit === model.harness_commit));
  assert.match(model.cost_note, /17 repair responses/);
  assert.match(model.cost_note, /cache reads use documented discounted rates/);
  assert.match(model.cost_note, /cache writes use documented 1\.25x total rates/);
  assert.match(model.cost_note, /45529880940/);
  assert.match(data.publication_note, /GPT-6\.1 Terra was published from Actions run/);
  const rawAttempts = await readFile(new URL('gpt-6.1-terra/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|OPENAI_API_KEY/);
  const responses = rawAttempts.trim().split('\n').map(JSON.parse)
    .flatMap(attempt => [attempt.response, attempt.repair?.response].filter(Boolean));
  assert.equal(responses.length, 121);
  assert.ok(responses.every(response => response.finish_reason === 'stop'));
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, 74.92892098595574);
  near(model.after_repair.overall_score, 84.92248315531599);
  near(model.cost, 4.20945735);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 17);
  assert.ok(model.cost_attempts.every(attempt => !attempt.output_tokens || attempt.output_tokens < 128000));
  assert.equal(model.tokens.cache_read, 53962);
  assert.equal(model.tokens.cache_write, 394841);
  const displayed = boardModels(data).find(model => model.key === 'openai/gpt-6.1-terra');
  assert.equal(displayed.score.toFixed(1), '84.9');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, 1.5476762);
  near(displayed.toolCosts.k6, .70154525);
  near(displayed.toolCosts.locust, .7782115);
  near(displayed.toolCosts.gatling, 1.1820244);
});

test('Luna Core keeps high reasoning, complete coverage, cache-aware cost and output headroom', async () => {
  const model = data.models.find(model => model.model === 'gpt-6-luna');
  assert.equal(model.provider, 'openai');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.harness_commit, 'eb48304999a6052305cb32ce6688523143afb4b5');
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.spend_cap_usd === 2.5 && source.harness_commit === model.harness_commit));
  assert.match(model.cost_note, /28 repair responses/);
  assert.match(model.cost_note, /cache reads use documented discounted rates/);
  assert.match(model.cost_note, /cache writes use documented 1\.25x total rates/);
  assert.match(model.cost_note, /45530991214/);
  assert.match(data.publication_note, /GPT-6 Luna was published from Actions run/);
  const rawAttempts = await readFile(new URL('gpt-6-luna/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|OPENAI_API_KEY/);
  const responses = rawAttempts.trim().split('\n').map(JSON.parse)
    .flatMap(attempt => [attempt.response, attempt.repair?.response].filter(Boolean));
  assert.equal(responses.length, 132);
  assert.ok(responses.every(response => response.finish_reason === 'stop'));
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, 54.871302019528684);
  near(model.after_repair.overall_score, 68.82272260190327);
  near(model.cost, 1.04221925);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 28);
  assert.ok(model.cost_attempts.every(attempt => !attempt.output_tokens || attempt.output_tokens < 128000));
  assert.equal(model.tokens.cache_read, 78610);
  assert.equal(model.tokens.cache_write, 511014);
  const displayed = boardModels(data).find(model => model.key === 'openai/gpt-6-luna');
  assert.equal(displayed.score.toFixed(1), '68.8');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, .383011925);
  near(displayed.toolCosts.k6, .161833235);
  near(displayed.toolCosts.locust, .249177315);
  near(displayed.toolCosts.gatling, .248196775);
});


test('Gemini 4 Neon Core discloses mixed-wave provenance, blocked refusal and cost accounting', async () => {
  const model = data.models.find(model => model.model === 'gemini-4-neon');
  assert.equal(model.provider, 'gemini');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.output_cap, 65536);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.harness_commit, 'f41ba293ae1c70121a2a16ad7a44f2ed75938a85');
  assert.equal(model.derived_from.length, 12);
  assert.deepEqual(model.derived_from.reduce((counts, source) => {
    counts[source.harness_commit] = (counts[source.harness_commit] ?? 0) + 1;
    return counts;
  }, {}), {
    'f41ba293ae1c70121a2a16ad7a44f2ed75938a85': 4,
    '41254217a577b37e067af6912361e3fa3d2c6586': 4,
    '0f9fff71653c3d35645d10a165cea9ea0ea135fb': 3,
    '428a7100e05383c1457959f656305c14b108980a': 1,
  });
  assert.match(model.cost_note, /32 recorded repair responses reported provider token usage/);
  assert.match(model.cost_note, /zero-score provider refusal/);
  assert.match(model.cost_note, /45920115434/);
  assert.match(data.publication_note, /33 for Gemini 4 Neon/);
  assert.match(data.publication_note, /Footnote: mx-c01-html-csrf-jmeter/);
  assert.match(data.publication_note, /45935870372 is not used/);
  const rows = (await readFile(new URL('gemini-4-neon/attempts.jsonl', runs), 'utf8'))
    .trim().split('\n').map(JSON.parse);
  assert.doesNotMatch(JSON.stringify(rows), /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|GEMINI_API_KEY/);
  const initial = rows.map(attempt => attempt.response);
  const triggered = rows.filter(attempt => attempt.repair?.triggered);
  const repairs = triggered.map(attempt => attempt.repair.response).filter(Boolean);
  assert.equal(initial.length, 104);
  assert.equal(triggered.length, 37);
  assert.equal(repairs.length, 33);
  assert.equal(triggered.filter(attempt => !attempt.repair.response).length, 4);
  assert.ok(triggered.filter(attempt => !attempt.repair.response)
    .every(attempt => attempt.repair.error.includes('HTTP 429')));
  assert.equal(initial.filter(response => response.finish_reason === 'STOP').length, 70);
  assert.equal(initial.filter(response => response.finish_reason === '').length, 32);
  assert.equal(initial.filter(response => response.finish_reason === 'MAX_TOKENS').length, 1);
  assert.equal(initial.filter(response => response.finish_reason === 'BLOCKED_OTHER').length, 1);
  assert.equal(repairs.filter(response => response.finish_reason === 'STOP').length, 21);
  assert.equal(repairs.filter(response => response.finish_reason === '').length, 11);
  assert.equal(repairs.filter(response => response.finish_reason === 'BLOCKED_OTHER').length, 1);
  assert.equal(rows.find(attempt => attempt.task_id === 'mx-c01-html-csrf-jmeter').grade.score, 0);
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, 58.600205328021254);
  near(model.after_repair.overall_score, 72.2179825882825);
  near(model.cost, 36.728001);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 33);
  assert.equal(model.cost_attempts.filter(attempt => attempt.output_tokens === 65536).length, 1);
  assert.equal(model.tokens.cache_read, 0);
  assert.equal(model.tokens.cache_write, 0);
  const displayed = boardModels(data).find(model => model.key === 'gemini/gemini-4-neon');
  assert.equal(displayed.score.toFixed(1), '72.2');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, 10.834818);
  near(displayed.toolCosts.k6, 7.740528000000001);
  near(displayed.toolCosts.locust, 6.858561);
  near(displayed.toolCosts.gatling, 11.294093999999998);
});

test('Inkling 2 Small Core keeps complete uniform provenance, repair scoring and output-cap accounting', async () => {
  const model = data.models.find(model => model.model === 'thinkingmachines/Inkling-2-Small');
  assert.equal(model.provider, 'thinkingmachines');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.harness_commit, '8560bb6289ff6bf2f923f4593e9091b345de1c5d');
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.harness_commit === model.harness_commit && source.spend_cap_usd == null));
  assert.match(model.cost_note, /21 repair responses/);
  assert.match(model.cost_note, /21 first tries and 5 repair responses ended at the output cap/);
  assert.match(model.cost_note, /45733052845/);
  assert.match(data.publication_note, /21 for Inkling 2 Small/);
  const rows = (await readFile(new URL('inkling-2-small/attempts.jsonl', runs), 'utf8'))
    .trim().split('\n').map(JSON.parse);
  assert.doesNotMatch(JSON.stringify(rows), /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|TINKER_API_KEY/);
  const initial = rows.map(attempt => attempt.response);
  const repairs = rows.filter(attempt => attempt.repair?.triggered).map(attempt => attempt.repair.response);
  assert.equal(initial.length, 104);
  assert.equal(repairs.length, 21);
  assert.equal(initial.filter(response => response.finish_reason === 'length').length, 21);
  assert.equal(initial.filter(response => response.finish_reason === 'stop').length, 83);
  assert.equal(repairs.filter(response => response.finish_reason === 'length').length, 5);
  assert.equal(repairs.filter(response => response.finish_reason === 'stop').length, 16);
  assert.ok(initial.concat(repairs).filter(response => response.finish_reason === 'length')
    .every(response => response.text === ''));
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, 46.09237679534985);
  near(model.after_repair.overall_score, 49.01639208143699);
  near(model.cost, 5.93598756);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 21);
  assert.equal(model.cost_attempts.filter(attempt => attempt.output_tokens === 128000).length, 26);
  assert.equal(model.tokens.cache_read, 143232);
  assert.equal(model.tokens.cache_write, 0);
  const displayed = boardModels(data).find(model => model.key === 'thinkingmachines/thinkingmachines/Inkling-2-Small');
  assert.equal(displayed.score.toFixed(1), '49.0');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, 2.17562228);
  near(displayed.toolCosts.k6, .8248155);
  near(displayed.toolCosts.locust, 1.25536728);
  near(displayed.toolCosts.gatling, 1.6801825);
});

test('Inkling 2 Mini Core discloses supplemented mixed-harness provenance and cap-dominated result', async () => {
  const model = data.models.find(model => model.model === 'thinkingmachines/Inkling-2-Mini');
  assert.equal(model.provider, 'thinkingmachines');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.harness_commit, '2383300f46e2929e43ee0740b349a675eb1bfcae');
  assert.equal(model.derived_from.length, 5);
  assert.deepEqual(model.derived_from.map(source => source.spend_cap_usd), [2.5, 2.5, 2.5, 2.5, 1]);
  assert.deepEqual(model.derived_from.map(source => source.harness_commit), [
    '2383300f46e2929e43ee0740b349a675eb1bfcae',
    '2383300f46e2929e43ee0740b349a675eb1bfcae',
    '2383300f46e2929e43ee0740b349a675eb1bfcae',
    '2383300f46e2929e43ee0740b349a675eb1bfcae',
    '8d9fe2996ec19d8a34ff19b3133f65e46b8cbb87',
  ]);
  assert.match(model.cost_note, /supplemental local execution/);
  assert.match(model.cost_note, /86 first tries ended at the output cap/);
  assert.match(model.cost_note, /45673110614/);
  assert.match(data.publication_note, /supplemental local execution/);
  assert.match(data.publication_note, /0 for Inkling 2 Mini/);
  const rawAttempts = await readFile(new URL('inkling-2-mini/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|TINKER_API_KEY/);
  const responses = rawAttempts.trim().split('\n').map(JSON.parse)
    .flatMap(attempt => [attempt.response, attempt.repair?.response].filter(Boolean));
  assert.equal(responses.length, 104);
  assert.equal(responses.filter(response => response.finish_reason === 'length').length, 86);
  assert.equal(responses.filter(response => response.finish_reason === 'stop').length, 18);
  assert.ok(responses.filter(response => response.finish_reason === 'length')
    .every(response => response.text === ''));
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, 15.778785789240843);
  near(model.after_repair.overall_score, 15.778785789240843);
  near(model.cost, 5.61112928);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 0);
  assert.equal(model.cost_attempts.filter(attempt => attempt.output_tokens === 128000).length, 86);
  assert.equal(model.tokens.cache_read, 90112);
  assert.equal(model.tokens.cache_write, 0);
  const displayed = boardModels(data).find(model => model.key === 'thinkingmachines/thinkingmachines/Inkling-2-Mini');
  assert.equal(displayed.score.toFixed(1), '15.8');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, 1.43202972);
  near(displayed.toolCosts.k6, 1.42604715);
  near(displayed.toolCosts.locust, 1.31451327);
  near(displayed.toolCosts.gatling, 1.43853914);
});


test('SubQ Savant 1.4 Core publishes complete streamed provenance, repair scoring and cost accounting', async () => {
  const model = data.models.find(model => model.model === 'subq-savant-1.4');
  assert.equal(model.provider, 'subq');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.harness_commit, 'edaba30cbfef00a90cbd4b40bb73aab8b5af5462');
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.harness_commit === model.harness_commit && source.spend_cap_usd == null));
  assert.match(model.cost_note, /31 repair responses/);
  assert.match(model.cost_note, /47187695498/);
  assert.match(model.cost_note, /streamed responses/);
  assert.match(data.publication_note, /31 for SubQ Savant 1\.4/);
  assert.match(data.publication_note, /No workflow spend cap was set/);
  assert.match(data.publication_note, /failed transport attempts and retry backoff remain in raw archives/);
  const rawAttempts = await readFile(new URL('subq-savant-1.4/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|SUBQ_API_KEY/);
  const rows = rawAttempts.trim().split('\n').map(JSON.parse);
  const initial = rows.map(attempt => attempt.response);
  const triggered = rows.filter(attempt => attempt.repair?.triggered);
  const repairs = triggered.map(attempt => attempt.repair.response).filter(Boolean);
  assert.equal(initial.length, 104);
  assert.equal(triggered.length, 31);
  assert.equal(repairs.length, 31);
  assert.equal(initial.filter(response => response.finish_reason === 'stop').length, 104);
  assert.equal(repairs.filter(response => response.finish_reason === 'stop').length, 31);
  assert.equal(initial.filter(response => !response.text.trim()).length, 0);
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, 52.200770278830966);
  near(model.after_repair.overall_score, 62.318835700536724);
  near(model.cost, 1.24881428);
  near(model.latency, 10177.881240934);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 31);
  assert.equal(model.cost_attempts.filter(attempt => attempt.output_tokens === 128000).length, 0);
  assert.equal(model.tokens.cache_read, 494848);
  assert.equal(model.tokens.cache_write, 0);
  const retried = model.per_task_results.find(task => task.task_id === 'mx-r10-user-partition-jmeter');
  near(retried.latency_seconds, 77.66654285499999);
  const displayed = boardModels(data).find(model => model.key === 'subq/subq-savant-1.4');
  assert.equal(displayed.score.toFixed(1), '62.3');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, .4106688600000001);
  near(displayed.toolCosts.k6, .21506688000000002);
  near(displayed.toolCosts.locust, .29183388000000005);
  near(displayed.toolCosts.gatling, .33124466);
});


test('SubQ Savant 1.5 Core publishes complete split-run provenance, capped response and cost accounting', async () => {
  const model = data.models.find(model => model.model === 'subq-savant-1.5');
  assert.equal(model.provider, 'subq');
  assert.equal(model.pack_digest, data.pack_digest);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.output_cap, 128000);
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.harness_commit, '5e25502dafa10d617f563e6a56fadda2540ff932');
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.harness_commit === model.harness_commit && source.spend_cap_usd == null));
  assert.ok(model.derived_from.some(source => source.run === '20261221T230438Z-ae4d69ef'));
  assert.match(data.publication_note, /50906372178/);
  assert.match(data.publication_note, /50920752345/);
  assert.match(data.publication_note, /32 for SubQ Savant 1\.5/);
  assert.match(model.cost_note, /32 repair responses/);
  assert.match(model.cost_note, /Docker Hub rate-limited/);
  assert.match(model.cost_note, /standard list prices/);
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const rawAttempts = await readFile(new URL('subq-savant-1.5/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|SUBQ_API_KEY|reasoning_content/);
  const rows = rawAttempts.trim().split('\n').map(JSON.parse);
  const initial = rows.map(attempt => attempt.response);
  const triggered = rows.filter(attempt => attempt.repair?.triggered);
  const repairs = triggered.map(attempt => attempt.repair.response).filter(Boolean);
  assert.equal(initial.length, 104);
  assert.equal(triggered.length, 32);
  assert.equal(repairs.length, 32);
  assert.equal(initial.filter(response => response.finish_reason === 'stop').length, 103);
  assert.equal(initial.filter(response => response.finish_reason === 'length').length, 1);
  assert.equal(repairs.filter(response => response.finish_reason === 'stop').length, 32);
  assert.equal(rows.find(attempt => attempt.response.finish_reason === 'length').task_id, 'mx-m05-pacing-semantics-gatling');
  assert.equal(initial.filter(response => !response.text.trim()).length, 1);
  assert.ok(rows.every(attempt => attempt.price_per_million.input === .1
    && attempt.price_per_million.cached === .01 && attempt.price_per_million.output === .5));
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.equal(model.per_task_results.length, 104);
  assert.deepEqual(new Set(model.per_task_results.map(task => task.task_id)), new Set(tasks.map(task => task.id)));
  near(model.overall_score, 60.16213970552293);
  near(model.after_repair.overall_score, 71.84213418727856);
  near(model.cost, 2.4836766);
  near(model.latency, 34128.57406781202);
  near(model.cost_attempts.reduce((sum, attempt) => sum + attempt.cost_usd, 0), model.cost);
  assert.equal(model.cost_attempts.filter(attempt => attempt.status === 'repair').length, 32);
  assert.equal(model.cost_attempts.filter(attempt => attempt.output_tokens === 128000).length, 1);
  assert.equal(model.tokens.cache_read, 106880);
  assert.equal(model.tokens.cache_write, 0);
  const displayed = boardModels(data).find(model => model.key === 'subq/subq-savant-1.5');
  assert.equal(displayed.score.toFixed(1), '71.8');
  assert.equal(displayed.weightType, 'proprietary');
  assert.deepEqual(displayed.categories, model.after_repair.category_scores);
  near(Object.values(displayed.toolCosts).reduce((sum, cost) => sum + cost, 0), model.cost);
  near(displayed.toolCosts.jmeter, .9509554200000001);
  near(displayed.toolCosts.k6, .34083316);
  near(displayed.toolCosts.locust, .5547536599999999);
  near(displayed.toolCosts.gatling, .6371343599999999);
});


test('Muse Ember 1.1 publishes complete Core results at list prices from matching harness commits', async () => {
  const model = data.models.find(model => model.model === 'muse-ember-1.1');
  assert.equal(model.provider, 'meta');
  assert.equal(model.reasoning_mode, 'thinking-high');
  assert.equal(model.output_cap, 128000);
  assert.equal(model.budget_file_sha256, budgetHash);
  assert.equal(model.harness_commit, '0051821d9f518003e141a5c5f63910a090fdd02c');
  assert.equal(model.derived_from.length, 4);
  assert.ok(model.derived_from.every(source => source.harness_commit === model.harness_commit
    && source.spend_cap_usd === null && source.run.startsWith('20261208T')));
  assert.match(model.cost_note, /list-price estimate/);
  assert.match(data.publication_note, /48164369847/);
  assert.match(data.publication_note, /48122574662/);
  assert.deepEqual(model.coverage, { run: 104, total: 104, partial: false, label: '104/104 tasks run' });
  const rawAttempts = await readFile(new URL('muse-ember-1.1/attempts.jsonl', runs), 'utf8');
  assert.doesNotMatch(rawAttempts, /sk-[A-Za-z0-9_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|META_API_KEY/);
  const attempts = rawAttempts.trim().split('\n').map(JSON.parse);
  const { tasks } = await loadTaskData({ packId: 'p95-core' });
  assert.deepEqual(new Set(attempts.map(attempt => attempt.task_id)), new Set(tasks.map(task => task.id)));
  assert.ok(attempts.every(attempt => attempt.price_per_million.input === .07
    && attempt.price_per_million.cached === .002 && attempt.price_per_million.output === .35));
  near(model.cost, model.cost_attempts.reduce((total, attempt) => total + attempt.cost_usd, 0));
  assert.ok(model.cost > 0);
  const displayed = boardModels(data).find(model => model.key === 'meta/muse-ember-1.1');
  assert.equal(displayed.score, model.after_repair.overall_score);
  assert.equal(displayed.weightType, 'proprietary');
  near(Object.values(displayed.toolCosts).reduce((total, cost) => total + cost, 0), model.cost);
});

test('published Core summaries use accepted-response latency', async () => {
  for (const directory of await readdir(runs)) {
    const rows = (await readFile(new URL(`${directory}/attempts.jsonl`, runs), 'utf8'))
      .trim().split('\n').map(JSON.parse);
    const accepted = response => response?.response_latency_seconds ?? response?.latency_seconds ?? 0;
    const expected = rows.reduce((sum, attempt) => sum + accepted(attempt.response)
      + accepted(attempt.repair?.response), 0);
    const summary = JSON.parse(await readFile(new URL(`${directory}/summary.json`, runs)));
    near(summary.latency_seconds, expected);
  }
});

test('published Core data reproduces from stored runs apart from documented annotations', async () => {
  const rebuilt = await buildData((await readdir(runs)).map(model => new URL(`${model}/`, runs).pathname), { packId: 'p95-core' });
  const { budget_file_sha256, publication_note, models, ...rest } = data;
  const unannotated = { ...rest, models: models.map(({ budget_file_sha256, ...model }) => model) };
  assert.deepEqual(unannotated, rebuilt);
});
