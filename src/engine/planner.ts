// Génération du programme jusqu'à l'objectif.
// 1. macro-plan : phase, type de semaine (charge, allégée, bloc, voyage, affûtage) et volume cible ;
// 2. construction de chaque semaine en séances, en respectant les disponibilités et les règles 4 à 8.

import { CONFIG } from './config';
import { addDays, diffDays, isoWeekday, startOfWeek, weekDays } from './dates';
import { weekLevels } from './levels';
import { newId } from './library';
import { isEndurance } from './sports';
import { daylight, fitsInDaylight, parseClock } from './sun';
import type {
  AppSettings,
  Availability,
  ExceptionKind,
  FootballOff,
  Goal,
  LocalDate,
  Phase,
  PlannedSession,
  SessionContent,
  WeekKind,
  WeekPlan,
} from './types';
import {
  football,
  footballBike,
  htEndurance,
  htIntense,
  htOpeners,
  longRide,
  outdoorEndurance,
  run,
  swim,
  trainerVariant,
  type RideEfforts,
  type RunKind,
} from './workouts';

const R = CONFIG.rules;
const P = CONFIG.plan;

export const PHASE_LABEL: Record<Phase, string> = {
  base: 'Base',
  development: 'Développement',
  specific: 'Spécifique',
  taper: 'Affûtage',
};

export const KIND_LABEL: Record<WeekKind, string> = {
  load: 'semaine de charge',
  light: 'semaine allégée',
  block: 'semaine bloc',
  travel: 'voyage, course uniquement',
  taper: 'affûtage',
  race: 'semaine de l’objectif',
};

/** Semaines dont le volume est volontairement réduit : exclues du rythme réel. */
export const REDUCED_KINDS: WeekKind[] = ['light', 'travel', 'taper', 'race'];

export function raceWeekOf(goal: Goal): LocalDate {
  return startOfWeek(goal.date);
}

export function phaseOf(weekStart: LocalDate, raceWeek: LocalDate): Phase {
  if (diffDays(raceWeek, weekStart) < CONFIG.phases.taperWeeks * 7) return 'taper';
  if (weekStart <= CONFIG.phases.baseEnd) return 'base';
  if (weekStart <= CONFIG.phases.devEnd) return 'development';
  return 'specific';
}

export function dayException(date: LocalDate, a: Availability): ExceptionKind | null {
  const e = a.exceptions.find((x) => x.start <= date && date <= x.end);
  return e ? e.kind : null;
}

/** Jours à Paris d'une semaine : saisis dans la vue semaine, sinon ceux de la semaine type (hors congés et voyages). */
export function parisDaysOf(weekStart: LocalDate, a: Availability): LocalDate[] {
  const explicit = a.parisByWeek?.[weekStart];
  if (explicit) return [...explicit].sort();
  return weekDays(weekStart).filter((d) => a.template[isoWeekday(d)]?.paris && dayException(d, a) === null);
}

/** Jour de la course à Paris : le 2e jour de présence (consécutive ou non), sinon aucun. */
export function parisRunDay(weekStart: LocalDate, a: Availability): LocalDate | null {
  const days = parisDaysOf(weekStart, a).filter((d) => {
    const exc = dayException(d, a);
    return exc !== 'runOnly' && exc !== 'unavailable';
  });
  return days.length >= 2 ? days[1] : null;
}

export type FootballMode = 'play' | FootballOff;

/** Créneaux de foot d'une semaine (lundi et jeudi, sauf à Paris, en voyage ou indisponible) et ce que j'en fais. */
export function footballSlots(weekStart: LocalDate, a: Availability): { date: LocalDate; mode: FootballMode }[] {
  const paris = new Set(parisDaysOf(weekStart, a));
  const blockMonday = a.blockShift?.includes(addDays(weekStart, -7)) ? weekStart : null;
  return weekDays(weekStart)
    .filter((d) => {
      const exc = dayException(d, a);
      // Pas de foot à Paris, en voyage ni pendant les congés (club en pause) : à ajouter à la main si je joue.
      return a.footballDays.includes(isoWeekday(d)) && !paris.has(d) && exc === null && d !== blockMonday;
    })
    .map((date) => ({ date, mode: a.footballOff?.[date] ?? 'play' }));
}

/** Jours où je joue au foot cette semaine-là. */
export function footballDaysOf(weekStart: LocalDate, a: Availability): LocalDate[] {
  return footballSlots(weekStart, a)
    .filter((s) => s.mode === 'play')
    .map((s) => s.date);
}

/** Long week-end décalé au samedi-dimanche-lundi (lundi férié) : son 3e jour tombe la semaine suivante. */
export function isShiftedBlock(w: WeekPlan | undefined, a: Availability): boolean {
  return w?.kind === 'block' && !!a.blockShift?.includes(w.weekStart);
}

