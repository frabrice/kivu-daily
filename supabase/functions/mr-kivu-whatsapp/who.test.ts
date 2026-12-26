import { test } from "node:test";
import assert from "node:assert/strict";
import { loose, onlyMe, pickDriver, pickOwner, recordKey, whoKey } from "./who.ts";

const ME = "250788000001";
const d = (id: string, full_name: string, phone: string | null, contract_status = "active", stage = "active", phone_alt: string | null = null) => ({ id, full_name, phone, phone_alt, contract_status, stage });

test("a number is recognised however it was typed in our records", () => {
  for (const p of ["0788000001", "0788 000 001", "+250 788 000 001", "250788000001", "788000001", "00250788000001", "0788-000-001"]) assert.equal(pickDriver([d("a", "A", p)], ME).driver?.id, "a", p);
  assert.equal(recordKey(""), ""); assert.equal(pickDriver([d("a", "A", "")], ME).driver, null); assert.equal(pickDriver([d("a", "A", null)], "").driver, null);
  assert.ok(new RegExp(`^${loose("788000001").replace(/%/g, ".*")}$`).test("+250 788 000 001"));
});

test("a foreign number that ends the same is not our driver or owner", () => {
  for (const f of ["14155788000001", "33788000001", "254788000001"]) {
    assert.equal(pickDriver([d("a", "A", "0788000001")], f).driver, null, f);
    assert.equal(pickOwner([{ id: "o", full_name: "O", phone: "0788000001" }], f), null, f);
  }
  assert.equal(whoKey("14155550100"), "14155550100");
  assert.equal(pickOwner([{ id: "o", full_name: "O", phone: "+1 415 555 0100" }], "14155550100")?.id, "o", "an owner abroad still is");
});

test("a former driver, or a number shared by two people, never opens someone's money", () => {
  const now = d("n", "NOW Driver", "0788000001"), old = d("o", "OLD Driver", "0788000001", "ended", "inactive");
  assert.equal(pickDriver([old, now], ME).driver?.id, "n");
  assert.deepEqual(pickDriver([old], ME), { driver: null, former: true });
  assert.equal(pickDriver([now, d("x", "Someone Else", "0788000001")], ME).driver, null, "two people now");
  assert.equal(pickDriver([d("r", "Same Person", "0788000001", "active", "ready"), d("s", "SAME  person", "0788000001")], ME).driver?.id, "s", "one person entered twice");
  assert.equal(pickDriver([now, d("y", "Other", "0788999999", "active", "active", "0788000001")], ME).driver?.id, "n", "own phone before a second phone");
  assert.equal(pickOwner([{ id: "1", full_name: "A", phone: "0788000001" }, { id: "2", full_name: "B", phone: "0788000001" }], ME), null);
  const matches = [{ name: "OLD Driver", phone: "0788000001", contract: "ended" }, { name: "NOW Driver", phone: "0788 000 001", contract: "active" }];
  assert.equal(onlyMe(matches, "NOW Driver", ME)?.name, "NOW Driver");
  assert.equal(onlyMe(matches, "OLD Driver", ME), undefined); assert.equal(onlyMe(matches, undefined, ME), undefined);
});
