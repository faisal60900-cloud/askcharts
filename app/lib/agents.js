// فريق الوكلاء: five specialists, each sending its own daily report to Telegram, on top of the
// market watches (nothing here replaces them):
//  📈 المحلل الفني (tech), before the US open: the stocks closest to a full entry signal, with the
//     entry zone, stop and targets the market scan computes (uswatch.preview), and the AI's view;
//  🕵️ متتبع الكبار (insiders), before the US open: the biggest insider purchases of the last week
//     (SEC Form 4, from OpenInsider), your stocks marked;
//  📰 محلل النتائج (earn), after the US close: the big companies that reported tonight, their move
//     after hours, their last quarters against the forecast, and the latest headline;
//  🛡️ مدير المخاطر (risk), after the US close: each of your positions, its profit, how far the
//     stop is, and where it could be raised to protect the profit;
//  🇰🇼 محلل الكويت (kw), mid-morning in Kuwait: where the money is going, sector by sector.
// Each on or off (store "agents"), once a day, and on demand from Telegram or POST /api/agents/run.
import * as store from "./store.js";
import * as trades from "./trades.js";
import * as usflow from "./usflow.js";
import * as kwwatch from "./kwwatch.js";
import * as sharia from "./sharia.js";
import * as learn from "./learn.js";
import * as capitol from "./capitol.js";
import * as econ from "./econ.js";
import * as hiring from "./hiring.js";
import * as holders from "./holders.js";
import * as earnrev from "./earnrev.js";
import * as ml from "./ml.js";
import { write, ANALYST } from "./ai-write.js";
import * as aiw from "./ai-write.js";
import { nasdaqEarnings, nasdaqSurprise, nasdaqLiveQuotes, getCandles, nasdaqScreener } from "./providers.js";
import { news as newsOf, financials } from "./market-info.js";
import * as value from "./value.js";
import { nyDates, beatLine } from "./premovers.js";
import { sectors } from "./sectors.js";
import { sectorsText } from "../public/lib/sectors.js";

export const AGENTS = {
  tech: { icon: "📈", name: "سالم", ar: "المحلل الفني", when: "قبل الافتتاح (5:05 العصر)، ومتابعة 6:00 المغرب و12:05 بالليل", job: "يدوّر على أقرب الأسهم لإشارة دخول، بمنطقة شراء ووقف وأهداف" },
  momentum: { icon: "🚀", name: "سعود", ar: "محلل الزخم", when: "قبل الافتتاح (5:15 العصر)، ومتابعة 6:00 المغرب و12:05 بالليل", job: "يمسح أكبر 300 سهم أمريكي ويختار اللي اخترقت أمس بسيولة وشراء قوي، بدخول ووقف وأهداف" },
  insiders: { icon: "🕵️", name: "خالد", ar: "متتبع الكبار", when: "قبل افتتاح أمريكا (4:30 العصر)", job: "يتابع مين من المدراء والصناديق اشترى من فلوسه" },
  earn: { icon: "📰", name: "نورة", ar: "محللة النتائج", when: "قبل الافتتاح (4:45 العصر) وبعد الإغلاق (12:45 بالليل)", job: "تقرا نتائج الشركات الكبيرة أول ما تطلع" },
  risk: { icon: "🛡️", name: "فهد", ar: "مدير المخاطر", when: "بعد إغلاق أمريكا (12:10 بالليل)", job: "يراجع صفقاتك، ويقول لك وين ترفع الوقف" },
  kw: { icon: "🇰🇼", name: "عبدالله", ar: "محلل الكويت", when: "10:30 الصبح (الأحد–الخميس)", job: "يقرا السيولة والقطاعات في بورصة الكويت" },
  value: { icon: "💎", name: "منصور", ar: "محلل القيمة (أسلوب بافيت)", when: "كل سبت 10 الصبح", job: "ما يشوف الشارت، يشوف الشركة: رابحة، تكبر، ديونها قليلة، وسعرها معقول. للمدى الطويل" },
  hr: { icon: "👩‍💼", name: "مريم", ar: "مديرة الموارد البشرية", when: "كل جمعة بعد إغلاق أمريكا", job: "تقيّم شغل الفريق بالأرقام: مين توصياته نجحت ومين لا" },
};
const KWD = 3.26; // dollars to a Kuwaiti dinar, for the profit in dinars

let st = store.read("agents", { on: Object.fromEntries(Object.keys(AGENTS).map((k) => [k, true])), sent: {} });
st.picks ||= []; // what the analysts named, for the HR review: { agent, code, day, price, stop, t1 }
st.fired ||= {}; // agent → the day HR let it go
st.record ||= {}; // agent → its last review line, shown on its reports
for (const k of Object.keys(AGENTS)) if (!(k in st.on)) st.on[k] = true;
const save = () => store.write("agents", st);
// the office page (public/office.html): the team, each one's last report and record, today's picks
export const settings = () => ({
  on: st.on,
  agents: AGENTS,
  sent: st.sent,
  last: st.last || {},
  record: st.record || {},
  fired: st.fired || {},
  picks: (st.picks || []).slice(-40).reverse(),
  ar: st.ar || {},
  hired: st.hired || [],
});
function keep(name, text) {
  if (!text) return;
  const owner = { earnpre: "earn", open: "momentum", close: "momentum", kickoff: "hr", intro: "hr" }[name] || name;
  (st.last ||= {})[owner] = { at: Date.now(), text: text.slice(0, 6000) };
  save();
}
export function update({ on } = {}) {
  for (const k of Object.keys(AGENTS)) if (on && k in on) st.on[k] = !!on[k];
  save();
  return settings();
}

const n2 = (v, d = 2) => (v == null || !Number.isFinite(v) ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d }));
const pct = (v) => `${v > 0 ? "+" : ""}${Number(v).toFixed(1)}%`;
// the header of a report; with the Sharia filter on, it says the picks are compliant stocks only
const halal = () => (sharia.settings().on && sharia.settings().mode === "filter" ? "\n🕌 بس الأسهم الشرعية" : "");
const head = (k) => `${AGENTS[k].icon} ${AGENTS[k].name} · ${AGENTS[k].ar}\nتقريرك الخاص${halal()}${st.record?.[k] ? `\n📋 سجله معك: ${st.record[k]}` : ""}`;

