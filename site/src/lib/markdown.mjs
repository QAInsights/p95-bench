import { categoryBlurbs, categoryLabels, formatCost, reasoningLabel, taskCode, toolLabel, TOOLS } from './board.mjs';
import { attemptFraction, modelSlug } from './scores.mjs';
import { canonicalUrl, REPO_URL, SITE_URL } from './seo.mjs';

const mean = values => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

function toolScore(model, tool) {
  const v = mean(model.tasks.filter(a => a.tool === tool).map(a => attemptFraction(a, 'repair')).filter(x => x !== null));
  return v === null ? null : 100 * v;
}

export function renderHomeMarkdown({ data, models, tasks }) {
  const taskTotal = tasks.length * TOOLS.length;
  const totalCost = models.reduce((sum, m) => sum + (Number.isFinite(m.cost) ? m.cost : 0), 0);
  const runDate = data.models.map(m => m.run_date).filter(Boolean).sort().at(-1);
  const updated = runDate ? new Date(runDate).toISOString().slice(0, 10) : 'n/a';
  const leader = models[0];

  const rows = models.map((m, i) => {
    const slug = modelSlug(m.key.split('/').slice(1).join('/'));
    const avgSec = m.latency ? `${Math.round(m.latency / m.taskCount)}s` : 'n/a';
    const perTool = TOOLS.map(t => {
      const s = toolScore(m, t);
      return s === null ? '—' : s.toFixed(1);
    }).join(' | ');
    return `| ${i + 1} | [${m.name}](${canonicalUrl(`/models/${slug}/`)}) | ${m.providerLabel} | ${m.score.toFixed(1)} | ${perTool} | ${formatCost(m.cost)} | ${avgSec} |`;
  });

  return [
    '# P95 Bench',
    '',
    `> Open-source (MIT) benchmark measuring how well AI language models write, fix, and analyse performance tests in JMeter, k6, Locust, and Gatling (${tasks.length} scenarios × ${TOOLS.length} tools = ${taskTotal} executable tasks).`,
    '',
    `- **Canonical URL**: ${SITE_URL}/`,
    `- **Pack**: \`${data.pack_id}\` · **Models**: ${models.length} · **Tasks**: ${taskTotal} · **Updated**: ${updated}`,
    `- **Total Published Run Cost**: ${formatCost(totalCost)} (list-price token usage across ${models.length} models)`,
    ...(leader ? [`- **Current Leader**: ${leader.name} (${leader.providerLabel}) — ${leader.score.toFixed(1)}/100 at ${formatCost(leader.cost)}`] : []),
    '',
    '## Free & Self-Serve Access',
    '- **100% Free & Open Source (MIT)**: No account, no login, no proprietary API key, and no "contact sales" form required.',
    '- **Direct Machine-Readable Endpoints**: Use the OpenAPI 3.1 spec at [`/openapi.json`](https://p95.qainsights.com/openapi.json) and JSON API (`/api/v1/leaderboard`, `/api/v1/tasks`, `/api/v1/tools/{tool}`, `/api/v1/models/{slug}`), request any page with `Accept: text/markdown`, or fetch [`/llms.txt`](https://p95.qainsights.com/llms.txt), [`/rss.xml`](https://p95.qainsights.com/rss.xml), and [`/sitemap.xml`](https://p95.qainsights.com/sitemap.xml) directly without authentication.',
    `- **Local Docker Sandbox**: Clone [${REPO_URL}](${REPO_URL}) to run tasks locally against the included containerized demo shop (\`sandbox/\` and \`workers/Dockerfile\`) using your own model provider key.`,
    '',
    `## Leaderboard (${data.pack_id})`,
    '',
    '| # | Model | Provider | Overall / 100 | JMeter | k6 | Locust | Gatling | Total Cost | Avg API Time |',
    '|---:|---|---|---:|---:|---:|---:|---:|---:|---:|',
    ...rows,
    '',
    '## Dedicated Pages',
    `- [Developer Portal & CLI Quickstart](${canonicalUrl('/developers/')}): \`p95bench\` CLI, API keys, Docker sandbox, and Markdown endpoints.`,
    `- [Public Task Catalog](${canonicalUrl('/tasks/')}): All ${tasks.length} public scenarios and grading checks.`,
    ...TOOLS.map(t => `- [Best AI Models for ${toolLabel(t)}](${canonicalUrl(`/tools/${t}/`)})`),
    `- [About](${canonicalUrl('/about/')}) · [Contact](${canonicalUrl('/contact/')}) · [Privacy](${canonicalUrl('/privacy/')})`,
    `- [Source & Raw Runs on GitHub](${REPO_URL})`,
    '',
    '## Methodology',
    `- ${tasks.length} public scenarios across ${Object.keys(data.weights).length} categories (Repair 25%, Correlation 25%, Workload 20%, Migration 15%, Analysis 15%), each written for JMeter, k6, Locust, and Gatling.`,
    '- Each model answers every task through the provider API in its standard reasoning mode, with one allowed repair round if a script fails to compile or run.',
    '- Scripts execute in isolated Docker containers against a deterministic demo shop; identical graders score every tool.',
    '- Overall Score = 95% weighted checkpoint quality + 5% efficiency (output tokens and provider API latency).',
    '',
  ].join('\n');
}

