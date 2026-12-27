import { boards, reasons, sections } from '../site/src/lib/feedback.mjs';

const periods = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' };
const filters = { all: 'All leaderboards', ...boards };
const percent = (part, total) => total ? Math.round(100 * part / total) + '%' : 'N/A';

function options(labels, selected) {
  return Object.entries(labels).map(([key, label]) =>
    `<option value="${key}" ${key === selected ? 'selected' : ''}>${label}</option>`).join('');
}

function counts(rows) {
  let up = 0;
  let down = 0;
  for (const row of rows) {
    if (row.vote === 'up') up += row.n;
    else down += row.n;
  }
  return { up, down, total: up + down };
}

function breakdown(rows, field, labels) {
  return `<table>
    <thead><tr><th>${field === 'board' ? 'Leaderboard' : 'Section'}</th><th>Yes</th><th>No</th><th>Useful</th></tr></thead>
    <tbody>${Object.entries(labels).map(([key, label]) => {
      const { up, down, total } = counts(rows.filter(row => row[field] === key));
      return `<tr><th scope="row">${label}</th><td>${up}</td><td>${down}</td><td>${percent(up, total)}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function trend(rows, days, now) {
  const series = Array.from({ length: days }, (_, i) => {
    const date = new Date(now - (days - i - 1) * 86400000).toISOString().slice(0, 10);
    return { date, ...counts(rows.filter(row => row.day === date)) };
  });
  const peak = Math.max(1, ...series.map(day => day.total));
  return `<div class="chart">${series.map(({ date, up, down }) => {
    const label = `${date} · ${up} useful · ${down} not useful`;
    return `<div role="img" aria-label="${label}" title="${label}">
      <i style="height:${100 * down / peak}%"></i><i style="height:${100 * up / peak}%"></i></div>`;
  }).join('')}</div><div class="dates"><span>${series[0].date}</span><span>${series.at(-1).date}</span></div>`;
}

function reasonList(rows, vote) {
  return reasons[vote].map(label => {
    const { total } = counts(rows.filter(row => row.reason === label && row.vote === vote));
    return `<div class="reason"><span>${label}</span><b>${total}</b></div>`;
  }).join('');
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function requestedModels(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.model.toLowerCase();
    let group = groups.get(key);
    if (!group) {
      group = { name: row.model, total: 0, down: 0, spellings: new Map() };
      groups.set(key, group);
    }
    group.total += row.n;
    if (row.vote === 'down') group.down += row.n;
    group.spellings.set(row.model, (group.spellings.get(row.model) ?? 0) + row.n);
  }
  for (const group of groups.values()) {
    let mostRows = 0;
    for (const [name, n] of group.spellings) {
      if (n > mostRows) {
        group.name = name;
        mostRows = n;
      }
    }
  }
  return [...groups.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export async function dashboard(db, params) {
  const board = Object.hasOwn(filters, params.get('board')) ? params.get('board') : 'all';
  const days = Object.hasOwn(periods, params.get('days')) ? params.get('days') : '30';
  const now = Date.now();
  const start = new Date(now - (Number(days) - 1) * 86400000).toISOString().slice(0, 10);
  const { results } = await db.prepare(`
    SELECT day, board, section, vote, reason, count(*) AS n FROM feedback
    WHERE day >= ? AND (? = 'all' OR board = ?)
    GROUP BY day, board, section, vote, reason
  `).bind(start, board, board).all();
  const { results: modelResults } = await db.prepare(`
    SELECT model, vote, count(*) AS n FROM feedback
    WHERE model IS NOT NULL AND day >= ? AND (? = 'all' OR board = ?)
    GROUP BY model, vote
  `).bind(start, board, board).all();
  const allModels = requestedModels(modelResults);
  const modelTotal = allModels.reduce((sum, model) => sum + model.total, 0);
  const models = allModels.slice(0, 25);
  const { up, down, total } = counts(results);
  const answered = counts(results.filter(row => row.reason)).total;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>P95 Bench · Feedback</title>
<style>
*{box-sizing:border-box}
body{margin:0 auto;padding:36px 4vw 70px;max-width:1140px;background:#0c0b10;color:#f4f1ea;font:15px/1.5 system-ui,sans-serif;color-scheme:dark;font-variant-numeric:tabular-nums}
header,form,.dates,.reason{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
header{border-bottom:1px solid #302d39;padding-bottom:18px}
form{justify-content:start}
select,button{border:1px solid #44404f;background:#1c1923;color:inherit;padding:10px;font:inherit;border-radius:8px}
button{background:#d4ff3a;color:#0c0b10;font-weight:650;cursor:pointer}
h1{font-size:clamp(26px,5vw,42px);letter-spacing:-.045em;line-height:1.15;margin:28px 0 8px}
h2{font-size:17px;margin:0 0 12px}
p,.dates,small,thead{color:#b7b3c3}
p{margin:0 0 24px}
.logo{font-size:19px;letter-spacing:-.04em}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.metrics{grid-template-columns:repeat(4,minmax(0,1fr))}
section{padding:clamp(12px,2vw,24px);border:1px solid #302d39;background:#14121a;border-radius:14px}
.wide{margin:14px 0}
strong{display:block;font-size:clamp(28px,4vw,46px);letter-spacing:-.04em}
.up,.logo span{color:#d4ff3a}
.down{color:#ff9481}
.chart{display:flex;gap:clamp(1px,.28vw,5px);height:150px;background:repeating-linear-gradient(#292633 0 1px,transparent 1px 25%);border-bottom:1px solid #484452}
.chart div{flex:1;display:flex;flex-direction:column;justify-content:end;align-items:center}
.chart div:hover{background:#ffffff12}
i{display:block;background:#ff9481;width:100%;max-width:44px}
i+i{background:#d4ff3a}
.dates{margin-top:8px;font:12px monospace}
table{width:100%;border-collapse:collapse}
th,td{text-align:right;padding:9px 3px;font-weight:400}
th:first-child{text-align:left}
.reason,tbody tr{border-top:1px solid #302d39}
.reason{padding:10px 0}
@media(max-width:760px){.grid{grid-template-columns:1fr}.metrics{grid-template-columns:1fr 1fr}body{font-size:14px;padding-top:20px}}
</style></head>
<body><header><b class="logo"><span>P95</span> Bench / Feedback</b>
<form><select aria-label="Leaderboard" name="board">${options(filters, board)}</select>
<select aria-label="Period" name="days">${options(periods, days)}</select><button>Apply</button></form></header>
<main><h1>Was P95 Bench useful?</h1>
<p>${total ? 'One current vote per browser, grouped by the day it was cast or changed.' : 'No votes yet for this selection.'}</p>
<div class="grid metrics">
<section>Useful share<strong class="up">${percent(up, total)}</strong></section>
<section>Votes<strong>${total}</strong></section>
<section>Useful<strong class="up">${up}</strong></section>
<section>Not useful<strong class="down">${down}</strong></section>
</div>
<section class="wide"><h2>Daily votes · UTC</h2><p><span class="up">Useful</span> &nbsp; <span class="down">Not useful</span></p>
${trend(results, Number(days), now)}</section>
<div class="grid">
<section><h2>Where people voted</h2>${breakdown(results, 'section', sections)}</section>
<section><h2>By leaderboard</h2>${breakdown(results, 'board', boards)}</section>
</div>
<section class="wide"><h2>Optional reasons · ${answered} of ${total} votes</h2>
<div class="grid"><div><h3 class="up">Useful</h3>${reasonList(results, 'up')}</div>
<div><h3 class="down">Not useful</h3>${reasonList(results, 'down')}</div></div></section>
<section class="wide"><h2>Requested models · ${modelTotal} requests</h2>
${modelTotal ? `<table><thead><tr><th>Model</th><th>Requests</th><th>Thumbs down</th></tr></thead>
<tbody>${models.map(model => `<tr><th scope="row">${escapeHtml(model.name)}</th><td>${model.total}</td><td>${model.down}</td></tr>`).join('')}</tbody></table>`
    : '<p>No model requests yet.</p>'}</section>
</main></body></html>`;
}
