import { test } from "node:test";
import assert from "node:assert/strict";
import { folderKind, liftPictures, pageRange, parseAddresses, previewPart, previewText, readStructure, seal, unseal } from "./lib.ts";
import { LOGO } from "./logo.ts";
import { asSignature, showPhone, signatureHtml, signatureText } from "./signature.ts";
import { gatewayAccepted, normalizePhone, phoneEnd } from "../_shared/sms.ts";

const KEY = btoa("k".repeat(32));

test("a sealed password opens only for its owner and with the same key", async () => {
  const s = await seal("app-pass é", KEY, "me");
  assert.ok(!s.includes("app-pass"));
  assert.equal(await unseal(s, KEY, "me"), "app-pass é");
  await assert.rejects(unseal(s, KEY, "someone-else"));
  await assert.rejects(unseal(s, btoa("x".repeat(32)), "me"));
  await assert.rejects(seal("x", btoa("short"), "me"));
});

test("addresses: names, separators, repeats, mistakes", () => {
  assert.deepEqual(parseAddresses('"Uwase, Aline" <A@kivuride.com>; b@x.rw, a@kivuride.com\nnope'), {
    ok: [{ name: "Uwase, Aline", address: "a@kivuride.com" }, { name: "", address: "b@x.rw" }], bad: ["nope"],
  });
  assert.deepEqual(parseAddresses("a@x.com\r\nBcc: z@x.com").bad, ["Bcc: z@x.com"]);
  assert.deepEqual(parseAddresses(undefined), { ok: [], bad: [] });
});

test("message structure: body, attachments, inline pictures", () => {
  const s = readStructure({ type: "multipart/mixed", childNodes: [
    { type: "multipart/related", childNodes: [
      { type: "multipart/alternative", childNodes: [{ part: "1.1.1", type: "text/plain" }, { part: "1.1.2", type: "text/html" }] },
      { part: "1.2", type: "image/png", id: "<logo@x>", disposition: "inline", encoding: "base64", size: 1000 }] },
    { part: "2", type: "text/plain", disposition: "attachment", dispositionParameters: { filename: "notes.txt" }, size: 5 }] });
  assert.equal(s.text, "1.1.1"); assert.equal(s.html, "1.1.2");
  assert.deepEqual(s.files.map((f) => [f.part, f.name, f.cid, f.size]), [["1.2", "file-1.2", "logo@x", 730], ["2", "notes.txt", null, 5]]);
  assert.equal(readStructure({ type: "text/plain" }).text, "1");
});

const bytes = (t: string) => new TextEncoder().encode(t);
test("first words of a message, whatever its form", () => {
  const p = { html: false, encoding: "", charset: "utf-8" };
  assert.equal(previewText(bytes("Muraho,\r\n\r\nAll  good.\r\n> old"), p), "Muraho, All good.");
  assert.equal(previewText(bytes("caf=C3=A9 o=\r\nk =C3"), { ...p, encoding: "quoted-printable" }), "café ok");
  assert.equal(previewText(bytes(btoa("Hello there") + "QQ"), { ...p, encoding: "base64" }).slice(0, 11), "Hello there");
  assert.equal(previewText(bytes("<html><head><style>p{color:red}</style></head><p>Hi&nbsp;<b>Eric</b> &amp; co</p><img src="), { ...p, html: true }), "Hi Eric & co");
  assert.equal(previewText(Uint8Array.from([0xe9, 0x74]), { ...p, charset: "iso-8859-1" }), "ét");
  assert.equal(previewText(bytes("ok"), { ...p, charset: "no-such-charset" }), "ok");
  assert.deepEqual(previewPart({ type: "multipart/alternative", childNodes: [{ part: "1", type: "text/html", encoding: "BASE64", parameters: { charset: "utf-8" } }] }), { part: "1", html: true, encoding: "base64", charset: "utf-8" });
  assert.equal(previewPart({ type: "application/pdf", disposition: "attachment" }), null);
});

test("the signature shows the person's details and nothing they type becomes markup", () => {
  const s = asSignature({ name: '<img src=x onerror=1> "A"', title: "Managing\nDirector", phone: "0788123456" });
  const h = signatureHtml(s, "a@kivuride.com", "cid:logo");
  assert.ok(!h.includes("<img src=x") && h.includes("Managing Director") && h.includes("+250 788 123 456") && h.includes("Bookings: 6023") && h.includes("mailto:a@kivuride.com") && h.includes("confidential"));
  const off = { ...s, showPhone: false, showNotice: false };
  assert.ok(!signatureHtml(off, "a@kivuride.com", "x").includes("788") && !signatureText(off, "a@k.rw").includes("788") && !signatureText(off, "a@k.rw").includes("confidential"));
  assert.equal(signatureText({ ...off, name: "A", title: "" }, "a@k.rw"), "-- \nA\nKivu Ride Ltd · Beyond Transport. Into the Future.\na@k.rw\nkivuride.com · Bookings: 6023\nKigali, Rwanda");
  assert.deepEqual(asSignature(null), { name: "", title: "", phone: "", showPhone: true, showNotice: true, onNew: true, onReply: true });
  assert.equal(showPhone("+250799526171"), "+250 799 526 171"); assert.equal(showPhone("6023"), "6023");
  assert.ok(atob(LOGO).startsWith("\x89PNG"));
});

test("pictures in the text become attached pictures, once each", () => {
  let n = 0;
  const r = liftPictures('<img alt="a" src="data:image/png;base64,AAAA"><p>data:image/png;base64,AAAA</p><img src="data:image/png;base64,AAAA"><img src="data:image/svg+xml;base64,BBBB">', () => `c${++n}`);
  assert.equal(r.pictures.length, 1);
  assert.equal(r.html, '<img alt="a" src="cid:c1"><p>data:image/png;base64,AAAA</p><img src="cid:c1"><img src="data:image/svg+xml;base64,BBBB">');
});

test("folders and pages", () => {
  assert.equal(folderKind({ path: "INBOX" }), "inbox");
  assert.equal(folderKind({ path: "Sent Items" }), "sent");
  assert.equal(folderKind({ path: "X", specialUse: "\\Trash" }), "trash");
  assert.equal(folderKind({ path: "Drivers" }), "other");
  assert.deepEqual(pageRange(120, 0, 50), { from: 71, to: 120 });
  assert.deepEqual(pageRange(120, 2, 50), { from: 1, to: 20 });
  assert.equal(pageRange(100, 2, 50), null);
  assert.equal(pageRange(0, 0, 50), null);
});

test("phones and the SMS gateway's answers", () => {
  for (const p of ["0788123456", "788123456", "+250 788 123 456", "00250788123456"]) assert.equal(normalizePhone(p), "250788123456");
  for (const p of ["", "12345", "0688123456", "25078812345"]) assert.equal(normalizePhone(p), null);
  assert.equal(normalizePhone("+32 470 12 34 56"), "32470123456");
  assert.equal(phoneEnd("250788123456"), "•••456");
  assert.ok(gatewayAccepted(200, { success: true }) && gatewayAccepted(200, { responses: [{ status: "0" }] }));
  assert.ok(!gatewayAccepted(200, { response: [{ errors: { error: "balance" } }] }) && !gatewayAccepted(500, { success: true }) && !gatewayAccepted(200, null));
});
