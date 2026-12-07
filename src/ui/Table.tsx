import { Fragment, ReactNode, useMemo, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { EmptyState } from './kit';
import { Pager, usePaged } from './Pager';

// The one table of Kivu Daily (MD, Dec 2026: "cleaner tables everywhere").
// The rules every list follows, after the Saturday close page:
//  - 4 or 5 columns at most. The first holds a name and one muted line
//    under it (<Main>); the status is one <Label> chip; numbers sit on the
//    right in tabular figures (align: 'right').
//  - Everything else moves out of the row: into the row that opens under
//    it (`expand`, laid out with <Fields>), or into the peek (`onRowClick`).
//  - Filter chips with counts (<FilterChips>) and a search box
//    (<SearchBox>) sit above it, in <TableBar>; different kinds of
//    information go in tabs (UnderlineTabs), not more columns.
//  - <SearchBox> filters with matches() from ./match.
//  - Columns marked `hide` disappear on small screens; when the row opens,
//    their values show again in it, so a phone loses nothing.

export type Hide = 'sm' | 'md' | 'lg';
const HIDE_CELL: Record<Hide, string> = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell' };
const SHOW_BELOW: Record<Hide, string> = { sm: 'sm:hidden', md: 'md:hidden', lg: 'lg:hidden' };

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  // Hidden below this screen size (sm = phones).
  hide?: Hide;
  className?: string;
}

export interface TableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  // A sentence, or a title + line (+ icon / action) for the empty state.
  empty?: string | { title: string; body?: string; icon?: LucideIcon; action?: ReactNode };
  // Opens the peek or a page for the row. Ignored when `expand` is given.
  onRowClick?: (row: T) => void;
  // The row's details, shown under it when clicked.
  expand?: (row: T) => ReactNode;
  // Buttons at the end of the row (clicks there don't open the row).
  actions?: (row: T) => ReactNode;
  rowClassName?: (row: T) => string;
  // Paged 25 / 50 / 100 a page (remembered under pageKey). Off with paged={false}.
  paged?: boolean;
  pageKey?: string;
  pageSize?: number;
  // Sends the list back to page 1 when it changes (filters, search).
  resetKey?: unknown;
  noun?: string;
  // Inside a card (default) or bare, for a <Box padded={false}>.
  framed?: boolean;
  // Anything that should sit on top inside the card (usually a <TableBar>).
  toolbar?: ReactNode;
  className?: string;
}

const TH = 'px-2 sm:px-3 first:pl-3 sm:first:pl-4 last:pr-3 sm:last:pr-4 py-2 text-micro font-semibold uppercase tracking-wide text-fg-subtle whitespace-nowrap';
const TD = 'px-2 sm:px-3 first:pl-3 sm:first:pl-4 last:pr-3 sm:last:pr-4 py-2.5 align-middle';

