// Voice notes -> text, through Intron (Sahara): Kinyarwanda, English and
// French, mixed in one sentence ("rw"). Up to 2 minutes. Off until the
// INTRON_API_KEY secret is set. The audio is not kept by us.

export type Heard = { ok: true; text: string } | { ok: false; why: "too_long" | "empty" | "failed" | "slow" };
const API = "https://infer.voice.intron.io/file/v1";
const FIRST_WAIT = 45_000, GIVE_UP = 110_000, EVERY = 2_500;

// Intron answers at once with the text, or (when it is busy) with 503 and a
// file_id: "queued". Then we ask for that file until the text is there.
export async function transcribe(audio: Uint8Array, mime: string, key: string, call: typeof fetch = fetch, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), onSlow?: () => void): Promise<Heard> {
  const type = mime.split(";")[0].trim() || "audio/ogg";
  const headers = { Authorization: `Bearer ${key}` };
  const form = new FormData();
  form.set("audio_file_name", "voice-note"); // never the person's name or number
  form.set("audio_file_blob", new Blob([audio as unknown as BlobPart], { type }), `voice-note.${type === "audio/mpeg" ? "mp3" : type === "audio/mp4" ? "m4a" : "ogg"}`);
  form.set("use_language_asr_input", "rw");
  const started = Date.now();
  try {
    const r = await call(`${API}/upload/sync`, { method: "POST", headers, body: form, signal: AbortSignal.timeout(FIRST_WAIT) });
    const raw = await r.text();
    const data = parse(raw);
    const done = finished(data);
    if (done) return done;
    const id = String(data?.file_id ?? "");
    if (!/^[\w-]{8,64}$/.test(id) || r.status === 400) {
      console.error("mr-kivu-whatsapp voice", r.status, raw.slice(0, 200));
      return { ok: false, why: r.status === 400 && /duration|too long/i.test(raw) ? "too_long" : "failed" };
    }
    onSlow?.();
    let waited = 0;
    while (waited < GIVE_UP && Date.now() - started < GIVE_UP) {
      await sleep(EVERY); waited += EVERY;
      const s = await call(`${API}/status/${id}`, { headers, signal: AbortSignal.timeout(15_000) }).catch(() => null);
      if (!s) continue; // a missed check is not a failure
      const text = await s.text();
      const got = finished(parse(text));
      if (got) return got;
      if (s.status === 401 || s.status === 403 || s.status === 404) { console.error("mr-kivu-whatsapp voice status", s.status, text.slice(0, 200)); return { ok: false, why: "failed" }; }
    }
    console.error("mr-kivu-whatsapp voice: not ready in time", id);
    return { ok: false, why: "slow" };
  } catch (e) {
    console.error("mr-kivu-whatsapp voice", e instanceof Error ? e.message : e);
    return { ok: false, why: (e as Error)?.name === "TimeoutError" ? "slow" : "failed" };
  }
}
// deno-lint-ignore no-explicit-any
const parse = (raw: string): any => { try { return JSON.parse(raw)?.data ?? null; } catch { return null; } };
// deno-lint-ignore no-explicit-any
function finished(data: any): Heard | null {
  if (data?.processing_status === "FILE_PROCESSING_FAILED") { console.error("mr-kivu-whatsapp voice: Intron could not process it", data?.file_id); return { ok: false, why: "failed" }; }
  if (data?.processing_status !== "FILE_TRANSCRIBED") return null;
  const text = String(data.audio_transcript ?? "").replace(/\s+/g, " ").trim();
  return text ? { ok: true, text: text.slice(0, 1500) } : { ok: false, why: "empty" };
}

export const notHeard = (why: "too_long" | "empty" | "failed" | "slow") =>
  why === "too_long" ? "That one is a bit long for me 😅 Please keep voice notes under 2 minutes, or type it."
  : why === "empty" ? "I couldn't hear any words in that one 🙉 Try again a bit closer to the phone?"
  : why === "slow" ? "Listening is taking too long right now 🐢 Please type it for me, or try again in a few minutes."
  : "I couldn't understand that voice note 🙉 Please try again, or type it for me.";
