// Builds Mr. Kivu's handbook into the Edge Function.
// The chapters live in docs/mr-kivu/*.md (edit those, in file-name order);
// this joins them into supabase/functions/mr-kivu/handbook.ts.
// Then deploy: npx supabase functions deploy mr-kivu
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'docs/mr-kivu';
const files = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
const text = files.map((f) => readFileSync(join(dir, f), 'utf8').trim()).join('\n\n---\n\n');
writeFileSync(
  'supabase/functions/mr-kivu/handbook.ts',
  `// Built by scripts/build-mr-kivu-handbook.mjs from docs/mr-kivu/*.md. Do not edit here.\nexport const HANDBOOK: string = ${JSON.stringify(text)};\n`,
);
console.log(`handbook: ${files.length} chapters, ${text.length.toLocaleString()} characters (about ${Math.round(text.length / 4).toLocaleString()} tokens)`);
