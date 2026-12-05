import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Baby, Car, Compass, Crown, Globe2, KeyRound, Layers, MapPin, Sparkles, type LucideIcon } from 'lucide-react';
import { useHomeEmbed } from '../../os/homeEmbed';
import { PRODUCT_STATUS, STAGE_OF, type ItProduct, type ProductStats, type Stage } from '../../lib/it';

// The Kivu app's design identity (App UIs), used across IT & Product:
// a navy band for the one key fact on a page, green for do / chosen / done,
// the app's greys for cards and lines.

export const K = {
  navy: '#14233A', raised: '#1B2D47', green: '#517A4F', greenDark: '#3E6340', pale: '#EDF3EC', tint: '#F3F7F2',
  ink: '#141B26', gray: '#6B7280', card: '#F3F5F8', line: '#E6E8EC', onNavy: '#9FB0C5', onNavyGreen: '#9DCB99',
};
export const BAND_SHADOW = '0 10px 26px rgba(20,35,58,.22)';

export const PRODUCT_ICON: Record<string, LucideIcon> = {
  rider: MapPin, driver: Car, prestige: Crown, kids: Baby, explore: Compass, mrkivu: Sparkles, tahura: Globe2, owner: KeyRound, platform: Layers,
};

/** The navy band: page title, one line, actions, and the key facts underneath. */
export function Band({ eyebrow, title, subtitle, icon: Icon, actions, children }: {
  eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; icon?: LucideIcon; actions?: ReactNode; children?: ReactNode;
}) {
  const embedded = useHomeEmbed();
  if (embedded) return null;
  return (
    <section className="rounded-[22px] px-5 py-5 sm:px-6 mb-5 text-white" style={{ background: K.navy, boxShadow: BAND_SHADOW }}>
      <div className="flex flex-wrap items-start gap-3">
        {Icon && <span className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0" style={{ background: K.raised }}><Icon size={20} color={K.onNavyGreen} /></span>}
        <div className="flex-1 min-w-[200px]">
          {eyebrow && <div className="text-caption font-medium mb-0.5" style={{ color: K.onNavy }}>{eyebrow}</div>}
          <h1 className="text-h2 font-semibold leading-tight">{title}</h1>
          {subtitle && <p className="text-body mt-1 max-w-3xl" style={{ color: K.onNavy }}>{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </section>
  );
}

/** A fact on the navy band. */
export function BandStat({ label, value, sub, to }: { label: string; value: ReactNode; sub?: ReactNode; to?: string }) {
  const body = (
    <>
      <div className="text-caption" style={{ color: K.onNavy }}>{label}</div>
      <div className="text-h2 font-semibold tabular-nums leading-tight mt-0.5">{value}</div>
      {sub && <div className="text-caption mt-0.5" style={{ color: K.onNavy }}>{sub}</div>}
    </>
  );
  const cls = 'block rounded-[14px] px-3.5 py-3 min-w-0';
  return to ? <Link to={to} className={`${cls} hover:brightness-125`} style={{ background: K.raised }}>{body}</Link> : <div className={cls} style={{ background: K.raised }}>{body}</div>;
}
export const BandStats = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">{children}</div>;

/** Buttons on the band: green main, quiet second. */
export const bandMain = 'inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] text-body font-semibold text-white bg-[#517A4F] hover:bg-[#5C8A59] transition-colors';
export const bandSecond = 'inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] text-body font-medium text-white bg-[#1B2D47] hover:bg-[#24395A] transition-colors';

/** Green progress on the line grey; `dark` for use on the navy band. */
export function GreenBar({ pct, dark, h = 8 }: { pct: number; dark?: boolean; h?: number }) {
  return (
    <div className="rounded-full overflow-hidden" style={{ height: h, background: dark ? K.raised : 'rgb(var(--c-line))' }}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: dark ? K.onNavyGreen : K.green }} />
    </div>
  );
}

/** Chosen / not chosen pill, as on the ride screens. */
export function Pill({ on, onClick, children, count }: { on: boolean; onClick: () => void; children: ReactNode; count?: number }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-small font-medium whitespace-nowrap transition-colors ${on ? 'text-[#3E6340] bg-[#F3F7F2] dark:bg-[#1B2D47] dark:text-[#9DCB99]' : 'text-fg-muted bg-inset hover:text-fg'}`}
      style={on ? { boxShadow: 'inset 0 0 0 1.5px #517A4F' } : undefined}>
      {children}{count != null && <span className="tabular-nums opacity-70">{count}</span>}
    </button>
  );
}

export function StatusTag({ status, onNavy }: { status: ItProduct['status']; onNavy?: boolean }) {
  const s = onNavy ? {
    live: 'bg-[#517A4F] text-white', building: 'bg-[#1B2D47] text-[#9DCB99]', planned: 'bg-[#1B2D47] text-[#9FB0C5]', later: 'bg-[#1B2D47] text-[#9FB0C5]',
  }[status] : {
    live: 'bg-[#EDF3EC] text-[#3E6340] dark:bg-[#1B2D47] dark:text-[#9DCB99]',
    building: 'bg-[#14233A] text-white dark:bg-[#1B2D47] dark:text-[#9DCB99]',
    planned: 'bg-inset text-fg-muted',
    later: 'bg-inset text-fg-muted',
  }[status];
  return <span className={`inline-flex items-center h-6 px-2.5 rounded-full text-caption font-semibold ${s}`}>{PRODUCT_STATUS[status]}</span>;
}

/** Icon square: pale green with the product's mark. */
export function ProductMark({ k, size = 40 }: { k: string; size?: number }) {
  const Icon = PRODUCT_ICON[k] ?? Layers;
  return (
    <span className="rounded-[12px] flex items-center justify-center shrink-0 bg-[#EDF3EC] dark:bg-[#1B2D47]" style={{ width: size, height: size }}>
      <Icon size={size * 0.48} className="text-[#3E6340] dark:text-[#9DCB99]" />
    </span>
  );
}

/** One small bar per stage. */
export function StageBars({ s, compact }: { s: ProductStats; compact?: boolean }) {
  return (
    <div className={`grid gap-2 ${compact ? 'grid-cols-5' : 'grid-cols-1'}`} style={compact ? { gridTemplateColumns: `repeat(${s.stageBars.length}, minmax(0, 1fr))` } : undefined}>
      {s.stageBars.map((b) => (
        <div key={b.stage} title={`${STAGE_OF[b.stage].label}: ${b.pct}% · ${STAGE_OF[b.stage].help}`}>
          {compact ? (
            <>
              <GreenBar pct={b.pct} h={5} />
              <div className="text-micro text-fg-muted mt-1 truncate">{STAGE_OF[b.stage].label}</div>
            </>
          ) : (
            <div className="grid grid-cols-[84px_1fr_44px] items-center gap-3">
              <span className="text-small text-fg-muted">{STAGE_OF[b.stage].label}</span>
              <GreenBar pct={b.pct} />
              <span className="text-small font-semibold tabular-nums text-right">{b.pct}%</span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** A tick box for one stage of one feature. */
export function StageTick({ stage, on, can, onToggle, who }: { stage: Stage; on: boolean; can: boolean; onToggle: () => void; who?: string }) {
  const label = STAGE_OF[stage].label;
  return (
    <button type="button" disabled={!can} onClick={onToggle} title={on ? `${label}${who ? ` · ${who}` : ''}` : can ? `Tick "${label}"` : label}
      className={`flex flex-col items-center gap-1 w-[52px] ${can ? 'cursor-pointer' : 'cursor-default'}`}>
      <span className={`w-6 h-6 rounded-[7px] flex items-center justify-center transition-colors ${on ? 'bg-[#517A4F]' : `border-[1.5px] border-line-strong ${can ? 'hover:border-[#517A4F]' : ''}`}`}>
        {on && <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>}
      </span>
      <span className={`text-micro ${on ? 'text-[#3E6340] dark:text-[#9DCB99] font-medium' : 'text-fg-muted'}`}>{label}</span>
    </button>
  );
}
