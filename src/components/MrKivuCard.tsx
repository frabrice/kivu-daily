import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Car, Check, Download, FileSpreadsheet, FileText, Loader2, Paperclip, UserPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';

// A form Mr. Kivu filled in (mr-kivu/actions.ts). He never saves: the person
// checks the fields here and presses Save, and it is saved exactly like the
// Add driver / Add vehicle forms, with their own permissions. The photo they
// sent him (if still in this tab) is filed as the driver's or car's document.

export type FormCardData = {
  kind: 'driver' | 'car';
  fields: Record<string, string>;
  photo: 'id' | 'driving_license' | 'vehicle_yellow_card' | null;
  unsure?: string;
  duplicates?: string[];
};
// A PDF or Excel file Mr. Kivu made (mr-kivu/files-run.ts): a download link that works for an hour.
export type FileCardData = {
  kind: 'file';
  name: string;
  title: string;
  format: 'pdf' | 'xlsx';
  rows: number;
  capped?: boolean;
  url: string;
  expires_at: string;
  left_out?: string[];
  /** A document, not a list of rows: what it is ("Draft, not signed"). */
  note?: string;
};
export type CardData = FormCardData | FileCardData;
export type Saved = { id: string; label: string };

const CARD_RE = /\[\[mk-card:([^\]]*)\]\]/g;

// Split an answer into its text and the forms in it. A marker still arriving
// (no closing brackets yet) is hidden until it is whole.
export function splitCards(content: string): { text: string; cards: CardData[] } {
  const cards: CardData[] = [];
  let text = content.replace(CARD_RE, (_, enc: string) => {
    try { cards.push(JSON.parse(decodeURIComponent(enc)) as CardData); } catch { /* broken marker */ }
    return '';
  });
  const open = text.indexOf('[[mk-card:');
  if (open >= 0) text = text.slice(0, open);
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), cards };
}

// What the model sees of a form in the history: what it was, not the details.
export const cardsForWire = (content: string, saved?: Record<number, Saved>) => {
  let n = -1;
  return content.replace(CARD_RE, (_, enc: string) => {
    n += 1;
    try {
      const c = JSON.parse(decodeURIComponent(enc)) as CardData;
      if (c.kind === 'file') return `[I made the file ${c.name} (${c.note ?? `${c.rows} rows`}) and showed its download button]`;
      const what = c.kind === 'driver' ? `Add driver form for ${c.fields.full_name}` : `Add vehicle form for ${c.fields.plate_number}`;
      return `[I showed the ${what}; ${saved?.[n] ? 'they saved it' : 'not saved yet'}]`;
    } catch { return ''; }
  });
};

const DRIVER_FIELDS: { key: string; label: string; type?: string; half?: boolean }[] = [
  { key: 'full_name', label: 'Full name' },
  { key: 'phone', label: 'Phone', half: true },
  { key: 'phone_alt', label: 'Second phone', half: true },
  { key: 'national_id', label: 'National ID number', half: true },
  { key: 'date_of_birth', label: 'Date of birth', type: 'date', half: true },
  { key: 'license_number', label: 'Driving license no.', half: true },
  { key: 'license_expiry', label: 'License expires', type: 'date', half: true },
  { key: 'email', label: 'Email', half: true },
];
const CAR_FIELDS: { key: string; label: string; type?: string; half?: boolean }[] = [
  { key: 'plate_number', label: 'Plate', half: true },
  { key: 'color', label: 'Color', half: true },
  { key: 'make', label: 'Make', half: true },
  { key: 'model', label: 'Model', half: true },
  { key: 'year', label: 'Year', type: 'number', half: true },
  { key: 'chassis_number', label: 'Chassis number', half: true },
];
const PHOTO_LABEL = { id: 'National ID', driving_license: 'Driving license', vehicle_yellow_card: 'Yellow card' } as const;

export default function MrKivuCard(props: { card: CardData; photo: File | null; saved?: Saved; onSaved: (s: Saved) => void }) {
  const { card } = props;
  return card.kind === 'file' ? <FileCard card={card} /> : <FormCard {...props} card={card} />;
}

