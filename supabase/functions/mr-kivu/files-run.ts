import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { canSeeMoney, type Ctx } from "./lookups.ts";
import { fetchRows, fileName, LINK_MINUTES, planFile, shape, totals } from "./files.ts";
import { renderPdf, renderXlsx } from "./files-render.ts";
import { BUCKET, sweep } from "./files-store.ts";
import { loadBrand } from "./brand.ts";

// make_file: plan (files.ts) -> rows read as the asker -> PDF or Excel ->
// a private bucket -> a download link that works for LINK_MINUTES. Files are
// deleted after a day (here, for the asker, and every morning by
// mr-kivu-daily for everyone).

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;

export async function runMakeFile(input: Json, ctx: Ctx, store: SupabaseClient, madeFor: string): Promise<{ result: Json; card?: Json }> {
  const money = await canSeeMoney(ctx);
  const p = planFile(input, money, ctx.today);
  if ("ask" in p) return { result: { ask: p.ask } };
  if ("error" in p) return { result: { error: p.error } };
  const plan = p.plan;

  const got = await fetchRows(plan, { db: ctx.db, today: ctx.today, money });
  if (got.note && !got.rows.length) return { result: { error: `${got.note} Make no file; tell the person.` } };
  if (!got.rows.length) {
    return { result: { made: false, rows: 0, next: `Nothing to put in the file: no ${plan.dataset.label.toLowerCase()} that this person can see${plan.from ? ` from ${plan.from} to ${plan.to}` : ""}. Say so in one line and offer other dates or filters.` } };
  }

  const cells = shape(plan, got.rows);
  const sums = totals(plan, cells);
  const madeAt = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
  // The company details on every document, as Administration keeps them for the invoices.
  const brand = await loadBrand(store);
  const meta = { madeFor, madeAt, leftOut: plan.leftOut, capped: got.capped, brand };
  const bytes = plan.format === "pdf" ? await renderPdf(plan, cells, sums, meta) : await renderXlsx(plan, cells, sums, meta);
  const type = plan.format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  const name = fileName(plan);
  const path = `${ctx.userId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${plan.format}`;
  const up = await store.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: false });
  if (up.error) { console.error("mr-kivu make_file upload", up.error); return { result: { error: "The file could not be saved. Say so and suggest trying again in a minute." } }; }
  const signed = await store.storage.from(BUCKET).createSignedUrl(path, LINK_MINUTES * 60, { download: name });
  if (signed.error || !signed.data?.signedUrl) { console.error("mr-kivu make_file link", signed.error); return { result: { error: "The file was made but the link failed. Say so and suggest asking again." } }; }
  await sweep(store, ctx.userId).catch((e) => console.error("mr-kivu make_file sweep", e));

  const expires = new Date(Date.now() + LINK_MINUTES * 60_000).toISOString();
  return {
    card: { kind: "file", name, format: plan.format, rows: cells.length, capped: got.capped, url: signed.data.signedUrl, expires_at: expires, left_out: plan.leftOut, title: plan.title },
    result: {
      made: true, file: name, rows: cells.length, columns: plan.columns.map((c) => c.label), left_out: plan.leftOut, capped: got.capped,
      next: `The download button is shown under your answer; the link works for ${LINK_MINUTES} minutes. In one or two lines say what is in the file (rows, period)` +
        (plan.leftOut.length ? `, and that ${plan.leftOut.join(", ")} ${plan.leftOut.length > 1 ? "are" : "is"} left out because driver money is administrative` : "") +
        (got.capped ? ", and that only the first 5,000 rows fit: offer a shorter period" : "") + ". Do not paste the link.",
    },
  };
}
