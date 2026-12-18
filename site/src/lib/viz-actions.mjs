import { formatCost } from './board.mjs';
import { pointLabel } from './score-movement.mjs';

function triggerDownload(url, filename) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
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

function createFramedCanvas(width, height, title, subtitle) {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = '#0c0b10';
  ctx.fillRect(0, 0, width, height);

  const pad = 28;
  ctx.fillStyle = '#131219';
  ctx.strokeStyle = '#2b2835';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(pad, pad, width - pad * 2, height - pad * 2, 14);
  ctx.fill();
  ctx.stroke();

  const left = pad + 24;
  const right = width - pad - 24;

  ctx.fillStyle = '#f4f1ea';
  ctx.font = '600 20px "Bricolage Grotesque", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(title, left, pad + 36);

  if (subtitle) {
    ctx.fillStyle = '#6e6a7c';
    ctx.font = '400 12px "JetBrains Mono", monospace';
    ctx.fillText(subtitle, left, pad + 56);
  }

  ctx.fillStyle = '#d4ff3a';
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('P95 Bench · Core', right, pad + 36);

  ctx.strokeStyle = '#2b2835';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, pad + 70);
  ctx.lineTo(right, pad + 70);
  ctx.stroke();

  return { canvas, ctx, left, right, top: pad + 88, bottom: height - pad - 22 };
}

function renderBarsCanvas(payload, title, subtitle) {
  const items = payload.models ?? [];
  const rowH = 42;
  const width = 920;
  const height = Math.max(240, 140 + items.length * rowH);
  const { canvas, ctx, left, right, top } = createFramedCanvas(width, height, title, subtitle);
  const nameCol = 250;
  const scoreCol = 122;
  const trackX = left + nameCol + 16;
  const trackW = right - trackX - scoreCol - 14;

  items.forEach((item, index) => {
    const y = top + index * rowH;
    const gain = '#77e8ad';
    const loss = '#ffa56f';
    ctx.textAlign = 'left';
    ctx.font = '400 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#a39fb0';
    ctx.fillText(`#${item.rank}`, left, y + 15);
    if (item.rankChange) {
      ctx.fillStyle = item.rankChange > 0 ? gain : loss;
      ctx.fillText((item.rankChange > 0 ? '↑' : '↓') + Math.abs(item.rankChange), left + 32, y + 15);
    }
    ctx.fillStyle = '#f4f1ea';
    ctx.font = '400 14px "Bricolage Grotesque", sans-serif';
    ctx.fillText(item.name, left + 64, y + 15, nameCol - 64);
    if (item.version) {
      ctx.font = '400 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#a39fb0';
      ctx.fillText(item.version, left + 64, y + 29, nameCol - 64);
    }

    ctx.fillStyle = '#1d1b25';
    ctx.beginPath();
    ctx.roundRect(trackX, y + 2, trackW, 18, 3);
    ctx.fill();

    const pct = Math.max(0, Math.min(100, item.score)) / 100;
    ctx.fillStyle = item.color ?? '#d4ff3a';
    ctx.beginPath();
    ctx.roundRect(trackX, y + 2, Math.max(2, trackW * pct), 18, 3);
    ctx.fill();

    if (item.delta) {
      const previousX = trackX + trackW * item.previousScore / 100;
      const changeWidth = trackW * item.delta / 100;
      if (item.delta > 0) {
        ctx.fillStyle = gain;
        ctx.fillRect(previousX, y + 2, changeWidth, 18);
      } else {
        ctx.strokeStyle = loss;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(previousX, y + 2, changeWidth, 18);
        ctx.setLineDash([]);
      }
      ctx.fillStyle = '#f4f1ea';
      ctx.fillRect(previousX - 1, y - 1, 2, 24);
    }
    ctx.fillStyle = '#f4f1ea';
    ctx.font = '400 16px "Geist Pixel Grid", "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(item.score.toFixed(1), right - 72, y + 16);
    ctx.font = '400 12px "JetBrains Mono", monospace';
    ctx.fillStyle = item.delta > 0 ? gain : item.delta < 0 ? loss : '#a39fb0';
    if (item.delta || item.isNew) ctx.fillText(item.isNew ? 'New' : pointLabel(item.delta) + ' pts', right, y + 15);
  });

  return canvas;
}

