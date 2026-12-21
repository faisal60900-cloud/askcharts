// US market watch (مراقبة السوق الأمريكي): while New York is open, scan the most traded US stocks
// every few minutes and send each new entry signal to Telegram with its breakout, stop, trailing
// stop and targets, an Arabic analyst note from the person's own AI, and the signal's record. It
// also sends Arabic news for the stocks it signalled, and three briefs a day: before the open, after
// the open and after the close. Runs on the server, with the browser closed.
import { getCandles, nasdaqScreener, usMarket, nasdaqLiveQuotes } from "./providers.js";
import * as store from "./store.js";
import * as alerts from "./alerts.js";
import * as kwwatch from "./kwwatch.js";
import * as sharia from "./sharia.js";
import { news as newsOf } from "./market-info.js";
import { write, ANALYST } from "./ai-write.js";
import * as aiw from "./ai-write.js";
import { scanRow, US_TARGETS_R } from "../public/lib/kuwait-scan.js";
import { ema } from "../public/lib/indicators.js";
import * as trades from "./trades.js";
import { flowFor } from "./flow.js";
import * as prealert from "./prealert.js";
import * as watchlist from "./watchlist.js";
import * as usflow from "./usflow.js";
import { movers, checkTargets } from "./premovers.js";
import { about, aboutLine } from "./about.js";

// light: only the close summary of the day's reports (no pre-market brief, radar or after-open brief)
// minPrice / maxPrice: the recommendations only for stocks in this price range (dollars)
const DEFAULTS = { on: false, every: 15, size: 300, minValue: 20e6, news: true, briefs: true, ai: true, light: true, prealerts: true, minPrice: 1, maxPrice: 200, aiMax: 5 };
let cfg = { ...DEFAULTS, ...store.read("uswatch", {}) };
let state = { sent: {}, newsSeen: {}, watched: {}, briefs: {}, lastRun: null, lastScanAt: 0, lastNewsAt: 0, lastEntries: [], near: [], lastError: null, ...store.read("uswatch-state", {}) };
const saveState = () => store.write("uswatch-state", state);
// sent keys were stock|level|day; now stock|day (one signal a stock a day)
for (const k of Object.keys(state.sent || {})) {
  const p = k.split("|");
  if (p.length === 3) state.sent[`${p[0]}|${p[2]}`] = state.sent[k];
}

let timer = null,
  busy = false;

// ---------- New York time ----------
export function ny(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, day, min: Number(p.hour) * 60 + Number(p.minute), weekday: day >= 1 && day <= 5 };
}
// What a minute of the day calls for. Briefs: before the open (9:00-9:29), after the first
// half hour (9:45-11:00, after a scan) and after the close (16:02-17:30).
export function due(m, flags = {}) {
  if (!m.weekday) return {};
  return {
    pre: m.min >= 9 * 60 && m.min < 9 * 60 + 30 && !flags.pre,
    // the pre-market radar, before the opening auction (the opening cross is at 9:30)
    radar: m.min >= 9 * 60 + 15 && m.min < 9 * 60 + 30 && !flags.radar,
    // the biggest pre-market movers and your stocks (lib/premovers.js), half an hour before the open
    movers: m.min >= 9 * 60 && m.min < 9 * 60 + 25 && !flags.movers,
    // the first half hour: scan every 5 minutes, breakouts come early
    fast: m.min >= 9 * 60 + 30 && m.min < 10 * 60,
    open: m.min >= 9 * 60 + 40 && m.min < 11 * 60 && !flags.open,
    close: m.min >= 16 * 60 + 2 && m.min < 17 * 60 + 30 && !flags.close,
    // until 20:00: results after the close come out between 16:00 and 18:00
    news: m.min >= 7 * 60 && m.min < 20 * 60,
  };
}

// a stock's price inside the recommendations' range
export const priceOk = (p) => p > 0 && p >= (cfg.minPrice ?? 0) && p <= (cfg.maxPrice ?? Infinity);
export const settings = () => ({ ...cfg, aiError: aiw.lastError, ny: ny(), telegram: kwwatch.settings().telegram, lastRun: state.lastRun, lastEntries: state.lastEntries, near: state.near, lastError: state.lastError, watched: Object.keys(state.watched), trades: trades.list("us"), briefsToday: state.briefs[ny().date] || {} });

export function update(patch = {}) {
  const next = { ...cfg };
  for (const k of ["on", "news", "briefs", "ai", "light", "prealerts"]) if (k in patch) next[k] = !!patch[k];
  if ("every" in patch) next.every = Math.min(60, Math.max(5, Number(patch.every) || 15));
  if ("size" in patch) next.size = [100, 300, 500, 1000].includes(Number(patch.size)) ? Number(patch.size) : 300;
  if ("minValue" in patch) next.minValue = Math.max(0, Number(patch.minValue) || 0);
  cfg = next;
  store.write("uswatch", cfg);
  schedule();
  return settings();
}

