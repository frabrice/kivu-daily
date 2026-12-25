import { benefitsOf, payFromNet } from "./contracts/rwPayroll.ts";
import { payAccountOf } from "./contracts/staff.ts";
import { oneYearFrom } from "./contracts/ownerAgreementPdf.ts";
import { dailyRateOn, DRIVER_MODELS } from "../_shared/depositRules.ts";

// Mr. Kivu's documents (25 Dec 2026): a draft contract as a PDF, or a copy of
// a document Kivu Daily already has. This module is the contract: who may ask,
// what goes in a draft and what is left blank. No Deno or npm imports, so
// `node --test` runs documents.test.ts. documents-run.ts does the reading.
//
// The rules:
// - The words come only from Kivu Daily's own document makers (contracts/ is a
//   copy of them). Mr. Kivu never writes contract terms.
// - A draft is always marked DRAFT and never carries the signature or stamp:
//   the signed one is made in Kivu Daily, by a person who checked it.
// - What is not known prints as a line to fill in. Nothing is made up.
// - Who may ask is decided by the database, with the asker's own sign-in.

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;
export type Kind = "owner_agreement" | "driver_agreement" | "staff_contract" | "receipt" | "invoice" | "paper";
export const KINDS: Record<Kind, { label: string; gate: string | null; who: string; page: string; draft: boolean }> = {
  owner_agreement: { label: "owner management agreement", gate: "owner_agreement_staff", who: "Finance and Administration", page: "/finance/agreements", draft: true },
  driver_agreement: { label: "driver agreement", gate: "fleet_staff", who: "Fleet, Finance, IT, the Call Center and Administration", page: "/fleet/driver-agreements", draft: true },
  staff_contract: { label: "employment contract", gate: "staff_admin", who: "Finance and Administration", page: "/finance/staff", draft: true },
  receipt: { label: "receipt", gate: "driver_money_viewer", who: "Recovery, Fleet, Finance, IT, the Call Center and Administration", page: "/finance/receipts", draft: false },
  invoice: { label: "company invoice", gate: null, who: "Finance, Business and Administration", page: "/business/invoices", draft: false },
  paper: { label: "document on file", gate: null, who: "Fleet, Finance, IT and Administration", page: "/finance/agreements", draft: false },
};
export const PAPER_LABEL: Record<string, string> = {
  driver_contract: "Driver contract", driver_contract_amendment: "Contract amendment", driver_termination_letter: "Termination letter",
  owner_management_agreement: "Management agreement", vehicle_inspection: "Inspection document", vehicle_yellow_card: "Yellow card",
  vehicle_insurance: "Insurance", vehicle_rura_license: "RURA licence",
};

