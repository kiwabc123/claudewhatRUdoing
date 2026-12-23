import { memo, useEffect, useRef, type CSSProperties } from 'react';
import { useStore, type AgentId } from '../store';
import { ROOMS, AGENTS } from '../office/rooms';
import { useOffice, roomEls, setOfficeEl, attach2d, refresh, refresh2d } from '../office/office';

/** The 2D office: one box per room, and a figure for Claude (and Codex once it shows up).
 *  The figures are moved by ../office/office.ts, which measures the rooms. */
export function Office2D() {
  const present = useStore(s => s.present);
  const { counts, active } = useOffice();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const office = box.current!;
    // the box changes size with the window, the chat panel, and when it's shown (2D view)
    const resized = new ResizeObserver(refresh2d);
    resized.observe(office);
    addEventListener('resize', refresh);   // also puts the 3D characters back in place
    return () => { resized.disconnect(); removeEventListener('resize', refresh); };
  }, []);

  return (
    // a ref callback, so the box is known before the figures' effects position them
    <div id="office" ref={el => { box.current = el; setOfficeEl(el); }}>
      {ROOMS.map(r => (
        <div key={r.id} className={'room' + (active.includes(r.id) ? ' active' : '')}
             ref={el => { roomEls[r.id] = el; }}>
          <div className="icon">{r.icon}</div>
          <div className="name">{r.name}</div>
          <div className="what">{r.what}</div>
          <div className="count">{counts[r.id] || ''}</div>
        </div>
      ))}
      {present.map(a => <Figure key={a} a={a} />)}
    </div>
  );
}

// never re-rendered: its position, walking and working classes and its card are set directly
const Figure = memo(function Figure({ a }: { a: AgentId }) {
  const figure = useRef<HTMLDivElement>(null), bubble = useRef<HTMLDivElement>(null);
  useEffect(() => {
    attach2d(a, figure.current, bubble.current);
    return () => attach2d(a, null, null);
  }, [a]);
  return (
    <div className="agent" ref={figure} title={AGENTS[a].name} style={{ '--ac': AGENTS[a].color } as CSSProperties}>
      <div className="bubble" ref={bubble}></div>
      <div className="body">{AGENTS[a].glyph}</div>
    </div>
  );
});
