import { test } from "node:test";
import assert from "node:assert/strict";
import { notHeard, transcribe } from "./voice.ts";
import { incoming } from "./wa.ts";

const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

test("a voice note is picked out of the message", () => {
  const [m] = incoming({ entry: [{ changes: [{ value: { messages: [{ id: "w1", from: "250788000001", type: "audio", audio: { id: "a1", mime_type: "audio/ogg; codecs=opus", voice: true } }] } }] }] });
  assert.equal(m.voiceId, "a1"); assert.equal(m.mediaId, undefined); assert.equal(m.text, undefined);
});

test("voice to text: sent as Kinyarwanda mix, without the person's name or number", async () => {
  let form: FormData | null = null, auth = "";
  const call = (async (_u: string, init: RequestInit) => { form = init.body as FormData; auth = (init.headers as Record<string, string>).Authorization; return new Response(JSON.stringify({ data: { processing_status: "FILE_TRANSCRIBED", audio_transcript: " Ndashaka  kujya Kimironko " } })); }) as unknown as typeof fetch;
  assert.deepEqual(await transcribe(new Uint8Array([1, 2]), "audio/ogg; codecs=opus", "k", call), { ok: true, text: "Ndashaka kujya Kimironko" });
  assert.equal(auth, "Bearer k"); assert.equal(form!.get("use_language_asr_input"), "rw"); assert.equal(form!.get("audio_file_name"), "voice-note");
});

test("voice to text: too long, silent, broken", async () => {
  const a = new Uint8Array([1]);
  assert.deepEqual(await transcribe(a, "audio/ogg", "k", reply(400, { message: "max audio duration" })), { ok: false, why: "too_long" });
  assert.deepEqual(await transcribe(a, "audio/ogg", "k", reply(200, { data: { processing_status: "FILE_TRANSCRIBED", audio_transcript: "" } })), { ok: false, why: "empty" });
  assert.deepEqual(await transcribe(a, "audio/ogg", "k", reply(503, {})), { ok: false, why: "failed" });
  assert.deepEqual(await transcribe(a, "audio/ogg", "k", (async () => { throw new Error("down"); }) as unknown as typeof fetch), { ok: false, why: "failed" });
  assert.match(notHeard("too_long"), /2 minutes/);
});

test("voice to text: Intron is busy, so the text is collected a moment later", async () => {
  const urls: string[] = []; let slow = 0, n = 0;
  const steps = [[503, { data: { file_id: "65d47bae-1204-4634" }, message: "file queued for processing", status: "Ok" }], [200, { data: { processing_status: "FILE_QUEUED" } }], [429, {}], [200, { data: { processing_status: "FILE_PROCESSING" } }], [200, { data: { processing_status: "FILE_TRANSCRIBED", audio_transcript: "Who is on shift?" } }]] as [number, unknown][];
  const call = (async (u: string) => { urls.push(u); if (n === 2) { n++; throw new Error("blip"); } const [st, b] = steps[n > 2 ? n - 1 : n]; n++; return new Response(JSON.stringify(b), { status: st }); }) as unknown as typeof fetch;
  assert.deepEqual(await transcribe(new Uint8Array([1]), "audio/ogg", "k", call, async () => {}, () => { slow++; }), { ok: true, text: "Who is on shift?" });
  assert.equal(slow, 1); assert.match(urls[1], /\/file\/v1\/status\/65d47bae-1204-4634$/);
  const failed = (async (u: string) => new Response(JSON.stringify({ data: { file_id: "65d47bae-1204-4634", processing_status: u.includes("status") ? "FILE_PROCESSING_FAILED" : "FILE_QUEUED" } }), { status: 200 })) as unknown as typeof fetch;
  assert.deepEqual(await transcribe(new Uint8Array([1]), "audio/ogg", "k", failed, async () => {}), { ok: false, why: "failed" });
  let checks = 0;
  const never = (async () => { checks++; return new Response(JSON.stringify({ data: { file_id: "65d47bae-1204-4634", processing_status: "FILE_PENDING" } }), { status: 200 }); }) as unknown as typeof fetch;
  assert.deepEqual(await transcribe(new Uint8Array([1]), "audio/ogg", "k", never, async () => {}), { ok: false, why: "slow" });
  assert.ok(checks < 60, "it gives up");
});
