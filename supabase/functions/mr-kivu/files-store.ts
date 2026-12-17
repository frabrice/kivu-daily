import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

// Where Mr. Kivu's files are kept: a private bucket, one folder per person.
// Kept light (no PDF or Excel code) so mr-kivu-daily can sweep it too.
export const BUCKET = "mr-kivu-files";
const KEEP_MS = 24 * 3600_000;

// Delete a person's files older than a day (or everyone's: owner = null).
export async function sweep(store: SupabaseClient, owner: string | null) {
  const folders = owner ? [owner] : ((await store.storage.from(BUCKET).list("", { limit: 1000 })).data ?? []).map((f) => f.name);
  const old: string[] = [];
  for (const folder of folders) {
    const { data } = await store.storage.from(BUCKET).list(folder, { limit: 1000 });
    for (const f of data ?? []) {
      const at = Date.parse(f.created_at ?? "") || Number(f.name.split("-")[0]) || 0;
      if (f.id && at && Date.now() - at > KEEP_MS) old.push(`${folder}/${f.name}`);
    }
  }
  for (let i = 0; i < old.length; i += 100) await store.storage.from(BUCKET).remove(old.slice(i, i + 100));
  return old.length;
}
