// Analyse d'une semaine écoulée par rapport à l'objectif du programme (bilan du dimanche).

import { judgeWeek } from './gamification';
import { enduranceTarget, inRange, summarize, summaryRows, type SummaryRow } from './stats';
import type { Activity, LocalDate, PlannedSession, WeekPlan } from './types';

export type WeekVerdict = 'reached' | 'close' | 'below';

export interface WeekAnalysis {
  doneH: number;
  /** Objectif du programme pour la semaine (ou les séances prévues sans programme). */
  targetH: number;
  ratio: number;
  /** Fait − objectif, en heures (négatif : il a manqué). */
  gapH: number;
  verdict: WeekVerdict;
  rows: SummaryRow[];
  /** Plus longue sortie à vélo faite, et celle que le programme prévoyait (minutes). */
  longestRideMin: number;
  longRideTargetMin?: number;
  /** Semaine tenue au sens de « Ma progression ». */
  held?: { ok: boolean; reason: string };
}

/** Objectif atteint à 95 % et plus, presque à 80 % et plus. */
export const VERDICT_RATIO = { reached: 0.95, close: 0.8 };

export function weekAnalysis(p: { weekStart: LocalDate; plan?: WeekPlan; sessions: PlannedSession[]; activities: Activity[] }): WeekAnalysis {
  const sessions = p.sessions.filter((s) => inRange(s.date, p.weekStart, 7));
  const activities = p.activities.filter((a) => inRange(a.date, p.weekStart, 7));
  const sum = summarize(sessions, activities, p.weekStart);
  const targetH = enduranceTarget(p.plan, sum);
  const doneH = sum.endurance.doneH;
  const ratio = targetH > 0 ? doneH / targetH : doneH > 0 ? 1 : 0;
  return {
    doneH,
    targetH,
    ratio,
    gapH: doneH - targetH,
    verdict: ratio >= VERDICT_RATIO.reached ? 'reached' : ratio >= VERDICT_RATIO.close ? 'close' : 'below',
    rows: summaryRows(sum),
    longestRideMin: Math.round(Math.max(0, ...activities.filter((a) => a.sport === 'gravel').map((a) => a.durationSec / 60))),
    longRideTargetMin: p.plan?.longRideMin || undefined,
    held: p.plan ? judgeWeek(p.plan, sessions, activities) : undefined,
  };
}