/** Le lundi qui suit est férié : ce bloc peut se faire sans poser le vendredi. */
export function canShiftBlock(w: WeekPlan): boolean {
  return w.kind === 'block' && CONFIG.availability.holidayMondays.includes(addDays(w.weekStart, 7));
}

const BLOCK_DAYS_NOTE = {
  fri: 'Long week-end : pose ton vendredi pour enchaîner 3 longues journées (sinon décale la sortie du vendredi).',
  mon: 'Long week-end : samedi, dimanche et lundi férié, sans poser de jour.',
};

/** Notes d'une semaine accordées aux jours choisis pour le long week-end. */
export function notesWithOptions(w: WeekPlan, a: Availability): string[] {
  const { fri, mon } = BLOCK_DAYS_NOTE;
  return w.notes.map((n) => (n === fri || n === mon ? (isShiftedBlock(w, a) ? mon : fri) : n));
}

const bikeSwapHours = (w: WeekPlan, a: Availability) =>
  w.kind === 'race' || w.kind === 'travel' ? 0 : (footballSlots(w.weekStart, a).filter((s) => s.mode === 'bike').length * a.footballMin) / 60;

/** Heures du 3e jour d'un bloc décalé (à compter sur la semaine suivante). */
function shiftedMondayHours(block: WeekPlan, a: Availability): number {
  const last = P.blockShares[2];
  return ((block.targetHours - bikeSwapHours(block, a)) * last) / (1 - last);
}

/**
 * Cible d'une semaine après mes choix de foot et de long week-end :
 * - foot mis au repos une semaine de bloc (spécifique) : le bloc s'allonge ;
 * - foot remplacé par du vélo : ces heures s'ajoutent, elles ne raccourcissent pas les sorties longues ;
 * - bloc décalé : le lundi est compté sur la semaine suivante.
 */
export function targetWithOptions(week: WeekPlan, prev: WeekPlan | undefined, a: Availability, raceWeek: LocalDate): number {
  if (week.kind === 'race' || week.kind === 'travel') return week.targetHours;
  let t = week.baseHours ?? week.targetHours;
  if (week.kind === 'block' && week.phase === 'specific' && prev?.kind !== 'travel') {
    const rest = footballSlots(week.weekStart, a).filter((s) => s.mode === 'rest').length;
    const isLast = phaseOf(addDays(week.weekStart, 14), raceWeek) === 'taper';
    const factors = isLast ? P.lastBlockFactor : P.specificBlockFactor;
    t = (t / R.blockWeekCap) * factors[Math.min(rest, factors.length - 1)];
  }
  if (week.capHours !== undefined) t = Math.min(t, week.capHours);
  if (isShiftedBlock(week, a)) t *= 1 - P.blockShares[2];
  if (prev && isShiftedBlock(prev, a)) t += shiftedMondayHours(prev, a);
  t += bikeSwapHours(week, a);
  return Math.floor(t * 4 + 1e-9) / 4;
}

/**
 * Présence à Paris après un tap sur le point d'un jour :
 * - semaine sans Paris → N jours (2 par défaut) à partir du jour touché ;
 * - jour à Paris → retiré ;
 * - autre jour → ajouté seul (on compose ainsi 1, 2, 3 jours… ou des jours non consécutifs).
 */
export function toggleParisDay(current: LocalDate[], day: LocalDate, weekStart: LocalDate, length: number = CONFIG.availability.parisDefaultLength): LocalDate[] {
  if (current.includes(day)) return current.filter((d) => d !== day).sort();
  if (current.length) return [...current, day].sort();
  const end = addDays(weekStart, 6);
  return Array.from({ length }, (_, i) => addDays(day, i)).filter((d) => d <= end);
}

function countDays(weekStart: LocalDate, a: Availability, pred: (k: ExceptionKind | null, wd: number) => boolean): number {
  return weekDays(weekStart).filter((d) => pred(dayException(d, a), isoWeekday(d))).length;
}

const isTravelWeek = (w: LocalDate, a: Availability) => countDays(w, a, (k) => k === 'runOnly' || k === 'unavailable') >= 4;
const isLeaveBlockWeek = (w: LocalDate, a: Availability) => countDays(w, a, (k, wd) => k === 'leave' && wd <= 5) >= R.blockWeekMinLeaveDays;

export interface PlanHistory {
  /** Semaines déjà planifiées avant la date de départ (pour reprendre le cycle). */
  weeks?: WeekPlan[];
  /** Niveau de reprise (adaptation) : tenu jusqu'à la prochaine semaine de charge, puis +10 % par semaine. Absent : le plan continue. */
  level?: number;
  /** Garde-fou de la première semaine, si c'est un bloc. */
  capHours?: number;
  /** Plus longue sortie récente (minutes). */
  longestRideMin?: number;
}

export interface PlanInput {
  startWeek: LocalDate;
  goal: Goal;
  settings: AppSettings;
  history?: PlanHistory;
  /** Séances gardées (faites, manuelles, jalons) : leurs jours sont occupés et leur durée est déduite du volume. */
  keep?: PlannedSession[];
  now?: number;
}

