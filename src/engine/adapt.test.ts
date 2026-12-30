import { describe, expect, it } from 'vitest';
import { defaultGoals } from './activity';
import { adaptation, longestRideMin } from './adapt';
import { addDays } from './dates';
import { programProgress } from './evaluate';
import { weekLevels } from './levels';
import { generatePlan } from './planner';
import { buildReview } from './review';
import type { Activity, WeekPlan } from './types';
import { defaultSettings } from './zones';

const goal = defaultGoals()[0];
const settings = defaultSettings();
const plan = generatePlan({ startWeek: '2026-11-09', goal, settings, now: 0 });
const week = (w: string) => plan.weeks.find((x) => x.weekStart === w)!;
const ride = (date: string, h: number): Activity => ({ id: date, source: 'manual', sport: 'gravel', environment: 'outdoor', date, durationSec: h * 3600 });
/** Réalisé : une sortie par semaine, à cette part de l'objectif (1 par défaut). */
const done = (until: string, ratio: Record<string, number> = {}, base = 1) => plan.weeks.filter((w) => w.weekStart < until).map((w) => ride(addDays(w.weekStart, 5), w.targetHours * (ratio[w.weekStart] ?? base)));
const run = (w: string, activities: Activity[], over: Partial<Parameters<typeof adaptation>[0]> = {}) => adaptation({ week: week(w), weeks: plan.weeks, activities, settings, today: w, ...over });

describe('adaptation : la dernière semaine de charge décide', () => {
  const W = '2027-01-18'; // après la charge du 11 janvier (7 h)
  const last = (r: number) => run(W, done(W, { '2027-01-11': r }));

  it('75 % et plus : le plan continue', () => {
    expect(last(0.75)).toMatchObject({ decision: 'continue', needed: false, targetH: week(W).targetHours });
  });
  it('entre 50 et 75 % : le niveau se stabilise', () => {
    const a = last(0.6);
    expect(a).toMatchObject({ decision: 'hold', needed: true });
    expect(a.level).toBeCloseTo(week('2027-01-11').level!);
    expect(a.targetH).toBe(7);
  });
  it('moins de 50 % : le niveau baisse de 20 %, une seule fois par semaine perdue', () => {
    const a = last(0);
    expect(a.decision).toBe('reduce');
    expect(a.level).toBeCloseTo(week('2027-01-11').level! * 0.8);
  });
  it('loin du plan depuis des semaines : on revient près du réalisé', () => {
    const a = run(W, done(W, {}, 0.3));
    expect(a.level).toBeLessThan(week('2027-01-11').level! * 0.5);
  });
  it('semaine exclue : c’est la précédente qui compte', () => {
    const weeks = plan.weeks.map((w) => (w.weekStart === '2027-01-11' ? { ...w, excluded: true } : w));
    expect(run(W, done(W, { '2027-01-11': 0 }), { weeks })).toMatchObject({ decision: 'continue', last: { weekStart: '2026-12-28' } });
  });
  it('rien d’enregistré : impossible de juger, le plan reste', () => {
    expect(run(W, [])).toMatchObject({ decision: 'continue', needed: false });
  });
  it('bilan du dimanche : les séances encore prévues comptent comme faites', () => {
    const acts = [...done('2027-01-11'), ride('2027-01-16', 3)];
    const sessions = plan.sessions.filter((s) => s.date === '2027-01-17').map((s) => ({ ...s, targetDurationMin: 150 }));
    expect(run(W, acts, { today: '2027-01-17', sessions }).last).toMatchObject({ doneH: 3, upcomingH: 2.5 });
    expect(run(W, acts, { today: '2027-01-17', sessions }).needed).toBe(false);
    expect(run(W, acts, { today: '2027-01-18', sessions }).needed).toBe(true); // lundi : non faite
  });
  it('une semaine lointaine n’est pas jugée sur des semaines pas encore vécues', () => {
    expect(run('2027-03-08', done('2026-12-28'), { today: '2026-12-30' })).toMatchObject({ decision: 'continue', capped: false });
  });
});

