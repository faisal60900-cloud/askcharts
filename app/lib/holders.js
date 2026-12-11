// 👁️ Who is buying your stocks: for each of your own and followed US stocks, every hour on
// weekdays, a private word the moment there's something new:
//   👔 a person inside the company bought or sold (SEC Form 4, through openinsider.com),
//   🏦 a fund crossed 5% of the company or changed its 5% stake (SEC Schedule 13D/13G, EDGAR).
// The news and the analysts' rating changes come with the stock's news (lib/uswatch.js).
// No key, no AI. The first look only learns what's already there.

const UA = { "user-agent": "AskCharts personal research tool askcharts@example.com", accept: "*/*" };
const money = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)} مليون$` : `${Math.round(v / 1e3)} ألف$`);

// ---- 👔 insiders: buys and sells of one stock, last 30 days ----
export function parseInsiders(html) {
  const body = String(html || "").match(/<table[^>]*class="tinytable"[^>]*>([\s\S]*?)<\/table>/i)?.[1] || "";
  const strip = (s) => s.replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, "").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const num = (s) => Number(String(s).replace(/[$,+]/g, "")) || 0;
  // the columns by their headers (the one-stock screener and the latest page differ)
  const heads = [...body.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => strip(m[1]).toLowerCase());
  const col = (re, dflt) => {
    const i = heads.findIndex((h) => re.test(h));
    return i >= 0 ? i : dflt;
  };
  const C = { filed: col(/filing/, 1), date: col(/trade\s*date/, 2), code: col(/ticker/, 3), who: col(/insider/, 5), title: col(/^title/, 6), type: col(/trade\s*type/, 7), price: col(/^price/, 8), qty: col(/^qty/, 9), own: col(/own/, 11), value: col(/^value/, 12) };
  return [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => strip(c[1])))
    .filter((c) => c.length > C.value)
    .map((c) => ({ filed: c[C.filed].slice(0, 10), date: c[C.date].slice(0, 10), code: c[C.code], who: c[C.who], title: c[C.title], type: c[C.type], price: num(c[C.price]), qty: Math.abs(num(c[C.qty])), own: c[C.own], value: Math.abs(num(c[C.value])) }))
    .filter((r) => r.code && /^[PS]/.test(r.type));
}
export async function insiders(code) {
  const url = `http://openinsider.com/screener?s=${encodeURIComponent(code)}&fd=90&xp=1&xs=1&cnt=60`;
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`openinsider ${res.status}`);
  return parseInsiders(await res.text());
}

