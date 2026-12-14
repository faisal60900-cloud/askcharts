// 💎 منصور, the value analyst (Buffett's way, from the AI Hedge Fund idea): not the chart but the
// company. From the last four annual statements (Nasdaq), eight plain checks: profitable every
// year, sales growing, profit growing, a good margin, a good return on the owners' money, little
// debt, real cash left over, and a reasonable price. For the long term (months and years), not days.
// No AI, no tokens.

// "$47,941,000" (thousands of dollars) → 47941000000; "--" → null
export const money = (s) => {
  const t = String(s ?? "").replace(/[$,\s]/g, "");
  if (!t || t === "--") return null;
  const n = Number(t.replace(/^\((.*)\)$/, "-$1"));
  return Number.isFinite(n) ? n * 1000 : null;
};
const rowOf = (tbl, re) => (tbl?.rows || []).find((r) => re.test(r.label || ""));
const vals = (tbl, re) => (rowOf(tbl, re)?.values || []).map(money);
const stat = (f, label) => (f?.stats || []).find((s) => s.label === label)?.value || "";
const num = (s) => Number(String(s).replace(/[$,]/g, "")) || null;

// the numbers from Nasdaq's annual statements (newest year first)
export function facts(f) {
  if (!f?.income) return null;
  const rev = vals(f.income, /^Total Revenue/i);
  const ni = vals(f.income, /^Net Income$/i);
  const eq = vals(f.balance, /^Total Equity/i)[0];
  const debt = (vals(f.balance, /^Short-Term Debt/i)[0] || 0) + (vals(f.balance, /^Long-Term Debt/i)[0] || 0);
  const ocf = vals(f.cashflow, /^Net Cash Flow-Operating/i)[0];
  const capex = vals(f.cashflow, /^Capital Expenditures/i)[0];
  const cap = num(stat(f, "Market Cap"));
  const price = num(stat(f, "Previous Close"));
  const hi52 = num(String(stat(f, "52 Week High/Low")).split("/")[0]);
  const target = num(stat(f, "1 Year Target"));
  return { rev, ni, eq, debt, ocf, capex, cap, price, hi52, target, years: f.income.periods || [] };
}

// the eight checks: [{ k, ar, ok, v (the number shown) }]
export function checks(x) {
  const pct = (v) => `${Math.round(v * 100)}%`;
  const n = Math.min(x.rev.filter((v) => v != null).length, x.ni.filter((v) => v != null).length);
  const last = n - 1;
  const cagr = n >= 2 && x.rev[last] > 0 && x.rev[0] > 0 ? (x.rev[0] / x.rev[last]) ** (1 / last) - 1 : null;
  const margin = x.rev[0] > 0 && x.ni[0] != null ? x.ni[0] / x.rev[0] : null;
  const roe = x.eq > 0 && x.ni[0] != null ? x.ni[0] / x.eq : null;
  const fcf = x.ocf != null ? x.ocf + (x.capex || 0) : null;
  const pe = x.cap > 0 && x.ni[0] > 0 ? x.cap / x.ni[0] : null;
  const debtYears = x.ni[0] > 0 ? x.debt / x.ni[0] : null;
  return [
    { k: "profit", ar: `رابحة كل سنة (${n} سنين)`, ok: n >= 3 && x.ni.slice(0, n).every((v) => v > 0) },
    { k: "sales", ar: "مبيعاتها تكبر", ok: cagr != null && cagr >= 0.05, v: cagr == null ? "—" : `${pct(cagr)} بالسنة` },
    { k: "growth", ar: "أرباحها تكبر", ok: n >= 2 && x.ni[0] > x.ni[last], v: n >= 2 && x.ni[last] > 0 ? `${x.ni[0] >= x.ni[last] ? "+" : ""}${pct(x.ni[0] / x.ni[last] - 1)} من ${String(x.years[last] || "").slice(-4)}` : "—" },
    { k: "margin", ar: "هامش ربح زين (10% وفوق)", ok: margin != null && margin >= 0.1, v: margin == null ? "—" : pct(margin) },
    { k: "roe", ar: "عائد على فلوس المساهمين (15% وفوق)", ok: roe != null && roe >= 0.15, v: roe == null ? "—" : pct(roe) },
    { k: "debt", ar: "ديون قليلة (تسددها أرباح 3 سنين أو أقل)", ok: debtYears != null && debtYears <= 3, v: debtYears == null ? "—" : `${debtYears.toFixed(1)} سنة` },
    { k: "fcf", ar: "يبقى لها كاش حر بعد المصاريف", ok: fcf != null && fcf > 0, v: fcf == null ? "—" : `${(fcf / 1e9).toFixed(1)} مليار$` },
    { k: "price", ar: "سعرها معقول (مكرر الأرباح 25 أو أقل)", ok: pe != null && pe <= 25, v: pe == null ? "—" : `${pe.toFixed(1)} مرة` },
  ];
}