describe('garde-fou des blocs', () => {
  it('plan tenu : jamais actif', () => {
    for (const w of plan.weeks.filter((x) => x.kind === 'block')) expect(run(w.weekStart, done(w.weekStart)).capped).toBe(false);
  });
  it('février presque sans vélo : le bloc suit la plus grosse semaine récente', () => {
    const acts = done('2027-03-08', { '2027-02-22': 0.8, '2027-03-01': 0.76 });
    const a = run('2027-03-08', acts);
    expect(a.capped).toBe(true);
    expect(a.targetH).toBe(9); // 1,5 × 6,08 h
  });
});

describe('programme adapté', () => {
  const W = '2027-01-18';
  const acts = done(W, { '2027-01-11': 0 });
  const a = run(W, acts);
  const re = generatePlan({ startWeek: W, goal, settings, history: { weeks: plan.weeks.filter((w) => w.weekStart < W), level: a.level }, now: 0 });
  const weeks: WeekPlan[] = [...plan.weeks.filter((w) => w.weekStart < W), ...re.weeks];

  it('même calendrier, objectifs plus bas, puis +10 % par semaine', () => {
    expect(re.weeks.map((w) => w.kind)).toEqual(plan.weeks.filter((w) => w.weekStart >= W).map((w) => w.kind));
    expect(re.weeks[0].targetHours).toBe(a.targetH);
    expect(re.weeks[1].level! / re.weeks[0].level!).toBeCloseTo(1.1);
  });
  it('une fois acceptée, elle n’est pas proposée à nouveau', () => {
    expect(adaptation({ week: re.weeks[0], weeks, activities: acts, settings, today: W }).needed).toBe(false);
  });
  it('le suivi se compare au nouvel objectif, plus à l’ancien', () => {
    const p = (w: string, activities: Activity[]) => programProgress({ weekStart: w, today: w, weeks, activities, settings });
    expect(p(W, acts)).toMatchObject({ status: 'adapted', weeks: [] });
    const next = p('2027-01-25', [...acts, ride('2027-01-23', re.weeks[0].targetHours)]);
    expect(next).toMatchObject({ status: 'on-track', ratio: 1 });
  });
  it('bilan : une seule proposition de volume, avec le chiffre', () => {
    const r = buildReview({ targetWeek: W, today: W, sessions: plan.sessions, activities: acts, weeks: plan.weeks, settings });
    expect(r.items.filter((i) => ['adapt', 'reduce-volume', 'block-cap'].includes(i.type)).map((i) => i.type)).toEqual(['adapt']);
    expect(r.items.flatMap((i) => i.choices.flatMap((c) => c.actions)).some((a) => a.kind === 'move')).toBe(false);
    expect(r.items[0].text).toMatch(/faite à 0 %.*baisser le niveau.*5h30 cette semaine au lieu de 7h45/);
  });
  it('trop loin du pic avant l’affûtage : le dire et proposer de revoir l’objectif', () => {
    const risk = (ratio: number) => {
      const w = '2027-02-22';
      return buildReview({ targetWeek: w, today: w, sessions: [], activities: done(w, {}, ratio), weeks: plan.weeks, settings }).items.find((i) => i.type === 'goal-risk');
    };
    expect(risk(1)).toBeUndefined();
    expect(risk(0.3)?.choices[0].actions).toEqual([{ kind: 'openGoal' }]);
  });
});

describe('niveaux et sortie longue', () => {
  it('programme sans niveau enregistré : déduit des objectifs, à un quart d’heure près', () => {
    const old = plan.weeks.map(({ level: _l, baseHours: _b, ...w }) => w).filter((w) => w.weekStart < '2027-02-01');
    const levels = weekLevels(old);
    for (const w of old) expect(Math.abs(levels.get(w.weekStart)! - week(w.weekStart).level!)).toBeLessThanOrEqual(0.4);
  });
  it('part de ce qui est fait, pas de ce qui était prévu ; le prévu ne compte que pour les semaines à venir', () => {
    const p = { before: '2027-02-22', weeks: plan.weeks };
    expect(longestRideMin({ ...p, today: '2027-02-22', activities: [ride('2027-01-30', 3)] })).toBe(180);
    expect(longestRideMin({ ...p, today: '2027-01-25', activities: [ride('2027-01-23', 3)] })).toBe(285);
    expect(longestRideMin({ ...p, today: '2027-02-22', activities: [] })).toBe(285);
  });
});
