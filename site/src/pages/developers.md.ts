import { canonicalUrl, REPO_URL, SITE_URL } from '../lib/seo.mjs';

export function GET() {
  const body = [
    '# P95 Bench Developer Portal',
    '',
    '> Quickstart guide for the `p95bench` CLI, zero-auth public endpoints, `Accept: text/markdown` negotiation, API key usage, and the local Docker demo-shop sandbox.',
    '',
    `- **Canonical URL**: ${canonicalUrl('/developers/')}`,
    `- **GitHub Repository**: ${REPO_URL}`,
    '',
    '## API Keys & Authentication',
    '- **No P95 Bench API key required**: All leaderboard pages, Markdown endpoints, `/llms.txt`, `/sitemap.xml`, `/rss.xml`, and GitHub raw results are 100% free and unauthenticated (MIT license).',
    '- **Bring your own provider key for local runs**: Set your model provider environment variable (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, etc.) when executing `p95bench run`. Synthetic offline tests (`pytest`) require no API keys.',
    '- **Optional spend guard**: Set `P95_BUDGET_LIMIT_USD` (up to $100) for a conservative list-price cap before generation.',
    '',
    '## Official CLI Quickstart (`p95bench`, Python 3.11+)',
    '```bash',
    `git clone ${REPO_URL}.git`,
    'cd p95-bench',
    "python -m pip install -e '.[dev]'",
    'pytest',
    'p95bench run --provider deepseek --model deepseek-flash --tasks packs/p95-core/tasks --out results/ --repeats 1',
    'p95bench score results/<run-dir>',
    '```',
    '',
    '## Local Docker Sandbox',
    '- Generated JMeter, k6, Locust, and Gatling scripts run inside isolated containers built from `workers/Dockerfile` against the deterministic demo shop in `sandbox/`.',
    '- Build the pinned worker image locally with `python -m p95bench.images build`.',
    '',
    '## Machine-Readable Endpoints',
    `- Send \`Accept: text/markdown\` to \`${SITE_URL}/\`, \`/tasks/\`, \`/developers/\`, \`/tools/<tool>/\`, or \`/models/<slug>/\` (returns \`Content-Type: text/markdown\` and \`Vary: Accept\`).`,
    `- \`${SITE_URL}/llms.txt\``,
    `- \`${SITE_URL}/sitemap.xml\``,
    `- \`${SITE_URL}/rss.xml\``,
    '',
  ].join('\n');

  return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
