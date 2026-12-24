// Plotted slots are evenly spaced in SVG user coordinates. Missing data still
// occupies a slot: the caller must never substitute an adjacent datum for it.
export function chartIndexAt(x, length, firstX, lastX) {
  if (!Number.isFinite(x) || !Number.isFinite(firstX) || !Number.isFinite(lastX) || length < 1) return null;
  if (length === 1 || lastX === firstX) return 0;
  return Math.max(0, Math.min(length - 1, Math.round((x - firstX) / (lastX - firstX) * (length - 1))));
}
