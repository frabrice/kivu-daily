import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { docName, driverDraft, LINE, logDocument, matches, ownerDraft, staffDraft } from "./documents.ts";
import { ownerAgreementDoc } from "./contracts/ownerAgreementPdf.ts";
import { contractDoc } from "./contracts/driverContractPdf.ts";
import { staffContractDoc } from "./contracts/staffContractPdf.ts";
// @ts-ignore: a plain script
import { copyOf, FILES, outUrl } from "../../../scripts/build-mr-kivu-contracts.mjs";

const co = { legal_name: "KIVU RIDE Ltd", tin: "1", address: "Kigali", phone: "1", email: "e", website: "w" };
const no = { logo: null, signature: null, stamp: null };
const day = "2026-12-25";
const said = (doc: unknown) => { const out: string[] = []; const walk = (x: any) => { if (typeof x === "string") out.push(x); else if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (["text", "stack", "columns", "content", "table", "body"].includes(k)) walk(v); }; walk((doc as any).content); return out.join(" "); };
const clean = (s: string) => { for (const bad of ["undefined", "null", "NaN", "Invalid"]) assert.ok(!s.includes(bad), `${bad} in: ${s.slice(Math.max(0, s.indexOf(bad) - 80), s.indexOf(bad) + 40)}`); };

test("the contract words are the same as Kivu Daily's", () => {
  for (const f of FILES) assert.equal(readFileSync(outUrl(f), "utf8").replace(/\r\n/g, "\n"), copyOf(f), `${f}: run node scripts/build-mr-kivu-contracts.mjs`);
});

test("270k a week for an owner nobody named: a draft with blanks, in three languages", () => {
  for (const language of ["en", "rw", "fr"]) {
    const d = ownerDraft({ daily_amount: 45000, language }, null, [], co, day);
    assert.equal(d.data.number, "DRAFT"); assert.equal(d.data.draft, true); assert.equal(d.data.owner.full_name, LINE);
    const s = said(ownerAgreementDoc(d.data as never, no)); clean(s);
    assert.match(s, /45,000/); assert.match(s, /270,000/); assert.ok(d.missing.includes("owner's name"));
  }
  assert.match(ownerDraft({}, null, [], co, day).assumed.join(), /guaranteed.*40,000/s);
});

test("a known owner is filled in, and their own amount is used", () => {
  const o = { full_name: "Aline U", national_id: "119", phone: "0788", address: "Remera", bank_name: "BK", account_number: "9", account_name: "Aline", payment_day: "friday", owner_type: "person" };
  const cars = [{ plate_number: "RAH 1 A", make: "Geely", year: 2025, chassis_number: "X", weekly_owner_payout_amount: 270000 }, { plate_number: "RAH 2 B", make: "BYD", year: 2025, chassis_number: "Y", weekly_owner_payout_amount: 240000 }];
  const d = ownerDraft({ start_date: "2027-01-01" }, o, cars, co, day);
  assert.deepEqual(d.missing, []); assert.deepEqual(d.data.cars.map((c: any) => c.daily), [45000, 40000]); assert.equal(d.data.endDate, "2027-12-31");
  assert.equal(ownerDraft({ details: { plate: "rah2b" } }, o, cars, co, day).data.cars.length, 1);
  assert.equal(ownerDraft({ start_date: "2027-02-31" }, o, cars, co, day).data.startDate, null);
});

test("driver and staff drafts: blanks, no broken words", () => {
  for (const language of ["en", "rw", "fr"]) clean(said(contractDoc(driverDraft({ language }, null, co, day).data as never, no)));
  const dr = driverDraft({ daily_amount: 45000 }, { full_name: "Jean M", phone: "0788", model: "solo_car", start_date: "2026-12-01", plate: "RAH 1 A" }, co, day);
  assert.equal(dr.data.rate, 45000); assert.ok(dr.missing.includes("national ID")); assert.ok(!dr.missing.includes("car"));
  assert.equal((contractDoc(dr.data as never, no) as any).watermark.text, "DRAFT");
  const b = staffDraft({}, null, co, day, 28); clean(said(staffContractDoc(b.data as never, no))); assert.ok(b.missing.includes("net salary"));
  assert.equal((staffContractDoc(b.data as never, no) as any).watermark.text, "DRAFT");
  const s = staffDraft({ salary: 400000, position: "Driver manager", start_date: "2027-01-04" }, { full_name: "Eric N" }, co, day, 28);
  assert.match(said(staffContractDoc(s.data as never, no)), /400,000/);
});

test("finding people: names, phones, plates, and never by accident", () => {
  assert.ok(matches("aline", "Uwase Aline")); assert.ok(matches("RAH123A", "x", "RAH 123 A")); assert.ok(matches("+250788123456", "", "0788123456"));
  assert.ok(matches("KR-OWN-2026-0001", "KR-OWN-2026-0001"));
  assert.ok(!matches("a b", "Aline")); assert.ok(!matches("", "Aline")); assert.ok(!matches("123", "0788123456")); assert.ok(!matches("ine", "Aline"));
});

test("file names and the log", () => {
  assert.equal(docName(`Kivu-Ride-Management-Agreement-EN-${LINE}-DRAFT.pdf`), "Kivu-Ride-Management-Agreement-EN-Blank-DRAFT.pdf");
  assert.ok(!JSON.stringify(logDocument({ action: "draft", kind: "owner_agreement", details: { national_id: "1199" }, salary: 5 })).includes("1199"));
});
