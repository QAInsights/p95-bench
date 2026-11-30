// Deterministic latency simulation for the homepage hero.
// The frame at time t is a pure function of t, so renders are reproducible and testable.

export const SLOT_MS = 5000;     // time spent in each scenario
export const WINDOW_MS = 4000;   // rolling window for p95 and visible time span
export const STEP_MS = 30;       // mean gap between requests
export const MIN_MS = 40;        // latency scale is logarithmic from MIN_MS…
export const MAX_MS = 800;       // …to MAX_MS (values above are clamped)
const BASE_MS = 105;             // median latency in steady state

export const SCENARIOS = ['steady state', 'gc pauses', 'cold start', 'saturation'];
export const CYCLE_MS = SCENARIOS.length * SLOT_MS;

export function hash(k, salt) {
  let x = Math.imul(k, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca77);
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15; x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const gauss = k => Math.sqrt(-2 * Math.log(hash(k, 1) || 1e-9)) * Math.cos(2 * Math.PI * hash(k, 2));

export const arrival = k => k * STEP_MS + hash(k, 3) * STEP_MS * 0.9;

export function phase(t) {
  const s = ((t % CYCLE_MS) + CYCLE_MS) % CYCLE_MS;
  return { index: Math.floor(s / SLOT_MS), local: s % SLOT_MS, u: (s % SLOT_MS) / SLOT_MS };
}

export function latency(k) {
  const { index, local, u } = phase(arrival(k));
  const z = gauss(k);
  if (index === 1 && local % 1300 < 130) return 360 + 320 * hash(k, 4);           // stop-the-world pause
  if (index === 2) return (BASE_MS + 540 * Math.exp(-u * 4.5)) * Math.exp(0.32 * z); // cold caches warming up
  if (index === 3) return (BASE_MS + 200 * u * u) * Math.exp((0.26 + 0.26 * u) * z); // queueing builds up
  return BASE_MS * Math.exp(0.26 * z);
}

export function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
}

/** Requests visible at time t (age in ms, latency in ms) and their p95. */
export function sampleWindow(t) {
  const points = [];
  const first = Math.floor((t - WINDOW_MS) / STEP_MS) - 1;
  const last = Math.floor(t / STEP_MS);
  const count = Math.min(Math.max(0, last - first), Math.ceil(WINDOW_MS / STEP_MS) + 3);
  for (let offset = 0; offset <= count; offset++) {
    const k = first + offset;
    const age = t - arrival(k);
    if (age >= 0 && age <= WINDOW_MS) points.push({ age, ms: latency(k) });
  }
  return { points, p95: percentile(points.map(p => p.ms), 0.95) };
}

/** Maps latency to a 0–1 height on the log scale. */
export function scaleLatency(ms) {
  const v = Math.log(ms / MIN_MS) / Math.log(MAX_MS / MIN_MS);
  return Math.max(0, Math.min(1, v));
}
