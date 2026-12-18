// Tests for the brand on Mr. Kivu's files (brand.ts). Run: npm run test:mr-kivu
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BRAND, footerLines, loadBrand } from "./brand.ts";

const db = (row: unknown, fail = false) => ({
  from: () => ({ select: () => ({ limit: () => ({ maybeSingle: () => (fail ? Promise.reject(new Error("down")) : Promise.resolve({ data: row })) }) }) }),
});

test("every footer carries the Call Center, phone, email, address and website", () => {
  const [a, b] = footerLines(DEFAULT_BRAND);
  assert.match(a, /KIVU RIDE Ltd/);
  assert.match(a, /Kigali/);
  for (const s of ["Call Center 6023", "+250", "@kivuride.com", "www.kivuride.com"]) assert.ok(b.includes(s), s);
});

test("the details come from the invoice settings when Administration has set them", async () => {
  const b = await loadBrand(db({ legal_name: "KIVU RIDE Ltd", phone: "+250 700 000 000", email: "hello@kivuride.com", address: "Kigali", website: "" }));
  assert.equal(b.phone, "+250 700 000 000");
  assert.equal(b.email, "hello@kivuride.com");
  assert.equal(b.website, DEFAULT_BRAND.website, "an empty value keeps the default");
  assert.equal(b.callCenter, "6023");
});

test("if the settings can't be read, the document still has the details", async () => {
  assert.deepEqual(await loadBrand(db(null, true)), DEFAULT_BRAND);
  assert.deepEqual(await loadBrand(db(null)), DEFAULT_BRAND);
});
