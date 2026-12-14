import { test } from "node:test";
import assert from "node:assert/strict";
const v = await import("../lib/value.js");

const tbl = (rows) => ({ periods: ["12/31/2025", "12/31/2024", "12/31/2023", "12/31/2022"], rows: rows.map(([label, ...values]) => ({ label, values })) });
const ko = {
  stats: [{ label: "Market Cap", value: "406,443,732,611" }, { label: "Previous Close", value: "$94.18" }, { label: "52 Week High/Low", value: "$100.56/$67.274" }, { label: "1 Year Target", value: "$101.00" }],
  income: tbl([["Total Revenue", "$47,941,000", "$47,061,000", "$45,754,000", "$43,004,000"], ["Net Income", "$13,107,000", "$10,631,000", "$10,714,000", "$9,542,000"]]),
  balance: tbl([["Short-Term Debt / Current Portion of Long-Term Debt", "$3,373,000"], ["Long-Term Debt", "$42,119,000"], ["Total Equity", "$32,169,000"]]),
  cashflow: tbl([["Net Cash Flow-Operating", "$7,408,000"], ["Capital Expenditures", "-$2,112,000"]]),
};

test("💎 a company's eight checks, from its annual statements", () => {
  const x = v.facts(ko);
  assert.equal(x.rev[0], 47941000000);
  assert.equal(x.cap, 406443732611);
  const g = v.grade(x);
  const by = Object.fromEntries(g.checks.map((c) => [c.k, c]));
  assert.equal(by.profit.ok, true);
  assert.equal(by.sales.ok, false); // ~3.7% a year
  assert.equal(by.margin.ok, true); // 27%
  assert.equal(by.roe.ok, true); // 41%
  assert.equal(by.debt.ok, false); // 3.5 years of profit
  assert.equal(by.price.ok, false); // P/E 31
  assert.equal(g.pick, false);
  assert.equal(v.money("--"), null);
  assert.equal(v.money("-$30,000"), -30000000);
});

test("💎 the report: the picks with their checks, the near ones", () => {
  const good = { ...v.facts(ko), cap: 200e9, debt: 10e9, rev: [60e9, 55e9, 50e9, 45e9] };
  const rows = [{ code: "AAA", name: "شركة أ", x: good, g: v.grade(good) }, { code: "KO", x: v.facts(ko), g: v.grade(v.facts(ko)) }];
  assert.equal(rows[0].g.pick, true);
  const t = v.text(rows, { since: { AAA: { day: "2026-12-12", price: 90 } }, quotes: { AAA: { price: 99 } }, scanned: 2 });
  assert.match(t, /💎 شركات قوية بسعر معقول/);
  assert.match(t, /AAA · شركة أ · 💵 99.00\$ · ⭐ 8\/8/);
  assert.match(t, /من أول ما رشحته \(2026-12-12 على 90.00\$\): \+10.0%/);
});
