// 📑 مراجِعة النتائج (the Earnings Reviewer idea from anthropics/financial-services): for your own and
// followed US stocks, the moment the company files its results (SEC 8-K, Item 2.02 "Results of
// Operations"), نورة reads the press release itself (Exhibit 99), puts it beside the previous
// quarter's, and writes in plain Arabic: sales and profit against last year and against what the
// analysts expected, what the management said about the coming quarter (the guidance), and what
// changed. Once per filing. The first look of a stock only learns which filing is the latest.

const UA = { "user-agent": "AskCharts personal research tool askcharts@example.com", accept: "*/*" };

let ciks = null;
async function cikOf(code, fetchImpl = fetch) {
  if (!ciks) {
    const res = await fetchImpl("https://www.sec.gov/files/company_tickers.json", { headers: UA, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`sec ${res.status}`);
    ciks = Object.fromEntries(Object.values(await res.json()).map((r) => [r.ticker, String(r.cik_str).padStart(10, "0")]));
  }
  return ciks[code] || null;
}

// The 8-K entries of the company's atom feed, the results ones marked (Item 2.02 in the summary).
export function parse8K(xml) {
  return [...String(xml || "").matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
    const g = (t) => m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1]?.trim() || "";
    const sum = g("summary").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    return {
      form: m[1].match(/<category[^>]*term="([^"]+)"/)?.[1] || g("title").split(" - ")[0].trim(),
      date: (sum.match(/Filed:<\/b>\s*(\d{4}-\d{2}-\d{2})/)?.[1] || g("updated")).slice(0, 10),
      results: /Item 2\.02/i.test(sum),
      acc: sum.match(/AccNo:<\/b>\s*([\d-]+)/)?.[1] || g("id").match(/accession-number=([\d-]+)/)?.[1] || "",
      link: m[1].match(/<link[^>]*href="([^"]+)"/)?.[1] || "",
    };
  }).filter((e) => /^8-K/.test(e.form));
}

