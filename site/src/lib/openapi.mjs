import { boardModels, boardTasks, categoryLabels, formatCost, reasoningLabel, taskCode, toolLabel, TOOLS } from './board.mjs';
import { chamberModels, computePareto } from './pareto3d-math.mjs';
import { attemptFraction, modelSlug } from './scores.mjs';
import { canonicalUrl, CONTACT_EMAIL, REPO_URL, SITE_URL } from './seo.mjs';

const mean = values => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

function toolScore(model, tool) {
  const v = mean(model.tasks.filter(a => a.tool === tool).map(a => attemptFraction(a, 'repair')).filter(x => x !== null));
  return v === null ? null : Number((100 * v).toFixed(2));
}

export function buildLeaderboardPayload(data) {
  const models = boardModels(data);
  const tasks = boardTasks(data);
  const items = chamberModels(models);
  const paretoFlags = computePareto(items);
  const paretoByKey = new Map(items.map((item, i) => [item.key, paretoFlags[i]]));
  const totalCost = models.reduce((sum, m) => sum + (Number.isFinite(m.cost) ? m.cost : 0), 0);
  const runDate = data.models.map(m => m.run_date).filter(Boolean).sort().at(-1);

  return {
    pack_id: data.pack_id,
    updated: runDate ? new Date(runDate).toISOString().slice(0, 10) : null,
    scenario_count: tasks.length,
    task_total: tasks.length * TOOLS.length,
    model_count: models.length,
    total_published_cost_usd: Number(totalCost.toFixed(4)),
    weights: data.weights,
    tools: TOOLS,
    models: models.map((m, idx) => {
      const slug = modelSlug(m.key.split('/').slice(1).join('/'));
      return {
        rank: idx + 1,
        slug,
        key: m.key,
        name: m.name,
        provider: m.providerLabel,
        overall_score: Number(m.score.toFixed(2)),
        quality_score: Number(m.quality.toFixed(2)),
        cost_usd: Number(m.cost.toFixed(4)),
        avg_latency_seconds: m.latency ? Number((m.latency / m.taskCount).toFixed(2)) : null,
        pareto_optimal: Boolean(paretoByKey.get(m.key)),
        reasoning_mode: m.reasoningMode ? reasoningLabel(m.reasoningMode) : null,
        tool_scores: Object.fromEntries(TOOLS.map(t => [t, toolScore(m, t)])),
        tool_costs_usd: m.toolCosts,
        url: canonicalUrl(`/models/${slug}/`),
      };
    }),
  };
}

export function buildModelPayload(data, model, rank, total, isPareto) {
  const slug = modelSlug(model.key.split('/').slice(1).join('/'));
  return {
    pack_id: data.pack_id,
    rank,
    total_models: total,
    slug,
    key: model.key,
    name: model.name,
    provider: model.providerLabel,
    overall_score: Number(model.score.toFixed(2)),
    quality_score: Number(model.quality.toFixed(2)),
    cost_usd: Number(model.cost.toFixed(4)),
    cost_formatted: formatCost(model.cost),
    cost_per_task_usd: Number((model.cost / model.taskCount).toFixed(4)),
    avg_latency_seconds: model.latency ? Number((model.latency / model.taskCount).toFixed(2)) : null,
    task_count: model.taskCount,
    pareto_optimal: isPareto,
    reasoning_mode: model.reasoningMode ? reasoningLabel(model.reasoningMode) : null,
    tool_scores: Object.fromEntries(TOOLS.map(t => [t, toolScore(model, t)])),
    tool_costs_usd: model.toolCosts,
    category_scores: Object.fromEntries(
      Object.entries(model.categories).map(([cat, val]) => [cat, { label: categoryLabels[cat] ?? cat, score: Number(val.toFixed(2)) }])
    ),
    url: canonicalUrl(`/models/${slug}/`),
  };
}

