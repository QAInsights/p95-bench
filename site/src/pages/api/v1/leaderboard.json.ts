import data from '../../../data/leaderboard-p95-core.json';
import { buildLeaderboardPayload } from '../../../lib/openapi.mjs';

export function GET() {
  return new Response(JSON.stringify(buildLeaderboardPayload(data), null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
