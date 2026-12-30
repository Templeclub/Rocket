// Programme : génération, recalcul, bilan hebdomadaire et confirmation.

import { CONFIG } from '../engine/config';
import { weekAnalysis, type WeekAnalysis } from '../engine/weekly';
import { addDays, startOfWeek, weekDays } from '../engine/dates';
import { weekLevels } from '../engine/levels';
import { isEndurance } from '../engine/sports';
import { inRange } from '../engine/stats';
import { newId } from '../engine/library';
import { dayException, defaultStartWeek, generatePlan, notesWithOptions, raceWeekOf, targetWithOptions, type FootballMode } from '../engine/planner';
import { adaptation, longestRideMin } from '../engine/adapt';
import { buildReview, type ReviewAction, type ReviewItem, type WeekReview } from '../engine/review';
import { isPending } from '../engine/status';
import { programProgress, rebuildWeek, weekIssues, type Issue, type Progress } from '../engine/evaluate';
import type { Goal, LocalDate, PlannedSession, Recommendation, WeekPlan } from '../engine/types';
import { football, footballBike, switchToAlternative } from '../engine/workouts';
import type { Undo } from './actions';
import { db, getSettings, type AsceseDB } from './db';

export async function mainGoal(d: AsceseDB = db): Promise<Goal> {
  const goals = await d.goals.toArray();
  const g = goals.find((x) => x.kind === 'main') ?? goals[0];
  if (!g) throw new Error('Aucun objectif principal.');
  return g;
}

export interface GenerateResult {
  weeks: number;
  sessions: number;
  removedManual: number;
  undo: Undo;
}

/**
 * Génère (ou recalcule) le programme à partir de `fromWeek`.
 * - les semaines déjà confirmées avant `fromWeek` et le réalisé sont conservés ;
 * - les séances générées encore en attente à partir de `fromWeek` sont remplacées ;
 * - les séances manuelles sont gardées, sauf si `removeManual`.
 */
export async function generateProgram(
  opts: { fromWeek?: LocalDate; today: LocalDate; removeManual?: boolean; /** Garder le niveau prévu sans juger les dernières semaines. */ keepLevel?: boolean },
  d: AsceseDB = db,
): Promise<GenerateResult> {
  const fromWeek = opts.fromWeek ?? defaultStartWeek(opts.today);
  const [settings, goal, allWeeks, activities] = await Promise.all([getSettings(d), mainGoal(d), d.weeks.toArray(), d.activities.toArray()]);
  const prior = allWeeks.filter((w) => w.weekStart < fromWeek);

  // Reprise : le plan continue, se stabilise ou baisse selon la dernière semaine de charge.
  const around = await d.sessions.where('date').between(addDays(fromWeek, -7), fromWeek, true, false).toArray();
  const week = allWeeks.find((w) => w.weekStart === fromWeek);
  const adapt = !opts.keepLevel && week ? adaptation({ week, weeks: allWeeks, activities, settings, today: opts.today, sessions: around }) : undefined;
  // Les jours déjà passés de la semaine de départ ne sont pas touchés.
  const from = opts.today > fromWeek ? opts.today : fromWeek;
  const existing = await d.sessions.where('date').aboveOrEqual(fromWeek).toArray();
  const replaced = (x: PlannedSession) =>
    x.date >= from && ((x.origin === 'generated' && x.status !== 'done') || (opts.removeManual && x.origin === 'manual' && isPending(x) && !x.milestone));
  const keep = existing.filter((x) => !replaced(x) && x.status !== 'cancelled');
  const out = generatePlan({
    startWeek: fromWeek,
    goal,
    settings,
    keep,
    history: {
      weeks: prior,
      level: adapt?.needed ? adapt.level : undefined,
      capHours: adapt?.capped ? adapt.blockMaxH : undefined,
      longestRideMin: longestRideMin({ before: fromWeek, today: opts.today, weeks: prior, activities }),
    },
  });

  let removedManual = 0;
  const undo: Undo = () =>
    d.transaction('rw', d.sessions, d.weeks, async () => {
      await d.sessions.where('date').aboveOrEqual(fromWeek).delete();
      await d.sessions.bulkPut(existing);
      await d.weeks.where('weekStart').aboveOrEqual(fromWeek).delete();
      await d.weeks.bulkPut(allWeeks.filter((w) => w.weekStart >= fromWeek));
    });
  const newSessions = out.sessions.filter((s) => s.date >= from);
  await d.transaction('rw', d.sessions, d.weeks, async () => {
    const future = await d.sessions.where('date').aboveOrEqual(from).toArray();
    const toDelete = future.filter(replaced);
    removedManual = toDelete.filter((s) => s.origin === 'manual').length;
    await d.sessions.bulkDelete(toDelete.map((s) => s.id));
    await d.weeks.where('weekStart').aboveOrEqual(fromWeek).delete();
    await d.weeks.bulkPut(out.weeks);
    await d.sessions.bulkAdd(newSessions);
  });
  return { weeks: out.weeks.length, sessions: newSessions.length, removedManual, undo };
}

