// Does any of these texts contain the search? (case ignored)
export function matches(q: string, ...texts: (string | null | undefined)[]) {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return texts.some((t) => (t ?? '').toLowerCase().includes(s));
}