function renderTableCanvas(payload, title, subtitle, kind) {
  const isAgent = kind === 'agent-table';
  const rows = isAgent ? (payload.rows ?? []) : (payload.models ?? []);
  const rowH = 34;
  const width = 980;
  const height = Math.max(240, 174 + rows.length * rowH);
  const { canvas, ctx, left, right, top } = createFramedCanvas(width, height, title, subtitle);

  const cols = isAgent
    ? [
        { label: 'System / model', x: left, align: 'left' },
        { label: 'First', x: right - 340, align: 'right' },
        { label: 'After repair', x: right - 245, align: 'right' },
        { label: 'Cost', x: right - 165, align: 'right' },
        { label: 'Tokens', x: right - 75, align: 'right' },
        { label: 'Turns', x: right, align: 'right' },
      ]
    : [
        { label: '#', x: left, align: 'left' },
        { label: 'Model', x: left + 34, align: 'left' },
        { label: 'Score', x: right - 360, align: 'right' },
        { label: 'JMeter', x: right - 290, align: 'right' },
        { label: 'k6', x: right - 220, align: 'right' },
        { label: 'Locust', x: right - 150, align: 'right' },
        { label: 'Gatling', x: right - 80, align: 'right' },
        { label: 'Cost', x: right, align: 'right' },
      ];

  ctx.font = '400 11.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#6e6a7c';
  for (const col of cols) {
    ctx.textAlign = col.align;
    ctx.fillText(col.label, col.x, top + 6);
  }

  const integer = new Intl.NumberFormat('en-US');
  rows.forEach((row, index) => {
    const y = top + 20 + index * rowH;
    ctx.strokeStyle = '#2b2835';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();

    const textY = y + 22;
    if (isAgent) {
      ctx.textAlign = 'left';
      ctx.font = '600 13.5px "Bricolage Grotesque", sans-serif';
      ctx.fillStyle = row.system ? '#d4ff3a' : '#f4f1ea';
      ctx.fillText(row.name, cols[0].x, textY);

      ctx.font = '400 13px "JetBrains Mono", monospace';
      ctx.fillStyle = '#f4f1ea';
      const values = [
        row.first.toFixed(1),
        row.after.toFixed(1),
        formatCost(row.cost),
        integer.format(row.output),
        integer.format(row.turns),
      ];
      values.forEach((val, idx) => {
        ctx.textAlign = 'right';
        ctx.fillText(val, cols[idx + 1].x, textY);
      });
    } else {
      ctx.font = '400 12.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#6e6a7c';
      ctx.fillText(String(row.rank), cols[0].x, textY);

      ctx.fillStyle = row.color ?? '#d4ff3a';
      ctx.fillRect(cols[1].x, textY - 9, 8, 8);

      ctx.font = '500 13.5px "Bricolage Grotesque", sans-serif';
      ctx.fillStyle = '#f4f1ea';
      ctx.fillText(`${row.name}`, cols[1].x + 16, textY);

      ctx.font = '400 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#d4ff3a';
      ctx.fillText(row.score.toFixed(1), cols[2].x, textY);

      ctx.fillStyle = '#f4f1ea';
      const toolVals = [row.tool_scores?.jmeter, row.tool_scores?.k6, row.tool_scores?.locust, row.tool_scores?.gatling];
      toolVals.forEach((val, idx) => {
        ctx.fillText(Number.isFinite(val) ? val.toFixed(1) : '—', cols[idx + 3].x, textY);
      });
      ctx.fillText(formatCost(row.cost_usd), cols[7].x, textY);
    }
  });

  return canvas;
}

