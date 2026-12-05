import { canonicalUrl, CONTACT_EMAIL, REPO_URL } from '../lib/seo.mjs';

export function GET() {
  const body = [
    '# Privacy Policy · P95 Bench',
    '',
    '> P95 Bench (`p95.qainsights.com`), operated by QAInsights, is a public, static open-source benchmark site designed to minimize data collection.',
    '',
    `- **Canonical URL**: ${canonicalUrl('/privacy/')}`,
    '',
    '## Data We Do Not Collect',
    '- No user accounts, logins, or P95 Bench API keys are required.',
    '- No advertising trackers, third-party tracking cookies, or personal data sales.',
    '- When running the `p95bench` CLI locally, your provider API keys and outputs remain on your own machine.',
    '',
    '## Infrastructure & External Links',
    '- Hosted on Cloudflare Pages, which processes standard HTTP request metadata transiently for TLS, DDoS protection, and reliability.',
    `- External links (such as ${REPO_URL} and Buy Me a Coffee) are governed by their own privacy policies.`,
    `- Privacy questions: ${CONTACT_EMAIL}`,
    '',
  ].join('\n');

  return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