// The press release's words: HTML to plain text, the tables kept as rows of cells.
export function plain(html) {
  return String(html || "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<\/(p|div|tr|li|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "'").replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"').replace(/&#8212;|&mdash;/g, "—").replace(/&#[\d]+;/g, " ")
    .replace(/[ \t]+/g, " ").replace(/ ?\| ?(\| ?)+/g, " | ").replace(/\n\s*\n+/g, "\n").trim();
}

// The latest results filings (newest first), each { date, acc, link }.
export async function filings(code, { fetchImpl = fetch } = {}) {
  const cik = await cikOf(code, fetchImpl);
  if (!cik) return [];
  const url = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=8-K&dateb=&owner=include&count=40&output=atom`;
  const xml = await get(url, fetchImpl);
  if (xml == null) throw new Error("sec ما رد");
  return parse8K(xml).filter((e) => e.results);
}

// The exhibits of a filing from its index page: [{ name, type }] (the type column says EX-99.1).
export function exhibits(html) {
  return [...String(html || "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((m) => ({ name: m[1].match(/href="[^"]*\/([^"/]+\.html?)"/i)?.[1] || "", type: [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1].replace(/<[^>]+>/g, "").trim()).find((c) => /^EX-|^8-K/i.test(c)) || "" }))
    .filter((r) => r.name && r.type);
}
// two tries: the SEC sometimes answers slowly
async function get(url, fetchImpl, as = "text", ms = 25000) {
  for (let k = 0; k < 2; k++) {
    try {
      const r = await fetchImpl(url, { headers: UA, signal: AbortSignal.timeout(ms) });
      if (r.ok) return as === "json" ? r.json() : r.text();
      if (r.status === 404) return null;
    } catch (e) { if (k) throw e; }
    await new Promise((res) => setTimeout(res, 1500));
  }
  return null;
}
// The press release (Exhibit 99.1) of one filing, as text (at most `max` characters).
export async function release(f, { fetchImpl = fetch, max = 30000 } = {}) {
  const dir = f.link.replace(/\/[^/]*-index\.html?$/, "");
  const ex = exhibits(await get(f.link, fetchImpl).catch(() => ""));
  let name = (ex.find((r) => /^EX-99\.?1?$/i.test(r.type) || /^EX-99\.1/i.test(r.type)) || ex.find((r) => /^EX-99/i.test(r.type)))?.name;
  if (!name) {
    const idx = await get(`${dir}/index.json`, fetchImpl, "json").catch(() => null);
    const names = (idx?.directory?.item || []).map((i) => i.name).filter((n) => /\.html?$/i.test(n) && !/index/i.test(n));
    name = names.find((n) => /ex-?99(?:[._-]?0?1)?\b|ex991|exhibit-?99/i.test(n)) || names.find((n) => /99|pr\.htm|press/i.test(n));
  }
  if (!name) return "";
  return plain(await get(`${dir}/${name}`, fetchImpl, "text", 40000).catch(() => "")).slice(0, max);
}

export const SYSTEM = "أنت نورة، محللة نتائج شركات أمريكية لمستثمر كويتي. تكتبين بالعربي الخليجي البسيط وبدقة، من البيان نفسه بس، بدون تأليف أرقام. رموز الأسهم بالإنجليزي، والباقي عربي. ما تعطين نصيحة شراء أو بيع.";

export function prompt(code, now, prev, { surprise = "", move = null } = {}) {
  return [
    `هذا بيان نتائج ${code} الجديد (من إفصاح هيئة الأوراق المالية):`,
    now,
    prev ? `\n\nوهذا بيان الربع اللي قبله للمقارنة:\n${prev}` : "",
    surprise ? `\n\nمقارنة ربحية السهم بتوقعات المحللين (من ناسداك): ${surprise}` : "",
    move != null ? `\nحركة السهم بعد الإعلان: ${move >= 0 ? "+" : ""}${move.toFixed(1)}%` : "",
    `\n\nاكتبي المراجعة بهالشكل بالضبط، كل بند سطر أو سطرين، بالأرقام من البيان:
📊 المبيعات: الرقم، والتغير عن نفس الربع السنة اللي فاتت
💵 الربح: صافي الربح وربحية السهم، والتغير
🎯 مقابل التوقعات: فاقت أو أقل (إذا الرقم موجود)
🔮 توقعات الإدارة للربع الجاي أو السنة: الأرقام، وهل رفعتها أو نزلتها عن قبل
🔄 شنو تغيّر عن الربع اللي قبله: أهم 2-3 أشياء (تسارع أو تباطؤ، هوامش، ديون، إعادة شراء أسهم، مخاطر جديدة)
⚖️ الخلاصة: إيجابية أو سلبية أو مختلطة، وليش، بجملة وحدة
بدون مقدمة، وبدون ضمانات.`,
  ].filter(Boolean).join("\n");
}

export function text(code, f, review, { price = null, move = null, surprise = "" } = {}) {
  return [
    `📑 نورة · مراجعة نتائج ${code} (${f.date})`,
    price ? `💵 السعر الحين: ${price.toFixed(2)}$${move != null ? ` (${move >= 0 ? "🟢 +" : "🔴 "}${move.toFixed(1)}% من آخر إغلاق)` : ""}` : "",
    surprise ? `🎯 ${surprise}` : "",
    review,
    "المصدر: بيان الشركة الرسمي لهيئة الأوراق المالية الأمريكية (8-K). مراجعة، مو توصية. القرار لك.",
  ].filter(Boolean).join("\n\n");
}

// The new results filings since the last look, per stock: { code: { f, prev } } (f the new filing,
// prev the one before it). seen: { code: acc of the last one told }. The first look only learns.
export async function check(codes, seen = {}, { fetchFilings = filings, now = Date.now() } = {}) {
  const out = {};
  const since = new Date(now - 4 * 86400e3).toISOString().slice(0, 10);
  for (const code of codes) {
    const fs = await fetchFilings(code).catch(() => null);
    if (!fs?.length) continue;
    const first = !(code in seen);
    if (!first && seen[code] !== fs[0].acc && fs[0].date >= since) out[code] = { f: fs[0], prev: fs[1] || null };
    seen[code] = fs[0].acc;
  }
  return out;
}
