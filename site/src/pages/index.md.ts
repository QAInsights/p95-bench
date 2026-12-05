import data from '../data/leaderboard-p95-core.json';
import { boardModels, boardTasks } from '../lib/board.mjs';
import { renderHomeMarkdown } from '../lib/markdown.mjs';

export function GET() {
  const body = renderHomeMarkdown({
    data,
    models: boardModels(data),
    tasks: boardTasks(data),
  });
  return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
