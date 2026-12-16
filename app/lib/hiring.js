// 🌍 Hiring foreign analysts: each applicant brings a well-known trading style. Before he is
// hired, his style is tested on the last year of the 300 biggest US stocks, scored like the team:
// a "win" is the first target before the stop within 5 trading days. To be hired he needs the
// pass rate (60% by default) on 30 cases or more, AND to make money overall (a high win rate with
// small wins and big losses still loses). No AI, no tokens: arithmetic on daily bars.

const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
// The indicators, each worked out once per stock and kept (the interviews and the lab ask for
// them thousands of times): memo(arr, key, build) → the array of values by bar.
const memo = (() => {
  const m = new WeakMap();
  return (obj, key, build) => {
    let o = m.get(obj);
    if (!o) m.set(obj, (o = {}));
    return (o[key] ??= build());
  };
})();
const maArr = (cl, n) => memo(cl, `ma${n}`, () => {
  const out = new Array(cl.length).fill(null);
  let s = 0;
  for (let i = 0; i < cl.length; i++) {
    s += cl[i];
    if (i >= n) s -= cl[i - n];
    if (i + 1 >= n) out[i] = s / n;
  }
  return out;
});
const ma = (cl, i, n) => maArr(cl, n)[i];
const atrArr = (b, n) => memo(b, `atr${n}`, () => {
  const out = new Array(b.length).fill(null);
  const tr = b.map((x, j) => (j ? Math.max(x.high - x.low, Math.abs(x.high - b[j - 1].close), Math.abs(x.low - b[j - 1].close)) : 0));
  let s = 0;
  for (let i = 1; i < b.length; i++) {
    s += tr[i];
    if (i > n) s -= tr[i - n];
    if (i >= n) out[i] = s / n;
  }
  return out;
});
const atr = (b, i, n = 14) => atrArr(b, n)[i];
const rsiArr = (cl, n) => memo(cl, `rsi${n}`, () => {
  const out = new Array(cl.length).fill(50);
  let g = 0, l = 0;
  for (let i = 1; i < cl.length; i++) {
    const d = cl[i] - cl[i - 1];
    if (d > 0) g += d; else l -= d;
    if (i > n) {
      const e = cl[i - n] - cl[i - n - 1];
      if (e > 0) g -= e; else l += e;
    }
    if (i >= n) out[i] = l <= 1e-12 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
});
const rsiAt = (cl, i, n) => rsiArr(cl, n)[i];
const volArr = (b) => memo(b, "vol", () => b.map((x, i) => {
  const v = avg(b.slice(Math.max(0, i - 20), i).map((y) => y.volume));
  return v > 0 ? x.volume / v : 0;
}));
const volRel = (b, i) => volArr(b)[i];
// the closes of a stock, the same array every time (so the indicators above are kept)
export const closes = (b) => memo(b, "cl", () => b.map((x) => x.close));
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
  // ---- from the well-known open strategies (GitHub, TradingView) ----
  {
    id: "soren", name: "سورين", flag: "🇩🇰", style: "قوة الشمعة الداخلية (IBS)",
    about: "من استراتيجيات GitHub المشهورة: يشتري السهم الصاعد لما يسكّر قرب قاع يومه (IBS تحت 0.2)",
    grid: { ibs: [0.2, 0.1], tgt: [0.5, 1], stop: [2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m200 = ma(cl, i, 200), a = atr(b, i), x = b[i];
      if (!m200 || !a || cl[i] <= m200 || !(x.high > x.low) || (x.close - x.low) / (x.high - x.low) >= p.ibs) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "mateo", name: "ماتيو", flag: "🇺🇾", style: "الماكد مع RSI",
    about: "من استراتيجيات Freqtrade: يدخل لما الماكد يقطع لفوق وRSI بين 40 و55، والسهم فوق متوسط 200",
    grid: { tgt: [0.5, 1, 1.5], stop: [1.5, 2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const a = atr(b, i), m200 = ma(cl, i, 200);
      if (!a || !m200 || cl[i] <= m200 || i < 60) return null;
      const r = rsiAt(cl, i, 14);
      if (r < 40 || r > 55 || r <= rsiAt(cl, i - 1, 14)) return null;
      const ema = (arr, n) => arr.reduce((e, v, k) => (k ? e + (2 / (n + 1)) * (v - e) : v), 0);
      const macdAt = (k) => ema(cl.slice(k - 59, k + 1), 12) - ema(cl.slice(k - 59, k + 1), 26);
      const m = [];
      for (let k = i - 9; k <= i; k++) m.push(macdAt(k));
      if (!(m.at(-1) > ema(m, 9) && m.at(-2) <= ema(m.slice(0, -1), 9))) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "gunnar", name: "غونار", flag: "🇮🇸", style: "ارتداد الثلاثاء (Turnaround Tuesday)",
    about: "فكرة مشهورة: السهم الصاعد اللي ينزل يوم الاثنين، يشتريه على افتتاح الثلاثاء",
    grid: { tgt: [0.5, 1], stop: [2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const a = atr(b, i), m200 = ma(cl, i, 200);
      if (!a || !m200 || cl[i] <= m200 || new Date(b[i].time * 1000).getUTCDay() !== 1 || cl[i] >= cl[i - 1] * 0.99) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "ivan", name: "إيفان", flag: "🇭🇷", style: "انقلاب السوبرترند",
    about: "من استراتيجيات GitHub: يدخل أول ما يقلب مؤشر السوبرترند (ATR 10 × 3) لصاعد",
    grid: { tgt: [1, 1.5, 2], stop: [1.5, 2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const a = atr(b, i);
      if (!a || i < 30) return null;
      // the supertrend's direction, walked over the last 30 bars
      let up = true, lo = 0, hi = Infinity, was = true;
      for (let k = i - 29; k <= i; k++) {
        const m = (b[k].high + b[k].low) / 2, A = atr(b, k, 10) || a;
        const bl = m - 3 * A, bu = m + 3 * A;
        lo = cl[k - 1] > lo ? Math.max(bl, lo) : bl;
        hi = cl[k - 1] < hi ? Math.min(bu, hi) : bu;
        was = up;
        up = up ? cl[k] >= lo : cl[k] > hi;
      }
      if (!(up && !was)) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  // ---- from the research (Larry Connors' book; the turn-of-the-month studies) ----
  {
    id: "marek", name: "ماريك", flag: "🇸🇰", style: "السبعتين (Double 7s)",
    about: "من كتاب لاري كونرز: السهم فوق متوسط 200 يوم، ويسكّر على أقل سعر بـ 7 أيام، يشتريه",
    grid: { tgt: [0.5, 1, 1.5], stop: [2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m200 = ma(cl, i, 200), a = atr(b, i);
      if (!m200 || !a || cl[i] <= m200 || cl[i] > Math.min(...cl.slice(i - 6, i + 1))) return null;
      return tgtStop(cl, i, a, p);
    },
  },
  {
    id: "kaspar", name: "كاسبر", flag: "🇪🇪", style: "مطلع الشهر (Turn of the Month)",
    about: "من الدراسات: أغلب أرباح الأسهم تصير من آخر يوم بالشهر لين ثالث يوم من الشهر الجاي، فيدخل قبلها",
    grid: { tgt: [0.5, 1], stop: [2, 3], mkt: ["any", "up"] },
    setup(b, i, cl, p) {
      const m200 = ma(cl, i, 200), a = atr(b, i);
      if (!m200 || !a || cl[i] <= m200) return null;
      // the bar before the month's last trading day (weekdays left in the month after this one: exactly 1)
      const d = new Date(b[i].time * 1000);
      let left = 0;
      for (let k = d.getUTCDate() + 1, last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); k <= last; k++) {
        const wd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), k)).getUTCDay();
        if (wd !== 0 && wd !== 6) left++;
      }
      if (left !== 1) return null;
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
  return app.setup(b, i, cl, p, mood);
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
    const cl = closes(b);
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

// 🤖 every setup as a lesson for the model: { x (its numbers), y (1 if it reached its target), r (the result in R), day }
export function samples(app, series, { days = 5, from = 200, p = {}, mood = {}, fromDay = "", toDay = "9999", featuresAt } = {}) {
  const out = [];
  for (const b of series) {
    const cl = closes(b);
    for (let i = Math.max(from, 21); i < b.length - 1; i++) {
      const d = dayOf(b[i]);
      if (d < fromDay || d > toDay) continue;
      const s = setupAt(app, b, i, cl, p, mood);
      if (!s || !(s.stop > 0) || !(s.t1 > 0)) continue;
      const t = trial(b, i + 1, s, days);
      if (!t || t.res === "none") continue;
      const x = featuresAt(b, i, mood);
      if (x) out.push({ x, y: t.res === "win" ? 1 : 0, r: t.r, day: d });
    }
  }
  return out;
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
  return { ...best, r, split, before: split ? before(split) : "9999" };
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

// one line each (the list grows every day with the lab), the hired ones with their style
export function resultsText(results, bar = 0.6, { born = [], fired = [] } = {}) {
  const rows = [...results].sort((a, b) => Number(passes(b.r, bar) && !b.fired) - Number(passes(a.r, bar) && !a.fired) || (b.r.rate ?? 0) - (a.r.rate ?? 0));
  const pct = (x) => (x == null ? "—" : `${Math.round(x * 100)}%`);
  const ok = (x) => passes(x.r, bar) && !x.fired;
  const hired = rows.filter(ok);
  const line = (x) => `${ok(x) ? "✅" : "❌"} ${x.a.flag} ${x.a.name}: ${pct(x.r.rate)} من ${x.r.n} · ${x.r.avgR == null ? "—" : x.r.avgR > 0 ? "رابح" : "خسران"}${x.fired ? " · أداؤه الحقيقي ضعيف" : ""}`;
  return [
    "👩‍💼 مريم · نتائج مقابلات التوظيف",
    `الشرط: نجاح ${pct(bar)} وفوق على النص الثاني من السنة (اللي ما شافه)، ورابح بالمجموع.`,
    born.length ? `🧪 المختبر طوّر ${born.length === 1 ? "محلل جديد" : `${born.length} محللين جدد`}: ${born.map((d) => `${d.flag} ${d.name}`).join("، ")}` : "",
    hired.length ? `🎉 الفريق الأجنبي:\n${hired.map((x) => `${x.a.flag} ${x.a.name} · ${x.a.style}\n   نجاح ${pct(x.r.rate)} من ${x.r.n} توصية`).join("\n")}` : `ولا واحد عدّى الشرط اليوم.`,
    fired.length ? `👋 طلع من الفريق: ${fired.join("، ")}` : "",
    `📋 الكل:\n${rows.map(line).join("\n")}`,
    "الاختبار على أسعار حقيقية ما شافها المتقدم وهو يضبط أسلوبه. النتايج الماضية ما تضمن الجاية.",
  ].filter(Boolean).join("\n\n");
}

// ---------- 🧪 the lab: new applicants every day ----------
// The lab takes a style and adds one or two filters (only in a rising market, only on a red day,
// only with heavy volume…), then interviews the new analyst like any other. To join the
// applicants he must pass a harder bar than the daily interview (both halves of the year over the
// bar, and making money in both), so a lucky one doesn't slip through: many are tried.
export const FILTERS = {
  up: { ar: "بس والسوق العام صاعد", ok: (b, i, cl, mood) => mood[dayOf(b[i])] === "up" },
  red: { ar: "بس على يوم أحمر", ok: (b, i, cl) => cl[i] < cl[i - 1] * 0.99 },
  vol: { ar: "بسيولة فوق المعدل", ok: (b, i) => volRel(b, i) >= 1.2 },
  calm: { ar: "بسيولة هادية", ok: (b, i) => volRel(b, i) <= 0.9 },
  trend: { ar: "بس فوق متوسط 50 يوم", ok: (b, i, cl) => cl[i] > (ma(cl, i, 50) ?? Infinity) },
  rsiLow: { ar: "بس وRSI تحت 40", ok: (b, i, cl) => rsiAt(cl, i, 14) < 40 },
  big: { ar: "بس الأسهم فوق 50$", ok: (b, i, cl) => cl[i] >= 50 },
  weekDown: { ar: "بس بعد أسبوع نازل", ok: (b, i, cl) => cl[i] < cl[i - 5] },
};
const NAMES = [
  ["🇳🇱", "يان"], ["🇪🇸", "خافيير"], ["🇵🇹", "جواو"], ["🇵🇱", "توماش"], ["🇳🇴", "إريك"], ["🇨🇭", "لوكاس"],
  ["🇮🇪", "شون"], ["🇿🇦", "ثابو"], ["🇳🇬", "تشيدي"], ["🇦🇷", "ماتياس"], ["🇨🇱", "فيليبي"], ["🇻🇳", "مينه"],
  ["🇹🇭", "سومتشاي"], ["🇮🇩", "بودي"], ["🇲🇾", "عزيز"], ["🇵🇰", "عمران"], ["🇹🇷", "أمره"], ["🇬🇷", "نيكوس"],
  ["🇫🇮", "ميكو"], ["🇳🇿", "ريس"], ["🇧🇪", "تيبو"], ["🇦🇹", "فيليكس"], ["🇨🇿", "ياكوب"], ["🇭🇺", "بنس"],
  ["🇷🇴", "أندريه"], ["🇺🇦", "أوليكسي"], ["🇵🇭", "ميغيل"], ["🇰🇪", "كاماو"], ["🇲🇦", "يوسف"], ["🇯🇴", "زيد"],
];
// an applicant from the lab's record { id, base, filters, name, flag }
export function variant(def, base = APPLICANTS.find((a) => a.id === def.base)) {
  if (!base) return null;
  const fs = (def.filters || []).map((k) => FILTERS[k]).filter(Boolean);
  // 🤝 two styles learning from each other: both must see the setup the same day
  const b2 = def.base2 ? APPLICANTS.find((a) => a.id === def.base2) : null;
  const p2 = b2 ? combos(b2.grid)[0] : null;
  const extra = [b2 ? `ومع تأكيد أسلوب ${b2.name} (${b2.style})` : "", ...fs.map((f) => f.ar)].filter(Boolean).join(" و");
  return {
    id: def.id, name: def.name, flag: def.flag, lab: true, base: base.id,
    style: `${base.style}${extra ? ` ${extra}` : ""}`,
    about: `طوّره المختبر من أسلوب ${base.name}${extra ? `: ${extra}` : ""}`,
    grid: base.grid,
    setup(b, i, cl, p, mood = {}) {
      if (!fs.every((f) => f.ok(b, i, cl, mood))) return null;
      if (b2 && !b2.setup(b, i, cl, p2, mood)) return null;
      return base.setup(b, i, cl, p);
    },
  };
}
// a seeded random, so a day's lab is the same if it runs twice
function rng(seed) {
  let x = [...String(seed)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
// The day's lab: k new ideas (a base style and one or two filters, not tried before). Each is
// interviewed; one that passes both halves of the year joins the applicants. → { tried, born: [def] }
export function lab(series, { mood = {}, bar = 0.6, k = 8, seed = "", tried = [], used = [], from = 200 } = {}) {
  const rand = rng(seed);
  const bases = APPLICANTS.map((a) => a.id), fk = Object.keys(FILTERS);
  const ideas = [];
  for (let guard = 0; ideas.length < k && guard < 500; guard++) {
    const base = bases[Math.floor(rand() * bases.length)];
    // a third of the ideas pair two styles (they learn from each other); the rest add filters
    if (rand() < 0.34) {
      const base2 = bases[Math.floor(rand() * bases.length)];
      if (base2 === base) continue;
      const key = `${base}&${base2}`;
      if (tried.includes(key) || ideas.some((x) => x.key === key)) continue;
      ideas.push({ key, base, base2, filters: [] });
      continue;
    }
    const f1 = fk[Math.floor(rand() * fk.length)], f2 = rand() < 0.5 ? fk[Math.floor(rand() * fk.length)] : null;
    const filters = [...new Set([f1, f2].filter(Boolean))].sort();
    const key = `${base}+${filters.join("+")}`;
    if (tried.includes(key) || ideas.some((x) => x.key === key)) continue;
    ideas.push({ key, base, filters });
  }
  const free = NAMES.filter(([, n]) => !used.includes(n));
  const born = [];
  for (const idea of ideas) {
    const def = { id: `lab-${idea.key}`, base: idea.base, ...(idea.base2 ? { base2: idea.base2 } : {}), filters: idea.filters, flag: "🧪", name: "?" };
    const app = variant(def);
    const iv = interview({ ...app, setup: (b, i, cl, p) => app.setup(b, i, cl, p, mood) }, series, { mood, bar, from });
    // the harder bar: over the bar and making money on both halves
    if (passes(iv.train, bar) && passes(iv.r, bar) && iv.r.avgR >= 0.02 && free.length) {
      const [flag, name] = free.shift();
      born.push({ ...def, flag, name, p: iv.p, rate: iv.r.rate, n: iv.r.n, avgR: iv.r.avgR });
    }
  }
  return { tried: ideas.map((x) => x.key), born };
}

export const _test = { rsiAt, ma, atr, volRel };

// 🎓 learning from his own losses: which one plain rule (one of the lab's filters) would have kept
// him out of the most losing trades on the first half of the year, without costing the winners?
// Kept only if, on the second half (unseen), the trades it lets through won more AND made more.
// → { rule, before, after } or null
export function selfReview(app, series, { p = {}, mood = {}, split, before: toDay, from = 200 } = {}) {
  if (!split) return null;
  const withRule = (k) => ({ ...app, setup: (b, i, cl, pp, m = {}) => (FILTERS[k].ok(b, i, cl, m) ? app.setup(b, i, cl, pp, m) : null) });
  const base0 = exam(app, series, { p, mood, from, toDay });
  let best = null;
  for (const k of Object.keys(FILTERS)) {
    const r = exam(withRule(k), series, { p, mood, from, toDay });
    if (r.n >= 30 && r.avgR > base0.avgR && r.rate > base0.rate && (!best || r.avgR > best.r.avgR)) best = { k, r };
  }
  if (!best) return null;
  const before = exam(app, series, { p, mood, from, fromDay: split });
  const after = exam(withRule(best.k), series, { p, mood, from, fromDay: split });
  return after.n >= 30 && after.rate > before.rate && after.avgR > before.avgR ? { rule: best.k, ar: FILTERS[best.k].ar, before, after } : null;
}