function FileCard({ card }: { card: FileCardData }) {
  const until = new Date(card.expires_at);
  const [now, setNow] = useState(() => Date.now());
  const expired = now >= until.getTime();
  const Icon = card.format === 'pdf' ? FileText : FileSpreadsheet;
  return (
    <div className="mt-2 rounded-2xl border border-line bg-surface/70 p-3 flex items-center gap-3">
      <span className="w-10 h-10 rounded-xl bg-brand/10 text-brand flex items-center justify-center shrink-0"><Icon size={20} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-semibold truncate" title={card.name}>{card.title || card.name}</p>
        <p className="text-caption text-fg-muted">
          {card.format === 'pdf' ? 'PDF' : 'Excel'} · {card.note ?? `${card.rows.toLocaleString('en-US')} ${card.rows === 1 ? 'row' : 'rows'}`}{card.capped ? ' (the first 5,000)' : ''} · {expired ? 'link expired: ask me again' : `link works until ${until.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}
        </p>
        {!!card.left_out?.length && <p className="text-caption text-fg-subtle">Left out (driver money): {card.left_out.join(', ')}</p>}
      </div>
      {expired
        ? <span className="text-caption text-fg-subtle">Expired</span>
        : <a href={card.url} download={card.name} onClick={() => setTimeout(() => setNow(Date.now()), 0)} className="btn-primary text-caption shrink-0" data-no-mrkivu><Download size={14} /> Download</a>}
    </div>
  );
}

function FormCard({ card, photo, saved, onSaved }: {
  card: FormCardData;
  photo: File | null;
  saved?: Saved;
  onSaved: (s: Saved) => void;
}) {
  const { profile } = useAuth();
  const [f, setF] = useState<Record<string, string>>(() => ({ ...card.fields, gender: card.fields.gender ?? '' }));
  const [keepPhoto, setKeepPhoto] = useState(!!photo && !!card.photo);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const isDriver = card.kind === 'driver';
  const dupCar = !isDriver && (card.duplicates?.length ?? 0) > 0;
  const missing = isDriver ? [!f.full_name?.trim() && 'full name', !f.phone?.trim() && 'phone'].filter(Boolean) : [!f.plate_number?.trim() && 'plate'].filter(Boolean);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    if (missing.length || dupCar || busy || !profile) return;
    setBusy(true); setErr('');
    const id = crypto.randomUUID();
    const file = keepPhoto ? photo : null;
    let photoNote = '';
    if (isDriver) {
      const extra = [f.national_id && `National ID: ${f.national_id}`, f.date_of_birth && `Born: ${f.date_of_birth}`].filter(Boolean).join(' · ');
      const { error } = await supabase.from('drivers').insert({
        id, full_name: f.full_name.trim(), phone: f.phone.trim(), phone_alt: f.phone_alt?.trim() || null, email: f.email?.trim() || null,
        gender: f.gender || null, license_number: f.license_number?.trim() || null, license_expiry: f.license_expiry || null,
        stage: 'applying', model: 'solo_car', created_by: profile.id,
        notes: [extra, 'Added through Mr. Kivu.'].filter(Boolean).join('\n'),
      });
      if (error) { setBusy(false); setErr(error.message); return; }
      if (file && card.photo && card.photo !== 'vehicle_yellow_card') {
        const path = `drivers/${id}/${card.photo}-${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
        const up = await supabase.storage.from('documents').upload(path, file, { contentType: file.type || undefined });
        const doc = up.error ? up.error : (await supabase.from('driver_documents').upsert(
          { driver_id: id, doc_type: card.photo, file_url: path, file_name: file.name, uploaded_by: profile.id, uploaded_at: new Date().toISOString() },
          { onConflict: 'driver_id,doc_type' })).error;
        if (doc) photoNote = ` The photo wasn't filed (${doc.message}): add it on their page.`;
      }
    } else {
      const { error } = await supabase.rpc('create_vehicle_with_inspection', {
        p: { id, plate_number: f.plate_number.trim(), make: f.make?.trim() || '', model: f.model?.trim() || '', color: f.color?.trim() || '',
          notes: [f.owner_on_card && `Owner on the yellow card: ${f.owner_on_card}`, 'Added through Mr. Kivu.'].filter(Boolean).join('\n') },
        d: null,
      });
      if (error) { setBusy(false); setErr(error.message); return; }
      const year = Number(f.year);
      if (year || f.chassis_number?.trim()) {
        await supabase.from('vehicles').update({ year: Number.isInteger(year) && year > 1980 ? year : null, chassis_number: f.chassis_number?.trim().toUpperCase() || null }).eq('id', id);
      }
      if (file) {
        const path = `vehicle_yellow_card/${id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
        const up = await supabase.storage.from('legal-docs').upload(path, file, { contentType: file.type || undefined });
        const doc = up.error ?? (await supabase.rpc('add_vehicle_document', { p_vehicle: id, p_kind: 'vehicle_yellow_card', d: { file_path: path, file_name: file.name } })).error;
        if (doc) photoNote = ` The yellow card wasn't filed (${doc.message}): add it on the car's page.`;
      }
    }
    setBusy(false);
    if (photoNote) setErr(photoNote.trim());
    onSaved({ id, label: isDriver ? f.full_name.trim() : f.plate_number.trim().toUpperCase() });
  }

  if (saved) {
    return (
      <div className="mt-2 rounded-2xl border border-success/30 bg-success/5 px-3.5 py-3 text-body flex items-center gap-2.5 mk-in">
        <Check size={16} className="text-success shrink-0" />
        <span className="flex-1 min-w-0">
          {isDriver ? 'Driver' : 'Car'} <b>{saved.label}</b> saved.{' '}
          <Link to={isDriver ? `/fleet/drivers/${saved.id}` : `/fleet/cars/${saved.id}`} className="text-accent-fg underline underline-offset-2">Open {isDriver ? 'their page' : 'the car'}</Link>
          {err && <span className="block text-caption text-warning mt-0.5">{err}</span>}
        </span>
      </div>
    );
  }

  const fields = isDriver ? DRIVER_FIELDS : CAR_FIELDS;
  return (
    <div className="mt-2 rounded-2xl border border-line bg-surface/80 p-3.5 mk-in">
      <p className="flex items-center gap-2 text-ui font-semibold">
        {isDriver ? <UserPlus size={15} className="text-accent-fg" /> : <Car size={15} className="text-accent-fg" />}
        {isDriver ? 'New driver' : 'New car'} <span className="text-caption font-normal text-fg-muted">· check, then Save</span>
      </p>
      {(card.duplicates?.length ?? 0) > 0 && (
        <p className="mt-2 text-small text-warning flex gap-1.5"><AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span>{dupCar ? 'Already in Fleet: ' : 'Maybe already in Fleet: '}{card.duplicates!.join('; ')}</span></p>
      )}
      {card.unsure && <p className="mt-1.5 text-small text-fg-muted flex gap-1.5"><AlertTriangle size={13} className="mt-0.5 shrink-0 text-warning" /><span>Not sure: {card.unsure}</span></p>}
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {fields.map((x) => (
          <label key={x.key} className={x.half ? '' : 'col-span-2'}>
            <span className="block text-caption text-fg-muted mb-0.5">{x.label}{((isDriver && (x.key === 'full_name' || x.key === 'phone')) || x.key === 'plate_number') && <span className="text-danger"> *</span>}</span>
            <input type={x.type ?? 'text'} value={f[x.key] ?? ''} onChange={(e) => set(x.key, e.target.value)} className="input py-1.5 text-small" />
          </label>
        ))}
        {isDriver && (
          <label>
            <span className="block text-caption text-fg-muted mb-0.5">Gender</span>
            <select value={f.gender} onChange={(e) => set('gender', e.target.value)} className="input py-1.5 text-small">
              <option value="">—</option><option value="female">Female</option><option value="male">Male</option>
            </select>
          </label>
        )}
        {!isDriver && f.owner_on_card && <p className="col-span-2 text-caption text-fg-muted">Owner on the yellow card: {f.owner_on_card} (kept in the car's notes; link the owner on the car's page).</p>}
      </div>
      {card.photo && (
        photo
          ? <label className="mt-2.5 flex items-center gap-2 text-small"><input type="checkbox" checked={keepPhoto} onChange={(e) => setKeepPhoto(e.target.checked)} />
              <Paperclip size={13} className="text-fg-muted" /> File the photo as their {PHOTO_LABEL[card.photo]}</label>
          : <p className="mt-2.5 text-caption text-fg-muted">The photo is no longer in this tab: add the {PHOTO_LABEL[card.photo]} on the page after saving.</p>
      )}
      <p className="mt-2 text-caption text-fg-subtle">{isDriver ? 'They are added as Applying, without a car. Put them on a car from their page.' : 'Owner, driver and handover dates are set on the car’s page.'}</p>
      {err && <p className="mt-1.5 text-small text-danger">{err}</p>}
      <div className="mt-2.5 flex items-center justify-end gap-2">
        {missing.length > 0 && <span className="text-caption text-fg-muted mr-auto">Still needed: {missing.join(', ')}</span>}
        <button className="btn-primary py-1.5" disabled={busy || missing.length > 0 || dupCar} onClick={() => void save()}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save {isDriver ? 'driver' : 'car'}
        </button>
      </div>
    </div>
  );
}