// ---------- sending ----------
async function send(text, { symbol = "", name = "السوق الأمريكي" } = {}) {
  const t = text.length > 3900 ? text.slice(0, 3890) + "…" : text;
  await alerts.notify({ symbol, name, text: t, notify: { toast: true, sound: true, desktop: true } });
  if (kwwatch.settings().telegram) return kwwatch.sendTelegram(t, "us").catch((e) => ((state.lastError = `تيليجرام: ${e.message}`), null));
  return null;
}
const ai = (prompt, maxTokens, { cheap = false } = {}) => (cfg.ai ? write(ANALYST, prompt, { maxTokens, cheap }) : Promise.resolve(null));

const n2 = (v, d = 2) => (v == null || !Number.isFinite(v) ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d }));
const pct = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${n2(v, 2)}%`);
const usd = (v) => `${n2(v)}$`;

// ---------- the market's state ----------
export async function snapshot() {
  const last2 = (bars) => [bars.at(-2), bars.at(-1)];
  const get = (sym, n = 120) => getCandles(sym, "1D", n).then((r) => r.candles || []).catch(() => []);
  const [spy, es, vix, rows, head] = await Promise.all([get("US:SPY", 120), get("CME:ES1!", 5), get("YAHOO:^VIX", 5), nasdaqScreener("stocks").catch(() => []), newsOf("US:SPY").catch(() => ({ items: [] }))]);
  const out = {};
  if (spy.length > 55) {
    const e = ema(spy.map((b) => b.close), 50);
    const [p, l] = last2(spy);
    out.spy = { close: l.close, change: ((l.close - p.close) / p.close) * 100, ema50: e.at(-1), up: l.close > e.at(-1), date: new Date(l.time * 1000).toISOString().slice(0, 10) };
  }
  if (es.length > 1) {
    const [p, l] = last2(es);
    out.futures = { last: l.close, change: ((l.close - p.close) / p.close) * 100 };
  }
  if (vix.length > 1) {
    const [p, l] = last2(vix);
    out.vix = { last: l.close, change: ((l.close - p.close) / p.close) * 100 };
  }
  const big = rows.filter((r) => r.marketCap >= 2e9 && Number.isFinite(r.changePct));
  if (big.length) out.breadth = { up: big.filter((r) => r.changePct > 0).length, down: big.filter((r) => r.changePct < 0).length, of: big.length };
  out.headlines = (head.items || []).slice(0, 6).map((h) => h.title);
  return out;
}

export function snapshotText(s) {
  return [
    s.spy ? `S&P 500 (SPY): ${usd(s.spy.close)} ${pct(s.spy.change)} · ${s.spy.up ? "فوق" : "تحت"} متوسط 50 (${usd(s.spy.ema50)})` : "",
    s.futures ? `العقود الآجلة لـ S&P 500: ${pct(s.futures.change)}` : "",
    s.vix ? `مؤشر الخوف VIX: ${n2(s.vix.last)} (${pct(s.vix.change)})` : "",
    s.breadth ? `اتساع السوق: ${s.breadth.up} سهم صاعد مقابل ${s.breadth.down} هابط (من ${s.breadth.of} شركة فوق 2 مليار)` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------- scanning ----------
async function universe(size) {
  const rows = await nasdaqScreener("stocks");
  return rows
    .filter((r) => r.price >= 5 && r.marketCap >= 2e9 && r.volume > 0 && /^[A-Z]{1,5}$/.test(r.ticker))
    .sort((a, b) => b.price * b.volume - a.price * a.volume)
    .slice(0, size)
    .map((r) => ({ code: r.ticker, symbol: r.symbol, en: r.name.replace(/\s+(Common Stock|Class [A-Z] Common Stock|Ordinary Shares).*$/i, ""), ar: null }));
}

// how often each target was reached before the first stop, from the last US historical test
export const reachOf = () => store.read("usbacktest", null)?.live?.all?.reach || null;

export function track() {
  const live = store.read("usbacktest", null)?.live;
  if (!live?.all?.n) return "";
  const ys = Object.keys(live.byYear || {}).sort();
  const bad = ys.filter((y) => live.byYear[y].avgRet < 0);
  return `📊 السجل التاريخي بهالخطة (${ys[0]}–${ys.at(-1)}): ${live.all.n} إشارة، ${live.all.profitable}% منها انتهت بربح، ومتوسط ${pct(live.all.avgRet)} للصفقة بعد العمولة.${bad.length ? ` كانت سلبية في ${bad.join("، ")}.` : ""}`;
}

// The entry message: everything a trader needs to judge it, in order.
export function entryMessage(r, { market = null, note = null, reach = reachOf(), company = "" } = {}) {
  const p = r.plan;
  const entry = p ? (p.entryZone.from + p.entryZone.to) / 2 : r.price;
  const R = p ? entry - p.stop : null;
  const tR = (m) => (R ? entry + R * m : null);
  const away = p ? ((r.price - p.entryZone.to) / p.entryZone.to) * 100 : null;
  return [
    `🟢🇺🇸 إشارة شراء — ${r.code} (${r.en})`,
    `🕐 وقت الإشارة: ${(() => { const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuwait", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 4 && h < 12 ? "الصبح" : h >= 12 && h < 15 ? "الظهر" : h >= 15 && h < 18 ? "العصر" : h >= 18 && h < 20 ? "المغرب" : "بالليل"}`; })()} (بتوقيت الكويت)`,
    sharia.tag(r.code),
    aboutLine(company),
    `السعر الآن: ${usd(r.price)} (${pct(r.changePct)} اليوم)`,
    (r.changePct ?? 0) > 3 ? `⚠️ السهم طالع اليوم ${pct(r.changePct)}: جزء من الحركة صار، والأحوط تشتري بكمية أقل أو تنتظر تراجع للمنطقة.` : "",
    `📈 الاختراق: ${usd(r.breakout?.level)} ✓ بسيولة ${n2(r.breakout?.vol, 1)}x · سيولة داخلة ${r.flow?.inflowPct}% · الشراء ${r.buyToday}%`,
    p ? `🟢 الشراء من منطقة: ${usd(p.entryZone.from)} – ${usd(p.entryZone.to)}` : "",
    away != null && away > 3 ? `⚠️ السعر الآن فوق منطقة الشراء بـ ${n2(away, 1)}%${R && r.price >= tR(1) ? ` وتجاوز الهدف ${US_TARGETS_R.filter((m) => r.price >= tR(m)).length}` : ""}: الشراء من هنا مخاطرته أعلى لأن الوقف صار أبعد، والأحسن تنتظر رجوع السعر للمنطقة.` : away != null && away > 0 ? `السعر قريب من منطقة الشراء (فوقها بـ ${n2(away, 1)}%).` : p ? "✅ السعر داخل منطقة الشراء الآن." : "",
    p ? `🛑 وقف الخسارة الأولي: ${usd(p.stop)} (${pct(-((entry - p.stop) / entry) * 100)} من الدخول)` : "",
    R ? `🎯 الأهداف الخمسة (ونسبة وصول السعر لها تاريخيًا قبل الوقف):\n${US_TARGETS_R.map((m, k) => `${["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"][k]} ${usd(tR(m))} (${pct((m * R * 100) / entry)})${reach?.[m] != null ? ` — ${reach[m]}%` : ""}`).join("\n")}` : "",
    R ? "📋 إدارة الصفقة: بيع 20% عند كل هدف · بعد الهدف الأول ارفع الوقف لسعر الدخول · وبعد كل هدف ارفعه للهدف اللي قبله." : "",
    p?.targets?.length ? `🧱 مقاومات في الطريق: ${p.targets.map((t) => usd(t.price)).join("، ")}` : "",
    market?.spy ? (market.spy.up ? "✅ السوق العام صاعد (S&P 500 فوق متوسط 50)" : "⚠️ السوق العام تحت متوسط 50: الإشارات تاريخيًا أضعف في هالحالة") : "",
    note ? `🧠 قراءة المحلل:\n${note}` : "",
    track(),
    "إشارة من قواعد ثابتة نجحت تاريخيًا بالنسبة المذكورة فوق، ولا تضمن الربح. لا تخاطر بأكثر من 1-2% من محفظتك في الصفقة.",
  ]
    .filter(Boolean)
    .join("\n");
}

// list: a quick look at a few stocks (the ones near a breakout), between the full scans
export async function runOnce({ force = false, list: only = null } = {}) {
  if (busy) return { busy: true };
  busy = true;
  try {
    const list = only || (await universe(cfg.size));
    const rows = [];
    let i = 0,
      limited = false;
    const worker = async () => {
      while (!limited && i < list.length) {
        const s = list[i++];
        try {
          const r = await getCandles(s.symbol, "1D", 300);
          rows.push({ ...scanRow(s, r.candles || [], Date.now(), { market: "us" }), bar: (r.candles || []).at(-1) });
        } catch (e) {
          if (/rate limit/i.test(e.message)) limited = true;
        }
      }
    };
    // six at a time: the 500 stocks in about a minute
    await Promise.all(Array.from({ length: 6 }, worker));
    const ok = rows.filter((r) => !r.error);
    // 🕌 each checked (lib/sharia.js): marked شرعي or غير شرعي, or left out in the filter mode
    const entries = await sharia.keep(ok.filter((r) => r.entry && (r.value ?? 0) >= cfg.minValue && priceOk(r.price)), (r) => r.code);
    const date = ny().date;
    const unsent = entries.filter((r) => force || !state.sent[`${r.code}|${date}`]);

    // A signal the price has already run away from (more than 3% over the buy zone) is a chase, not
    // the trade that was tested: it goes in the close summary instead of a message now.
    // (a late one isn't marked sent: if the price comes back to the zone, it can still go out)
    // the strongest first (they get the analyst's note when its daily room is short)
    const fresh = unsent.filter((r) => force || !chased(r)).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    for (const r of fresh) state.sent[`${r.code}|${date}`] = Date.now();
    (state.chased ||= {})[date] = [...new Set([...(state.chased[date] || []), ...unsent.filter((r) => !fresh.includes(r)).map((r) => r.code)])];
    for (const d of Object.keys(state.chased)) if (d < date) delete state.chased[d];
    // Speed first: each signal goes out at once, then its message is completed in place with the
    // market's state, the buying and selling and the analyst's note.
    const sentMsgs = [];
    for (const r of fresh) {
      sentMsgs.push(await send(entryMessage(r, { company: await about(r, "us", { ai: false }) }) + "\n⏳ قراءة المحلل والصفقات الداخلة والخارجة جاية خلال ثواني…", { symbol: r.symbol, name: "" }));
      state.watched[r.code] = { symbol: r.symbol, en: r.en, since: Date.now(), close: r.price, level: r.breakout?.level ?? null, stop: r.plan?.stop ?? null };
      follow(r);
    }
    const market = fresh.length ? await snapshot().catch(() => null) : null;
    // the analyst's notes all at once, so the last signal isn't kept waiting for the others'
    // the analyst's note (tokens) for the day's first aiMax signals only; the rest go out without it
    state.aiNotes ||= {};
    const today0 = ny().date;
    const room = Math.max(0, (cfg.aiMax ?? 5) - (state.aiNotes[today0] || 0));
    state.aiNotes = { [today0]: (state.aiNotes[today0] || 0) + Math.min(room, fresh.length) };
    const notes = await Promise.all(
      fresh.map(async (r, k) => {
        if (k >= room) return null;
        const heads = (await newsOf(r.symbol).catch(() => ({ items: [] }))).items.slice(0, 4).map((h) => h.title);
        return ai(
          `حلل إشارة الاختراق هذي في 4 إلى 6 أسطر: قوة الاختراق والسيولة، وضع السوق العام، أي الأهداف الخمسة تبدو واقعية مع المقاومات في الطريق، المخاطر (المسافة للوقف، أي خبر مهم)، ومتى تعتبر الفكرة فاشلة.\n\n${entryMessage(r, { market })}\n\nآخر عناوين أخبار السهم (بالإنجليزي):\n${heads.join("\n") || "لا توجد"}\n\nحالة السوق:\n${market ? snapshotText(market) : "غير متاحة"}`,
          2500,
        ).catch(() => null);
      }),
    );
    const flows = await Promise.all(fresh.map((r) => flowFor(r.symbol, "us").catch(() => "")));
    const companies = await Promise.all(fresh.map((r) => about(r, "us").catch(() => "")));
    for (const [k, r] of fresh.entries()) {
      const full = addFlow(entryMessage(r, { market, note: notes[k], company: companies[k] }), flows[k]);
      const done = await kwwatch.editTelegram(sentMsgs[k], full).catch(() => false);
      // no message to complete (Telegram off or the edit refused): send the full one
      if (!done && kwwatch.settings().telegram) await send(full, { symbol: r.symbol, name: "" });
    }
    if (only) {
      saveState();
      return { scanned: ok.length, entries: entries.length, sent: fresh.length, quick: true };
    }
    for (const [k, at] of Object.entries(state.sent)) if (Date.now() - at > 5 * 86400e3) delete state.sent[k];
    state.lastRun = new Date().toISOString();
    state.lastScanAt = Date.now();
    // 👀 the warnings before a breakout, in the session only
    const t = ny();
    if (cfg.prealerts && t.weekday && t.min >= 9 * 60 + 30 && t.min < 16 * 60)
      await prealert.sendNew(await sharia.keep(ok.filter((r) => priceOk(r.price)), (r) => r.code), "us", { minValue: cfg.minValue, date, sent: (state.pre ||= {}), send: (text, r) => send(text, { symbol: r.symbol, name: "" }) });
    state.lastEntries = entries.map((r) => r.code);
    // the stocks to look at before tomorrow's open: near a breakout or just through one
    state.radar = ok
      .filter((r) => (r.value ?? 0) >= cfg.minValue && (r.breakout?.dir === "up" || r.breakout?.dir === "near"))
      .sort((a, b) => b.score - a.score)
      .slice(0, 25)
      .map((r) => ({ code: r.code, en: r.en, close: r.price, level: r.breakout.level, dir: r.breakout.dir, stop: r.plan?.stop ?? null }));
    state.near = ok
      .filter((r) => !r.entry && (r.value ?? 0) >= cfg.minValue && priceOk(r.price))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((r) => ({ code: r.code, en: r.en, price: r.price, breakout: r.breakout, inflow: r.flow?.inflowPct, vol: r.breakout?.vol ?? r.relVol, why: missing(r) }));
    state.lastError = limited ? "مصدر البيانات حدّ الطلبات، اكتمل جزء من المسح" : ok.length ? null : "ما وصلت بيانات";
    saveState();
    return { scanned: ok.length, entries: entries.length, sent: fresh.length, limited };
  } finally {
    busy = false;
  }
}
// the quick list: near or through a breakout at the last scan, and today's get-ready alerts
export function hotList() {
  const codes = new Set([...(state.radar || []).map((r) => r.code), ...Object.keys(state.pre || {}).filter((k) => k.endsWith(`|${ny().date}`)).map((k) => k.split("|")[0])]);
  return [...codes].slice(0, 40).map((code) => ({ code, symbol: `US:${code}`, en: state.radar?.find((r) => r.code === code)?.en || code, ar: null }));
}
// Follow a signal's five targets and its stop from now on (lib/trades.js), with the same entry,
// stop and targets the message gave.
export function follow(r) {
  const p = r.plan;
  if (!p) return false;
  const entry = (p.entryZone.from + p.entryZone.to) / 2,
    R = entry - p.stop;
  if (!(R > 0)) return false;
  return trades.open(trades.newTrade({ market: "us", code: r.code, symbol: r.symbol, name: r.en, entry, stop: p.stop, targets: US_TARGETS_R.map((m) => entry + R * m), price: r.price, bar: r.bar }));
}
export const checkTrades = () =>
  trades.check(
    "us",
    (t) => getCandles(t.symbol, "1D", 3).then((r) => trades.fromBar(t, (r.candles || []).at(-1))),
    (text, t) => send(text, { symbol: t.symbol, name: "" }),
  );
// the buying and selling lines go before the analyst's note (or the record) in a signal's message
export function addFlow(text, flow) {
  if (!flow) return text;
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.startsWith("🧠") || l.startsWith("📊"));
  if (at < 0) return `${text}\n${flow}`;
  lines.splice(at, 0, flow);
  return lines.join("\n");
}
// Too late to send: the price more than 3% over the buy zone, or the stock already up more than 6%
// today (a gap or a run: the move the signal would have caught has mostly happened).
export const LATE_DAY_PCT = 6;
export const chased = (r) => (!!r.plan && (r.price - r.plan.entryZone.to) / r.plan.entryZone.to > 0.03) || (r.changePct ?? 0) > LATE_DAY_PCT;
// what a near signal still lacks, in words
function missing(r) {
  const m = [];
  if (r.breakout?.dir !== "up") m.push("ما فيه اختراق");
  else if (!r.breakout.confirmed) m.push("الاختراق بدون سيولة كافية");
  else if ((r.breakout.vol ?? 0) < 2) m.push(`سيولة الاختراق ${n2(r.breakout.vol, 1)}x أقل من 2x`);
  if ((r.flow?.inflowPct ?? 0) < 55) m.push(`السيولة الداخلة ${r.flow?.inflowPct ?? "—"}%`);
  if ((r.buyToday ?? 0) <= 50) m.push("يحتاج الشراء يكون أكبر من البيع");
  if ((r.signalKey ?? 0) <= 0) m.push("ميزان الإشارات غير إيجابي");
  return m.join("، ");
}

