// Tests for Mr. Kivu's make_file contract and its role filtering.
// Run: npm run test:mr-kivu   (node --test, no Supabase needed)
import { test } from "node:test";
import assert from "node:assert/strict";
import { DATASETS, fetchRows, fileName, MAKE_FILE_TOOL, MAX_DAYS, planFile, shape, totals, type Db, type Plan } from "./files.ts";

const TODAY = "2026-12-17";
// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;

// A stand-in for the Supabase client: records which tables and functions
// were read and answers with the rows given.
function fakeDb(tables: Record<string, Json[]>, rpcs: Record<string, Json[]> = {}) {
  const reads: string[] = [];
  const db: Db = {
    from(t: string) {
      reads.push(`table:${t}`);
      const q: Json = {};
      for (const m of ["select", "gte", "lte", "order", "limit", "ilike", "eq", "in", "neq", "is"]) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tables[t] ?? [] }).then(ok);
      return q;
    },
    rpc(fn: string) {
      reads.push(`rpc:${fn}`);
      return Promise.resolve({ data: rpcs[fn] ?? [] });
    },
  };
  return { db, reads };
}
const planOf = (input: Json, money: boolean): Plan => {
  const r = planFile(input, money, TODAY);
  assert.ok("plan" in r, `expected a plan, got ${JSON.stringify(r)}`);
  return r.plan;
};
const MONEY_WORDS = /fare|amount|left to pay|pay model|rate|balance|deposit/i;

// ------------------------------------------------------------ the tool contract
test("the tool offers exactly the datasets it can make, and needs dataset and format", () => {
  assert.equal(MAKE_FILE_TOOL.name, "make_file");
  assert.deepEqual(MAKE_FILE_TOOL.input_schema.properties.dataset.enum, DATASETS.map((d) => d.key));
  assert.deepEqual(MAKE_FILE_TOOL.input_schema.required, ["dataset", "format"]);
  assert.deepEqual(MAKE_FILE_TOOL.input_schema.properties.format.enum, ["pdf", "xlsx", ""]);
  assert.equal(MAKE_FILE_TOOL.input_schema.additionalProperties, false);
});

test("every dataset's filters are in the tool's filter schema", () => {
  const known = Object.keys(MAKE_FILE_TOOL.input_schema.properties.filters.properties);
  for (const d of DATASETS) for (const f of d.filters) assert.ok(known.includes(f), `${d.key}: filter ${f} missing from the schema`);
});

test("an unknown dataset is an error, not a guess", () => {
  const r = planFile({ dataset: "salaries", format: "pdf" }, true, TODAY);
  assert.ok("error" in r);
});

// ------------------------------------------------------------ asking before making
test("asks for PDF or Excel when the format is missing", () => {
  const r = planFile({ dataset: "team", format: "" }, true, TODAY);
  assert.ok("ask" in r && /PDF or Excel/.test(r.ask));
});

test("asks for the dates when the data needs a period", () => {
  for (const key of DATASETS.filter((d) => d.period).map((d) => d.key)) {
    const r = planFile({ dataset: key, format: "xlsx" }, true, TODAY);
    assert.ok("ask" in r && /dates/.test(r.ask), key);
  }
});

test("asks for both format and dates in one question", () => {
  const r = planFile({ dataset: "trips" }, true, TODAY);
  assert.ok("ask" in r && /PDF or Excel/.test(r.ask) && /dates/.test(r.ask));
});

test("data without a period needs no dates", () => {
  const p = planOf({ dataset: "drivers", format: "pdf" }, true);
  assert.equal(p.from, null);
  assert.equal(p.to, null);
});

test(`a period longer than ${MAX_DAYS} days is asked about again`, () => {
  const r = planFile({ dataset: "trips", format: "pdf", from: "2026-01-01", to: "2026-12-01" }, true, TODAY);
  assert.ok("ask" in r);
});

test("reversed dates are swapped, and a period is cut at today", () => {
  const p = planOf({ dataset: "trips", format: "pdf", from: "2026-12-31", to: "2026-12-14" }, true);
  assert.equal(p.from, "2026-12-14");
  assert.equal(p.to, TODAY);
});

test("a period wholly in the future is refused", () => {
  const r = planFile({ dataset: "shifts", format: "pdf", from: "2027-01-05", to: "2027-01-06" }, true, TODAY);
  assert.ok("error" in r);
});

test("an unknown column is asked about, with the real list", () => {
  const r = planFile({ dataset: "team", format: "xlsx", columns: ["salary"] }, true, TODAY);
  assert.ok("ask" in r && /email/.test(r.ask));
});

test("filters keep only those the dataset has, cleaned", () => {
  const p = planOf({ dataset: "trips", format: "pdf", from: "2026-12-14", to: "2026-12-17", filters: { driver: "Jean%(x)", company: "CEVR", unpaid_only: true } }, true);
  assert.deepEqual(p.filters, { driver: "Jean x" });
});

// ------------------------------------------------------------ who sees what
test("driver payments and fines are refused for people who can't see driver money", () => {
  for (const key of ["driver_payments", "fines"]) {
    const r = planFile({ dataset: key, format: "pdf", from: "2026-12-14", to: "2026-12-17" }, false, TODAY);
    assert.ok("error" in r && /administrative/.test(r.error), key);
  }
});

test("people who see driver money get them", () => {
  const p = planOf({ dataset: "driver_payments", format: "xlsx", from: "2026-12-14", to: "2026-12-17" }, true);
  assert.ok(p.columns.some((c) => c.key === "amount"));
  assert.deepEqual(p.leftOut, []);
});