const str = (description: string) => ({ type: "string", description });
const n = (description: string) => ({ type: "number", description });
export const MAKE_DOCUMENT_TOOL = {
  name: "make_document",
  description: "Give the person a PDF document. action=draft makes a draft contract in Kivu Ride's own words (owner_agreement = car management contract with a car owner; driver_agreement; staff_contract = employment contract), marked DRAFT and not signed. " +
    "Call it straight away when someone asks for a draft or a contract: no name or detail is required, whatever is missing prints as a line to fill in. Never refuse for missing details and never write the contract in the chat. " +
    "action=saved sends a document Kivu Daily already has: an agreement or contract that was made or signed, a receipt, a company invoice, or a paper (car yellow card, insurance, inspection, RURA licence, termination letter). " +
    "It sees only what this person may see. Fill in only what the person said; never invent a detail.",
  input_schema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["draft", "saved"] },
      kind: { type: "string", enum: Object.keys(KINDS) },
      person: str("Who it is for or about: a name, phone number, car plate, company, or document number. Empty for a draft with blanks."),
      language: { type: "string", enum: ["en", "rw", "fr"], description: "Contract language. Default: the language the person writes in. Employment contracts are in English only." },
      daily_amount: n("RWF per day. Owner: what the owner is paid per day, 6 days a week (a weekly amount divided by 6: 270,000 a week = 45,000). Driver: what the driver pays per day."),
      owner_model: { type: "string", enum: ["guaranteed", "shared"], description: "Owner only. guaranteed = paid every week whatever the driver does (default); shared = paid only for the days the driver paid." },
      payment_day: { type: "string", enum: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] },
      management_fee: n("Owner only: RWF per car per month, if they named another than the usual."),
      onboarding_fee: n("Owner only: RWF per car once, if they named another than the usual."),
      collateral: n("Driver only: guarantee money in RWF, if any."),
      salary: n("Staff only: NET salary a month in RWF."),
      position: str("Staff only: the job."),
      start_date: str("YYYY-MM-DD, if they said it."),
      details: {
        type: "object", description: "Details the person gave you that Kivu Daily may not have.",
        properties: Object.fromEntries(["full_name", "national_id", "tin", "representative_name", "representative_title", "phone", "email", "address", "bank_name", "account_number", "account_name", "plate", "car_make", "car_model", "car_year", "car_colour", "chassis_number", "licence_number", "district", "sector", "cell", "village"].map((k) => [k, { type: "string" }])),
        additionalProperties: false,
      },
      document_id: str("saved only: the id from an earlier list, once the person picked one."),
    },
    required: ["action", "kind"],
    additionalProperties: false,
  },
};
// What is kept in the question log: never the personal details.
export const logDocument = (i: Json) => ({ name: "make_document", input: { action: i?.action, kind: i?.kind, person: i?.person ? String(i.person).slice(0, 60) : undefined, daily_amount: i?.daily_amount } });

// ------------------------------------------------------------ small helpers
export const LINE = "____________________";
const text = (v: unknown, max = 120) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const or = (...vs: unknown[]) => vs.map((v) => text(v)).find(Boolean) ?? "";
const amount = (v: unknown, max = 50_000_000) => { const x = Number(v); return v != null && v !== "" && Number.isFinite(x) && x >= 0 && x <= max ? Math.round(x) : null; };
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const fold = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const tight = (s: unknown) => fold(s).replace(/ /g, "");
/** Does this row answer to what the person typed? Every word of a name, a phone, a plate or a number. */
export function matches(q: string, ...fields: unknown[]): boolean {
  const words = fold(q).split(" ").filter(Boolean);
  if (!words.length) return false;
  const names = fields.map(fold).filter(Boolean);
  if (names.some((f) => words.every((w) => f.split(" ").some((x) => x.startsWith(w))))) return true;
  const t = tight(q), digits = t.replace(/\D/g, "");
  if (/^\d+$/.test(t) && digits.length >= 9) return fields.some((f) => tight(f).endsWith(digits.slice(-9)));
  return t.length >= 5 && /\d/.test(t) && fields.some((f) => tight(f).includes(t));
}
const missingOf = (pairs: [string, unknown][]) => pairs.filter(([, v]) => v == null || v === "" || v === LINE).map(([k]) => k);
export const lang = (i: Json) => (["en", "rw", "fr"].includes(i.language) ? i.language : "en") as "en" | "rw" | "fr";
export type Draft = { data: Json; missing: string[]; assumed: string[]; title: string };

