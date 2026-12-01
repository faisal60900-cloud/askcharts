// 📅 The big US economic news of the week (ForexFactory's free weekly calendar): the Fed's rate
// decision and minutes, inflation (CPI, PCE, PPI), jobs (payrolls, unemployment), GDP and retail
// sales. On those days stocks can swing hard both ways, so the analysts warn and pick fewer.
// No key, no AI. Cached for 6 hours; any failure gives an empty list (the reports go on without it).

const URLS = {
  this: "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
  next: "https://nfs.faireconomy.media/ff_calendar_nextweek.json",
};
const cache = {};

// the event's name in Arabic (the important ones), or null for the ones we don't flag
const NAMES = [
  [/FOMC Statement|Federal Funds Rate/i, "قرار الفايدة من الفيدرالي"],
  [/FOMC Press Conference/i, "مؤتمر رئيس الفيدرالي"],
  [/FOMC Meeting Minutes/i, "محضر اجتماع الفيدرالي"],
  [/Fed Chair .*Speaks|Fed Chair .*Testifies/i, "كلمة رئيس الفيدرالي"],
  [/^(Core )?CPI/i, "التضخم (CPI)"],
  [/Core PCE/i, "تضخم الإنفاق (PCE)"],
  [/^Core PPI|^PPI/i, "أسعار المنتجين (PPI)"],
  [/Non-Farm Employment Change/i, "الوظائف الشهرية (NFP)"],
  [/Unemployment Rate/i, "نسبة البطالة"],
  [/Average Hourly Earnings/i, "الأجور"],
  [/GDP/i, "النمو الاقتصادي (GDP)"],
  [/Retail Sales/i, "مبيعات التجزئة"],
  [/ISM (Manufacturing|Services) PMI/i, "مؤشر النشاط (ISM)"],
  [/JOLTS/i, "الوظائف الشاغرة"],
];
export const nameAr = (title) => NAMES.find(([re]) => re.test(title || ""))?.[1] || null;

// ForexFactory rows → the US high-impact ones we flag, one per name and hour.
// [{ title, ar, at (ms), day (New York date) }]
export function parse(rows) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r.country === "USD" && r.impact === "High" && nameAr(r.title))
    .map((r) => {
      const at = Date.parse(r.date);
      return { title: r.title, ar: nameAr(r.title), at, day: nyDay(at) };
    })
    .filter((e) => Number.isFinite(e.at) && !seen.has(`${e.ar}|${e.at}`) && seen.add(`${e.ar}|${e.at}`))
    .sort((a, b) => a.at - b.at);
}

const nyDay = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const kwTime = (ms) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuwait", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
const kwDay = (ms) => ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"][new Date(new Date(ms).toLocaleString("en-US", { timeZone: "Asia/Kuwait" })).getDay()];

export async function events(which = "this", { fetchImpl = fetch, now = Date.now() } = {}) {
  const c = cache[which];
  if (c && now - c.at < 6 * 3600e3) return c.list;
  try {
    const res = await fetchImpl(URLS[which], { headers: { "user-agent": "Mozilla/5.0 AskCharts" }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(String(res.status));
    const list = parse(await res.json());
    cache[which] = { at: now, list };
    return list;
  } catch {
    return c?.list || [];
  }
}

// the big news on a New York date
export async function on(day, opts) {
  return (await events("this", opts)).filter((e) => e.day === day);
}

// "⚠️ اليوم: قرار الفايدة من الفيدرالي (الساعة 22:00 بتوقيت الكويت)…"
export function todayLine(list) {
  if (!list?.length) return "";
  return `⚠️ اليوم أخبار اقتصادية كبيرة: ${list.map((e) => `${e.ar} (${kwTime(e.at)} بتوقيت الكويت)`).join("، ")}. السوق ممكن يتحرك بقوة للجهتين، فقللت التوصيات. الأسلم تنتظر لين يطلع الخبر.`;
}

// the week's list, for the Friday preview
export function weekLines(list) {
  if (!list?.length) return "";
  // the ones at the same moment on one line (the jobs report comes with the unemployment rate and wages)
  const at = [...new Set(list.map((e) => e.at))];
  const lines = at.map((t) => `• ${kwDay(t)} ${kwTime(t)}: ${list.filter((e) => e.at === t).map((e) => e.ar).join(" + ")}`);
  return `🏛️ أخبار اقتصادية كبيرة الأسبوع الجاي:\n${lines.join("\n")}\nأيام هالأخبار السوق يتحرك بقوة، خل بالك من الوقف.`;
}