/**
 * Passage à la méthode v3 : seules les semaines du spécifique changent.
 * Celles d'avant restent telles quelles (séances, confirmations, cibles) ; un programme plus ancien est recalculé en entier.
 */
export async function upgradeStart(today: LocalDate, d: AsceseDB = db): Promise<{ fromWeek: LocalDate; keepLevel: boolean }> {
  const start = defaultStartWeek(today);
  const ahead = (await d.weeks.orderBy('weekStart').toArray()).filter((w) => w.weekStart >= startOfWeek(today));
  const specific = ahead.find((w) => w.phase === 'specific')?.weekStart;
  const keepLevel = !!specific && specific > start && ahead.every((w) => (w.version ?? 1) >= 2);
  return { fromWeek: keepLevel ? specific : start, keepLevel };
}

export async function upgradeProgram(opts: { today: LocalDate; removeManual?: boolean }, d: AsceseDB = db): Promise<GenerateResult> {
  const { fromWeek, keepLevel } = await upgradeStart(opts.today, d);
  const r = await generateProgram({ ...opts, fromWeek, keepLevel }, d);
  await d.weeks.where('weekStart').between(startOfWeek(opts.today), fromWeek, true, false).modify({ version: CONFIG.planVersion });
  return r;
}

export async function countManualFrom(fromWeek: LocalDate, d: AsceseDB = db): Promise<number> {
  return (await d.sessions.where('date').aboveOrEqual(fromWeek).toArray()).filter((s) => s.origin === 'manual' && isPending(s) && !s.milestone).length;
}

export async function loadReview(targetWeek: LocalDate, today: LocalDate, d: AsceseDB = db): Promise<WeekReview> {
  const from = addDays(targetWeek, -7 * (CONFIG.rules.rollingLookbackWeeks + 1));
  const [settings, weeks, sessions, activities] = await Promise.all([
    getSettings(d),
    d.weeks.toArray(),
    d.sessions.where('date').between(from, addDays(targetWeek, 7), true, false).toArray(),
    d.activities.where('date').between(from, addDays(targetWeek, 7), true, false).toArray(),
  ]);
  return buildReview({ targetWeek, today, sessions, activities, weeks, settings });
}