// ------------------------------------------------------------ the three drafts
const PAID_DAYS = 6, OWNER_DAILY = 40_000, MONTHLY_FEE = 30_000, ONBOARDING = 140_000; // src/lib/finance.ts
export function ownerDraft(i: Json, owner: Json | null, cars: Json[], company: Json, today: string): Draft {
  const d: Json = i.details ?? {}, o: Json = owner ?? {};
  const isCompany = o.owner_type === "company" || (!owner && !!(text(d.tin) && (text(d.representative_name) || !text(d.national_id))));
  const asked = amount(i.daily_amount, 1_000_000);
  const mine = cars.length ? cars : [{}];
  const plate = tight(d.plate);
  const one = mine.length === 1 || !plate ? mine : mine.filter((c) => tight(c.plate_number) === plate).length ? mine.filter((c) => tight(c.plate_number) === plate) : mine;
  const list = one.map((c) => ({
    plate: or(c.plate_number, one.length === 1 ? d.plate : "") || "__________", make: or(c.make, d.car_make) || null, model: or(c.model, d.car_model) || null,
    year: amount(c.year ?? d.car_year, 2100), chassis: or(c.chassis_number, one.length === 1 ? d.chassis_number : "") || null, colour: or(c.color, d.car_colour) || null,
    daily: asked ?? (c.weekly_owner_payout_amount ? Math.round(Number(c.weekly_owner_payout_amount) / PAID_DAYS) : OWNER_DAILY),
  }));
  const start = isDay(i.start_date) ? i.start_date : null;
  const model = i.owner_model === "shared" ? "shared" : "guaranteed";
  const fee = amount(i.management_fee) ?? amount(cars.find((c) => Number(c.monthly_management_fee_amount) > 0)?.monthly_management_fee_amount) ?? MONTHLY_FEE;
  const onboarding = amount(i.onboarding_fee) ?? ONBOARDING;
  const name = or(o.full_name, d.full_name, i.person && !/\d/.test(i.person) ? i.person : "") || LINE;
  const L = (...v: unknown[]) => or(...v) || LINE;
  const data = {
    lang: lang(i), number: "DRAFT", issuedOn: today, draft: true, company, model, paidDays: PAID_DAYS,
    payDay: i.payment_day || o.payment_day || null, monthlyFee: fee, onboardingFee: onboarding, startDate: start, endDate: start ? oneYearFrom(start) : null,
    owner: {
      type: isCompany ? "company" : "person", full_name: name, national_id: isCompany ? null : L(o.national_id, d.national_id), tin: isCompany ? L(o.tin, d.tin) : null,
      representative_name: isCompany ? L(o.representative_name, d.representative_name) : null, representative_title: isCompany ? L(o.representative_title, d.representative_title) : null,
      phone: L(o.phone, d.phone), email: or(o.email, d.email) || null, address: L(o.address, d.address),
    },
    bank: { bank_name: L(o.bank_name, d.bank_name), account_number: L(o.account_number, d.account_number), account_name: L(o.account_name, d.account_name) },
    cars: list,
  };
  const w = data.owner;
  return {
    data, title: `Draft: owner management agreement${name === LINE ? "" : `, ${name}`}`,
    missing: missingOf([["owner's name", w.full_name], isCompany ? ["TIN", w.tin] : ["national ID", w.national_id], ["phone", w.phone], ["address", w.address], ["bank or MoMo account", data.bank.account_number], ["car plate", list.some((c) => c.plate.startsWith("__")) ? null : 1], ["car year", list.some((c) => !c.year) ? null : 1], ["chassis number", list.some((c) => !c.chassis) ? null : 1], ["payment day", data.payDay], ["start date", start]]),
    assumed: [
      ...(i.owner_model ? [] : ["guaranteed payment (the owner is paid every week even when the driver misses); the other choice is shared risk"]),
      ...(asked == null && !cars.length ? [`the usual ${OWNER_DAILY.toLocaleString("en-US")} RWF a day`] : []),
      `management fee ${fee.toLocaleString("en-US")} RWF a month, onboarding fee ${onboarding.toLocaleString("en-US")} RWF`,
    ],
  };
}

