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

// Each style: setup(b, i, cl, p) at the close of bar i → { entry (a price to break the next days,
// or null: bought at the next open), stop, t1 } or null. p: the style's settings, which the
// applicant picks himself on the first half of the year (grid), before he's examined on the second.
const tgtStop = (cl, i, a, p) => ({ entry: null, stop: r2(cl[i] - p.stop * a), t1: r2(cl[i] + p.tgt * a) });
const rr = (entry, stop, p) => ({ entry, stop, t1: r2(entry + p.rr * (entry - stop)) });
export const APPLICANTS = [
  {
    id: "larry", name: "لاري", flag: "🇺🇸", style: "الارتداد السريع (RSI 2)",
    about: "يشتري السهم الصاعد على المدى الطويل لما ينزل بقوة يومين، ويبيع أول ارتداد",
    grid: { rsi: [10, 5], tgt: [0.5, 0.75, 1], stop: [2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m200 = ma(cl, i, 200), a = atr(b, i);
      if (!m200 || !a || cl[i] <= m200 || rsiAt(cl, i, 2) >= p.rsi) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "james", name: "جيمس", flag: "🇬🇧", style: "الشراء على التصحيح في الاتجاه الصاعد",
    about: "ينتظر السهم الصاعد يرجع لمتوسط 20 يوم، ويدخل أول ما يرتد منه",
    grid: { rr: [0.5, 1], rsiMax: [60, 50], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m20 = ma(cl, i, 20), m50 = ma(cl, i, 50), m200 = ma(cl, i, 200), a = atr(b, i);
      if (!m200 || !a || !(m20 > m50 && m50 > m200) || b[i].low > m20 * 1.01 || cl[i] < m20) return null;
      const r = rsiAt(cl, i, 14);
      if (r < 40 || r > p.rsiMax) return null;
      const entry = r2(b[i].high * 1.002);
      return rr(entry, r2(Math.min(b[i].low, m20) - 0.5 * a), p);
    },
  },
  {
    id: "mark", name: "مارك", flag: "🇺🇸", style: "اختراق بعد هدوء السعر (VCP)",
    about: "يدوّر على سهم صاعد يتحرك بنطاق ضيق أسبوعين، ويدخل أول ما يخترقه بسيولة",
    grid: { rr: [0.5, 1], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m50 = ma(cl, i, 50), m200 = ma(cl, i, 200);
      if (!m200 || !(cl[i] > m50 && m50 > m200)) return null;
      const box = b.slice(i - 10, i);
      const hi = Math.max(...box.map((x) => x.high)), lo = Math.min(...box.map((x) => x.low));
      if ((hi - lo) / hi > 0.08 || cl[i] <= hi || volRel(b, i) < 1.3) return null;
      const entry = r2(b[i].high * 1.002);
      return rr(entry, r2(Math.max(lo, entry * 0.92)), p);
    },
  },
  {
    id: "hans", name: "هانز", flag: "🇩🇪", style: "الفجوة الصاعدة بسيولة (Gap & Go)",
    about: "يدخل السهم اللي يفتح بفجوة فوق قمة أمس ويكمل صعود بسيولة ضعفين",
    grid: { rr: [0.5, 1], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m50 = ma(cl, i, 50);
      if (!m50 || b[i].open < b[i - 1].high * 1.02 || cl[i] <= b[i].open || volRel(b, i) < 2 || cl[i] < m50) return null;
      const entry = r2(b[i].high * 1.002);
      return rr(entry, r2(Math.max(b[i].low, entry * 0.92)), p);
    },
  },
  {
    id: "oliver", name: "أوليفر", flag: "🇦🇺", style: "ثلاث أيام نزول متتالية",
    about: "يشتري السهم الصاعد على المدى الطويل بعد 3 أيام نزول ورا بعض",
    grid: { tgt: [0.5, 0.75, 1], stop: [2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m200 = ma(cl, i, 200), a = atr(b, i);
      if (!m200 || !a || cl[i] <= m200 || !(cl[i] < cl[i - 1] && cl[i - 1] < cl[i - 2] && cl[i - 2] < cl[i - 3])) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "chen", name: "تشن", flag: "🇸🇬", style: "اختراق قمة السنة",
    about: "يدخل السهم اللي يسجل أعلى سعر له في سنة بسيولة قوية",
    grid: { tgt: [1, 2], stop: [2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const a = atr(b, i);
      if (!a || i < 251) return null;
      const hi = Math.max(...b.slice(i - 250, i).map((x) => x.high));
      if (cl[i] <= hi || volRel(b, i) < 1.5) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  // ---- more applicants, from around the world ----
  {
    id: "kenji", name: "كينجي", flag: "🇯🇵", style: "سحابة إيشيموكو",
    about: "يدخل لما خط التحويل يقطع خط الأساس لفوق والسعر فوق السحابة",
    grid: { tgt: [0.5, 1, 1.5], stop: [1.5, 2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const a = atr(b, i);
      if (!a || i < 80) return null;
      const mid = (n, k = i) => (Math.max(...b.slice(k - n + 1, k + 1).map((x) => x.high)) + Math.min(...b.slice(k - n + 1, k + 1).map((x) => x.low))) / 2;
      const ten = mid(9), kij = mid(26), ten0 = mid(9, i - 1), kij0 = mid(26, i - 1);
      const spanA = (mid(9, i - 26) + mid(26, i - 26)) / 2, spanB = mid(52, i - 26);
      if (!(ten > kij && ten0 <= kij0 && cl[i] > Math.max(spanA, spanB))) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "rahul", name: "راهول", flag: "🇮🇳", style: "قاع بولينجر في الاتجاه الصاعد",
    about: "يشتري السهم الصاعد لما يسكّر تحت الحد السفلي لبولينجر، ويبيع على الرجوع للوسط",
    grid: { tgt: [0.5, 1, 1.5], stop: [2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m200 = ma(cl, i, 200), m20 = ma(cl, i, 20), a = atr(b, i);
      if (!m200 || !a || cl[i] <= m200) return null;
      const sd = Math.sqrt(avg(cl.slice(i - 19, i + 1).map((v) => (v - m20) ** 2)));
      if (cl[i] >= m20 - 2 * sd) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "pierre", name: "بيير", flag: "🇫🇷", style: "تقاطع الماكد فوق الصفر",
    about: "يدخل لما الماكد يقطع خط الإشارة لفوق وهو فوق الصفر، والسهم صاعد",
    grid: { tgt: [0.5, 1, 1.5], stop: [1.5, 2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const a = atr(b, i), m200 = ma(cl, i, 200);
      if (!a || !m200 || cl[i] <= m200 || i < 60) return null;
      const ema = (arr, n) => arr.reduce((e, v, k) => (k ? e + (2 / (n + 1)) * (v - e) : v), 0);
      const macdAt = (k) => ema(cl.slice(k - 59, k + 1), 12) - ema(cl.slice(k - 59, k + 1), 26);
      const m = [];
      for (let k = i - 9; k <= i; k++) m.push(macdAt(k));
      const sig = ema(m, 9), sig0 = ema(m.slice(0, -1), 9);
      if (!(m.at(-1) > 0 && m.at(-1) > sig && m.at(-2) <= sig0)) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "carlos", name: "كارلوس", flag: "🇧🇷", style: "أضيق يوم في أسبوع (NR7)",
    about: "يدوّر على أضيق يوم من 7 أيام في سهم صاعد، ويدخل أول ما يكسر قمته",
    grid: { rr: [0.5, 1, 1.5], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m50 = ma(cl, i, 50), m200 = ma(cl, i, 200);
      if (!m200 || !(cl[i] > m50 && m50 > m200)) return null;
      const rng = (x) => x.high - x.low;
      if (b.slice(i - 6, i).some((x) => rng(x) <= rng(b[i]))) return null;
      const entry = r2(b[i].high * 1.001);
      return rr(entry, r2(b[i].low * 0.999), p);
    },
  },
  {
    id: "minjun", name: "مين-جون", flag: "🇰🇷", style: "شمعة المطرقة على الدعم",
    about: "يشتري لما تطلع شمعة مطرقة على متوسط 50 يوم في سهم صاعد",
    grid: { rr: [0.5, 1, 1.5], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m50 = ma(cl, i, 50), m200 = ma(cl, i, 200), x = b[i];
      if (!m200 || m50 <= m200 || x.low > m50 * 1.01 || cl[i] < m50) return null;
      const body = Math.abs(x.close - x.open), low = Math.min(x.open, x.close) - x.low, up = x.high - Math.max(x.open, x.close);
      if (!(low >= 2 * body && up <= body && x.high > x.low)) return null;
      const entry = r2(x.high * 1.001);
      return rr(entry, r2(x.low * 0.999), p);
    },
  },
  {
    id: "liam", name: "ليام", flag: "🇨🇦", style: "الانعكاس بعد فجوة نازلة",
    about: "يشتري السهم اللي يفتح تحت قاع أمس ويسكّر فوق إغلاق أمس",
    grid: { tgt: [0.5, 1, 1.5], stop: [1.5, 2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const a = atr(b, i), m200 = ma(cl, i, 200);
      if (!a || !m200 || cl[i] <= m200 || b[i].open >= b[i - 1].low || cl[i] <= cl[i - 1]) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "marco", name: "ماركو", flag: "🇮🇹", style: "ويليامز %R تشبع بيع",
    about: "يشتري السهم الصاعد لما مؤشر ويليامز يوصل تشبع بيع ويرجع",
    grid: { tgt: [0.5, 1, 1.5], stop: [2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const a = atr(b, i), m200 = ma(cl, i, 200);
      if (!a || !m200 || cl[i] <= m200) return null;
      const w = (k) => {
        const s = b.slice(k - 13, k + 1), hi = Math.max(...s.map((x) => x.high)), lo = Math.min(...s.map((x) => x.low));
        return hi > lo ? ((hi - cl[k]) / (hi - lo)) * -100 : -50;
      };
      if (!(w(i - 1) < -90 && w(i) > -80)) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "diego", name: "دييغو", flag: "🇲🇽", style: "أول تصحيح بعد اختراق",
    about: "يدوّر على سهم اخترق قمة 20 يوم قبل أيام، ويشتري أول تصحيح بيومين",
    grid: { rr: [0.5, 1, 1.5], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m50 = ma(cl, i, 50);
      if (!m50 || cl[i] < m50 || i < 30) return null;
      const broke = [3, 4, 5, 6].some((k) => cl[i - k] > Math.max(...b.slice(i - k - 20, i - k).map((x) => x.high)));
      if (!broke || !(cl[i] < cl[i - 1] && cl[i - 1] < cl[i - 2])) return null;
      const entry = r2(b[i].high * 1.001);
      return rr(entry, r2(Math.min(b[i].low, b[i - 1].low) * 0.995), p);
    },
  },
  {
    id: "ahmed", name: "أحمد", flag: "🇪🇬", style: "الزخم الأسبوعي القوي",
    about: "يختار السهم اللي طلع أكثر من 8% بأسبوع وسيولته قوية، ويدخل على كسر قمة أمس",
    grid: { rr: [0.5, 1, 1.5], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m50 = ma(cl, i, 50);
      if (!m50 || cl[i] < m50 || cl[i] / cl[i - 5] < 1.08 || volRel(b, i) < 1.2 || rsiAt(cl, i, 14) > 75) return null;
      const entry = r2(b[i].high * 1.001);
      return rr(entry, r2(Math.max(b[i].low, entry * 0.93)), p);
    },
  },
  {
    id: "lars", name: "لارس", flag: "🇸🇪", style: "الارتداد من متوسط 200 يوم",
    about: "يشتري السهم لما ينزل يلمس متوسط 200 يوم ويرتد منه",
    grid: { tgt: [0.5, 1, 1.5], stop: [1.5, 2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const a = atr(b, i), m200 = ma(cl, i, 200), m50 = ma(cl, i, 50);
      if (!a || !m200 || m50 <= m200 || b[i].low > m200 * 1.005 || cl[i] < m200) return null;
      return tgtStop(cl, i, a, p);
    },
  },
];
// every combination of a style's settings
export function combos(grid = {}) {
  return Object.entries(grid).reduce((all, [k, vals]) => all.flatMap((c) => vals.map((v) => ({ ...c, [k]: v }))), [{}]);
}
const dayOf = (x) => new Date(x.time * 1000).toISOString().slice(0, 10);
// the style's setup on bar i with its settings, the market's mood too (mkt "up": only when SPY is over its 50-day average)
export function setupAt(app, b, i, cl, p = {}, mood = {}) {
  if (p.mkt === "up" && mood[dayOf(b[i])] !== "up") return null;
  return app.setup(b, i, cl, p);
}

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

// An applicant's record: every setup on every stock between two dates (New York days, the
// setup's day), the next trading days. { n, w, l, f, rate, avgR }
export function exam(app, series, { days = 5, from = 200, p = {}, mood = {}, fromDay = "", toDay = "9999" } = {}) {
  let w = 0, l = 0, f = 0, sumR = 0;
  for (const b of series) {
    const cl = b.map((x) => x.close);
    for (let i = Math.max(from, 21); i < b.length - 1; i++) {
      const d = dayOf(b[i]);
      if (d < fromDay || d > toDay) continue;
      const s = setupAt(app, b, i, cl, p, mood);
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

// The interview: the applicant tunes his settings on the first half of the year (the most money
// with a rate over the bar, 30 cases or more), then he's examined on the second half, which he hasn't seen.
// { p, train, r (the exam) }
export function interview(app, series, { mood = {}, from = 200, bar = 0.6 } = {}) {
  const days = [...new Set(series.flatMap((b) => b.slice(from).map(dayOf)))].sort();
  const split = days[Math.floor(days.length / 2)] || "";
  const before = (d) => new Date(Date.parse(`${d}T12:00:00Z`) - 86400e3).toISOString().slice(0, 10);
  let best = null;
  for (const p of combos(app.grid)) {
    const t = exam(app, series, { p, mood, from, toDay: split ? before(split) : "9999" });
    // the most money among the settings over the bar; then, failing that, the best rate
    const score = (x) => (x.n >= 30 && x.avgR > 0 && x.rate >= bar ? 100 + x.avgR : 0) + (x.n >= 30 && x.avgR > 0 ? 10 : 0) + (x.rate ?? 0);
    if (!best || score(t) > score(best.train)) best = { p, train: t };
  }
  const r = exam(app, series, { p: best.p, mood, from, fromDay: split });
  return { ...best, r, split };
}

// hired: the bar (60%) on 30 cases or more, and making money (avgR > 0)
export const passes = (r, bar = 0.6) => r.n >= 30 && r.rate >= bar && r.avgR > 0;

export function adText(bar = 0.6) {
  return [
    "📢 إعلان توظيف: محللين أجانب",
    "فريق فيصل للأسهم الأمريكية يفتح باب التوظيف لمحللين من كل دول العالم. المقابلات كل يوم عمل.",
    `✅ شرط القبول: نسبة نجاح توصياتك ${Math.round(bar * 100)}% وفوق (الهدف الأول قبل الوقف خلال 5 أيام)، على 30 توصية بالأقل، وأسلوبك يطلع رابح بالمجموع (ربحك أكبر من خسارتك).`,
    "🧪 الاختبار: تضبط أسلوبك (الهدف والوقف ومتى تدخل) على أول نص سنة من أكبر 300 سهم أمريكي، وبعدها تنختبر على النص الثاني اللي ما شفته. الأرقام تحكم، مو الكلام.",
    `👥 المتقدمين:\n${APPLICANTS.map((a) => `${a.flag} ${a.name}: ${a.style}\n   ${a.about}`).join("\n")}`,
  ].join("\n\n");
}

export function resultsText(results, bar = 0.6) {
  const rows = [...results].sort((a, b) => (b.r.rate ?? 0) - (a.r.rate ?? 0));
  const pct = (x) => `${Math.round(x * 100)}%`;
  const hired = rows.filter((x) => passes(x.r, bar));
  return [
    "👩‍💼 مريم · نتائج مقابلات التوظيف",
    rows.map(({ a, r }) => `${passes(r, bar) ? "✅" : "❌"} ${a.flag} ${a.name} (${a.style})\n   نجاح ${r.rate == null ? "—" : pct(r.rate)} من ${r.n} توصية (${r.w} هدف، ${r.l} وقف، ${r.f} بدون نتيجة)\n   ${r.train ? `(ضبط أسلوبه على النص الأول: ${Math.round((r.train.rate ?? 0) * 100)}%، والاختبار على النص الثاني) · ` : ""}بالمجموع: ${r.avgR == null ? "—" : `${r.avgR >= 0 ? "رابح" : "خسران"} ${r.avgR >= 0 ? "+" : ""}${r.avgR.toFixed(2)} من المخاطرة بكل صفقة`}`).join("\n\n"),
    hired.length ? `🎉 انقبل: ${hired.map((x) => x.a.name).join("، ")}` : `ولا واحد وصل ${pct(bar)}، فما توظف أحد. ${rows[0]?.r.rate != null ? `أعلى واحد ${rows[0].a.name} بـ ${pct(rows[0].r.rate)}.` : ""}`,
    "الاختبار على أسعار حقيقية ما شافها المتقدم وهو يضبط أسلوبه. النتايج الماضية ما تضمن الجاية.",
  ].join("\n\n");
}
