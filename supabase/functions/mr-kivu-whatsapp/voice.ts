// Voice notes -> text, through Intron (Sahara): Kinyarwanda, English and
// French, mixed in one sentence ("rw"). Up to 2 minutes. Off until the
// INTRON_API_KEY secret is set. The audio is not kept by us.

export type Heard = { ok: true; text: string } | { ok: false; why: "too_long" | "empty" | "failed" };
const API = "https://infer.voice.intron.io/file/v1/upload/sync";

export async function transcribe(audio: Uint8Array, mime: string, key: string, call: typeof fetch = fetch): Promise<Heard> {
  const type = mime.split(";")[0].trim() || "audio/ogg";
  const form = new FormData();
  form.set("audio_file_name", "voice-note"); // never the person's name or number
  form.set("audio_file_blob", new Blob([audio as unknown as BlobPart], { type }), `voice-note.${type === "audio/mpeg" ? "mp3" : type === "audio/mp4" ? "m4a" : "ogg"}`);
  form.set("use_language_asr_input", "rw");
  form.set("use_category", "file_category_general");
  try {
    const r = await call(API, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(60_000) });
    const body = await r.text();
    if (!r.ok) {
      console.error("mr-kivu-whatsapp voice", r.status, body.slice(0, 200));
      return { ok: false, why: r.status === 400 && /duration|too long/i.test(body) ? "too_long" : "failed" };
    }
    const data = JSON.parse(body)?.data;
    if (data?.processing_status !== "FILE_TRANSCRIBED") return { ok: false, why: "failed" };
    const text = String(data.audio_transcript ?? "").replace(/\s+/g, " ").trim();
    return text ? { ok: true, text: text.slice(0, 1500) } : { ok: false, why: "empty" };
  } catch (e) {
    console.error("mr-kivu-whatsapp voice", e instanceof Error ? e.message : e);
    return { ok: false, why: "failed" };
  }
}

export const notHeard = (why: "too_long" | "empty" | "failed") =>
  why === "too_long" ? "That one is a bit long for me 😅 Please keep voice notes under 2 minutes, or type it."
  : why === "empty" ? "I couldn't hear any words in that one 🙉 Try again a bit closer to the phone?"
  : "I couldn't understand that voice note 🙉 Please try again, or type it for me.";
