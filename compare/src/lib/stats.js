// Small pure helpers shared by the rollup and summary maths.
export function median(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function round(x, dp) {
  if (typeof x !== 'number' || !Number.isFinite(x)) return null;
  const f = 10 ** dp;
  return Math.round((x + Number.EPSILON * Math.sign(x)) * f) / f;
}

export function ratio(sum, n) {
  return n > 0 && sum !== null && sum !== undefined ? sum / n : null;
}
