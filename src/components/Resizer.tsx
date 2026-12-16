import type { PointerEvent as ReactPointerEvent } from 'react';
import { LIST_BOUNDS, SIDEBAR_BOUNDS } from '../lib/types';
import { useNotebook } from '../state/notebook';

// Pointer-capture drag, ported from the demo's setupResizers().
export function Resizer({ which }: { which: 'sidebar' | 'list' }) {
  const nb = useNotebook();

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events */
    }
    el.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const startX = e.clientX;
    const startW = which === 'sidebar' ? nb.layout.sidebarW : nb.layout.listW;
    const [min, max] = which === 'sidebar' ? SIDEBAR_BOUNDS : LIST_BOUNDS;

    const onMove = (ev: PointerEvent) => {
      const w = Math.min(max, Math.max(min, Math.round(startW + ev.clientX - startX)));
      nb.updateLayout(which === 'sidebar' ? { sidebarW: w } : { listW: w });
    };
    const onUp = () => {
      el.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };

  const hidden = which === 'sidebar' ? nb.layout.sidebarCollapsed : nb.layout.listCollapsed;

  return (
    <div
      className="pane-resizer"
      data-resize={which}
      title="Drag to resize"
      style={{ display: hidden ? 'none' : undefined }}
      onPointerDown={onPointerDown}
    />
  );
}
