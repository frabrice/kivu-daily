import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';

// /apply: the public driver application. No account, no app shell: a
// driver fills it in on their phone in Kinyarwanda, English or French, takes
// photos of their ID, licence and face, accepts the agreement, and sends it.
// The moment they send is the application date. Everything is re-checked on
// the server (submit_driver_application); the photos go to a private bucket
// only Fleet can read.
//
// Phones with little memory often close the browser while the camera is open,
// and the page then starts again. So the answers are kept on the phone as they
// are typed (localStorage) and each photo, made small as soon as it is taken,
// is kept too (IndexedDB): coming back to the page picks up where they were.
// Both are cleared once the application is sent.

type Lang = 'rw' | 'en' | 'fr';
type FileKey = 'id_front' | 'id_back' | 'licence_front' | 'licence_back' | 'photo';

const T = {
  rw: {
    title: 'Saba gutwara imodoka na Kivu Ride', intro: "Uzuza iyi fomu ku giti cyawe. Bizagutwara iminota nka 10. Tegura indangamuntu yawe n'uruhushya rwo gutwara.",
    steps: ['Ibikuranga', 'Aho utuye', 'Uwo twahamagara', 'Uruhushya', 'Amafoto', 'Amasezerano'],
    next: 'Komeza', back: 'Subira inyuma', send: 'Ohereza', sending: 'Birimo koherezwa…', required: 'Uzuza ibisabwa byose',
    f: {
      full_name: "Amazina yombi (nk'uko ari ku ndangamuntu)", phone: 'Telefoni', phone_alt: 'Indi telefoni (si ngombwa)', email: 'Imeri (si ngombwa)', date_of_birth: "Itariki y'amavuko",
      district: 'Akarere', sector: 'Umurenge', cell: 'Akagari', village: 'Umudugudu', address_detail: 'Aho utuye neza (inzu, ikimenyetso kiri hafi)',
      village_chief_name: "Amazina y'umukuru w'umudugudu", village_chief_phone: "Telefoni y'umukuru w'umudugudu",
      emergency_name: 'Amazina y\'uwo twahamagara niba utabonetse', emergency_phone: 'Telefoni ye', emergency_relation: 'Muri iki? (urugero: umuvandimwe, umugore)',
      national_id: "Nimero y'indangamuntu", licence_number: "Nimero y'uruhushya rwo gutwara", licence_category: 'Icyiciro (urugero: B)', licence_expiry: 'Itariki ruzarangiriraho',
      years_driving: 'Umaze imyaka ingahe utwara?', other_apps: 'Wigeze ukorera izindi porogaramu (Yego, Move…)?', heard_from: 'Watumenye ute?',
    },
    files: { id_front: "Indangamuntu (imbere)", id_back: 'Indangamuntu (inyuma)', licence_front: 'Uruhushya (imbere)', licence_back: 'Uruhushya (inyuma, si ngombwa)', photo: "Ifoto y'isura yawe" },
    take: 'Fata cyangwa uhitemo ifoto', change: 'Hindura', photoHint: 'Amafoto agomba gusomeka neza, nta rumuri rwinshi.',
    agreeTitle: "Ingingo z'ingenzi z'amasezerano",
    agree: [
      'Wishyura Kivu Ride buri munsi (cyangwa buri cyumweru) ku giciro twumvikanye, kuri MoMo cyangwa banki za Kivu Ride gusa.',
      'Iminsi itatu ikurikirana utishyura, Kivu Ride ishobora kugusubiza imodoka ako kanya; umwenda ugakomeza kwishyurwa.',
      'Wishyura amande yose wahawe imodoka iri mu maboko yawe ku munsi uyaherewe, cyangwa bukeye bwaho bitarenze.',
      "Wita ku modoka, ntuyiha undi muntu, kandi ntuzimya igikoresho kigaragaza aho iri.",
      "Imodoka iguma i Kigali keretse wahawe uruhushya rwo kujya hanze.",
      'Witwara neza imbere y\'abagenzi, ntutwara wasinze.',
    ],
    agreeNote: "Amasezerano yuzuye uzayasinya umunsi utangira akazi.",
    agreeCheck: "Nasomye kandi nemera izi ngingo; amakuru natanze ni ukuri.", agreeName: 'Andika amazina yawe yombi nk\'umukono',
    thanks: 'Murakoze! Ubusabe bwawe bwakiriwe.', thanksSub: 'Fleet ya Kivu Ride izabusuzuma ikaguhamagara kuri telefoni watanze.',
    errors: { already: "Ubusabe bwa telefoni iyi bwakiriwe uyu munsi. Tuzaguhamagara.", busy: 'Hari benshi barimo kohereza. Ongera ugerageze mu kanya.', upload: "Ifoto ntiyoherejwe. Reba internet wongere ugerageze.", generic: 'Ntibyakunze. Ongera ugerageze.' },
  },
  en: {
    title: 'Apply to drive with Kivu Ride', intro: 'Fill this in yourself. It takes about 10 minutes. Have your national ID and driving licence ready.',
    steps: ['About you', 'Where you live', 'Someone to call', 'Licence', 'Photos', 'Agreement'],
    next: 'Next', back: 'Back', send: 'Send my application', sending: 'Sending…', required: 'Fill in everything required',
    f: {
      full_name: 'Full name (as on your ID)', phone: 'Phone', phone_alt: 'Second phone (optional)', email: 'Email (optional)', date_of_birth: 'Date of birth',
      district: 'District', sector: 'Sector', cell: 'Cell', village: 'Village', address_detail: 'Exact location (house, nearby landmark)',
      village_chief_name: "Village chief's name", village_chief_phone: "Village chief's phone",
      emergency_name: "Name of someone we can call if we can't reach you", emergency_phone: 'Their phone', emergency_relation: 'How are you related? (e.g. brother, wife)',
      national_id: 'National ID number', licence_number: 'Driving licence number', licence_category: 'Category (e.g. B)', licence_expiry: 'Licence expiry date',
      years_driving: 'How many years have you been driving?', other_apps: 'Have you driven for other apps (Yego, Move…)?', heard_from: 'How did you hear about Kivu Ride?',
    },
    files: { id_front: 'National ID (front)', id_back: 'National ID (back)', licence_front: 'Driving licence (front)', licence_back: 'Driving licence (back, optional)', photo: 'A photo of your face' },
    take: 'Take or choose a photo', change: 'Change', photoHint: 'Photos must be sharp and readable, without glare.',
    agreeTitle: 'The main points of the agreement',
    agree: [
      "You pay Kivu Ride every day (or every week) at the agreed rate, only by MoMo or to Kivu Ride's bank accounts.",
      '3 unpaid days in a row and Kivu Ride can take the car back at once; what you owe stays due.',
      'You pay every fine given while the car is with you the day you get it, or the next day at the latest.',
      "You take care of the car, never let anyone else drive it, and never switch off its tracker.",
      'The car stays in Kigali unless you are given permission to leave.',
      'You behave professionally with passengers and never drive after drinking.',
    ],
    agreeNote: 'You sign the full agreement on the day you start working.',
    agreeCheck: 'I have read and accept these points, and the information I gave is true.', agreeName: 'Type your full name as your signature',
    thanks: 'Thank you! Your application was received.', thanksSub: "Kivu Ride's Fleet team will review it and call you on the phone you gave.",
    errors: { already: 'An application from this phone was already received today. We will call you.', busy: 'Many people are applying right now. Try again in a moment.', upload: "A photo didn't upload. Check your connection and try again.", generic: "That didn't work. Please try again." },
  },
  fr: {
    title: 'Postuler comme chauffeur chez Kivu Ride', intro: "Remplissez ce formulaire vous-même. Comptez environ 10 minutes. Préparez votre carte d'identité et votre permis.",
    steps: ['Vous', 'Domicile', 'Personne à contacter', 'Permis', 'Photos', 'Contrat'],
    next: 'Suivant', back: 'Retour', send: 'Envoyer ma candidature', sending: 'Envoi…', required: 'Remplissez tous les champs obligatoires',
    f: {
      full_name: "Nom complet (comme sur la carte d'identité)", phone: 'Téléphone', phone_alt: 'Autre téléphone (facultatif)', email: 'E-mail (facultatif)', date_of_birth: 'Date de naissance',
      district: 'District', sector: 'Secteur', cell: 'Cellule', village: 'Village', address_detail: 'Adresse précise (maison, repère proche)',
      village_chief_name: 'Nom du chef de village', village_chief_phone: 'Téléphone du chef de village',
      emergency_name: "Nom d'une personne à appeler si on ne vous joint pas", emergency_phone: 'Son téléphone', emergency_relation: 'Lien de parenté (ex. frère, épouse)',
      national_id: "Numéro de carte d'identité", licence_number: 'Numéro du permis de conduire', licence_category: 'Catégorie (ex. B)', licence_expiry: "Date d'expiration du permis",
      years_driving: "Depuis combien d'années conduisez-vous ?", other_apps: 'Avez-vous conduit pour d\'autres applications (Yego, Move…) ?', heard_from: 'Comment avez-vous connu Kivu Ride ?',
    },
    files: { id_front: "Carte d'identité (recto)", id_back: "Carte d'identité (verso)", licence_front: 'Permis (recto)', licence_back: 'Permis (verso, facultatif)', photo: 'Une photo de votre visage' },
    take: 'Prendre ou choisir une photo', change: 'Changer', photoHint: 'Les photos doivent être nettes et lisibles, sans reflet.',
    agreeTitle: 'Les points principaux du contrat',
    agree: [
      'Vous versez à Kivu Ride chaque jour (ou chaque semaine) le montant convenu, uniquement par MoMo ou sur les comptes bancaires de Kivu Ride.',
      '3 jours impayés de suite et Kivu Ride peut reprendre le véhicule immédiatement ; la dette reste due.',
      'Vous payez toute amende reçue pendant que le véhicule est sous votre garde le jour même, ou le lendemain au plus tard.',
      "Vous prenez soin du véhicule, ne le confiez à personne d'autre et n'éteignez jamais son traceur.",
      'Le véhicule reste à Kigali sauf autorisation de sortie.',
      "Vous êtes professionnel avec les passagers et ne conduisez jamais après avoir bu.",
    ],
    agreeNote: 'Vous signerez le contrat complet le jour où vous commencez.',
    agreeCheck: "J'ai lu et j'accepte ces points, et les informations données sont exactes.", agreeName: 'Tapez votre nom complet comme signature',
    thanks: 'Merci ! Votre candidature a bien été reçue.', thanksSub: "L'équipe Fleet de Kivu Ride l'examinera et vous appellera au numéro indiqué.",
    errors: { already: "Une candidature de ce numéro a déjà été reçue aujourd'hui. Nous vous appellerons.", busy: 'Beaucoup de candidatures en ce moment. Réessayez dans un instant.', upload: "Une photo n'a pas pu être envoyée. Vérifiez votre connexion et réessayez.", generic: "Ça n'a pas marché. Réessayez." },
  },
};

