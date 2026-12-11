import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';

// /receipt/<number>?c=<code>: the public page the QR code on a receipt opens.
// No login. Says whether the receipt is real (and not voided), with only what
// is printed on it.

const REASON: Record<string, string> = { first_deposit: 'First deposit', collateral: 'Guarantee (collateral)', payment: 'Car payment', fine: 'Fine', other: 'Other' };
interface Checked { number: string; payer_name: string; paid_on: string; amount: number; method: string; reason: string; status: 'issued' | 'voided'; issued_on: string }

export default function ReceiptCheckPage({ number }: { number: string }) {
  const code = new URLSearchParams(window.location.search).get('c') ?? '';
  const [state, setState] = useState<'loading' | 'missing' | Checked>('loading');
  useEffect(() => {
    supabase.rpc('check_receipt', { p_number: number, p_code: code }).then(({ data, error }) => setState(error || !data ? 'missing' : (data as Checked)));
  }, [number, code]);
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const ok = typeof state === 'object' && state.status === 'issued';

  return (
    <div className="min-h-screen bg-[#F4F6F3] text-[#17263A]">
      <div className="bg-[#17263A] border-b-4 border-[#4F7B3E]">
        <div className="mx-auto max-w-md px-5 py-5 flex items-center gap-3">
          <img src="/kivu-ride-logo.png" alt="" className="h-11 w-11 rounded-xl bg-white p-1" />
          <div><p className="font-semibold text-white">Kivu Ride</p><p className="text-sm text-[#B9C7B1]">Receipt check · Isuzuma ry'inyemezabwishyu</p></div>
        </div>
      </div>
      <div className="mx-auto max-w-md px-5 py-8">
        {state === 'loading' ? <Loader2 className="mx-auto animate-spin text-[#5B6B7F]" size={32} /> : state === 'missing' ? (
          <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
            <XCircle className="mx-auto text-[#C0392B]" size={48} />
            <h1 className="mt-3 text-xl font-semibold">This receipt can't be found</h1>
            <p className="mt-2 text-[#5B6B7F]">The number or the code doesn't match any receipt from Kivu Ride. Don't accept it as proof of payment, and call Kivu Ride.</p>
            <p className="mt-1 text-sm text-[#5B6B7F] italic">Iyi nyemezabwishyu ntibonetse. Ntuyemere, hamagara Kivu Ride.</p>
          </div>
        ) : (
          <div className="rounded-2xl bg-white p-6 shadow-sm">
            <div className="text-center">
              {ok ? <CheckCircle2 className="mx-auto text-[#4F7B3E]" size={48} /> : <XCircle className="mx-auto text-[#C0392B]" size={48} />}
              <h1 className="mt-3 text-xl font-semibold">{ok ? 'This receipt is real' : 'This receipt was voided'}</h1>
              <p className="mt-1 text-sm text-[#5B6B7F] italic">{ok ? "Iyi nyemezabwishyu ni iy'ukuri." : 'Iyi nyemezabwishyu yarahagaritswe.'}</p>
              {!ok && <p className="mt-2 text-[#5B6B7F]">It is no longer valid as proof of payment.</p>}
            </div>
            <dl className="mt-6 space-y-3 border-t border-[#E3E8EE] pt-4 text-[15px]">
              {[
                ['Receipt', state.number],
                ['Received from', state.payer_name],
                ['Amount', `${Math.round(Number(state.amount)).toLocaleString('en-US')} RWF`],
                ['Date paid', day(state.paid_on)],
                ['For', REASON[state.reason] ?? state.reason],
                ['Paid by', state.method === 'bank' ? 'Bank' : 'Mobile Money (MoMo)'],
                ['Issued', day(state.issued_on)],
              ].map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-[#5B6B7F]">{k}</dt><dd className={`text-right font-medium ${k === 'Amount' ? 'text-[#4F7B3E]' : ''}`}>{v}</dd></div>)}
            </dl>
          </div>
        )}
      </div>
    </div>
  );
}
