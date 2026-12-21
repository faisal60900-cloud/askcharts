// فريق الوكلاء: the risk manager's report, the insider purchases, and the daily clock. Offline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.QT_DATA_DIR ||= mkdtempSync(path.join(os.tmpdir(), "agents-"));
const { riskText, parseOpenInsider, insidersText, due, review, hrText, introText, verdict, momentumRow, momentumText, followText, levelsOf, roleAr, activities, sectorAr, freshLevels, liveEvents, bigInsiderNew, followedPicks, mineMoveEvents } = await import("../lib/agents.js");

test("the risk manager: profit in dollars and dinars, the stop's result, and where to raise it", () => {
  const t = riskText([{ market: "us", code: "UBER", name: "UBER", mine: true, entry: 65.83, stop: 59.5, targets: [72, 75, 80, 88, 100], qty: 493, last: 69.46 }]);
  assert.match(t, /^🛡️ فهد · مدير المخاطر\nتقريرك الخاص/);
  assert.match(t, /🟢 UBER: 69\.46\$ · \+5\.5%/);
  assert.match(t, /الربح: \+1,790\$ ≈ \+549 د\.ك/);
  assert.match(t, /🛑 الوقف 59\.5\$ \(-14\.3%\): لو ضرب، النتيجة -957 د\.ك/);
  assert.match(t, /🎯 الهدف الجاي: 72\$ \(\+3\.7%\)/);
  assert.match(t, /💡 ارفع الوقف لسعر الدخول 65\.83: الصفقة بدون خسارة/);
  assert.doesNotMatch(t, /من صفقاتك/);
});

test("the risk manager: past a target, the stop to the entry; a Kuwaiti position in fils and dinars; concentration", () => {
  const t = riskText([
    { market: "us", code: "UBER", mine: true, entry: 65.83, stop: 59.5, targets: [72, 75], qty: 493, last: 73 },
    { market: "kw", code: "KFH", name: "بيتك", mine: true, entry: 790.9, stop: 700, targets: [820], qty: 1000, last: 754 },
    { market: "us", code: "XYZ", mine: false, entry: 10, stop: 9, targets: [11], last: 10 },
  ]);
  assert.match(t, /💡 ارفع الوقف لسعر الدخول 65\.83: الهدف الأول تحقق/);
  assert.match(t, /🔴 KFH \(بيتك\): 754فلس · -4\.7%\n   الربح: -37 د\.ك/);
  assert.match(t, /حجمها 94% من صفقاتك ⚠️ تركيز عالي/);
  assert.doesNotMatch(t, /XYZ/);
  assert.match(t, /💰 المجموع: \+1,\d{3} د\.ك/);
  assert.match(riskText([]), /ما عندي صفقات مسجلة لك/);
});

const HTML = `<table width="100%" class="tinytable"><thead><tr><th>X</th></tr></thead><tbody>
<tr><td></td><td>2026-11-04 17:02:11</td><td>2026-11-02</td><td><b><a href="/INTC" onmouseover="Tip('<img src=&quot;c.png&quot;>', DELAY, 1)" onmouseout="UnTip()">INTC</a></b></td><td><a>Intel Corp</a></td><td><a>Tan Lip-Bu</a></td><td>CEO</td><td>P - Purchase</td><td>$64.73</td><td>+150,000</td><td>1,460,000</td><td>+11%</td><td>+$9,709,680</td><td></td></tr>
<tr><td></td><td>2026-11-04 16:00:00</td><td>2026-10-30</td><td><a>SIRI</a></td><td>Sirius XM Holdings</td><td>Berkshire Hathaway Inc</td><td>10%</td><td>P - Purchase</td><td>$28.89</td><td>+743,965</td><td>120,000,000</td><td>+1%</td><td>+$21,494,116</td><td></td></tr>
<tr><td></td><td>2026-11-03 16:00:00</td><td>2026-11-01</td><td><a>TINY</a></td><td>Tiny Co</td><td>Someone</td><td>Dir</td><td>P - Purchase</td><td>$2.00</td><td>+10,000</td><td>50,000</td><td>+25%</td><td>+$20,000</td><td></td></tr>
<tr><td></td><td>2026-11-03 16:00:00</td><td>2026-11-01</td><td><a>SELL</a></td><td>Seller Co</td><td>Someone</td><td>CFO</td><td>S - Sale</td><td>$50</td><td>-10,000</td><td>0</td><td>-100%</td><td>-$500,000</td><td></td></tr>
</tbody></table>`;