type Field = keyof typeof T.en.f;
const STEP_FIELDS: { k: Field; req?: boolean; type?: string; mode?: 'tel' | 'numeric' | 'email' }[][] = [
  [{ k: 'full_name', req: true }, { k: 'phone', req: true, mode: 'tel' }, { k: 'phone_alt', mode: 'tel' }, { k: 'email', mode: 'email' }, { k: 'date_of_birth', type: 'date' }],
  [{ k: 'district', req: true }, { k: 'sector', req: true }, { k: 'cell', req: true }, { k: 'village', req: true }, { k: 'address_detail', req: true }, { k: 'village_chief_name' }, { k: 'village_chief_phone', req: true, mode: 'tel' }],
  [{ k: 'emergency_name', req: true }, { k: 'emergency_phone', req: true, mode: 'tel' }, { k: 'emergency_relation', req: true }],
  [{ k: 'national_id', req: true, mode: 'numeric' }, { k: 'licence_number', req: true }, { k: 'licence_category', req: true }, { k: 'licence_expiry', type: 'date' }, { k: 'years_driving', mode: 'numeric' }, { k: 'other_apps' }, { k: 'heard_from' }],
];
const FILES: { k: FileKey; req: boolean }[] = [
  { k: 'id_front', req: true }, { k: 'id_back', req: true }, { k: 'licence_front', req: true }, { k: 'licence_back', req: false }, { k: 'photo', req: true },
];

