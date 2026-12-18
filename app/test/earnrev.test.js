import { test } from "node:test";
import assert from "node:assert/strict";
import { parse8K, plain, check, prompt, text } from "../lib/earnrev.js";

const atom = `<feed><entry><category label="form type" scheme="x" term="8-K"/><id>urn:tag:sec.gov,2008:accession-number=0001543151-25-000040</id>
<link rel="alternate" type="text/html" href="https://www.sec.gov/Archives/edgar/data/1543151/000154315125000040/0001543151-25-000040-index.htm"/>
<summary type="html"> &lt;b&gt;Filed:&lt;/b&gt; 2025-11-04 &lt;b&gt;AccNo:&lt;/b&gt; 0001543151-25-000040 &lt;b&gt;Size:&lt;/b&gt; 1 MB&lt;br&gt;Item 2.02: Results of Operations and Financial Condition&lt;br&gt;Item 9.01: Financial Statements and Exhibits</summary>
<title>8-K  - Current report</title><updated>2025-11-04T06:45:12-05:00</updated></entry>
<entry><category term="8-K"/><summary type="html">&lt;b&gt;Filed:&lt;/b&gt; 2025-10-01 &lt;b&gt;AccNo:&lt;/b&gt; 0001543151-25-000030&lt;br&gt;Item 5.02: Departure of Directors</summary><link href="x-index.htm"/><updated>2025-10-01T00:00:00</updated></entry>
<entry><category term="4"/><summary>x</summary><updated>2025-10-01</updated></entry></feed>`;

test("8-K feed: the results filings marked, others kept unmarked, non-8-K dropped", () => {
  const r = parse8K(atom);
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].results, r[0].date, r[0].acc], [true, "2025-11-04", "0001543151-25-000040"]);
  assert.equal(r[1].results, false);
});

test("press release HTML to text keeps table rows", () => {
  const t = plain("<style>x{}</style><p>Revenue grew 20%&nbsp;to $13.5&#160;billion</p><table><tr><td>Gross Bookings</td><td>$49.7</td></tr></table>");
  assert.match(t, /Revenue grew 20% to \$13\.5 billion/);
  assert.match(t, /Gross Bookings \| \$49\.7/);
  assert.doesNotMatch(t, /x\{\}/);
});

test("check: the first look learns, a new filing in the last days is told once", async () => {
  const seen = {};
  const now = Date.parse("2025-11-05T12:00:00Z");
  let fs = [{ acc: "A1", date: "2025-08-06" }];
  const fetchFilings = async () => fs;
  assert.deepEqual(await check(["UBER"], seen, { fetchFilings, now }), {});
  fs = [{ acc: "A2", date: "2025-11-04" }, { acc: "A1", date: "2025-08-06" }];
  const r = await check(["UBER"], seen, { fetchFilings, now });
  assert.equal(r.UBER.f.acc, "A2");
  assert.equal(r.UBER.prev.acc, "A1");
  assert.deepEqual(await check(["UBER"], seen, { fetchFilings, now }), {});
});

test("check: an old filing found late isn't news", async () => {
  const seen = { NVDA: "A0" };
  const r = await check(["NVDA"], seen, { fetchFilings: async () => [{ acc: "A1", date: "2025-08-01" }], now: Date.parse("2025-11-05T12:00:00Z") });
  assert.deepEqual(r, {});
  assert.equal(seen.NVDA, "A1");
});

test("prompt and message carry the comparison, the guidance ask and the source", () => {
  const p = prompt("UBER", "NOW", "PREV", { surprise: "+5%", move: -3.2 });
  assert.match(p, /PREV/);
  assert.match(p, /توقعات الإدارة/);
  assert.match(p, /-3\.2%/);
  const m = text("UBER", { date: "2025-11-04" }, "📊 المبيعات: ...", { price: 56.3, move: -3.2 });
  assert.match(m, /مراجعة نتائج UBER/);
  assert.match(m, /🔴 -3\.2%/);
  assert.match(m, /القرار لك/);
});

test("the filing's exhibits by their type column (a press release not named 99)", async () => {
  const { exhibits } = await import("../lib/earnrev.js");
  const html = `<table class="tableFile"><tr><th>Seq</th></tr><tr><td>1</td><td>8-K</td><td><a href="/Archives/edgar/data/1045810/x/nvda-20261117.htm">nvda-20261117.htm</a></td><td>8-K</td></tr><tr><td>2</td><td>PRESS RELEASE</td><td><a href="/Archives/edgar/data/1045810/x/q3fy27pr.htm">q3fy27pr.htm</a></td><td>EX-99.1</td></tr></table>`;
  const r = exhibits(html);
  assert.deepEqual(r.find((x) => /EX-99/.test(x.type)), { name: "q3fy27pr.htm", type: "EX-99.1" });
});