export function driverDraft(i: Json, driver: Json | null, company: Json, today: string): Draft {
  const d: Json = i.details ?? {}, r: Json = driver ?? {}, a: Json = r.application ?? {};
  const models = DRIVER_MODELS as Json;
  const model = models[r.model] ? r.model : "solo_car";
  const asked = amount(i.daily_amount, 1_000_000);
  const own = driver ? amount(dailyRateOn(r as never, today)) : null;
  const rate = asked ?? (own || models[model].daily);
  const L = (...v: unknown[]) => or(...v) || LINE;
  const collateral = amount(i.collateral) ?? amount(r.collateral_amount) ?? 0;
  const name = or(r.full_name, d.full_name, i.person && !/\d/.test(i.person) ? i.person : "") || LINE;
  const start = isDay(i.start_date) ? i.start_date : isDay(r.start_date) ? r.start_date : "";
  const plate = or(r.plate, d.plate);
  const data = {
    lang: lang(i), number: "DRAFT", draft: true, issuedOn: today, company,
    driver: {
      full_name: name, national_id: L(a.national_id, d.national_id), licence_number: L(r.licence_number, a.licence_number, d.licence_number), licence_category: or(a.licence_category) || "B",
      phone: L(r.phone, d.phone), phone_alt: or(r.phone_alt) || null, district: L(a.district, d.district), sector: L(a.sector, d.sector), cell: L(a.cell, d.cell), village: L(a.village, d.village),
      address_detail: or(a.address_detail) || null, village_chief_name: L(a.village_chief_name), village_chief_phone: L(a.village_chief_phone),
      emergency_name: L(a.emergency_name), emergency_phone: L(a.emergency_phone), emergency_relation: L(a.emergency_relation),
    },
    car: { plate: plate || "__________", model: or(r.car_model, d.car_model) || null },
    startDate: start, rate, rhythm: "daily", outsideKigali: false, collateral, firstPayment: 0, defaultDays: 3, noticeDays: 7,
  };
  const w = data.driver;
  return {
    data, title: `Draft: driver agreement${name === LINE ? "" : `, ${name}`}`,
    missing: missingOf([["driver's name", w.full_name], ["national ID", w.national_id], ["licence number", w.licence_number], ["phone", w.phone], ["home address", w.district], ["emergency contact", w.emergency_name], ["car", plate], ["start date", start]]),
    assumed: asked == null && !own ? [`the usual ${Number(rate).toLocaleString("en-US")} RWF a day`] : [],
  };
}

export function staffDraft(i: Json, p0: Json | null, company: Json, today: string, sharedDay: number): Draft {
  const p: Json = p0 ?? {}, d: Json = i.details ?? {};
  const L = (...v: unknown[]) => or(...v) || LINE;
  const net = amount(i.salary) ?? (Number(p.monthly_salary) > 0 ? Number(p.monthly_salary) : null);
  const benefits = benefitsOf(p.benefits);
  const start = isDay(i.start_date) ? i.start_date : isDay(p.start_date) ? p.start_date : "";
  const name = or(p.full_name, d.full_name, i.person && !/\d/.test(i.person) ? i.person : "") || LINE;
  const t = {
    full_name: name, national_id: L(p.national_id, d.national_id), phone: L(p.phone, d.phone), email: L(p.email, d.email), address: L(p.address, d.address),
    id_type: p.id_type ?? "national_id", date_of_birth: p.date_of_birth ?? null, nationality: p.nationality ?? null, rssb_number: p.rssb_number ?? null,
    position: L(i.position, p.position), title: p.title ?? null, employment_type: p.employment_type ?? "full_time", start_date: start,
    probation_end: p.employment_type === "probation" ? p.probation_end ?? null : null,
    monthly_salary: net ?? NaN, incentives: Number(p.incentives ?? 0), incentives_note: p.incentives_note ?? null,
    pay_day: p.pay_day ?? sharedDay, pay_lag: p.pay_lag ?? 0, payment_method: payAccountOf(p as never) ?? p.payment_method ?? null,
    benefits, ...(net ? { gross_salary: payFromNet(net, benefits).gross } : {}),
  };
  return {
    data: { number: "DRAFT", draft: true, issuedOn: today, company, t }, title: `Draft: employment contract${name === LINE ? "" : `, ${name}`}`,
    missing: missingOf([["name", t.full_name], ["ID number", t.national_id], ["phone", t.phone], ["address", t.address], ["position", t.position], ["net salary", net], ["start date", start]]),
    assumed: p0 ? [] : ["full-time work"],
  };
}

/** A file name with no odd letters, and no row of underscores for a blank name. */
export const docName = (name: string) => name.replace(/_{3,}/g, "Blank").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").slice(0, 110);
