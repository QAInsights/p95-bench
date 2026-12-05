export const SITE_URL = (import.meta.env?.PUBLIC_SITE_URL || 'https://p95.qainsights.com').replace(/\/$/, '');
export const REPO_URL = 'https://github.com/QAInsights/p95-bench';
export const CONTACT_EMAIL = 'contact@qainsights.com';

export function canonicalUrl(pathname = '/') {
  const clean = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const hasExtension = /\/[^/]+\.[a-z0-9]+$/i.test(clean);
  const normalized = clean === '/' || clean.endsWith('/') || hasExtension ? clean : `${clean}/`;
  return `${SITE_URL}${normalized}`;
}

export function organizationJsonLd() {
  return {
    '@type': 'Organization',
    '@id': `${SITE_URL}/#organization`,
    name: 'QAInsights',
    url: 'https://qainsights.com',
    sameAs: [REPO_URL, 'https://github.com/QAInsights'],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'technical support',
      email: CONTACT_EMAIL,
      url: canonicalUrl('/contact/'),
      availableLanguage: 'English',
    },
    address: {
      '@type': 'PostalAddress',
      addressCountry: 'US',
    },
  };
}

export function homeJsonLd({ models, taskTotal, scenarioCount, runDate }) {
  const leader = models[0];
  const modified = runDate ? new Date(runDate).toISOString().slice(0, 10) : undefined;
  const orgId = `${SITE_URL}/#organization`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationJsonLd(),
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: 'P95 Bench',
        description: 'Open-source benchmark measuring how well AI language models write, fix, and analyse performance tests in JMeter, k6, Locust, and Gatling.',
        publisher: { '@id': orgId },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${SITE_URL}/#software`,
        name: 'P95 Bench',
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Linux, macOS, Windows',
        url: `${SITE_URL}/`,
        installUrl: REPO_URL,
        softwareHelp: { '@type': 'CreativeWork', url: canonicalUrl('/developers/') },
        description: `Free, open-source (MIT) performance testing benchmark CLI (p95bench) and local Docker sandbox evaluating AI models across ${scenarioCount} scenarios × 4 tools (${taskTotal} executable tasks in JMeter, k6, Locust, and Gatling).`,
        license: 'https://opensource.org/licenses/MIT',
        isAccessibleForFree: true,
        sameAs: [REPO_URL],
        author: { '@id': orgId },
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          url: REPO_URL,
        },
      },
      {
        '@type': 'Dataset',
        '@id': `${SITE_URL}/#dataset`,
        name: 'P95 Bench Core Leaderboard',
        description: `Executable benchmark across ${scenarioCount} scenarios × 4 performance testing tools (${taskTotal} tasks) evaluating ${models.length} language models on quality, cost, and provider API latency.`,
        url: `${SITE_URL}/`,
        sameAs: REPO_URL,
        creator: { '@id': orgId },
        license: 'https://opensource.org/licenses/MIT',
        dateModified: modified,
        isAccessibleForFree: true,
        keywords: ['LLM benchmark', 'performance testing', 'JMeter', 'k6', 'Locust', 'Gatling', 'AI coding benchmark', 'Pareto frontier'],
        variableMeasured: ['Overall Score (0-100)', 'Quality Score (0-100)', 'List-price USD Cost', 'Average Provider API Latency per Task'],
      },
      {
        '@type': 'ItemList',
        name: 'P95 Bench Core Model Rankings',
        numberOfItems: models.length,
        itemListElement: models.map((m, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: `${m.name} (${m.providerLabel}) — ${m.score.toFixed(1)}/100 ($${m.cost.toFixed(2)})`,
        })),
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'What is P95 Bench?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: `P95 Bench is an open-source benchmark evaluating how well AI language models write, fix, migrate, correlate, and analyse performance tests across JMeter, k6, Locust, and Gatling (${taskTotal} executable tasks in the Core pack).`,
            },
          },
          {
            '@type': 'Question',
            name: 'How are models scored on P95 Bench?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Overall score combines 95% weighted checkpoint quality across repair, migration, correlation, workload, and analysis tasks plus 5% efficiency (output tokens and provider API latency). Each model gets one allowed repair round if a script fails to compile or run.',
            },
          },
          {
            '@type': 'Question',
            name: 'How is speed measured on the 3D Pareto Chamber?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Speed is measured as average accepted-response provider API latency per task across all 104 Core tasks, excluding retry backoff and container execution time.',
            },
          },
          ...(leader ? [{
            '@type': 'Question',
            name: 'Which model currently leads P95 Bench Core?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: `${leader.name} (${leader.providerLabel}) currently ranks #1 on P95 Bench Core with an overall score of ${leader.score.toFixed(1)} / 100 at $${leader.cost.toFixed(2)} list-price run cost.`,
            },
          }] : []),
          {
            '@type': 'Question',
            name: 'Is P95 Bench free to use, and is there a local sandbox?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Yes. P95 Bench is 100% free and MIT-licensed with no account, API key, or sales form required. Agents and developers can fetch any page as Markdown via Accept: text/markdown or /llms.txt, and run benchmarks self-serve against the included Docker demo-shop sandbox from GitHub.',
            },
          },
        ],
      },
    ],
  };
}

export function tasksJsonLd({ scenarioCount, taskTotal }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'P95 Bench Core Tasks',
    url: canonicalUrl('/tasks/'),
    description: `All ${scenarioCount} public performance testing scenarios across JMeter, k6, Locust, and Gatling (${taskTotal} executable tasks).`,
    isPartOf: { '@id': `${SITE_URL}/#website` },
  };
}

export function pageJsonLd({ type = 'WebPage', name, path, description }) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationJsonLd(),
      {
        '@type': type,
        name,
        url: canonicalUrl(path),
        description,
        isPartOf: { '@id': `${SITE_URL}/#website` },
        publisher: { '@id': `${SITE_URL}/#organization` },
      },
    ],
  };
}
