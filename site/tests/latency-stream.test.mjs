import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CYCLE_MS,
  MAX_MS,
  MIN_MS,
  SCENARIOS,
  SLOT_MS,
  WINDOW_MS,
  percentile,
  phase,
  sampleWindow,
  scaleLatency,
} from '../src/lib/latency-stream.mjs';
import { MAX_PRECISE_TIME_OFFSET_MS, playbackStartOffset } from '../src/lib/latency-stage.mjs';

test('phase cycles deterministically across all four scenarios', () => {
  assert.equal(SCENARIOS.length, 4);
  assert.equal(phase(0).index, 0);
  assert.equal(phase(SLOT_MS).index, 1);
  assert.equal(phase(2 * SLOT_MS).index, 2);
  assert.equal(phase(3 * SLOT_MS).index, 3);
  assert.equal(phase(4 * SLOT_MS).index, 0);
  assert.equal(phase(-1).index, 3);
});

test('sampleWindow is deterministic and respects the rolling window', () => {
  const first = sampleWindow(7500);
  const second = sampleWindow(7500);
  assert.deepEqual(first, second);
  assert.ok(first.points.length > 50);
  assert.ok(first.points.every(p => p.age >= 0 && p.age <= WINDOW_MS && p.ms > 0));
  assert.ok(first.p95 >= percentile(first.points.map(p => p.ms), 0.5));
});

test('gc pauses and cold start lift p95 above steady state', () => {
  const steady = sampleWindow(4200).p95;
  const gc = sampleWindow(SLOT_MS + 4200).p95;
  const cold = sampleWindow(2 * SLOT_MS + 1800).p95;
  assert.ok(gc > steady, `expected gc p95 (${gc}) > steady (${steady})`);
  assert.ok(cold > steady, `expected cold start p95 (${cold}) > steady (${steady})`);
});

test('sampleWindow stays bounded for oversized timestamps', () => {
  const result = sampleWindow(1e18);
  assert.ok(Array.isArray(result.points));
});

test('playback offsets preserve precise times beyond the first scenario cycle', () => {
  const t = CYCLE_MS + 500;
  assert.equal(playbackStartOffset(t), t);
  assert.notEqual(sampleWindow(t).p95, sampleWindow(500).p95);
});

test('playback offsets clamp only imprecise oversized times', () => {
  assert.equal(playbackStartOffset(MAX_PRECISE_TIME_OFFSET_MS), MAX_PRECISE_TIME_OFFSET_MS);
  assert.equal(playbackStartOffset(MAX_PRECISE_TIME_OFFSET_MS + 500), MAX_PRECISE_TIME_OFFSET_MS);
  assert.equal(playbackStartOffset(1e18), MAX_PRECISE_TIME_OFFSET_MS);
});

test('scaleLatency maps bounds onto [0, 1] logarithmically', () => {
  assert.equal(scaleLatency(MIN_MS), 0);
  assert.equal(scaleLatency(MIN_MS / 2), 0);
  assert.equal(scaleLatency(MAX_MS), 1);
  assert.equal(scaleLatency(MAX_MS * 2), 1);
  const mid = scaleLatency(Math.sqrt(MIN_MS * MAX_MS));
  assert.ok(Math.abs(mid - 0.5) < 1e-9);
});