test("the insider purchases: parsed from OpenInsider, the biggest first, small ones and sales left out", () => {
  const rows = parseOpenInsider(HTML);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { filed: "2026-11-04", date: "2026-11-02", code: "INTC", company: "Intel Corp", who: "Tan Lip-Bu", title: "CEO", type: "P - Purchase", price: 64.73, qty: 150000, own: "+11%", value: 9709680 });
  const t = insidersText(rows, { since: "2026-10-29", mine: ["UBER"] });
  assert.match(t, /• SIRI\n   👔 بيركشاير هاثاواي \(وارن بافيت\) اشترى 743,965 سهم على 28\.89\$ = 21\.5 مليون\$ \(2026-10-30\)/);
  assert.match(t, /• INTC\n   👔 الرئيس التنفيذي اشترى 150,000 سهم/);
  assert.doesNotMatch(t, /Sirius|Intel Corp|Tan Lip-Bu/);
  // with its business and levels, in Arabic
  const t2 = insidersText(rows, { since: "2026-10-29", acts: { SIRI: "راديو بالأقمار الصناعية" }, lv: { SIRI: { price: 29.4, lo: 28.5, hi: 29, stop: 27.6, targets: [30.2, 31, 31.8] } } });
  assert.match(t2, /• SIRI · راديو بالأقمار الصناعية\n(   🕐 وقت التوصية: [^\n]*\n)?   💵 السعر: 29\.4\$\n   🟢 منطقة الشراء: 28\.5\$ – 29\$\n   🎯 الأهداف: 30\.2\$ · 31\$ · 31\.8\$\n   🛑 وقف الخسارة: 27\.6\$\n   (💰 الحجم المقترح: [\d,]+ سهم .*\n   )?👔 بيركشاير/);
  assert.ok(t.indexOf("SIRI") < t.indexOf("INTC"));
  assert.doesNotMatch(t, /TINY|SELL/);
  // the same trade by two related funds, once
  assert.equal((insidersText([...rows, { ...rows[1], who: "Berkshire affiliate" }], { since: "2026-10-29" }).match(/SIRI/g) || []).length, 1);
  assert.match(t, /💼 أسهمك \(UBER\): ما في مدير اشترى فيها آخر أسبوع/);
  // yours first, even a smaller one
  assert.ok(insidersText(rows, { since: "2026-10-29", mine: ["INTC"] }).indexOf("INTC 💼") < insidersText(rows, { since: "2026-10-29", mine: ["INTC"] }).indexOf("SIRI"));
});

test("the clock: each agent once a day at its time, US weekdays and Kuwaiti working days", () => {
  // Friday 6 November 2026, 8:35 in New York (16:35 in Kuwait, a Kuwaiti weekend day)
  const fri = Date.UTC(2026, 10, 6, 13, 35);
  assert.deepEqual(due(fri, {}), [["insiders", "2026-11-06"]]);
  assert.deepEqual(due(fri, { "insiders|2026-11-06": 1 }), []);
  // 9:10 New York: the technical analyst
  assert.deepEqual(due(Date.UTC(2026, 10, 6, 14, 10), {}).map((x) => x[0]), ["tech"]);
  assert.deepEqual(due(Date.UTC(2026, 10, 6, 14, 20), {}).map((x) => x[0]), ["tech", "momentum"]);
  // 16:15 and 16:50 New York: risk, then results
  assert.deepEqual(due(Date.UTC(2026, 10, 6, 21, 15), {}).map((x) => x[0]), ["close", "risk"]);
  // 8:50 New York: نورة on the morning's results; 10:05: the picks after the open
  assert.deepEqual(due(Date.UTC(2026, 10, 6, 13, 50), {}).map((x) => x[0]), ["earnpre"]);
  assert.deepEqual(due(Date.UTC(2026, 10, 6, 15, 5), {}).map((x) => x[0]), ["open"]);
  // (a Friday: the coming week's results too)
  assert.deepEqual(due(Date.UTC(2026, 10, 6, 21, 50), {}).map((x) => x[0]), ["earn", "week"]);
  assert.deepEqual(due(Date.UTC(2026, 10, 5, 21, 50), {}).map((x) => x[0]), ["earn"]);
  // Sunday 8 November, 10:35 in Kuwait: Kuwait's analyst (and nothing American on a Sunday)
  assert.deepEqual(due(Date.UTC(2026, 10, 8, 7, 35), {}), [["kw", "2026-11-08"]]);
  // Friday 10:35 in Kuwait: no Kuwaiti report
  assert.deepEqual(due(Date.UTC(2026, 10, 6, 7, 35), {}), []);
});

test("the HR review: each analyst's picks against the prices after them", () => {
  const bar = (d, high, low, close) => ({ time: Date.parse(`${d}T20:00:00Z`) / 1000, high, low, close });
  const picks = [
    { agent: "tech", code: "AAA", day: "2026-11-02", price: 100, stop: 96, t1: 104 },
    { agent: "tech", code: "BBB", day: "2026-11-02", price: 50, stop: 48, t1: 52 },
    { agent: "tech", code: "CCC", day: "2026-11-05", price: 20, stop: 19, t1: 21 },
    { agent: "insiders", code: "SIRI", day: "2026-11-02", price: 29 },
  ];
  const bars = {
    AAA: [bar("2026-11-02", 101, 99, 100), bar("2026-11-03", 105, 100, 104.5), bar("2026-11-04", 106, 103, 105)],
    BBB: [bar("2026-11-03", 50.5, 47.5, 48)],
    CCC: [bar("2026-11-06", 20.5, 19.5, 20.2)],
    SIRI: [bar("2026-11-03", 30, 29, 30.45)],
  };
  const r = review(picks, bars);
  assert.deepEqual(r.tech.map((x) => [x.code, x.outcome, +x.change.toFixed(1)]), [["AAA", "target", 5], ["BBB", "stop", -4], ["CCC", "open", 1]]);
  const t = hrText(r);
  assert.match(t, /^👩‍💼 مريم · مديرة الموارد البشرية/);
  assert.match(t, /📈 سالم \(المحلل الفني\): 3 توصية · نجاح 50% \(1 هدف، 1 وقف\) · متوسط \+0\.7%\n   التقييم: ✅ جيد/);
  assert.match(t, /🕵️ خالد \(متتبع الكبار\): 1 سهم[^\n]*\n   متوسط حركتها من سعر شراء المدير: \+5\.0%/);
  assert.match(hrText({ tech: [], insiders: [] }), /ما في توصيات كافية للتقييم/);
});