/** Applique un choix de recommandation (hors recalcul du programme). */
export async function applyActions(actions: ReviewAction[], d: AsceseDB = db): Promise<Undo> {
  const ids = [...new Set(actions.flatMap((a) => ('sessionId' in a ? [a.sessionId] : [])))];
  const before = await d.sessions.bulkGet(ids);
  const now = Date.now();
  await d.transaction('rw', d.sessions, async () => {
    for (const a of actions) {
      if (!('sessionId' in a)) continue;
      const s = await d.sessions.get(a.sessionId);
      if (!s) continue;
      if (a.kind === 'cancel' && isPending(s)) await d.sessions.put({ ...s, status: 'cancelled', updatedAt: now });
      if (a.kind === 'setDuration') {
        const ratio = a.minutes / s.targetDurationMin;
        await d.sessions.put({
          ...s,
          targetDurationMin: a.minutes,
          targetDistanceKm: s.targetDistanceKm ? Math.round(s.targetDistanceKm * ratio) : undefined,
          targetElevationM: s.targetElevationM ? Math.round((s.targetElevationM * ratio) / 50) * 50 : undefined,
          blocks: scaleMainBlock(s.blocks, a.minutes - s.targetDurationMin),
          updatedAt: now,
        });
      }
      if (a.kind === 'move' && isPending(s)) {
        const originalDate = s.originalDate ?? s.date;
        await d.sessions.put({ ...s, date: a.date, originalDate: a.date === originalDate ? undefined : originalDate, status: a.date === originalDate ? 'planned' : 'postponed', updatedAt: now });
      }
    }
  });
  return async () => {
    await d.sessions.bulkPut(before.filter((x): x is NonNullable<typeof x> => !!x));
  };
}

/** Allonge ou raccourcit le bloc le plus long pour garder des blocs cohérents avec la durée. */
function scaleMainBlock<T extends { durationSec?: number; repeat: number }>(blocks: T[], deltaMin: number): T[] {
  if (!blocks.length) return blocks;
  let idx = 0;
  blocks.forEach((b, i) => {
    if ((b.durationSec ?? 0) * b.repeat > (blocks[idx].durationSec ?? 0) * blocks[idx].repeat) idx = i;
  });
  return blocks.map((b, i) => (i === idx && b.repeat === 1 && b.durationSec ? { ...b, durationSec: Math.max(300, b.durationSec + deltaMin * 60) } : b));
}

export type Decision = { item: ReviewItem; choiceIndex: number | null };

/** Confirme la semaine : enregistre chaque recommandation (acceptée ou ignorée) avec sa justification. */
export async function confirmWeek(weekStart: LocalDate, decisions: Decision[], d: AsceseDB = db): Promise<void> {
  const now = Date.now();
  const recs: Recommendation[] = decisions.map(({ item, choiceIndex }) => ({
    id: `${weekStart}:${item.id}:${newId().slice(0, 8)}`,
    weekStart,
    type: item.type,
    text: item.text,
    justification: item.justification,
    status: choiceIndex === null ? 'ignored' : 'accepted',
    choice: choiceIndex === null ? undefined : item.choices[choiceIndex]?.label,
    decidedAt: now,
  }));
  await d.transaction('rw', d.weeks, d.recommendations, d.sessions, async () => {
    await d.recommendations.bulkPut(recs);
    const w = await d.weeks.get(weekStart);
    if (w) await d.weeks.put({ ...w, confirmedAt: now });
    // Confirmer la semaine confirme toutes ses séances encore en attente.
    const list = await d.sessions.where('date').between(weekStart, addDays(weekStart, 7), true, false).toArray();
    await d.sessions.bulkPut(list.filter((x) => isPending(x) && !x.confirmed).map((x) => ({ ...x, confirmed: true, updatedAt: now })));
  });
}

export async function setWeekExcluded(weekStart: LocalDate, excluded: boolean, d: AsceseDB = db): Promise<void> {
  const w = await d.weeks.get(weekStart);
  if (w) await d.weeks.put({ ...w, excluded });
}

/** Bascule en 1 tap sur la variante (home-trainer ↔ extérieur, course ↔ natation). */
export async function switchVariant(sessionId: string, d: AsceseDB = db): Promise<Undo> {
  const s = await d.sessions.get(sessionId);
  if (!s?.alternative) throw new Error('Pas de variante pour cette séance.');
  await d.sessions.put({ ...switchToAlternative(s), updatedAt: Date.now() });
  return async () => void (await d.sessions.put(s));
}

// --- Confirmation des séances, présence à Paris, évaluation et replanification d'une semaine ---