/** Niveau de la dernière semaine déjà prévue (0 sans passé). */
function weekLevel(prior: WeekPlan[]): number {
  return [...weekLevels(prior).values()].at(-1) ?? 0;
}

/** Phase, type et volume cible de chaque semaine, de la semaine de départ à celle de l'objectif. */
export function macroPlan(input: PlanInput): WeekPlan[] {
  const { settings, goal } = input;
  const a = settings.availability;
  const peak = settings.volume.peakWeeklyHours;
  const now = input.now ?? Date.now();
  const raceWeek = raceWeekOf(goal);
  const prior = (input.history?.weeks ?? []).filter((w) => w.weekStart < input.startWeek).sort((x, y) => x.weekStart.localeCompare(y.weekStart));

  // Reprise du cycle : semaines de charge depuis la dernière semaine réduite, et dernière semaine bloc.
  let streak: number;
  let lastBlockIdx = -Infinity;
  let prevKind: WeekKind | undefined = prior.at(-1)?.kind;
  let beforePrevKind: WeekKind | undefined = prior.at(-2)?.kind;
  if (prior.length) {
    streak = 0;
    for (let i = prior.length - 1; i >= 0 && !REDUCED_KINDS.includes(prior[i].kind); i--) streak++;
    // Aucune semaine réduite depuis le début du programme : on compte depuis la dernière allégée connue avant lui.
    if (streak === prior.length) streak = Math.max(streak, diffDays(input.startWeek, R.lastLightWeek) / 7 - 1);
    const lb = [...prior].reverse().find((w) => w.kind === 'block');
    if (lb) lastBlockIdx = -diffDays(input.startWeek, lb.weekStart) / 7;
  } else {
    streak = Math.max(0, diffDays(input.startWeek, R.lastLightWeek) / 7 - 1);
  }
  // Niveau de départ : celui de l'adaptation, sinon celui des semaines déjà prévues, sinon la valeur de départ.
  const adapted = input.history?.level;
  let hold = adapted !== undefined;
  // Tendance : monte de 10 % chaque semaine (hors voyage), plafonnée au pic ; les semaines allégées sont un creux, pas un retour en arrière.
  let level = adapted ?? (weekLevel(prior) || settings.volume.startWeeklyHours / R.weeklyGrowth); // sans passé, la 1re semaine vaut le départ

  const weeks: WeekPlan[] = [];
  for (let i = 0, w = input.startWeek; w <= raceWeek; i++, w = addDays(w, 7)) {
    const phase = phaseOf(w, raceWeek);
    const notes: string[] = [];
    let kind: WeekKind;
    const sinceBlock = i - lastBlockIdx;
    const every = phase === 'specific' ? R.blockWeekEveryWeeksSpecific : R.blockWeekEveryWeeks;
    const blockAllowed = sinceBlock >= every;
    const leaveBlockSoon = [1, 2].some((k) => isLeaveBlockWeek(addDays(w, 7 * k), a));

    if (w === raceWeek) kind = 'race';
    else if (phase === 'taper') kind = 'taper';
    else if (isTravelWeek(w, a)) kind = 'travel';
    // Bloc de reprise après le voyage : trois semaines déjà creuses avant lui, donc pas d'allégée derrière.
    else if (prevKind === 'block' && beforePrevKind !== 'travel') kind = 'light';
    // Spécifique : un long week-end de 3 jours une semaine sur deux (3 week-ends prolongés entre fin février et fin mars).
    else if (phase === 'specific' && blockAllowed) kind = 'block';
    else if (streak >= R.lightWeekEveryMax - 1) kind = 'light';
    else if (blockAllowed && isLeaveBlockWeek(w, a)) kind = 'block';
    else if (streak >= R.lightWeekEveryMin - 1 && leaveBlockSoon) {
      kind = 'light';
      notes.push('Allégée une semaine plus tôt pour arriver frais sur le bloc des congés.');
    } else kind = 'load';

    if (kind !== 'travel' && kind !== 'race' && kind !== 'taper') level = Math.min(hold ? level : level * R.weeklyGrowth, peak);
    if (kind === 'load' || kind === 'block') hold = false;
    let target: number;
    switch (kind) {
      case 'load':
        target = prevKind === 'travel' ? level * P.reentryFactor : level;
        if (prevKind === 'travel') notes.push('Reprise après le voyage : volume contenu.');
        break;
      case 'block':
        // Juste après le voyage : pas de surcharge, le long week-end reprend le volume de charge.
        target = prevKind === 'travel' ? level * P.reentryFactor : Math.min(level * R.blockWeekCap, peak * R.blockWeekCap);
        notes.push(
          isLeaveBlockWeek(w, a)
            ? 'Semaine bloc sur les congés : 3 longues journées enchaînées.'
            : a.blockShift?.includes(w)
              ? BLOCK_DAYS_NOTE.mon
              : BLOCK_DAYS_NOTE.fri,
        );
        if (prevKind === 'travel') notes.push('Reprise après le voyage : journées en endurance, sans forcer.');
        break;
      case 'light':
        target = level * P.lightFactor;
        break;
      case 'travel':
        target = P.travelRunsMin.reduce((t, x) => t + x, 0) / 60;
        notes.push('À l’étranger : course à pied uniquement, pas de foot.');
        break;
      case 'taper':
        target = level * P.taperFactor;
        break;
      case 'race':
        target = level * P.raceWeekFactor;
        notes.push('Semaine de l’objectif : déblocage léger, repos ; pas de foot.');
        break;
    }

    if (kind === 'load' || kind === 'block') {
      streak++;
      if (kind === 'block') lastBlockIdx = i;
    } else streak = 0;
    beforePrevKind = prevKind;
    prevKind = kind;
    const plan: WeekPlan = { weekStart: w, phase, kind, targetHours: Math.floor(target * 4 + 1e-9) / 4, baseHours: target, level, longRideMin: 0, notes, generatedAt: now, version: CONFIG.planVersion };
    if (i === 0 && adapted !== undefined) plan.adapted = true;
    if (i === 0 && kind === 'block' && input.history?.capHours !== undefined) plan.capHours = input.history.capHours;
    plan.targetHours = targetWithOptions(plan, weeks.at(-1) ?? prior.at(-1), a, raceWeek);
    weeks.push(plan);
  }
  return weeks;
}