// ---------- 🛡️ مدير المخاطر ----------
// trades: the open trades marked as yours (trades.list().filter(t => t.mine)), each with its last price.
export function riskText(list) {
  const mine = list.filter((t) => t.mine && t.entry > 0);
  if (!mine.length) return `${head("risk")}\n\nما عندي صفقات مسجلة لك. سجّل صفقتك من AskCharts أو قول لي (السهم، والكمية، وسعر الدخول، والوقف) وأتابعها.`;
  const rows = mine.map((t) => {
    const last = t.last || t.entry;
    const kw = t.market === "kw";
    const unit = kw ? 1000 : 1; // Kuwaiti prices are in fils
    const qty = t.qty || 0;
    const pnl = (qty * (last - t.entry)) / unit; // dinars for Kuwait, dollars otherwise
    const kwd = kw ? pnl : pnl / KWD;
    const value = ((qty * last) / unit) * (kw ? KWD : 1); // in dollars, to compare the positions
    const atStop = (qty * (t.stop - t.entry)) / unit; // the result if the stop is hit
    const stopKwd = kw ? atStop : atStop / KWD;
    const upPct = (last / t.entry - 1) * 100;
    const nextTarget = (t.targets || []).find((x) => x > last);
    // where the stop could go: the entry once 5% up, the last target passed once one is passed
    const passed = (t.targets || []).filter((x) => x <= last);
    let move = "";
    if (passed.length >= 2) move = `ارفع الوقف لـ ${n2(passed.at(-2))} (الهدف اللي قبل الأخير)`;
    else if (passed.length === 1 && t.stop < t.entry) move = `ارفع الوقف لسعر الدخول ${n2(t.entry)}: الهدف الأول تحقق`;
    else if (upPct >= 5 && t.stop < t.entry) move = `ارفع الوقف لسعر الدخول ${n2(t.entry)}: الصفقة بدون خسارة`;
    return { t, last, qty, pnl, kwd, value, stopKwd, upPct, nextTarget, move, kw };
  });
  const total = rows.reduce((a, r) => a + r.value, 0);
  const lines = rows.map((r) => {
    const cur = r.kw ? "فلس" : "$";
    const share = total > 0 ? Math.round((r.value / total) * 100) : 0;
    return [
      `${r.pnl >= 0 ? "🟢" : "🔴"} ${r.t.code}${r.t.name && r.t.name !== r.t.code ? ` (${r.t.name})` : ""}: ${n2(r.last)}${cur} · ${pct(r.upPct)}`,
      `   الربح: ${r.qty ? `${r.pnl >= 0 ? "+" : ""}${n2(r.pnl, 0)}${r.kw ? " د.ك" : `$ ≈ ${r.kwd >= 0 ? "+" : ""}${n2(r.kwd, 0)} د.ك`}` : "سجّل الكمية عشان أحسبه"}`,
      `   🛑 الوقف ${n2(r.t.stop)}${cur} (${pct((r.t.stop / r.last - 1) * 100)})${r.qty ? `: لو ضرب، النتيجة ${r.stopKwd >= 0 ? "+" : ""}${n2(r.stopKwd, 0)} د.ك` : ""}`,
      r.nextTarget ? `   🎯 الهدف الجاي: ${n2(r.nextTarget)}${cur} (${pct((r.nextTarget / r.last - 1) * 100)})` : "   🎯 حقق كل الأهداف",
      r.move ? `   💡 ${r.move}` : "",
      rows.length > 1 ? `   حجمها ${share}% من صفقاتك${share >= 60 ? " ⚠️ تركيز عالي" : ""}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });
  const sumKwd = rows.reduce((a, r) => a + (r.qty ? r.kwd : 0), 0);
  return [head("risk"), lines.join("\n\n"), `💰 المجموع: ${sumKwd >= 0 ? "+" : ""}${n2(sumKwd, 0)} د.ك`, "الوقف والأهداف من صفقتك المسجلة. اقتراح رفع الوقف قاعدة ثابتة (بعد +5% أو بعد كل هدف)، والقرار لك."].join("\n\n");
}

// ---------- 🕵️ متتبع الكبار ----------
// OpenInsider's latest purchases table: one row a trade (filing, trade date, ticker, company,
// insider, title, type, price, qty, owned, ΔOwn, value).
export function parseOpenInsider(html) {
  const body = String(html || "").match(/<table[^>]*class="tinytable"[^>]*>([\s\S]*?)<\/table>/i)?.[1] || "";
  // quote-aware: the ticker's tooltip holds an <img> inside an attribute
  const strip = (s) => s.replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, "").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").trim();
  const num = (s) => Number(String(s).replace(/[$,+]/g, "")) || 0;
  return [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => strip(c[1])))
    .filter((c) => c.length >= 13)
    .map((c) => ({ filed: c[1].slice(0, 10), date: c[2].slice(0, 10), code: c[3], company: c[4], who: c[5], title: c[6], type: c[7], price: num(c[8]), qty: num(c[9]), own: c[11], value: num(c[12]) }))
    .filter((r) => r.code && /^P/.test(r.type));
}

export function insidersText(rows, { since = "", mine = [], top = 10, min = 250e3, acts = {}, lv = {} } = {}) {
  const mineSet = new Set(mine);
  // one trade reported by several related funds is listed once
  const seen = new Set();
  const big = rows.filter((r) => r.value >= min && (!since || r.date >= since) && !seen.has(`${r.code}|${r.date}|${r.qty}`) && seen.add(`${r.code}|${r.date}|${r.qty}`)).sort((a, b) => mineSet.has(b.code) - mineSet.has(a.code) || b.value - a.value).slice(0, top);
  const money = (v) => (v >= 1e6 ? `${n2(v / 1e6, 1)} مليون$` : `${n2(v / 1e3, 0)} ألف$`);
  const yours = rows.filter((r) => mineSet.has(r.code));
  return [
    head("insiders"),
    big.length
      ? `🟢 أكبر شراء من داخل الشركات (من فلوسهم، آخر أسبوع):\n\n${big
          .map((r) => {
            const L = lv[r.code] || {};
            return stockBlock(r.code, { act: acts[r.code], mine: mineSet.has(r.code), lo: L.lo, hi: L.hi, stop: L.stop, targets: L.targets, price: L.price, fresh: L.fresh, note: `${L.odds ? `${oddsLine(L.odds)}\n   ` : ""}👔 ${roleAr(r.title, r.who)} اشترى ${n2(r.qty, 0)} سهم على ${n2(r.price)}$ = ${money(r.value)} (${r.date})${/^\+\d/.test(r.own) ? ` · زادت حصته ${r.own}` : /new/i.test(r.own) ? " · مركز جديد" : ""}` });
          })
          .join("\n\n")}`
      : "ما في شراء كبير من داخل الشركات آخر أسبوع.",
    mine.length && !yours.length ? `💼 أسهمك (${mine.join("، ")}): ما في مدير اشترى فيها آخر أسبوع.` : "",
    "المصدر: إفصاحات هيئة الأوراق المالية الأمريكية (Form 4). الأهداف والوقف من مسح السوق. شراء المدير إشارة ثقة، مو توقيت: مدير إنتل اشترى على 95$ والسهم نزل −39% بعدها.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function insiders(ms = Date.now()) {
  const res = await fetch("http://openinsider.com/latest-insider-purchases-25k", { headers: { "user-agent": "Mozilla/5.0 AskCharts" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`OpenInsider ${res.status}`);
  const rows = parseOpenInsider(await res.text());
  const since = new Date(ms - 7 * 86400e3).toISOString().slice(0, 10);
  // the ten listed: their business and levels
  const seen0 = new Set();
  const cand = rows.filter((r) => r.value >= 250e3 && r.date >= since && !seen0.has(r.code) && seen0.add(r.code)).sort((a, b) => b.value - a.value).slice(0, 15).map((r) => r.code);
  // 🕌 only the compliant ones (when the filter is on); the unchecked smaller ones are left out too
  // only the stocks between $1 and $200 (lib/uswatch.js priceOk), by the insiders' price
  const us = await import("./uswatch.js");
  const priceOf = Object.fromEntries(rows.map((r) => [r.code, r.price]));
  const listed = (await sharia.keep(cand.filter((c) => us.priceOk(priceOf[c])), (c) => c)).slice(0, 10);
  if (sharia.settings().on && sharia.settings().mode === "filter") {
    const okSet = new Set(listed);
    rows.splice(0, rows.length, ...rows.filter((r) => okSet.has(r.code)));
  }
  const acts = await activities(listed);
  const lv = {};
  for (const c of listed) lv[c] = await levels(c).catch(() => ({}));
  // 🎓 what خالد learned: the kinds of chart that went nowhere after the insiders bought are left out
  const mkt = await marketMood();
  const tightNow = learn.tight("insiders"), base = baseOf("insiders");
  for (const c of listed) {
    const o = await oddsOf("insiders", c, mkt).catch(() => null);
    if (weak(o, base, tightNow)) {
      delete lv[c];
      rows.splice(0, rows.length, ...rows.filter((r) => r.code !== c));
    } else if (lv[c]) lv[c].odds = o;
  }
  const text = insidersText(rows, { since, mine: myCodes("us"), acts, lv });
  // the five biggest, for the HR review: how the stocks the insiders bought did afterwards
  const seen = new Set();
  rows.filter((r) => r.value >= 250e3 && r.date >= since && !seen.has(r.code) && seen.add(r.code)).sort((a, b) => b.value - a.value).slice(0, 5).forEach((r) => {
    // with the levels shown in the report, so the bot follows its targets and stop like the analysts'
    const L = lv[r.code] || {};
    const ok = L.stop > 0 && L.targets?.length;
    pick("insiders", r.code, { price: r.price, ...(ok ? { stop: L.stop, t1: L.targets[0], targets: L.targets.slice(0, 3), ...(L.fresh || !(L.lo && L.hi) ? { entry: L.price } : { lo: L.lo, hi: L.hi }) } : {}) });
  });
  return text;
}

// ---------- Arabic for every stock: its business, price, targets and stop ----------
// Only the symbol stays in English. The business is written once by the AI and kept (st.ar), with
// the sector in Arabic as the fallback.
const SECTOR_AR = { Technology: "تقنية", "Health Care": "رعاية صحية", Finance: "خدمات مالية", Energy: "طاقة", "Consumer Discretionary": "سلع وخدمات استهلاكية", "Consumer Staples": "سلع استهلاكية أساسية", Industrials: "صناعة", "Real Estate": "عقار", Utilities: "مرافق وكهرباء", "Basic Materials": "مواد أساسية", Telecommunications: "اتصالات", Miscellaneous: "متنوعة" };
export function sectorAr(sector) {
  return SECTOR_AR[sector] || "";
}
export async function activities(codes, { writeImpl = write } = {}) {
  st.ar ||= {};
  const need = codes.filter((c) => !st.ar[c]);
  if (need.length) {
    const rows = await nasdaqScreener("stocks").catch(() => []);
    const meta = Object.fromEntries(rows.map((r) => [r.ticker, r]));
    const list = need.map((c) => `${c}: ${meta[c]?.name || ""} (${meta[c]?.industry || meta[c]?.sector || ""})`).join("\n");
    const text = await writeImpl("أنت تكتب بالعربي البسيط لمتداول كويتي.", `لكل شركة أمريكية تحت، اكتب نشاطها بالعربي في 3 إلى 6 كلمات (مثل: «صناعة رقائق الذكاء الاصطناعي» أو «تطبيق توصيل ومشاوير»). رجّع JSON بس، بدون شرح: {"الرمز": "النشاط"}\n\n${list}`, { maxTokens: 6000, cheap: true }).catch(() => null);
    let got = {};
    try {
      got = JSON.parse(String(text || "").match(/\{[\s\S]*\}/)?.[0] || "{}");
    } catch {}
    for (const c of need) {
      const a = String(got[c] || "").trim();
      if (a && /[؀-ۿ]/.test(a)) st.ar[c] = a.slice(0, 50);
      else if (sectorAr(meta[c]?.sector)) st.ar[c] = `قطاع ${sectorAr(meta[c].sector)}`;
    }
    save();
  }
  return Object.fromEntries(codes.map((c) => [c, st.ar[c] || ""]));
}

// The zone, stop and first three targets the US market scan gives a stock (uswatch.preview).
export function levelsOf(text) {
  const num = (v) => Number(String(v).replace(/,/g, ""));
  const zone = String(text || "").match(/منطقة: ([\d.,]+)\$ – ([\d.,]+)\$/);
  const stop = String(text || "").match(/وقف الخسارة الأولي: ([\d.,]+)\$/);
  const targets = [...String(text || "").matchAll(/[1-5]️⃣ ([\d.,]+)\$/g)].map((m) => num(m[1])).slice(0, 3);
  return { lo: zone ? num(zone[1]) : null, hi: zone ? num(zone[2]) : null, stop: stop ? num(stop[1]) : null, targets };
}
// The scan's levels belong to the stock's last setup; when the price has left them (well over the
// zone, under the stop, or past the first target) they're replaced by ones around today's price:
// the stop two average daily ranges (ATR 14) under it, the targets 2, 4 and 6 ATR over it.
export function freshLevels(L, price, bars = []) {
  const ok = L.lo && L.hi && L.stop && L.targets?.length && price >= L.stop && price <= L.hi * 1.05 && price < L.targets[0];
  if (ok || !(price > 0)) return { ...L, fresh: false };
  const b = bars.slice(-15);
  let atr = 0;
  for (let i = 1; i < b.length; i++) atr += Math.max(b[i].high - b[i].low, Math.abs(b[i].high - b[i - 1].close), Math.abs(b[i].low - b[i - 1].close));
  atr = b.length > 1 ? atr / (b.length - 1) : price * 0.03;
  const r2 = (v) => +v.toFixed(2);
  return { lo: null, hi: null, entry: null, stop: r2(price - 2 * atr), targets: [2, 4, 6].map((k) => r2(price + k * atr)), fresh: true };
}
async function levels(code, price) {
  const us = await import("./uswatch.js");
  const p = await us.preview(code).catch(() => null);
  const L = p?.text ? levelsOf(p.text) : { targets: [] };
  const px = price || Number((p?.text?.match(/السعر الآن: ([\d.,]+)\$/) || [])[1]?.replace(/,/g, "")) || null;
  const bars = (await getCandles(`US:${code}`, "1D", 30).catch(() => ({ candles: [] }))).candles || [];
  return { ...freshLevels(L, px, bars), price: px };
}

// One stock, in Arabic: the symbol, its business, the price, the entry, the targets and the stop.
export function sizing({ capitalKD, riskPct } = {}) {
  if (capitalKD > 0) st.capitalKD = capitalKD;
  if (riskPct > 0) st.riskPct = riskPct;
  save();
  return { capitalKD: st.capitalKD || 41000, riskPct: st.riskPct || 1 };
}
// 💰 the size (Freqtrade's Edge idea): how many shares, so that hitting the stop loses only the risk
// you chose (1% of your capital by default), and no more than 20% of the capital in one stock
export function sizeLine(entry, stop, { capitalKD = st.capitalKD || 41000, risk = st.riskPct || 1 } = {}) {
  if (!(entry > 0) || !(stop > 0) || stop >= entry) return "";
  const usd = capitalKD * KWD;
  const byRisk = Math.floor((usd * risk) / 100 / (entry - stop));
  const byCap = Math.floor((usd * 0.2) / entry);
  const sh = Math.max(0, Math.min(byRisk, byCap));
  if (!sh) return "";
  const kd = (v) => Math.round(v / KWD).toLocaleString("en-US");
  return `💰 الحجم المقترح: ${sh.toLocaleString("en-US")} سهم (${kd(sh * entry)} د.ك) · لو ضرب الوقف تخسر ${kd(sh * (entry - stop))} د.ك (${risk}% من راس مالك)`;
}
// 🕐 a time in Kuwait, the way you say it: "5:15 العصر"
export function clock(ms = Date.now()) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuwait", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms)).split(":").map(Number);
  const part = h >= 4 && h < 12 ? "الصبح" : h < 15 && h >= 12 ? "الظهر" : h >= 15 && h < 18 ? "العصر" : h >= 18 && h < 20 ? "المغرب" : "بالليل";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${part}`;
}
// the pick's time: today's just the hour; an older one with its day ("الجمعة 18/12 · 5:15 العصر")
export function whenLine(at, day = "", now = Date.now()) {
  const kd = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuwait" }).format(new Date(ms));
  if (!at) return day ? `📅 تاريخ التوصية: ${day}` : "";
  const d = kd(at);
  const wd = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"][new Date(`${d}T12:00:00Z`).getUTCDay()];
  return `🕐 وقت التوصية: ${d === kd(now) ? "" : `${wd} ${d.slice(8)}/${d.slice(5, 7)} · `}${clock(at)} (بتوقيت الكويت)`;
}
export function stockBlock(code, { act = "", price, chg, entry, lo, hi, stop, targets = [], note = "", mine = false, fresh = false, at = Date.now(), day = "" } = {}) {
  const size = mine ? "" : sizeLine(entry || (lo && hi ? (lo + hi) / 2 : price), stop);
  return [
    `• ${code}${mine ? " 💼" : ""}${act ? ` · ${act}` : ""}${sharia.tag(code) ? ` · ${sharia.tag(code)}` : ""}`,
    !mine && (at || day) && (entry || (lo && hi) || stop) ? `   ${whenLine(at, day)}` : "",
    price > 0 ? `   💵 السعر: ${n2(price)}$${Number.isFinite(chg) ? ` (${pct(chg)})` : ""}` : "",
    entry ? `   🟢 الدخول فوق: ${n2(entry)}$` : lo && hi ? `   🟢 منطقة الشراء: ${n2(lo)}$ – ${n2(hi)}$` : "",
    targets.length ? `   🎯 الأهداف${fresh ? " (من السعر الحالي)" : ""}: ${targets.map((t) => `${n2(t)}$`).join(" · ")}` : "",
    stop ? `   🛑 وقف الخسارة: ${n2(stop)}$` : "",
    size ? `   ${size}` : "",
    note ? `   ${note}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const ROLE_AR = [[/chief executive|\bceo\b/i, "الرئيس التنفيذي"], [/\bcfo\b|chief financial/i, "المدير المالي"], [/\bcoo\b/i, "مدير العمليات"], [/chair|cob\b/i, "رئيس مجلس الإدارة"], [/\bpres/i, "الرئيس"], [/\bdir/i, "عضو مجلس إدارة"], [/10%/, "مساهم كبير (10%+)"], [/\bgc\b|general counsel/i, "المستشار القانوني"], [/\bevp|\bsvp|\bvp\b/i, "نائب رئيس"]];
export function roleAr(title, who = "") {
  if (/berkshire/i.test(who)) return "بيركشاير هاثاواي (وارن بافيت)";
  const r = ROLE_AR.find(([re]) => re.test(title || ""));
  return r ? r[1] : "من داخل الشركة";
}

// ---------- 📈 المحلل الفني ----------
async function tech() {
  const us = await import("./uswatch.js");
  const near0 = (await sharia.keep((us.settings().near || []).filter((n) => us.priceOk(n.price)), (n) => n.code)).slice(0, 6);
  // 🎓 what سالم learned: the odds of each stock's kind of setup, the weak kinds left out
  const odds = {};
  const mkt = await marketMood();
  for (const n of near0) {
    const b = (await getCandles(`US:${n.code}`, "1D", 260).catch(() => ({ candles: [] }))).candles || [];
    odds[n.code] = learn.odds("tech", learn.features(b, b.length - 1, mkt));
  }
  const near = near0.filter((n) => !weak(odds[n.code], baseOf("tech"), learn.tight("tech"))).slice(0, 4);
  if (!near.length) return `${head("tech")}\n\nما في أسهم قريبة من إشارة دخول كاملة الحين. أول ما يصير اختراق بسيولة، توصلك إشارة الدخول من مراقبة أمريكا.`;
  const reads = [];
  for (const n of near) {
    const p = await us.preview(n.code).catch(() => null);
    if (p?.text) {
      const num = (re) => Number((p.text.match(re) || [])[1]?.replace(/,/g, "")) || null;
      const zone = p.text.match(/منطقة: ([\d.,]+)\$ – ([\d.,]+)\$/);
      pick("tech", n.code, { price: num(/السعر الآن: ([\d.,]+)\$/), stop: num(/وقف الخسارة الأولي: ([\d.,]+)\$/), t1: num(/1️⃣ ([\d.,]+)\$/), targets: levelsOf(p.text).targets, lo: zone ? Number(zone[1].replace(/,/g, "")) : null, hi: zone ? Number(zone[2].replace(/,/g, "")) : null });
    }
    if (p?.text) reads.push({ code: n.code, why: n.why, full: p.text, text: p.text.split("\n").filter((l) => /السعر الآن|منطقة|وقف الخسارة|1️⃣|2️⃣|3️⃣|مقاومات/.test(l)).join("\n"), record: p.text.split("\n").find((l) => /السجل التاريخي/.test(l)) });
  }
  const acts = await activities(reads.map((r) => r.code));
  const view = await write(ANALYST, `هذي أسهم أمريكية قريبة من إشارة دخول، مع الناقص لكل واحد وأرقامها:\n\n${reads.map((r) => `${r.code} (ناقصه: ${r.why})\n${r.text}`).join("\n\n")}\n\nرتّب الـ ${reads.length} أسهم كلها من الأقوى للأضعف، سطر واحد لكل سهم (${reads.length} أسطر، ولا تترك ولا سهم): ليش، والشي اللي يأكد الدخول (السعر أو السيولة). بالعربي البسيط، اكتب رمز السهم بالإنجليزي بس والباقي عربي، بدون مقدمات، ولا تضمن ربح.`, { maxTokens: 8000 }).catch(() => null);
  return [
    head("tech"),
    "أقرب الأسهم لإشارة دخول كاملة:",
    reads.map((r) => { const L = levelsOf(r.full); const px = Number((r.full.match(/السعر الآن: ([\d.,]+)\$ \(([-+\d.]+)%/) || [])[1]?.replace(/,/g, "")); const chg = Number((r.full.match(/السعر الآن: [\d.,]+\$ \(([-+\d.]+)%/) || [])[1]); return stockBlock(r.code, { act: acts[r.code], price: px, chg, lo: L.lo, hi: L.hi, stop: L.stop, targets: L.targets, note: [`⏳ ناقصه: ${r.why}`, oddsLine(odds[r.code])].filter(Boolean).join("\n   ") }); }).join("\n\n"),
    view ? `🧠 رأي المحلل:\n${view}` : "",
    reads.find((r) => r.record)?.record || "",
    "تحليل، مو توصية. الإشارة الكاملة توصلك أول ما تتحقق كل الشروط.",
  ].filter(Boolean).join("\n\n");
}

// ---------- 📰 محلل النتائج ----------
async function earn(ms = Date.now(), phase = "post") {
  const d = nyDates(ms);
  const pre = phase === "pre";
  const rows = (await nasdaqEarnings(d.today).catch(() => [])).filter((r) => (pre ? r.when === "pre" : r.when !== "pre"));
  const mine = new Set(myCodes("us"));
  const big = rows.filter((r) => r.cap >= 5e9 || mine.has(r.code)).sort((a, b) => mine.has(b.code) - mine.has(a.code) || b.cap - a.cap).slice(0, 16);
  const us = await import("./uswatch.js");
  const chosen = (await sharia.keep(big.filter((r) => us.priceOk(r.price) || mine.has(r.code)), (r) => r.code)).slice(0, 10);
  if (!chosen.length) return `${head("earn")}\n\nما في شركات كبيرة أعلنت نتائجها ${pre ? "الصبح قبل الافتتاح" : "الليلة"}.`;
  const quotes = await nasdaqLiveQuotes(chosen.map((r) => r.code), "stocks").catch(() => ({}));
  const out = [];
  for (const r of chosen) {
    const close = (await getCandles(`US:${r.code}`, "1D", 3).catch(() => ({ candles: [] }))).candles?.at(-1)?.close;
    const q = quotes[r.code];
    const move = q?.price > 0 && close > 0 ? (q.price / close - 1) * 100 : null;
    const surp = await nasdaqSurprise(r.code).catch(() => []);
    const h = (await newsOf(`US:${r.code}`).catch(() => ({ items: [] }))).items.find((x) => !x.time || x.time >= ms - 12 * 3600e3);
    out.push({ ...r, move, price: q?.price, beat: beatLine(surp), head: h?.title });
  }
  const view = await write(ANALYST, `شركات أمريكية أعلنت نتائجها ${pre ? "الصبح قبل الافتتاح، وحركتها قبل الافتتاح" : "الليلة، وحركتها بعد الإغلاق"} وآخر خبر:\n${out.map((r) => `${r.code} ${r.name}: ${r.move == null ? "—" : pct(r.move)} · ${r.beat} · ${r.head || ""}`).join("\n")}\n\nبسطرين: أقوى نتيجة وأضعف نتيجة وليش، بالعربي البسيط (رمز السهم بالإنجليزي بس، والباقي عربي، وترجم معنى الأخبار)، بدون ضمانات.`, { maxTokens: 6000 }).catch(() => null);
  const acts = await activities(out.map((r) => r.code));
  const mkt = await marketMood();
  const tightNow = learn.tight("earn"), base = baseOf("earn");
  for (const r of out) {
    const { price: _, ...L } = await levels(r.code, r.price);
    Object.assign(r, L);
    // 🎓 what نورة learned: a kind of setup that went nowhere after the results isn't followed
    r.odds = await oddsOf("earn", r.code, mkt).catch(() => null);
    r.weak = weak(r.odds, base, tightNow);
    // with its levels, so the bot follows its targets and stop like the analysts'
    if (!r.weak && r.price > 0 && L.stop > 0 && L.targets?.length) pick("earn", r.code, { price: r.price, stop: L.stop, t1: L.targets[0], targets: L.targets.slice(0, 3), post: !pre, ...(L.fresh || !(L.lo && L.hi) ? { entry: r.price } : { lo: L.lo, hi: L.hi }) });
  }
  return [
    head("earn"),
    `نتائج ${pre ? "الصبح قبل الافتتاح" : "الليلة بعد الإغلاق"}:`,
    out.map((r) => stockBlock(r.code, { act: acts[r.code], mine: mine.has(r.code), price: r.price, chg: r.move, lo: r.lo, hi: r.hi, stop: r.stop, targets: r.targets, fresh: r.fresh, note: [[r.move == null ? "" : `${r.move >= 0 ? "🟢" : "🔴"} ${pre ? "قبل الافتتاح" : "بعد الإغلاق"} ${pct(r.move)}`, r.beat].filter(Boolean).join(" · "), r.weak ? "🎓 هالنوع نجاحه تاريخيًا ضعيف، ما أتابع أهدافه" : oddsLine(r.odds)].filter(Boolean).join("\n   ") })).join("\n\n"),
    view ? `🧠 رأي المحلل:\n${view}` : "",
    pre ? "حركة ما قبل الافتتاح بسيولة خفيفة، والاتجاه الحقيقي يبان بعد الافتتاح بنص ساعة." : "حركة ما بعد الإغلاق بسيولة خفيفة، والاتجاه الحقيقي يبان بكرة بعد الافتتاح.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// ---------- 🇰🇼 محلل الكويت ----------
async function kw() {
  const t = await sectors("kw");
  return [head("kw"), sectorsText(t, "kw")].join("\n\n");
}

// ---------- 🚀 محلل الزخم ----------
const rsiOf = (c, n = 14) => {
  let g = 0, l = 0;
  for (let i = c.length - n; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    d > 0 ? (g += d) : (l -= d);
  }
  return 100 - 100 / (1 + g / (l || 1e-9));
};
// One stock's last daily bar against its own history: a breakout of the 20-day high on more
// volume than usual, closing near the high, over the 50- and 200-day averages, not overbought.
export function momentumRow(code, b) {
  if (!b || b.length < 200) return null;
  const t = b.at(-1), p = b.at(-2);
  const cl = b.map((x) => x.close);
  const ma = (n) => cl.slice(-n).reduce((a, v) => a + v, 0) / n;
  const avg = b.slice(-21, -1).reduce((a, x) => a + x.volume, 0) / 20;
  const hi20 = Math.max(...b.slice(-21, -1).map((x) => x.high));
  const pos = t.high > t.low ? (t.close - t.low) / (t.high - t.low) : 0.5;
  const chg = (t.close / p.close - 1) * 100;
  const rel = avg > 0 ? t.volume / avg : 0;
  const rsi = rsiOf(cl);
  const ok = t.close > hi20 && rel >= 1.5 && pos >= 0.65 && t.close > ma(50) && t.close > ma(200) && rsi >= 50 && rsi <= 72 && chg > 0 && chg < 8;
  if (!ok) return null;
  // entry over today's high, stop under today's low (at most 8% away), targets at 1, 2 and 3 times the risk
  const entry = +(t.high * 1.002).toFixed(2);
  const stop = +Math.max(t.low * 0.995, entry * 0.92).toFixed(2);
  const r = entry - stop;
  return { code, price: t.close, chg, rel, buy: Math.round(pos * 100), rsi: Math.round(rsi), entry, stop, targets: [1, 2, 3].map((k) => +(entry + k * r).toFixed(2)), score: rel * (pos + 0.5) };
}

export function momentumText(rows, acts = {}, { skipped = 0, down = false, tight = false, vetoed = 0 } = {}) {
  if (!rows.length) return `${head("momentum")}\n\nما في سهم كبير اخترق أمس بكل الشروط (سيولة 1.5 ضعف، وإغلاق قرب القمة، وفوق متوسط 50 و200 يوم، وRSI بين 50 و72). أحيانًا الأفضل ما تدخل.`;
  return [
    head("momentum"),
    "أقوى اختراقات أمس (من أكبر 300 سهم أمريكي):",
    rows.map((r) => stockBlock(r.code, { act: acts[r.code], price: r.price, chg: r.chg, entry: r.entry, stop: r.stop, targets: r.targets, note: [`📊 سيولة ${n2(r.rel, 1)} ضعف · شراء ${r.buy}% · RSI ${r.rsi}`, oddsLine(r.odds), r.debate ? debateLine(r.debate) : ""].filter(Boolean).join("\n   ") })).join("\n\n"),
    skipped > 0 ? `🎓 تجاهلت ${skipped} ${skipped === 1 ? "سهم" : "أسهم"} من نوع إعداد نجاحه تاريخيًا ضعيف.` : "",
    down ? "📉 السوق العام نازل (S&P تحت متوسط 50 يوم)، فاخترت أقل وأقوى بس." : "",
    tight ? "🔒 آخر توصياتي ما كانت زينة، فرفعت شرطي: بس الأنواع اللي نجاحها 50% وفوق." : "",
    vetoed ? `🐻 فريق المخاطر رفض ${vetoed} ${vetoed === 1 ? "سهم" : "أسهم"} بعد النقاش (3 أسباب ضد أو أكثر).` : "",
    "الدخول بس لو السعر عدّى قمة أمس بعد الافتتاح، وانتظر أول 15 دقيقة. تحليل، مو توصية.",
  ].filter(Boolean).join("\n\n");
}

async function momentum() {
  const found = [];
  const mkt = await marketMood();
  // 460 days of the 300 biggest (shared with the hiring interviews): the setup needs 200, so a year of history to learn from
  const series = await universe();
  for (const b of series) {
    const r = momentumRow(b.code, b);
    if (r) found.push({ ...r, f: learn.features(b, b.length - 1, mkt) });
  }
  // 🎓 سعود learns his setup from the last year of these 300 stocks (once a day): what happened
  // every time it showed, so today's picks lean on the kinds that worked
  const today = nyDates().today;
  if (learn.state().backAt !== today && series.length) {
    learn.backfill("momentum", series, (b, i) => {
      const r = momentumRow("", b.slice(0, i + 1));
      return r && { entry: r.entry, stop: r.stop, t1: r.targets[0] };
    }, { at: today, mkt });
  }
  for (const r of found) r.odds = learn.odds("momentum", r.f);
  const us = await import("./uswatch.js");
  const base = baseOf("momentum");
  const tightNow = learn.tight("momentum");
  // a falling market or a day of big economic news: fewer picks, the strongest only
  const down = Object.values(mkt).at(-1) === "down";
  const news = (await econ.on(today)).length > 0;
  const many = down || news ? 3 : 5;
  const ranked = found.filter((r) => us.priceOk(r.entry) && !weak(r.odds, base, tightNow)).sort((a, b) => (b.odds?.rate ?? 0.5) - (a.odds?.rate ?? 0.5) || b.score - a.score);
  // 🐂🐻 the debate on each candidate: three bear points and it's out
  const soon = await earningsSoon(today);
  const bySeries = Object.fromEntries(series.map((b) => [b.code, b]));
  let vetoed = 0;
  const argued = [];
  const gm = guard("momentum");
  if (gm) return `${head("momentum")}\n\n${guardText(gm)}`;
  for (const r of await sharia.keep(ranked.slice(0, 15), (r) => r.code)) {
    if (cooled(r.code)) continue;
    const sb = bySeries[r.code];
    const d = sb ? debate(sb, { entry: r.entry, t1: r.targets[0], mood: mkt, earnings: soon.has(r.code), news }) : null;
    if (d?.veto) {
      vetoed++;
      continue;
    }
    argued.push({ ...r, debate: d });
  }
  const top = argued.slice(0, many);
  for (const r of top) pick("momentum", r.code, { price: r.entry, stop: r.stop, t1: r.targets[0], targets: r.targets.slice(0, 3), entry: r.entry });
  return momentumText(top, await activities(top.map((r) => r.code)), { skipped: found.filter((r) => weak(r.odds, base, tightNow)).length, down, tight: tightNow, vetoed });
}

// ---------- 🔔 متابعة توصيات اليوم: عند الافتتاح وبعد الإغلاق ----------
// Where each of today's picks by سالم and سعود stands: in the zone, over the entry, at the first
// target, or under the stop. phase "open" (half an hour in) or "close".
export function followText(picks, quotes, phase, buys = {}) {
  const rows = picks.filter((p) => quotes[p.code]?.price > 0);
  if (!rows.length) return "";
  const status = (p, px) => {
    if (p.t1 && px >= p.t1) return "🎯 وصل الهدف الأول";
    if (p.stop && px <= p.stop) return "🛑 تحت الوقف";
    if (p.entry) return px >= p.entry ? "✅ عدّى نقطة الدخول" : "⏳ للحين تحت نقطة الدخول";
    if (p.lo && p.hi) return px < p.lo ? "⬇️ تحت منطقة الشراء" : px <= p.hi ? "✅ داخل منطقة الشراء" : "⏳ فوق منطقة الشراء";
    return "";
  };
  const by = (a) => rows.filter((p) => p.agent === a);
  const block = (a) =>
    by(a).length
      ? `${AGENTS[a].icon} ${AGENTS[a].name}:\n${by(a)
          .map((p) => {
            const q = quotes[p.code];
            return `• ${p.code}: ${n2(q.price)}$${Number.isFinite(q.changePct) ? ` (${pct(q.changePct)} اليوم)` : ""}${buys[p.code] != null ? ` · شراء ${buys[p.code]}%` : ""}\n   ${status(p, q.price)}${p.entry ? ` · 🟢 الدخول ${n2(p.entry)}$` : p.lo ? ` · 🟢 المنطقة ${n2(p.lo)}–${n2(p.hi)}$` : ""} · الوقف ${n2(p.stop)}$ · الهدف ${n2(p.t1)}$`;
          })
          .join("\n")}`
      : "";
  return [
    `🔔 ${phase === "open" ? "بعد الافتتاح بنص ساعة" : "بعد الإغلاق"} · متابعة توصيات اليوم`,
    block("momentum"),
    block("tech"),
    phase === "open" ? "اللي «عدّى نقطة الدخول» بشراء فوق 55% إشارته أقوى. اللي تحت الوقف انتهى." : "مريم تحسب النتيجة النهائية لكل توصية يوم الجمعة.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// today's quotes and buying share (the whole day and the last 15 minutes) for some codes
async function liveState(codes, ms = Date.now()) {
  const quotes = await safeQuotes(codes, "stocks").catch(() => ({}));
  const buys = {}, recent = {};
  const share = (bars) => {
    const vol = bars.reduce((a, b) => a + b.volume, 0);
    return vol ? Math.round((bars.reduce((a, b) => a + b.volume * (b.high > b.low ? (b.close - b.low) / (b.high - b.low) : 0.5), 0) / vol) * 100) : null;
  };
  for (const c of codes) {
    const bars = ((await getCandles(`US:${c}`, "5m", 90).catch(() => ({ candles: [] }))).candles || []).filter((b) => new Date(b.time * 1000).toISOString().slice(0, 10) === new Date(ms).toISOString().slice(0, 10) && b.volume > 0);
    buys[c] = share(bars);
    recent[c] = share(bars.slice(-3));
  }
  return { quotes, buys, recent };
}

async function follow(phase, ms = Date.now()) {
  const today = nyDates(ms).today;
  const picks = st.picks.filter((p) => p.day === today && (p.agent === "tech" || p.agent === "momentum"));
  if (!picks.length) return "";
  const { quotes, buys } = await liveState([...new Set(picks.map((p) => p.code))], ms);
  return followText(picks, quotes, phase, buys);
}

// ---------- ⚡ فرصة الحين، 🎯 الأهداف و 🛑 الوقف ----------
// During the session an analyst writes: the moment one of today's picks confirms (over the entry,
// or inside the zone, with the day's buying at 60% or more and the last 15 minutes buying too);
// and for each pick of the last 5 business days, every target it reaches (1, 2, 3), the stop
// before any target, and after the first target a fall back to the entry (the raised stop).
// Each once (mem). today: New York's date, for "today's picks only" on the opportunity.
const ORD = ["الأول", "الثاني", "الثالث"];
export function liveEvents(picks, { quotes = {}, buys = {}, recent = {} } = {}, mem = {}, acts = {}, { today } = {}) {
  const ev = [];
  for (const p of picks) {
    const q = quotes[p.code];
    if (!(q?.price > 0)) continue;
    const px = q.price, a = AGENTS[p.agent];
    const key = (k) => `${p.agent}|${p.code}|${p.day}|${k}`;
    const once = (k) => (mem[key(k)] ? false : (mem[key(k)] = 1));
    const entry = p.entry || (p.lo && p.hi ? (p.lo + p.hi) / 2 : p.price);
    // older picks kept the first target only: the scan's targets are evenly spaced by the risk
    const R = p.t1 && entry > 0 && p.stop ? p.t1 - entry : 0;
    const T = (p.targets?.length ? p.targets : R > 0 ? [p.t1, p.t1 + R, p.t1 + 2 * R].map((v) => Math.round(v * 100) / 100) : [p.t1]).filter((v) => v > 0);
    const when = !today || p.day === today ? "من توصية اليوم" : `من توصية ${p.day}`;
    const gain = entry > 0 ? ` (${px >= entry ? "+" : ""}${n2(((px - entry) / entry) * 100, 1)}% من الدخول ${n2(entry)}$)` : "";
    const block = (note) => `${a.icon} ${a.name} · ${a.ar}\n${note}\n\n${stockBlock(p.code, { act: acts[p.code], price: px, chg: q.changePct, entry: p.entry, lo: p.lo, hi: p.hi, stop: p.stop, targets: T, at: p.at || null, day: p.day })}`;
    const reached = T.reduce((n, t, i) => (px >= t ? i + 1 : n), 0);
    const hitBefore = T.some((_, i) => mem[key(`t${i + 1}`)]);
    if (reached) {
      // the highest target reached, once; the lower ones count as reached with it
      const fresh = !mem[key(`t${reached}`)];
      for (let i = 1; i <= reached; i++) mem[key(`t${i}`)] = 1;
      if (fresh) {
        const all = reached === T.length && T.length > 1;
        const next = all || !T[reached] ? "" : `\nالهدف الجاي: ${n2(T[reached])}$.`;
        const tip = reached === 1 ? " اللي دخل يرفع الوقف لسعر دخوله." : ` اللي دخل يرفع الوقف للهدف ${ORD[reached - 2]} (${n2(T[reached - 2])}$).`;
        ev.push(block(`🎯 ${p.code} ${all ? `حقق كل الأهداف 🎉 (${T.length})` : `وصل الهدف ${ORD[reached - 1]}`} ${when}${gain}.${all ? "" : tip}${next}`));
      }
      continue;
    }
    if (hitBefore) {
      // after a target: back at the entry, where the raised stop is
      if (entry > 0 && px <= entry && once("back")) ev.push(block(`↩️ ${p.code} رجع لسعر الدخول بعد ما حقق الهدف الأول ${when}. اللي رفع وقفه للدخول طلع بدون خسارة.`));
      continue;
    }
    if (p.stop && px <= p.stop) {
      if (once("stop")) ev.push(block(`🛑 ${p.code} نزل تحت وقف الخسارة ${when}${gain}. التوصية انتهت.`));
      continue;
    }
    const inEntry = p.entry ? px >= p.entry && px < (T[0] || Infinity) : p.lo && p.hi ? px >= p.lo && px <= p.hi : false;
    // ⚡ today's pick confirming with strong buying (the green entry signal with it)
    const strong = inEntry && (!today || p.day === today) && buys[p.code] >= 60 && recent[p.code] >= 60;
    if (strong && once("go")) {
      mem[key("in")] = 1;
      ev.push(block(`🟢⚡ إشارة دخول قوية: ${p.code} ${p.entry ? "عدّى نقطة الدخول" : "داخل منطقة الشراء"} والشراء قوي (اليوم ${buys[p.code]}%، وآخر 15 دقيقة ${recent[p.code]}%).\nتأكيد، مو ضمان. حط الوقف من البداية.`));
      continue;
    }
    // 🟢 the entry signal: the first time the price is over the entry (or inside the zone), once
    // (only picks with a saved time: the older ones may have been in for days, so "now" would be wrong)
    if (inEntry && p.at && once("in")) ev.push(block(`🟢 إشارة دخول: ${p.code} ${p.entry ? `عدّى نقطة الدخول ${n2(p.entry)}$` : `دخل منطقة الشراء ${n2(p.lo)}–${n2(p.hi)}$`} الحين، والسعر ${n2(px)}$ ${when}.${Number.isFinite(buys[p.code]) ? ` الشراء اليوم ${buys[p.code]}%.` : ""}\nحط الوقف من البداية. تحليل، مو ضمان.`));
  }
  return ev;
}

// the US session at a New York weekday and minute: "regular" (9:30–16:00), "extended" (before and
// after the bell, and overnight), or null (the 20:00–21:00 pause, and the weekend)
export function session(weekday, m) {
  const wk = ["Mon", "Tue", "Wed", "Thu", "Fri"].includes(weekday);
  if (wk && m >= 570 && m < 960) return "regular";
  if (wk && m >= 240 && m < 1200) return "extended";
  if (m >= 1260 && ["Sun", "Mon", "Tue", "Wed", "Thu"].includes(weekday)) return "extended";
  if (m < 240 && wk) return "extended";
  return null;
}
// 🧹 a price that jumped more than 10% from the last close outside the regular session (thin trading
// before or after the bell, or overnight) is held until a second look 5 minutes later shows the
// same price (within 2%). One odd trade in the night doesn't fire a target, a stop or a "+19%".
export function sanity(quotes, sess, mem, now = Date.now()) {
  const out = {};
  for (const [code, q] of Object.entries(quotes || {})) {
    const prev = q?.price > 0 && Number.isFinite(q.changePct) ? q.price / (1 + q.changePct / 100) : null;
    const jump = prev ? Math.abs(q.price / prev - 1) : 0;
    if (sess === "regular" || jump <= 0.1) {
      delete mem[code];
      out[code] = q;
      continue;
    }
    const seen = mem[code];
    if (seen && now - seen.at >= 4 * 60e3 && Math.abs(q.price / seen.price - 1) <= 0.02) {
      delete mem[code];
      out[code] = q;
    } else if (!seen || Math.abs(q.price / seen.price - 1) > 0.02) mem[code] = { price: q.price, at: now };
  }
  return out;
}
async function safeQuotes(codes, kind = "stocks") {
  const n = parts(Date.now(), NY);
  const raw = await nasdaqLiveQuotes(codes, kind);
  st.oddPx ||= {};
  return sanity(raw, session(n.weekday, Number(n.hour) * 60 + Number(n.minute)), st.oddPx);
}

// ---------- 📋 each analyst's table: today's picks, one line each, updated as they move ----------
// One Telegram message per analyst a day, edited as targets are hit (no new message each time):
// his name, his real record, every pick of the day with its entry, targets and stop, and where it stands.
// where one pick stands now: its targets reached, its stop, its move, and the money on the suggested size
export function pickState(p, px, mem = {}) {
  const entry = p.entry || (p.lo && p.hi ? (p.lo + p.hi) / 2 : p.price);
  const R = p.t1 && entry > 0 && p.stop ? p.t1 - entry : 0;
  const T = (p.targets?.length ? p.targets : R > 0 ? [p.t1, p.t1 + R, p.t1 + 2 * R].map((v) => Math.round(v * 100) / 100) : [p.t1]).filter((v) => v > 0);
  const key = (k) => mem[`${p.agent}|${p.code}|${p.day}|${k}`];
  const hit = T.reduce((n, _, j) => (key(`t${j + 1}`) || (px && px >= T[j]) ? j + 1 : n), 0);
  const stopped = !hit && !!(key("stop") || (px && p.stop && px <= p.stop));
  const started = !!(hit || stopped || (px && (p.entry ? px >= p.entry : p.lo ? px >= p.lo : true)));
  const state = stopped ? "stop" : hit && hit === T.length ? "all" : hit ? "hit" : started ? "open" : "wait";
  const status = { stop: "🛑 ضرب الوقف", all: "🎉 حقق كل الأهداف", hit: `✅ حقق الهدف ${ORD[hit - 1] || hit}${key("back") ? " ثم رجع للدخول" : ""}`, open: "🟢 شغالة", wait: "⏳ ما وصل الدخول" }[state];
  // the result: at the stop if it was hit, else the price now (only once it started)
  const exit = stopped ? p.stop : px;
  const pct = started && exit && entry > 0 ? ((exit - entry) / entry) * 100 : null;
  const sh = sharesFor(entry, p.stop);
  return { entry, T, hit, state, status, started, px, pct, sh, usd: pct != null ? sh * (exit - entry) : 0 };
}
export function sharesFor(entry, stop, { capitalKD = st.capitalKD || 41000, risk = st.riskPct || 1 } = {}) {
  if (!(entry > 0) || !(stop > 0) || stop >= entry) return 0;
  const usd = capitalKD * KWD;
  return Math.max(0, Math.min(Math.floor((usd * risk) / 100 / (entry - stop)), Math.floor((usd * 0.2) / entry)));
}
const kdOf = (usd) => `${usd >= 0 ? "+" : "−"}${Math.round(Math.abs(usd) / KWD).toLocaleString("en-US")} د.ك`;
const sumLine = (S) => {
  const c = (k) => S.filter((x) => x.state === k).length;
  return `✅ ${c("hit") + c("all")} حققت · 🛑 ${c("stop")} وقف · 🟢 ${c("open")} شغالة · ⏳ ${c("wait")} ما دخلت`;
};

// 📋 one analyst's table for the day
export function tableText(agent, picks, { quotes = {}, mem = {}, today, record = null } = {}) {
  const a = AGENTS[agent] || { icon: "👤", name: agent, ar: "" };
  const S = picks.map((p) => pickState(p, quotes[p.code]?.price > 0 ? quotes[p.code].price : null, mem));
  const rows = picks.map((p, i) => {
    const x = S[i];
    const tg = x.T.map((t, j) => `${n2(t)}$ ${j < x.hit ? "✅" : "⏳"}`).join(" | ");
    const move = x.px && x.entry > 0 ? ` · الحين ${n2(x.px)}$ (${x.px >= x.entry ? "+" : ""}${n2(((x.px - x.entry) / x.entry) * 100, 1)}%)` : "";
    const money = x.pct != null && x.sh ? ` · ${kdOf(x.usd)} على ${x.sh} سهم` : "";
    return `${i + 1}) ${p.code}${p.at ? ` · 🕐 ${clock(p.at)}` : ""} · 🟢 دخول ${n2(x.entry)}$ · 🛑 ${p.stop ? `${n2(p.stop)}$` : "—"}\n   🎯 ${tg || "—"}\n   ${x.status}${move}${money}`;
  });
  const done = S.filter((x) => x.state === "hit" || x.state === "all").length, lost = S.filter((x) => x.state === "stop").length;
  const usd = S.reduce((t, x) => t + x.usd, 0);
  return [
    `📋 جدول توصيات ${a.icon} ${a.name}${a.ar ? ` · ${a.ar}` : ""}`,
    `📅 ${today}${record?.n ? ` · 🏆 سجله الحقيقي: ${record.w} من ${record.n} (${Math.round(record.rate * 100)}%)` : ""}`,
    `📊 ${sumLine(S)}${done + lost ? ` · ${grade(done / (done + lost), done + lost)}` : ""}`,
    S.some((x) => x.pct != null) ? `💰 لو اتبعت الحجم المقترح: ${kdOf(usd)}` : "",
    rows.join("\n\n") || "ما في توصيات اليوم.",
    `(${picks.length} ${picks.length === 1 ? "توصية" : "توصيات"} · يتحدث تلقائيًا · تحليل، مو توصية، والقرار لك)`,
  ].filter(Boolean).join("\n\n");
}

// 📑 the full report of the day: every analyst in one table, the money, the best and the worst
export function dayText(picks, { quotes = {}, mem = {}, today } = {}) {
  if (!picks.length) return "📑 التقرير الكامل لليوم: ما في توصيات اليوم.";
  const ags = [...new Set(picks.map((p) => p.agent))].filter((k) => AGENTS[k]);
  const all = [];
  const lines = ags.map((k) => {
    const mine = picks.filter((p) => p.agent === k);
    const S = mine.map((p) => ({ p, ...pickState(p, quotes[p.code]?.price > 0 ? quotes[p.code].price : null, mem) }));
    all.push(...S);
    const w = S.filter((x) => x.state === "hit" || x.state === "all").length, l = S.filter((x) => x.state === "stop").length;
    const usd = S.reduce((t, x) => t + x.usd, 0);
    return `${AGENTS[k].icon} ${AGENTS[k].name}: ${mine.length} توصية · ✅ ${w} · 🛑 ${l} · 🟢 ${S.filter((x) => x.state === "open").length} · ⏳ ${S.filter((x) => x.state === "wait").length} · ${w + l ? grade(w / (w + l), w + l) : "(ما انتهت)"}${S.some((x) => x.pct != null) ? ` · ${kdOf(usd)}` : ""}`;
  });
  const moved = all.filter((x) => x.pct != null).sort((a, b) => b.pct - a.pct);
  const W = all.filter((x) => x.state === "hit" || x.state === "all").length, L = all.filter((x) => x.state === "stop").length;
  const usd = all.reduce((t, x) => t + x.usd, 0);
  return [
    `📑 التقرير الكامل لليوم · ${today}`,
    `🏆 الفريق: ${all.length} توصية · ${sumLine(all)}${W + L ? ` · ${grade(W / (W + L), W + L)}` : ""}`,
    moved.length ? `💰 لو اتبعت كل التوصيات بالحجم المقترح: ${kdOf(usd)} (راس مالك ${(st.capitalKD || 41000).toLocaleString("en-US")} د.ك، مخاطرة ${st.riskPct || 1}% بالصفقة)` : "",
    `👥 كل محلل:\n${lines.join("\n")}`,
    moved.length ? `🥇 أحسن سهم: ${moved[0].p.code} (${moved[0].pct >= 0 ? "+" : ""}${n2(moved[0].pct, 1)}%، ${AGENTS[moved[0].p.agent]?.name})${moved.length > 1 ? `\n🥉 أسوأ سهم: ${moved.at(-1).p.code} (${moved.at(-1).pct >= 0 ? "+" : ""}${n2(moved.at(-1).pct, 1)}%، ${AGENTS[moved.at(-1).p.agent]?.name})` : ""}` : "",
  ].filter(Boolean).join("\n\n");
}

async function updateTables(ms = Date.now()) {
  if (!kwwatch.settings().telegram) return 0;
  const today = nyDates(ms).today;
  const todays = (st.picks || []).filter((p) => p.day === today && AGENTS[p.agent] && p.stop > 0 && p.t1 > 0);
  if (!todays.length) return 0;
  const quotes = await safeQuotes([...new Set(todays.map((p) => p.code))], "stocks").catch(() => ({}));
  st.tables = Object.fromEntries(Object.entries(st.tables || {}).filter(([k]) => k.split("|")[1] >= today));
  let n = 0;
  for (const agent of [...new Set(todays.map((p) => p.agent))]) {
    const key = `${agent}|${today}`;
    const text = tableText(agent, todays.filter((p) => p.agent === agent), { quotes, mem: st.live || {}, today, record: learn.recent(agent, 20) });
    const t = st.tables[key];
    if (t?.text === text) continue;
    try {
      if (t?.sent) await kwwatch.editTelegram(t.sent, text);
      else st.tables[key] = { sent: await kwwatch.sendTelegram(text, "us") };
      st.tables[key].text = text;
      n++;
    } catch {}
  }
  save();
  return n;
}

// the picks still followed: the analysts', and Khaled's and Noura's with levels, from the last 5 business days
export function followedPicks(picks, today, on = {}) {
  const d = new Date(`${today}T12:00:00Z`);
  let n = 0;
  while (n < 4) {
    d.setUTCDate(d.getUTCDate() - 1);
    if (![0, 6].includes(d.getUTCDay())) n++;
  }
  const from = d.toISOString().slice(0, 10);
  return picks.filter((p) => (p.agent === "tech" || p.agent === "momentum" || (p.stop > 0 && p.t1 > 0)) && on[p.agent] !== false && p.day >= from && p.day <= today);
}

async function live(send, ms = Date.now()) {
  const today = nyDates(ms).today;
  const picks = followedPicks(st.picks, today, st.on);
  if (!picks.length) return 0;
  const codes = [...new Set(picks.map((p) => p.code))];
  st.live ||= {};
  const ev = liveEvents(picks, await liveState(codes, ms), st.live, st.ar || {}, { today });
  save();
  for (const t of ev) {
    keep(Object.keys(AGENTS).find((k) => t.startsWith(AGENTS[k].icon)) || "tech", t);
    await send(t);
  }
  return ev.length;
}

// ---------- 👤 خاص لك: your own US positions as they move ----------
// Every 1% step in the price of one of your trades (from the last message), a private message with
// the price, the day's change, your profit in dollars and dinars, the next target and the stop.
// The first look of the day only learns where it is. To your private chat only, never the group.
export function mineMoveEvents(list, quotes = {}, mem = {}, { day = "", step = 1, acts = {} } = {}) {
  const ev = [];
  for (const t of list.filter((t) => t.mine && t.entry > 0 && t.market !== "kw" && !t.closed)) {
    const q = quotes[t.code];
    if (!(q?.price > 0)) continue;
    const px = q.price;
    const m = mem[t.code];
    if (!m || m.day !== day) {
      mem[t.code] = { day, at: px };
      continue;
    }
    const moved = ((px - m.at) / m.at) * 100;
    if (Math.abs(moved) < step) continue;
    m.at = px;
    const qty = t.qty || 0;
    const pnl = qty * (px - t.entry);
    const kwd = pnl / KWD;
    const up = (px / t.entry - 1) * 100;
    const next = (t.targets || []).find((x) => x > px);
    const name = acts[t.code] ? ` · ${acts[t.code]}` : "";
    ev.push(
      [
        `👤 خاص لك · ${moved > 0 ? "📈" : "📉"} ${t.code}${name}${sharia.tag(t.code) ? ` · ${sharia.tag(t.code)}` : ""}`,
        `💵 السعر الحين: ${n2(px)}$ (${q.changePct >= 0 ? "+" : ""}${n2(q.changePct, 1)}% اليوم) · ${moved > 0 ? "طلع" : "نزل"} ${n2(Math.abs(moved), 1)}% من آخر رسالة`,
        qty ? `${pnl >= 0 ? "🟢" : "🔴"} ربحك: ${pnl >= 0 ? "+" : ""}${n2(pnl, 0)}$ ≈ ${kwd >= 0 ? "+" : ""}${n2(kwd, 0)} د.ك (${pct(up)} من دخولك ${n2(t.entry)}$ · ${n2(qty, 0)} سهم)` : `${pct(up)} من دخولك ${n2(t.entry)}$ (سجّل الكمية عشان أحسب ربحك)`,
        [next ? `🎯 الهدف الجاي: ${n2(next)}$ (${pct((next / px - 1) * 100)})` : "", t.stop ? `🛑 الوقف: ${n2(t.stop)}$` : ""].filter(Boolean).join(" · "),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  return ev;
}
async function mineMoves(ms = Date.now()) {
  const list = trades.list().filter((t) => t.mine && t.market !== "kw");
  if (!list.length) return 0;
  const quotes = await safeQuotes([...new Set(list.map((t) => t.code))], "stocks").catch(() => ({}));
  st.mine ||= {};
  // once: forget the reference price the odd night print of 16 December left behind
  if (!st.oddFix) {
    st.mine = {};
    st.oddFix = 1;
  }
  const ev = mineMoveEvents(list, quotes, st.mine, { day: nyDates(ms).today, acts: st.ar || {} });
  save();
  for (const t of ev) if (kwwatch.settings().telegram) await kwwatch.sendTelegram(t, null).catch(() => {});
  return ev.length;
}

// ---------- 🛡️ the protections (Freqtrade's idea): a break after a run of stops, a stock left alone after it stopped ----------
// StoplossGuard: an analyst whose picks hit the stop 3 times in the last 7 days takes 2 days off.
// Cooldown: a stock that hit a stop for anyone isn't named again for 5 days.
export function guard(agent, mem = st.live || {}, ms = Date.now()) {
  const since = new Date(ms - 7 * 86400e3).toISOString().slice(0, 10);
  const stops = Object.keys(mem).filter((k) => k.endsWith("|stop") && k.startsWith(`${agent}|`) && k.split("|")[2] >= since);
  if (stops.length < 3) return null;
  const lastDay = stops.map((k) => k.split("|")[2]).sort().at(-1);
  const until = new Date(Date.parse(`${lastDay}T12:00:00Z`) + 3 * 86400e3).toISOString().slice(0, 10);
  return nyDates(ms).today < until ? { stops: stops.length, until } : null;
}
export function cooled(code, mem = st.live || {}, ms = Date.now()) {
  const since = new Date(ms - 5 * 86400e3).toISOString().slice(0, 10);
  return Object.keys(mem).some((k) => k.endsWith("|stop") && k.split("|")[1] === code && k.split("|")[2] >= since);
}
const guardText = (g) => `🛡️ ضرب الوقف ${g.stops} مرات هالأسبوع، فآخذ استراحة لين ${g.until} وأراجع أسلوبي. (حماية مثل Freqtrade)`;

// ---------- 🐂🐻 the debate (the TradingAgents idea): before a pick goes out, a bull and a bear argue it ----------
// The bear's points are plain checks on the chart and the calendar; the bull's too. Three bear points
// or more and the pick is dropped (the risk desk says no); otherwise both sides are written under it.
let earnSet = { day: null, codes: new Set() };
async function earningsSoon(today) {
  if (earnSet.day === today) return earnSet.codes;
  const codes = new Set();
  let d = new Date(`${today}T12:00:00Z`);
  for (let k = 0; k < 7 && codes.size < 5000; k++) {
    if (![0, 6].includes(d.getUTCDay())) for (const r of await nasdaqEarnings(d.toISOString().slice(0, 10)).catch(() => [])) codes.add(r.code);
    d = new Date(d.getTime() + 86400e3);
  }
  earnSet = { day: today, codes };
  return codes;
}
export function debate(b, { entry, t1, mood = {}, earnings = false, news = false } = {}) {
  const i = b.length - 1, cl = b.map((x) => x.close), px = cl[i];
  const ma = (n) => (i + 1 >= n ? cl.slice(i - n + 1, i + 1).reduce((a, v) => a + v, 0) / n : null);
  const m50 = ma(50), m200 = ma(200);
  let g = 0, l = 0;
  for (let j = i - 13; j <= i; j++) {
    const d = cl[j] - cl[j - 1];
    d > 0 ? (g += d) : (l -= d);
  }
  const rsi = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  const v20 = b.slice(i - 20, i).reduce((a, x) => a + x.volume, 0) / 20;
  const vol = v20 > 0 ? b[i].volume / v20 : 1;
  // the nearest old high between the price and the first target (a wall in the way)
  const e = entry || px;
  let wall = null;
  for (let k = i - 5; k >= Math.max(5, i - 250); k--) {
    const h = b[k].high;
    if (h > e * 1.003 && h < (t1 || e * 1.05) && b.slice(k - 5, k + 6).every((x) => x.high <= h)) {
      wall = h;
      break;
    }
  }
  const day = new Date(b[i].time * 1000).toISOString().slice(0, 10);
  const bull = [], bear = [];
  if (m200 && px > m200) bull.push("فوق متوسط 200 يوم (اتجاه طويل صاعد)");
  else if (m200) bear.push("تحت متوسط 200 يوم (اتجاه طويل نازل)");
  if (m50 && px > m50) bull.push("فوق متوسط 50 يوم");
  if (mood[day] === "up") bull.push("السوق العام صاعد");
  else if (mood[day] === "down") bear.push("السوق العام نازل");
  if (vol >= 1.5) bull.push(`سيولة قوية (${n2(vol, 1)}×)`);
  if (rsi >= 75) bear.push(`RSI ${Math.round(rsi)}، تشبع شراء`);
  if (wall) bear.push(`قمة قديمة ${n2(wall)}$ قبل الهدف`);
  if (earnings) bear.push("نتايج الشركة خلال أسبوع (حركة قوية للجهتين)");
  if (news) bear.push("أخبار اقتصادية كبيرة اليوم");
  return { bull, bear, veto: bear.length >= 3 };
}
export const debateLine = (d) => [d.bull.length ? `🐂 مع: ${d.bull.join("، ")}` : "", d.bear.length ? `🐻 ضد: ${d.bear.join("، ")}` : ""].filter(Boolean).join("\n   ");

// ---------- 💎 منصور: the companies, not the chart ----------
async function valueScan(ms = Date.now()) {
  const us = await import("./uswatch.js");
  const rows = (await nasdaqScreener("stocks"))
    .filter((r) => r.marketCap >= 10e9 && us.priceOk(r.price) && /^[A-Z]{1,5}$/.test(r.ticker))
    .sort((a, b) => b.marketCap - a.marketCap)
    .slice(0, 150);
  const ok = await sharia.keep(rows, (r) => r.ticker);
  const out = [];
  const q = [...ok];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (q.length) {
      const r = q.shift();
      const f = await financials(`US:${r.ticker}`, "annual").catch(() => null);
      const x = value.facts(f);
      if (x && x.rev.length) out.push({ code: r.ticker, name: r.name ? String(r.name).split(" ").slice(0, 3).join(" ") : "", x, g: value.grade(x) });
    }
  }));
  // the first time each pick was named, to follow it over the months
  st.valueSince ||= {};
  const today = nyDates(ms).today;
  for (const r of out) if (r.g.pick && !st.valueSince[r.code]) st.valueSince[r.code] = { day: today, price: r.x.price };
  save();
  const codes = Object.keys(st.valueSince);
  const quotes = codes.length ? await nasdaqLiveQuotes(codes, "stocks").catch(() => ({})) : {};
  const acts = await activities(out.filter((r) => r.g.pick).map((r) => r.code));
  for (const r of out) if (acts[r.code]) r.name = acts[r.code];
  return value.text(out, { since: st.valueSince, quotes, head: head("value"), scanned: out.length });
}

// ---------- 🧮 the time to average down on your own trade ----------
// Not a guess: two plain conditions on the daily chart. 🟡 the price reached a support (an old
// low of the last 5 years, the closest under the price), once per support. 🟢 the bounce is
// confirmed there: a close over the day before's high, on volume 1.2× the average or more, with
// RSI(14) turning up from under 40. Then the new average cost for a few amounts. You decide.
export function supportsOf(b, price, k = 4) {
  const lows = [];
  for (let i = 5; i < b.length - 5; i++) if (b.slice(i - 5, i + 6).every((x) => x.low >= b[i].low)) lows.push(b[i].low);
  const out = [];
  for (const v of lows.filter((v) => v < price * 1.02).sort((a, c) => c - a)) if (!out.some((o) => Math.abs(o - v) / o < 0.015)) out.push(Math.round(v * 100) / 100);
  return out.slice(0, k);
}
const rsi14 = (cl, i) => {
  let g = 0, l = 0;
  for (let j = i - 13; j <= i; j++) {
    const d = cl[j] - cl[j - 1];
    d > 0 ? (g += d) : (l -= d);
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
};
export function avgSignal(b) {
  const i = b.length - 1, x = b[i], y = b[i - 1], cl = b.map((z) => z.close);
  const supports = supportsOf(b.slice(0, -1), y.close);
  const near = supports.find((s) => x.low <= s * 1.02 && x.close >= s * 0.97) ?? null;
  const vAvg = b.slice(i - 20, i).reduce((a, z) => a + z.volume, 0) / 20;
  const vol = vAvg > 0 ? x.volume / vAvg : 0;
  const r = rsi14(cl, i), r0 = rsi14(cl, i - 1);
  const confirm = near != null && x.close > y.high && vol >= 1.2 && Math.min(r, r0) < 40 && r > r0;
  return { price: x.close, near, supports, vol, rsi: r, rsi0: r0, confirm, day: new Date(x.time * 1000).toISOString().slice(0, 10) };
}
// the new average for each amount (Kuwaiti dinars) bought at a price
export function avgPlan(t, price, amounts = [3000, 5000, 8000], kd = 0.307) {
  return amounts.map((a) => {
    const sh = Math.floor(a / kd / price);
    return { kd: a, shares: sh, avg: (t.qty * t.entry + sh * price) / (t.qty + sh) };
  });
}
export function avgText(t, g, { cash = 41000 } = {}) {
  const plan = avgPlan(t, g.price);
  const sup = g.supports.slice(0, 3).map((v) => `${n2(v)}$`).join(" · ");
  const rows = plan.map((r) => `• ${r.kd.toLocaleString("en-US")} د.ك → ${r.shares} سهم → متوسطك ${n2(r.avg)}$`).join("\n");
  const head = g.confirm
    ? `🟢 إشارة تعديل · ${t.code}\nالسعر ${n2(g.price)}$ ارتد من الدعم ${n2(g.near)}$: سكّر فوق قمة أمس، بسيولة ${n2(g.vol, 1)}× المعدل، وRSI طلع من ${Math.round(g.rsi0)} إلى ${Math.round(g.rsi)}.`
    : g.near != null
      ? `🟡 ${t.code} وصل دعم ${n2(g.near)}$ (السعر ${n2(g.price)}$)\nللحين ما في تأكيد ارتداد. أنتظر إغلاق فوق قمة أمس بسيولة عالية، وأبلغك.`
      : `🧮 ${t.code}: ما في إشارة تعديل الحين\nالسعر ${n2(g.price)}$ · RSI ${Math.round(g.rsi)} · الدعوم تحته: ${sup || "—"}\nأبلغك أول ما يوصل دعم ويأكد الارتداد.`;
  return [
    head,
    `📌 صفقتك: ${t.qty} سهم على ${n2(t.entry)}$`,
    `لو عدّلت على ${n2(g.price)}$:\n${rows}`,
    `(من ${cash.toLocaleString("en-US")} د.ك عندك. الإشارة شروط على الشارت، مو ضمان. المبلغ والقرار لك.)`,
  ].join("\n\n");
}
async function watchHolders() {
  const codes = [...new Set([...trades.list().filter((t) => t.mine && t.market !== "kw").map((t) => t.code), ...usflow.follow()])];
  if (!codes.length) return 0;
  st.holders ||= {};
  const found = await holders.check(codes, st.holders);
  save();
  const q = Object.keys(found).length ? await nasdaqLiveQuotes(Object.keys(found), "stocks").catch(() => ({})) : {};
  for (const [code, ev] of Object.entries(found)) if (kwwatch.settings().telegram) await kwwatch.sendTelegram(holders.text(code, ev, { price: q[code]?.price }), "us").catch(() => {});
  return Object.keys(found).length;
}
// 📑 نورة reads the results herself (the Earnings Reviewer of anthropics/financial-services): the
// company's own press release, beside the previous quarter's, the moment it's filed. Your stocks only.
const myUS = () => [...new Set([...trades.list().filter((t) => t.mine && t.market !== "kw").map((t) => t.code), ...usflow.follow()])];
async function reviewOne(code, f, prev) {
  const now = await earnrev.release(f);
  if (!now) throw new Error(`ما لقيت البيان بالإفصاح (${f.date})`);
  const before = prev ? await earnrev.release(prev, { max: 12000 }).catch(() => "") : "";
  const surp = await nasdaqSurprise(code).catch(() => []);
  const s = surp[0] && Number.isFinite(surp[0].surprise) ? `آخر ربع: ربحية السهم ${surp[0].eps}$ والمتوقع ${surp[0].forecast}$ (${surp[0].surprise >= 0 ? "+" : ""}${Math.round(surp[0].surprise)}%) · ${beatLine(surp)}` : "";
  const q = (await nasdaqLiveQuotes([code], "stocks").catch(() => ({})))[code];
  const close = (await getCandles(`US:${code}`, "1D", 3).catch(() => ({ candles: [] }))).candles?.at(-2)?.close;
  const move = q?.price > 0 && close > 0 ? (q.price / close - 1) * 100 : null;
  const review = await write(earnrev.SYSTEM, earnrev.prompt(code, now, before, { surprise: s, move }), { maxTokens: 3000, cheap: true });
  if (!review) throw new Error(`الذكاء الاصطناعي ما رد: ${aiw.lastError || "بدون سبب"}`);
  return earnrev.text(code, f, review, { price: q?.price, move, surprise: s });
}
async function watchResults() {
  const codes = myUS();
  if (!codes.length) return 0;
  st.earnRev ||= {};
  const found = await earnrev.check(codes, st.earnRev);
  save();
  let n = 0;
  for (const [code, { f, prev }] of Object.entries(found)) {
    const t = await reviewOne(code, f, prev).catch(() => null);
    if (t && kwwatch.settings().telegram) { await kwwatch.sendTelegram(t, "us").catch(() => {}); n++; }
  }
  return n;
}
// On demand: the latest results of one stock (or of each of yours)
export async function reviewNow(code) {
  const codes = code ? [code.toUpperCase()] : myUS();
  if (!codes.length) return "ما عندك أسهم أمريكية بصفقاتك أو بالمتابعة. اكتب: مراجعة النتائج UBER";
  const out = [];
  for (const c of codes) {
    const fs = await earnrev.filings(c).catch((e) => { out.push(`${c}: ما قدرت أوصل لإفصاحات الهيئة (${e.message})`); return null; });
    if (!fs) continue;
    if (!fs.length) { out.push(`${c}: ما لقيت بيان نتائج له.`); continue; }
    const t = await reviewOne(c, fs[0], fs[1]).catch((e) => `${c}: ما قدرت أجهز المراجعة (${e.message})`);
    out.push(t);
  }
  return out.join("\n\n━━━━━━━━━━\n\n");
}
async function averaging({ force = false } = {}) {
  const list = trades.list().filter((t) => t.mine && t.market !== "kw" && t.qty > 0 && t.entry > 0);
  const out = [];
  st.avg ||= {};
  for (const t of list) {
    const b = (await getCandles(`US:${t.code}`, "1D", 1300).catch(() => ({ candles: [] }))).candles || [];
    if (b.length < 60) continue;
    const g = avgSignal(b);
    const k = (x) => `${t.code}|${x}`;
    // 🟢 once a day; 🟡 once per support level
    const fresh = g.confirm ? !st.avg[k(g.day)] : g.near != null && !st.avg[k(`near${g.near}`)];
    if (g.confirm) st.avg[k(g.day)] = 1;
    else if (g.near != null) st.avg[k(`near${g.near}`)] = 1;
    if (force || fresh) out.push(avgText(t, g));
  }
  save();
  return out.join("\n\n━━━━━━━━━━\n\n");
}

// ⚡ خالد: a big purchase by a company's own chief (or Berkshire) the moment it's filed
export function bigInsiderNew(rows, seen = {}, { since = "", min = 1e6 } = {}) {
  const top = /chief executive|\bceo\b|\bcfo\b|chief financial|\bpres|chair|\bcob\b/i;
  // the top officers, Berkshire, and the big owners (10% or more of the company)
  return rows.filter((r) => r.value >= min && (!since || r.date >= since) && (top.test(r.title) || /berkshire/i.test(r.who) || /10%/.test(r.title)) && !seen[`${r.code}|${r.date}|${r.qty}`] && (seen[`${r.code}|${r.date}|${r.qty}`] = 1));
}
async function liveInsiders(send, ms = Date.now()) {
  const res = await fetch("http://openinsider.com/latest-insider-purchases-25k", { headers: { "user-agent": "Mozilla/5.0 AskCharts" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) return 0;
  const rows = parseOpenInsider(await res.text());
  st.seenIns ||= {};
  const first = !Object.keys(st.seenIns).length; // the first look only learns what's already there
  const fresh = bigInsiderNew(rows, st.seenIns, { since: new Date(ms - 3 * 86400e3).toISOString().slice(0, 10) });
  save();
  if (first) return 0;
  const usw = await import("./uswatch.js");
  const kept = await sharia.keep(fresh.filter((r) => usw.priceOk(r.price)), (r) => r.code);
  fresh.splice(0, fresh.length, ...kept);
  const acts = await activities(fresh.map((r) => r.code));
  for (const r of fresh) {
    const L = await levels(r.code).catch(() => ({}));
    await send(`${AGENTS.insiders.icon} ${AGENTS.insiders.name} · ${AGENTS.insiders.ar}\n⚡ شراء كبير جديد من داخل الشركة\n\n${stockBlock(r.code, { act: acts[r.code], price: L.price, lo: L.lo, hi: L.hi, stop: L.stop, targets: L.targets, fresh: L.fresh, note: `👔 ${roleAr(r.title, r.who)} اشترى ${n2(r.qty, 0)} سهم على ${n2(r.price)}$ = ${n2(r.value / 1e6, 1)} مليون$ (${r.date})` })}\n\nشراء المدير إشارة ثقة، مو توقيت.`);
  }
  return fresh.length;
}

// ---------- 🏛️ خالد: members of Congress buying (their STOCK Act filings) ----------
// A new filed purchase of a listed stock, $50,000 or more at the top of its range, from the last
// 15 days of filings; each once. The first look only learns what's there. Once a day (lib/capitol.js).
const CHAMBER = { house: "مجلس النواب", senate: "مجلس الشيوخ" };
const money0 = (v) => (v >= 1e6 ? `${n2(v / 1e6, 1)} مليون$` : `${n2(v / 1e3, 0)} ألف$`);
export function capitolText(r, { act = "", price = null, tag = "" } = {}) {
  const since = r.est > 0 && price > 0 ? ((price / r.est - 1) * 100) : null;
  return [
    `${AGENTS.insiders.icon} ${AGENTS.insiders.name} · ${AGENTS.insiders.ar}`,
    `🏛️ عضو كونغرس أمريكي اشترى`,
    "",
    `• ${r.code}${act ? ` · ${act}` : ""}${tag ? ` · ${tag}` : ""}`,
    `   👤 ${r.who}${r.chamber ? ` (${CHAMBER[String(r.chamber).toLowerCase()] || r.chamber}${r.state ? `، ${r.state}` : ""})` : ""}`,
    `   💰 المبلغ: ${money0(r.lo)} – ${money0(r.hi)}`,
    `   📅 اشترى ${r.txDate}${r.filed ? ` · أفصح ${r.filed}` : ""}`,
    r.est > 0 ? `   💵 سعر شرائه تقريبًا ${n2(r.est)}$${price > 0 ? ` · الحين ${n2(price)}$ (${since >= 0 ? "+" : ""}${n2(since, 1)}%)` : ""}` : price > 0 ? `   💵 الحين ${n2(price)}$` : "",
  ]
    .filter((l) => l !== null && l !== undefined && l !== false)
    .join("\n")
    .concat("\n\nالأعضاء يفصحون متأخر (لين 45 يوم)، فخذها معلومة مو توقيت دخول.");
}
async function liveCapitol(send, ms = Date.now()) {
  const from = new Date(ms - 15 * 86400e3).toISOString().slice(0, 10);
  const { rows } = await capitol.trades({ fromDate: from });
  st.seenCap ||= {};
  const first = !Object.keys(st.seenCap).length;
  const fresh = capitol.bigBuys(rows).filter((r) => {
    const k = `${r.who}|${r.code}|${r.txDate}|${r.hi}`;
    return !st.seenCap[k] && (st.seenCap[k] = r.filed || from);
  });
  for (const [k, d] of Object.entries(st.seenCap)) if (d < new Date(ms - 60 * 86400e3).toISOString().slice(0, 10)) delete st.seenCap[k];
  save();
  if (first || !fresh.length) return 0;
  const usw = await import("./uswatch.js");
  const quotes = await nasdaqLiveQuotes([...new Set(fresh.map((r) => r.code))], "stocks").catch(() => ({}));
  const keep0 = fresh.filter((r) => usw.priceOk(quotes[r.code]?.price ?? r.est));
  const okC = new Set(await sharia.keep(keep0.map((r) => r.code), (c) => c).catch(() => keep0.map((r) => r.code)));
  const keep1 = keep0.filter((r) => okC.has(r.code));
  const acts = await activities(keep1.map((r) => r.code));
  for (const r of keep1.slice(0, 6)) await send(capitolText(r, { act: acts[r.code], price: quotes[r.code]?.price, tag: sharia.tag(r.code) }));
  return keep1.length;
}

// ---------- 📅 الأسبوع الجاي: the coming week's results, Friday after the close ----------
// The big companies (in the $1–$200 range) reporting each day of next week: their last two
// quarters against the forecast, and where the chart stands now (trend, RSI). The verdict is the
// chart's, not the results': results can move a stock either way.
export function chartVerdict(f) {
  if (!f) return "";
  const t = f.up50 && f.up200 ? "فوق متوسط 50 و200 يوم" : !f.up50 && f.up200 === false ? "تحت متوسط 50 و200 يوم" : "بين المتوسطات";
  const v = f.up50 && f.up200 && f.rsi >= 40 && f.rsi <= 68 ? "🟢 وضعه الفني إيجابي" : !f.up50 && f.up200 === false ? "🔴 وضعه الفني ضعيف" : f.rsi > 70 ? "🟠 مشبع شراء" : "🟡 محايد";
  return `${v} (${t} · RSI ${f.rsi})`;
}
const DAY_AR = { Mon: "الاثنين", Tue: "الثلاثاء", Wed: "الأربعاء", Thu: "الخميس", Fri: "الجمعة" };
export function weekText(days, { tags = {}, acts = {} } = {}) {
  const rows = days.filter((d) => d.list.length);
  if (!rows.length) return `${head("earn")}\n\n📅 الأسبوع الجاي: ما في شركات كبيرة تعلن نتائجها.`;
  const body = rows.map((d) => `📆 ${DAY_AR[d.wd] || d.wd} ${d.date}:\n${d.list.map((r) => [
    `• ${r.code}${acts[r.code] ? ` · ${acts[r.code]}` : ""}${tags[r.code] ? ` · ${tags[r.code]}` : ""}`,
    `   ⏰ ${r.when === "pre" ? "قبل الافتتاح" : r.when === "post" ? "بعد الإغلاق" : "الموعد مو محدد"}${r.price > 0 ? ` · 💵 ${n2(r.price)}$` : ""}`,
    r.q?.length ? `   📊 آخر ربعين: ${r.q.map((x) => `${x.eps}$ مقابل توقع ${x.forecast}$ ${x.surprise > 0.5 ? "✅" : x.surprise < -0.5 ? "❌" : "⚪"}`).join(" · ")}` : "",
    r.chart ? `   ${r.chart}` : "",
    r.star ? "   ⭐ فاقت التوقعات آخر ربعين، ووضعها الفني إيجابي: مرشحة للمتابعة بعد النتائج" : "",
  ].filter(Boolean).join("\n")).join("\n\n")}`).join("\n\n");
  return [
    `${AGENTS.earn.icon} ${AGENTS.earn.name} · ${AGENTS.earn.ar}`,
    "📅 نتائج الأسبوع الجاي (الشركات الكبيرة من 1$ إلى 200$):",
    body,
    "يوم النتائج السهم ممكن يطلع أو ينزل بقوة. الدخول الأسلم بعد ما تطلع النتائج ويبين اتجاه السعر. تحليل، مو توصية.",
  ].join("\n\n");
}
async function week(ms = Date.now()) {
  const us = await import("./uswatch.js");
  const days = [];
  let d = new Date(`${nyDates(ms).today}T12:00:00Z`);
  while (days.length < 5) {
    d = new Date(d.getTime() + 86400e3);
    if ([0, 6].includes(d.getUTCDay())) continue;
    const date = d.toISOString().slice(0, 10);
    const wd = d.toUTCString().slice(0, 3);
    const list = (await nasdaqEarnings(date).catch(() => [])).filter((r) => r.cap >= 10e9).sort((a, b) => b.cap - a.cap).slice(0, 8);
    days.push({ date, wd, list });
  }
  const codes = [...new Set(days.flatMap((x) => x.list.map((r) => r.code)))];
  const quotes = await nasdaqLiveQuotes(codes, "stocks").catch(() => ({}));
  for (const x of days) {
    x.list = x.list.filter((r) => us.priceOk(quotes[r.code]?.price ?? r.price)).slice(0, 4);
    for (const r of x.list) {
      r.price = quotes[r.code]?.price ?? r.price;
      r.q = (await nasdaqSurprise(r.code).catch(() => [])).slice(0, 2).map((s) => ({ eps: s.eps, forecast: s.forecast, surprise: s.surprise }));
      const b = (await getCandles(`US:${r.code}`, "1D", 260).catch(() => ({ candles: [] }))).candles || [];
      const f = learn.features(b, b.length - 1);
      r.chart = chartVerdict(f);
      r.star = r.q.length === 2 && r.q.every((s) => s.surprise > 0.5) && f?.up50 && f?.up200 && f.rsi <= 68;
    }
  }
  const all0 = days.flatMap((x) => x.list.map((r) => r.code));
  const okW = new Set(await sharia.keep(all0, (c) => c).catch(() => all0));
  for (const x of days) x.list = x.list.filter((r) => okW.has(r.code));
  const all = days.flatMap((x) => x.list.map((r) => r.code));
  const news = econ.weekLines(await econ.events("next").catch(() => []));
  // 🎯 the ones the team likes (beat the last two quarters, a good chart, and a kind of setup that
  // worked for نورة): a recommendation with levels, followed from the day after its results
  const recs = [];
  const mkt = await marketMood();
  for (const x of days)
    for (const r of x.list.filter((r) => r.star)) {
      const o = await oddsOf("earn", r.code, mkt).catch(() => null);
      if (weak(o, baseOf("earn"), learn.tight("earn"))) continue;
      const { price: _, ...L } = await levels(r.code, r.price).catch(() => ({}));
      if (!(L.stop > 0) || !L.targets?.length) continue;
      recs.push({ ...r, ...L, date: x.date, wd: x.wd, odds: o });
      // its results come out on x.date: followed from that day (before the open) or the next (after the close)
      pick("earn", r.code, { price: r.price, stop: L.stop, t1: L.targets[0], targets: L.targets, entry: L.entry, lo: L.lo, hi: L.hi, day: x.date, post: r.when !== "pre", week: true });
    }
  const acts = await activities(all);
  const recText = recs.length
    ? [`🎯 توصيات الأسبوع الجاي (شرعية، والفريق شافها مناسبة):`, ...recs.map((r) => stockBlock(r.code, { act: acts[r.code], price: r.price, entry: r.entry, lo: r.lo, hi: r.hi, stop: r.stop, targets: r.targets, note: `📆 نتائجها ${DAY_AR[r.wd] || r.wd} ${r.date} ${r.when === "pre" ? "قبل الافتتاح" : "بعد الإغلاق"}، فالدخول بعدها إذا ثبت السعر فوق الدخول${r.odds ? `\n   ${oddsLine(r.odds)}` : ""}` })), "البوت يتابع أهدافها ويبلغك لما تتحقق."].join("\n\n")
    : "";
  return [weekText(days, { tags: Object.fromEntries(all.map((c) => [c, sharia.tag(c)])), acts }), recText, news].filter(Boolean).join("\n\n");
}

// ---------- 👩‍💼 الموارد البشرية ----------
function pick(agent, code, { price = null, stop = null, t1 = null, ...extra } = {}) {
  const day = extra.day || nyDates().today;
  if (!(price > 0) || st.picks.some((p) => p.agent === agent && p.code === code && p.day === day)) return;
  st.picks.push({ agent, code, day, price, stop, t1, at: Date.now(), ...extra });
  st.picks = st.picks.slice(-300);
  save();
}

// How each pick did from its day on, from the daily bars after it: the first target before the
// stop (tech), and the change since (both). bars: { CODE: [{ time, high, low, close }] }.
export function review(picks, bars, { today } = {}) {
  const res = { tech: [], momentum: [], insiders: [] };
  for (const p of picks) {
    const after = (bars[p.code] || []).filter((b) => new Date(b.time * 1000).toISOString().slice(0, 10) > p.day);
    if (!after.length || !res[p.agent]) continue;
    let outcome = "open";
    if ((p.agent === "tech" || p.agent === "momentum") && p.t1 && p.stop) {
      for (const b of after) {
        if (b.low <= p.stop) { outcome = "stop"; break; }
        if (b.high >= p.t1) { outcome = "target"; break; }
      }
    }
    res[p.agent].push({ ...p, outcome, change: (after.at(-1).close / p.price - 1) * 100, days: after.length });
  }
  return res;
}

// An analyst whose closed picks (a target or the stop) hit the stop most of the time is let go:
// six closed picks at least, under 40% reaching the first target, and losing on average.
export function verdict(rows) {
  const won = rows.filter((r) => r.outcome === "target").length, lost = rows.filter((r) => r.outcome === "stop").length;
  const done = won + lost;
  const avg = rows.length ? rows.reduce((s, r) => s + r.change, 0) / rows.length : 0;
  const rate = done ? Math.round((won / done) * 100) : null;
  const fire = done >= 6 && rate < 40 && avg < 0;
  return { won, lost, done, open: rows.length - done, rate, avg, fire, line: `${rows.length} توصية · ${rate == null ? "للحين ما تسكّرت" : `نجاح ${rate}% (${won} هدف، ${lost} وقف)`} · متوسط ${pct(avg)}` };
}

export function hrText(res, { fired = [] } = {}) {
  const avg = (a) => (a.length ? a.reduce((s, r) => s + r.change, 0) / a.length : 0);
  const grade = (v) => (v.fire ? "🔴 انفصل" : v.rate != null && v.rate >= 55 && v.avg > 0 ? "⭐ ممتاز" : v.avg >= 0 ? "✅ جيد" : "⚠️ تحت المراقبة");
  const parts = [head("hr")];
  for (const k of ["tech", "momentum"]) {
    const t = res[k] || [];
    if (!t.length) continue;
    const v = verdict(t);
    parts.push(`${AGENTS[k].icon} ${AGENTS[k].name} (${AGENTS[k].ar}): ${v.line}\n   التقييم: ${grade(v)}\n` + t.slice(-6).map((r) => `   • ${r.code} (${r.day}): ${pct(r.change)} ${r.outcome === "target" ? "🎯" : r.outcome === "stop" ? "🛑" : "⏳"}`).join("\n"));
  }
  const i = res.insiders || [];
  if (i.length) parts.push(`${AGENTS.insiders.icon} ${AGENTS.insiders.name} (${AGENTS.insiders.ar}): ${i.length} سهم اشترى فيها المدراء\n   متوسط حركتها من سعر شراء المدير: ${pct(avg(i))} · التقييم: ${avg(i) >= 0 ? "✅ جيد" : "⚠️ تحت المراقبة"}\n` + [...i].sort((a, b) => b.change - a.change).slice(0, 6).map((r) => `   • ${r.code}: ${pct(r.change)}`).join("\n"));
  if (!(res.tech || []).length && !(res.momentum || []).length && !i.length) parts.push("للحين ما في توصيات كافية للتقييم. أول تقييم حقيقي بعد أسبوع شغل.");
  if (fired.length) parts.push(`🚪 قرار الفصل: ${fired.map((k) => `${AGENTS[k].name} (${AGENTS[k].ar})`).join("، ")}. أكثر توصياته ضربت الوقف وخسرت بالمتوسط، فوقفت تقاريره. لو تبي ترجّعه: اكتب «رجع ${AGENTS[fired[0]].name}».`);
  parts.push(`${AGENTS.earn.icon} ${AGENTS.earn.name}، و${AGENTS.risk.icon} ${AGENTS.risk.name}، و${AGENTS.kw.icon} ${AGENTS.kw.name}: شغلهم تقارير ومراجعة، مو توصيات، فما ينقاس بنسبة نجاح.`);
  parts.push("قاعدة الفصل: 6 توصيات مسكّرة أو أكثر، ونجاح أقل من 40%، وخسارة بالمتوسط. التقييم من الأسعار الفعلية، والأداء السابق ما يضمن الجاي.");
  return parts.join("\n\n");
}

async function hr() {
  const since = new Date(Date.now() - 35 * 86400e3).toISOString().slice(0, 10);
  const picks = st.picks.filter((p) => p.day >= since);
  const bars = {};
  for (const c of [...new Set(picks.map((p) => p.code))]) bars[c] = (await getCandles(`US:${c}`, "1D", 40).catch(() => ({ candles: [] }))).candles || [];
  const res = review(picks, bars);
  // the record each analyst shows on its reports, and who is let go
  const fired = [];
  for (const k of ["tech", "momentum"]) {
    if (!res[k].length) continue;
    const v = verdict(res[k]);
    st.record[k] = v.line;
    if (v.fire && st.on[k]) {
      st.on[k] = false;
      st.fired[k] = nyDates().today;
      fired.push(k);
    }
  }
  if (res.insiders.length) st.record.insiders = `${res.insiders.length} سهم · متوسط حركتها ${pct(res.insiders.reduce((a, r) => a + r.change, 0) / res.insiders.length)}`;
  save();
  return hrText(res, { fired });
}
export function rehire(k) {
  if (!AGENTS[k]) return null;
  st.on[k] = true;
  delete st.fired[k];
  save();
  return `👩‍💼 مريم: رجّعت ${AGENTS[k].name} (${AGENTS[k].ar}) للفريق. تقاريره ترجع من بكرة.`;
}

export function introText() {
  return [
    "📢 إعلان توظيف · فريقك الجديد",
    "👩‍💼 مريم، مديرة الموارد البشرية: «اخترت لك 6 موظفين، كل واحد متخصص، وأغلبهم على سوق أمريكا كل يوم. أنا أراقب شغلهم كل أسبوع بالأرقام، واللي توصياته ما تنجح أفصله.»",
    Object.entries(AGENTS).filter(([k]) => k !== "hr").map(([, a]) => `${a.icon} ${a.name} · ${a.ar}\n   ${a.job}\n   ⏰ ${a.when}`).join("\n\n"),
    "كل تقرير يوصلك باسم صاحبه. وتقدر تطلب أي واحد بأي وقت: اكتب اسمه (سالم، خالد، نورة، فهد، عبدالله، مريم).",
    "هذا إضافة على تنبيهاتك وإشاراتك، وما يغيّر منها شي.",
  ].join("\n\n");
}

// مريم starts the team's day: who sends what today, in Kuwait's time
export function kickoffText(ms = Date.now()) {
  const k = parts(ms, "Asia/Kuwait");
  const fri = k.weekday === "Fri", sat = k.weekday === "Sat";
  const list = [
    !fri && !sat ? `${AGENTS.kw.icon} ${AGENTS.kw.name}: 10:30 الصبح` : "",
    `${AGENTS.insiders.icon} ${AGENTS.insiders.name}: 4:30 العصر`,
    `${AGENTS.earn.icon} ${AGENTS.earn.name}: 4:45 العصر (نتائج الصبح قبل الافتتاح)`,
    `${AGENTS.tech.icon} ${AGENTS.tech.name}: 5:05 العصر`,
    `${AGENTS.momentum.icon} ${AGENTS.momentum.name}: 5:15 العصر`,
    "🔔 سالم وسعود: 6:00 المغرب (وين وصلت توصياتهم بعد الافتتاح)",
    "⚡ وأي وقت وقت السوق: لو توصية تأكدت بشراء قوي، أو وصلت الهدف، أو مدير كبير اشترى",
    "🔔 سالم وسعود: 12:05 بالليل (وين سكّرت توصياتهم)",
    `${AGENTS.risk.icon} ${AGENTS.risk.name}: 12:10 بالليل`,
    `${AGENTS.earn.icon} ${AGENTS.earn.name}: 12:45 بالليل`,
    fri ? `${AGENTS.hr.icon} ${AGENTS.hr.name}: تقييم الأسبوع 12:30 بالليل` : "",
  ].filter(Boolean);
  return [`${AGENTS.hr.icon} ${AGENTS.hr.name} · ${AGENTS.hr.ar}`, "🟢 بدينا الشغل من اليوم! الفريق كله على مكتبه، وأول التقارير توصلك اليوم:", list.join("\n"), "من اليوم كل توصية من سالم وسعود وخالد تنسجّل، وكل جمعة أقيّمهم بالأرقام. اللي ينجح يستمر، واللي ما ينجح أفصله.", "تبي أي واحد الحين؟ اكتب اسمه للبوت."].join("\n\n");
}

const myCodes = (market) => [...new Set([...(market === "us" ? usflow.follow() : []), ...trades.list(market).filter((t) => t.mine).map((t) => t.code)])];

export async function run(name, ms = Date.now()) {
  const text = await run0(name, ms);
  // ⚠️ a day of big economic news (the Fed, inflation, jobs): the morning reports say so first
  if (["tech", "momentum", "insiders", "earnpre"].includes(name) && typeof text === "string") {
    const line = econ.todayLine(await econ.on(nyDates(ms).today).catch(() => []));
    if (line) {
      const i = text.indexOf("\n\n");
      return i < 0 ? `${text}\n\n${line}` : `${text.slice(0, i)}\n\n${line}${text.slice(i)}`;
    }
  }
  return text;
}
async function run0(name, ms) {
  if (name === "risk") return riskText(trades.list());
  if (name === "insiders") return insiders(ms);
  if (name === "tech") return tech();
  if (name === "momentum") return momentum();
  if (name === "earn") return earn(ms);
  if (name === "earnpre") return earn(ms, "pre");
  if (name === "open") return follow("open", ms);
  if (name === "close") return follow("close", ms);
  if (name === "kw") return kw();
  if (name === "hr") return [await hr(), lessonsText()].join("\n\n━━━━━━━━━━\n\n");
  if (name === "score") return scorecard(ms);
  if (name === "week") return week(ms);
  if (name === "ad") return hiring.adText(st.bar || 0.6);
  if (name === "hire") return hire();
  if (name === "foreign") return foreign();
  if (name === "avg") return averaging({ force: true });
  if (name === "value") return valueScan(ms);
  if (name === "holders") {
    const n = await watchHolders();
    const probe = await holders.insiders("UBER").then((r) => `مصدر المدراء شغال (${r.length} عملية بأوبر آخر 90 يوم)`).catch((e) => `مصدر المدراء ما رد: ${e.message}`);
    const k = Object.keys(st.holders || {});
    return `${n ? `👁️ وصلتك ${n} تنبيهات جديدة.` : "👁️ ما في جديد: لا شراء ولا بيع من داخل الشركات، ولا صناديق جديدة فوق 5%."}\n(أتابع: ${k.filter((x) => x.startsWith("first|")).map((x) => x.slice(6)).join("، ")} · ${k.filter((x) => x.startsWith("i|")).length} عملية مدراء و${k.filter((x) => x.startsWith("f|")).length} إفصاح صناديق محفوظة · ${probe})`;
  }
  if (name === "hireDaily") return hireDaily();
  if (name === "review") return reviewNow();
  if (name === "econ") {
    const now = (await econ.events("this")).filter((e) => e.at > ms - 3600e3);
    const next = await econ.events("next");
    return [now.length ? econ.weekLines(now).replace("الأسبوع الجاي", "باقي هالأسبوع") : "🏛️ ما في أخبار اقتصادية كبيرة باقي هالأسبوع.", econ.weekLines(next)].filter(Boolean).join("\n\n");
  }
  if (name === "lessons") return lessonsText();
  if (name === "intro") return introText();
  if (name === "kickoff") return kickoffText();
  throw new Error(`ما أعرف الوكيل ${name}`);
}

// ---------- 🌍 hiring foreign analysts: each style examined on the last year of 300 stocks ----------
let uni = { key: "", series: [] };
async function universe(limit = 460) {
  const key = `${nyDates().today}|${limit}`;
  if (uni.key === key && uni.series.length > 100) return uni.series;
  // the list of the 300 biggest: today's, or the last one we had if Nasdaq doesn't answer
  let list;
  try {
    list = (await nasdaqScreener("stocks"))
      .filter((r) => r.price >= 5 && r.marketCap >= 5e9 && /^[A-Z]{1,5}$/.test(r.ticker))
      .sort((a, b) => b.price * b.volume - a.price * a.volume)
      .slice(0, 300)
      .map((r) => r.ticker);
    st.uniList = list;
  } catch (e) {
    if (!st.uniList?.length) throw e;
    list = st.uniList;
  }
  const series = [];
  const q = [...list];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (q.length) {
      const code = q.shift();
      const b = (await getCandles(`US:${code}`, "1D", limit).catch(() => ({ candles: [] }))).candles;
      if (b?.length > 250) series.push(Object.assign(b, { code }));
    }
  }));
  if (series.length < 100) throw new Error("ما وصلتني أسعار كفاية (النت ضعيف)");
  uni = { key, series };
  return series;
}
// every applicant: the known styles and the lab's own
const applicants = () => [...hiring.APPLICANTS, ...(st.lab?.defs || []).map((d) => hiring.variant(d)).filter(Boolean)];
const applicant = (id) => applicants().find((a) => a.id === id);

// the daily interviews, after the lab's new ideas: a word only when someone is born, joins or leaves
async function hireDaily() {
  const before = (st.hired || []).map((h) => h.id).sort().join(",");
  const text = await hire({ lab: true });
  const after = (st.hired || []).map((h) => h.id).sort().join(",");
  return before === after && !st.labBorn?.length ? "" : text;
}
async function hire({ lab = false } = {}) {
  const bar = st.bar || 0.6;
  const series = await universe();
  const mood = await marketMood();
  // 🧪 the lab: 8 new ideas a day
  st.lab = st.lab || { tried: [], defs: [], fails: {} };
  st.labBorn = [];
  if (lab) {
    const L = hiring.lab(series, { mood, bar, seed: nyDates().today, tried: st.lab.tried, used: st.lab.defs.map((d) => d.name) });
    st.lab.tried = [...st.lab.tried, ...L.tried].slice(-2000);
    st.lab.defs.push(...L.born);
    st.labBorn = L.born;
  }
  const prev = new Map((st.hired || []).map((h) => [h.id, h]));
  const before = new Set(prev.keys());
  const results = applicants().map((a) => {
    const iv = hiring.interview(a, series, { mood, bar });
    a._split = iv.split;
    // the real record decides too: 15 picks or more and under 50% won, he goes
    const live = learn.recent(a.id, 20);
    return { a, p: iv.p, r: { ...iv.r, train: iv.train }, live, fired: before.has(a.id) && live.n >= 15 && live.rate < 0.5 };
  });
  // a lab analyst who fails 10 interviews in a row leaves the applicants
  for (const x of results) if (x.a.lab) st.lab.fails[x.a.id] = hiring.passes(x.r, bar) ? 0 : (st.lab.fails[x.a.id] || 0) + 1;
  st.lab.defs = st.lab.defs.filter((d) => (st.lab.fails[d.id] || 0) < 10 || (st.hired || []).some((h) => h.id === d.id));
  st.exams = { at: nyDates().today, bar, stocks: series.length, rows: results.map(({ a, p, r }) => ({ id: a.id, name: a.name, p, n: r.n, rate: r.rate, avgR: r.avgR })) };
  // 👥 who stays: everyone who passed today; a team member who failed today's interview keeps his
  // place (with the settings he was hired with) unless he failed 5 in a row; anyone whose real
  // record fell under 50% goes. And there are always 2 or more: the best by their real record
  // first (their test while they have under 10 real picks).
  st.hireFails = st.hireFails || {};
  const ok = (x) => hiring.passes(x.r, bar) && !x.fired;
  const team = [];
  for (const x of results) {
    if (x.fired) continue;
    if (ok(x)) {
      st.hireFails[x.a.id] = 0;
      team.push({ id: x.a.id, p: x.p, rate: x.r.rate, n: x.r.n, at: prev.get(x.a.id)?.at || st.exams.at });
    } else if (prev.has(x.a.id)) {
      st.hireFails[x.a.id] = (st.hireFails[x.a.id] || 0) + 1;
      if (st.hireFails[x.a.id] < 5) team.push({ ...prev.get(x.a.id), warn: st.hireFails[x.a.id] });
    }
  }
  const real = (x) => (x.live.n >= 10 ? x.live.rate : null);
  const rank = (x) => (x.r.avgR > 0 ? 1 : 0) + (real(x) ?? x.r.rate ?? 0);
  for (const x of [...results].filter((x) => !x.fired && !team.some((h) => h.id === x.a.id)).sort((a, b) => rank(b) - rank(a))) {
    if (team.length >= 2) break;
    team.push({ id: x.a.id, p: x.p, rate: x.r.rate, n: x.r.n, at: st.exams.at, filler: true });
  }
  // ⭐ the core two: the best real records (or tests) on the team
  const byId = Object.fromEntries(results.map((x) => [x.a.id, x]));
  const core = [...team].sort((a, b) => rank(byId[b.id] || { r: {}, live: {} }) - rank(byId[a.id] || { r: {}, live: {} })).slice(0, 2).map((h) => h.id);
  st.hired = team.map((h) => ({ ...h, core: core.includes(h.id) }));
  // 🤖 the FreqAI idea: a model per team member, learned on the first half of the year, kept only if
  // it did better on the second (more wins and more money)
  st.models = {};
  const aiLines = [];
  for (const h of st.hired) {
    const a = applicant(h.id), split = byId[h.id]?.a._split;
    if (!a || !split) continue;
    const day0 = new Date(Date.parse(`${split}T12:00:00Z`) - 86400e3).toISOString().slice(0, 10);
    const opt = { p: h.p, mood, featuresAt: ml.featuresAt };
    const f = ml.fit(hiring.samples(a, series, { ...opt, toDay: day0 }), hiring.samples(a, series, { ...opt, fromDay: split }));
    if (f.model) {
      st.models[h.id] = { ...f.model, thr: f.thr, before: f.before, after: f.after };
      aiLines.push(`🤖 ${a.flag} ${a.name}: نجاحه من ${Math.round(f.before.rate * 100)}% إلى ${Math.round(f.after.rate * 100)}% (${f.after.n} من ${f.before.n} صفقة)`);
    }
  }
  // 🎓 each one reviews his losses and keeps the one rule that would have saved him (if it holds on unseen data)
  const ruleLines = [];
  for (const h of st.hired) {
    const a = applicant(h.id), split = byId[h.id]?.a._split;
    if (!a || !split) continue;
    const day0 = new Date(Date.parse(`${split}T12:00:00Z`) - 86400e3).toISOString().slice(0, 10);
    const rv = hiring.selfReview(a, series, { p: h.p, mood, split, before: day0 });
    if (rv) {
      h.rule = rv.rule;
      ruleLines.push(`🎓 ${a.flag} ${a.name} راجع خسايره وتعلم قاعدة: "${rv.ar}" · نجاحه من ${Math.round(rv.before.rate * 100)}% إلى ${Math.round(rv.after.rate * 100)}% على النص اللي ما شافه`);
    } else delete h.rule;
  }
  save();
  const ruleText = ruleLines.length ? `📚 دروس من الأخطاء:\n${ruleLines.join("\n")}` : "📚 دروس من الأخطاء: ما لقوا قاعدة جديدة تحسن نتايجهم اليوم.";
  const aiText = aiLines.length ? `🤖 المساعد الذكي (فكرة FreqAI): يتعلم من صفقات كل محلل القديمة، ويفلتر الضعيفة. اشتغل مع:\n${aiLines.join("\n")}` : "🤖 المساعد الذكي (فكرة FreqAI): ما حسّن نتايج أي محلل على النص اللي ما شافه، فما شغلته اليوم.";
  const fired = [...before].filter((id) => !st.hired.some((h) => h.id === id)).map((id) => applicant(id)?.name || id);
  save();
  hiredIntoTeam();
  const coreLine = `⭐ الأساسيين (يستمرون معك): ${st.hired.filter((h) => h.core).map((h) => {
    const x = byId[h.id];
    return `${x?.a.flag || ""} ${x?.a.name || h.id}${x?.live.n ? ` (سجله الحقيقي ${x.live.w} من ${x.live.n})` : ""}`;
  }).join("، ")}`;
  const warns = st.hired.filter((h) => h.warn).map((h) => `${byId[h.id]?.a.name || h.id} (${h.warn}/5)`);
  return `${hiring.resultsText(results, bar, { born: st.labBorn, fired })}\n\n${coreLine}\n\n${aiText}\n\n${ruleText}${warns.length ? `\n⚠️ ما نجح بمقابلة اليوم بس باقي بالفريق: ${warns.join("، ")}` : ""}\n\n(${series.length} سهم، آخر سنة)${st.hired.length ? "\n\nالفريق الأجنبي يرسل توصياته كل يوم قبل الافتتاح (5:25 العصر بتوقيت الكويت)، وتنحسب نتايجهم مع الفريق." : ""}`;
}
// the hired ones join the team (their office, their record, the scorecard)
function hiredIntoTeam() {
  for (const k of Object.keys(AGENTS)) if (AGENTS[k].foreign && !(st.hired || []).some((h) => h.id === k)) delete AGENTS[k];
  for (const h of st.hired || []) {
    const a = applicant(h.id);
    if (!a) continue;
    AGENTS[a.id] = { icon: a.flag, name: a.name, ar: `محلل أجنبي · ${a.style}`, when: "قبل الافتتاح (5:25 العصر)", job: a.about, foreign: true };
    if (!(a.id in st.on)) st.on[a.id] = true;
    if (!AG_SCORED.includes(a.id)) AG_SCORED.push(a.id);
  }
}
// 🌍 the foreign analysts' picks today: each hired style on the 300 biggest stocks, with the
// settings he passed his exam with; $1–$200 and Sharia-compliant only; his best five
async function foreign() {
  const hired = (st.hired || []).filter((h) => st.on[h.id] !== false);
  if (!hired.length) return "";
  const us = await import("./uswatch.js");
  const series = await universe();
  const mood = await marketMood();
  const parts = [];
  for (const h of hired) {
    const a = applicant(h.id);
    if (!a) continue;
    const g = guard(a.id);
    if (g) {
      parts.push(`${a.flag} ${a.name} · ${a.style}\n\n${guardText(g)}`);
      continue;
    }
    const found = [];
    let waiting = 0, learned = 0, aiSkipped = 0, ruled = 0;
    for (const b of series) {
      const cl = hiring.closes(b), i = b.length - 1;
      const sx0 = hiring.setupAt(a, b, i, cl, h.p, mood);
      // 🎓 his own lesson from his losses
      const sx = sx0 && h.rule && hiring.FILTERS[h.rule] && !hiring.FILTERS[h.rule].ok(b, i, cl, mood) ? null : sx0;
      if (sx0 && !sx) ruled++;
      if (!sx) {
        if (h.p?.mkt === "up" && hiring.setupAt(a, b, i, cl, { ...h.p, mkt: "any" }, mood)) waiting++;
        continue;
      }
      // 🤖 the model's chance for this setup: under its bar, skipped
      const M = st.models?.[a.id];
      const fx = M ? ml.featuresAt(b, i, mood) : null;
      const prob = M && fx ? ml.predict(M, fx) : null;
      if (prob != null && prob < M.thr) {
        aiSkipped++;
        continue;
      }
      // 🎓 learning from his mistakes: a kind of setup that lost for him (10 cases or more, under 40%) is skipped
      const o = learn.odds(a.id, learn.features(b, i, mood));
      if (o && o.n >= 10 && o.rate < 0.4) {
        learned++;
        continue;
      }
      const code = b.code;
      if (cooled(code)) continue;
      const entry = sx.entry ?? cl[i];
      if (code && us.priceOk(entry)) found.push({ code, ...sx, price: cl[i], chg: (cl[i] / cl[i - 1] - 1) * 100, prob });
    }
    const soon = await earningsSoon(nyDates().today);
    const newsDay = (await econ.on(nyDates().today).catch(() => [])).length > 0;
    const bySeries = Object.fromEntries(series.map((b) => [b.code, b]));
    let vetoed = 0;
    const top = [];
    for (const r of await sharia.keep(found.sort((x, y) => (y.prob ?? 0) - (x.prob ?? 0)).slice(0, 15), (r) => r.code)) {
      if (top.length >= 5) break;
      const d = debate(bySeries[r.code], { entry: r.entry || r.price, t1: r.t1, mood, earnings: soon.has(r.code), news: newsDay });
      if (d.veto) {
        vetoed++;
        continue;
      }
      top.push({ ...r, debate: d });
    }
    const acts = await activities(top.map((r) => r.code));
    for (const r of top) pick(a.id, r.code, { price: r.price, stop: r.stop, t1: r.t1, targets: [r.t1], ...(r.entry ? { entry: r.entry } : {}) });
    const live = learn.recent(a.id, 20);
    parts.push([
      `${h.core ? "⭐ " : ""}${a.flag} ${a.name} · ${a.style}\nتقريرك الخاص${halal()}\n📋 نجح في اختباره ${Math.round(h.rate * 100)}% من ${h.n} توصية${live.n ? `\n🏆 سجله الحقيقي معك: ${live.w} من ${live.n} (${Math.round(live.rate * 100)}%)` : ""}`,
      top.length
        ? top.map((r) => stockBlock(r.code, { act: acts[r.code], price: r.price, chg: r.chg, entry: r.entry, stop: r.stop, targets: [r.t1], note: [r.entry ? "" : "🟢 الدخول: على الافتتاح", r.prob != null ? `🤖 فرصة النجاح حسب المساعد الذكي: ${Math.round(r.prob * 100)}%` : "", debateLine(r.debate)].filter(Boolean).join("\n   ") })).join("\n\n")
        : waiting
          ? `اليوم ${waiting} ${waiting === 1 ? "سهم" : "أسهم"} ينطبق عليها أسلوبي، بس أنا ما أدخل إلا والسوق العام صاعد، والسوق الحين نازل (S&P تحت متوسط 50 يوم). أنتظر.`
          : "اليوم ما في سهم ينطبق عليه أسلوبي. ما أدخل إلا لما تكتمل الشروط.",
      learned ? `🎓 تجاهلت ${learned} من نوع خسرت فيه قبل.` : "",
      aiSkipped ? `🤖 المساعد الذكي شال ${aiSkipped} ${aiSkipped === 1 ? "سهم" : "أسهم"} فرصتها ضعيفة.` : "",
      vetoed ? `🐻 فريق المخاطر رفض ${vetoed} بعد النقاش.` : "",
      ruled ? `📚 تركت ${ruled} بسبب درس تعلمته من خسايري: "${hiring.FILTERS[h.rule].ar}".` : "",
    ].filter(Boolean).join("\n\n"));
  }
  return [...parts, "الهدف والوقف من أسلوب المحلل اللي نجح فيه بالاختبار. تحليل، مو توصية، والقرار لك."].join("\n\n━━━━━━━━━━\n\n");
}

// ---------- 🎓 the learned odds, and the day's scorecard ----------
// a kind of setup that, with 30 or more past cases, reached its first target less than 40% of the time
// a kind of setup that, with 30 or more past cases, reached its first target less than 40% of the
// time, or less than the analyst's own average (base): each analyst keeps raising his own bar
// tight: the analyst is in poor form (learn.tight), so his bar goes up to 50%
export const weak = (o, base = 0, tight = false) => !!o && o.n >= 30 && o.rate < Math.max(tight ? 0.5 : 0.4, base || 0);
// the market's mood by day (SPY over or under its 50-day average), once a day
let mood = { day: null, map: {} };
async function marketMood() {
  const today = nyDates().today;
  if (mood.day === today) return mood.map;
  const b = (await getCandles("US:SPY", "1D", 500).catch(() => ({ candles: [] }))).candles || [];
  mood = { day: b.length > 60 ? today : null, map: learn.regime(b) };
  return mood.map;
}
// the learned odds of a stock's setup today, for an analyst
async function oddsOf(agent, code, mkt) {
  const b = (await getCandles(`US:${code}`, "1D", 260).catch(() => ({ candles: [] }))).candles || [];
  return learn.odds(agent, learn.features(b, b.length - 1, mkt));
}
const baseOf = (agent) => learn.lessons(agent)?.rate || 0;
export const oddsLine = (o) => (o ? `🎓 نجاح هالنوع تاريخيًا: ${Math.round(o.rate * 100)}% (من ${o.n} مرة)` : "");

const AG_SCORED = ["tech", "momentum", "insiders", "earn"];
hiredIntoTeam();
// The day's report: each analyst's picks of the last 5 business days, how many reached the first
// target, hit the stop, did neither, are still running, or never triggered; today's hits; and the
// learned record. rows: from learn.score.
// 📅 today's picks only: how many reached their target today, hit the stop, still running, or never started
// 👩‍💼 مريم's grade for the day: A+ (80% and over of the picks that started), A, B, C, D
export function grade(rate, n) {
  if (rate == null || !n) return "(ما بدت)";
  const g = rate >= 0.8 ? "A+" : rate >= 0.7 ? "A" : rate >= 0.6 ? "B" : rate >= 0.5 ? "C" : "D";
  return `[درجة ${g} · ${Math.round(rate * 100)}%]`;
}
export function todayText(rows, today) {
  const list = rows.filter((r) => r.day === today);
  if (!list.length) return "📅 توصيات اليوم: ما في توصيات جديدة اليوم.";
  const cnt = (l, res) => l.filter((r) => r.res === res).length;
  const ags = [...new Set(list.map((r) => r.agent))].filter((k) => AGENTS[k]);
  const w = cnt(list, "win"), l = cnt(list, "loss"), started = list.filter((r) => r.res !== "none").length;
  return [
    `📅 توصيات اليوم: ${list.length} توصية · ✅ ${w} حققت الهدف · ❌ ${l} ضربت الوقف · ⏳ ${cnt(list, "open") + cnt(list, "flat")} شغالة · ⛔ ${cnt(list, "none")} ما دخلت`,
    started ? `🏆 نجح اليوم: ${w} من ${started} دخلت = ${Math.round((w / started) * 100)}%` : "",
    ags.map((k) => {
      const m = list.filter((r) => r.agent === k);
      const st2 = m.filter((r) => r.res !== "none").length, w2 = m.filter((r) => r.res === "win").length;
      return `${AGENTS[k].icon} ${AGENTS[k].name} ${grade(st2 ? w2 / st2 : null, st2)}: ${m.map((r) => `${r.code} ${{ win: "🎯", loss: "🛑", none: "⛔", open: "⏳", flat: "⏳" }[r.res] || "⏳"}`).join(" · ")}`;
    }).join("\n"),
    "🎯 حقق الهدف · 🛑 ضرب الوقف · ⏳ شغالة · ⛔ ما وصل سعر الدخول",
  ].filter(Boolean).join("\n");
}
export function scoreText(rows, { today, full = false } = {}) {
  const by = Object.fromEntries(AG_SCORED.map((k) => [k, rows.filter((r) => r.agent === k)]));
  const cnt = (list, res) => list.filter((r) => r.res === res).length;
  const lines = [];
  let W = 0, L = 0, F = 0;
  for (const k of AG_SCORED) {
    const list = by[k];
    if (!list.length) continue;
    const w = cnt(list, "win"), l = cnt(list, "loss"), f = cnt(list, "flat"), o = cnt(list, "open"), none = cnt(list, "none");
    W += w; L += l; F += f;
    const done = w + l + f;
    const a = AGENTS[k];
    lines.push(`${a.icon} ${a.name} (${a.ar}): ${list.length} توصية\n   ✅ ${w} حققت الهدف · ❌ ${l} ضربت الوقف · ⚪ ${f} بدون نتيجة · ⏳ ${o} شغالة · ⛔ ${none} ما دخلت${done ? `\n   📈 نسبة النجاح: ${Math.round((w / done) * 100)}% (${w} من ${done})` : ""}`);
  }
  if (!lines.length) return `📊 حصاد اليوم\n\nما في توصيات من الفريق آخر 5 أيام.`;
  const hits = rows.filter((r) => r.at === today && (r.res === "win" || r.res === "loss"));
  const done = W + L + F;
  // with the full report of the day above it, today's line here would only repeat it
  const todayPart = full ? "" : todayText(rows, today);
  const learned = AG_SCORED.map((k) => ({ k, r: learn.record(k) })).filter((x) => x.r.n);
  const back = learn.backRecord("momentum");
  return [
    `📊 حصاد اليوم: نتائج توصيات الفريق`,
    todayPart,
    `📆 آخر 5 أيام عمل:`,
    done ? `🏆 الفريق كله: ${W} نجحت من ${done} انتهت = ${Math.round((W / done) * 100)}%` : "",
    lines.join("\n\n"),
    hits.length ? `🔔 اليوم:\n${hits.map((r) => `${r.res === "win" ? "🎯" : "🛑"} ${r.code} (${AGENTS[r.agent].name}) ${r.res === "win" ? "وصل الهدف الأول" : "ضرب الوقف"}${r.move != null ? ` · الحين ${r.move >= 0 ? "+" : ""}${n2(r.move, 1)}% من الدخول` : ""}`).join("\n")}` : "",
    learned.length || back ? `🎓 اللي تعلمه الفريق:\n${[...learned.map(({ k, r }) => `• ${AGENTS[k].name}: ${Math.round(r.rate * 100)}% من ${r.n} توصية انتهت`), back ? `• سعود اختبر إعداده على سنة كاملة: ${Math.round(back.rate * 100)}% من ${back.n} مرة` : ""].filter(Boolean).join("\n")}\nكل توصية جديدة تنحسب، ونوع الإعداد اللي نجاحه أقل من 40% يتجاهلونه.` : "",
    "النجاح = وصل الهدف الأول قبل الوقف خلال 5 أيام. تحليل، مو ضمان.",
  ].filter(Boolean).join("\n\n");
}

// What each analyst learned: his success rate, the kinds of setups that work best for him, and
// the ones he now leaves out.
// his last 20 resolved picks against his whole record: improving, slipping, or in poor form
export function formLine(k, all, r = learn.recent(k, 20)) {
  if (!(r.n >= 5) || all == null) return "";
  const d = Math.round((r.rate - all) * 100);
  const trend = d >= 5 ? "📈 يتحسن" : d <= -5 ? "📉 تراجع" : "➖ ثابت";
  return `   ${trend}: آخر ${r.n} توصية ${Math.round(r.rate * 100)}%${r.n >= 10 && r.rate < 0.4 ? " · 🔒 رفع شرطه لين يرجع مستواه" : ""}`;
}
export function lessonsText(ls = Object.fromEntries(AG_SCORED.map((k) => [k, learn.lessons(k)]))) {
  const parts = AG_SCORED.filter((k) => ls[k]?.n).map((k) => {
    const L = ls[k], a = AGENTS[k];
    const pct = (x) => `${Math.round(x * 100)}%`;
    return [
      `${a.icon} ${a.name} (${a.ar}): نجاحه ${pct(L.rate)} من ${L.n} توصية`,
      L.best.length ? `   ✅ أحسن شي له: ${L.best.map((b) => `${b.label} (${pct(b.rate)})`).join("، ")}` : "",
      L.worst.length ? `   ❌ يتجنب: ${L.worst.map((b) => `${b.label} (${pct(b.rate)})`).join("، ")}` : "",
      formLine(k, L.rate),
    ].filter(Boolean).join("\n");
  });
  if (!parts.length) return "🎓 الفريق للحين يجمع بيانات. بعد أسبوع توصيات تبين الدروس.";
  return ["🎓 شنو تعلم الفريق", parts.join("\n\n"), "كل محلل يتجاهل نوع الإعداد اللي نجاحه أقل من 40% أو أقل من معدله هو، فالمستوى يرتفع مع كل توصية."].join("\n\n");
}

async function scorecard(ms = Date.now()) {
  const today = nyDates(ms).today;
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - 9 * 86400e3).toISOString().slice(0, 10);
  const picks = st.picks.filter((p) => AG_SCORED.includes(p.agent) && p.day >= from && p.day <= today && p.stop > 0 && p.t1 > 0);
  const bars = {};
  for (const c of [...new Set(picks.map((p) => p.code))]) bars[c] = (await getCandles(`US:${c}`, "1D", 260).catch(() => ({ candles: [] }))).candles || [];
  const todays = picks.filter((p) => p.day === today);
  const quotes = todays.length ? await safeQuotes([...new Set(todays.map((p) => p.code))], "stocks").catch(() => ({})) : {};
  const day = dayText(todays, { quotes, mem: st.live || {}, today });
  return `${day}\n\n━━━━━━━━━━\n\n${scoreText(learn.score(picks, bars, { today, mkt: await marketMood() }), { today, full: true })}`;
}

// ---------- the clock ----------
const NY = "America/New_York";
const parts = (ms, tz) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
// which agents are due at this moment: New York times for the US ones (weekdays), Kuwait's for Kuwait (Sunday–Thursday)
export function due(ms = Date.now(), sent = st.sent) {
  const n = parts(ms, NY);
  const k = parts(ms, "Asia/Kuwait");
  const nyMin = Number(n.hour) * 60 + Number(n.minute);
  const kwMin = Number(k.hour) * 60 + Number(k.minute);
  const nyDay = `${n.year}-${n.month}-${n.day}`;
  const kwDay = `${k.year}-${k.month}-${k.day}`;
  const nyWork = !["Sat", "Sun"].includes(n.weekday);
  const kwWork = !["Fri", "Sat"].includes(k.weekday);
  const win = (min, from, len = 20) => min >= from && min < from + len;
  const out = [];
  if (nyWork && win(nyMin, 8 * 60 + 30) && !sent[`insiders|${nyDay}`]) out.push(["insiders", nyDay]);
  if (nyWork && win(nyMin, 9 * 60 + 5) && !sent[`tech|${nyDay}`]) out.push(["tech", nyDay]);
  if (nyWork && win(nyMin, 9 * 60 + 15) && !sent[`momentum|${nyDay}`]) out.push(["momentum", nyDay]);
  // the foreign analysts' picks (the interviews ran the evening before)
  if (nyWork && st.hired?.length && win(nyMin, 9 * 60 + 25) && !sent[`foreign|${nyDay}`]) out.push(["foreign", nyDay]);
  if (nyWork && win(nyMin, 8 * 60 + 45) && !sent[`earnpre|${nyDay}`]) out.push(["earnpre", nyDay]);
  if (nyWork && win(nyMin, 10 * 60) && !sent[`open|${nyDay}`]) out.push(["open", nyDay]);
  if (nyWork && win(nyMin, 16 * 60 + 5) && !sent[`close|${nyDay}`]) out.push(["close", nyDay]);
  if (nyWork && win(nyMin, 16 * 60 + 10) && !sent[`risk|${nyDay}`]) out.push(["risk", nyDay]);
  if (nyWork && win(nyMin, 16 * 60 + 45, 30) && !sent[`earn|${nyDay}`]) out.push(["earn", nyDay]);
  // the day's scorecard, after the close
  if (nyWork && win(nyMin, 16 * 60 + 20) && !sent[`score|${nyDay}`]) out.push(["score", nyDay]);
  if (kwWork && win(kwMin, 10 * 60 + 30) && !sent[`kw|${kwDay}`]) out.push(["kw", kwDay]);
  // the weekly review: Friday after the US close
  if (n.weekday === "Fri" && win(nyMin, 16 * 60 + 30) && !sent[`hr|${nyDay}`]) out.push(["hr", nyDay]);
  // the coming week's results: Friday after the close
  if (n.weekday === "Fri" && win(nyMin, 16 * 60 + 50, 30) && !sent[`week|${nyDay}`]) out.push(["week", nyDay]);
  // 💎 منصور: Saturday morning (10:00 Kuwait)
  if (n.weekday === "Sat" && win(nyMin, 2 * 60, 60) && !sent[`value|${nyDay}`]) out.push(["value", nyDay]);
  // 🧪 the lab and the daily interviews: after the close, on the day's full prices (a few minutes of sums)
  if (nyWork && win(nyMin, 17 * 60 + 30, 30) && !sent[`hireDaily|${nyDay}`]) out.push(["hireDaily", nyDay]);
  return out;
}

// where a report goes: Kuwait's to the Kuwait chat, فهد's (your positions and profit) to your
// private chat only, the rest to the US one
const marketOf = (name) => (name === "kw" ? "kw" : name === "risk" ? null : "us");
// one report now, to Telegram too
export async function sendNow(name) {
  const text = await run(name);
  keep(name, text);
  if (text && kwwatch.settings().telegram) await kwwatch.sendTelegram(text.length > 3900 ? text.slice(0, 3890) + "…" : text, marketOf(name));
  return text;
}

let timer = null;
async function tick() {
  for (const [name, day] of due()) {
    const owner = { earnpre: "earn", open: "momentum", close: "momentum", foreign: "hr", hireDaily: "hr", score: "hr", week: "earn" }[name] || name;
    if (!st.on[owner] && !(name !== owner && st.on.tech)) continue;
    const key = `${name}|${day}`;
    if ((st.retryAt?.[key] || 0) > Date.now()) continue;
    st.sent[key] = Date.now(); // marked first, so a failing feed doesn't retry every minute
    save();
    let failed = null;
    let text = await run(name).catch((e) => ((failed = e), `${head(owner)}\n\nما قدرت أجهز التقرير اليوم: ${e.message}`));
    // the internet dropped (Nasdaq or Yahoo didn't answer): try again in 5 minutes, 3 times, quietly
    if (failed) {
      st.tries = st.tries || {};
      st.retryAt = st.retryAt || {};
      st.tries[key] = (st.tries[key] || 0) + 1;
      if (st.tries[key] < 4) {
        delete st.sent[key];
        st.retryAt[key] = Date.now() + 5 * 60e3;
        save();
        continue;
      }
      if (name === "hireDaily") text = "";
    }
    keep(name, text);
    if (text && kwwatch.settings().telegram) await kwwatch.sendTelegram(text.length > 3900 ? text.slice(0, 3890) + "…" : text, marketOf(name)).catch(() => {});
    // 📋 the analysts' tables: a new pick joins its analyst's table right after his report
    if (["tech", "momentum", "insiders", "earn", "earnpre", "foreign", "close"].includes(name)) await updateTables().catch(() => {});
  }
  // any time in the session: the picks that confirm (every 5 minutes), and the big insider buys (every 30)
  const n = parts(Date.now(), NY);
  const nyMin = Number(n.hour) * 60 + Number(n.minute);
  const work = !["Sat", "Sun"].includes(n.weekday);
  const tg = (t) => (kwwatch.settings().telegram ? kwwatch.sendTelegram(t.length > 3900 ? t.slice(0, 3890) + "…" : t, "us").catch(() => {}) : null);
  // 🌙 since 6 December 2026 US stocks trade 23 hours on weekdays (Nasdaq and NYSE Arca): before the
  // open from 4:00, after the close to 20:00, and overnight 21:00–4:00 New York (Sunday to Thursday
  // nights). The targets, stops and your trades are watched in all of them: every 5 minutes in the
  // regular session, every 15 outside it (thin trading; the prices move less often).
  const sess = session(n.weekday, nyMin);
  const every = (k, reg, ext) => sess && Date.now() - (st[k] || 0) >= (sess === "regular" ? reg : ext) * 60e3;
  if (every("liveAt", 5, 15) && !(sess === "regular" && nyMin < 9 * 60 + 35)) {
    st.liveAt = Date.now();
    await live(tg).catch(() => {});
    await updateTables().catch(() => {});
  }
  // 👁️ your stocks and the followed ones: a new insider buy or sell, a fund over 5% (hourly, 6:00–20:00 New York)
  if (work && nyMin >= 6 * 60 && nyMin < 20 * 60 && Date.now() - (st.holdAt || 0) >= 60 * 60e3) {
    st.holdAt = Date.now();
    await watchHolders().catch(() => {});
  }
  // 📑 the results of your stocks: the company's filing read the moment it's out (every 20 minutes, 6:00–20:00 New York)
  if (work && nyMin >= 6 * 60 && nyMin < 20 * 60 && Date.now() - (st.revAt || 0) >= 20 * 60e3) {
    st.revAt = Date.now();
    await watchResults().catch(() => {});
  }
  // 🧮 after the close: is it the time to average down on your trade? (private, only when there's a signal)
  if (work && nyMin >= 16 * 60 + 10 && nyMin < 17 * 60 && st.avgDay !== nyDates().today) {
    st.avgDay = nyDates().today;
    const t = await averaging().catch(() => "");
    if (t && kwwatch.settings().telegram) await kwwatch.sendTelegram(t, null).catch(() => {});
  }
  if (every("mineAt", 2, 10)) {
    st.mineAt = Date.now();
    await mineMoves().catch(() => {});
  }
  if (st.on.insiders && work && nyMin >= 8 * 60 && nyMin < 18 * 60 && Date.now() - (st.insAt || 0) >= 30 * 60e3) {
    st.insAt = Date.now();
    await liveInsiders(tg).catch(() => {});
  }
  // 🏛️ Congress buys: once a weekday at 11:00 New York (the free API gives 100 rows a day per
  // address, the latest filings; the House posts them through the day). Retried hourly till it answers.
  const nyDay0 = `${n.year}-${n.month}-${n.day}`;
  if (st.on.insiders && work && nyMin >= 11 * 60 && st.capDay !== nyDay0 && Date.now() - (st.capAt || 0) >= 60 * 60e3) {
    st.capAt = Date.now();
    if (await liveCapitol(tg).then(() => true).catch(() => false)) st.capDay = nyDay0;
    save();
  }
  const old = new Date(Date.now() - 10 * 86400e3).toISOString().slice(0, 10);
  for (const k of Object.keys(st.sent)) if (k.split("|")[1] < old) delete st.sent[k];
  for (const m of [st.tries, st.retryAt]) for (const k of Object.keys(m || {})) if (k.split("|")[1] < old) delete m[k];
  for (const k of Object.keys(st.live || {})) if (k.split("|")[2] < old) delete st.live[k];
}
export function start() {
  clearInterval(timer);
  timer = setInterval(() => tick().catch(() => {}), 60e3);
}
