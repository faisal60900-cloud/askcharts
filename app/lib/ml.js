// 🤖 The FreqAI idea, small and local: a model that learns, from an analyst's own past setups,
// which ones reached their target, and gives each new setup a chance of success. It only works
// for an analyst if it proved itself on the half of the year it didn't learn from (more of his
// setups won, and more money). No AI service, no tokens: a logistic regression in plain JS.

// the numbers that describe a setup at bar i (its close)
export const FEATURES = ["rsi14", "rsi2", "ma20", "ma50", "ma200", "atr", "vol", "d1", "d5", "d20", "ibs", "gap", "mkt"];
export function featuresAt(b, i, mood = {}) {
  if (i < 200) return null;
  const cl = b.map((x) => x.close);
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const ma = (n) => avg(cl.slice(i - n + 1, i + 1));
  const rsi = (n) => {
    let g = 0, l = 0;
    for (let j = i - n + 1; j <= i; j++) {
      const d = cl[j] - cl[j - 1];
      d > 0 ? (g += d) : (l -= d);
    }
    return l === 0 ? 100 : 100 - 100 / (1 + g / l);
  };
  let tr = 0;
  for (let j = i - 13; j <= i; j++) tr += Math.max(b[j].high - b[j].low, Math.abs(b[j].high - cl[j - 1]), Math.abs(b[j].low - cl[j - 1]));
  const v20 = avg(b.slice(i - 20, i).map((x) => x.volume));
  const x = b[i];
  const day = new Date(x.time * 1000).toISOString().slice(0, 10);
  return [
    rsi(14), rsi(2),
    (cl[i] / ma(20) - 1) * 100, (cl[i] / ma(50) - 1) * 100, (cl[i] / ma(200) - 1) * 100,
    (tr / 14 / cl[i]) * 100,
    v20 > 0 ? Math.min(x.volume / v20, 10) : 1,
    (cl[i] / cl[i - 1] - 1) * 100, (cl[i] / cl[i - 5] - 1) * 100, (cl[i] / cl[i - 20] - 1) * 100,
    x.high > x.low ? (x.close - x.low) / (x.high - x.low) : 0.5,
    (x.open / cl[i - 1] - 1) * 100,
    mood[day] === "up" ? 1 : mood[day] === "down" ? 0 : 0.5,
  ];
}

const sig = (z) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

// trains on [{ x, y (1 won, 0 not) }]: { w, b, mu, sd } (the inputs scaled; a little L2 so it doesn't over-learn)
export function train(rows, { iters = 400, lr = 0.1, l2 = 0.01 } = {}) {
  const k = rows[0].x.length, n = rows.length;
  const mu = Array.from({ length: k }, (_, j) => rows.reduce((s, r) => s + r.x[j], 0) / n);
  const sd = Array.from({ length: k }, (_, j) => Math.sqrt(rows.reduce((s, r) => s + (r.x[j] - mu[j]) ** 2, 0) / n) || 1);
  const X = rows.map((r) => r.x.map((v, j) => (v - mu[j]) / sd[j]));
  const w = new Array(k).fill(0);
  let b = Math.log((rows.filter((r) => r.y).length + 1) / (rows.filter((r) => !r.y).length + 1));
  for (let it = 0; it < iters; it++) {
    const gw = new Array(k).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      const e = sig(X[i].reduce((s, v, j) => s + v * w[j], b)) - rows[i].y;
      for (let j = 0; j < k; j++) gw[j] += e * X[i][j];
      gb += e;
    }
    for (let j = 0; j < k; j++) w[j] -= lr * (gw[j] / n + l2 * w[j]);
    b -= lr * (gb / n);
  }
  return { w, b, mu, sd };
}
export const predict = (m, x) => sig(x.reduce((s, v, j) => s + ((v - m.mu[j]) / m.sd[j]) * m.w[j], m.b));

// the record of the setups the model lets through (p ≥ thr)
function record(rows) {
  const n = rows.length, w = rows.filter((r) => r.y).length;
  return { n, w, rate: n ? w / n : null, avgR: n ? rows.reduce((s, r) => s + r.r, 0) / n : null };
}

// FreqAI's way: learn on the first half, check on the second. The bar (thr) is set on the first
// half: the most money there while keeping 40% or more of the setups. The model is kept only if,
// on the second half, the setups it lets through won more often AND made more money, on 30 or more.
// → { model, thr, before, after } or { model: null, before, after, why }
export function fit(trainRows, testRows) {
  if (trainRows.length < 100 || testRows.length < 30) return { model: null, why: "few" };
  const model = train(trainRows);
  const scored = (rows) => rows.map((r) => ({ ...r, p: predict(model, r.x) }));
  const tr = scored(trainRows), te = scored(testRows);
  const ps = tr.map((r) => r.p).sort((a, b) => a - b);
  let best = { thr: 0, avgR: record(tr).avgR };
  for (const q of [0.2, 0.3, 0.4, 0.5, 0.6]) {
    const thr = ps[Math.floor(ps.length * q)];
    const R = record(tr.filter((r) => r.p >= thr));
    if (R.avgR > best.avgR) best = { thr, avgR: R.avgR };
  }
  const before = record(te), after = record(te.filter((r) => r.p >= best.thr));
  const ok = best.thr > 0 && after.n >= 30 && after.rate > before.rate && after.avgR > before.avgR;
  return ok ? { model, thr: best.thr, before, after } : { model: null, before, after, why: "no gain" };
}