test("the hiring announcement names the team", () => {
  const t = introText();
  for (const n of ["مريم", "سالم", "خالد", "نورة", "فهد", "عبدالله"]) assert.match(t, new RegExp(n));
  assert.match(t, /إضافة على تنبيهاتك/);
});

test("the HR review is due Friday after the US close", () => {
  // (the day's scorecard runs 16:20–16:40 New York, every weekday)
  assert.deepEqual(due(Date.UTC(2026, 10, 6, 21, 35), {}).map((x) => x[0]), ["score", "hr"]);
  assert.deepEqual(due(Date.UTC(2026, 10, 5, 21, 35), {}).map((x) => x[0]), ["score"]);
});

test("HR lets an analyst go: six closed picks, under 40% at the first target, losing on average", () => {
  const mk = (outcome, change) => ({ outcome, change });
  assert.equal(verdict([mk("stop", -4), mk("stop", -4), mk("stop", -4), mk("stop", -4), mk("target", 5), mk("open", 1)]).fire, false); // five closed
  const bad = verdict([mk("stop", -4), mk("stop", -4), mk("stop", -4), mk("stop", -4), mk("stop", -4), mk("target", 5)]);
  assert.equal(bad.fire, true);
  assert.equal(bad.rate, 17);
  const ok = verdict([mk("stop", -4), mk("stop", -4), mk("stop", -4), mk("target", 6), mk("target", 6), mk("target", 6)]);
  assert.equal(ok.fire, false);
  const t = hrText({ tech: [{ code: "A", day: "2026-11-02", outcome: "stop", change: -4 }], momentum: [], insiders: [] }, { fired: ["tech"] });
  assert.match(t, /🚪 قرار الفصل: سالم \(المحلل الفني\)/);
  assert.match(t, /اكتب «رجع سالم»/);
});

test("the momentum analyst: yesterday's breakout on volume, near the high, over the averages", () => {
  // 220 days rising slowly, then a breakout day on three times the volume
  const b = Array.from({ length: 220 }, (_, i) => ({ time: i * 86400, open: 50 + i * 0.1, high: 50.5 + i * 0.1, low: 49.5 + i * 0.1, close: 50 + i * 0.1, volume: 1e6 + (i % 5) * 1e5 }));
  // a pause so RSI isn't overbought
  for (let i = 200; i < 220; i++) Object.assign(b[i], { open: 70, high: 70.5, low: 69.5, close: 70 + (i % 2 ? 0.3 : -0.3) });
  b.push({ time: 221 * 86400, open: 70.2, high: 72, low: 70, close: 71.8, volume: 3.6e6 });
  const r = momentumRow("ABC", b);
  assert.ok(r, "a breakout");
  assert.equal(r.entry, 72.14);
  assert.equal(r.stop, 69.65);
  assert.deepEqual(r.targets, [74.63, 77.12, 79.61]);
  assert.match(momentumText([r], { ABC: "صناعة رقائق" }), /• ABC · صناعة رقائق\n(   🕐 وقت التوصية: [^\n]*\n)?   💵 السعر: 71\.8\$ \(\+[\d.]+%\)\n   🟢 الدخول فوق: 72\.14\$\n   🎯 الأهداف: 74\.63\$ · 77\.12\$ · 79\.61\$\n   🛑 وقف الخسارة: 69\.65\$\n   (💰 الحجم المقترح: [\d,]+ سهم .*\n   )?📊 سيولة [\d.]+ ضعف · شراء 90% · RSI \d+/);
  // no breakout on ordinary volume
  b.at(-1).volume = 1e6;
  assert.equal(momentumRow("ABC", b), null);
  assert.match(momentumText([]), /أحيانًا الأفضل ما تدخل/);
});

test("the follow-up after the open: where each of today's picks stands", () => {
  const picks = [
    { agent: "momentum", code: "AAA", day: "2026-11-06", price: 50, entry: 50, stop: 48, t1: 52 },
    { agent: "momentum", code: "BBB", day: "2026-11-06", price: 20, entry: 20, stop: 19, t1: 21 },
    { agent: "tech", code: "CCC", day: "2026-11-06", price: 78, lo: 74.33, hi: 76, stop: 72.39, t1: 77.94 },
    { agent: "tech", code: "DDD", day: "2026-11-06", price: 50, lo: 49.5, hi: 50.2, stop: 48.9, t1: 50.9 },
    { agent: "tech", code: "EEE", day: "2026-11-06", price: 30, stop: 28, t1: 32 },
  ];
  const t = followText(picks, { AAA: { price: 50.6, changePct: 2.1 }, BBB: { price: 19.7, changePct: -0.4 }, CCC: { price: 75.2, changePct: -3.5 }, DDD: { price: 51, changePct: 1 }, EEE: { price: 27.5, changePct: -5 } }, "open", { AAA: 71 });
  assert.match(t, /^🔔 بعد الافتتاح بنص ساعة · متابعة توصيات اليوم/);
  assert.match(t, /🚀 سعود:\n• AAA: 50\.6\$ \(\+2\.1% اليوم\) · شراء 71%\n   ✅ عدّى نقطة الدخول · 🟢 الدخول 50\$ · الوقف 48\$ · الهدف 52\$/);
  assert.match(t, /• BBB: [^\n]*\n   ⏳ للحين تحت نقطة الدخول/);
  assert.match(t, /📈 سالم:\n• CCC: [^\n]*\n   ✅ داخل منطقة الشراء · 🟢 المنطقة 74\.33–76\$/);
  assert.match(t, /• DDD: [^\n]*\n   🎯 وصل الهدف الأول/);
  assert.match(t, /• EEE: [^\n]*\n   🛑 تحت الوقف/);
  assert.ok(t.indexOf("سعود") < t.indexOf("سالم"));
  assert.equal(followText(picks, {}, "close"), "");
  assert.match(followText(picks, { AAA: { price: 50.6 } }, "close"), /^🔔 بعد الإغلاق/);
});

