import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Lock } from 'lucide-react';
import { Access, useAccess } from '../os/access';
import { hasTaskLink, taskLink } from '../os/taskLinks';
import type { Task } from '../lib/supabase';

// The button on a task that opens the page where it is done. When the person
// can't open that page, they get a plain note instead of a broken page.
type Props = {
  task: Pick<Task, 'link_path' | 'link_label' | 'smart_key' | 'completed'>;
  size?: 'sm' | 'md';
  onOpen?: () => void;
  // Lists pass who is looking once; without it the button looks it up itself.
  access?: Access;
};

export default function TaskLinkButton(props: Props) {
  if (!hasTaskLink(props.task)) return null;
  return props.access ? <Button {...props} access={props.access} /> : <WithAccess {...props} />;
}

function WithAccess(props: Props) {
  const access = useAccess();
  return <Button {...props} access={access} />;
}

function Button({ task, size = 'sm', onOpen, access }: Props & { access: Access }) {
  const [why, setWhy] = useState(false);
  const link = taskLink(task, access);
  if (!link) return null;
  const cls = size === 'md'
    ? 'btn-primary inline-flex items-center gap-1.5'
    : `inline-flex items-center gap-1 rounded-md border px-2 py-1 text-caption font-medium max-w-full ${task.completed ? 'border-line text-fg-muted hover:bg-hover' : 'border-brand/40 bg-brand/5 text-brand-700 dark:text-brand-300 hover:bg-brand/10'}`;

  if (link.page?.allowed) {
    return (
      <Link to={link.to} className={cls} onClick={(e) => { e.stopPropagation(); onOpen?.(); }}>
        <span className="truncate">{link.label}</span> <ArrowRight size={size === 'md' ? 14 : 12} className="shrink-0" />
      </Link>
    );
  }
  return (
    <span className="inline-flex flex-col items-start gap-1 max-w-full" onClick={(e) => e.stopPropagation()}>
      <button type="button" className={`${cls} opacity-70`} onClick={() => setWhy((x) => !x)} aria-expanded={why}>
        <Lock size={size === 'md' ? 14 : 11} className="shrink-0" /> <span className="truncate">{link.label}</span>
      </button>
      {why && (
        <span className="text-caption text-fg-muted" role="status">
          {link.page
            ? <>This task opens <b>{link.page.label}</b>, which your account can't open. Ask Administration if you need it.</>
            : <>The page for this task isn't in Kivu Daily any more. Ask Administration where to do it.</>}
        </span>
      )}
    </span>
  );
}
