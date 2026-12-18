import { categoryLabels } from './board.mjs';

export function pointLabel(delta) {
  if (!delta) return '—';
  const magnitude = Math.abs(delta);
  return (delta > 0 ? '+' : '−') + (magnitude < 0.05 ? '<0.1' : magnitude.toFixed(1));
}

export function scoreRows(models, digest, snapshot) {
  const comparable = digest && digest === snapshot.pack_digest;
  return models.map(model => {
    const { key, name, version, rank, score, color, runDate, outputCap } = model;
    const previous = comparable ? snapshot.models[key] : null;
    const row = { key, name, version, provider: model.providerLabel, rank, score, color, runDate, outputCap };
    if (!previous) return { ...row, isNew: Boolean(comparable) };

    const categories = Object.entries(model.categories)
      .filter(([id]) => Number.isFinite(previous.categories[id]))
      .map(([id, value]) => ({
        name: categoryLabels[id] ?? id, score: value, previousScore: previous.categories[id],
        delta: value - previous.categories[id],
      }))
      .sort((a, b) => b.delta - a.delta);
    const delta = score - previous.score;
    return {
      ...row, delta, previousScore: previous.score, rankChange: previous.rank - rank,
      previousDate: previous.runDate, previousCap: previous.outputCap, previousVersion: previous.version,
      categories: delta !== 0 || categories.some(category => category.delta !== 0) ? categories : [],
    };
  });
}
