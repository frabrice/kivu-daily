// Kivu Ride's brand for Mr. Kivu's files: colours from the logo (the same as
// the invoices, src/lib/invoicePdf.ts) and the company's contact details.
// The details are read from invoice_settings, which Administration keeps up
// to date for the invoices, so every document says the same thing. If that
// read fails, the defaults below are used. No imports, so node tests run it.

export type Brand = {
  name: string; tagline: string; callCenter: string;
  phone: string | null; email: string | null; address: string | null; website: string | null;
};

export const COLORS = {
  navy: "17263A", green: "4F7B3E", sage: "517A4F", greenTint: "EDF3EC",
  ink: "1F2937", muted: "6B7280", line: "E3E7EC", zebra: "F6F8FA",
};

export const DEFAULT_BRAND: Brand = {
  name: "KIVU RIDE Ltd",
  tagline: "Beyond Transport. Into the Future.",
  callCenter: "6023",
  phone: "+250 799 526 171",
  email: "administration@kivuride.com",
  address: "Norrsken Kigali House, Kiyovu, Nyarugenge, Kigali, Rwanda",
  website: "www.kivuride.com",
};

// deno-lint-ignore no-explicit-any
type Db = { from: (t: string) => any };

export async function loadBrand(db: Db): Promise<Brand> {
  try {
    const { data } = await db.from("invoice_settings").select("legal_name, phone, email, address, website").limit(1).maybeSingle();
    if (!data) return DEFAULT_BRAND;
    const pick = (v: unknown, d: string | null) => (typeof v === "string" && v.trim() ? v.trim() : d);
    return {
      ...DEFAULT_BRAND,
      name: pick(data.legal_name, DEFAULT_BRAND.name)!,
      phone: pick(data.phone, DEFAULT_BRAND.phone),
      email: pick(data.email, DEFAULT_BRAND.email),
      address: pick(data.address, DEFAULT_BRAND.address),
      website: pick(data.website, DEFAULT_BRAND.website),
    };
  } catch {
    return DEFAULT_BRAND;
  }
}

// The two footer lines every document carries.
export const footerLines = (b: Brand): [string, string] => [
  [b.name, b.address].filter(Boolean).join("  ·  "),
  [`Call Center ${b.callCenter}`, b.phone, b.email, b.website].filter(Boolean).join("  ·  "),
];