// --- Construction d'une semaine ---

interface Day {
  date: LocalDate;
  wd: number;
  exc: ExceptionKind | null;
  minutes: number;
  paris: boolean;
}

interface BuildCtx {
  settings: AppSettings;
  /** Jours déjà occupés (séances faites ou gardées, jours passés) : rien n'y est ajouté. */
  occupied?: Set<LocalDate>;
  /** Minutes d'endurance déjà couvertes par les séances gardées. */
  keptMin?: number;
  goal: Goal;
  /** Semaine précédente du programme (repos après un bloc, 3e jour d'un bloc décalé). */
  prevWeek?: WeekPlan;
  /** Plus longue sortie prévue ou faite jusqu'ici (minutes). */
  longest: number;
  /** Nombre de séances structurées déjà générées par phase (progression). */
  intenseCount: Record<Phase, number>;
  /** Nombre de semaines de charge ou bloc déjà générées en spécifique. */
  specificCount: number;
  /** Dernière semaine de charge (ou long week-end) avant l'affûtage ? */
  lastLoadBeforeTaper: boolean;
  /** Le bloc de la semaine précédente était-il le dernier (répétition générale) ? */
  prevLastBlock?: boolean;
  /** La sortie de nuit est-elle déjà prévue ? */
  nightPlanned?: boolean;
  now: number;
}

function session(c: SessionContent, date: LocalDate, now: number, alternative?: SessionContent): PlannedSession {
  return { ...c, id: newId(), date, status: 'planned', origin: 'generated', alternative, createdAt: now, updatedAt: now };
}

function isWeekend(d: Day) {
  return d.wd >= 6;
}
/** Journée entière disponible : week-end ou congé. */
function isFreeDay(d: Day) {
  return d.exc === 'leave' || (d.exc === null && isWeekend(d));
}
function canBike(d: Day) {
  return d.exc !== 'runOnly' && d.exc !== 'unavailable' && !d.paris;
}

const BLOCK_NOTE = 'Enchaînement : rester en Z2, tester la récupération et l’alimentation.';

