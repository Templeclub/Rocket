// Animations de l'interface, sans bibliothèque : View Transitions du navigateur et CSS.
// Coupées par le réglage « Vibrations et animations » et quand le téléphone demande moins d'animations.

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

let enabled = true;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function setMotionEnabled(v: boolean) {
  enabled = v;
  document.documentElement.classList.toggle('motion-off', !v);
}

export const motionOn = () => enabled && !reduced();

/** Sens de la transition : changement d'onglet, semaine suivante ou précédente, séance déplacée. */
export type TransitionKind = 'tab' | 'next' | 'prev' | 'move';

type Doc = Document & { startViewTransition?: (cb: () => void | Promise<void>) => { finished: Promise<void> } };

let running: Promise<void> | null = null;

/** Applique un changement d'écran synchrone (état React) avec une transition animée. */
export function transition(kind: TransitionKind, update: () => void) {
  const d = document as Doc;
  if (!motionOn() || !d.startViewTransition || running) return update();
  run(kind, () => flushSync(update));
}

/**
 * Pour une action qui écrit dans la base (report, échange) : l'écran se met à jour un peu plus tard,
 * quand la requête vivante relit la base. On attend ce rendu (au plus 400 ms) avant de capturer la nouvelle image.
 */
export async function transitionAsync<T>(kind: TransitionKind, action: () => Promise<T>): Promise<T> {
  const d = document as Doc;
  if (!motionOn() || !d.startViewTransition || running) return action();
  let result!: T;
  await run(kind, async () => {
    const changed = nextDomChange(400);
    result = await action();
    await changed;
  });
  return result;
}

function run(kind: TransitionKind, cb: () => void | Promise<void>): Promise<void> {
  const root = document.documentElement;
  root.dataset.vt = kind;
  const t = (document as Doc).startViewTransition!(cb);
  running = t.finished
    .catch(() => {})
    .finally(() => {
      delete root.dataset.vt;
      running = null;
    });
  return running;
}

function nextDomChange(maxMs: number): Promise<void> {
  return new Promise((done) => {
    const main = document.querySelector('main') ?? document.body;
    const timer = setTimeout(finish, maxMs);
    const obs = new MutationObserver(() => requestAnimationFrame(finish));
    obs.observe(main, { childList: true, subtree: true, attributes: true });
    function finish() {
      clearTimeout(timer);
      obs.disconnect();
      done();
    }
  });
}

/** Nom de transition d'un élément (une carte suit sa séance quand elle change de jour). */
export const vtName = (prefix: string, id: string) => ({ viewTransitionName: `${prefix}-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}` });

/** Nombre qui défile jusqu'à sa valeur (heures du récap) : depuis 0 à l'affichage, puis d'une valeur à l'autre. */
export function useCountUp(value: number, ms = 450): number {
  const [shown, setShown] = useState(() => (motionOn() ? 0 : value));
  const from = useRef(shown);
  useEffect(() => {
    if (!motionOn()) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const v = a + (value - a) * (1 - (1 - k) ** 3);
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

/** Vrai pendant les premiers instants d'un écran : les groupes de jours apparaissent l'un après l'autre. */
export function useEntrance(ms = 900): boolean {
  const [on, setOn] = useState(() => motionOn());
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return on;
}

/** Séance qui vient de changer (cochée « Fait ») : la coche se dessine. */
export const justChanged = (updatedAt: number | undefined, ms = 4000) => !!updatedAt && Date.now() - updatedAt < ms;
