import { test } from "node:test";
import assert from "node:assert/strict";
const h = await import("../lib/holders.js");

const row = (d, who, title, type, price, qty, val) => `<tr><td>X</td><td>${d} 08:00:00</td><td>${d}</td><td><a>UBER</a></td><td>Uber</td><td>${who}</td><td>${title}</td><td>${type}</td><td>$${price}</td><td>${qty}</td><td>1</td><td>+5%</td><td>${val}</td></tr>`;
const html = `<table class="tinytable"><tr><th>h</th></tr>${row("2026-12-10", "Khosrowshahi Dara", "CEO", "P - Purchase", "60.50", "+50,000", "+$3,025,000")}${row("2026-12-09", "West Tony", "CLO", "S - Sale", "61.00", "-10,000", "-$610,000")}${row("2026-12-08", "Fund X", "10%", "G - Gift", "0", "1", "0")}</table>`;

test("👔 insiders of one stock: buys and sells, in Arabic", () => {
  const rows = h.parseInsiders(html);
  assert.equal(rows.length, 2);
  assert.match(h.insiderLine(rows[0]), /🟢 الرئيس التنفيذي \(Khosrowshahi Dara\) اشترى 50,000 سهم على 60.50\$ = 3.0 مليون\$/);
  assert.match(h.insiderLine(rows[1]), /🔴 المدير القانوني \(West Tony\) باع 10,000 سهم/);
});

test("🏦 funds over 5%: the EDGAR feed", () => {
  const xml = `<feed><entry><title>SC 13G/A - VANGUARD GROUP INC (0000102909) (Filed by)</title><updated>2026-12-09T10:00:00-05:00</updated><category term="SC 13G/A"/><link href="https://sec.gov/a"/></entry><entry><title>SCHEDULE 13D - PERSHING SQUARE (0001336528) (Filed by)</title><updated>2026-12-10T10:00:00-05:00</updated><category term="SCHEDULE 13D"/><link href="https://sec.gov/b"/></entry></feed>`;
  const e = h.parseAtom(xml);
  assert.equal(e[0].filer, "VANGUARD GROUP INC");
  assert.match(h.fundLine(e[0]), /غيّر حصته.*13G/);
  assert.match(h.fundLine(e[1]), /PERSHING SQUARE: دخل بحصة 5% وفوق · 13D/);
});

test("only what's new, and the first look only learns", async () => {
  const seen = {};
  const rows = h.parseInsiders(html);
  let ins = rows.slice(1);
  const f = { fetchIns: async () => ins, fetchFunds: async () => [], now: Date.parse("2026-12-11T12:00:00Z") };
  assert.deepEqual(await h.check(["UBER"], seen, f), {});
  ins = rows;
  const out = await h.check(["UBER"], seen, f);
  assert.equal(out.UBER.ins.length, 1);
  assert.equal(out.UBER.ins[0].who, "Khosrowshahi Dara");
  assert.deepEqual(await h.check(["UBER"], seen, f), {});
  assert.match(h.text("UBER", out.UBER, { price: 60.5 }), /👁️ جديد في UBER[\s\S]*اشترى/);
});

test("👔 a Form 4 from EDGAR: the buys and sells", () => {
  const xml = `<ownershipDocument><issuer><issuerTradingSymbol>uber</issuerTradingSymbol></issuer><reportingOwner><reportingOwnerId><rptOwnerName>Khosrowshahi Dara</rptOwnerName></reportingOwnerId><reportingOwnerRelationship><isDirector>1</isDirector><officerTitle>CEO</officerTitle></reportingOwnerRelationship></reportingOwner><nonDerivativeTable><nonDerivativeTransaction><transactionDate><value>2026-12-10</value></transactionDate><transactionCoding><transactionCode>P</transactionCode></transactionCoding><transactionAmounts><transactionShares><value>50000</value></transactionShares><transactionPricePerShare><value>60.5</value></transactionPricePerShare></transactionAmounts></nonDerivativeTransaction><nonDerivativeTransaction><transactionDate><value>2026-12-10</value></transactionDate><transactionCoding><transactionCode>M</transactionCode></transactionCoding><transactionAmounts><transactionShares><value>100</value></transactionShares><transactionPricePerShare><value>0</value></transactionPricePerShare></transactionAmounts></nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>`;
  const r = h.parseForm4(xml, "2026-12-11");
  assert.equal(r.length, 1);
  assert.equal(r[0].code, "UBER");
  assert.equal(r[0].value, 3025000);
  assert.match(h.insiderLine(r[0]), /🟢 الرئيس التنفيذي \(Khosrowshahi Dara\) اشترى 50,000 سهم على 60.50\$/);
});
