// Small helpers shared by the page: building elements, time and path formatting.

export function el(tag: string, cls?: string, text?: string | null): HTMLElement {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export const fmt = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const dur = (s: number) => s < 60 ? s.toFixed(s < 10 ? 1 : 0) + 's'
  : Math.floor(s / 60) + 'm ' + String(Math.round(s % 60)).padStart(2, '0') + 's';
export const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
export const ago = (t: number) => {
  const s = Date.now() / 1000 - t;
  return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago'
       : s < 7 * 86400 ? Math.round(s / 86400) + ' days ago' : new Date(t * 1000).toLocaleDateString();
};

export const splitPath = (p: unknown) => String(p || '').split(/[\\/]+/).filter(Boolean);
export const baseName = (p: unknown) => splitPath(p).pop() || '';
/** the folder of a file an event names (`rel` inside the project, else `path`) */
export function folderOf(i: { rel?: string; path?: string }) {
  const parts = splitPath(i.rel || i.path);
  parts.pop();
  if (!parts.length) return i.rel ? 'project folder' : '';
  return (i.rel ? '' : (parts.length > 3 ? '…/' : '/')) + parts.slice(-3).join('/') + '/';
}
export const shortDir = (d: string) => { const p = splitPath(d); return p.length > 3 ? '…/' + p.slice(-3).join('/') : String(d); };
