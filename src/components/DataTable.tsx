import { ReactNode } from 'react';
import { Hide, Table } from '../ui/Table';

// The older column API, kept for the pages that use it. It draws through the
// one shared table (src/ui/Table.tsx), so every list looks the same; new
// pages should use <Table> directly.

export interface DataTableColumn<T> {
  header: string;
  render: (row: T) => ReactNode;
  className?: string;
  align?: 'left' | 'right';
  hide?: Hide;
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  keyFn: (row: T) => string;
  emptyLabel?: string;
  onRowClick?: (row: T) => void;
  expand?: (row: T) => ReactNode;
  // Rows per page (25 by default; the reader can switch to 50 or 100). `pageKey` remembers their choice.
  pageKey?: string;
  noun?: string;
}

export default function DataTable<T>({ columns, rows, keyFn, emptyLabel = 'Nothing here yet.', onRowClick, expand, pageKey, noun }: DataTableProps<T>) {
  return (
    <Table
      columns={columns.map((c, i) => ({ key: String(i), header: c.header, cell: c.render, className: c.className, align: c.align, hide: c.hide }))}
      rows={rows}
      rowKey={keyFn}
      empty={emptyLabel}
      onRowClick={onRowClick}
      expand={expand}
      pageKey={pageKey}
      noun={noun}
    />
  );
}
