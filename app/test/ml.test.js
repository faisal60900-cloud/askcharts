import { test } from "node:test";
import assert from "node:assert/strict";
const ml = await import("../lib/ml.js");

// a world where setups with a low first number win and high ones lose
function world(n, seed = 1) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, () => {
    const a = rnd() * 2 - 1, b = rnd() * 2 - 1;
    const y = a + (rnd() - 0.5) * 0.6 < 0 ? 1 : 0;
    return { x: [a, b], y, r: y ? 0.5 : -1 };
  });
}

test("🤖 the model learns which setups win", () => {
  const m = ml.train(world(400));
  assert.ok(ml.predict(m, [-0.8, 0]) > 0.7);
  assert.ok(ml.predict(m, [0.8, 0]) < 0.3);
});

test("🤖 kept only if it does better on the half it didn't learn from", () => {
  const f = ml.fit(world(400, 3), world(200, 7));
  assert.ok(f.model);
  assert.ok(f.after.rate > f.before.rate && f.after.avgR > f.before.avgR);
  // noise: nothing to learn, so it isn't kept (or it doesn't help)
  const noise = (n, seed) => world(n, seed).map((r, i) => ({ ...r, y: i % 2, r: i % 2 ? 0.5 : -0.5 }));
  const g = ml.fit(noise(400, 5), noise(200, 9));
  assert.ok(!g.model || g.after.avgR > g.before.avgR);
  assert.equal(ml.fit(world(50), world(50)).model, null);
});

test("🤖 a setup's numbers from the chart", () => {
  const day = (i) => Math.floor(Date.UTC(2025, 0, 1) / 1000) + i * 86400;
  const b = Array.from({ length: 260 }, (_, i) => ({ time: day(i), open: 100 + i * 0.1, high: 101 + i * 0.1, low: 99 + i * 0.1, close: 100.5 + i * 0.1, volume: 1000 }));
  const x = ml.featuresAt(b, 259);
  assert.equal(x.length, ml.FEATURES.length);
  assert.ok(x.every(Number.isFinite));
  assert.equal(ml.featuresAt(b, 100), null);
});
