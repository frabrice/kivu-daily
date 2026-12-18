import { useMemo, useState } from 'react';
import { useAccess } from '../os/access';
import { LINK_LABEL_MAX, pickablePages, safeAppPath } from '../os/taskLinks';

export interface PickedLink { link_path: string | null; link_label: string | null }

const CUSTOM = '__custom';

// "Page to open" when someone writes a task by hand: one of the pages they
// can see, or an address copied from Kivu Daily (a driver, an application…).
// Only addresses inside Kivu Daily are taken.
export default function TaskLinkPicker({ value, onChange }: { value: PickedLink; onChange: (v: PickedLink) => void }) {
  const access = useAccess();
  const groups = useMemo(() => pickablePages(access), [access]);
  const known = groups.some((g) => g.pages.some((p) => p.path === value.link_path));
  const [custom, setCustom] = useState(!!value.link_path && !known);
  const [typed, setTyped] = useState(custom ? value.link_path ?? '' : '');
  const typedPath = safeAppPath(typed);
  const pageLabel = groups.flatMap((g) => g.pages).find((p) => p.path === value.link_path)?.label;

  return (
    <div className="space-y-2">
      <select className="input" aria-label="Page to open"
        value={custom ? CUSTOM : value.link_path ?? ''}
        onChange={(e) => {
          const v = e.target.value;
          if (v === CUSTOM) { setCustom(true); onChange({ link_path: safeAppPath(typed), link_label: value.link_label }); return; }
          setCustom(false);
          onChange({ link_path: v || null, link_label: value.link_label });
        }}>
        <option value="">No page</option>
        {groups.map((g) => (
          <optgroup key={g.module} label={g.module}>
            {g.pages.map((p) => <option key={`${g.module}${p.path}`} value={p.path}>{p.label}</option>)}
          </optgroup>
        ))}
        <option value={CUSTOM}>A specific driver, application… (paste its address)</option>
      </select>
      {custom && (
        <div>
          <input className="input" value={typed} placeholder="Open it in Kivu Daily and copy the address, e.g. /fleet/drivers/…"
            onChange={(e) => { setTyped(e.target.value); onChange({ link_path: safeAppPath(e.target.value), link_label: value.link_label }); }} />
          {typed.trim() && !typedPath && <p className="text-caption text-danger mt-1">Only an address inside Kivu Daily works here, not another website.</p>}
        </div>
      )}
      {value.link_path && (
        <input className="input" maxLength={LINK_LABEL_MAX} value={value.link_label ?? ''}
          placeholder={`Button text (optional), e.g. "${pageLabel ? `Open ${pageLabel}` : 'Approve the CV'}"`}
          onChange={(e) => onChange({ link_path: value.link_path, link_label: e.target.value.slice(0, LINK_LABEL_MAX) || null })} />
      )}
    </div>
  );
}