test("without driver money, no money column is planned in any dataset", () => {
  for (const d of DATASETS.filter((x) => !x.moneyOnly)) {
    const p = planOf({ dataset: d.key, format: "pdf", from: "2026-12-14", to: "2026-12-17" }, false);
    for (const c of p.columns) assert.ok(!c.money, `${d.key}.${c.key} is money`);
  }
});

test("trips without driver money leave the fare out and say so", () => {
  const p = planOf({ dataset: "trips", format: "pdf", from: "2026-12-14", to: "2026-12-17" }, false);
  assert.ok(!p.columns.some((c) => c.key === "fare"));
  assert.deepEqual(p.leftOut, ["Fare (RWF)"]);
  const withMoney = planOf({ dataset: "trips", format: "pdf", from: "2026-12-14", to: "2026-12-17" }, true);
  assert.ok(withMoney.columns.some((c) => c.key === "fare"));
});

test("asking for a money column by name doesn't get it in", () => {
  const p = planOf({ dataset: "trips", format: "xlsx", from: "2026-12-14", to: "2026-12-17", columns: ["at", "fare", "driver"] }, false);
  assert.deepEqual(p.columns.map((c) => c.key), ["at", "driver"]);
  assert.deepEqual(p.leftOut, ["Fare (RWF)"]);
  const only = planFile({ dataset: "drivers", format: "pdf", columns: ["pay_model"] }, false, TODAY);
  assert.ok("error" in only);
});

test("Insider drivers without driver money come from call_center_our_drivers, never the drivers table", async () => {
  const p = planOf({ dataset: "drivers", format: "pdf" }, false);
  const { db, reads } = fakeDb(
    { drivers: [{ full_name: "Should not be read", model: "one_shift" }] },
    { call_center_our_drivers: [{ name: "Aline Uwase", phone: "0788000000", plate: "RAH 214 C", make: "BYD", model: "e2", started: "2026-03-01", on_hold: false, not_cleared: false }] },
  );
  const got = await fetchRows(p, { db, today: TODAY, money: false });
  assert.deepEqual(reads, ["rpc:call_center_our_drivers"]);
  const cells = shape(p, got.rows);
  assert.equal(cells.length, 1);
  assert.equal(cells[0][0], "Aline Uwase");
  for (const c of p.columns) assert.ok(!MONEY_WORDS.test(c.label), c.label);
});

test("cars without driver money come from call_center_our_drivers too", async () => {
  const p = planOf({ dataset: "cars", format: "xlsx", filters: { plate: "214" } }, false);
  const { db, reads } = fakeDb({}, { call_center_our_drivers: [{ name: "A", phone: "1", plate: "RAH 214 C" }, { name: "B", phone: "2", plate: "RAB 999 A" }] });
  const got = await fetchRows(p, { db, today: TODAY, money: false });
  assert.deepEqual(reads, ["rpc:call_center_our_drivers"]);
  assert.deepEqual(got.rows.map((r) => r.plate), ["RAH 214 C"]);
});

test("a forged plan for money-only data still reads nothing without driver money", async () => {
  const p = planOf({ dataset: "fines", format: "pdf", from: "2026-12-14", to: "2026-12-17" }, true);
  const { db, reads } = fakeDb({ driver_fines: [{ id: "f1", amount: 5000 }] });
  const got = await fetchRows(p, { db, today: TODAY, money: false });
  assert.deepEqual(reads, []);
  assert.equal(got.rows.length, 0);
});

test("only planned columns reach the file, even if a row carries more", async () => {
  const p = planOf({ dataset: "trips", format: "pdf", from: "2026-12-14", to: "2026-12-17" }, false);
  const { db } = fakeDb({ platform_trips: [{ created_at: "2026-12-15T08:00:00Z", status: "completed", pickup_address: "Kimihurura", destination_address: "Nyamirambo", driver_name: "Jean", vehicle_plate: "RAH 214 C", rider_kind: "rider", total_fare: 4321, payment_method: "momo" }] });
  const got = await fetchRows(p, { db, today: TODAY, money: false });
  assert.equal(got.rows[0].fare, 4321); // read (the database allowed it)...
  const cells = shape(p, got.rows);
  assert.equal(cells[0].length, p.columns.length);
  assert.ok(!cells.flat().includes(4321)); // ...but never written to the file
});

// ------------------------------------------------------------ the file
test("driver payments: rows, names and totals for people who see money", async () => {
  const p = planOf({ dataset: "driver_payments", format: "xlsx", from: "2026-12-14", to: "2026-12-17" }, true);
  const { db } = fakeDb({
    driver_deposits: [
      { driver_id: "d1", amount: 30000, paid_date: "2026-12-15", payment_method: "momo", status: "confirmed", covers: "week" },
      { driver_id: "d1", amount: 15000, paid_date: "2026-12-16", payment_method: "bank", bank_name: "BK", status: "pending", covers: "balance" },
    ],
    drivers: [{ id: "d1", full_name: "Jean Mugabo" }],
  });
  const got = await fetchRows(p, { db, today: TODAY, money: true });
  const cells = shape(p, got.rows);
  assert.deepEqual(cells[1], ["2026-12-16", "Jean Mugabo", 15000, "Bank (BK)", "Old balance", "No"]);
  const sums = totals(p, cells);
  assert.equal(sums[p.columns.findIndex((c) => c.key === "amount")], 45000);
  assert.equal(sums[0], null);
});

test("file names are safe and end in the format", () => {
  const p = planOf({ dataset: "trips", format: "xlsx", from: "2026-12-14", to: "2026-12-17", title: "Trips: Jean's week / CEVR" }, true);
  assert.equal(fileName(p), "Trips-Jeans-week-CEVR.xlsx");
  const q = planOf({ dataset: "team", format: "pdf" }, true);
  assert.equal(fileName(q), "Team.pdf");
});
