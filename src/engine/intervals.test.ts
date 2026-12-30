import { describe, expect, it } from 'vitest';
import { enduranceTarget, summarize, summaryRows } from './stats';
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

const rouvy = (id: string, start: string, min: number, extra: Partial<IcuActivity> = {}) =>
  act(id, 'OAUTH_CLIENT', start, min, { oauth_client_name: 'ROUVY', type: 'VirtualRide', name: 'Col du Galibier', ...extra });

describe('intervals.icu : origine et dédoublonnage', () => {
  it('reconnaît Rouvy (appli connectée), Suunto, Strava et le reste', () => {
    expect(originOf({ source: 'OAUTH_CLIENT', oauth_client_name: 'ROUVY' })).toBe('rouvy');
    expect(originOf({ source: 'UPLOAD', device_name: 'Rouvy' })).toBe('rouvy');
    expect(originOf({ source: 'UPLOAD', name: 'Rouvy - Alpe d’Huez' })).toBe('rouvy');
    expect(originOf({ source: 'SUUNTO' })).toBe('suunto');
    expect(originOf({ source: 'STRAVA' })).toBe('strava');
    expect(originOf({ source: 'OAUTH_CLIENT', oauth_client_name: 'Autre' })).toBe('other');
    expect(originOf({})).toBe('other');
  });

  it('règle 1 : Rouvy et Suunto qui se recouvrent → seule Rouvy reste, avec le cœur de la montre', () => {
    const r = dedupe([act('s1', 'SUUNTO', '2026-12-12T18:58:00', 65, { average_heartrate: 128 }), rouvy('r1', '2026-12-12T19:00:00', 60, { icu_average_watts: 160 })]);
    expect(r.kept).toHaveLength(1);
    expect(r.kept[0]).toMatchObject({ id: 'r1', origin: 'rouvy', moving_time: 3600, icu_average_watts: 160, average_heartrate: 128, filledFrom: 's1' });
    expect(r.dropped).toEqual([{ activity: expect.objectContaining({ id: 's1' }), by: 'r1' }]);
  });

  it('Rouvy garde ses propres mesures quand elle les a', () => {
    const r = dedupe([act('s1', 'SUUNTO', '2026-12-12T19:00:00', 60, { average_heartrate: 128 }), rouvy('r1', '2026-12-12T19:00:00', 60, { average_heartrate: 131 })]);
    expect(r.kept[0]).toMatchObject({ id: 'r1', average_heartrate: 131 });
    expect(r.kept[0].filledFrom).toBeUndefined();
  });

  it('règles 2 et 3 : Rouvy seule et Suunto seule sont gardées', () => {
    const r = dedupe([rouvy('r1', '2026-12-12T09:00:00', 60), act('s2', 'SUUNTO', '2026-12-12T18:00:00', 45, { type: 'Run', name: 'Footing' })]);
    expect(r.kept.map((k) => k.id).sort()).toEqual(['r1', 's2']);
    expect(r.dropped).toEqual([]);
  });

  it('deux activités Suunto qui ne se recouvrent pas le même jour restent toutes les deux', () => {
    const r = dedupe([act('a', 'SUUNTO', '2026-12-12T07:00:00', 30), act('b', 'SUUNTO', '2026-12-12T07:31:00', 30)]);
    expect(r.kept).toHaveLength(2);
  });

  it('un résumé Strava sans détail cède la place à la Suunto qui le recouvre', () => {
    const stub: IcuActivity = { id: 'st1', source: 'STRAVA', start_date_local: '2026-12-12T09:00:00', _note: 'STRAVA activities are not available via the API' };
    const r = dedupe([stub, act('s1', 'SUUNTO', '2026-12-12T08:58:00', 90, { name: 'Gravel' })]);
    expect(r.kept.map((k) => k.id)).toEqual(['s1']);
    expect(r.dropped[0].activity.id).toBe('st1');
  });

  it('convertit en activité Ascèse, effort perçu compris', () => {
    const k = dedupe([act('99', 'SUUNTO', '2026-12-12T09:00:00', 60, { distance: 25432.4, icu_rpe: 6, icu_average_watts: 150, trainer: true })]).kept[0];
    const a = toActivity(k, classifyIcu(k)!, 'x');
    expect(a).toMatchObject({ source: 'intervals', origin: 'suunto', externalId: 'icu:99', date: '2026-12-12', sport: 'gravel', environment: 'indoor', durationSec: 3600, distanceM: 25432, rpe: 6, avgPower: 150 });
  });

  it('reprend la puissance moyenne calculée par intervals.icu, sauf si elle est marquée à ignorer', () => {
    const [k] = dedupe([rouvy('r', '2026-12-12T19:00:00', 60, { icu_average_watts: 162.4 })]).kept;
    expect(toActivity(k, classifyIcu(k)!, 'x')).toMatchObject({ avgPower: 162, environment: 'indoor', origin: 'rouvy' });
    const [z] = dedupe([rouvy('z', '2026-12-12T19:00:00', 60, { icu_average_watts: 900, icu_ignore_power: true })]).kept;
    expect(toActivity(z, classifyIcu(z)!, 'x').avgPower).toBeUndefined();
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

describe('récap de la semaine : le vélo au global', () => {
  it('additionne extérieur et home-trainer (sortie prévue dehors, faite sur Rouvy)', () => {
    const s = { id: 's', date: '2026-12-12', sport: 'gravel', environment: 'outdoor', status: 'done', targetDurationMin: 90 } as never;
    const foot = { id: 'f', date: '2026-12-10', sport: 'football', environment: 'outdoor', status: 'planned', targetDurationMin: 90 } as never;
    const a = { id: 'a', date: '2026-12-12', sport: 'gravel', environment: 'indoor', durationSec: 97 * 60, source: 'intervals' } as never;
    const rows = summaryRows(summarize([s, foot], [a], '2026-12-07'));
    expect(rows.map((r) => r.key)).toEqual(['bike', 'football']);
    expect(rows[0]).toMatchObject({ plannedH: 1.5, doneH: 97 / 60 });
    expect(rows[0].parts).toEqual([
      { k: 'gravel-out', plannedH: 1.5, doneH: 0 },
      { k: 'gravel-in', plannedH: 0, doneH: 97 / 60 },
    ]);
  });
});
