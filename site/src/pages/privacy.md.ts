import { canonicalUrl, CONTACT_EMAIL, REPO_URL } from '../lib/seo.mjs';

export function GET() {
  const body = [
    '# Privacy Policy · P95 Bench',
    '',
    '> P95 Bench (`p95.qainsights.com`), operated by QAInsights, is a public open-source benchmark site designed to minimize data collection.',
    '',
    '## Optional feedback',
    'When you vote, your browser saves a random ID and your selection in local storage so you can change or undo it across leaderboards. We store a hash of that ID, your vote, the leaderboard, section, UTC date and optional reason in Cloudflare D1. Selecting the same thumb again deletes your vote. Clearing browser storage removes your ability to change that vote. We use the request IP for rate limiting and exclude it from vote records.',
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