// ---------- briefs ----------
const TITLES = { pre: "🌅 قبل افتتاح السوق الأمريكي", open: "🔔 بعد افتتاح السوق الأمريكي", close: "🌙 إغلاق السوق الأمريكي" };
const ASK = {
  pre: "اكتب قراءة ما قبل الافتتاح في 6 إلى 9 أسطر: اتجاه السوق المتوقع من العقود الآجلة ومؤشر الخوف، هل السوق العام صاعد أو هابط (متوسط 50)، أهم 2-3 أخبار من العناوين وتأثيرها المحتمل، وما الذي يستحق المراقبة في الافتتاح ومزاد الافتتاح.",
  open: "اكتب قراءة أول نص ساعة في 5 إلى 8 أسطر: كيف افتتح السوق، اتساع السوق (الصاعد مقابل الهابط)، والإشارات أو الأسهم القريبة من الإشارة.",
  close: "اكتب ملخص الإغلاق في 6 إلى 9 أسطر: أداء السوق اليوم، اتساعه، إشارات اليوم إن وجدت، أقرب الأسهم للإشارة وما ينقصها، وما يستحق المراقبة غدًا.",
};
export async function brief(kind = "pre") {
  const snap = await snapshot();
  const ch = state.chased?.[ny().date] || [];
  const sig = (state.lastEntries.length ? `إشارات الدخول في آخر مسح: ${state.lastEntries.join("، ")}` : "لا توجد إشارات دخول في آخر مسح.") + (ch.length ? `\nإشارات ما أُرسلت لأنها جت متأخرة (السعر فوق منطقة الشراء بأكثر من 3% أو السهم طالع أكثر من 6% في اليوم): ${ch.join("، ")}` : "");
  const near = state.near.length ? `أقرب الأسهم للإشارة:\n${state.near.map((r) => `${r.code} (${r.en}) ${usd(r.price)}: ينقصه ${r.why || "—"}`).join("\n")}` : "";
  const facts = `${snapshotText(snap)}\n\n${sig}\n${near}\n\nعناوين أخبار السوق (بالإنجليزي):\n${snap.headlines.join("\n") || "لا توجد"}`;
  const note = await ai(`${ASK[kind]}\n\nالمعطيات:\n${facts}`, 3000);
  const open = trades.summary("us");
  const text = [TITLES[kind], snapshotText(snap), note ? `🧠 قراءة المحلل:\n${note}` : `${sig}${near ? `\n${near}` : ""}`, open ? `📂 الصفقات المفتوحة:\n${open}` : "", snap.spy && !snap.spy.up ? "⚠️ السوق تحت متوسط 50 يوم: إشارات الاختراق تاريخيًا أضعف في هالحالة." : "", "قراءة فنية للمعلومة، وليست توصية."]
    .filter(Boolean)
    .join("\n\n");
  await send(text, { name: "" });
  (state.briefs[ny().date] ||= {})[kind] = Date.now();
  for (const d of Object.keys(state.briefs)) if (d < ny(new Date(Date.now() - 7 * 86400e3)).date) delete state.briefs[d];
  saveState();
  return { ok: true, ai: !!note };
}

