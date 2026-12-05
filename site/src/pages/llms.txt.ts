import data from '../data/leaderboard-p95-core.json';
import { boardModels, boardTasks, toolLabel, TOOLS } from '../lib/board.mjs';
import { modelSlug } from '../lib/scores.mjs';
import { canonicalUrl, REPO_URL, SITE_URL } from '../lib/seo.mjs';

export function GET() {
  const models = boardModels(data);
  const tasks = boardTasks(data);
  const taskTotal = tasks.length * TOOLS.length;
  const rows = models.map((m, i) => {
    const slug = modelSlug(m.key.split('/').slice(1).join('/'));
    const avgSec = m.latency ? `${Math.round(m.latency / m.taskCount)}s/task` : 'n/a';
    const avgCost = `$${(m.cost / m.taskCount).toFixed(3)}/task`;
    return `${i + 1}. [**${m.name}**](${canonicalUrl(`/models/${slug}/`)}) (${m.providerLabel}) — Score: ${m.score.toFixed(1)}/100 | Quality: ${m.quality.toFixed(1)}/100 | Speed: ${avgSec} | Cost: $${m.cost.toFixed(2)} (${avgCost})`;
  });

  const body = [
    '# P95 Bench',
    '',
    `> Open-source benchmark measuring how well AI language models write, fix, and analyse performance tests in JMeter, k6, Locust, and Gatling (${tasks.length} scenarios × ${TOOLS.length} tools = ${taskTotal} executable tasks).`,
    '',
    '## Free & Self-Serve Access',
    '- **Free & Open Source (MIT)**: All leaderboard results, task packs, and benchmark code are free with no account, login, API key, or sales form required.',
    '- **Official CLI (`p95bench`)**: Install from GitHub (`python -m pip install -e .`) and run `p95bench run` / `p95bench score` against the included local Docker demo-shop sandbox (`sandbox/`, `workers/Dockerfile`).',
    '- **Markdown Content Negotiation**: Send `Accept: text/markdown` to `/`, `/tasks/`, `/developers/`, `/tools/<tool>/`, or `/models/<slug>/` to receive clean Markdown (`Vary: Accept`).',
    '',
    '## Key Pages',
    `- [Leaderboard & 3D Pareto Chamber](${SITE_URL}/): Live model rankings, per-tool scores, and Speed/Cost/Quality tradeoffs.`,
    `- [Developer Portal & CLI Quickstart](${canonicalUrl('/developers/')}): \`p95bench\` CLI setup, provider API keys, local Docker sandbox, and Markdown endpoints.`,
    `- [Public Task Catalog](${canonicalUrl('/tasks/')}): All ${tasks.length} public performance engineering scenarios and grading rubrics.`,
    ...TOOLS.map(t => `- [Best AI Models for ${toolLabel(t)}](${canonicalUrl(`/tools/${t}/`)}): Dedicated ${toolLabel(t)} leaderboard and costs.`),
    `- [About](${canonicalUrl('/about/')}) · [Contact](${canonicalUrl('/contact/')}) · [Privacy](${canonicalUrl('/privacy/')})`,
    `- [RSS Feed](${SITE_URL}/rss.xml): Feed of newly published model benchmark runs.`,
    `- [Source & Raw Runs on GitHub](${REPO_URL}): Complete harness, graders, and reproducible run logs.`,
    '',
    '## Scoring & Metrics',
    '- **Overall Score**: 95% weighted checkpoint quality (Repair 25%, Correlation 25%, Workload 20%, Migration 15%, Analysis 15%) + 5% efficiency (output tokens and provider API latency).',
    '- **Speed**: Average accepted-response provider API latency per task (excluding retry backoff and container execution time).',
    '- **Cost**: List-price USD estimate from provider-reported token usage across all 104 tasks plus recorded repair turns.',
    '',
    `## Current Core Rankings (${data.pack_id}, ${models.length} models)`,
    ...rows,
    '',
  ].join('\n');

  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
