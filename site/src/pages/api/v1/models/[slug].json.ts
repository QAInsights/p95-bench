import data from '../../../../data/leaderboard-p95-core.json';
import { boardModels } from '../../../../lib/board.mjs';
import { buildModelPayload } from '../../../../lib/openapi.mjs';
import { chamberModels, computePareto } from '../../../../lib/pareto3d-math.mjs';
import { modelSlug } from '../../../../lib/scores.mjs';

export function getStaticPaths() {
  const models = boardModels(data);
  const items = chamberModels(models);
  const paretoFlags = computePareto(items);
  return models.map((m, idx) => {
    const itemIdx = items.findIndex(x => x.key === m.key);
    return {
      params: { slug: modelSlug(m.key.split('/').slice(1).join('/')) },
      props: { model: m, rank: idx + 1, total: models.length, isPareto: itemIdx >= 0 ? paretoFlags[itemIdx] : false },
    };
  });
}

export function GET({ props }) {
  return new Response(JSON.stringify(buildModelPayload(data, props.model, props.rank, props.total, props.isPareto), null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