test("Arabic for every stock: the levels from the scan, the insider's role, the business by the AI once", async () => {
  const text = "📊🇺🇸 قراءة RDNT\nالسعر الآن: 78.01$ (-2.8% اليوم)\n🎯 الشراء من منطقة: 74.33$ – 76$\n🛑 وقف الخسارة الأولي: 72.39$ (-3.7% من الدخول)\n1️⃣ 77.94$ (+3.7%) — 53%\n2️⃣ 80.72$ (+7.39%) — 37%\n3️⃣ 83.5$ (+11.09%) — 27%\n4️⃣ 86$ (+14%) — 20%";
  assert.deepEqual(levelsOf(text), { lo: 74.33, hi: 76, stop: 72.39, targets: [77.94, 80.72, 83.5] });
  assert.equal(roleAr("CEO"), "الرئيس التنفيذي");
  assert.equal(roleAr("Dir, 10%"), "عضو مجلس إدارة");
  assert.equal(roleAr("10%", "Berkshire Hathaway Inc"), "بيركشاير هاثاواي (وارن بافيت)");
  assert.equal(sectorAr("Technology"), "تقنية");
  let calls = 0;
  const fake = async () => (calls++, '{"ZZZQ": "صناعة رقائق الذكاء الاصطناعي", "ZZZR": "made chips"}');
  const a = await activities(["ZZZQ", "ZZZR"], { writeImpl: fake });
  assert.equal(a.ZZZQ, "صناعة رقائق الذكاء الاصطناعي");
  assert.equal(a.ZZZR, ""); // English refused, no sector known offline
  await activities(["ZZZQ"], { writeImpl: fake });
  assert.equal(calls, 1); // kept, not asked again
});

test("levels the price has left are replaced by ones around today's price", () => {
  const L = { lo: 56.48, hi: 62.54, stop: 39.31, targets: [79.71, 99.91, 120.11] };
  const bars = Array.from({ length: 16 }, (_, i) => ({ high: 255 + (i % 2), low: 245, close: 250 }));
  const f = freshLevels(L, 253.56, bars);
  assert.equal(f.fresh, true);
  assert.equal(f.lo, null);
  assert.ok(f.stop < 253.56 && f.stop > 220);
  assert.ok(f.targets[0] > 253.56 && f.targets[0] < f.targets[1]);
  // still inside the setup: kept
  const k = freshLevels({ lo: 74.33, hi: 76, stop: 72.39, targets: [77.94, 80.72, 83.5] }, 76.5, bars);
  assert.equal(k.fresh, false);
  assert.equal(k.lo, 74.33);
  // past the first target: replaced
  assert.equal(freshLevels({ lo: 108.78, hi: 112.89, stop: 102.6, targets: [119.07, 127.31, 135.54] }, 119.44, bars).fresh, true);
});

test("a pick that confirms in the session: a message the moment it does, once; the target and the stop too", () => {
  const picks = [
    { agent: "momentum", code: "AAA", day: "2026-11-06", price: 50, entry: 50, stop: 48, t1: 52 },
    { agent: "tech", code: "CCC", day: "2026-11-06", price: 78, lo: 74.33, hi: 76, stop: 72.39, t1: 77.94 },
    { agent: "tech", code: "EEE", day: "2026-11-06", price: 30, stop: 28, t1: 32 },
  ];
  const mem = {};
  // over the entry but the buying is weak: nothing
  assert.equal(liveEvents(picks, { quotes: { AAA: { price: 50.4 } }, buys: { AAA: 52 }, recent: { AAA: 70 } }, mem).length, 0);
  const ev = liveEvents(picks, { quotes: { AAA: { price: 50.4, changePct: 2 }, CCC: { price: 75 }, EEE: { price: 27.9 } }, buys: { AAA: 66, CCC: 61 }, recent: { AAA: 71, CCC: 64 } }, mem, { AAA: "صناعة رقائق" });
  assert.equal(ev.length, 3);
  assert.match(ev[0], /^🚀 سعود · محلل الزخم\n🟢⚡ إشارة دخول قوية: AAA عدّى نقطة الدخول والشراء قوي \(اليوم 66%، وآخر 15 دقيقة 71%\)/);
  assert.match(ev[0], /• AAA · صناعة رقائق\n   📅 تاريخ التوصية: 2026-11-06\n   💵 السعر: 50\.4\$ \(\+2\.0%\)\n   🟢 الدخول فوق: 50\$\n   🎯 الأهداف: 52\$ · 54\$ · 56\$\n   🛑 وقف الخسارة: 48\$/);
  assert.match(ev[1], /^📈 سالم · المحلل الفني\n🟢⚡ إشارة دخول قوية: CCC داخل منطقة الشراء/);
  assert.match(ev[2], /🛑 EEE نزل تحت وقف الخسارة/);
  // the same again: nothing; the first target later: once
  assert.equal(liveEvents(picks, { quotes: { AAA: { price: 50.5 }, CCC: { price: 75 } }, buys: { AAA: 70, CCC: 70 }, recent: { AAA: 70, CCC: 70 } }, mem).length, 0);
  const t = liveEvents(picks, { quotes: { AAA: { price: 52.1 } } }, mem);
  assert.match(t[0], /🎯 AAA وصل الهدف الأول من توصية اليوم[^\n]*\nالهدف الجاي: 54\$\./);
  // older picks with the first target only: the next ones from the risk distance (52 − 50 = 2)
  assert.match(t[0], /🎯 الأهداف: 52\$ · 54\$ · 56\$/);
});

