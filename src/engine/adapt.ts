// Adaptation du programme : la dernière semaine de charge décide de la suite.
// - faite à 75 % ou plus : le plan continue de monter ;
// - entre 50 et 75 % : le niveau se stabilise ;
// - moins de 50 % : le niveau baisse de 20 % (davantage si le réalisé récent est très loin du plan).
// Une adaptation acceptée réécrit les objectifs suivants : on ne se compare plus à l'ancien plan.

import { CONFIG } from './config';
import { addDays, diffDays } from './dates';
import { asLoadWeek, byDate, isLoad, weekLevels } from './levels';
import { targetWithOptions } from './planner';
import { inRange, weekDone } from './stats';
import { isEndurance } from './sports';
import { isPending } from './status';
import type { Activity, AppSettings, LocalDate, PlannedSession, WeekPlan } from './types';

const R = CONFIG.rules;
const A = CONFIG.adapt;

export type Decision = 'continue' | 'hold' | 'reduce';

export interface Adaptation {
  decision: Decision;
  /** Dernière semaine de charge jugée (absente : rien à juger encore). */
  last?: { weekStart: LocalDate; doneH: number; /** Encore prévu cette semaine-là, compté comme fait. */ upcomingH: number; targetH: number; ratio: number };
  /** Niveau prévu cette semaine, et niveau proposé. */
  plannedLevel: number;
  level: number;
  /** Le niveau proposé est plus bas que le plan : il y a quelque chose à adapter. */
  needed: boolean;
  /** Objectif de la semaine après adaptation (et garde-fou du bloc). */
  targetH: number;
  /** Garde-fou : heures maximales d'un bloc, d'après ma plus grosse semaine récente. */
  blockMaxH?: number;
  /** Le garde-fou raccourcit le bloc. */
  capped: boolean;
}

export interface AdaptInput {
  week: WeekPlan;
  weeks: WeekPlan[];
  activities: Activity[];
  settings: AppSettings;
  today: LocalDate;
  /** Séances de la semaine en cours : ce qui reste à faire compte comme fait (bilan du dimanche). */
  sessions?: PlannedSession[];
}

export function adaptation(p: AdaptInput): Adaptation {
  const { week, today } = p;
  const weeks = [...p.weeks].sort(byDate);
  const prior = weeks.filter((w) => w.weekStart < week.weekStart);
  const levels = weekLevels(weeks);
  const plannedLevel = levels.get(week.weekStart) ?? 0;
  const keep: Adaptation = { decision: 'continue', plannedLevel, level: plannedLevel, needed: false, targetH: week.targetHours, capped: false };
  // Rien d'enregistré ces dernières semaines : impossible de juger, le plan reste tel quel.
  const recent = p.activities.some((a) => diffDays(week.weekStart, a.date) > 0 && diffDays(week.weekStart, a.date) <= 7 * R.rollingLookbackWeeks);
  if (!recent) return keep;

  const upcoming = (w: LocalDate) =>
    (p.sessions ?? []).filter((s) => s.date >= today && inRange(s.date, w, 7) && isPending(s) && isEndurance(s.sport)).reduce((t, s) => t + s.targetDurationMin, 0) / 60;
  const done = (w: LocalDate) => weekDone(p.activities, w).hours;

  let out = keep;
  const last = prior.filter((w) => isLoad(w) && !w.excluded).at(-1);
  // Semaine pas encore terminée : jugée seulement si on connaît ses séances restantes et qu'elle précède directement.
  const over = last && diffDays(today, last.weekStart) >= 7;
  const nearlyOver = last && !over && today >= last.weekStart && !!p.sessions && addDays(last.weekStart, 7) === week.weekStart;
  if (last && last.targetHours > 0 && (over || nearlyOver)) {
    const upcomingH = over ? 0 : upcoming(last.weekStart);
    const doneH = done(last.weekStart);
    const ratio = (doneH + upcomingH) / last.targetHours;
    const lastLevel = levels.get(last.weekStart)!;
    const decision: Decision = ratio >= A.followRatio ? 'continue' : ratio >= A.holdRatio ? 'hold' : 'reduce';
    let level = plannedLevel;
    if (decision === 'hold') level = Math.min(plannedLevel, lastLevel);
    if (decision === 'reduce') {
      // Une semaine perdue : −20 %. Plusieurs mois loin du plan : on revient près du réalisé.
      const best = Math.max(
        0,
        ...prior
          .map((w, i) => ({ w, prev: prior[i - 1] }))
          .filter(({ w }) => w.weekStart <= last.weekStart && diffDays(last.weekStart, w.weekStart) < 7 * A.groundWeeks && (isLoad(w) || w.kind === 'light'))
          .map(({ w, prev }) => asLoadWeek(done(w.weekStart), w, prev)),
      );
      level = Math.min(plannedLevel, Math.max(A.minLevelH, Math.min(lastLevel * A.reduceFactor, best * A.groundFactor)));
    }
    const needed = plannedLevel - level > A.toleranceH;
    out = { ...keep, decision, last: { weekStart: last.weekStart, doneH, upcomingH, targetH: last.targetHours, ratio }, level: needed ? level : plannedLevel, needed };
    if (needed) out.targetH = targetAt(week, level / plannedLevel, weeks, p.settings);
  }

  // Garde-fou du bloc : seulement quand les semaines d'avant sont connues.
  if (week.kind === 'block' && addDays(week.weekStart, -7) <= today) {
    const best = Math.max(0, ...Array.from({ length: A.blockLookbackWeeks }, (_, k) => addDays(week.weekStart, -7 * (k + 1))).map((w) => done(w) + upcoming(w)));
    // Jamais moins qu'une semaine de charge à ce niveau.
    const max = Math.floor(Math.max(A.minLevelH, out.level, best * A.blockMaxRatio) * 4) / 4;
    out = { ...out, blockMaxH: max, capped: out.targetH > max + R.volumeToleranceH };
    if (out.capped) out.targetH = max;
  }
  return out;
}