function renderLiveCanvas(section, title, subtitle) {
  const source = section.querySelector('canvas');
  if (!source) return null;
  const width = 980;
  const contentW = width - 104;
  const aspect = source.height > 0 && source.width > 0 ? source.height / source.width : 0.56;
  const contentH = Math.round(contentW * aspect);
  const height = contentH + 148;
  const { canvas, ctx, left, top } = createFramedCanvas(width, height, title, subtitle);
  ctx.drawImage(source, left, top, contentW, contentH);
  return canvas;
}

async function renderSvgCanvas(section, title, subtitle) {
  const svg = section.querySelector('svg.scatter');
  if (!svg) return null;
  const clone = svg.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = [
    'line { stroke: #2b2835; }',
    'text { fill: #6e6a7c; font-family: "JetBrains Mono", monospace; font-size: 11px; }',
    '.point-label { fill: #f4f1ea; font-family: "Bricolage Grotesque", sans-serif; font-size: 13px; paint-order: stroke; stroke: #131219; stroke-width: 3px; }',
    '.label-leader { stroke: #6e6a7c; stroke-width: 1px; opacity: 0.65; }',
    '.best-value-star { opacity: 0; }',
  ].join('\n');
  clone.prepend(style);

  const viewBox = (svg.getAttribute('viewBox') || '0 0 960 340').split(/\s+/).map(Number);
  const vbW = viewBox[2] || 960;
  const vbH = viewBox[3] || 340;
  clone.setAttribute('width', String(vbW));
  clone.setAttribute('height', String(vbH));

  const xml = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = svgUrl;
    });
    const width = 980;
    const contentW = width - 104;
    const contentH = Math.round(contentW * (vbH / vbW));
    const height = contentH + 148;
    const { canvas, ctx, left, top } = createFramedCanvas(width, height, title, subtitle);
    ctx.drawImage(img, left, top, contentW, contentH);
    return canvas;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function initVizActions(root = document) {
  if (root._vizActionsBound) return;
  root._vizActionsBound = true;

  let statusEl = root.querySelector('#viz-actions-status');
  if (!statusEl && root.body) {
    statusEl = document.createElement('p');
    statusEl.id = 'viz-actions-status';
    statusEl.setAttribute('role', 'status');
    statusEl.setAttribute('aria-live', 'polite');
    statusEl.className = 'visually-hidden';
    root.body.append(statusEl);
  }

  root.addEventListener('click', async event => {
    const button = event.target.closest('[data-viz-actions] button[data-action]');
    if (!button) return;
    const group = button.closest('[data-viz-actions]');
    const section = group.closest('section');
    const action = button.dataset.action;
    const id = group.dataset.vizId || section?.id || '';
    const title = group.dataset.vizTitle || 'P95 Bench';
    const subtitle = group.dataset.vizSubtitle || '';
    const filename = group.dataset.vizFilename || `p95-bench-${id || 'data'}`;
    const kind = group.dataset.vizKind || 'bars';

    let payload = {};
    try {
      payload = JSON.parse(group.dataset.vizData || '{}');
    } catch {
      payload = {};
    }

    if (action === 'copy-link') {
      const hash = id ? `#${id}` : '';
      const url = `${window.location.origin}${window.location.pathname}${hash}`;
      await copyText(url);
      flashDone(button, statusEl, `Copied link to ${title}`);
    } else if (action === 'download-image') {
      let canvas = null;
      if (kind === 'bars') canvas = renderBarsCanvas(payload, title, subtitle);
      else if (kind === 'table' || kind === 'agent-table') canvas = renderTableCanvas(payload, title, subtitle, kind);
      else if (kind === 'canvas' && section) canvas = renderLiveCanvas(section, title, subtitle);
      else if (kind === 'svg' && section) canvas = await renderSvgCanvas(section, title, subtitle);
      if (canvas) {
        triggerDownload(canvas.toDataURL('image/png'), `${filename}.png`);
        flashDone(button, statusEl, `Downloaded image for ${title}`);
      }
    } else if (action === 'download-data') {
      const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: 'application/json' });
      const objectUrl = URL.createObjectURL(blob);
      triggerDownload(objectUrl, `${filename}.json`);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      flashDone(button, statusEl, `Downloaded JSON data for ${title}`);
    }
  });
}