export function buildWeek(week: WeekPlan, ctx: BuildCtx): PlannedSession[] {
  const a = ctx.settings.availability;
  const now = ctx.now;
  const startMin = parseClock(a.weekdayMorningStart);
  const paris = new Set(parisDaysOf(week.weekStart, a));
  const days: Day[] = weekDays(week.weekStart).map((date) => {
    const wd = isoWeekday(date);
    const t = a.template[wd] ?? { minutes: 0, paris: false };
    const exc = dayException(date, a);
    const inParis = paris.has(date) && exc !== 'runOnly' && exc !== 'unavailable';
    // Capacité d'un jour de semaine à la maison : le plus long du matin (7h30) ou du home-trainer le soir.
    const home = exc === 'leave' ? P.weekendMaxMin : Math.max(t.minutes, wd <= 5 ? t.evening ?? 0 : 0);
    return { date, wd, exc, minutes: inParis ? 40 : home, paris: inParis };
  });
  const out: PlannedSession[] = [];
  const add = (c: SessionContent, d: Day, alt?: SessionContent) => out.push(session(c, d.date, now, alt));
  const used = new Set<LocalDate>(ctx.occupied ?? []);
  const take = (d: Day | undefined) => (d ? (used.add(d.date), d) : undefined);
  const phase = week.phase;
  const tmpl = (d: Day) => a.template[d.wd] ?? { minutes: 0, paris: false };

  // Football : lundi et jeudi, sauf à Paris, en voyage ou si je l'ai remplacé ; prioritaire ce jour-là.
  // Semaine de l'objectif : pas de foot (risque de blessure).
  const slots = week.kind === 'travel' || week.kind === 'race' ? [] : footballSlots(week.weekStart, a);
  const footDays = slots.filter((s) => s.mode === 'play').map((s) => s.date);
  const footWds = footDays.map((d) => isoWeekday(d));
  for (const fd of footDays) {
    const d = days.find((x) => x.date === fd)!;
    if (!used.has(d.date)) add(football(a.footballMin), take(d)!);
  }
  let budget = Math.round(week.targetHours * 60) - (ctx.keptMin ?? 0);

  // Foot remplacé : vélo le soir à la même heure (compté dans la cible), ou jour laissé au repos.
  for (const s of slots) {
    if (s.mode === 'play' || used.has(s.date)) continue;
    const d = take(days.find((x) => x.date === s.date))!;
    if (s.mode === 'bike') {
      const { alternative, ...bike } = footballBike(a.footballMin, phase);
      add(bike, d, alternative);
      budget -= a.footballMin;
    }
  }

  // Voyage : course uniquement.
  if (week.kind === 'travel') {
    const kinds: RunKind[] = ['footing', 'côtes', 'sortie longue'];
    const prefs = [1, 3, 6];
    P.travelRunsMin.forEach((m, i) => {
      const d = days.find((x) => x.wd >= prefs[i] && !used.has(x.date) && x.exc !== 'unavailable');
      if (d) add(run(m, kinds[i]), take(d)!, swim(m));
    });
    return finish(out, week);
  }

  /** Jour de semaine à la maison, libre (hors Paris, foot, voyage). */
  const homeDay = (d: Day) => !used.has(d.date) && d.wd <= 5 && (d.exc === null || d.exc === 'leave') && !d.paris && d.minutes >= P.minWeekdayMin;
  /** Extérieur possible : congé (en journée) ou séance du matin entièrement de jour (R8). */
  const daylightOk = (d: Day, m: number) => d.exc === 'leave' || (m <= tmpl(d).minutes && fitsInDaylight(d.date, startMin, m));
  const eveningNote = (d: Day, m: number) => (d.exc !== 'leave' && m > tmpl(d).minutes ? 'Le soir sur le home-trainer.' : undefined);
  const notNearFootball = (d: Day) => footWds.every((f) => Math.abs(d.wd - f) > R.footballBufferDays);
  /** Endurance de semaine : dehors le matin s'il fait jour, sinon home-trainer (le soir si plus long que le matin). */
  const weekdayEndurance = (d: Day, m: number) => {
    if (daylightOk(d, m)) add(outdoorEndurance(m, phase), take(d)!, htEndurance(m));
    else {
      const c = htEndurance(m);
      c.notes = eveningNote(d, m);
      add(c, take(d)!);
    }
  };

  const light = week.kind === 'light';
  const taper = week.kind === 'taper';
  const block = week.kind === 'block';

  // Semaine de l'objectif : déblocage en milieu de semaine, activation la veille du départ.
  if (week.kind === 'race') {
    const k = take(days.filter((d) => homeDay(d) && d.wd <= 4).at(-1));
    if (k) add(htOpeners(Math.min(45, k.minutes)), k);
    const fri = days.find((d) => d.wd === 5 && !used.has(d.date) && canBike(d));
    if (fri) {
      const outdoor = daylightOk(fri, 30);
      add(outdoor ? outdoorEndurance(30, phase, 'optional', 'Activation 30\'') : htEndurance(30, 'optional', 'HT Activation 30\''), take(fri)!);
    }
    return finish(out, week);
  }

  // Lendemain de bloc : le 3e jour d'un bloc décalé au lundi, sinon repos.
  const longCap =
    phase === 'specific' || isShiftedBlock(ctx.prevWeek, a)
      ? Math.min(ctx.longest + P.specificLongRideIncreaseMin, P.specificLongRideMaxMin)
      : Math.min(ctx.longest + R.longestRideIncreaseMin, P.weekendMaxMin);
  const round = (m: number) => Math.max(0, Math.floor(m / P.roundMin) * P.roundMin);
  if (ctx.prevWeek?.kind === 'block') {
    const mon = days[0];
    if (isShiftedBlock(ctx.prevWeek, a) && !used.has(mon.date) && canBike(mon)) {
      const m = Math.min(round(shiftedMondayHours(ctx.prevWeek, a) * 60), longCap);
      add(longRide(m, 'specific', { title: ctx.prevLastBlock ? 'Répétition générale J3' : 'Bloc J3 chargé', loaded: true, note: BLOCK_NOTE }), mon, trainerVariant(m, 'key'));
      used.add(days[1].date);
      budget -= m;
    }
    used.add(mon.date);
  }

  // 1. Séance structurée (clé) : un jour à la maison, pas à côté du foot (R7). Sinon, intégrée au samedi.
  // Long week-end : tout le volume va aux 3 journées (pas de séance structurée ni de course cette semaine-là).
  const intenseDay = !light && !block ? take(days.find((d) => homeDay(d) && notNearFootball(d))) : undefined;
  if (intenseDay) {
    const keyMin = Math.min(P.keyWeekdayMin, intenseDay.minutes);
    const c = taper ? htOpeners(keyMin) : htIntense(phase, ctx.intenseCount[phase]++, keyMin);
    // Bloc ou spécifique : le week-end porte les clés, la séance structurée devient optionnelle (R4 : 2 clés max).
    if (block || phase === 'specific') c.priority = 'optional';
    c.notes = [c.notes, eveningNote(intenseDay, keyMin)].filter(Boolean).join(' ') || undefined;
    add(c, intenseDay);
    budget -= keyMin;
  }
  // En spécifique, même l'allégée garde un court rappel de tempo : on réduit le volume, pas l'intensité.
  const effortsInRide = !intenseDay && !block && (!light || phase === 'specific');

  // 2. Course à pied (gardée) : réservée maintenant, placée après le vélo (un jour à la maison en priorité, Paris en dernier recours).
  const runMin = block ? 0 : phase === 'base' || light || taper ? P.runMin[0] : P.runMin[1];
  budget -= runMin;

  // 3. Week-end : sortie longue, enchaînement ou long week-end de 3 jours.
  const sat = days.find((d) => d.wd === 6 && isFreeDay(d) && !used.has(d.date));
  const sun = days.find((d) => d.wd === 7 && isFreeDay(d) && !used.has(d.date));
  const shifted = isShiftedBlock(week, a);
  if (shifted) used.add(days[4].date); // bloc samedi-lundi : vendredi au repos
  const blockFirstDay = block && !shifted ? days.find((d) => d.wd === 5 && !used.has(d.date) && canBike(d)) : undefined;
  const rides: { day: Day; min: number; opts: Parameters<typeof longRide>[2] }[] = [];
  let rest = Math.max(budget, 0);
  const specialIdx = phase === 'specific' && (week.kind === 'load' || block) ? ctx.specificCount++ : -1;
  const loaded = phase === 'specific' && (specialIdx === 0 || block || ctx.lastLoadBeforeTaper);

  // Long week-end : vendredi (posé), samedi, dimanche ; un jour déjà pris (ex. la sortie de 6 h) est laissé tel quel.
  const blockDays = block ? ([blockFirstDay, sat, sun].map((d, j) => (d ? { d, j } : null)).filter(Boolean) as { d: Day; j: number }[]) : [];
  if (block && (blockDays.length >= 2 || (shifted && blockDays.length))) {
    // Bloc décalé : samedi = J1, dimanche = J2, le lundi (J3) est posé avec la semaine suivante.
    const raw = blockDays.map(({ j }) => (shifted ? P.blockShares[j - 1] : blockFirstDay ? P.blockShares[j] : [0, P.backToBackShare, 1 - P.backToBackShare][j]));
    const total = raw.reduce((t, x) => t + x, 0);
    const shares = raw.map((x) => x / total);
    const longest = Math.max(...shares);
    const topMin = Math.min(round(rest * longest), longCap);
    blockDays.forEach(({ d, j: jour }, i) => {
      const j = shifted ? jour - 1 : jour;
      const m = Math.min(round(rest * shares[i]), topMin);
      take(d);
      rides.push({
        day: d,
        min: m,
        opts: {
          title: ctx.lastLoadBeforeTaper ? `Répétition générale J${j + 1}` : `Bloc J${j + 1}${loaded ? ' chargé' : ''}`,
          loaded,
          note: j === 0 && d.exc !== 'leave' ? 'Jour à poser (congé ou RTT).' : j > 0 ? BLOCK_NOTE : undefined,
        },
      });
    });
    rest -= rides.reduce((t, r) => t + r.min, 0);
    // Restes d'arrondi : rendus aux jours autour de la grande journée, pour que le bloc fasse bien son objectif.
    for (const r of rides.filter((x) => x.min < topMin)) {
      if (rest < P.roundMin || r.min + P.roundMin > topMin) continue;
      r.min += P.roundMin;
      rest -= P.roundMin;
    }
  } else if (!sat && sun && !block) {
    // Samedi déjà pris (sortie posée à la main) : le dimanche reste une sortie d'endurance modérée.
    const m = Math.min(round(rest * 0.6), longCap);
    if (m >= 45) {
      take(sun);
      rides.push({ day: sun, min: m, opts: { priority: 'optional', title: 'Endurance Z2 extérieur' } });
      rest -= m;
    }
  } else if (sat) {
    // Samedi : la sortie longue d'abord (c'est elle qui prépare au Desertus), sans écraser le reste de la semaine.
    // Le samedi progresse de +45 min par marche ; il laisse environ 2h30 au dimanche et à la semaine quand le volume le permet.
    const share = light ? rest * 0.6 : Math.max(rest * P.saturdayShareOfWeek, rest - P.weekRestAfterSaturdayMin);
    const s1 = Math.min(round(Math.max(share, Math.min(rest, 150))), longCap);
    take(sat);
    // Sortie de nuit : la première semaine allégée du spécifique (volume modéré, on teste l'éclairage).
    const night = phase === 'specific' && light && !ctx.nightPlanned;
    if (night) ctx.nightPlanned = true;
    const title = ctx.lastLoadBeforeTaper ? 'Répétition générale J1' : night ? 'Sortie longue qui finit de nuit' : undefined;
    const efforts = effortsInRide && s1 >= 75 ? light ? LIGHT_TEMPO : rideEfforts(phase, taper, ctx.intenseCount[phase]++) : undefined;
    rides.push({ day: sat, min: s1, opts: { title, loaded, efforts, nightSunset: night ? daylight(sat.date).sunset : undefined } });
    rest -= s1;
    // Dimanche : enchaînement (en spécifique, c'est une clé).
    if (sun && !light && rest >= 60) {
      const s2 = Math.min(round(rest), round(s1 * P.sundayShareOfSaturday));
      if (s2 >= 45) {
        take(sun);
        const b2b = phase === 'specific';
        rides.push({
          day: sun,
          min: s2,
          opts: {
            title: ctx.lastLoadBeforeTaper ? 'Répétition générale J2' : b2b ? 'Enchaînement J2' : 'Endurance Z2 extérieur',
            loaded: ctx.lastLoadBeforeTaper,
            priority: b2b ? 'key' : 'optional',
            note: b2b ? 'Lendemain de sortie longue : rester en Z2, tester la récupération.' : undefined,
          },
        });
        rest -= s2;
      }
    }
  }

  // 4. Endurance de semaine : jours à la maison restants (matin dehors s'il fait jour, sinon home-trainer, le soir si plus long).
  const free = days.filter(homeDay);
  for (const d of free) {
    if (rest < P.minWeekdayMin) break;
    // Garder un jour pour la course s'il n'y a pas d'autre solution qu'à Paris.
    const m = Math.min(round(Math.min(rest, block ? 90 : d.minutes)), d.minutes);
    if (m < P.minWeekdayMin) continue;
    weekdayEndurance(d, m);
    rest -= m;
  }

  // 5. Course : un jour à la maison encore libre, sinon le 2e jour à Paris, sinon le dimanche s'il est libre.
  const runDay = !runMin ? undefined :
    days.find(homeDay) ??
    days.find((d) => d.date === parisRunDay(week.weekStart, a) && !used.has(d.date)) ??
    (sun && !used.has(sun.date) ? sun : undefined);
  if (runDay) add(run(runMin), take(runDay)!, swim(runMin));
  else rest += runMin;

  // Reste éventuel : rallonge le samedi (jusqu'au plafond), puis le dimanche (sans dépasser le samedi).
  if (rest >= P.roundMin && rides.length && !block) {
    const r1 = rides[0];
    const add1 = Math.min(round(rest), longCap - r1.min);
    if (add1 > 0) {
      r1.min += add1;
      rest -= add1;
    }
    const r2 = rides[1];
    if (r2 && rest >= P.roundMin) r2.min = Math.min(r2.min + round(rest), r1.min);
  }

  // Week-end indisponible pour le vélo (voyage) : une course le week-end.
  if (!rides.length && rest >= 30 && !runDay) {
    const d = days.find((x) => x.wd >= 6 && !used.has(x.date) && x.exc !== 'unavailable');
    const m = Math.min(round(rest), 50);
    if (d) add(run(m, 'sortie longue'), take(d)!, swim(m));
  }

  for (const r of rides) {
    if (r.min < 30) continue;
    const prio = r.opts?.priority ?? 'key';
    const c =
      prio === 'optional' && r.min < 150
        ? outdoorEndurance(r.min, phase, 'optional', r.opts?.title)
        : longRide(r.min, phase, { ...r.opts, priority: prio });
    add(c, r.day, trainerVariant(r.min, prio));
    ctx.longest = Math.max(ctx.longest, r.min);
  }
  return finish(out, week, ctx.keptMin, bikeSwapHours(week, a));
}

