import { useState } from 'react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { kigaliToday } from '../../lib/kigali';
import { useCarsAndDrivers, useRefreshMoney } from '../../lib/fleetMoney';
import { AccountPick, Choice, Field, Money, Save } from './parts';

/** Money that does not come from drivers: onboarding fees, company clients, anything else. */
export default function RecordIncomeModal({ onClose }: { onClose: () => void }) {
  const refresh = useRefreshMoney();
  const today = kigaliToday();
  const { data: fleet } = useCarsAndDrivers();
  const [type, setType] = useState<'onboarding_fee' | 'revenue' | 'other' | ''>('');
  const [car, setCar] = useState('');
  const [who, setWho] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(today);
  const [account, setAccount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const missing = !type ? 'Choose what it is.' : type === 'onboarding_fee' && !car ? 'Choose the car.' : type !== 'onboarding_fee' && who.trim().length < 2 ? 'Write who paid.' : !Number(amount) ? 'Write the amount.' : !account ? 'Choose the account.' : '';
  const save = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('record_income', { p: { type, vehicle_id: car || null, who, amount: Number(amount), day, account_id: account, note } });
    setBusy(false);
    if (e) { setError(errorText(e, 'The income was not saved. Try again.')); return; }
    await refresh(); onClose();
  };
  return (
    <Modal open onClose={onClose} title="Record income" subtitle="Money that does not come from drivers" maxWidth="max-w-lg">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void save(); }}>
        <Choice label="What is it?" items={[['onboarding_fee', 'Onboarding fee'], ['revenue', 'A client paid'], ['other', 'Something else']]} value={type} onChange={setType} />
        <Field label={type === 'onboarding_fee' ? 'Which car?' : 'For a car? (optional)'}>{(id) => <select id={id} className="input" value={car} onChange={(e) => setCar(e.target.value)}><option value="">{type === 'onboarding_fee' ? 'Choose' : 'No car'}</option>{fleet?.cars.map((c) => <option key={c.id} value={c.id}>{c.plate_number}</option>)}</select>}</Field>
        <Field label={type === 'onboarding_fee' ? 'Who paid? (optional)' : 'Who paid?'}>{(id) => <input id={id} className="input" maxLength={120} value={who} onChange={(e) => setWho(e.target.value)} />}</Field>
        <Field label="How much?">{(id) => <Money id={id} value={amount} onChange={setAmount} />}</Field>
        <div><p className="font-medium mb-1.5">Received on</p><DateInput value={day} max={today} onChange={setDay} /></div>
        <AccountPick label="Into which account?" value={account} onChange={setAccount} />
        <Field label="Note (optional)">{(id) => <input id={id} className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <Save busy={busy} error={error} missing={missing}>Save the income</Save>
      </form>
    </Modal>
  );
}
