import data from '../data/leaderboard-p95-core.json';
import { boardModels, TOOLS } from '../lib/board.mjs';
import { modelSlug } from '../lib/scores.mjs';
import { canonicalUrl } from '../lib/seo.mjs';

export function GET() {
  const latest = data.models.map(m => m.run_date).filter(Boolean).sort().at(-1);
  const lastmod = latest ? new Date(latest).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
  const models = boardModels(data);
  const urls = [
    { loc: canonicalUrl('/'), priority: '1.0', changefreq: 'weekly' },
    { loc: canonicalUrl('/tasks/'), priority: '0.8', changefreq: 'monthly' },
    { loc: canonicalUrl('/developers/'), priority: '0.8', changefreq: 'monthly' },
    { loc: canonicalUrl('/about/'), priority: '0.6', changefreq: 'monthly' },
    { loc: canonicalUrl('/contact/'), priority: '0.5', changefreq: 'yearly' },
    { loc: canonicalUrl('/privacy/'), priority: '0.4', changefreq: 'yearly' },
    ...TOOLS.map(t => ({ loc: canonicalUrl(`/tools/${t}/`), priority: '0.8', changefreq: 'weekly' })),
    ...models.map(m => ({
      loc: canonicalUrl(`/models/${modelSlug(m.key.split('/').slice(1).join('/'))}/`),
      priority: '0.7',
      changefreq: 'weekly',
    })),
  ];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(u => `  <url><loc>${u.loc}</loc><lastmod>${lastmod}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`),
    '</urlset>',
  ].join('\n');

  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