const LIGHT_TEMPO: RideEfforts = { label: 'Tempo', n: 2, each: 10, rec: 5, hrZone: 3, rpe: 6 };

/** Efforts structurés intégrés à une sortie extérieure (cibles en zone de FC et RPE). */
function rideEfforts(phase: Phase, taper: boolean, index: number): RideEfforts {
  if (taper) return { label: 'Accélérations', n: 3, each: 3, rec: 3, hrZone: 4, rpe: 7 };
  const list: Record<Phase, RideEfforts[]> = {
    base: [
      { label: 'Tempo', n: 2, each: 15, rec: 5, hrZone: 3, rpe: 6 },
      { label: 'Tempo', n: 2, each: 20, rec: 5, hrZone: 3, rpe: 6 },
    ],
    development: [
      { label: 'Sweet spot', n: 3, each: 12, rec: 5, hrZone: 4, rpe: 7 },
      { label: 'Seuil', n: 4, each: 6, rec: 4, hrZone: 4, rpe: 8 },
      { label: 'Sweet spot', n: 2, each: 20, rec: 5, hrZone: 4, rpe: 7 },
    ],
    specific: [{ label: 'Tempo', n: 2, each: 20, rec: 5, hrZone: 3, rpe: 6 }],
    taper: [{ label: 'Accélérations', n: 3, each: 3, rec: 3, hrZone: 4, rpe: 7 }],
  };
  const l = list[phase];
  return l[index % l.length];
}

