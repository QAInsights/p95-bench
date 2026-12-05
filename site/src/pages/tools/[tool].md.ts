import data from '../../data/leaderboard-p95-core.json';
import { boardModels, boardTasks, TOOLS } from '../../lib/board.mjs';
import { renderToolMarkdown } from '../../lib/markdown.mjs';

export function getStaticPaths() {
  return TOOLS.map(tool => ({ params: { tool } }));
}

export function GET({ params }) {
  const body = renderToolMarkdown({
    data,
    tool: params.tool,
    models: boardModels(data),
    tasks: boardTasks(data),
  });
  return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
