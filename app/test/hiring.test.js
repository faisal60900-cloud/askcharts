import { test } from "node:test";
import assert from "node:assert/strict";
const h = await import("../lib/hiring.js");
const day = (i) => Math.floor(Date.UTC(2025, 0, 1) / 1000) + i * 86400;
const bar = (i, o, hi, lo, c, v = 1000) => ({ time: day(i), open: o, high: hi, low: lo, close: c, volume: v });

test("a trial: target first wins in R, stop first loses 1R, a gap through the stop loses more", () => {
  const b = [bar(0, 10, 10, 10, 10), bar(1, 10, 11.5, 9.9, 11), bar(2, 11, 11, 11, 11), bar(3, 11, 11, 11, 11), bar(4, 11, 11, 11, 11), bar(5, 11, 11, 11, 11)];
  assert.deepEqual(h.trial(b, 1, { entry: null, stop: 9, t1: 11 }), { res: "win", r: 1 });
  const c = [bar(0, 10, 10, 10, 10), bar(1, 10, 10.2, 8.5, 9), ...[2, 3, 4, 5].map((i) => bar(i, 9, 9, 9, 9))];
  assert.equal(h.trial(c, 1, { entry: null, stop: 9, t1: 11 }).r, -1);
  const g = [bar(0, 10, 10, 10, 10), bar(1, 10, 10, 10, 10), bar(2, 8, 8, 7, 7.5), ...[3, 4, 5].map((i) => bar(i, 8, 8, 8, 8))];
  assert.equal(h.trial(g, 1, { entry: null, stop: 9, t1: 11 }).r, -2);
  // not enough bars to judge
  assert.equal(h.trial(b.slice(0, 3), 1, { entry: null, stop: 9, t1: 11 }), null);
  // a price never reached: none
  assert.equal(h.trial(b, 1, { entry: 20, stop: 9, t1: 25 }).res, "none");
});

test("the exam and the bar: 90% on 30 cases and making money", () => {
  const b = Array.from({ length: 300 }, (_, i) => bar(i, 100 + i * 0.5, 101 + i * 0.5, 99.8 + i * 0.5, 100.5 + i * 0.5));
  const always = { grid: {}, setup: (bb, i, cl) => ({ entry: null, stop: cl[i] - 5, t1: cl[i] + 0.4 }) };
  const r = h.exam(always, [b]);
  assert.ok(r.n >= 30);
  assert.equal(r.rate, 1);
  assert.ok(h.passes(r));
  assert.equal(h.combos({ a: [1, 2], b: ["x", "y", "z"] }).length, 6);
  const iv = h.interview(h.APPLICANTS[0], [b]);
  assert.ok(iv.p && iv.r && iv.split);
  assert.equal(h.passes({ n: 40, rate: 0.95, avgR: -0.1 }), false); // high rate, losing money
  assert.equal(h.passes({ n: 20, rate: 1, avgR: 1 }), false); // too few
  assert.equal(h.passes({ n: 40, rate: 0.55, avgR: 0.3 }), false);
  assert.equal(h.passes({ n: 40, rate: 0.65, avgR: 0.3 }), true);
  assert.equal(h.passes({ n: 40, rate: 0.8, avgR: 0.3 }, 0.9), false);
  // every applicant's setup runs on real-looking bars without throwing
  for (const a of h.APPLICANTS) for (const p of h.combos(a.grid)) assert.ok(h.exam(a, [b], { p }).n >= 0);
});

test("the ad and the results, in Arabic", () => {
  assert.match(h.adText(), /60% وفوق/);
  assert.match(h.adText(), /لاري/);
  assert.match(h.adText(), /كل دول العالم/);
  assert.ok(h.APPLICANTS.length >= 16);
  const t = h.resultsText([{ a: h.APPLICANTS[0], r: { n: 50, w: 30, l: 15, f: 5, rate: 0.4, avgR: 0.1 } }]);
  assert.match(t, /❌ 🇺🇸 لاري: 40% من 50/);
  assert.match(t, /ولا واحد عدّى الشرط اليوم/);
});

test("🧪 the lab: a style with filters, interviewed; new ideas only, a name each", () => {
  const b = Array.from({ length: 320 }, (_, i) => bar(i, 100 + Math.sin(i / 3) * 5 + i * 0.2, 103 + Math.sin(i / 3) * 5 + i * 0.2, 97 + Math.sin(i / 3) * 5 + i * 0.2, 100 + Math.sin(i / 3 + 0.5) * 5 + i * 0.2, 1000 + (i % 7) * 300));
  const v = h.variant({ id: "lab-x", base: "oliver", filters: ["big", "red"], name: "يان", flag: "🇳🇱" });
  assert.match(v.style, /بس الأسهم فوق 50\$ وبس على يوم أحمر/);
  assert.equal(h.variant({ id: "z", base: "nobody", filters: [] }), null);
  const L = h.lab([b], { seed: "2026-12-02", k: 5 });
  assert.equal(L.tried.length, 5);
  assert.deepEqual(h.lab([b], { seed: "2026-12-02", k: 5 }).tried, L.tried); // the same day, the same ideas
  const M = h.lab([b], { seed: "2026-12-02", k: 5, tried: L.tried });
  assert.ok(M.tried.every((k) => !L.tried.includes(k)));
});

test("the kept indicators match the plain sums", () => {
  const b = Array.from({ length: 60 }, (_, i) => bar(i, 50 + (i % 5), 52 + (i % 7), 48 - (i % 3), 50 + ((i * 7) % 11) - 5));
  const cl = h.closes(b);
  assert.equal(h.closes(b), cl);
  // RSI 2 and ATR through a style that uses them: the same answer as before, bar by bar
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const rsi = (i, n) => { let g = 0, l = 0; for (let j = i - n + 1; j <= i; j++) { const d = cl[j] - cl[j - 1]; d > 0 ? (g += d) : (l -= d); } return l === 0 ? 100 : 100 - 100 / (1 + g / l); };
  const t = h._test;
  for (let i = 20; i < 60; i++) {
    assert.ok(Math.abs(t.rsiAt(cl, i, 2) - rsi(i, 2)) < 1e-6, `rsi ${i}`);
    assert.ok(Math.abs(t.ma(cl, i, 10) - avg(cl.slice(i - 9, i + 1))) < 1e-9);
  }
});

test("🤝 two styles together, and 🎓 the lesson from the losses", () => {
  const v = h.variant({ id: "lab-larry&oliver", base: "larry", base2: "oliver", filters: [], name: "يان", flag: "🇳🇱" });
  assert.match(v.style, /ومع تأكيد أسلوب أوليفر/);
  const day = (i) => Math.floor(Date.UTC(2025, 0, 1) / 1000) + i * 86400;
  const b = Array.from({ length: 320 }, (_, i) => ({ time: day(i), open: 100 + Math.sin(i / 3) * 5 + i * 0.2, high: 103 + Math.sin(i / 3) * 5 + i * 0.2, low: 97 + Math.sin(i / 3) * 5 + i * 0.2, close: 100 + Math.sin(i / 3 + 0.5) * 5 + i * 0.2, volume: 1000 + (i % 7) * 300 }));
  assert.ok(h.exam(v, [b]).n >= 0);
  assert.equal(h.selfReview(h.APPLICANTS[0], [b], {}), null); // no split, no review
  const r = h.selfReview(h.APPLICANTS[0], [b], { p: h.combos(h.APPLICANTS[0].grid)[0], split: "2025-08-01", before: "2025-07-31" });
  assert.ok(r === null || (r.after.rate > r.before.rate && r.after.avgR > r.before.avgR));
});
