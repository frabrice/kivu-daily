import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { chunks, forWhatsApp, incoming, linkCode, sessionIdOf, signatureOk, bookingMode } from "./wa.ts";

test("signature: Meta's sha256 HMAC is accepted, anything else refused", async () => {
  const raw = '{"entry":[]}';
  const good = "sha256=" + createHmac("sha256", "s3cret").update(raw).digest("hex");
  assert.equal(await signatureOk(raw, good, "s3cret"), true);
  assert.equal(await signatureOk(raw, good, "other"), false);
  assert.equal(await signatureOk(raw + " ", good, "s3cret"), false);
  assert.equal(await signatureOk(raw, null, "s3cret"), false);
  assert.equal(await signatureOk(raw, "sha256=abc", "s3cret"), false);
});

test("incoming: text, photo, PDF, buttons; statuses ignored", () => {
  const msgs = incoming({ entry: [{ changes: [{ value: {
    contacts: [{ wa_id: "250788123456", profile: { name: "Aline" } }],
    messages: [
      { id: "m1", from: "250788123456", type: "text", text: { body: "Hi" } },
      { id: "m2", from: "250788123456", type: "image", image: { id: "img1", mime_type: "image/jpeg", caption: "ID card" } },
      { id: "m3", from: "250788123456", type: "document", document: { id: "d1", mime_type: "application/pdf" } },
      { id: "m4", from: "250788123456", type: "interactive", interactive: { button_reply: { title: "Yes" } } },
      { id: "m5", from: "250788123456", type: "audio", audio: { id: "a1" } },
    ],
  } }, { value: { statuses: [{ id: "x" }] } }] }] });
  assert.equal(msgs.length, 5);
  assert.deepEqual(msgs[0], { id: "m1", from: "250788123456", name: "Aline", type: "text", text: "Hi" });
  assert.equal(msgs[1].mediaId, "img1");
  assert.equal(msgs[1].caption, "ID card");
  assert.equal(msgs[2].mime, "application/pdf");
  assert.equal(msgs[3].text, "Yes");
  assert.equal(msgs[4].type, "audio");
  assert.deepEqual(incoming({}), []);
});

test("link codes", () => {
  assert.equal(linkCode("LINK 123456"), "123456");
  assert.equal(linkCode("link 123 456"), "123456");
  assert.equal(linkCode("Link:123456 "), "123456");
  assert.equal(linkCode("LINK 12345"), null);
  assert.equal(linkCode("please link 123456 now"), null);
  assert.equal(linkCode(undefined), null);
});

test("answers become WhatsApp text: full links, bold, bullets, files out, forms counted", () => {
  const file = encodeURIComponent(JSON.stringify({ kind: "file", url: "https://x.supabase.co/f.pdf", name: "Payments.pdf" }));
  const form = encodeURIComponent(JSON.stringify({ kind: "driver" }));
  const out = forWhatsApp(`## Done\n**Jean** owes 4,200 RWF. See [This week](/recovery) or [Site](https://kivuride.com).\n- one\n* two\n[[mk-card:${file}]]\n\n\n[[mk-card:${form}]]`, "https://kivu-daily.vercel.app/");
  assert.equal(out.text, "*Done*\n*Jean* owes 4,200 RWF. See This week (https://kivu-daily.vercel.app/recovery) or Site (https://kivuride.com).\n• one\n• two");
  assert.deepEqual(out.files, [{ url: "https://x.supabase.co/f.pdf", name: "Payments.pdf" }]);
  assert.equal(out.forms, 1);
});

test("long answers are split under WhatsApp's limit", () => {
  const para = "a".repeat(3000);
  const parts = chunks(`${para}\n\n${para}\n\nshort`);
  assert.equal(parts.length, 2);
  assert.ok(parts.every((p) => p.length <= 3800));
  assert.equal(chunks("x".repeat(9000)).length, 3);
  assert.deepEqual(chunks("hi"), ["hi"]);
});

test("session id is read from the access token", () => {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  assert.equal(sessionIdOf(`${b64({ alg: "HS256" })}.${b64({ sub: "u", session_id: "abc-123" })}.sig`), "abc-123");
  assert.equal(sessionIdOf("nonsense"), null);
});

test("guests get a cheeky hello that points to the Call Center", async () => {
  const { GUEST_HELLOS, guestHello, guestPointer } = await import("./wa.ts");
  for (const h of GUEST_HELLOS) { assert.match(h, /6023/); assert.match(h, /0799 526 948/); assert.doesNotMatch(h, /reply (right )?here|answer you right here/); assert.match(h, /clearance|locked/); assert.ok(h.includes("\n\n")); }
  assert.match(guestPointer, /0799 526 948.*6023/);
  assert.equal(guestHello(-7), GUEST_HELLOS[1]);
});

test("real rides: only the chosen numbers, until booking is open to everyone", () => {
  const t = "250788000001,250788000002", l = "250788000002, +250 788000003".replace("+250 7", "+2507");
  assert.equal(bookingMode("250788000001", "test", t, l), "test");
  assert.equal(bookingMode("250788000002", "test", t, l), "real");
  assert.equal(bookingMode("250788000003", "test", t, l), "real");
  assert.equal(bookingMode("250788000009", "test", t, l), "none");
  assert.equal(bookingMode("250788000001", "test", t, undefined), "test");
  assert.equal(bookingMode("250788000002", "test", undefined, undefined), "none");
  assert.equal(bookingMode("250788000009", "live", t, undefined), "real");
});