export function buildToolPayload(data, tool) {
  const models = boardModels(data);
  const tasks = boardTasks(data);
  const ranked = models.map(m => {
    const slug = modelSlug(m.key.split('/').slice(1).join('/'));
    const score = toolScore(m, tool);
    return {
      slug,
      key: m.key,
      name: m.name,
      provider: m.providerLabel,
      tool_score: score ?? 0,
      overall_score: Number(m.score.toFixed(2)),
      tool_cost_usd: m.toolCosts[tool] ?? null,
      avg_latency_seconds: m.latency ? Number((m.latency / m.taskCount).toFixed(2)) : null,
      url: canonicalUrl(`/models/${slug}/`),
    };
  }).sort((a, b) => b.tool_score - a.tool_score || (a.tool_cost_usd ?? Infinity) - (b.tool_cost_usd ?? Infinity));

  return {
    pack_id: data.pack_id,
    tool,
    label: toolLabel(tool),
    task_count: tasks.length,
    models: ranked.map((m, i) => ({ rank: i + 1, ...m })),
  };
}

export function buildTasksPayload(data, tasks) {
  return {
    pack_id: data.pack_id,
    scenario_count: tasks.length,
    task_total: tasks.length * TOOLS.length,
    tools: TOOLS,
    weights: data.weights,
    tasks: tasks.map(t => ({
      id: t.id,
      code: taskCode(t.id),
      category: t.category,
      category_label: categoryLabels[t.category] ?? t.category,
      label: t.label,
      summary: t.summary,
      checks: t.checks,
    })),
  };
}

