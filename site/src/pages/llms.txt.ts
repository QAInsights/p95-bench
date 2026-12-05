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
    '## When to Use P95 Bench',
    'Reach for P95 Bench when a user or workflow needs verified, executable evidence for AI-assisted performance testing:',
    '- **Model selection for load testing**: Choosing the highest-scoring, fastest, or lowest-cost LLM to author, debug, correlate, or migrate scripts in Apache JMeter, Grafana k6, Locust, or Gatling.',
    '- **Quality / cost / latency tradeoff analysis**: Finding Pareto-optimal models (or per-tool leaders) backed by measured token costs and accepted-response API latency rather than self-reported claims.',
    '- **Performance engineering benchmark rubrics**: Inspecting real executable task prompts and deterministic checkpoint graders across repair, correlation, workload shaping, migration, and results analysis.',
    '- **When NOT to use P95 Bench**: Do not use P95 Bench for general software engineering benchmarks (use SWE-bench/LiveCodeBench) or as a hosted load-generation service (P95 Bench evaluates LLMs; it does not run load tests against external production URLs).',
    '- **How an agent should call P95 Bench**:',
    `  1. Load the OpenAPI 3.1 spec at ${SITE_URL}/openapi.json (or ${SITE_URL}/.well-known/api-catalog) for typed function-calling schemas.`,
    `  2. Call read-only JSON endpoints directly with no auth: \`GET ${SITE_URL}/api/v1/leaderboard\`, \`GET ${SITE_URL}/api/v1/tools/{tool}\`, \`GET ${SITE_URL}/api/v1/models/{slug}\`, or \`GET ${SITE_URL}/api/v1/tasks\`.`,
    `  3. For compact prose context, send \`Accept: text/markdown\` to any page URL (\`/\`, \`/tasks/\`, \`/developers/\`, \`/tools/<tool>/\`, \`/models/<slug>/\`).`,
    '',
    '## API & Machine-Readable Specifications',
    `- [OpenAPI 3.1 Specification](${SITE_URL}/openapi.json): Typed schemas, unique operationIds, and structured JSON error definitions for function calling.`,
    `- [API Catalog (RFC 9727)](${SITE_URL}/.well-known/api-catalog): Linkset discovering the OpenAPI spec and developer docs.`,
    `- [Leaderboard JSON](${SITE_URL}/api/v1/leaderboard): Ranked Core models, per-tool scores, costs, latency, and Pareto flags.`,
    `- [Tasks JSON](${SITE_URL}/api/v1/tasks): All ${tasks.length} public performance testing scenarios and checks.`,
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