export function renderTasksMarkdown({ data, tasks }) {
  const categories = Object.keys(data.weights);
  const sections = categories.flatMap(category => {
    const group = tasks.filter(t => t.category === category);
    return [
      `## ${categoryLabels[category]} (${group.length} tasks · ${data.weights[category]}% weight)`,
      '',
      categoryBlurbs[category],
      '',
      '| Code | Task | Summary | Checks |',
      '|---|---|---|---|',
      ...group.map(t => `| \`${taskCode(t.id)}\` | ${t.label} | ${t.summary} | ${t.checks.length ? t.checks.join(' → ') : 'JSON fields'} |`),
      '',
    ];
  });

  return [
    `# P95 Bench Core Tasks (${tasks.length} scenarios × ${TOOLS.length} tools = ${tasks.length * TOOLS.length} tasks)`,
    '',
    `> All ${tasks.length} public performance testing scenarios in \`${data.pack_id}\`, each written for JMeter, k6, Locust, and Gatling.`,
    '',
    `- **Canonical URL**: ${canonicalUrl('/tasks/')}`,
    `- **Task Definitions on GitHub**: ${REPO_URL}/tree/main/packs/p95-core/tasks`,
    '',
    ...sections,
  ].join('\n');
}

export function renderToolMarkdown({ data, tool, models, tasks }) {
  const label = toolLabel(tool);
  const ranked = models.map(m => {
    const s = toolScore(m, tool);
    return {
      ...m,
      slug: modelSlug(m.key.split('/').slice(1).join('/')),
      toolScore: s ?? 0,
      toolCost: m.toolCosts[tool] ?? null,
      avgSec: m.latency ? Math.round(m.latency / m.taskCount) : null,
    };
  }).sort((a, b) => b.toolScore - a.toolScore || (a.toolCost ?? Infinity) - (b.toolCost ?? Infinity));

  const rows = ranked.map((m, i) =>
    `| ${i + 1} | [${m.name}](${canonicalUrl(`/models/${m.slug}/`)}) | ${m.providerLabel} | ${m.toolScore.toFixed(1)} | ${m.score.toFixed(1)} | ${formatCost(m.toolCost)} | ${m.avgSec ? `${m.avgSec}s/task` : '—'} |`
  );

  return [
    `# Best AI Models for ${label} · P95 Bench`,
    '',
    `> ${ranked.length} models evaluated across ${tasks.length} executable ${label} performance testing tasks in \`${data.pack_id}\`.`,
    '',
    `- **Canonical URL**: ${canonicalUrl(`/tools/${tool}/`)}`,
    `- **Full Leaderboard**: ${SITE_URL}/`,
    '',
    `| # | Model | Provider | ${label} Score | Overall | ${label} Cost | Avg Speed |`,
    '|---:|---|---|---:|---:|---:|---:|',
    ...rows,
    '',
  ].join('\n');
}

export function renderModelMarkdown({ data, model, rank, total, isPareto }) {
  const slug = modelSlug(model.key.split('/').slice(1).join('/'));
  const avgSec = model.latency ? `${(model.latency / model.taskCount).toFixed(1)}s` : 'n/a';
  const toolRows = TOOLS.map(t => {
    const s = toolScore(model, t);
    return `| [${toolLabel(t)}](${canonicalUrl(`/tools/${t}/`)}) | ${s === null ? '—' : s.toFixed(1)} | ${formatCost(model.toolCosts[t])} |`;
  });
  const catRows = Object.entries(model.categories).map(([cat, val]) => `| ${categoryLabels[cat] ?? cat} | ${val.toFixed(1)} |`);

  return [
    `# #${rank} ${model.name} · P95 Bench`,
    '',
    `> ${model.providerLabel}${model.reasoningMode ? ` · ${reasoningLabel(model.reasoningMode)}` : ''}${isPareto ? ' · 3D Pareto Optimal' : ''} · Ranked #${rank}/${total} across ${model.taskCount} executable \`${data.pack_id}\` tasks.`,
    '',
    `- **Canonical URL**: ${canonicalUrl(`/models/${slug}/`)}`,
    `- **Model Key**: \`${model.key}\``,
    `- **Overall Score**: ${model.score.toFixed(1)} / 100`,
    `- **Quality Score**: ${model.quality.toFixed(1)} / 100`,
    `- **Average API Time / Task**: ${avgSec}`,
    `- **Total Cost**: ${formatCost(model.cost)} ($${(model.cost / model.taskCount).toFixed(3)}/task)`,
    '',
    '## Per-Tool Breakdown (26 tasks per tool)',
    '',
    '| Tool | Score / 100 | Tool Cost |',
    '|---|---:|---:|',
    ...toolRows,
    '',
    '## Category Scores',
    '',
    '| Category | Score / 100 |',
    '|---|---:|',
    ...catRows,
    '',
  ].join('\n');
}