/** Phone photos are large: scale to 1600px and send as JPEG. */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/heic' || file.type === 'image/heif') return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close(); // free the full-size picture at once: low-memory phones need it
    return await new Promise<Blob>((res) => c.toBlob((b) => res(b ?? file), 'image/jpeg', 0.85));
  } catch { return file; }
}

/** Keeps the answers and photos on the phone until the application is sent. */
const SAVE_KEY = 'kivu-apply-v1';
interface Saved { lang: Lang; step: number; v: Record<string, string>; agreed: boolean }
function loadSaved(): Saved | null {
  try { const x = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null'); return x && typeof x === 'object' ? x as Saved : null; } catch { return null; }
}
function photoStore<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((res) => {
    try {
      const open = indexedDB.open('kivu-apply', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('photos');
      open.onerror = () => res(undefined);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('photos', mode);
        const req = run(tx.objectStore('photos'));
        tx.oncomplete = () => { db.close(); res(req ? req.result : undefined); };
        tx.onerror = tx.onabort = () => { db.close(); res(undefined); };
      };
    } catch { res(undefined); }
  });
}
const savePhoto = (k: FileKey, f: File) => photoStore('readwrite', (s) => { s.put(f, k); });
const dropPhoto = (k: FileKey) => photoStore('readwrite', (s) => { s.delete(k); });
const clearPhotos = () => photoStore('readwrite', (s) => { s.clear(); });
async function loadPhotos(): Promise<Partial<Record<FileKey, File>>> {
  const out: Partial<Record<FileKey, File>> = {};
  for (const f of FILES) {
    const x = await photoStore<File>('readonly', (s) => s.get(f.k));
    if (x instanceof Blob && x.size > 0) out[f.k] = x instanceof File ? x : new File([x], `${f.k}.jpg`, { type: (x as Blob).type });
  }
  return out;
}