test("a big purchase by a company's chief, each once", () => {
  const rows = [
    { code: "INTC", date: "2026-11-02", qty: 150000, value: 9.7e6, title: "CEO", who: "Tan" },
    { code: "MGM", date: "2026-10-30", qty: 1.7e6, value: 51.7e6, title: "Dir", who: "Meister" },
    { code: "SIRI", date: "2026-10-30", qty: 924281, value: 26.9e6, title: "10%", who: "Berkshire Hathaway Inc" },
    { code: "SMALL", date: "2026-11-02", qty: 1000, value: 5e5, title: "CEO", who: "X" },
  ];
  const seen = {};
  assert.deepEqual(bigInsiderNew(rows, seen).map((r) => r.code), ["INTC", "SIRI"]);
  assert.deepEqual(bigInsiderNew(rows, seen), []);
});

test("every target of a pick, each once, the stop before any, and back to the entry after one", () => {
  const picks = [{ agent: "momentum", code: "AAA", day: "2026-11-05", price: 50, entry: 50, stop: 48, t1: 52, targets: [52, 54, 56] }];
  const mem = {};
  const at = (price) => liveEvents(picks, { quotes: { AAA: { price } } }, mem, {}, { today: "2026-11-09" });
  // an older pick never gets the opportunity message
  assert.equal(liveEvents(picks, { quotes: { AAA: { price: 50.5 } }, buys: { AAA: 80 }, recent: { AAA: 80 } }, mem, {}, { today: "2026-11-09" }).length, 0);
  let e = at(54.2);
  assert.equal(e.length, 1);
  assert.match(e[0], /🎯 AAA وصل الهدف الثاني من توصية 2026-11-05 \(\+8\.4% من الدخول 50\$\)\. اللي دخل يرفع الوقف للهدف الأول \(52\$\)\.\nالهدف الجاي: 56\$\./);
  assert.match(e[0], /🎯 الأهداف: 52\$ · 54\$ · 56\$/);
  assert.equal(at(53).length, 0); // the first target again: already counted
  assert.match(at(49.9)[0], /↩️ AAA رجع لسعر الدخول بعد ما حقق الهدف الأول/);
  assert.equal(at(47).length, 0); // no stop message after a target
  assert.match(at(56.3)[0], /🎯 AAA حقق كل الأهداف 🎉 \(3\)/);
  assert.equal(at(57).length, 0);
  // a stop before any target: once
  const m2 = {};
  const s = liveEvents([{ ...picks[0], code: "BBB" }], { quotes: { BBB: { price: 47.5 } } }, m2, {}, { today: "2026-11-09" });
  assert.match(s[0], /🛑 BBB نزل تحت وقف الخسارة من توصية 2026-11-05 \(-5% من الدخول 50\$\)/);
  assert.equal(liveEvents([{ ...picks[0], code: "BBB" }], { quotes: { BBB: { price: 47 } } }, m2).length, 0);
});

test("the picks followed: tech, momentum and the insiders with levels, of the last 5 business days, the analyst on", () => {
  const picks = [
    { agent: "tech", code: "A", day: "2026-11-09" },
    { agent: "momentum", code: "B", day: "2026-11-03" },
    { agent: "momentum", code: "C", day: "2026-11-02" },
    { agent: "insiders", code: "D", day: "2026-11-09" },
    { agent: "insiders", code: "F", day: "2026-11-09", stop: 9, t1: 12 },
    { agent: "earn", code: "G", day: "2026-11-09", stop: 90, t1: 110 },
    { agent: "tech", code: "E", day: "2026-11-06" },
  ];
  assert.deepEqual(followedPicks(picks, "2026-11-09", {}).map((p) => p.code), ["A", "B", "F", "G", "E"]);
  assert.deepEqual(followedPicks(picks, "2026-11-09", { tech: false }).map((p) => p.code), ["B", "F", "G"]);
});

