import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Column, download, fileName, Report, toExcel } from '../lib/fleetExports';
import { kigaliToday } from '../lib/kigali';

// An Excel export of what a list shows right now (dashboard review, Dec 2026:
// Trips, Cases and Companies had no export). Same file style as the Fleet
// exports; made in the browser.
export default function ExportRowsButton({ title, subtitle, columns, rows, label = 'Excel' }: {
  title: string; subtitle?: string; columns: Column[]; rows: Record<string, string | number | null>[]; label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const t = kigaliToday();
      const r: Report = { title, subtitle: subtitle ?? `${rows.length} rows, as shown on ${t}`, from: t, to: t, kpis: [{ label: 'Rows', value: String(rows.length) }], sections: [{ title, columns, rows }], notes: ['Exported from Kivu Daily with the filters on the page at the time.'] };
      download(await toExcel(r), fileName(r, 'xlsx'));
    } finally { setBusy(false); }
  };
  return (
    <button onClick={go} disabled={busy || !rows.length} className="btn-secondary" title="Download what the list shows, as Excel">
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} {label}
    </button>
  );
}
