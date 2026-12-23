import { useEffect, useRef } from 'react';
import { setState } from '../store';
import { setView3d } from '../office/view3d';

/** The 3D office's box. Three.js loads as its own chunk after the page has rendered; if it fails,
 *  the 2D office stays. Unmounting takes the scene down again (one canvas, no leftover timers). */
export function Office3D() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let gone = false, dispose: (() => void) | null = null;
    import('../office/office3d.js')
      .then(({ mount3d }) => {
        if (gone) return;
        const view = mount3d(host.current!);
        dispose = () => view.dispose();
        setView3d(view);
        setState({ has3d: true });
      })
      .catch(err => console.error('3D office failed to load', err));
    return () => {
      gone = true;
      setView3d(null);
      setState({ has3d: false });
      dispose?.();
    };
  }, []);
  return <div id="office3d" ref={host} role="img" aria-label="3D office"></div>;
}
