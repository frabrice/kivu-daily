import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type Draft, docName, driverDraft, type Kind, KINDS, matches, ownerDraft, PAPER_LABEL, staffDraft } from "./documents.ts";
import { BUCKET, sweep } from "./files-store.ts";
import { LINK_MINUTES } from "./files.ts";

// Reads what a document needs with the asker's own sign-in (`db`), draws the
// PDF, and gives back a download card. `store` (the service role) is used only
// to keep the drawn PDF in Mr. Kivu's private folder for the asker.

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;
type Made = { result: Json; card?: Json };
const fail = (error: string): Made => ({ result: { error } });

export async function runMakeDocument(i: Json, db: SupabaseClient, store: SupabaseClient, userId: string, today: string, appUrl: string): Promise<Made> {
  const kind = i.kind as Kind, k = KINDS[kind];
  if (!k) return fail("Unknown document. Ask which one they want.");
  if (k.gate) {
    const { data: may, error } = await db.rpc(k.gate);
    if (error) throw error;
    if (may !== true) return fail(`This person may not have this document (${k.label}): it is for ${k.who}. Say so plainly.${kind === "staff_contract" ? " For their OWN contract, they open My contract & pay in Kivu Daily." : ""}`);
  }
  if (i.action === "saved") return await saved(i, kind, db, store, userId, appUrl);
  if (!k.draft) return fail(`There are no drafts of a ${k.label}. Say where it is made: ${k.page}.`);
  return await draft(i, kind, db, store, userId, today);
}

const COMPANY = { legal_name: "KIVU RIDE Ltd", tin: "", address: "Kigali, Rwanda", phone: "", email: "", website: "" };
async function company(db: SupabaseClient) {
  const { data } = await db.rpc("agreement_company");
  return { ...COMPANY, ...Object.fromEntries(Object.entries((data ?? {}) as Json).filter(([, v]) => v)) } as typeof COMPANY;
}
// deno-lint-ignore no-explicit-any
const rowsOf = (r: { data: any; error: any }): Json[] => { if (r.error) throw r.error; return (r.data ?? []) as Json[]; };
// Several people answer to the name: never guess between them.
const which = (names: string[]): Made => ({ result: { made: false, ask: `Several match: ${names.slice(0, 8).join("; ")}. Ask which one they mean.` } });

async function draft(i: Json, kind: Kind, db: SupabaseClient, store: SupabaseClient, userId: string, today: string): Promise<Made> {
  const q = String(i.person ?? "").trim();
  const c = await company(db);
  const unsigned = { signature: null, stamp: null };
  let d: Draft, pdf: { blob: Blob; name: string }, found = true;
  if (kind === "owner_agreement") {
    const [owners, cars] = q ? await Promise.all([db.from("vehicle_owners").select("*").limit(1000), db.from("vehicles").select("id, owner_id, plate_number, make, model, color, year, chassis_number, weekly_owner_payout_amount, monthly_management_fee_amount").not("owner_id", "is", null).limit(1000)]).then((x) => x.map(rowsOf)) : [[], []];
    const hit = owners.filter((o) => matches(q, o.full_name, o.phone) || cars.some((v) => v.owner_id === o.id && matches(q, v.plate_number)));
    if (hit.length > 1) return which(hit.map((o) => o.full_name));
    found = !!hit[0];
    d = ownerDraft(i, hit[0] ?? null, cars.filter((v) => v.owner_id === hit[0]?.id), c, today);
    pdf = await (await import("./contracts/ownerAgreementPdf.ts")).ownerAgreementBlob(d.data as never, unsigned);
  } else if (kind === "driver_agreement") {
    const all = q ? rowsOf(await db.rpc("agreement_drivers")) : [];
    const hit = all.filter((x) => matches(q, x.full_name, x.phone, x.plate));
    if (hit.length > 1) return which(hit.map((x) => `${x.full_name}${x.plate ? ` (${x.plate})` : ""}`));
    found = !!hit[0];
    d = driverDraft(i, hit[0] ?? null, c, today);
    pdf = await (await import("./contracts/driverContractPdf.ts")).driverContractBlob(d.data as never, unsigned);
  } else {
    const [people, set] = await Promise.all([q ? db.from("payroll_employees").select("*").eq("status", "active").limit(500).then(rowsOf) : [], db.from("payroll_settings").select("internal_payment_day").maybeSingle()]);
    const hit = people.filter((x) => matches(q, x.full_name, x.phone));
    if (hit.length > 1) return which(hit.map((x) => x.full_name));
    found = !!hit[0];
    d = staffDraft(i, hit[0] ?? null, c, today, Number(set.data?.internal_payment_day ?? 28));
    pdf = await (await import("./contracts/staffContractPdf.ts")).staffContractBlob(d.data as never, unsigned);
  }
  const card = await keep(pdf.blob, docName(pdf.name), d.title, "Draft, not signed", store, userId);
  return {
    card,
    result: {
      made: true, file: card.name, left_blank: d.missing, assumed: d.assumed, ...(q && !found ? { note: `"${q}" was not found in Kivu Daily, so only what the person said is filled in.` } : {}),
      next: `The PDF is sent with your answer. In two or three short lines: say it is a draft, not signed; what you assumed; what is left blank. The final, signed and stamped one is made in ${KINDS[kind].page} once the details are checked. Offer to fill in more if they send the details. Do not paste a link to the file.`,
    },
  };
}