// ---- 🏦 funds over 5%: Schedule 13D/13G filed about the company ----
let ciks = null;
async function cikOf(code) {
  if (!ciks) {
    const res = await fetch("https://www.sec.gov/files/company_tickers.json", { headers: UA, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`sec ${res.status}`);
    ciks = Object.fromEntries(Object.values(await res.json()).map((r) => [r.ticker, String(r.cik_str).padStart(10, "0")]));
  }
  return ciks[code] || null;
}
export function parseAtom(xml) {
  return [...String(xml || "").matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
    const g = (t) => m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1]?.trim() || "";
    const title = g("title").replace(/&amp;/g, "&");
    return {
      form: g("category").match(/term="([^"]+)"/)?.[1] || title.split(" - ")[0],
      title,
      filer: title.split(" - ").slice(1).join(" - ").replace(/\s*\(\d+\)\s*\((Filed by|Subject)\)\s*$/i, "").trim(),
      role: /\(Filed by\)/i.test(title) ? "by" : /\(Subject\)/i.test(title) ? "subject" : "",
      date: g("updated").slice(0, 10),
      link: m[1].match(/<link[^>]*href="([^"]+)"/)?.[1] || "",
    };
  });
}
async function funds(code) {
  const cik = await cikOf(code);
  if (!cik) return [];
  const out = [];
  for (const type of ["SC 13", "SCHEDULE 13"]) {
    const url = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=${encodeURIComponent(type)}&dateb=&owner=include&count=20&output=atom`;
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
    if (res.ok) out.push(...parseAtom(await res.text()));
  }
  // the filings about the company, filed by the fund (not the company's own filings about others)
  return out.filter((e) => /13D|13G/i.test(e.form) && e.role !== "subject");
}

// ---- the words ----
const ROLE = [
  [/chief executive|\bceo\b/i, "الرئيس التنفيذي"], [/chief financial|\bcfo\b/i, "المدير المالي"], [/chief operating|\bcoo\b/i, "المدير التشغيلي"],
  [/\bpres/i, "الرئيس"], [/chief legal|\bclo\b|general counsel/i, "المدير القانوني"], [/chief accounting|\bcao\b/i, "مدير المحاسبة"],
  [/\bdir\b|director/i, "عضو مجلس الإدارة"], [/10%/, "مالك كبير (10% وفوق)"], [/\bcto\b|chief tech/i, "المدير التقني"],
];
const roleAr = (t) => ROLE.find(([re]) => re.test(t || ""))?.[1] || "مسؤول بالشركة";
export function insiderLine(r) {
  const buy = /^P/.test(r.type);
  return `${buy ? "🟢" : "🔴"} ${roleAr(r.title)} (${r.who}) ${buy ? "اشترى" : "باع"} ${r.qty.toLocaleString("en-US")} سهم على ${r.price.toFixed(2)}$ = ${money(r.value)} · ${r.date}${buy ? "" : /10b5-1|plan/i.test(r.type) ? " (بيع مجدول مسبقًا)" : ""}`;
}
export function fundLine(e) {
  const amend = /\/A/i.test(e.form);
  const active = /13D/i.test(e.form);
  return `🏦 ${e.filer}: ${amend ? "غيّر حصته (فوق 5%)" : "دخل بحصة 5% وفوق"} · ${active ? "13D (مستثمر نشط، ممكن يتدخل بإدارة الشركة)" : "13G (مستثمر عادي)"} · ${e.date}`;
}

// The new ones since the last look, per stock: { code: { ins: [...], funds: [...] } }. seen: the
// keys already told. The first look of a stock only learns (nothing is sent for it).
export async function check(codes, seen = {}, { fetchIns = insiders, fetchFunds = funds, now = Date.now() } = {}) {
  const out = {};
  for (const code of codes) {
    const first = !seen[`first|${code}`];
    const ins = await fetchIns(code).catch(() => []);
    const fs = await fetchFunds(code).catch(() => []);
    const newIns = ins.filter((r) => !seen[`i|${code}|${r.date}|${r.who}|${r.type}|${r.qty}`] && (seen[`i|${code}|${r.date}|${r.who}|${r.type}|${r.qty}`] = r.filed || r.date));
    const newFunds = fs.filter((e) => !seen[`f|${code}|${e.link || e.title}`] && (seen[`f|${code}|${e.link || e.title}`] = e.date));
    seen[`first|${code}`] = 1;
    // only the recent ones are news: an insider trade filed in the last week, a fund filing in the last two
    const ago = (d) => new Date(now - d * 86400e3).toISOString().slice(0, 10);
    const ins2 = newIns.filter((r) => (r.filed || r.date) >= ago(7)), fs2 = newFunds.filter((e) => e.date >= ago(14));
    if (!first && (ins2.length || fs2.length)) out[code] = { ins: ins2, funds: fs2 };
  }
  return out;
}
export function text(code, { ins = [], funds: fs = [] }, { price = null } = {}) {
  return [
    `👁️ جديد في ${code}: مين يشتري ومين يبيع`,
    price ? `💵 السعر الحين: ${price.toFixed(2)}$` : "",
    ins.length ? `👔 من داخل الشركة:\n${ins.map(insiderLine).join("\n")}` : "",
    fs.length ? `🏦 الصناديق الكبيرة:\n${fs.map(fundLine).join("\n")}` : "",
    "المصدر: إفصاحات هيئة الأوراق المالية الأمريكية (Form 4 و13D/13G).",
  ].filter(Boolean).join("\n\n");
}
