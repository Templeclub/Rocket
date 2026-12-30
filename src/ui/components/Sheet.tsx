import { useEffect, useRef, type ReactNode } from 'react';
import { motionOn } from '../motion';
import { IconX } from './Icons';

/** Distance (px) ou vitesse (px/ms) de glissé vers le bas qui ferme le panneau. */
const CLOSE_PX = 110;
const CLOSE_SPEED = 0.6;

/** Panneau qui monte du bas de l'écran (atteignable au pouce) ; on le ferme en le glissant vers le bas. */
export function Sheet({
  title,
  onClose,
  children,
  full = false,
  footer,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  full?: boolean;
  footer?: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ x: number; y: number; t: number; dy: number; fromBody: boolean; active: boolean } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setY = (y: number, settle = false) => {
    const p = panel.current;
    if (!p) return;
    p.classList.toggle('sheet-settle', settle);
    p.classList.toggle('sheet-dragging', !settle);
    p.style.transform = y ? `translateY(${y}px)` : '';
    if (backdrop.current) backdrop.current.style.opacity = y ? String(Math.max(0.2, 1 - y / (p.offsetHeight || 600))) : '';
  };

  const start = (fromBody: boolean) => (e: React.TouchEvent) => {
    // Depuis le contenu : seulement s'il est déjà tout en haut (sinon, c'est un défilement).
    if (fromBody && (body.current?.scrollTop ?? 0) > 0) return;
    drag.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dy: 0, fromBody, active: !fromBody };
  };
  const move = (e: React.TouchEvent) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.touches[0].clientY - d.y;
    const dx = e.touches[0].clientX - d.x;
    if (!d.active) {
      // Depuis le contenu, on ne prend la main que pour un geste franchement vers le bas (pas un défilement horizontal).
      if (dy < -4 || Math.abs(dx) > Math.abs(dy) || (body.current?.scrollTop ?? 0) > 0) return void (drag.current = null);
      if (dy < 10) return;
      d.active = true;
    }
    d.dy = Math.max(0, dy);
    setY(d.dy);
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.active) return;
    const speed = d.dy / Math.max(1, Date.now() - d.t);
    if (d.dy > CLOSE_PX || speed > CLOSE_SPEED) {
      const p = panel.current;
      if (p && motionOn()) {
        setY(p.offsetHeight, true);
        window.setTimeout(onClose, 200);
      } else onClose();
    } else setY(0, true);
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col justify-end" role="dialog" aria-modal="true">
      <button ref={backdrop} className="sheet-backdrop absolute inset-0 bg-black/45 transition-opacity" aria-label="Fermer" onClick={onClose} />
      <div
        ref={panel}
        className={`animate-sheet relative bg-surface rounded-t-3xl shadow-2xl flex flex-col w-full max-w-xl mx-auto ${full ? 'h-[94dvh]' : 'max-h-[85dvh]'}`}
      >
        <div onTouchStart={start(false)} onTouchMove={move} onTouchEnd={end} onTouchCancel={end} className="touch-none">
          <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-line" aria-hidden="true" />
          <div className="flex items-center gap-2 px-4 pt-2 pb-2">
            <div className="flex-1 font-display font-semibold text-lg truncate">{title}</div>
            <button onClick={onClose} className="p-2 -mr-2 text-muted" aria-label="Fermer">
              <IconX />
            </button>
          </div>
        </div>
        <div ref={body} onTouchStart={start(true)} onTouchMove={move} onTouchEnd={end} onTouchCancel={end} className="flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {children}
        </div>
        {footer && <div className="border-t border-line px-4 py-3 pb-safe">{footer}</div>}
      </div>
    </div>
  );
}
