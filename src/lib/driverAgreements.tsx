import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, FileSignature, Upload } from 'lucide-react';
import { supabase } from './supabase';
import { ContractData, ContractLang, CONTRACT_LANGS, driverContractBlob } from './driverContractPdf';
import { Label } from '../ui/kit';

// Driver agreements kept on file: every agreement issued (already signed by
// the MD and stamped) is stored in the driver-agreements bucket, and the
// copy the driver signs is uploaded back next to it.

export interface DriverAgreement {
  id: string; number: string; lang: ContractLang; driver_name: string; driver_phone: string | null;
  driver_id: string | null; application_id: string | null; data: ContractData;
  issued_file: string; status: 'issued' | 'signed' | 'replaced'; signed_file: string | null; signed_at: string | null; created_at: string;
}

export function useDriverAgreements() {
  return useQuery({
    queryKey: ['driver-agreements'],
    queryFn: async () => {
      const { data, error } = await supabase.from('driver_agreements').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as DriverAgreement[];
    },
  });
}

/** The company details and the MD's signature and stamp. */
export async function companyAndSigning() {
  const [company, signing] = await Promise.all([supabase.rpc('agreement_company'), supabase.from('company_signing').select('key, image')]);
  const c = (company.data ?? {}) as Record<string, string | null>;
  const img = Object.fromEntries((signing.data ?? []).map((r: { key: string; image: string }) => [r.key, r.image]));
  return {
    company: { legal_name: c.legal_name ?? 'KIVU RIDE Ltd', tin: c.tin ?? '', address: c.address ?? 'Kigali, Rwanda', phone: c.phone ?? '', email: c.email ?? '', website: c.website ?? '' },
    signing: { signature: (img.md_signature as string) ?? null, stamp: (img.company_stamp as string) ?? null },
  };
}

function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Renders the agreement, stores it, records it, and downloads it. */
export async function issueDriverAgreement(d: Omit<ContractData, 'company'>, link: { driverId?: string | null; applicationId?: string | null }) {
  const { company, signing } = await companyAndSigning();
  const data: ContractData = { ...d, company };
  const { blob, name } = await driverContractBlob(data, signing);
  const path = `issued/${data.number}-${data.lang}-${Date.now()}.pdf`;
  const up = await supabase.storage.from('driver-agreements').upload(path, blob, { contentType: 'application/pdf' });
  if (up.error) throw up.error;
  const r = await supabase.rpc('issue_driver_agreement', { p: {
    number: data.number, lang: data.lang, driver_name: data.driver.full_name, driver_phone: data.driver.phone,
    driver_id: link.driverId ?? null, application_id: link.applicationId ?? null, data, issued_file: path,
  } });
  if (r.error) throw r.error;
  saveBlob(blob, name);
  return r.data as string;
}

export async function openAgreementFile(path: string) {
  const w = window.open('', '_blank');
  const { data, error } = await supabase.storage.from('driver-agreements').createSignedUrl(path, 600);
  if (error || !data) { w?.close(); window.alert(error?.message ?? 'Could not open the file'); return; }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

const dmy = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const langName = (l: ContractLang) => CONTRACT_LANGS.find((x) => x.key === l)?.label ?? l;

/** The upload button for the copy the driver signed. */
export function UploadSigned({ a, label = 'Upload the signed copy' }: { a: DriverAgreement; label?: string }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file: File) => {
    const ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : null;
    if (!ext) { window.alert('Upload a PDF, or a photo (JPG or PNG) of the signed pages.'); return; }
    if (file.size > 10 * 1024 * 1024) { window.alert('The file is over 10 MB. Scan it smaller, or as a PDF.'); return; }
    setBusy(true);
    const path = `signed/${a.number}-${Date.now()}.${ext}`;
    const up = await supabase.storage.from('driver-agreements').upload(path, file, { contentType: file.type });
    const r = up.error ? up : await supabase.rpc('attach_signed_driver_agreement', { p_id: a.id, p_file: path });
    setBusy(false);
    if (r.error) { window.alert(r.error.message); return; }
    qc.invalidateQueries({ queryKey: ['driver-agreements'] });
  };
  return (
    <>
      <button className={a.status === 'issued' ? 'btn-primary' : 'btn-ghost'} disabled={busy} onClick={(e) => { e.stopPropagation(); input.current?.click(); }}><Upload size={14} /> {busy ? 'Uploading…' : label}</button>
      <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) upload(f); }} />
    </>
  );
}

export function AgreementStatus({ a }: { a: DriverAgreement }) {
  return a.status === 'signed' ? <Label tone="success">Signed by the driver</Label> : a.status === 'issued' ? <Label tone="attention">Waiting for the driver's signature</Label> : <Label tone="neutral">Replaced</Label>;
}

/** One stored agreement: download what was issued, upload or see the signed copy. */
export function AgreementRow({ a }: { a: DriverAgreement }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2">
      <FileSignature size={15} className="text-fg-muted" />
      <span className="font-medium">{a.number}</span>
      <span className="text-caption text-fg-muted">{langName(a.lang)} · issued {dmy(a.created_at)}</span>
      <AgreementStatus a={a} />
      <span className="flex-1" />
      <button className="btn-ghost" onClick={() => openAgreementFile(a.issued_file)}><Download size={14} /> Issued</button>
      {a.signed_file && <button className="btn-ghost" onClick={() => openAgreementFile(a.signed_file!)}><Eye size={14} /> Signed copy</button>}
      {a.status !== 'replaced' && <UploadSigned a={a} label={a.signed_file ? 'Replace signed copy' : 'Upload the signed copy'} />}
    </div>
  );
}