function finish(sessions: PlannedSession[], week: WeekPlan, keptMin = 0, swapH = 0): PlannedSession[] {
  if (week.kind === 'race' || week.kind === 'travel') {
    const endurance = sessions.filter((x) => x.sport !== 'football' && x.sport !== 'enduro');
    week.targetHours = Math.round((endurance.reduce((s, x) => s + x.targetDurationMin, 0) / 60) * 4) / 4;
  }
  // Moins de jours disponibles que prévu (départ en voyage…) : l'objectif devient ce qui tient dans la semaine.
  if (week.kind === 'light' || week.kind === 'load') {
    const planned = (keptMin + sessions.filter((x) => isEndurance(x.sport)).reduce((t, x) => t + x.targetDurationMin, 0)) / 60;
    if (planned < week.targetHours * P.reachableRatio) {
      week.targetHours = Math.floor(planned * 4 + 1e-9) / 4;
      week.baseHours = Math.max(0, week.targetHours - swapH);
    }
  }
  week.longRideMin = Math.max(0, ...sessions.filter((s) => s.sport === 'gravel').map((s) => s.targetDurationMin));
  return sessions.sort((x, y) => x.date.localeCompare(y.date));
}

export interface PlanOutput {
  weeks: WeekPlan[];
  sessions: PlannedSession[];
}