/** Passe des séances de « recommandée » à « confirmée » (ou l'inverse). */
export async function setConfirmed(ids: string[], confirmed: boolean, d: AsceseDB = db): Promise<Undo> {
  const before = (await d.sessions.bulkGet(ids)).filter((x): x is NonNullable<typeof x> => !!x);
  const now = Date.now();
  await d.sessions.bulkPut(before.map((x) => ({ ...x, confirmed, updatedAt: now })));
  return async () => void (await d.sessions.bulkPut(before));
}

/** Enregistre les jours à Paris d'une semaine (remplace ceux de la semaine type pour cette semaine). */
export async function setParisDays(weekStart: LocalDate, days: LocalDate[], d: AsceseDB = db): Promise<Undo> {
  const settings = await getSettings(d);
  const before = settings.availability.parisByWeek[weekStart];
  const write = async (value: LocalDate[] | undefined) => {
    const s = await getSettings(d);
    const parisByWeek = { ...s.availability.parisByWeek };
    if (value === undefined) delete parisByWeek[weekStart];
    else parisByWeek[weekStart] = value;
    await d.settings.put({ ...s, availability: { ...s.availability, parisByWeek } });
  };
  await write(days);
  return () => write(before);
}

/** État des deux semaines touchées (la suivante porte le lundi d'un bloc décalé) et des réglages, pour annuler. */
async function snapshotOptions(weekStart: LocalDate, d: AsceseDB): Promise<Undo> {
  const next = addDays(weekStart, 7);
  const [sessions, weeks, { availability }] = await Promise.all([
    d.sessions.where('date').between(weekStart, addDays(weekStart, 14), true, false).toArray(),
    d.weeks.bulkGet([weekStart, next]),
    getSettings(d),
  ]);
  return () =>
    d.transaction('rw', d.sessions, d.weeks, d.settings, async () => {
      const s = await getSettings(d);
      await d.settings.put({ ...s, availability: { ...s.availability, footballOff: availability.footballOff, blockShift: availability.blockShift } });
      await d.sessions.where('date').between(weekStart, addDays(weekStart, 14), true, false).delete();
      await d.sessions.bulkPut(sessions);
      await d.weeks.bulkPut(weeks.filter((w): w is WeekPlan => !!w));
    });
}

/** Recalcule la cible de la semaine et de la suivante après un choix de foot ou de long week-end. */
async function refreshTargets(weekStart: LocalDate, d: AsceseDB): Promise<void> {
  const [settings, goal, weeks] = await Promise.all([getSettings(d), mainGoal(d), d.weeks.orderBy('weekStart').toArray()]);
  const at = weeks.findIndex((w) => w.weekStart === weekStart);
  if (at < 0) return;
  for (const i of [at, at + 1]) {
    const w = weeks[i];
    if (!w) continue;
    const base = { ...w, baseHours: w.baseHours ?? w.targetHours };
    weeks[i] = { ...base, targetHours: targetWithOptions(base, weeks[i - 1], settings.availability, raceWeekOf(goal)), notes: notesWithOptions(base, settings.availability) };
    await d.weeks.put(weeks[i]);
  }
}

/**
 * Un foot en un geste : je joue, vélo à la place, ou repos.
 * Seule la séance de ce jour change ; la cible de la semaine suit (le reste se replanifie à la demande).
 */
export async function setFootball(date: LocalDate, mode: FootballMode, d: AsceseDB = db): Promise<Undo> {
  const weekStart = startOfWeek(date);
  const undo = await snapshotOptions(weekStart, d);
  await d.transaction('rw', d.settings, d.goals, d.weeks, d.sessions, async () => {
    const s = await getSettings(d);
    const footballOff = { ...s.availability.footballOff };
    if (mode === 'play') delete footballOff[date];
    else footballOff[date] = mode;
    await d.settings.put({ ...s, availability: { ...s.availability, footballOff } });
    await refreshTargets(weekStart, d);

    const day = await d.sessions.where('date').equals(date).toArray();
    const out = day.filter((x) => isPending(x) && !x.milestone && (x.sport === 'football' || x.origin === 'generated'));
    await d.sessions.bulkDelete(out.map((x) => x.id));
    // Une séance faite, un jalon ou une séance ajoutée à la main ce jour-là : rien n'est posé par-dessus.
    if (mode === 'rest' || day.some((x) => !out.includes(x) && x.status !== 'cancelled')) return;
    const week = await d.weeks.get(weekStart);
    const min = s.availability.footballMin;
    const now = Date.now();
    const content = mode === 'play' ? football(min) : footballBike(min, week?.phase ?? 'specific');
    await d.sessions.add({ ...content, id: newId(), date, status: 'planned', origin: 'generated', confirmed: true, createdAt: now, updatedAt: now });
  });
  return undo;
}

