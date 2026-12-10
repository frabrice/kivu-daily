import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { supabase } from './supabase';
import { companyAndSigning } from './driverAgreements';
import { type ContractLang } from './driverContractPdf';
import { ownerAgreementBlob, type OwnerAgreementData, type OwnerModel } from './ownerAgreementPdf';
import { openLegalDoc } from './legalDocs';
import { saveBlob } from '../components/legal/ContractPreview';
import { Label } from '../ui/kit';

// Owner management agreements made in Kivu Daily (Finance and the MD): the
// PDF issued (signed by the MD, stamped) and the copy the owner signs, both
// in the private 'legal-docs' bucket. Uploading the signed copy also files it
// as the owner's management agreement, so "Agreement missing" clears.

export interface OwnerAgreement {
  id: string; number: string; lang: ContractLang; owner_id: string; model: OwnerModel;
  start_date: string; end_date: string; data: OwnerAgreementData;
  issued_file: string; status: 'issued' | 'signed' | 'replaced'; signed_file: string | null; signed_at: string | null; created_at: string;
}

export function useOwnerAgreements() {
  return useQuery({
    queryKey: ['owner-agreements'],
    queryFn: async () => {
      const { data, error } = await supabase.from('owner_agreements').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as OwnerAgreement[];
    },
  });
}

export type OwnerAgreementInput = Omit<OwnerAgreementData, 'company' | 'number' | 'issuedOn'>;

/** The draft, as it would be issued today: marked DRAFT, not signed. */
export async function ownerAgreementDraft(d: OwnerAgreementInput, today: string) {
  const { company } = await companyAndSigning();
  return ownerAgreementBlob({ ...d, company, number: 'DRAFT', issuedOn: today, draft: true }, { signature: null, stamp: null });
}

/** Gives it a number, renders it signed and stamped, stores it, records it, downloads it. */
export async function issueOwnerAgreement(ownerId: string, d: OwnerAgreementInput, today: string) {
  const n = await supabase.rpc('next_owner_agreement_number');
  if (n.error) throw n.error;
  const { company, signing } = await companyAndSigning();
  const data: OwnerAgreementData = { ...d, company, number: n.data as string, issuedOn: today };
  const { blob, name } = await ownerAgreementBlob(data, signing);
  const path = `owner_agreement_issued/${ownerId}/${data.number}-${data.lang}-${Date.now()}.pdf`;
  const up = await supabase.storage.from('legal-docs').upload(path, blob, { contentType: 'application/pdf' });
  if (up.error) throw up.error;
  const r = await supabase.rpc('issue_owner_agreement', { p: { owner_id: ownerId, number: data.number, lang: data.lang, model: data.model, data, issued_file: path } });
  if (r.error) throw r.error;
  saveBlob(blob, name);
  return r.data as string;
}

export async function openOwnerAgreementFile(path: string) {
  const err = await openLegalDoc(path);
  if (err) window.alert(err);
}

export function OwnerAgreementStatus({ a }: { a: OwnerAgreement }) {
  return a.status === 'signed' ? <Label tone="success">Signed by the owner</Label> : a.status === 'issued' ? <Label tone="attention">Waiting for the owner's signature</Label> : <Label tone="neutral">Replaced</Label>;
}

/** Upload the copy the owner signed; it becomes their management agreement on file. */
export function UploadSignedOwnerAgreement({ a, label = 'Upload signed' }: { a: OwnerAgreement; label?: string }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file: File) => {
    const ok = ['application/pdf', 'image/jpeg', 'image/png'].includes(file.type);
    if (!ok) { window.alert('Upload a PDF, or a photo (JPG or PNG) of the signed pages.'); return; }
    if (file.size > 10 * 1024 * 1024) { window.alert('The file is over 10 MB. Scan it smaller, or as a PDF.'); return; }
    setBusy(true);
    const path = `owner_management_agreement/${a.owner_id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
    const up = await supabase.storage.from('legal-docs').upload(path, file, { contentType: file.type });
    const r = up.error ? up : await supabase.rpc('attach_signed_owner_agreement', { p_id: a.id, p_file: path, p_file_name: file.name });
    setBusy(false);
    if (r.error) { window.alert(r.error.message); return; }
    qc.invalidateQueries({ queryKey: ['owner-agreements'] });
    qc.invalidateQueries({ queryKey: ['legal-docs'] });
  };
  return (
    <>
      <button className={a.status === 'issued' ? 'btn-primary' : 'btn-ghost'} disabled={busy} onClick={(e) => { e.stopPropagation(); input.current?.click(); }}><Upload size={14} /> {busy ? 'Uploading…' : label}</button>
      <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) upload(f); }} />
    </>
  );
}
