// Puts the team's own presentations in their private place (never in the code).
//   node scripts/presentations/build.mjs            makes .team-presentations/
//   node scripts/presentations/upload-team.mjs      writes the list as SQL and says how to upload
// The commands need Administration's yes: they change the live database.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const DIR = '.team-presentations';
const list = JSON.parse(readFileSync(`${DIR}/list.json`, 'utf8'));
for (const d of list) for (const f of ['index.html', d.info.file, ...d.info.slides.map((_, i) => `${i + 1}.jpg`)]) if (!existsSync(`${DIR}/${d.id}/${f}`)) throw new Error(`${d.id}/${f} is missing: build first`);
const q = (s) => `'${String(s).replaceAll("'", "''")}'`, arr = (a) => (a.length ? `array[${a.map(q).join(', ')}]` : `'{}'::text[]`);
writeFileSync(`${DIR}/list.sql`, `begin;
insert into public.team_presentations (id, sort, everyone, departments, duties, info) values
${list.map((d) => `(${q(d.id)}, ${d.sort}, ${d.everyone}, ${arr(d.departments)}, ${arr(d.duties)}, ${q(JSON.stringify(d.info))}::jsonb)`).join(',\n')}
on conflict (id) do update set sort = excluded.sort, everyone = excluded.everyone, departments = excluded.departments, duties = excluded.duties, info = excluded.info, updated_at = now();
delete from public.team_presentations where id not in (${list.map((d) => q(d.id)).join(', ')});
commit;
`);
// The words themselves, kept in the same private place: no row in the table, so nobody can open them from the app.
mkdirSync(`${DIR}/_source`, { recursive: true });
for (const f of ['decks-4.mjs', 'rw-4.mjs']) cpSync(`scripts/presentations/${f}`, `${DIR}/_source/${f}.txt`);
console.log(`${list.length} presentations ready.
1. npx supabase storage cp -r ${DIR}/<id> ss:///team-presentations/ --experimental   (each folder, and _source)
2. npx supabase db query --linked -f ${DIR}/list.sql`);
