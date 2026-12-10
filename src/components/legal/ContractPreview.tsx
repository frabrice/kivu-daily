import { useEffect, useState } from 'react';
import { Download, FileText, Loader2 } from 'lucide-react';
import Modal from '../Modal';
import { CONTRACT_LANGS, type ContractLang } from '../../lib/driverContractPdf';
import { type OwnerModel } from '../../lib/ownerAgreementPdf';
import { SAMPLE_KINDS, sampleBlob, type SampleKind } from '../../lib/contractSamples';

// Seeing a contract before it goes out: the PDF shown in the page, with a
// download button. Used for the sample agreements (blanks where the details
// go) and for an owner agreement's draft before it is made.

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Renders the PDF that load() makes, again whenever `deps` changes. */
export function PdfPreview({ load, deps, height = 'calc(100vh - 260px)' }: { load: () => Promise<{ blob: Blob; name: string }>; deps: unknown[]; height?: string }) {
  const [doc, setDoc] = useState<{ url: string; blob: Blob; name: string } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true; let url = '';
    setDoc(null); setErr('');
    load().then(({ blob, name }) => {
      if (!live) return;
      url = URL.createObjectURL(blob);
      setDoc({ url, blob, name });
    }).catch((e) => live && setErr((e as Error).message));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-caption text-fg-muted truncate">{doc ? doc.name : err ? '' : 'Making the PDF…'}</p>
        <button className="btn-primary" disabled={!doc} onClick={() => doc && saveBlob(doc.blob, doc.name)}><Download size={14} /> Download</button>
      </div>
      {err && <p className="text-caption text-danger">{err}</p>}
      <div className="rounded-lg border border-line bg-inset overflow-hidden" style={{ height }}>
        {doc
          ? <iframe title="Contract preview" src={`${doc.url}#view=FitH`} className="w-full h-full" />
          : !err && <div className="h-full flex items-center justify-center text-fg-subtle"><Loader2 size={20} className="animate-spin" /></div>}
      </div>
    </div>
  );
}

/** "Sample agreements": every kind of contract we issue, with blanks, to preview and download. */
export function SampleAgreementsButton({ initial = 'driver', className = 'btn-secondary' }: { initial?: SampleKind; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}><FileText size={14} /> Sample agreements</button>
      {open && <SampleAgreementsModal initial={initial} onClose={() => setOpen(false)} />}
    </>
  );
}

function SampleAgreementsModal({ initial, onClose }: { initial: SampleKind; onClose: () => void }) {
  const [kind, setKind] = useState<SampleKind>(initial);
  const [lang, setLang] = useState<ContractLang>('en');
  const [model, setModel] = useState<OwnerModel>('guaranteed');
  const k = SAMPLE_KINDS.find((x) => x.key === kind)!;
  const chip = (on: boolean) => `rounded-lg border px-3 h-8 text-body ${on ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`;
  return (
    <Modal open onClose={onClose} maxWidth="max-w-2xl" title="Sample agreements"
      subtitle="The same documents we issue, with blanks where a person's details go and no signature. Show it, send it, or print it to fill in by hand.">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {SAMPLE_KINDS.map((x) => <button key={x.key} className={chip(kind === x.key)} onClick={() => setKind(x.key)}>{x.label}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {k.langs ? CONTRACT_LANGS.map((l) => <button key={l.key} className={chip(lang === l.key)} onClick={() => setLang(l.key)}>{l.label}</button>)
            : <span className="text-caption text-fg-muted">In English.</span>}
          {kind === 'owner' && <>
            <span className="w-px h-6 bg-line mx-1" />
            <button className={chip(model === 'guaranteed')} onClick={() => setModel('guaranteed')}>Guaranteed</button>
            <button className={chip(model === 'shared')} onClick={() => setModel('shared')}>Shared risk</button>
          </>}
        </div>
        <PdfPreview load={() => sampleBlob(kind, k.langs ? lang : 'en', model)} deps={[kind, lang, model]} />
      </div>
    </Modal>
  );
}