test("your own position, privately: every 1% step, with the profit in dollars and dinars", () => {
  const list = [{ code: "UBER", market: "us", mine: true, entry: 65.83, qty: 493, stop: 59.5, targets: [72, 75, 80] }, { code: "X", market: "us", entry: 10 }];
  const mem = {};
  const at = (price, changePct = 1) => mineMoveEvents(list, { UBER: { price, changePct }, X: { price: 20 } }, mem, { day: "2026-11-09", acts: { UBER: "نقل وتوصيل" } });
  assert.equal(at(69.5).length, 0); // the first look learns
  assert.equal(at(70).length, 0); // +0.7%
  const e = at(70.3, 2.5);
  assert.equal(e.length, 1);
  assert.match(e[0], /^👤 خاص لك · 📈 UBER · نقل وتوصيل\n💵 السعر الحين: 70\.3\$ \(\+2\.5% اليوم\) · طلع 1\.2% من آخر رسالة\n🟢 ربحك: \+2,204\$ ≈ \+676 د\.ك/);
  assert.match(e[0], /🎯 الهدف الجاي: 72\$ \(\+2\.4%\) · 🛑 الوقف: 59\.5\$/);
  assert.match(at(69.5, 1.4)[0], /📉 UBER[^\n]*\n[^\n]*نزل 1\.1%/);
  // a new day starts over
  assert.equal(mineMoveEvents(list, { UBER: { price: 75 } }, mem, { day: "2026-11-10" }).length, 0);
});

test("the day's scorecard: each analyst's wins, stops and record, and today's hits", async () => {
  const { scoreText } = await import("../lib/agents.js");
  const t = scoreText([
    { agent: "momentum", code: "AAA", res: "win", at: "2026-11-18", move: 4.2 },
    { agent: "momentum", code: "BBB", res: "loss", at: "2026-11-17" },
    { agent: "tech", code: "CCC", res: "open" },
    { agent: "tech", code: "DDD", res: "none" },
  ], { today: "2026-11-18" });
  assert.match(t, /🏆 الفريق كله: 1 نجحت من 2 انتهت = 50%/);
  assert.match(t, /🚀 سعود \(محلل الزخم\): 2 توصية\n   ✅ 1 حققت الهدف · ❌ 1 ضربت الوقف · ⚪ 0 بدون نتيجة · ⏳ 0 شغالة · ⛔ 0 ما دخلت\n   📈 نسبة النجاح: 50% \(1 من 2\)/);
  assert.match(t, /📈 سالم[^\n]*: 2 توصية\n   ✅ 0[^\n]*⏳ 1 شغالة · ⛔ 1 ما دخلت/);
  assert.match(t, /🔔 اليوم:\n🎯 AAA \(سعود\) وصل الهدف الأول · الحين \+4\.2% من الدخول/);
  assert.doesNotMatch(t, /BBB \(سعود\) ضرب/);
});

test("🎓 the bar: weak kinds left out, higher in poor form; the form line", async () => {
  const { weak, formLine } = await import("../lib/agents.js");
  assert.equal(weak({ rate: 0.45, n: 40 }), false);
  assert.equal(weak({ rate: 0.45, n: 40 }, 0, true), true);
  assert.equal(weak({ rate: 0.45, n: 10 }, 0, true), false); // too few cases to judge
  assert.match(formLine("tech", 0.5, { w: 8, n: 12, rate: 8 / 12 }), /📈 يتحسن: آخر 12 توصية 67%/);
  assert.match(formLine("tech", 0.5, { w: 3, n: 12, rate: 0.25 }), /📉 تراجع.*🔒 رفع شرطه/);
  assert.equal(formLine("tech", 0.5, { w: 1, n: 2, rate: 0.5 }), "");
});

test("📅 today's picks: how many reached the target today", async () => {
  const { todayText } = await import("../lib/agents.js");
  const rows = [
    { agent: "tech", code: "AAA", day: "2026-12-02", res: "win" },
    { agent: "tech", code: "BBB", day: "2026-12-02", res: "loss" },
    { agent: "momentum", code: "CCC", day: "2026-12-02", res: "open" },
    { agent: "momentum", code: "DDD", day: "2026-12-02", res: "none" },
    { agent: "tech", code: "OLD", day: "2026-12-01", res: "win" },
  ];
  const t = todayText(rows, "2026-12-02");
  assert.match(t, /4 توصية · ✅ 1 حققت الهدف · ❌ 1 ضربت الوقف · ⏳ 1 شغالة · ⛔ 1 ما دخلت/);
  assert.match(t, /نجح اليوم: 1 من 3 دخلت = 33%/);
  assert.match(t, /سالم \[درجة C · 50%\]: AAA 🎯 · BBB 🛑/);
  assert.doesNotMatch(t, /OLD/);
  assert.match(todayText([], "2026-12-02"), /ما في توصيات جديدة/);
});

test("📋 an analyst's table: every pick with its targets and where it stands", async () => {
  const { tableText, grade } = await import("../lib/agents.js");
  const picks = [
    { agent: "tech", code: "AAA", day: "2026-12-11", price: 10, entry: 10, stop: 9, t1: 11, targets: [11, 12, 13] },
    { agent: "tech", code: "BBB", day: "2026-12-11", price: 20, entry: 20, stop: 19, t1: 21, targets: [21, 22] },
    { agent: "tech", code: "CCC", day: "2026-12-11", price: 30, entry: 31, stop: 29, t1: 33, targets: [33] },
  ];
  const t = tableText("tech", picks, { quotes: { AAA: { price: 12.2 }, BBB: { price: 18.9 }, CCC: { price: 30.5 } }, today: "2026-12-11", record: { w: 6, n: 10, rate: 0.6 } });
  assert.match(t, /جدول توصيات 📈 سالم/);
  assert.match(t, /سجله الحقيقي: 6 من 10 \(60%\)/);
  assert.match(t, /1\) AAA · 🟢 دخول 10\$ · 🛑 9\$\n   🎯 11\$ ✅ \| 12\$ ✅ \| 13\$ ⏳\n   ✅ حقق الهدف الثاني/);
  assert.match(t, /2\) BBB[\s\S]*🛑 ضرب الوقف/);
  assert.match(t, /3\) CCC[\s\S]*⏳ ما وصل الدخول/);
  assert.equal(grade(0.85, 4), "[درجة A+ · 85%]");
  assert.equal(grade(null, 0), "(ما بدت)");
});

