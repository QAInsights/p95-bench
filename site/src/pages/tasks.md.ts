import { parse } from 'yaml';
import data from '../data/leaderboard-p95-core.json';
import { boardTasks, taskDetails } from '../lib/board.mjs';
import { renderTasksMarkdown } from '../lib/markdown.mjs';

const sources = import.meta.glob('../../../packs/p95-core/tasks/**/*.yaml', {
  eager: true,
  query: '?raw',
  import: 'default',
});

export function GET() {
  const tasks = taskDetails(Object.values(sources).map(source => parse(source)), boardTasks(data));
  const body = renderTasksMarkdown({ data, tasks });
  return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
