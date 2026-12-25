// Copies Kivu Daily's own document makers (src/lib) next to Mr. Kivu, so the
// drafts he sends say word for word what Kivu Daily prints. Only the import
// paths change. Run after editing one of them:
//   node scripts/build-mr-kivu-contracts.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const FILES = ['driverContractPdf', 'ownerAgreementPdf', 'staffContractPdf', 'receiptPdf', 'staff', 'rwPayroll'];
const root = new URL('../', import.meta.url);
export const outUrl = (f) => new URL(`supabase/functions/mr-kivu/contracts/${f}.ts`, root);
export function copyOf(f) {
  const src = readFileSync(new URL(`src/lib/${f}.ts`, root), 'utf8').replace(/\r\n/g, '\n');
  return `// @ts-nocheck: a copy of src/lib/${f}.ts, checked there. Do not edit: run node scripts/build-mr-kivu-contracts.mjs\n`
    + src.replace(/import\('\.\/newsletterPdf'\)/g, "import('./pdfmake.ts')").replace(/from '\.\/(\w+)'/g, "from './$1.ts'");
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(new URL('supabase/functions/mr-kivu/contracts/', root), { recursive: true });
  for (const f of FILES) writeFileSync(outUrl(f), copyOf(f));
  console.log(`contracts: ${FILES.length} files copied`);
}
