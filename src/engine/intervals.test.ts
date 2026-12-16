import { describe, expect, it } from 'vitest';
import { enduranceTarget, summarize } from './stats';
import { dedupe, ICU_HISTORY_FROM, originOf, toActivity, classifyIcu, type IcuActivity } from './intervals';
// @ts-expect-error module JavaScript de la fonction Netlify
import { HISTORY_FROM } from '../../netlify/functions/intervals.mjs';

const act = (id: string, source: string, start: string, min: number, extra: Partial<IcuActivity> = {}): IcuActivity => ({
  id,
  source,
  start_date_local: start,
  type: 'Ride',
  name: 'Sortie',
  moving_time: min * 60,
  elapsed_time: min * 60,
  ...extra,
});

describe('intervals.icu : origine et dédoublonnage', () => {
  it('reconnaît Strava, Suunto et le reste', () => {
    expect(originOf({ source: 'STRAVA' })).toBe('strava');
    expect(originOf({ source: 'SUUNTO' })).toBe('suunto');
    expect(originOf({ source: 'UPLOAD' })).toBe('other');
    expect(originOf({})).toBe('other');
  });

  it('règle 1 : Strava et Suunto qui se recouvrent → seule Strava reste', () => {
    const r = dedupe([act('s1', 'SUUNTO', '2026-12-12T09:00:00', 120), act('st1', 'STRAVA', '2026-12-12T09:02:00', 115)]);
    expect(r.kept.map((k) => k.id)).toEqual(['st1']);
    expect(r.kept[0].origin).toBe('strava');
    expect(r.dropped).toEqual([{ activity: expect.objectContaining({ id: 's1' }), by: 'st1' }]);
  });

  it('règles 2 et 3 : Strava seule et Suunto seule sont gardées', () => {
    const r = dedupe([act('st1', 'STRAVA', '2026-12-12T09:00:00', 60), act('s2', 'SUUNTO', '2026-12-12T18:00:00', 45, { type: 'Run', name: 'Footing' })]);
    expect(r.kept.map((k) => k.id).sort()).toEqual(['s2', 'st1']);
    expect(r.dropped).toEqual([]);
  });

  it('deux activités Suunto qui ne se recouvrent pas le même jour restent toutes les deux', () => {
    const r = dedupe([act('a', 'SUUNTO', '2026-12-12T07:00:00', 30), act('b', 'SUUNTO', '2026-12-12T07:31:00', 30)]);
    expect(r.kept).toHaveLength(2);
  });

  it('un résumé Strava sans détail est complété par l’activité Suunto qui le recouvre', () => {
    const stub: IcuActivity = { id: 'st1', source: 'STRAVA', start_date_local: '2026-12-12T09:00:00', _note: 'STRAVA activities are not available via the API' };
    const r = dedupe([stub, act('s1', 'SUUNTO', '2026-12-12T08:58:00', 90, { name: 'Gravel', distance: 40000, average_heartrate: 132 })]);
    expect(r.kept).toHaveLength(1);
    expect(r.kept[0]).toMatchObject({ id: 'st1', origin: 'strava', moving_time: 5400, name: 'Gravel', distance: 40000, filledFrom: 's1' });
  });

  it('convertit en activité Ascèse, effort perçu compris', () => {
    const k = dedupe([act('99', 'SUUNTO', '2026-12-12T09:00:00', 60, { distance: 25432.4, icu_rpe: 6, icu_average_watts: 150, trainer: true })]).kept[0];
    const a = toActivity(k, classifyIcu(k)!, 'x');
    expect(a).toMatchObject({ source: 'intervals', origin: 'suunto', externalId: 'icu:99', date: '2026-12-12', sport: 'gravel', environment: 'indoor', durationSec: 3600, distanceM: 25432, rpe: 6, avgPower: 150 });
  });

  it('le serveur et l’appli lisent l’historique depuis la même date', () => {
    expect(ICU_HISTORY_FROM).toBe(HISTORY_FROM);
  });
});

describe('objectif d’endurance de la semaine', () => {
  it('reste celui du programme, quelles que soient les séances ajoutées', () => {
    const sum = summarize([], [], '2026-12-07');
    expect(enduranceTarget({ targetHours: 7.5 }, sum)).toBe(7.5);
    expect(enduranceTarget(undefined, sum)).toBe(sum.endurance.plannedH);
  });
});
