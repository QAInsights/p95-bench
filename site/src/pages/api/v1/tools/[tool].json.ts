import data from '../../../../data/leaderboard-p95-core.json';
import { TOOLS } from '../../../../lib/board.mjs';
import { buildToolPayload } from '../../../../lib/openapi.mjs';

export function getStaticPaths() {
  return TOOLS.map(tool => ({ params: { tool } }));
}

export function GET({ params }) {
  return new Response(JSON.stringify(buildToolPayload(data, params.tool), null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