export default function ApplyPage() {
  const saved = useRef(loadSaved()).current;
  const [lang, setLang] = useState<Lang>(saved?.lang ?? 'rw');
  const t = T[lang];
  const [step, setStep] = useState(Math.min(Math.max(saved?.step ?? 0, 0), 4));
  const [v, setV] = useState<Record<string, string>>(saved?.v ?? {});
  const [files, setFiles] = useState<Partial<Record<FileKey, File>>>({});
  const [agreed, setAgreed] = useState(saved?.agreed ?? false);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  // Bring back the photos taken before the page was closed.
  useEffect(() => { loadPhotos().then((p) => { if (Object.keys(p).length) setFiles((cur) => ({ ...p, ...cur })); }); }, []);
  // Keep the answers as they are typed.
  useEffect(() => {
    if (done) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ lang, step, v, agreed })); } catch { /* storage full or blocked: the form still works */ }
  }, [lang, step, v, agreed, done]);
  const [shrinking, setShrinking] = useState<FileKey | null>(null);
  const pick = async (k: FileKey, x: File) => {
    setShrinking(k);
    const b = await shrink(x);
    const f = b === x ? x : new File([b], `${k}.jpg`, { type: 'image/jpeg' });
    setFiles((p) => ({ ...p, [k]: f }));
    setShrinking(null);
    savePhoto(k, f);
  };
  const previews = useMemo(() => Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f ? URL.createObjectURL(f) : ''])), [files]);

  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const stepOk = (s: number) => {
    if (s < 4) return STEP_FIELDS[s].every((f) => !f.req || (v[f.k] ?? '').trim()) && (s !== 0 || (v.phone ?? '').replace(/\D/g, '').length >= 9);
    if (s === 4) return FILES.every((f) => !f.req || files[f.k]);
    return agreed && (v.agreement_name ?? '').trim().length >= 3;
  };
  const go = (d: number) => {
    if (d > 0 && !stepOk(step)) { setError(t.required); return; }
    setError(''); setStep((s) => s + d); window.scrollTo({ top: 0 });
  };

  const send = async () => {
    if (!stepOk(5)) { setError(t.required); return; }
    setSending(true); setError('');
    const folder = `incoming/${crypto.randomUUID()}`;
    const paths: Partial<Record<FileKey, string>> = {};
    for (const f of FILES) {
      const file = files[f.k];
      if (!file) continue;
      // Made small when picked; only something larger (a PDF stays as it is) goes through again.
    const blob = file.type === 'image/jpeg' && file.size < 1_200_000 ? file : await shrink(file);
      const ext = blob.type === 'image/jpeg' ? 'jpg' : (file.name.split('.').pop() ?? 'bin').toLowerCase();
      const path = `${folder}/${f.k}.${ext}`;
      const { error: up } = await supabase.storage.from('driver-applications').upload(path, blob, { contentType: blob.type || file.type });
      if (up) { setSending(false); setError(t.errors.upload); return; }
      paths[f.k] = path;
    }
    const { error: err } = await supabase.rpc('submit_driver_application', { p: { ...v, lang, files: paths } });
    setSending(false);
    if (err) {
      setError(err.message.includes('already sent') ? t.errors.already : err.message.includes('busy') ? t.errors.busy : /missing|phone/.test(err.message) ? t.required : t.errors.generic);
      return;
    }
    try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
    clearPhotos();
    setDone(true); window.scrollTo({ top: 0 });
  };

  const inputCls = 'w-full rounded-xl border border-[#D5DCE4] bg-white px-3.5 h-12 text-[16px] text-[#17263A] outline-none focus:border-[#4F7B3E] focus:ring-2 focus:ring-[#4F7B3E]/20';

  return (
    <div className="min-h-screen bg-[#F4F6F3] text-[#17263A]">
      <div className="mx-auto max-w-lg px-4 pb-16">
        <header className="flex items-center justify-between py-4">
          <div className="flex items-center gap-2.5">
            <img src="/logo-192.png" alt="" className="h-10 w-10 rounded-lg" />
            <span className="font-semibold">Kivu Ride</span>
          </div>
          <div className="flex rounded-full bg-white p-0.5 shadow-sm">
            {(['rw', 'en', 'fr'] as Lang[]).map((l) => (
              <button key={l} onClick={() => setLang(l)} className={`h-8 rounded-full px-3 text-sm font-medium ${lang === l ? 'bg-[#17263A] text-white' : 'text-[#5B6B7F]'}`}>{l === 'rw' ? 'RW' : l.toUpperCase()}</button>
            ))}
          </div>
        </header>

        {done ? (
          <div className="mt-10 rounded-2xl bg-white p-6 text-center shadow-sm">
            <CheckCircle2 className="mx-auto text-[#4F7B3E]" size={48} />
            <h1 className="mt-3 text-xl font-semibold">{t.thanks}</h1>
            <p className="mt-2 text-[#5B6B7F]">{t.thanksSub}</p>
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-semibold leading-tight">{t.title}</h1>
            {step === 0 && <p className="mt-1.5 text-[#5B6B7F]">{t.intro}</p>}
            <div className="mt-4 flex gap-1">
              {t.steps.map((s, i) => <div key={s} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-[#4F7B3E]' : 'bg-[#D5DCE4]'}`} />)}
            </div>
            <p className="mt-2 text-sm font-medium text-[#4F7B3E]">{step + 1}/6 · {t.steps[step]}</p>

            <div className="mt-3 space-y-3 rounded-2xl bg-white p-4 shadow-sm">
              {step < 4 && STEP_FIELDS[step].map((f) => (
                <label key={f.k} className="block">
                  <span className="mb-1 block text-sm font-medium text-[#3A4A5E]">{t.f[f.k]}{f.req && <span className="text-[#C0392B]"> *</span>}</span>
                  <input className={inputCls} type={f.type ?? (f.mode === 'email' ? 'email' : 'text')} inputMode={f.mode === 'tel' ? 'tel' : f.mode === 'numeric' ? 'numeric' : undefined}
                    value={v[f.k] ?? ''} onChange={(e) => set(f.k, f.k === 'years_driving' ? e.target.value.replace(/\D/g, '').slice(0, 2) : e.target.value)} autoComplete="off" />
                </label>
              ))}

              {step === 4 && <>
                <p className="text-sm text-[#5B6B7F]">{t.photoHint}</p>
                {FILES.map((f) => (
                  <div key={f.k} className="flex items-center gap-3 rounded-xl border border-[#E3E8EE] p-2.5">
                    <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#F0F3F6]">
                      {files[f.k] ? (files[f.k]!.type.startsWith('image/') ? <img src={previews[f.k]} alt="" className="h-full w-full object-cover" /> : <span className="text-xs">PDF</span>) : <Camera className="text-[#9AA7B6]" size={22} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{t.files[f.k]}{f.req && <span className="text-[#C0392B]"> *</span>}</p>
                      <div className="mt-1 flex items-center gap-2">
                        <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#17263A] px-3 text-sm font-medium text-white">
                          {shrinking === f.k ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />}{files[f.k] ? t.change : t.take}
                          {/* no capture=: the phone offers camera or gallery, and a photo taken earlier can be used */}
                          <input type="file" accept="image/*,application/pdf" className="hidden" disabled={shrinking !== null}
                            onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) pick(f.k, x); }} />
                        </label>
                        {files[f.k] && <button aria-label="remove" className="h-9 w-9 rounded-lg text-[#5B6B7F]" onClick={() => { setFiles((p) => { const n = { ...p }; delete n[f.k]; return n; }); dropPhoto(f.k); }}><X size={16} className="mx-auto" /></button>}
                      </div>
                    </div>
                  </div>
                ))}
              </>}

              {step === 5 && <>
                <p className="font-semibold">{t.agreeTitle}</p>
                <ul className="space-y-2">
                  {t.agree.map((x) => <li key={x} className="flex gap-2 text-[15px] leading-snug"><CheckCircle2 size={18} className="mt-0.5 shrink-0 text-[#4F7B3E]" />{x}</li>)}
                </ul>
                <p className="text-sm text-[#5B6B7F]">{t.agreeNote}</p>
                <label className="flex items-start gap-3 rounded-xl bg-[#F4F6F3] p-3">
                  <input type="checkbox" className="mt-1 h-5 w-5 accent-[#4F7B3E]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                  <span className="text-[15px]">{t.agreeCheck}</span>
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-[#3A4A5E]">{t.agreeName} <span className="text-[#C0392B]">*</span></span>
                  <input className={`${inputCls} italic`} value={v.agreement_name ?? ''} onChange={(e) => set('agreement_name', e.target.value)} placeholder={v.full_name ?? ''} />
                </label>
              </>}
            </div>

            {error && <p className="mt-3 rounded-xl bg-[#FDECEA] px-3 py-2.5 text-sm text-[#B03A2E]">{error}</p>}

            <div className="mt-4 flex gap-2">
              {step > 0 && <button onClick={() => go(-1)} disabled={sending} className="flex h-12 items-center gap-1 rounded-xl bg-white px-4 font-medium shadow-sm"><ChevronLeft size={18} />{t.back}</button>}
              {step < 5
                ? <button onClick={() => go(1)} className="flex h-12 flex-1 items-center justify-center gap-1 rounded-xl bg-[#4F7B3E] font-semibold text-white">{t.next}<ChevronRight size={18} /></button>
                : <button onClick={send} disabled={sending} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#4F7B3E] font-semibold text-white disabled:opacity-60">{sending ? <><Loader2 size={18} className="animate-spin" />{t.sending}</> : t.send}</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
