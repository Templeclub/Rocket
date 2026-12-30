import { describe, expect, it } from 'vitest';
import { bilanWeek } from './review';
import type { Activity, PlannedSession, WeekPlan } from './types';
import { weekAnalysis } from './weekly';

const W = '2026-12-07';
const plan = { weekStart: W, phase: 'base', kind: 'load', targetHours: 4, longRideMin: 150, notes: [], generatedAt: 0 } as WeekPlan;
const sess = (id: string, date: string, sport: string, env: string, min: number, extra: Partial<PlannedSession> = {}) =>
  ({ id, date, sport, environment: env, targetDurationMin: min, status: 'done', priority: 'optional', title: id, ...extra }) as PlannedSession;
const act = (id: string, date: string, sport: string, env: string, min: number) => ({ id, date, sport, environment: env, durationSec: min * 60, source: 'intervals' }) as Activity;

describe('bilan : la semaine face à l’objectif du programme', () => {
  it('objectif du programme, écart, vélo au global, sortie longue, semaine tenue', () => {
    const sessions = [sess('ht', '2026-12-08', 'gravel', 'indoor', 60, { priority: 'key' }), sess('long', '2026-12-12', 'gravel', 'outdoor', 150), sess('foot', '2026-12-10', 'football', 'outdoor', 90)];
    const activities = [act('a', '2026-12-08', 'gravel', 'indoor', 65), act('b', '2026-12-12', 'gravel', 'outdoor', 140), act('c', '2026-12-10', 'football', 'outdoor', 90)];
    const a = weekAnalysis({ weekStart: W, plan, sessions, activities });
    expect(a.targetH).toBe(4);
    expect(a.doneH).toBeCloseTo(205 / 60);
    expect(a.verdict).toBe('close');
    expect(Math.round(a.gapH * 60)).toBe(-35);
    expect(a.rows.map((r) => r.key)).toEqual(['bike', 'football']);
    expect(a.rows[0].doneH).toBeCloseTo(205 / 60);
    expect(a.longestRideMin).toBe(140);
    expect(a.longRideTargetMin).toBe(150);
    expect(a.held?.ok).toBe(true);
  });

  it('objectif atteint, ou en dessous ; les séances ajoutées ne changent pas l’objectif', () => {
    const extra = [sess('x', '2026-12-09', 'run', 'outdoor', 240, { status: 'planned' })];
    expect(weekAnalysis({ weekStart: W, plan, sessions: extra, activities: [act('a', '2026-12-08', 'gravel', 'outdoor', 240)] })).toMatchObject({ targetH: 4, verdict: 'reached' });
    expect(weekAnalysis({ weekStart: W, plan, sessions: [], activities: [act('a', '2026-12-08', 'run', 'outdoor', 60)] }).verdict).toBe('below');
  });
});

describe('notification du dimanche : quelle semaine ouvrir', () => {
  const weeks = [
    { weekStart: '2026-12-07', confirmedAt: 1 },
    { weekStart: '2026-12-14' },
  ] as WeekPlan[];
  it('le dimanche : la semaine qui vient (à confirmer), sinon la semaine qui vient quand même', () => {
    expect(bilanWeek('2026-12-13', weeks)).toBe('2026-12-14');
    expect(bilanWeek('2026-12-13', [{ weekStart: '2026-12-14', confirmedAt: 2 } as WeekPlan])).toBe('2026-12-14');
  });
  it('en semaine : la semaine en cours', () => {
    expect(bilanWeek('2026-12-09', weeks)).toBe('2026-12-07');
  });
});