/** Décale (ou remet) le long week-end au samedi-dimanche-lundi férié : les deux semaines sont réajustées. */
export async function setBlockShift(weekStart: LocalDate, on: boolean, today: LocalDate, d: AsceseDB = db): Promise<Undo> {
  const undo = await snapshotOptions(weekStart, d);
  await d.transaction('rw', [d.settings, d.goals, d.weeks, d.sessions, d.activities], async () => {
    const s = await getSettings(d);
    const others = (s.availability.blockShift ?? []).filter((w) => w !== weekStart);
    await d.settings.put({ ...s, availability: { ...s.availability, blockShift: on ? [...others, weekStart] : others } });
    await refreshTargets(weekStart, d);
    for (const w of [weekStart, addDays(weekStart, 7)]) {
      if (await d.weeks.get(w)) await applyReplanWeek(await previewReplanWeek(w, today, d), d);
    }
  });
  return undo;
}

/** Raccourcit un bloc au garde-fou et réajuste ses séances. */
export async function capBlock(weekStart: LocalDate, hours: number, today: LocalDate, d: AsceseDB = db): Promise<Undo> {
  const undo = await snapshotOptions(weekStart, d);
  await d.transaction('rw', [d.settings, d.goals, d.weeks, d.sessions, d.activities], async () => {
    await d.weeks.update(weekStart, { capHours: hours });
    await refreshTargets(weekStart, d);
    for (const w of [weekStart, addDays(weekStart, 7)]) {
      if (await d.weeks.get(w)) await applyReplanWeek(await previewReplanWeek(w, today, d), d);
    }
  });
  return undo;
}

/**
 * Semaines entamées par un voyage dont l'objectif dépassait ce qui tient dans les jours restants (ex. 1er février) :
 * l'objectif devient ce qui est prévu. Les séances ne bougent pas.
 */
export async function repairUnreachableTargets(today: LocalDate, d: AsceseDB = db): Promise<void> {
  const { availability: a } = await getSettings(d);
  const weeks = await d.weeks.where('weekStart').above(today).toArray();
  for (const w of weeks) {
    if (w.kind !== 'light' && w.kind !== 'load') continue;
    if (!weekDays(w.weekStart).some((x) => ['runOnly', 'unavailable'].includes(dayException(x, a) ?? ''))) continue;
    // Séances annulées comprises : seul compte ce que le programme avait pu placer.
    const list = (await d.sessions.toArray()).filter((s) => inRange(s.originalDate ?? s.date, w.weekStart, 7) && isEndurance(s.sport));
    const planned = list.reduce((t, s) => t + s.targetDurationMin, 0) / 60;
    if (!planned || planned >= w.targetHours * CONFIG.plan.reachableRatio) continue;
    const level = w.level ?? weekLevels(await d.weeks.toArray()).get(w.weekStart);
    const hours = Math.floor(planned * 4 + 1e-9) / 4;
    await d.weeks.put({ ...w, targetHours: hours, baseHours: hours, level });
  }
}

export interface WeekEvaluation {
  plan?: WeekPlan;
  issues: Issue[];
  progress: Progress;
}

