// Is a newer Kivu Daily deployed than the one running in this tab? Each
// deploy gives the main file a new name (assets/index-<hash>.js); we compare
// the name this tab started with against the one the server gives now.
// In development there is no such file, so the answer is always no.

const running = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute('src') ?? null;

export async function newVersionAvailable(): Promise<boolean> {
  const mine = running();
  if (!mine) return false;
  try {
    const html = await (await fetch(`/?v=${Date.now()}`, { cache: 'no-store' })).text();
    const live = /\/assets\/index-[\w-]+\.js/.exec(html)?.[0];
    return !!live && !mine.endsWith(live);
  } catch { return false; }
}
