import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { newVersionAvailable } from '../lib/appVersion';

// People keep Kivu Daily open all day, so a fix we deploy never reaches them
// until they reload. Check every few minutes and whenever the tab comes back
// into view; when there is a new version, say so with one button.
export default function UpdateBanner() {
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let off = false;
    const check = () => { if (!off && document.visibilityState === 'visible') newVersionAvailable().then((v) => { if (v && !off) setReady(true); }); };
    const id = window.setInterval(check, 5 * 60_000);
    document.addEventListener('visibilitychange', check);
    check();
    return () => { off = true; window.clearInterval(id); document.removeEventListener('visibilitychange', check); };
  }, []);
  if (!ready || hidden) return null;
  return (
    <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[80] flex items-center gap-3 rounded-full bg-fg text-canvas pl-4 pr-1.5 py-1.5 shadow-lg text-small">
      <span>A new version of Kivu Daily is ready.</span>
      <button onClick={() => window.location.reload()} className="inline-flex items-center gap-1.5 rounded-full bg-canvas text-fg px-3 py-1 font-semibold"><RefreshCw size={13} /> Reload</button>
      <button onClick={() => setHidden(true)} className="p-1 opacity-70 hover:opacity-100" aria-label="Later"><X size={14} /></button>
    </div>
  );
}
