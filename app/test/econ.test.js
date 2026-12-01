import { test } from "node:test";
import assert from "node:assert/strict";
const econ = await import("../lib/econ.js");

const rows = [
  { title: "FOMC Statement", country: "USD", date: "2026-12-09T14:00:00-05:00", impact: "High" },
  { title: "Federal Funds Rate", country: "USD", date: "2026-12-09T14:00:00-05:00", impact: "High" },
  { title: "CPI m/m", country: "USD", date: "2026-12-10T08:30:00-05:00", impact: "High" },
  { title: "Core CPI m/m", country: "USD", date: "2026-12-10T08:30:00-05:00", impact: "High" },
  { title: "Crude Oil Inventories", country: "USD", date: "2026-12-10T10:30:00-05:00", impact: "Medium" },
  { title: "CPI y/y", country: "EUR", date: "2026-12-10T05:00:00-05:00", impact: "High" },
  { title: "Bank Holiday", country: "USD", date: "2026-12-11T00:00:00-05:00", impact: "High" },
];

test("the big US news: high impact, the ones we name, one per name and hour", () => {
  const l = econ.parse(rows);
  assert.deepEqual(l.map((e) => e.ar), ["قرار الفايدة من الفيدرالي", "التضخم (CPI)"]);
  assert.equal(l[0].day, "2026-12-09");
  assert.deepEqual(econ.parse(null), []);
});

test("the lines: today's warning in Kuwait time, and the week's list", () => {
  const l = econ.parse(rows);
  const t = econ.todayLine(l.filter((e) => e.day === "2026-12-09"));
  assert.match(t, /قرار الفايدة من الفيدرالي \(22:00 بتوقيت الكويت\)/);
  assert.equal(econ.todayLine([]), "");
  const w = econ.weekLines(l);
  assert.match(w, /الأربعاء 22:00: قرار الفايدة/);
  assert.match(w, /الخميس 16:30: التضخم/);
});

test("the calendar: cached, and a failure gives the last list or nothing", async () => {
  let calls = 0;
  const ok = async () => { calls++; return { ok: true, json: async () => rows }; };
  const bad = async () => { throw new Error("down"); };
  assert.equal((await econ.events("next", { fetchImpl: bad, now: 1 })).length, 0);
  assert.equal((await econ.events("this", { fetchImpl: ok, now: 1000 })).length, 2);
  await econ.events("this", { fetchImpl: ok, now: 2000 });
  assert.equal(calls, 1);
  assert.equal((await econ.events("this", { fetchImpl: bad, now: 1000 + 7 * 3600e3 })).length, 2);
});