// a company the analyst likes: 7 of the 8 or more, the price check among them
export function grade(x) {
  const c = checks(x);
  const score = c.filter((y) => y.ok).length;
  return { checks: c, score, pick: score >= 7 && c.find((y) => y.k === "price").ok };
}

export function text(rows, { since = {}, quotes = {}, head = "", scanned = 0 } = {}) {
  const picks = rows.filter((r) => r.g.pick).sort((a, b) => b.g.score - a.g.score || (b.upside ?? 0) - (a.upside ?? 0)).slice(0, 6);
  const near = rows.filter((r) => !r.g.pick && r.g.score >= 6).sort((a, b) => b.g.score - a.g.score).slice(0, 4);
  const block = (r) => {
    const q = quotes[r.code];
    const px = q?.price > 0 ? q.price : r.x.price;
    const s = since[r.code];
    const off = r.x.hi52 && px ? (px / r.x.hi52 - 1) * 100 : null;
    return [
      `• ${r.code}${r.name ? ` · ${r.name}` : ""} · 💵 ${px?.toFixed(2)}$ · ⭐ ${r.g.score}/8`,
      ...r.g.checks.map((c) => `   ${c.ok ? "✅" : "❌"} ${c.ar}${c.v ? `: ${c.v}` : ""}`),
      off != null ? `   📉 تحت أعلى سعر بالسنة ${Math.abs(off).toFixed(0)}%` : "",
      r.x.target && px ? `   🎯 متوسط هدف المحللين ${r.x.target.toFixed(0)}$ (${r.x.target >= px ? "+" : ""}${((r.x.target / px - 1) * 100).toFixed(0)}%)` : "",
      s ? `   📌 من أول ما رشحته (${s.day} على ${s.price.toFixed(2)}$): ${px >= s.price ? "+" : ""}${((px / s.price - 1) * 100).toFixed(1)}%` : "",
    ].filter(Boolean).join("\n");
  };
  return [
    head,
    `🔎 فحصت ${scanned} شركة كبيرة شرعية (سعرها 1$–200$) على 8 شروط من أسلوب بافيت.`,
    picks.length ? `💎 شركات قوية بسعر معقول (للمدى الطويل):\n\n${picks.map(block).join("\n\n")}` : "💎 هالأسبوع ما في شركة عدّت الشروط كلها.",
    near.length ? `👀 قريبة، ناقصها شرط أو شرطين:\n${near.map((r) => `• ${r.code} ⭐ ${r.g.score}/8 · ناقصها: ${r.g.checks.filter((c) => !c.ok).map((c) => c.ar.split(" (")[0]).join("، ")}`).join("\n")}` : "",
    "هذا أسلوب طويل المدى: شركة قوية تشتريها وتصبر عليها شهور وسنين، مو صفقة أيام. الأرقام من آخر 4 تقارير سنوية. تحليل، مو توصية، والقرار لك.",
  ].filter(Boolean).join("\n\n");
}