export function buildOpenApiSpec(data) {
  const models = boardModels(data);
  const slugs = models.map(m => modelSlug(m.key.split('/').slice(1).join('/')));

  return {
    openapi: '3.1.0',
    info: {
      title: 'P95 Bench Public API',
      version: '1.0.0',
      summary: 'Read-only JSON API for P95 Bench AI performance testing leaderboard, models, tools, and tasks.',
      description: 'Free, unauthenticated, MIT-licensed read-only API providing benchmark scores, provider API latencies, list-price costs, and task definitions across Apache JMeter, Grafana k6, Locust, and Gatling.',
      contact: {
        name: 'QAInsights',
        url: canonicalUrl('/contact/'),
        email: CONTACT_EMAIL,
      },
      license: {
        name: 'MIT',
        url: 'https://opensource.org/licenses/MIT',
      },
    },
    servers: [
      {
        url: SITE_URL,
        description: 'Production read-only P95 Bench API (Cloudflare Pages)',
      },
    ],
    tags: [
      { name: 'Leaderboard', description: 'Overall model rankings and Pareto tradeoffs.' },
      { name: 'Models', description: 'Per-model scores, costs, latency, and category breakdowns.' },
      { name: 'Tools', description: 'Tool-specific rankings for JMeter, k6, Locust, and Gatling.' },
      { name: 'Tasks', description: 'Public performance engineering scenarios and grading checks.' },
    ],
    paths: {
      '/api/v1/leaderboard': {
        get: {
          operationId: 'getLeaderboard',
          tags: ['Leaderboard'],
          summary: 'Get the P95 Bench Core leaderboard',
          description: 'Returns all ranked AI models on the P95 Bench Core pack with overall scores, quality scores, per-tool scores, list-price USD costs, average provider API latency, and 3D Pareto optimality flags.',
          responses: {
            '200': {
              description: 'Current P95 Bench Core leaderboard',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/LeaderboardResponse' },
                },
              },
            },
            '405': { $ref: '#/components/responses/MethodNotAllowed' },
          },
        },
      },
      '/api/v1/models/{slug}': {
        get: {
          operationId: 'getModelBySlug',
          tags: ['Models'],
          summary: 'Get benchmark results for a specific AI model',
          description: 'Returns detailed benchmark results for a single published model, including overall rank, quality score, cost per task, average provider API latency, per-tool scores, and category scores.',
          parameters: [
            {
              name: 'slug',
              in: 'path',
              required: true,
              description: 'URL slug of the published model (for example, gpt-6-1-terra or claude-sonnet-5-5).',
              schema: { type: 'string', enum: slugs },
            },
          ],
          responses: {
            '200': {
              description: 'Model benchmark detail',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ModelDetailResponse' },
                },
              },
            },
            '404': { $ref: '#/components/responses/NotFound' },
            '405': { $ref: '#/components/responses/MethodNotAllowed' },
          },
        },
      },
      '/api/v1/tools/{tool}': {
        get: {
          operationId: 'getToolRankings',
          tags: ['Tools'],
          summary: 'Get AI model rankings for a performance testing tool',
          description: 'Returns all published AI models ranked specifically on one performance testing tool (JMeter, k6, Locust, or Gatling) with tool-specific scores and costs.',
          parameters: [
            {
              name: 'tool',
              in: 'path',
              required: true,
              description: 'Performance testing tool identifier.',
              schema: { type: 'string', enum: TOOLS },
            },
          ],
          responses: {
            '200': {
              description: 'Tool-specific model rankings',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ToolRankingsResponse' },
                },
              },
            },
            '404': { $ref: '#/components/responses/NotFound' },
            '405': { $ref: '#/components/responses/MethodNotAllowed' },
          },
        },
      },
      '/api/v1/tasks': {
        get: {
          operationId: 'listTasks',
          tags: ['Tasks'],
          summary: 'List all public benchmark scenarios',
          description: 'Returns all 26 public performance engineering scenarios in the P95 Bench Core pack along with their category weights, summaries, and grading checks.',
          responses: {
            '200': {
              description: 'Public task catalog',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/TasksResponse' },
                },
              },
            },
            '405': { $ref: '#/components/responses/MethodNotAllowed' },
          },
        },
      },
    },
    components: {
      responses: {
        NotFound: {
          description: 'Requested API resource was not found',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ErrorResponse' },
            },
          },
        },
        MethodNotAllowed: {
          description: 'HTTP method is not allowed on this read-only endpoint',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ErrorResponse' },
            },
          },
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'status', 'message', 'hint', 'docs_url'],
              properties: {
                code: { type: 'string', description: 'Machine-readable error code (e.g. NOT_FOUND, METHOD_NOT_ALLOWED).' },
                status: { type: 'integer', description: 'HTTP status code.' },
                message: { type: 'string', description: 'Human- and agent-readable explanation of the error.' },
                hint: { type: 'string', description: 'Actionable resolution hint pointing to valid endpoints.' },
                docs_url: { type: 'string', format: 'uri', description: 'URL to OpenAPI specification.' },
              },
            },
          },
        },
        LeaderboardModel: {
          type: 'object',
          required: ['rank', 'slug', 'key', 'name', 'provider', 'overall_score', 'quality_score', 'cost_usd', 'pareto_optimal', 'tool_scores', 'url'],
          properties: {
            rank: { type: 'integer', minimum: 1 },
            slug: { type: 'string' },
            key: { type: 'string' },
            name: { type: 'string' },
            provider: { type: 'string' },
            overall_score: { type: 'number', minimum: 0, maximum: 100 },
            quality_score: { type: 'number', minimum: 0, maximum: 100 },
            cost_usd: { type: 'number', minimum: 0 },
            avg_latency_seconds: { type: ['number', 'null'] },
            pareto_optimal: { type: 'boolean' },
            reasoning_mode: { type: ['string', 'null'] },
            tool_scores: { type: 'object', additionalProperties: { type: ['number', 'null'] } },
            tool_costs_usd: { type: 'object', additionalProperties: { type: ['number', 'null'] } },
            url: { type: 'string', format: 'uri' },
          },
        },
        LeaderboardResponse: {
          type: 'object',
          required: ['pack_id', 'scenario_count', 'task_total', 'model_count', 'total_published_cost_usd', 'weights', 'tools', 'models'],
          properties: {
            pack_id: { type: 'string' },
            updated: { type: ['string', 'null'] },
            scenario_count: { type: 'integer' },
            task_total: { type: 'integer' },
            model_count: { type: 'integer' },
            total_published_cost_usd: { type: 'number' },
            weights: { type: 'object', additionalProperties: { type: 'number' } },
            tools: { type: 'array', items: { type: 'string', enum: TOOLS } },
            models: { type: 'array', items: { $ref: '#/components/schemas/LeaderboardModel' } },
          },
        },
        ModelDetailResponse: {
          type: 'object',
          required: ['pack_id', 'rank', 'total_models', 'slug', 'key', 'name', 'provider', 'overall_score', 'quality_score', 'cost_usd', 'task_count', 'pareto_optimal', 'tool_scores', 'category_scores', 'url'],
          properties: {
            pack_id: { type: 'string' },
            rank: { type: 'integer', minimum: 1 },
            total_models: { type: 'integer', minimum: 1 },
            slug: { type: 'string' },
            key: { type: 'string' },
            name: { type: 'string' },
            provider: { type: 'string' },
            overall_score: { type: 'number', minimum: 0, maximum: 100 },
            quality_score: { type: 'number', minimum: 0, maximum: 100 },
            cost_usd: { type: 'number', minimum: 0 },
            cost_formatted: { type: 'string' },
            cost_per_task_usd: { type: 'number', minimum: 0 },
            avg_latency_seconds: { type: ['number', 'null'] },
            task_count: { type: 'integer' },
            pareto_optimal: { type: 'boolean' },
            reasoning_mode: { type: ['string', 'null'] },
            tool_scores: { type: 'object', additionalProperties: { type: ['number', 'null'] } },
            tool_costs_usd: { type: 'object', additionalProperties: { type: ['number', 'null'] } },
            category_scores: {
              type: 'object',
              additionalProperties: {
                type: 'object',
                required: ['label', 'score'],
                properties: {
                  label: { type: 'string' },
                  score: { type: 'number' },
                },
              },
            },
            url: { type: 'string', format: 'uri' },
          },
        },
        ToolRankingsResponse: {
          type: 'object',
          required: ['pack_id', 'tool', 'label', 'task_count', 'models'],
          properties: {
            pack_id: { type: 'string' },
            tool: { type: 'string', enum: TOOLS },
            label: { type: 'string' },
            task_count: { type: 'integer' },
            models: {
              type: 'array',
              items: {
                type: 'object',
                required: ['rank', 'slug', 'key', 'name', 'provider', 'tool_score', 'overall_score', 'url'],
                properties: {
                  rank: { type: 'integer', minimum: 1 },
                  slug: { type: 'string' },
                  key: { type: 'string' },
                  name: { type: 'string' },
                  provider: { type: 'string' },
                  tool_score: { type: 'number', minimum: 0, maximum: 100 },
                  overall_score: { type: 'number', minimum: 0, maximum: 100 },
                  tool_cost_usd: { type: ['number', 'null'] },
                  avg_latency_seconds: { type: ['number', 'null'] },
                  url: { type: 'string', format: 'uri' },
                },
              },
            },
          },
        },
        TasksResponse: {
          type: 'object',
          required: ['pack_id', 'scenario_count', 'task_total', 'tools', 'weights', 'tasks'],
          properties: {
            pack_id: { type: 'string' },
            scenario_count: { type: 'integer' },
            task_total: { type: 'integer' },
            tools: { type: 'array', items: { type: 'string', enum: TOOLS } },
            weights: { type: 'object', additionalProperties: { type: 'number' } },
            tasks: {
              type: 'array',
              items: {
                type: 'object',
                required: ['id', 'code', 'category', 'category_label', 'label', 'summary', 'checks'],
                properties: {
                  id: { type: 'string' },
                  code: { type: 'string' },
                  category: { type: 'string' },
                  category_label: { type: 'string' },
                  label: { type: 'string' },
                  summary: { type: 'string' },
                  checks: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    },
    externalDocs: {
      description: 'P95 Bench Developer Portal and CLI Quickstart',
      url: canonicalUrl('/developers/'),
    },
  };
}

export function buildApiCatalog() {
  return {
    linkset: [
      {
        anchor: `${SITE_URL}/api/v1/leaderboard`,
        'service-desc': [
          {
            href: `${SITE_URL}/openapi.json`,
            type: 'application/openapi+json',
          },
        ],
        'service-doc': [
          {
            href: canonicalUrl('/developers/'),
            type: 'text/html',
          },
          {
            href: `${SITE_URL}/llms.txt`,
            type: 'text/plain',
          },
        ],
        status: [
          {
            href: REPO_URL,
            type: 'text/html',
          },
        ],
      },
    ],
  };
}
