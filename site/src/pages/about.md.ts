import { canonicalUrl, REPO_URL } from '../lib/seo.mjs';

export function GET() {
  const body = [
    '# About P95 Bench',
    '',
    '> P95 Bench is an open-source benchmark maintained by QAInsights to measure how reliably AI language models author, repair, migrate, correlate, and analyse real performance tests across Apache JMeter, Grafana k6, Locust, and Gatling.',
    '',
    `- **Canonical URL**: ${canonicalUrl('/about/')}`,
    `- **Maintainer**: QAInsights (United States) · ${REPO_URL}`,
    '',
    '## Why Executable Performance Testing?',
    '- Every generated script executes in an isolated Docker container against a deterministic demo shop and is scored by reproducible checkpoint assertions.',
    '- Models are evaluated simultaneously on weighted checkpoint quality, provider list-price USD cost, and accepted-response API latency.',
    '',
    '## Open-Source Governance & Provenance',
    '- Licensed under MIT with full harness, task packs, graders, sandbox containers, and raw per-task attempts published on GitHub.',
    `- See the [Developer Portal](${canonicalUrl('/developers/')}) or [Contact](${canonicalUrl('/contact/')}) for details.`,
    '',
  ].join('\n');

  return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
