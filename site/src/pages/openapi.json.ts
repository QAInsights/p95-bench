import data from '../data/leaderboard-p95-core.json';
import { buildOpenApiSpec } from '../lib/openapi.mjs';

export function GET() {
  return new Response(JSON.stringify(buildOpenApiSpec(data), null, 2), {
    headers: { 'Content-Type': 'application/openapi+json; charset=utf-8' },
  });
}
