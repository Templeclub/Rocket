// Niveau d'une semaine : ce que vaudrait une semaine de charge à ce stade. L'allégée, le bloc et l'affûtage en découlent.

import { CONFIG } from './config';
import type { LocalDate, WeekPlan } from './types';

const R = CONFIG.rules;
const P = CONFIG.plan;

export const byDate = (x: WeekPlan, y: WeekPlan) => x.weekStart.localeCompare(y.weekStart);
export const isLoad = (w: WeekPlan) => w.kind === 'load' || w.kind === 'block';

/** Heures d'une semaine ramenées à une semaine de charge (un bloc vaut plus, une allégée moins). */
export function asLoadWeek(hours: number, w: WeekPlan, prev: WeekPlan | undefined): number {
  if (isLoad(w) && prev?.kind === 'travel') return hours / P.reentryFactor;
  // Un bloc du spécifique allongé par le foot mis au repos : on compare à ce qui était prévu.
  if (w.kind === 'block') return w.level && w.targetHours ? (hours / w.targetHours) * w.level : hours / R.blockWeekCap;
  if (w.kind === 'light') return hours / P.lightFactor;
  return hours;
}

/** Niveau (heures d'une semaine de charge) de chaque semaine ; déduit de la cible pour un programme plus ancien. */
export function weekLevels(weeks: WeekPlan[]): Map<LocalDate, number> {
  const out = new Map<LocalDate, number>();
  let level = 0;
  let prev: WeekPlan | undefined;
  for (const w of [...weeks].sort(byDate)) {
    if (w.level !== undefined) level = w.level;
    else if (isLoad(w)) level = asLoadWeek(w.baseHours ?? w.targetHours, w, prev);
    else if (w.kind === 'light') level = Math.max(level, asLoadWeek(w.baseHours ?? w.targetHours, w, prev));
    out.set(w.weekStart, level);
    prev = w;
  }
  return out;
}