async function keep(blob: Blob, name: string, title: string, note: string, store: SupabaseClient, userId: string): Promise<Json> {
  const path = `${userId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.pdf`;
  const up = await store.storage.from(BUCKET).upload(path, new Uint8Array(await blob.arrayBuffer()), { contentType: "application/pdf", upsert: false });
  if (up.error) throw up.error;
  const card = await link(store, BUCKET, path, name, title, note);
  await sweep(store, userId).catch((e) => console.error("mr-kivu-documents sweep", e));
  return card;
}
async function link(db: SupabaseClient, bucket: string, path: string, name: string, title: string, note: string): Promise<Json> {
  const { data, error } = await db.storage.from(bucket).createSignedUrl(path, LINK_MINUTES * 60, { download: name });
  if (error || !data?.signedUrl) throw error ?? new Error("no link");
  return { kind: "file", name, title, note, format: "pdf", rows: 0, url: data.signedUrl, expires_at: new Date(Date.now() + LINK_MINUTES * 60_000).toISOString() };
}

// ------------------------------------------------------------ what Kivu Daily already has
type Found = { id: string; label: string; day: string; search: unknown[]; bucket?: string; path?: string | null; row?: Json };
async function listOf(kind: Kind, db: SupabaseClient): Promise<Found[]> {
  const state = (s: string) => (s === "signed" || s === "confirmed" ? "signed" : s === "issued" ? "not signed back yet" : s);
  const newest = { ascending: false }, day = (x: unknown) => String(x ?? "").slice(0, 10);
  if (kind === "owner_agreement") {
    return rowsOf(await db.from("owner_agreements").select("id, number, data, status, issued_file, signed_file, created_at").order("created_at", newest).limit(500)).map((r) => ({
      id: r.id, label: `${r.number}, ${r.data?.owner?.full_name ?? ""}, ${state(r.status)}`, day: day(r.created_at), search: [r.number, r.data?.owner?.full_name, r.data?.owner?.phone, ...(r.data?.cars ?? []).map((c: Json) => c.plate)], bucket: "legal-docs", path: r.signed_file ?? r.issued_file }));
  }
  if (kind === "driver_agreement") {
    return rowsOf(await db.from("driver_agreements").select("id, number, driver_name, driver_phone, plate:data->car->>plate, status, issued_file, signed_file, created_at").order("created_at", newest).limit(500)).map((r) => ({
      id: r.id, label: `${r.number}, ${r.driver_name}, ${state(r.status)}`, day: day(r.created_at), search: [r.number, r.driver_name, r.driver_phone, r.plate], bucket: "driver-agreements", path: r.signed_file ?? r.issued_file }));
  }
  if (kind === "staff_contract") {
    return rowsOf(await db.from("staff_contracts").select("id, number, terms, status, issued_file, signed_file, created_at").order("created_at", newest).limit(500)).map((r) => ({
      id: r.id, label: `${r.number}, ${r.terms?.full_name ?? ""}, ${state(r.status)}`, day: day(r.created_at), search: [r.number, r.terms?.full_name], bucket: "staff-contracts", path: r.signed_file ?? r.issued_file }));
  }
  if (kind === "receipt") {
    return rowsOf(await db.from("receipts").select("*, maker:profiles!receipts_created_by_fkey(full_name)").order("created_at", newest).limit(500)).map((r) => ({
      id: r.id, label: `${r.number}, ${r.payer_name}, ${Number(r.amount).toLocaleString("en-US")} RWF${r.status === "voided" ? ", voided" : ""}`, day: day(r.paid_on), search: [r.number, r.payer_name, r.payer_phone, r.plate], row: r }));
  }
  if (kind === "invoice") {
    return rowsOf(await db.from("business_invoices").select("id, number, client:snapshot->client->>name, period_from, period_to, status, pdf_path, issue_date").order("issue_date", newest).limit(500)).map((r) => ({
      id: r.id, label: `${r.number}, ${r.client ?? ""} ${r.period_from} to ${r.period_to}, ${r.status}`, day: day(r.issue_date), search: [r.number, r.client], bucket: "business-invoices", path: r.pdf_path }));
  }
  return rowsOf(await db.from("contract_documents").select("id, kind, document_date, file_path, file_name, expires_on, driver:drivers(full_name, phone), owner:vehicle_owners(full_name), vehicle:vehicles(plate_number)").order("document_date", newest).limit(1000)).map((r) => {
    const label = PAPER_LABEL[r.kind] ?? "Document", who = r.vehicle?.plate_number ?? r.driver?.full_name ?? r.owner?.full_name ?? "";
    return { id: r.id, label: `${label}, ${who}${r.expires_on ? `, expires ${r.expires_on}` : ""}`, day: day(r.document_date), search: [who, r.driver?.phone, `${label} ${who}`, `${who} ${label}`], bucket: "legal-docs", path: r.file_path };
  });
}