test("🌙 the US sessions since 23-hour trading", async () => {
  const { session } = await import("../lib/agents.js");
  assert.equal(session("Wed", 10 * 60), "regular");
  assert.equal(session("Wed", 5 * 60), "extended"); // before the bell
  assert.equal(session("Wed", 18 * 60), "extended"); // after the bell
  assert.equal(session("Wed", 20 * 60 + 30), null); // the pause
  assert.equal(session("Wed", 23 * 60), "extended"); // overnight
  assert.equal(session("Thu", 2 * 60), "extended");
  assert.equal(session("Sun", 22 * 60), "extended"); // Sunday night opens the week
  assert.equal(session("Sun", 12 * 60), null);
  assert.equal(session("Fri", 21 * 60 + 30), null); // Friday night: closed
  assert.equal(session("Sat", 3 * 60), null);
});

test("🧮 the time to average down: a support, then a confirmed bounce", async () => {
  const { avgSignal, avgPlan, avgText, supportsOf } = await import("../lib/agents.js");
  const day = (i) => Math.floor(Date.UTC(2025, 0, 1) / 1000) + i * 86400;
  const bar = (i, o, h, l, c, v = 1000) => ({ time: day(i), open: o, high: h, low: l, close: c, volume: v });
  // a low at 50 long ago, a rise, then a slide back to it
  const b = [];
  for (let i = 0; i < 40; i++) b.push(bar(i, 60 - i * 0.25, 61 - i * 0.25, 59 - i * 0.25, 60 - i * 0.25));
  b.push(bar(40, 50.5, 51, 50, 50.6));
  for (let i = 41; i < 80; i++) b.push(bar(i, 51 + (i - 41), 52 + (i - 41), 50.5 + (i - 41), 51.5 + (i - 41)));
  for (let i = 80; i < 100; i++) b.push(bar(i, 90 - (i - 80) * 2, 91 - (i - 80) * 2, 88.5 - (i - 80) * 2, 89 - (i - 80) * 2));
  assert.deepEqual(supportsOf(b, 60), [49.25]);
  // the day it bounces off 50: over yesterday's high, on heavy volume
  b.push(bar(100, 50.2, 54, 50.1, 53.5, 2500));
  const g = avgSignal(b);
  assert.equal(g.near, 49.25);
  assert.equal(g.confirm, true);
  const plan = avgPlan({ qty: 493, entry: 65.83 }, 53.5);
  assert.equal(plan[0].kd, 3000);
  assert.ok(plan[2].avg < plan[0].avg && plan[0].avg < 65.83);
  assert.match(avgText({ code: "UBER", qty: 493, entry: 65.83 }, g), /🟢 إشارة تعديل · UBER/);
  // no bounce yet: just at the support
  b[b.length - 1] = bar(100, 50.8, 51, 50.1, 50.3, 900);
  const h = avgSignal(b);
  assert.equal(h.confirm, false);
  assert.match(avgText({ code: "UBER", qty: 493, entry: 65.83 }, h), /🟡 UBER وصل دعم 49.25\$/);
});

test("🐂🐻 the debate: bull and bear points, three bears and it's out", async () => {
  const { debate, debateLine } = await import("../lib/agents.js");
  const day = (i) => Math.floor(Date.UTC(2025, 0, 1) / 1000) + i * 86400;
  // a long rise, an old high at 140 at bar 230, then a pullback
  const b = Array.from({ length: 260 }, (_, i) => {
    const c = i <= 230 ? 100 + i * 0.17 : 139 - (i - 230) * 0.3;
    return { time: day(i), open: c, high: i === 230 ? 140 : c + 0.5, low: c - 0.5, close: c, volume: 1000 };
  });
  const last = new Date(b.at(-1).time * 1000).toISOString().slice(0, 10);
  const up = debate(b, { entry: 130.5, t1: 142, mood: { [last]: "up" } });
  assert.ok(up.bull.includes("السوق العام صاعد"));
  assert.ok(up.bear.some((x) => /قمة قديمة 140\$/.test(x)));
  assert.equal(up.veto, false);
  const bad = debate(b, { entry: 130.5, t1: 142, mood: { [last]: "down" }, earnings: true });
  assert.equal(bad.veto, true);
  assert.match(debateLine(up), /🐂 مع: .*\n   🐻 ضد: /);
});