export function Table<T>({
  columns, rows: allRows, rowKey, loading, empty = 'Nothing here yet.', onRowClick, expand, actions, rowClassName,
  paged = true, pageKey, pageSize, resetKey, noun, framed = true, toolbar, className = '',
}: TableProps<T>) {
  const { rows: pageRows, pager } = usePaged(allRows, { key: pageKey, size: pageSize, reset: resetKey });
  const rows = paged ? pageRows : allRows;
  const [open, setOpen] = useState<string | null>(null);
  const hidden = useMemo(() => columns.filter((c) => c.hide), [columns]);
  // The opened row repeats the hidden columns, up to the widest screen that hides one.
  const widest: Hide = hidden.some((c) => c.hide === 'lg') ? 'lg' : hidden.some((c) => c.hide === 'md') ? 'md' : 'sm';
  const span = columns.length + (actions ? 1 : 0);
  const clickable = !!expand || !!onRowClick;

  let body: ReactNode;
  if (loading) {
    body = <div className="p-3 space-y-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-11 rounded-lg" />)}</div>;
  } else if (allRows.length === 0) {
    const e = typeof empty === 'string' ? { title: empty } : empty;
    body = <EmptyState icon={e.icon} title={e.title} body={e.body} action={e.action} />;
  } else {
    body = (
      <div className="overflow-x-auto">
        <table className="w-full text-body border-collapse">
          <thead>
            <tr className="text-left border-b border-line">
              {columns.map((c) => (
                <th key={c.key} className={`${TH} ${c.align === 'right' ? 'text-right' : ''} ${c.hide ? HIDE_CELL[c.hide] : ''} ${c.className ?? ''}`}>{c.header}</th>
              ))}
              {actions && <th className={TH}><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const k = rowKey(r);
              const isOpen = !!expand && open === k;
              const onClick = expand ? () => setOpen(isOpen ? null : k) : onRowClick ? () => onRowClick(r) : undefined;
              return (
                <Fragment key={k}>
                  <tr onClick={onClick} aria-expanded={expand ? isOpen : undefined}
                    className={`border-b border-line-muted transition-colors ${isOpen ? 'bg-hover/50' : clickable ? 'hover:bg-hover/40' : ''} ${clickable ? 'cursor-pointer' : ''} ${rowClassName?.(r) ?? ''}`}>
                    {columns.map((c, i) => (
                      <td key={c.key} className={`${TD} ${i === 0 ? 'w-full max-w-0 min-w-[8.5rem] sm:min-w-[11rem]' : ''} ${c.align === 'right' ? 'text-right tabular-nums whitespace-nowrap' : ''} ${c.hide ? HIDE_CELL[c.hide] : ''} ${c.className ?? ''}`}>
                        {expand && i === 0 ? (
                          <div className="flex items-center gap-2 min-w-0">
                            <ChevronDown size={14} className={`shrink-0 text-fg-subtle transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                            <div className="min-w-0 flex-1">{c.cell(r)}</div>
                          </div>
                        ) : c.cell(r)}
                      </td>
                    ))}
                    {actions && <td className={`${TD} text-right whitespace-nowrap`} onClick={(e) => e.stopPropagation()}>{actions(r)}</td>}
                  </tr>
                  {isOpen && (
                    <tr className="border-b border-line-muted bg-inset/40">
                      <td colSpan={span} className="px-4 py-3">
                        {hidden.length > 0 && (
                          <dl className={`grid grid-cols-2 gap-x-4 gap-y-2 mb-3 ${SHOW_BELOW[widest]}`}>
                            {hidden.map((c) => (
                              <div key={c.key} className={`min-w-0 ${SHOW_BELOW[c.hide!]}`}>
                                <dt className="text-micro font-semibold uppercase tracking-wide text-fg-subtle">{c.header}</dt>
                                <dd className="text-body mt-0.5 [&_.text-right]:text-left">{c.cell(r)}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                        {expand!(r)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className={`min-w-0 ${className}`}>
      <div className={framed ? 'card p-0 overflow-hidden' : ''}>
        {toolbar}
        {body}
      </div>
      {paged && !loading && <Pager pager={pager} noun={noun} />}
    </div>
  );
}

// ---------------------------------------------------------------- cells

// The main cell: a name (or link) and one muted line under it, with an
// optional avatar or icon in front.
export function Main({ title, sub, lead, tags }: { title: ReactNode; sub?: ReactNode; lead?: ReactNode; tags?: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      {lead && <span className="shrink-0 hidden sm:inline-flex">{lead}</span>}
      <div className="min-w-0">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
          <span className="font-medium truncate min-w-0">{title}</span>
          {tags && <span className="flex shrink-0 items-center gap-1">{tags}</span>}
        </div>
        {sub !== undefined && sub !== null && sub !== '' && <p className="text-caption text-fg-muted truncate">{sub}</p>}
      </div>
    </div>
  );
}

// A number (or amount) and an optional muted line under it, right-aligned.
export function Num({ value, sub, tone }: { value: ReactNode; sub?: ReactNode; tone?: 'danger' | 'success' | 'attention' | 'muted' }) {
  const t = tone === 'danger' ? 'text-danger' : tone === 'success' ? 'text-success' : tone === 'attention' ? 'text-attention' : tone === 'muted' ? 'text-fg-muted' : '';
  return (
    <div className="text-right tabular-nums">
      <span className={`font-medium ${t}`}>{value}</span>
      {sub !== undefined && sub !== null && sub !== '' && <p className="text-caption text-fg-muted whitespace-nowrap">{sub}</p>}
    </div>
  );
}

// The details inside an opened row: label / value pairs in a grid.
export function Fields({ items, cols = 3 }: { items: { label: string; value: ReactNode }[]; cols?: 2 | 3 | 4 }) {
  const c = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4' }[cols];
  const shown = items.filter((i) => i.value !== null && i.value !== undefined && i.value !== '' && i.value !== false);
  if (!shown.length) return null;
  return (
    <dl className={`grid grid-cols-2 ${c} gap-x-4 gap-y-2.5`}>
      {shown.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-micro font-semibold uppercase tracking-wide text-fg-subtle">{i.label}</dt>
          <dd className="text-body mt-0.5 break-words">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------------------------------------------------------------- above the table

export interface Chip<K extends string> { key: K; label: string; n?: number; dot?: string }
export function FilterChips<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: Chip<K>[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="group">
      {items.map((i) => {
        const on = value === i.key;
        return (
          <button key={i.key} onClick={() => onChange(i.key)} aria-pressed={on}
            className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-[10px] text-sm font-medium whitespace-nowrap transition-colors ${on ? 'bg-navy-800 text-white dark:bg-white/15' : 'text-fg-muted hover:bg-hover hover:text-fg'}`}>
            {i.dot && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: i.dot }} />}
            {i.label}
            {i.n !== undefined && <span className={`tabular-nums ${on ? 'text-white/70' : 'text-fg-subtle'}`}>{i.n}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search', className = '' }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <label className={`relative block min-w-[180px] ${className}`}>
      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle pointer-events-none" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="input !pl-8 !pr-8" aria-label={placeholder} />
      {value && <button type="button" onClick={() => onChange('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-fg-subtle hover:text-fg" aria-label="Clear search"><X size={13} /></button>}
    </label>
  );
}

// The bar on top of a table: chips on the left, search and anything else
// (a sort, a toggle) on the right. Goes in Table's `toolbar`.
export function TableBar({ chips, search, right }: { chips?: ReactNode; search?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 px-3 py-2.5 border-b border-line-muted">
      {chips && <div className="min-w-0 sm:flex-1">{chips}</div>}
      {(search || right) && (
        <div className={`flex flex-wrap items-center gap-2 ${chips ? 'sm:ml-auto' : 'flex-1'}`}>
          {search && <div className={`flex-1 min-w-[180px] ${chips ? 'sm:w-64 sm:flex-none' : 'sm:max-w-sm'}`}>{search}</div>}
          {right}
        </div>
      )}
    </div>
  );
}