// ---------- before the opening auction ----------
// Pre-market prices (Nasdaq's last pre-market trade and its change from yesterday's close) for the
// stocks near or through a breakout at the last scan, and for the ones signalled in the last days.
// Pre-market volume is thin and the auction's order imbalance isn't in the free feeds, so this says
// where to look at the open, not what the open will do.
export function radarLines(list, quotes, watched = {}) {
  const lines = [];
  for (const r of list) {
    const q = quotes[r.code];
    if (!q?.price) continue;
    const gap = Number.isFinite(q.changePct) ? q.changePct : ((q.price - r.close) / r.close) * 100;
    const above = r.level && q.price > r.level;
    if (watched[r.code] && r.stop && q.price <= r.stop) lines.push({ k: 0, t: `🛑 ${r.code}: ${usd(q.price)} (${pct(gap)}) تحت وقف إشارته ${usd(r.stop)} قبل الافتتاح` });
    else if (r.dir === "near" && above) lines.push({ k: 1, t: `🚀 ${r.code}: ${usd(q.price)} (${pct(gap)}) فوق مستوى الاختراق ${usd(r.level)} قبل الافتتاح: راقب هل يثبت فوقه بعد المزاد وبسيولة` });
    else if (Math.abs(gap) >= 2) lines.push({ k: 2, t: `${gap > 0 ? "⬆️" : "⬇️"} ${r.code}: فجوة ${pct(gap)} قبل الافتتاح (${usd(q.price)})${r.level ? `، مستوى الاختراق ${usd(r.level)}` : ""}` });
  }
  return lines.sort((a, b) => a.k - b.k).map((l) => l.t);
}
export async function radar() {
  const watchedRows = Object.entries(state.watched).map(([code, w]) => ({ code, en: w.en, close: w.close ?? null, level: w.level ?? null, stop: w.stop ?? null, dir: "up" }));
  const list = [...watchedRows, ...(state.radar || []).filter((r) => !state.watched[r.code])];
  if (!list.length) return { sent: 0 };
  const quotes = await nasdaqLiveQuotes(list.map((r) => r.code), "stocks").catch(() => ({}));
  for (const r of list) if (r.close == null && quotes[r.code]?.price && Number.isFinite(quotes[r.code].changePct)) r.close = quotes[r.code].price / (1 + quotes[r.code].changePct / 100);
  const lines = radarLines(list, quotes, state.watched);
  if (!lines.length) return { sent: 0 };
  const note = await ai(`هذي تحركات التداول المبكر (قبل مزاد الافتتاح) لأسهم قريبة من الاختراق أو طلعت فيها إشارات. اكتب 3 إلى 5 أسطر: أهم سهمين يستحقون المراقبة في الافتتاح وليش، وتنبيه أن سيولة ما قبل الافتتاح ضعيفة وأن الحكم الحقيقي بعد أول 5 إلى 15 دقيقة.\n\n${lines.join("\n")}`, 2000);
  await send(["📡 قبل مزاد الافتتاح الأمريكي", lines.join("\n"), note ? `🧠 ${note}` : "", "أسعار التداول المبكر بسيولة قليلة، والحكم الحقيقي بعد الافتتاح. للمعلومة، وليست توصية."].filter(Boolean).join("\n\n"), { name: "" });
  return { sent: lines.length };
}

