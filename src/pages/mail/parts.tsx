import { Archive, File, FileEdit, FileImage, FileSpreadsheet, FileText, Folder as FolderIcon, Inbox, LucideIcon, Send, ShieldAlert, Trash2 } from 'lucide-react';
import type { Folder, FolderKind, Person } from '../../lib/mail';
import { who } from '../../lib/mail';

export const FOLDER_ICON: Record<FolderKind, LucideIcon> = { inbox: Inbox, drafts: FileEdit, sent: Send, archive: Archive, junk: ShieldAlert, trash: Trash2, other: FolderIcon };
const NAME: Partial<Record<FolderKind, string>> = { inbox: 'Inbox', drafts: 'Drafts', sent: 'Sent', archive: 'Archive', junk: 'Junk', trash: 'Trash' };
export const folderLabel = (f: Folder) => NAME[f.kind] ?? f.path;

// Calm tones from the brand (navy, lake, hill, clay); white text reads on all of them.
const FACE = ['#17263a', '#2a7d78', '#4f7b3e', '#8a5a2b', '#3d5670', '#6d55c4', '#9b4a4a', '#2f6690'];
export function Face({ p, size = 38 }: { p?: Person; size?: number }) {
  const name = who(p) || '?', key = p?.address ?? name;
  let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const words = name.replace(/@.*/, '').split(/[\s._-]+/).filter((w) => /[\p{L}\d]/u.test(w));
  return <span aria-hidden className="shrink-0 rounded-full inline-flex items-center justify-center text-white font-semibold select-none dark:ring-1 dark:ring-white/20" style={{ width: size, height: size, fontSize: size * 0.36, background: FACE[h % FACE.length] }}>{(words.slice(0, 2).map((w) => [...w][0]).join('') || '?').toUpperCase()}</span>;
}

export function fileLook(name: string, type: string): { icon: LucideIcon; tint: string } {
  if (/pdf/.test(type) || /\.pdf$/i.test(name)) return { icon: FileText, tint: '#c2413b' };
  if (/^image\//.test(type)) return { icon: FileImage, tint: '#2a7d78' };
  if (/sheet|excel|csv/.test(type) || /\.(xlsx?|csv)$/i.test(name)) return { icon: FileSpreadsheet, tint: '#4f7b3e' };
  if (/word|document/.test(type) || /\.docx?$/i.test(name)) return { icon: FileText, tint: '#2f6690' };
  return { icon: File, tint: '#6b7785' };
}

/** The hill and the water of the logo, moving slowly. */
export function Lake({ className = '' }: { className?: string }) {
  return (
    <svg className={`ml-lake ${className}`} viewBox="0 0 800 240" preserveAspectRatio="none" aria-hidden>
      <path d="M-120 240V130C0 40 120 40 240 130C360 40 480 40 600 130C720 40 840 40 960 130V240Z" fill="#4f7b3e" opacity=".16" />
      <path d="M-120 240V165C-20 95 80 95 180 165C280 95 380 95 480 165C580 95 680 95 780 165C840 122 900 120 960 150V240Z" fill="#2f8c86" opacity=".2" />
      <path d="M-120 240V200C-40 150 60 150 140 200C240 150 320 150 420 200C500 150 620 150 700 200C790 150 880 150 960 200V240Z" fill="#17263a" opacity=".26" />
    </svg>
  );
}