test("💰 the size and 🛡️ the protections", async () => {
  const { sizeLine, guard, cooled } = await import("../lib/agents.js");
  // 41,000 KD at 3.26 = $133,660; 1% = $1,336.6; a $2 stop → 668 shares, but 20% cap = $26,732 / $50 = 534
  assert.match(sizeLine(50, 48, { capitalKD: 41000, risk: 1 }), /💰 الحجم المقترح: 534 سهم/);
  assert.match(sizeLine(50, 40, { capitalKD: 41000, risk: 1 }), /133 سهم/);
  assert.equal(sizeLine(50, 55), "");
  const now = Date.parse("2026-12-14T15:00:00Z");
  const mem = { "tech|AAA|2026-12-10|stop": 1, "tech|BBB|2026-12-11|stop": 1, "tech|CCC|2026-12-12|stop": 1, "momentum|DDD|2026-12-01|stop": 1 };
  assert.deepEqual(guard("tech", mem, now), { stops: 3, until: "2026-12-15" });
  assert.equal(guard("momentum", mem, now), null);
  assert.equal(cooled("CCC", mem, now), true);
  assert.equal(cooled("DDD", mem, now), false);
});

test("🧹 an odd price outside the session waits for a second look", async () => {
  const { sanity } = await import("../lib/agents.js");
  const mem = {};
  const odd = { UBER: { price: 68.59, changePct: 19.1 } };
  assert.deepEqual(sanity(odd, "extended", mem, 0), {});
  assert.deepEqual(sanity({ UBER: { price: 58.02, changePct: 0.7 } }, "extended", mem, 60e3), { UBER: { price: 58.02, changePct: 0.7 } });
  // a real jump: the same price 5 minutes later
  assert.deepEqual(sanity(odd, "extended", mem, 0), {});
  assert.deepEqual(sanity({ UBER: { price: 68.9, changePct: 19.6 } }, "extended", mem, 5 * 60e3), { UBER: { price: 68.9, changePct: 19.6 } });
  // the regular session: taken as is
  assert.deepEqual(sanity(odd, "regular", {}, 0), odd);
});

test("📑 the full report of the day, and the table's summary", async () => {
  const { dayText, tableText } = await import("../lib/agents.js");
  const picks = [
    { agent: "tech", code: "AAA", day: "2026-12-17", price: 10, entry: 10, stop: 9, t1: 11, targets: [11, 12] },
    { agent: "tech", code: "BBB", day: "2026-12-17", price: 20, entry: 20, stop: 19, t1: 21, targets: [21] },
    { agent: "momentum", code: "CCC", day: "2026-12-17", price: 30, entry: 31, stop: 29, t1: 33, targets: [33] },
  ];
  const quotes = { AAA: { price: 11.5 }, BBB: { price: 18 }, CCC: { price: 30 } };
  const d = dayText(picks, { quotes, today: "2026-12-17" });
  assert.match(d, /🏆 الفريق: 3 توصية · ✅ 1 حققت · 🛑 1 وقف · 🟢 0 شغالة · ⏳ 1 ما دخلت/);
  assert.match(d, /📈 سالم: 2 توصية · ✅ 1 · 🛑 1/);
  assert.match(d, /🥇 أحسن سهم: AAA \(\+15%/);
  assert.match(d, /💰 لو اتبعت كل التوصيات بالحجم المقترح/);
  const t = tableText("tech", picks.slice(0, 2), { quotes, today: "2026-12-17" });
  assert.match(t, /📊 ✅ 1 حققت · 🛑 1 وقف/);
  assert.match(t, /\[درجة C · 50%\]/);
  assert.match(dayText([], { today: "x" }), /ما في توصيات اليوم/);
});

test("🕐 the pick's time in Kuwait, the way it's said", async () => {
  const { clock } = await import("../lib/agents.js");
  assert.equal(clock(Date.parse("2026-12-21T14:15:00Z")), "5:15 العصر");
  assert.equal(clock(Date.parse("2026-12-21T21:05:00Z")), "12:05 بالليل");
  assert.equal(clock(Date.parse("2026-12-21T06:30:00Z")), "9:30 الصبح");
});

test("🟢 the entry signal: once, with the pick's own time, then the strong one, then the target", () => {
  const at = Date.parse("2026-12-18T14:05:00Z");
  const picks = [{ agent: "tech", code: "CDNA", day: "2026-12-18", at, price: 90, lo: 86.67, hi: 89.53, stop: 83.34, t1: 92.86, targets: [92.86, 97.62] }];
  const mem = {};
  const go = (price, buys = {}, recent = {}) => liveEvents(picks, { quotes: { CDNA: { price } }, buys, recent }, mem, {}, { today: "2026-12-18" });
  assert.equal(go(91).length, 0);
  const e = go(88);
  assert.match(e[0], /🟢 إشارة دخول: CDNA دخل منطقة الشراء 86\.67–89\.53\$ الحين/);
  assert.match(e[0], /🕐 وقت التوصية: الجمعة 18\/12 · 5:05 العصر/);
  assert.equal(go(88.5).length, 0);
  assert.match(go(88.5, { CDNA: 70 }, { CDNA: 70 })[0], /🟢⚡ إشارة دخول قوية/);
  assert.match(go(93)[0], /وصل الهدف الأول[\s\S]*🕐 وقت التوصية: الجمعة 18\/12 · 5:05 العصر/);
  // an old pick without a saved time: its date, never the message's time
  const o = liveEvents([{ ...picks[0], at: undefined }], { quotes: { CDNA: { price: 93 } } }, {}, {}, { today: "2026-12-21" });
  assert.match(o[0], /📅 تاريخ التوصية: 2026-12-18/);
  assert.doesNotMatch(o[0], /وقت التوصية/);
});
