// Images: drop, paste or choose them; each gets a label to copy into the message.
import { useRef, useState } from 'react';
import { addMessage } from '../chat';
import { copyText } from '../markdown';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_IMAGE = 20 * 1024 * 1024;

interface Img { id: number; name: string; busy: boolean; label?: string; url?: string; path?: string }
export type Images = ReturnType<typeof useImages>;

let nextId = 0;

export function useImages() {
  const [list, setList] = useState<Img[]>([]);

  /** upload one image; resolves to its label, or null after showing what went wrong */
  async function addOne(file: File): Promise<string | null> {
    const id = ++nextId;
    setList(l => [...l, { id, name: file.name, busy: true }]);
    const fail = (text: string) => { setList(l => l.filter(i => i.id !== id)); addMessage('error', text); return null; };
    if (!IMAGE_TYPES.includes(file.type)) return fail(`${file.name} isn't a PNG, JPEG, GIF or WebP image.`);
    if (file.size > MAX_IMAGE) return fail(`${file.name} is over 20 MB. Images can be up to 20 MB.`);
    let d: { error?: string; label: string; url: string; path: string };
    try {
      const r = await fetch('/image', { method: 'POST', body: file,
        headers: { 'Content-Type': file.type, 'X-Filename': encodeURIComponent(file.name) } });
      d = await r.json().catch(() => ({ error: 'The running viewer.py is an older version. Stop it (Ctrl+C) and start it again.' }));
    } catch {
      return fail('The viewer is offline, so the image wasn\'t added. Start viewer.py again.');
    }
    if (d.error) return fail(d.error);
    setList(l => l.map(i => i.id === id ? { ...i, busy: false, label: d.label, url: d.url, path: d.path } : i));
    return d.label;
  }

  return {
    list,
    add: (files: FileList | File[]) => Promise.all([...files].map(addOne)),
    remove: (id: number) => setList(l => l.filter(i => i.id !== id)),
  };
}

/** the drop area under the message box: your images, each with its label and a Copy button */
export function ImageDrop({ images, hint }: { images: Images; hint: string }) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <div id="drop">
      <ul id="imgs" aria-label="Your images">
        {images.list.map(img => <ImageItem key={img.id} img={img} remove={() => images.remove(img.id)} />)}
      </ul>
      <p id="drophint">
        {hint + ' '}
        <button type="button" className="link" id="browse" onClick={() => fileInput.current?.click()}>Choose images</button>
      </p>
      <input type="file" id="imgfile" ref={fileInput} accept={IMAGE_TYPES.join(',')} multiple hidden
             onChange={e => { images.add(e.target.files!); e.target.value = ''; }} />
    </div>
  );
}

function ImageItem({ img, remove }: { img: Img; remove: () => void }) {
  const [copied, setCopied] = useState('');
  const timer = useRef(0);
  const copy = async () => {
    setCopied(await copyText(img.label!) ? 'Copied' : 'Copy failed');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(''), 1500);
  };
  return (
    <li className={'img' + (img.busy ? ' busy' : '')}>
      <a target="_blank" href={img.url}><img alt="" src={img.url} /></a>
      <span className="lbl" title={img.path}>{img.busy ? 'Adding ' + img.name + '…' : img.label}</span>
      <button type="button" className="copy" disabled={img.busy} aria-label={img.label ? 'Copy ' + img.label : undefined}
              onClick={copy}>{copied || 'Copy'}</button>
      <button type="button" className="x" aria-label="Remove from this list" onClick={remove}>✕</button>
    </li>
  );
}