async function saved(i: Json, kind: Kind, db: SupabaseClient, store: SupabaseClient, userId: string, appUrl: string): Promise<Made> {
  const all = await listOf(kind, db), q = String(i.person ?? "").trim(), k = KINDS[kind];
  const hit = i.document_id ? all.filter((x) => x.id === i.document_id) : q ? all.filter((x) => matches(q, ...x.search)) : all;
  if (!hit.length) return { result: { made: false, next: `No ${k.label}${q ? ` for "${q}"` : ""} that this person can see. Say so. ${k.draft ? "Offer to make a draft." : `It is for ${k.who}: ${k.page}.`}` } };
  if (hit.length > 1) return { result: { made: false, found: hit.length, choose: hit.slice(0, 8).map((x) => ({ document_id: x.id, what: x.label, date: x.day })), next: "Ask which one in one short question (names and dates, never the ids), then call again with its document_id." } };
  const x = hit[0];
  let card: Json;
  if (kind === "receipt") {
    const r = x.row!, { receiptBlob } = await import("./contracts/receiptPdf.ts");
    const pdf = await receiptBlob({
      ...r, amount: Number(r.amount), issued_on: x.day && String(r.created_at).slice(0, 10), issued_by: r.maker?.full_name ?? null, company: await company(db),
      checkUrl: `${appUrl}/receipt/${encodeURIComponent(r.number)}?c=${r.code}`,
    } as never);
    card = await keep(pdf.blob, docName(pdf.name), x.label, "Receipt", store, userId);
  } else {
    if (!x.path) return { result: { made: false, next: `${x.label} is recorded but has no file saved. Open it in ${k.page}.` } };
    const ext = /\.([a-z0-9]{2,4})$/i.exec(x.path)?.[1]?.toLowerCase() ?? "pdf";
    card = await link(db, x.bucket!, x.path, `${docName(x.label.split(",").slice(0, 2).join(" "))}.${ext}`, x.label, "Saved document"); // the asker's own right to open it
  }
  return { card, result: { made: true, file: card.name, what: x.label, date: x.day, next: "The document is sent with your answer. Say what it is in one line. Do not paste a link to the file." } };
}
