import { canonicalUrl, CONTACT_EMAIL, REPO_URL } from '../lib/seo.mjs';

export function GET() {
  const body = [
    '# Contact P95 Bench',
    '',
    '> P95 Bench is maintained by QAInsights (United States). All benchmark data and tooling are free and self-serve without a sales form.',
    '',
    `- **Canonical URL**: ${canonicalUrl('/contact/')}`,
    `- **Email**: ${CONTACT_EMAIL}`,
    `- **GitHub Issues**: ${REPO_URL}/issues`,
    '- **Website**: https://qainsights.com',
    '- **Location**: United States',
    '',
    '## Self-Serve Links',
    `- [Developer Portal & CLI](${canonicalUrl('/developers/')})`,
    `- [Public Task Catalog](${canonicalUrl('/tasks/')})`,
    `- [Privacy Policy](${canonicalUrl('/privacy/')})`,
    '',
  ].join('\n');

  return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