export async function loadWeekEvaluation(weekStart: LocalDate, today: LocalDate, d: AsceseDB = db): Promise<WeekEvaluation> {
  const [settings, weeks, sessions, activities] = await Promise.all([
    getSettings(d),
    d.weeks.toArray(),
    d.sessions.where('date').between(addDays(weekStart, -1), addDays(weekStart, 8), true, false).toArray(),
    d.activities.where('date').between(addDays(weekStart, -7 * 9), weekStart, true, false).toArray(),
  ]);
  const plan = weeks.find((w) => w.weekStart === weekStart);
  const around = await d.sessions.where('date').between(addDays(weekStart, -7), weekStart, true, false).toArray();
  return {
    plan,
    issues: weekIssues({ weekStart, sessions, settings, today, plan }),
    progress: programProgress({ weekStart, today, weeks, activities, settings, sessions: around }),
  };
}

/** Proposition de replanification de la semaine (rien n'est écrit). */
export async function previewReplanWeek(weekStart: LocalDate, today: LocalDate, d: AsceseDB = db) {
  const [settings, goal, weeks, sessions] = await Promise.all([
    getSettings(d),
    mainGoal(d),
    d.weeks.toArray(),
    d.sessions.where('date').between(weekStart, addDays(weekStart, 7), true, false).toArray(),
  ]);
  const activities = await d.activities.toArray();
  const week = weeks.find((w) => w.weekStart === weekStart);
  if (!week) throw new Error('Cette semaine ne fait pas partie du programme.');
  const fromDate = today > weekStart ? today : weekStart;
  return rebuildWeek({ week, weeks, sessions, settings, goal, fromDate, longestRideMin: longestRideMin({ before: weekStart, today, weeks, activities }) });
}

/** Applique la replanification proposée ; renvoie l'annulation. */
export async function applyReplanWeek(plan: { add: PlannedSession[]; remove: PlannedSession[] }, d: AsceseDB = db): Promise<Undo> {
  const first = plan.add[0] ?? plan.remove[0];
  // La plus longue sortie prévue suit les séances (affichée dans le bilan, base de progression de la suivante).
  const syncLongest = async () => {
    if (!first) return;
    const w = startOfWeek(first.date);
    const list = await d.sessions.where('date').between(w, addDays(w, 7), true, false).toArray();
    await d.weeks.update(w, { longRideMin: Math.max(0, ...list.filter((s) => s.sport === 'gravel' && s.status !== 'cancelled').map((s) => s.targetDurationMin)) });
  };
  await d.transaction('rw', d.sessions, d.weeks, async () => {
    await d.sessions.bulkDelete(plan.remove.map((s) => s.id));
    await d.sessions.bulkAdd(plan.add);
    await syncLongest();
  });
  return async () => {
    await d.transaction('rw', d.sessions, d.weeks, async () => {
      await d.sessions.bulkDelete(plan.add.map((s) => s.id));
      await d.sessions.bulkPut(plan.remove);
      await syncLongest();
    });
  };
}

/** Relève le pic de volume puis recalcule le programme (en avance sur le plan). */
export async function raisePeakAndReplan(peak: number, fromWeek: LocalDate, today: LocalDate, d: AsceseDB = db): Promise<GenerateResult> {
  const s = await getSettings(d);
  await d.settings.put({ ...s, volume: { ...s.volume, peakWeeklyHours: peak } });
  return generateProgram({ fromWeek, today }, d);
}

/** Rétablit pour cette semaine les jours à Paris de la semaine type. */
export async function clearParisWeek(weekStart: LocalDate, d: AsceseDB = db): Promise<void> {
  const s = await getSettings(d);
  const parisByWeek = { ...s.availability.parisByWeek };
  delete parisByWeek[weekStart];
  await d.settings.put({ ...s, availability: { ...s.availability, parisByWeek } });
}

/** Analyse de la semaine écoulée (bilan) : objectif du programme, fait, vélo au global, semaine tenue. */
export async function loadWeekAnalysis(weekStart: LocalDate, d: AsceseDB = db): Promise<WeekAnalysis> {
  const end = addDays(weekStart, 7);
  const [plan, sessions, activities] = await Promise.all([
    d.weeks.get(weekStart),
    d.sessions.where('date').between(weekStart, end, true, false).toArray(),
    d.activities.where('date').between(weekStart, end, true, false).toArray(),
  ]);
  return weekAnalysis({ weekStart, plan, sessions, activities });
}