/** Objectif de la semaine si son niveau est multiplié par ce facteur (choix de foot compris). */
function targetAt(week: WeekPlan, factor: number, weeks: WeekPlan[], settings: AppSettings): number {
  const i = weeks.findIndex((w) => w.weekStart === week.weekStart);
  const raceWeek = weeks.find((w) => w.kind === 'race')?.weekStart ?? weeks.at(-1)!.weekStart;
  return targetWithOptions({ ...week, baseHours: (week.baseHours ?? week.targetHours) * factor }, weeks[i - 1], settings.availability, raceWeek);
}

/** Niveau atteint avant l'affûtage si je tiens le plan à partir de cette semaine et de ce niveau. */
export function projectedLevel(week: WeekPlan, level: number, weeks: WeekPlan[], hold: boolean, peak: number): number {
  let l = level;
  let growing = !hold;
  for (const w of [...weeks].sort(byDate)) {
    if (w.weekStart < week.weekStart || w.kind === 'taper' || w.kind === 'race') continue;
    if (w.weekStart > week.weekStart && w.kind !== 'travel' && growing) l = Math.min(l * R.weeklyGrowth, peak);
    if (isLoad(w)) growing = true;
  }
  return l;
}

/**
 * Plus longue sortie à prendre pour base (minutes) : ce que j'ai vraiment fait ces 8 dernières semaines,
 * et ce qui est prévu d'ici là. Sans aucune sortie enregistrée : le plan.
 */
export function longestRideMin(p: { before: LocalDate; today: LocalDate; weeks: WeekPlan[]; activities: Activity[] }): number {
  const prior = p.weeks.filter((w) => w.weekStart < p.before);
  const rides = p.activities.filter((a) => a.sport === 'gravel' && a.date < p.before && diffDays(p.before, a.date) <= 7 * R.rollingLookbackWeeks).map((a) => a.durationSec / 60);
  const ahead = prior.filter((w) => !rides.length || addDays(w.weekStart, 7) > p.today).map((w) => w.longRideMin);
  return Math.round(Math.max(CONFIG.startVolume.longestRideMin, ...rides, ...ahead));
}
