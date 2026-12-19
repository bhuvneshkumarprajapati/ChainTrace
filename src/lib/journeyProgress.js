export function journeyProgress(top, height, viewport, stickyTop) {
  const range = height - viewport;
  if (![top,height,viewport,stickyTop].every(Number.isFinite) || range <= 0) return 0;
  return Math.min(1, Math.max(0, (stickyTop - top) / range));
}
export function journeyStage(progress, count) {
  if (!Number.isFinite(progress) || !Number.isInteger(count) || count < 1) return 0;
  return Math.round(Math.min(1, Math.max(0, progress)) * (count - 1));
}
export function journeyCamera(progress, count = 5) {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0)) * (count - 1);
  const from = Math.floor(p), to = Math.min(count - 1, from + 1);
  const t = p - from;
  // Smooth motion between five physical scene positions without a timed animation.
  const blend = t * t * (3 - 2 * t);
  return { from, to, blend, x: (from + blend) * 11 };
}
