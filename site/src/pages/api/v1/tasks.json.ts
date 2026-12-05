import { parse } from 'yaml';
import data from '../../../data/leaderboard-p95-core.json';
import { boardTasks, taskDetails } from '../../../lib/board.mjs';
import { buildTasksPayload } from '../../../lib/openapi.mjs';

const sources = import.meta.glob('../../../../../packs/p95-core/tasks/**/*.yaml', {
  eager: true,
  query: '?raw',
  import: 'default',
});

export function GET() {
  const tasks = taskDetails(Object.values(sources).map(source => parse(source)), boardTasks(data));
  return new Response(JSON.stringify(buildTasksPayload(data, tasks), null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
