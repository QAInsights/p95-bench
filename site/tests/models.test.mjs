import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelSlug, museVersions, name } from '../src/lib/scores.mjs';

test('model display names and artifact slugs preserve exact API IDs separately', () => {
  for (const [model, display, slug] of [
    ['thinkingmachines/Inkling', 'Inkling', 'inkling'],
    ['thinkingmachines/Inkling-Small', 'Inkling-Small', 'inkling-small'],
    ['thinkingmachines/Inkling-2-Small', 'Inkling 2 Small', 'inkling-2-small'],
    ['thinkingmachines/Inkling-2-Mini', 'Inkling 2 Mini', 'inkling-2-mini'],
    ['gpt-6.2-sol', 'GPT-6.2 Sol', 'gpt-6-2-sol'],
    ['gpt-6.2-astra', 'GPT-6.2 Astra', 'gpt-6-2-astra'],
    ['gpt-6.1-terra', 'GPT-6.1 Terra', 'gpt-6-1-terra'],
    ['gpt-6-luna', 'GPT-6 Luna', 'gpt-6-luna'],
    ['deepseek-flash', 'DeepSeek Flash', 'deepseek-flash'],
    ['claude-opus-5-5', 'Claude Opus 5.5', 'claude-opus-5-5'],
    ['claude-haiku-5-5', 'Claude Haiku 5.5', 'claude-haiku-5-5'],
    ['Qwen-Ambassador/Qwen4-Max', 'Qwen4 Max', 'qwen-ambassador-qwen4-max'],
    ['gemini-4-neon', 'Gemini 4 Neon', 'gemini-4-neon'],
    ['muse-ember-1.1', 'Muse Ember 1.1', 'muse-ember-1-1'],
    ['subq-savant-1.4', 'SubQ Savant 1.4', 'subq-savant-1-4'],
  ]) {
    assert.equal(name(model), display);
    assert.equal(modelSlug(model), slug);
    assert.doesNotMatch(modelSlug(model), /[/\\]/);
  }
  assert.equal(name('vendor/unknown'), 'vendor/unknown');
  assert.equal(modelSlug('vendor/unknown'), 'vendor-unknown');
});

test('Muse history shows the latest benchmarked version per family by default', () => {
  const meta = model => ({ model, provider: 'meta' });
  const core = [meta('muse-ember-1.1')];
  const legacy = [
    meta('muse-ember-1.0'), meta('muse-spark-1.2'), meta('muse-wonder-1.0'),
    meta('muse-spark-1.10'), meta('muse-spark-1.3'), meta('muse-ember-1.1'),
    { model: 'muse-ember-2.0', provider: 'other' },
  ];
  assert.deepEqual(museVersions(core, legacy), {
    latest: ['muse-ember-1.1', 'muse-spark-1.10', 'muse-wonder-1.0'],
    older: ['muse-ember-1.0', 'muse-spark-1.3', 'muse-spark-1.2'],
  });
});