// ---------- news ----------
// a company's code or the distinctive word of its name ("Medline Inc." → Medline), as a whole word
const GENERIC = /^(the|inc|corp|corporation|co|company|group|holdings?|ltd|plc|sa|nv|ag|class|common|stock|shares|technologies|international)$/i;
export function matchOf(code, en = "") {
  const word = String(en).replace(/[^A-Za-z0-9& .-]/g, " ").split(/\s+/).find((w) => w.length >= 3 && !GENERIC.test(w.replace(/\./g, "")));
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // a one- or two-letter code ("A", "T") would match ordinary words: then the name only
  const parts = [word && code.length < 3 ? null : code, word].filter(Boolean);
  return new RegExp(`\\b(${parts.map(esc).join("|")})\\b`, "i");
}
const RATING = /upgrad|downgrad|price target|initiat(es|ed) coverage|reiterat|overweight|underweight|outperform|underperform|(buy|sell|hold|neutral) rating|cuts? (its )?target|raises? (its )?target/i;
export async function newsCheck() {
  const since = Date.now() - 5 * 86400e3;
  let sent = 0;
  // the stocks followed closely (lib/usflow.js) always get their news, every half hour
  const NAMES = { UBER: "Uber", ORCL: "Oracle", NVDA: "Nvidia", INTC: "Intel", GOOGL: "Alphabet|Google", AMZN: "Amazon", MSFT: "Microsoft", META: "Meta", AAPL: "Apple", TSLA: "Tesla" };
  // and your own trades, always
  const followed = Object.fromEntries([...new Set([...usflow.follow(), ...trades.list("us").filter((t) => t.mine).map((t) => t.code)])].map((c) => [c, { symbol: `US:${c}`, en: (NAMES[c] || c).split("|")[0], match: new RegExp(`\\b(${c}|${NAMES[c] || c})\\b`, "i"), since: Date.now() - 86400e3, keep: true, newsDay: null }]));
  for (const [code, w] of Object.entries({ ...state.watched, ...followed })) {
    if (!w.keep && w.since < since) {
      delete state.watched[code];
      continue;
    }
    if (!w.keep && cfg.light && w.newsDay === ny().date) continue;
    const items = (await newsOf(w.symbol).catch(() => ({ items: [] }))).items.filter((h) => h.url && !state.newsSeen[h.url] && (h.time || Date.now()) >= w.since - 86400e3)
      // only news about the company itself: its code or name in the headline or summary (the feed also
      // sends general market news and articles that merely list it)
      .filter((h) => (w.match || matchOf(code, w.en)).test(`${h.title} ${h.summary || ""}`) || (state.newsSeen[h.url] = Date.now(), false))
      .slice(0, 3);
    if (!items.length) continue;
    for (const h of items) state.newsSeen[h.url] = Date.now();
    w.newsDay = ny().date;
    const yours = w.keep || trades.list("us").some((t) => t.mine && t.code === code);
    // a stock outside the $1–$200 range: no news, unless it's yours
    const q0 = (await nasdaqLiveQuotes([code], "stocks").catch(() => ({})))[code];
    if (!yours && q0?.price > 0 && !priceOk(q0.price)) continue;
    // the Sharia filter: a non-compliant stock's news isn't sent, unless it's yours
    if (!yours && !(await sharia.keep([code], (c) => c)).length) continue;
    // in Arabic, on the small model (cheap); English only when the AI is off or fails
    const ar = await ai(`ترجم هذه الأخبار عن سهم ${code} (${w.en}) للعربي، ولكل خبر سطرين: العنوان مترجم، ثم خلاصة قصيرة وهل يبدو إيجابي أو سلبي أو محايد للسهم وليش. لا تضف معلومات غير موجودة.\n\n${items.map((h, k) => `${k + 1}. ${h.title}\n${h.summary || ""}\n(${h.source || ""})`).join("\n\n")}`, 2500, { cheap: true });
    // the price now (or the last pre/after-market trade), so the news reads against the stock
    const q = q0;
    const px = q?.price > 0 ? `💵 السعر الحين: ${q.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}$${Number.isFinite(q.changePct) ? ` (${q.changePct > 0 ? "+" : ""}${q.changePct.toFixed(1)}% اليوم)` : ""}` : "";
    await sharia.keep([code], (c) => c).catch(() => {});
    // 📊 an analyst's rating change (upgrade, downgrade, a new target) is flagged at the top
    const rating = items.some((h) => RATING.test(`${h.title} ${h.summary || ""}`));
    await send([`${rating ? "📊 تصنيف محللين جديد · " : ""}📰 أخبار ${code} (${w.en})${sharia.tag(code) ? ` · ${sharia.tag(code)}` : ""}`, px, ar || items.map((h) => `• ${h.title}`).join("\n"), items.map((h) => h.url).join("\n")].filter(Boolean).join("\n\n"), { symbol: w.symbol, name: "" });
    sent += items.length;
  }
  for (const [u, at] of Object.entries(state.newsSeen)) if (Date.now() - at > 14 * 86400e3) delete state.newsSeen[u];
  state.lastNewsAt = Date.now();
  saveState();
  return { sent };
}

