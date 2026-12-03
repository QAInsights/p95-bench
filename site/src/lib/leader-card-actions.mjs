import { TOOLS, formatCost } from './board.mjs';
import { attemptFraction } from './scores.mjs';

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export function buildLeaderExportData(model, { kind, eyebrow, slug }) {
  const toolScores = Object.fromEntries(TOOLS.map(tool => {
    const avg = mean((model.tasks ?? [])
      .filter(task => task.tool === tool)
      .map(task => attemptFraction(task, 'repair'))
      .filter(value => value !== null));
    return [tool, avg === null ? null : Number((avg * 100).toFixed(2))];
  }));
  const avgLatencySeconds = Number.isFinite(model.latency) && model.taskCount > 0
    ? Number((model.latency / model.taskCount).toFixed(2))
    : null;
  return {
    benchmark: 'P95 Bench Core',
    category: kind,
    label: eyebrow,
    badge: `#${model.rank} overall`,
    rank: model.rank,
    key: model.key,
    slug,
    name: model.name,
    provider: model.providerLabel,
    weight_type: model.weightType,
    overall_score: Number(model.score.toFixed(2)),
    quality_score: Number(model.quality.toFixed(2)),
    cost_usd: Number.isFinite(model.cost) ? Number(model.cost.toFixed(4)) : null,
    avg_latency_seconds: avgLatencySeconds,
    reasoning_mode: model.reasoningMode,
    tool_scores: toolScores,
    tool_costs_usd: model.toolCosts ?? {},
    category_scores: model.categories ?? {},
    color: model.color,
  };
}

export function buildFeatherWandExportData(entry, { slug, color = '#4fd1e8' }) {
  return {
    benchmark: 'P95 Bench · Feather Wand (JMeter only)',
    category: 'feather-wand',
    label: 'Best for Feather Wand',
    badge: 'JMeter only',
    rank: null,
    key: entry.key,
    slug: `feather-wand-${slug}`,
    name: entry.name,
    provider: entry.providerLabel,
    system_name: entry.systemName,
    system_detail: entry.systemDetail,
    scope: 'jmeter',
    first_attempt_score: Number(entry.first.toFixed(2)),
    overall_score: Number(entry.score.toFixed(2)),
    cost_usd: Number.isFinite(entry.cost) ? Number(entry.cost.toFixed(4)) : null,
    turns: entry.turns,
    output_tokens: entry.outputTokens,
    color,
  };
}

function triggerDownload(url, filename) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
}

export function renderLeaderCardCanvas(payload, canvas = document.createElement('canvas')) {
  const width = 760;
  const height = 340;
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  const isProprietary = payload.category === 'proprietary';
  const isFeatherWand = payload.category === 'feather-wand';
  const accent = isProprietary ? '#d4ff3a' : isFeatherWand ? '#4fd1e8' : '#7b8cff';

  ctx.fillStyle = '#0c0b10';
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(120, 40, 10, 120, 40, 420);
  glow.addColorStop(
    0,
    isProprietary ? 'rgba(212, 255, 58, 0.14)'
      : isFeatherWand ? 'rgba(79, 209, 232, 0.14)'
        : 'rgba(123, 140, 255, 0.14)',
  );
  glow.addColorStop(1, 'rgba(12, 11, 16, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const pad = 28;
  ctx.fillStyle = '#131219';
  ctx.strokeStyle = isProprietary ? 'rgba(212, 255, 58, 0.42)'
    : isFeatherWand ? 'rgba(79, 209, 232, 0.42)' : '#2b2835';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(pad, pad, width - pad * 2, height - pad * 2, 16);
  ctx.fill();
  ctx.stroke();

  const left = pad + 28;
  const right = width - pad - 28;

  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillStyle = accent;
  ctx.textAlign = 'left';
  ctx.fillText(String(payload.label ?? '').toUpperCase(), left, pad + 42);

  ctx.fillStyle = '#6e6a7c';
  ctx.textAlign = 'right';
  const badgeText = payload.badge ?? (Number.isFinite(payload.rank) ? `#${payload.rank} overall` : '');
  ctx.fillText(badgeText.toUpperCase(), right, pad + 42);

  ctx.fillStyle = payload.color ?? accent;
  ctx.beginPath();
  ctx.roundRect(left, pad + 84, 14, 14, 3);
  ctx.fill();

  ctx.fillStyle = '#f4f1ea';
  ctx.font = '600 32px "Bricolage Grotesque", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(payload.name, left + 26, pad + 102);

  ctx.fillStyle = '#a39fb0';
  ctx.font = '400 16px "Bricolage Grotesque", sans-serif';
  ctx.fillText(payload.provider, left + 26, pad + 128);

  ctx.fillStyle = isProprietary ? '#d4ff3a' : '#f4f1ea';
  ctx.font = '400 54px "Geist Pixel Grid", "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(payload.overall_score.toFixed(1), right - 54, pad + 114);

  ctx.fillStyle = '#6e6a7c';
  ctx.font = '400 16px "JetBrains Mono", monospace';
  ctx.fillText('/100', right, pad + 114);

  const dividerY = height - pad - 76;
  ctx.strokeStyle = '#2b2835';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, dividerY);
  ctx.lineTo(right, dividerY);
  ctx.stroke();

  const costText = `${formatCost(payload.cost_usd)} run cost`;
  const detailText = Number.isFinite(payload.avg_latency_seconds)
    ? ` · ${Math.round(payload.avg_latency_seconds)}s/task`
    : Number.isFinite(payload.turns)
      ? ` · ${payload.turns} turns`
      : '';
  ctx.fillStyle = '#a39fb0';
  ctx.font = '400 14px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${costText}${detailText}`, left, dividerY + 34);

  ctx.fillStyle = '#6e6a7c';
  ctx.textAlign = 'right';
  ctx.fillText(isFeatherWand ? 'P95 Bench · Feather Wand' : 'P95 Bench · Core', right, dividerY + 34);

  return canvas;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const input = document.createElement('textarea');
  input.value = text;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.append(input);
  input.select();
  document.execCommand('copy');
  input.remove();
}

function flashDone(button, statusEl, message) {
  button.dataset.state = 'done';
  if (statusEl) statusEl.textContent = message;
  clearTimeout(button._doneTimer);
  button._doneTimer = setTimeout(() => {
    delete button.dataset.state;
  }, 1600);
}

export function initLeaderCards(root = document) {
  const statusEl = root.querySelector('#leaders-status');
  for (const card of root.querySelectorAll('.leader-card[data-leader]')) {
    let payload;
    try {
      payload = JSON.parse(card.dataset.leader);
    } catch {
      continue;
    }
    const href = card.dataset.href ?? '/';

    card.addEventListener('click', async event => {
      const button = event.target.closest('button[data-action]');
      if (!button) return;
      const action = button.dataset.action;

      if (action === 'copy-link') {
        const url = new URL(href, window.location.origin).href;
        await copyText(url);
        flashDone(button, statusEl, `Copied link to ${payload.name}`);
      } else if (action === 'download-image') {
        const canvas = renderLeaderCardCanvas(payload);
        triggerDownload(canvas.toDataURL('image/png'), `p95-bench-${payload.slug}.png`);
        flashDone(button, statusEl, `Downloaded image for ${payload.name}`);
      } else if (action === 'download-data') {
        const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: 'application/json' });
        const objectUrl = URL.createObjectURL(blob);
        triggerDownload(objectUrl, `p95-bench-${payload.slug}.json`);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        flashDone(button, statusEl, `Downloaded JSON data for ${payload.name}`);
      }
    });
  }
}