/** Programme complet de la semaine de départ jusqu'à la semaine de l'objectif. */
export function generatePlan(input: PlanInput): PlanOutput {
  const now = input.now ?? Date.now();
  const weeks = macroPlan({ ...input, now });
  const prior = input.history?.weeks ?? [];
  const intenseCount: Record<Phase, number> = { base: 0, development: 0, specific: 0, taper: 0 };
  let specificCount = 0;
  for (const w of prior) {
    if (w.weekStart >= input.startWeek) continue;
    if (w.kind === 'load' || w.kind === 'block') {
      if (w.kind === 'load') intenseCount[w.phase]++; // un bloc n'a pas de séance structurée
      if (w.phase === 'specific') specificCount++;
    }
  }
  const lastLoadIdx = weeks.map((w) => w.kind === 'load' || w.kind === 'block').lastIndexOf(true);
  const ctx: BuildCtx = {
    settings: input.settings,
    goal: input.goal,
    longest: input.history?.longestRideMin ?? Math.max(CONFIG.startVolume.longestRideMin, ...prior.map((w) => w.longRideMin)),
    intenseCount,
    specificCount,
    lastLoadBeforeTaper: false,
    now,
  };
  const lastPrior = [...prior].filter((w) => w.weekStart < input.startWeek).sort((x, y) => x.weekStart.localeCompare(y.weekStart)).at(-1);
  const sessions: PlannedSession[] = [];
  weeks.forEach((w, i) => {
    ctx.lastLoadBeforeTaper = i === lastLoadIdx && w.phase === 'specific';
    ctx.prevWeek = weeks[i - 1] ?? lastPrior;
    ctx.prevLastBlock = w.kind === 'taper';
    const kept = (input.keep ?? []).filter((k) => k.status !== 'cancelled' && diffDays(k.date, w.weekStart) >= 0 && diffDays(k.date, w.weekStart) < 7);
    ctx.occupied = new Set(kept.map((k) => k.date));
    ctx.keptMin = kept.filter((k) => k.sport !== 'football' && k.sport !== 'enduro').reduce((t, k) => t + k.targetDurationMin, 0);
    sessions.push(...buildWeek(w, ctx));
  });
  return { weeks, sessions };
}

/** Semaine de départ d'une (re)génération : la semaine en cours le lundi ou le mardi, sinon la suivante. */
export function defaultStartWeek(today: LocalDate): LocalDate {
  const monday = startOfWeek(today);
  const start = isoWeekday(today) <= 2 ? monday : addDays(monday, 7);
  return start < CONFIG.planStart ? CONFIG.planStart : start;
}
