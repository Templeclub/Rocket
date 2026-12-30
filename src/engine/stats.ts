// Dérivés non stockés : heures prévues et faites par sport pour une période.

import { addDays, diffDays } from './dates';
import { isEndurance, sportKey, SPORT_KEYS } from './sports';
import type { Activity, LocalDate, PlannedSession, SportKey, WeekPlan } from './types';

export interface SportHours {
  plannedH: number;
  doneH: number;
  plannedCount: number;
  doneCount: number;
}

export interface WeekSummary {
  bySport: Record<SportKey, SportHours>;
  /** Total des heures d'endurance (vélo, course, natation). */
  endurance: SportHours;
  /** Total de toutes les activités (foot et enduro inclus). */
  all: SportHours;
  /** Séances prévues faites / séances prévues non annulées (null s'il n'y en a aucune). */
  completionRate: number | null;
}

const empty = (): SportHours => ({ plannedH: 0, doneH: 0, plannedCount: 0, doneCount: 0 });

export function inRange(d: LocalDate, start: LocalDate, days: number): boolean {
  const k = diffDays(d, start);
  return k >= 0 && k < days;
}

export function summarize(
  sessions: PlannedSession[],
  activities: Activity[],
  start: LocalDate,
  days = 7,
): WeekSummary {
  const bySport = Object.fromEntries(SPORT_KEYS.map((k) => [k, empty()])) as Record<SportKey, SportHours>;
  const endurance = empty();
  const all = empty();
  let counted = 0;
  let done = 0;

  for (const s of sessions) {
    if (!inRange(s.date, start, days) || s.status === 'cancelled') continue;
    const h = s.targetDurationMin / 60;
    const k = sportKey(s.sport, s.environment);
    for (const t of isEndurance(s.sport) ? [bySport[k], endurance, all] : [bySport[k], all]) {
      t.plannedH += h;
      t.plannedCount += 1;
    }
    counted += 1;
    if (s.status === 'done') done += 1;
  }

  for (const a of activities) {
    if (!inRange(a.date, start, days)) continue;
    const h = a.durationSec / 3600;
    const k = sportKey(a.sport, a.environment);
    for (const t of isEndurance(a.sport) ? [bySport[k], endurance, all] : [bySport[k], all]) {
      t.doneH += h;
      t.doneCount += 1;
    }
  }

  return { bySport, endurance, all, completionRate: counted ? done / counted : null };
}

export function weekEnd(start: LocalDate): LocalDate {
  return addDays(start, 6);
}

/**
 * Objectif d'endurance d'une semaine : la cible du programme (elle ne change qu'au recalcul du programme),
 * et non la somme des séances posées cette semaine-là. Sans programme pour cette semaine : les séances prévues.
 */
export function enduranceTarget(plan: Pick<WeekPlan, 'targetHours'> | undefined, sum: WeekSummary): number {
  return plan ? plan.targetHours : sum.endurance.plannedH;
}

/** Une ligne du récap de la semaine : le vélo regroupe extérieur et home-trainer, le reste par discipline. */
export interface SummaryRow {
  key: 'bike' | Exclude<SportKey, 'gravel-out' | 'gravel-in'>;
  plannedH: number;
  doneH: number;
  /** Pour le vélo : le détail extérieur / home-trainer (couleurs de la barre). */
  parts?: { k: 'gravel-out' | 'gravel-in'; plannedH: number; doneH: number }[];
}

/**
 * Lignes du récap : une sortie prévue dehors et faite sur Rouvy compte dans le même total vélo
 * (au lieu de « gravel 0 / 1h30 » et « HT 1h37 / 0 »). Les lignes vides sont omises.
 */
export function summaryRows(sum: WeekSummary): SummaryRow[] {
  const out = sum.bySport['gravel-out'];
  const ind = sum.bySport['gravel-in'];
  const rows: SummaryRow[] = [
    {
      key: 'bike',
      plannedH: out.plannedH + ind.plannedH,
      doneH: out.doneH + ind.doneH,
      parts: [
        { k: 'gravel-out', plannedH: out.plannedH, doneH: out.doneH },
        { k: 'gravel-in', plannedH: ind.plannedH, doneH: ind.doneH },
      ],
    },
    ...(['run', 'swim', 'football', 'enduro'] as const).map((k) => ({ key: k, plannedH: sum.bySport[k].plannedH, doneH: sum.bySport[k].doneH })),
  ];
  return rows.filter((r) => r.plannedH > 0 || r.doneH > 0);
}

export function weekDone(activities: Activity[], weekStart: LocalDate): { hours: number; sessions: number } {
  // Rythme réel en heures d'endurance : le foot et l'enduro comptent dans la charge, pas dans le volume.
  const list = activities.filter((a) => inRange(a.date, weekStart, 7) && isEndurance(a.sport));
  return { hours: list.reduce((s, a) => s + a.durationSec / 3600, 0), sessions: list.length };
}
