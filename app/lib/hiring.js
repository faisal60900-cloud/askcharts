// 🌍 Hiring foreign analysts: each applicant brings a well-known trading style. Before he is
// hired, his style is tested on the last year of the 300 biggest US stocks, scored like the team:
// a "win" is the first target before the stop within 5 trading days. To be hired he needs the
// pass rate (90% by default) on 30 cases or more, AND to make money overall (a high win rate with
// small wins and big losses still loses). No AI, no tokens: arithmetic on daily bars.

const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const ma = (cl, i, n) => (i + 1 >= n ? avg(cl.slice(i + 1 - n, i + 1)) : null);
function atr(b, i, n = 14) {
  if (i < n) return null;
  let s = 0;
  for (let j = i - n + 1; j <= i; j++) s += Math.max(b[j].high - b[j].low, Math.abs(b[j].high - b[j - 1].close), Math.abs(b[j].low - b[j - 1].close));
  return s / n;
}
function rsiAt(cl, i, n) {
  if (i < n) return 50;
  let g = 0, l = 0;
  for (let j = i - n + 1; j <= i; j++) {
    const d = cl[j] - cl[j - 1];
    d > 0 ? (g += d) : (l -= d);
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
const volRel = (b, i) => {
  const v = avg(b.slice(Math.max(0, i - 20), i).map((x) => x.volume));
  return v > 0 ? b[i].volume / v : 0;
};
const r2 = (v) => +v.toFixed(2);

// Each style: setup(b, i) at the close of bar i → { entry (a price to break the next days, or
// null: bought at the next open), stop, t1 } or null. The levels are the style's own, untuned.
export const APPLICANTS = [
  {
    id: "larry", name: "لاري", flag: "🇺🇸", style: "الارتداد السريع (RSI 2)",
    about: "يشتري السهم الصاعد على المدى الطويل لما ينزل بقوة يومين، ويبيع أول ارتداد",
    setup(b, i, cl) {
      const m200 = ma(cl, i, 200), a = atr(b, i);
      if (!m200 || !a || cl[i] <= m200 || rsiAt(cl, i, 2) >= 10) return null;
      return { entry: null, stop: r2(cl[i] - 2 * a), t1: r2(cl[i] + a) };
    },
  },
  {
    id: "james", name: "جيمس", flag: "🇬🇧", style: "الشراء على التصحيح في الاتجاه الصاعد",
    about: "ينتظر السهم الصاعد يرجع لمتوسط 20 يوم، ويدخل أول ما يرتد منه",
    setup(b, i, cl) {
      const m20 = ma(cl, i, 20), m50 = ma(cl, i, 50), m200 = ma(cl, i, 200), a = atr(b, i);
      if (!m200 || !a || !(m20 > m50 && m50 > m200) || b[i].low > m20 * 1.01 || cl[i] < m20) return null;
      const r = rsiAt(cl, i, 14);
      if (r < 40 || r > 60) return null;
      const entry = r2(b[i].high * 1.002), stop = r2(Math.min(b[i].low, m20) - 0.5 * a);
      return { entry, stop, t1: r2(entry + (entry - stop)) };
    },
  },
  {
    id: "mark", name: "مارك", flag: "🇺🇸", style: "اختراق بعد هدوء السعر (VCP)",
    about: "يدوّر على سهم صاعد يتحرك بنطاق ضيق أسبوعين، ويدخل أول ما يخترقه بسيولة",
    setup(b, i, cl) {
      const m50 = ma(cl, i, 50), m200 = ma(cl, i, 200);
      if (!m200 || !(cl[i] > m50 && m50 > m200)) return null;
      const box = b.slice(i - 10, i);
      const hi = Math.max(...box.map((x) => x.high)), lo = Math.min(...box.map((x) => x.low));
      if ((hi - lo) / hi > 0.08 || cl[i] <= hi || volRel(b, i) < 1.3) return null;
      const entry = r2(b[i].high * 1.002), stop = r2(Math.max(lo, entry * 0.92));
      return { entry, stop, t1: r2(entry + (entry - stop)) };
    },
  },
  {
    id: "hans", name: "هانز", flag: "🇩🇪", style: "الفجوة الصاعدة بسيولة (Gap & Go)",
    about: "يدخل السهم اللي يفتح بفجوة فوق قمة أمس ويكمل صعود بسيولة ضعفين",
    setup(b, i, cl) {
      const m50 = ma(cl, i, 50);
      if (!m50 || b[i].open < b[i - 1].high * 1.02 || cl[i] <= b[i].open || volRel(b, i) < 2 || cl[i] < m50) return null;
      const entry = r2(b[i].high * 1.002), stop = r2(Math.max(b[i].low, entry * 0.92));
      return { entry, stop, t1: r2(entry + (entry - stop)) };
    },
  },
  {
    id: "oliver", name: "أوليفر", flag: "🇦🇺", style: "ثلاث أيام نزول متتالية",
    about: "يشتري السهم الصاعد على المدى الطويل بعد 3 أيام نزول ورا بعض",
    setup(b, i, cl) {
      const m200 = ma(cl, i, 200), a = atr(b, i);
      if (!m200 || !a || cl[i] <= m200 || !(cl[i] < cl[i - 1] && cl[i - 1] < cl[i - 2] && cl[i - 2] < cl[i - 3])) return null;
      return { entry: null, stop: r2(cl[i] - 2 * a), t1: r2(cl[i] + a) };
    },
  },
  {
    id: "chen", name: "تشن", flag: "🇸🇬", style: "اختراق قمة السنة",
    about: "يدخل السهم اللي يسجل أعلى سعر له في سنة بسيولة قوية",
    setup(b, i, cl) {
      const a = atr(b, i);
      if (!a || i < 251) return null;
      const hi = Math.max(...b.slice(i - 250, i).map((x) => x.high));
      if (cl[i] <= hi || volRel(b, i) < 1.5) return null;
      return { entry: null, stop: r2(cl[i] - 2 * a), t1: r2(cl[i] + 2 * a) };
    },
  },
];

// From bar `from` on: "win", "loss" (stop first, or both in one bar), "flat", or "none" (never
// triggered); with the result in R (the risk: entry − stop) for the money test.
export function trial(b, from, { entry, stop, t1 }, days = 5) {
  let inAt = -1, px = null;
  const end = Math.min(b.length - 1, from + days - 1);
  if (end - from + 1 < days) return null;
  for (let j = from; j <= end; j++) {
    const x = b[j];
    if (inAt < 0) {
      if (entry == null) px = x.open;
      else if (x.high >= entry) px = Math.max(entry, x.open);
      else continue;
      inAt = j;
    }
    const R = px - stop;
    if (!(R > 0)) return { res: "none" };
    if (x.low <= stop) return { res: "loss", r: (Math.min(stop, x.open) - px) / R };
    if (x.high >= t1) return { res: "win", r: (t1 - px) / R };
  }
  if (inAt < 0) return { res: "none" };
  return { res: "flat", r: (b[end].close - px) / (px - stop) };
}

// An applicant's year: every setup on every stock, the next trading days. { n, w, l, f, rate, avgR }
export function exam(app, series, { days = 5, from = 200 } = {}) {
  let w = 0, l = 0, f = 0, sumR = 0;
  for (const b of series) {
    const cl = b.map((x) => x.close);
    for (let i = Math.max(from, 21); i < b.length - 1; i++) {
      const s = app.setup(b, i, cl);
      if (!s || !(s.stop > 0) || !(s.t1 > 0)) continue;
      const t = trial(b, i + 1, s, days);
      if (!t || t.res === "none") continue;
      t.res === "win" ? w++ : t.res === "loss" ? l++ : f++;
      sumR += t.r;
    }
  }
  const n = w + l + f;
  return { n, w, l, f, rate: n ? w / n : null, avgR: n ? sumR / n : null };
}

// hired: the bar (90%) on 30 cases or more, and making money (avgR > 0)
export const passes = (r, bar = 0.9) => r.n >= 30 && r.rate >= bar && r.avgR > 0;

export function adText(bar = 0.9) {
  return [
    "📢 إعلان توظيف: محللين أجانب",
    "فريق فيصل للأسهم الأمريكية يفتح باب التوظيف لمحللين من برا الكويت.",
    `✅ شرط القبول: نسبة نجاح توصياتك ${Math.round(bar * 100)}% وفوق (الهدف الأول قبل الوقف خلال 5 أيام)، على 30 توصية بالأقل، وأسلوبك يطلع رابح بالمجموع.`,
    "🧪 الاختبار: أسلوبك يتجرب على أكبر 300 سهم أمريكي لآخر سنة كاملة. الأرقام تحكم، مو الكلام.",
    `👥 المتقدمين:\n${APPLICANTS.map((a) => `${a.flag} ${a.name}: ${a.style}\n   ${a.about}`).join("\n")}`,
  ].join("\n\n");
}

export function resultsText(results, bar = 0.9) {
  const rows = [...results].sort((a, b) => (b.r.rate ?? 0) - (a.r.rate ?? 0));
  const pct = (x) => `${Math.round(x * 100)}%`;
  const hired = rows.filter((x) => passes(x.r, bar));
  return [
    "👩‍💼 مريم · نتائج مقابلات التوظيف",
    rows.map(({ a, r }) => `${passes(r, bar) ? "✅" : "❌"} ${a.flag} ${a.name} (${a.style})\n   نجاح ${r.rate == null ? "—" : pct(r.rate)} من ${r.n} توصية (${r.w} هدف، ${r.l} وقف، ${r.f} بدون نتيجة)\n   بالمجموع: ${r.avgR == null ? "—" : `${r.avgR >= 0 ? "رابح" : "خسران"} ${r.avgR >= 0 ? "+" : ""}${r.avgR.toFixed(2)} من المخاطرة بكل صفقة`}`).join("\n\n"),
    hired.length ? `🎉 انقبل: ${hired.map((x) => x.a.name).join("، ")}` : `ولا واحد وصل ${pct(bar)}، فما توظف أحد. ${rows[0]?.r.rate != null ? `أعلى واحد ${rows[0].a.name} بـ ${pct(rows[0].r.rate)}.` : ""}`,
    "الاختبار على سنة كاملة من الأسعار الحقيقية. النتايج الماضية ما تضمن الجاية.",
  ].join("\n\n");
}
