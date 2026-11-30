import { SLOT_MS, WINDOW_MS, phase, sampleWindow, scaleLatency } from './latency-stream.mjs';

const smooth = x => {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
};

const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

function readPalette() {
  const css = getComputedStyle(document.documentElement);
  const pick = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return {
    lime: pick('--lime', '#d4ff3a'),
    stem: pick('--stem', '#9a96a8'),
    ink: pick('--ink', '#f4f1ea'),
    line: pick('--line', '#2b2835'),
    dim: pick('--dim', '#6e6a7c'),
    bg: pick('--bg', '#0c0b10'),
  };
}

function drawDots(ctx, points, x, y, p95, colors) {
  for (const { age, ms } of points) {
    const px = x(age);
    const py = y(ms);
    const tail = ms > p95;
    const fade = smooth((WINDOW_MS - age) / 900);
    if (tail) {
      ctx.fillStyle = rgba(colors.lime, 0.16 * fade);
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = tail
      ? rgba(colors.lime, fade)
      : rgba(age < 400 ? colors.ink : colors.stem, 0.5 * fade + 0.4 * (1 - smooth(age / 400)));
    ctx.beginPath();
    ctx.arc(px, py, tail ? 2 : 0.6 + smooth(age / 180), 0, Math.PI * 2);
    ctx.fill();
    if (tail && age < 480) {
      const k = age / 480;
      ctx.strokeStyle = rgba(colors.lime, 0.7 * (1 - k));
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, 2 + 9 * smooth(k), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function drawLine(ctx, width, line, p95, colors) {
  const zone = ctx.createLinearGradient(0, line, 0, Math.max(0, line - 56));
  zone.addColorStop(0, rgba(colors.lime, 0.09));
  zone.addColorStop(1, rgba(colors.lime, 0));
  ctx.fillStyle = zone;
  ctx.fillRect(0, 0, width, line);

  const across = ctx.createLinearGradient(0, 0, width, 0);
  across.addColorStop(0, rgba(colors.lime, 0.3));
  across.addColorStop(0.3, colors.lime);
  ctx.fillStyle = rgba(colors.lime, 0.12);
  ctx.fillRect(0, line - 3, width, 6);
  ctx.fillStyle = across;
  ctx.fillRect(0, line - 0.75, width, 1.5);

  const ty = line - 6;
  const value = `${Math.round(p95)} ms`;
  ctx.font = '13px "Geist Pixel Grid", "JetBrains Mono", monospace';
  const gap = ctx.measureText('p95 ').width;
  ctx.font = '11px "JetBrains Mono", monospace';
  const tagWidth = gap + ctx.measureText(value).width + 8;
  ctx.fillStyle = rgba(colors.bg, 0.82);
  ctx.fillRect(0, ty - 15, tagWidth, 17);
  ctx.textBaseline = 'bottom';
  ctx.font = '13px "Geist Pixel Grid", "JetBrains Mono", monospace';
  ctx.fillStyle = colors.lime;
  ctx.fillText('p95', 2, ty);
  ctx.font = '11px "JetBrains Mono", monospace';
  ctx.fillStyle = colors.dim;
  ctx.fillText(value, gap + 2, ty);
}

export const MAX_PRECISE_TIME_OFFSET_MS = 2 ** 48;

export const playbackStartOffset = value => {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(value, MAX_PRECISE_TIME_OFFSET_MS);
};

export function mountLatencyStream(root) {
  if (!root) return () => {};
  const canvas = root.querySelector('canvas');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return () => {};

  const button = root.querySelector('.pause');
  const scenarios = [...root.querySelectorAll('.scenario')];
  const colors = readPalette();
  const params = new URLSearchParams(location.search);
  const at = Number(params.get('t'));
  const still = Number(params.get('still'));
  const hasStill = Number.isFinite(still) && still > 0;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let width = 0;
  let height = 0;
  let hot = -1;
  let rafId = 0;
  let running = false;
  let started = false;
  let active = true;
  let onscreen = true;
  let last = 0;
  let elapsed = playbackStartOffset(at);

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const draw = t => {
    if (!width || !height) return;
    const { points, p95 } = sampleWindow(t);
    const top = 22;
    const bottom = height - 1;
    const y = ms => bottom - scaleLatency(ms) * (bottom - top);
    const x = age => (width - 4) * (1 - age / WINDOW_MS);

    ctx.clearRect(0, 0, width, height);
    const base = ctx.createLinearGradient(0, 0, width, 0);
    base.addColorStop(0, rgba(colors.line, 0));
    base.addColorStop(0.15, colors.line);
    ctx.fillStyle = base;
    ctx.fillRect(0, bottom, width, 1);

    const line = Math.round(y(p95)) + 0.5;
    drawDots(ctx, points, x, y, p95, colors);
    drawLine(ctx, width, line, p95, colors);

    const { index } = phase(t);
    if (index !== hot) {
      scenarios.forEach((el, i) => el.classList.toggle('is-hot', i === index));
      hot = index;
    }
  };

  const tick = now => {
    if (!running) return;
    const dt = Math.min(now - last, 50);
    last = now;
    if (onscreen && !root.classList.contains('is-paused')) {
      elapsed += dt;
      draw(elapsed);
    }
    rafId = requestAnimationFrame(tick);
  };

  const start = () => {
    if (running) return;
    running = true;
    started = true;
    last = performance.now();
    draw(elapsed);
    rafId = requestAnimationFrame(tick);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(rafId);
    rafId = 0;
  };

  const staticElapsed = () => {
    const scene = hasStill ? Math.max(1, Math.min(4, still)) : 2;
    return (scene - 1) * SLOT_MS + 4200;
  };

  const redraw = () => {
    const staticMode = hasStill || reducedMotion.matches;
    const preview = staticMode && (hasStill || !started);
    draw(preview ? staticElapsed() : elapsed);
  };

  const renderStill = () => {
    resize();
    redraw();
  };

  const syncMotion = () => {
    if (hasStill || reducedMotion.matches) {
      stop();
      renderStill();
    } else {
      start();
    }
  };

  const ro = new ResizeObserver(() => {
    resize();
    redraw();
  });
  ro.observe(canvas);
  resize();

  const io = new IntersectionObserver(([entry]) => {
    onscreen = entry.isIntersecting;
    root.classList.toggle('is-offscreen', !onscreen);
  });
  io.observe(root);

  const onToggle = () => {
    const paused = root.classList.toggle('is-paused');
    if (button) button.textContent = paused ? 'Play' : 'Pause';
  };
  button?.addEventListener('click', onToggle);

  if (hasStill) document.documentElement.classList.add('is-still');
  reducedMotion.addEventListener('change', syncMotion);
  syncMotion();
  document.fonts?.ready?.then(() => {
    if (active) redraw();
  });

  return () => {
    active = false;
    stop();
    ro.disconnect();
    io.disconnect();
    reducedMotion.removeEventListener('change', syncMotion);
    button?.removeEventListener('click', onToggle);
    if (hasStill) document.documentElement.classList.remove('is-still');
  };
}