// The message a stock would get now, without sending it (nothing goes to Telegram).
export async function preview(code) {
  const sym = `US:${String(code || "").toUpperCase().replace(/[^A-Z.]/g, "")}`;
  const r = scanRow({ code: sym.slice(3), symbol: sym, en: sym.slice(3), ar: null }, (await getCandles(sym, "1D", 300)).candles || [], Date.now(), { market: "us" });
  if (r.error) return { error: r.error };
  const text = entryMessage(r, { market: await snapshot().catch(() => null) });
  // only a stock that meets every condition is called a buy signal
  return { entry: r.entry, text: r.entry ? text : text.replace(/^🟢🇺🇸 إشارة شراء — (.*)$/m, "📊🇺🇸 قراءة $1 — ما فيه إشارة شراء الحين، والأرقام تحت للمعلومة") };
}

export async function aiTest() {
  const text = await write(ANALYST, "اكتب سطر واحد: جاهز للتحليل.", { maxTokens: 400 });
  return { ok: !!text, text, error: aiw.lastError };
}

// ---------- the clock ----------
// A brief or radar sent by hand (a button) before its time doesn't count as today's: only one sent
// at or after its window opened does.
const STARTS = { pre: 9 * 60, movers: 9 * 60, radar: 9 * 60 + 15, open: 9 * 60 + 40, close: 16 * 60 + 2 };
export function scheduledFlags(date, briefs = state.briefs) {
  const out = {};
  for (const [k, at] of Object.entries(briefs[date] || {})) if (STARTS[k] != null && ny(new Date(at)).date === date && ny(new Date(at)).min >= STARTS[k]) out[k] = at;
  return out;
}
async function tick() {
  if (!cfg.on) return;
  const m = ny();
  const d = due(m, scheduledFlags(m.date));
  try {
    const mk = m.weekday ? await usMarket().catch(() => ({ open: false, businessDay: true })) : { open: false, businessDay: false };
    if (!mk.businessDay) return;
    if (cfg.briefs && !cfg.light && d.pre) await brief("pre");
    // sent in light mode too: one short message a day
    if (d.movers) {
      (state.briefs[m.date] ||= {}).movers = Date.now();
      saveState();
      const text = await movers({ size: cfg.size }).catch(() => "");
      if (text) await send(text, { name: "" });
    }
    if (d.radar && !cfg.light) {
      // marked first, so a failing feed doesn't retry it every minute
      (state.briefs[m.date] ||= {}).radar = Date.now();
      saveState();
      await radar();
    }
    // the open trades: every 2 minutes in the session, and once more after the close
    if ((mk.open || d.close) && Date.now() - (state.lastTradesAt || 0) >= 2 * 60e3 && trades.list("us").length) {
      state.lastTradesAt = Date.now();
      await checkTrades();
    }
    // the fallen leaders: a turn up or a new low, every 5 minutes from 10:00
    if (mk.open && m.min >= 10 * 60 && Date.now() - (state.lastWatchAt || 0) >= 5 * 60e3) {
      state.lastWatchAt = Date.now();
      await watchlist.check(async (text, code) => ((await sharia.keep([code], (c) => c)).length ? send(text, { symbol: `US:${code}`, name: "" }) : null), m.date, (code) => about({ code, en: code }, "us"), priceOk);
    }
    // unusual money in your US stocks (lib/usflow.js): every 3 minutes in the session
    if (mk.open && Date.now() - (state.lastFlowAt || 0) >= 3 * 60e3) {
      state.lastFlowAt = Date.now();
      usflow.check((text, code) => send(text, { symbol: `US:${code}`, name: "" })).catch(() => {});
      // the ⭐ companies after their results: +5%, +10%, +15% (lib/premovers.js)
      checkTargets((text) => send(text, { name: "" })).catch(() => {});
    }
    // the followed stocks in extended hours (4:00–9:30 and 16:00–20:00): every 3% step, every 5 minutes
    const ext = m.weekday && !mk.open ? (m.min >= 4 * 60 && m.min < 9 * 60 + 30 ? "pre" : m.min >= 16 * 60 && m.min < 20 * 60 ? "post" : null) : null;
    if (ext && Date.now() - (state.lastExtAt || 0) >= 5 * 60e3 && usflow.follow().length) {
      state.lastExtAt = Date.now();
      usflow.extCheck((text, code) => send(text, { symbol: `US:${code}`, name: "" }), { session: ext, day: m.date }).catch(() => {});
    }
    if (mk.open && Date.now() - state.lastScanAt >= (d.fast ? 5 : cfg.every) * 60e3) await runOnce();
    // between full scans, every minute: the stocks closest to a breakout, so a break is caught fast
    else if (mk.open && state.radar?.length && Date.now() - (state.lastQuickAt || 0) >= 60e3) {
      state.lastQuickAt = Date.now();
      await runOnce({ list: hotList() });
    }
    if (cfg.briefs && !cfg.light && d.open && state.lastScanAt > Date.now() - 20 * 60e3) await brief("open");
    if (cfg.briefs && d.close) {
      await runOnce();
      await brief("close");
    }
    if (cfg.news && d.news && Date.now() - state.lastNewsAt >= 30 * 60e3 && (Object.keys(state.watched).length || usflow.follow().length)) await newsCheck();
  } catch (e) {
    state.lastError = e.message;
    saveState();
  }
}
function schedule() {
  clearInterval(timer);
  if (cfg.on) timer = setInterval(tick, 60e3);
}
export const start = () => schedule();
export const stop = () => clearInterval(timer);
