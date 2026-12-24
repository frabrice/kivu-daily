import { ReactNode } from 'react';
import { Link } from 'react-router-dom';

// The simple page (MD, 24 Dec 2026): one sentence, what needs you, one green
// panel with what matters now, then one line per person or department.
// Every role's home is built from these pieces, so they all read the same way.

export function SimplePage({ over, title, children }: { over: ReactNode; title: string; children: ReactNode }) {
  return (
    <div data-simple-page className="animate-fade-in mx-auto max-w-[1040px] pt-3 pb-12 md:pt-8 flex flex-col gap-12 md:gap-16 text-[16px] leading-normal">
      <header className="flex flex-col gap-2">
        <p className="text-fg-muted">{over}</p>
        <h1 className="text-[28px] md:text-[36px] leading-[1.15] font-semibold tracking-[-0.02em]" style={{ textWrap: 'balance' }}>{title}</h1>
      </header>
      {children}
    </div>
  );
}

export function SimpleTop({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-12 lg:gap-16 items-start">{children}</div>;
}

export function SimpleSection({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 mb-2">
        <h2 className="text-[20px] leading-snug font-semibold">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export const simpleButton = 'shrink-0 inline-flex items-center justify-center min-h-[44px] px-[18px] rounded-[10px] border border-accent bg-transparent text-[15px] font-semibold text-accent-fg hover:bg-hover disabled:opacity-60';

export interface Need { id: string; title: string; note?: string; button: string; to?: string; onClick?: () => void; busy?: boolean; done?: string }

export function NeedsYou({ items, loading, empty = 'Nothing is waiting for you.' }: { items: Need[]; loading?: boolean; empty?: string }) {
  return (
    <SimpleSection title="Needs you">
      {loading ? <div className="space-y-3 pt-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 skeleton rounded-[10px]" />)}</div>
        : items.length === 0 ? <p className="py-4 text-fg-muted">{empty}</p> : (
          <ul className="divide-y divide-line border-b border-line">
            {items.map((n) => (
              <li key={n.id} className="flex items-center gap-4 py-[18px]">
                <div className="flex-1 min-w-0">
                  <p className="font-medium">{n.title}</p>
                  {n.note && <p className="text-[14px] text-fg-muted">{n.note}</p>}
                </div>
                {n.done ? <span className="text-[15px] text-fg-muted">{n.done}</span>
                  : n.to ? <Link to={n.to} className={simpleButton} aria-label={`${n.button}: ${n.title}`}>{n.button}</Link>
                  : <button type="button" onClick={n.onClick} disabled={n.busy} className={simpleButton} aria-label={`${n.button}: ${n.title}`}>{n.button}</button>}
              </li>
            ))}
          </ul>
        )}
    </SimpleSection>
  );
}

// The one strong colour on the page.
export function GreenPanel({ label, value, children }: { label: ReactNode; value: ReactNode; children?: ReactNode }) {
  return (
    <section className="rounded-[20px] p-7 md:p-8 text-white bg-[#2B4A2F]">
      <h2 className="text-[#D5E4D3] font-medium">{label}</h2>
      <p className="mt-1 text-[32px] leading-[1.2] font-semibold tracking-[-0.02em]">{value}</p>
      {children}
    </section>
  );
}
export function PanelRow({ label, value, to }: { label: ReactNode; value: ReactNode; to?: string }) {
  const inner = <><span className="text-[#D5E4D3] shrink-0">{label}</span><span className="font-semibold text-right">{value}</span></>;
  const cls = 'flex justify-between gap-4 py-3 border-t border-[#4A6A4D]';
  return to ? <Link to={to} className={`${cls} hover:underline underline-offset-4`}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

export function BigNumber({ value, label, to }: { value: ReactNode; label: string; to: string }) {
  return (
    <Link to={to} className="block rounded-[10px] group">
      <span className="block text-[32px] leading-[1.2] font-semibold tracking-[-0.02em] tabular-nums">{value}</span>
      <span className="block mt-1 text-fg-muted group-hover:underline underline-offset-4">{label}</span>
    </Link>
  );
}

const WORDS = ['Nothing', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
/** "Good afternoon, Angel. Three things need you." */
export function sentence(hour: number, name: string, needs: number | null): string {
  const hi = `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, ${name}.`;
  if (needs === null) return hi;
  return `${hi} ${WORDS[needs] ?? needs} ${needs === 0 ? 'is waiting for you.' : needs === 1 ? 'thing needs you.' : 'things need you.'}`;
}
