import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { IcuActivity } from '../engine/intervals';
import { createFromTemplate, markSessionDone, saveActivity } from './actions';
import { DesertusDB, ensureSeeded } from './db';
import { importIntervalsSnapshot, revertIntervals, type IcuSnapshot } from './intervals';
import { importStravaActivities, syncStrava } from './strava';

let d: DesertusDB;
let n = 0;

beforeEach(async () => {
  d = new DesertusDB(`icu-${n++}`);
  await ensureSeeded(d);
});

const snap = (activities: IcuActivity[], fetchedAt = '2026-12-16T13:00:00Z'): IcuSnapshot => ({ fetchedAt, oldest: '2026-09-14', newest: '2026-12-17', activities });
const ride = (id: string, source: string, start: string, min: number, extra: Partial<IcuActivity> = {}): IcuActivity => ({
  id,
  source,
  start_date_local: start,
  start_date: `${start}Z`,
  type: 'Ride',
  name: 'Gravel du samedi',
  moving_time: min * 60,
  elapsed_time: min * 60,
  ...extra,
});
const rouvy = (id: string, start: string, min: number, extra: Partial<IcuActivity> = {}) =>
  ride(id, 'OAUTH_CLIENT', start, min, { oauth_client_name: 'ROUVY', type: 'VirtualRide', name: 'Col du Galibier', ...extra });

describe('intégration intervals.icu sans perte des saisies', () => {
  it('règles 1 et 2 : garde Rouvy, écarte le doublon Suunto, remplace le « Fait » saisi et en garde l’effort et les notes', async () => {
    const { session } = await createFromTemplate('builtin:out-long', '2026-12-12', d);
    const { activity: manual } = await markSessionDone(session.id, d);
    await d.activities.update(manual.id, { rpe: 7, notes: 'vent de face' });

    const r = await importIntervalsSnapshot(snap([ride('s1', 'SUUNTO', '2026-12-12T09:00:00', 200, { average_heartrate: 125 }), rouvy('st1', '2026-12-12T09:01:00', 195)]), d);
    expect(r).toMatchObject({ fetched: 2, duplicates: 1, imported: 1, replaced: 1 });

    const acts = await d.activities.where('date').equals('2026-12-12').toArray();
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ source: 'intervals', origin: 'rouvy', environment: 'indoor', externalId: 'icu:st1', durationSec: 195 * 60, avgHr: 125, rpe: 7, notes: 'vent de face', plannedSessionId: session.id });
    expect((await d.sessions.get(session.id))?.status).toBe('done');
    expect(await d.archive.get(manual.id)).toMatchObject({ replacedBy: 'icu:st1', sessionWasDone: true });
  });

  it('règle 3 : une activité Suunto seule coche la séance prévue', async () => {
    const { session } = await createFromTemplate('builtin:run-footing', '2026-12-10', d);
    const r = await importIntervalsSnapshot(snap([ride('s9', 'SUUNTO', '2026-12-10T18:30:00', 40, { type: 'Run', name: 'Footing' })]), d);
    expect(r).toMatchObject({ imported: 1, linked: 1, replaced: 0 });
    expect((await d.sessions.get(session.id))?.status).toBe('done');
  });

  it('règle 4 : une saisie sans activité correspondante reste, et l’historique hors plan est ajouté', async () => {
    const { session } = await createFromTemplate('builtin:run-footing', '2026-12-08', d);
    const { activity } = await markSessionDone(session.id, d);
    await saveActivity({ id: 'foot', source: 'manual', sport: 'football', environment: 'outdoor', date: '2026-12-07', durationSec: 5400 }, d);
    await importIntervalsSnapshot(snap([ride('old', 'SUUNTO', '2026-10-04T10:00:00', 90)]), d);
    expect(await d.activities.get(activity.id)).toBeTruthy();
    expect(await d.activities.get('foot')).toBeTruthy();
    expect(await d.activities.where('externalId').equals('icu:old').count()).toBe(1);
    expect((await d.sessions.get(session.id))?.status).toBe('done');
  });

  it('relancer la même intégration ne duplique rien', async () => {
    await createFromTemplate('builtin:out-long', '2026-12-12', d);
    const s = snap([rouvy('st1', '2026-12-12T09:00:00', 120)]);
    await importIntervalsSnapshot(s, d);
    const r = await importIntervalsSnapshot(s, d);
    expect(r).toMatchObject({ imported: 0, updated: 1, removed: 0 });
    expect(await d.activities.count()).toBe(1);
  });

  it('une activité Suunto puis son double Rouvy : la Suunto est retirée, la saisie remplacée passe à Rouvy', async () => {
    const { session } = await createFromTemplate('builtin:out-long', '2026-12-12', d);
    const { activity: manual } = await markSessionDone(session.id, d);
    await importIntervalsSnapshot(snap([ride('s1', 'SUUNTO', '2026-12-12T09:00:00', 200)]), d);
    const r = await importIntervalsSnapshot(snap([ride('s1', 'SUUNTO', '2026-12-12T09:00:00', 200), rouvy('st1', '2026-12-12T09:01:00', 195)], 'later'), d);
    expect(r).toMatchObject({ removed: 1, imported: 1 });
    const acts = await d.activities.where('date').equals('2026-12-12').toArray();
    expect(acts.map((a) => a.externalId)).toEqual(['icu:st1']);
    expect(acts[0].plannedSessionId).toBe(session.id);
    expect((await d.sessions.get(session.id))?.status).toBe('done');
    expect((await d.archive.get(manual.id))?.replacedBy).toBe('icu:st1');
  });

  it('une activité supprimée chez intervals.icu disparaît et la saisie remplacée revient', async () => {
    const { session } = await createFromTemplate('builtin:out-long', '2026-12-12', d);
    const { activity: manual } = await markSessionDone(session.id, d);
    await importIntervalsSnapshot(snap([rouvy('st1', '2026-12-12T09:00:00', 120)]), d);
    await importIntervalsSnapshot(snap([], 'later'), d);
    expect(await d.activities.get(manual.id)).toMatchObject({ plannedSessionId: session.id });
    expect((await d.sessions.get(session.id))?.status).toBe('done');
    expect(await d.archive.count()).toBe(0);
  });

  it('un résumé Strava sans détail ni double est ignoré, avec la raison', async () => {
    const r = await importIntervalsSnapshot(snap([{ id: 'x', source: 'STRAVA', start_date_local: '2026-12-12T09:00:00' }]), d);
    expect(r.imported).toBe(0);
    expect(r.ignored[0].reason).toMatch(/Strava ne transmet pas/);
  });

  it('désactiver retire les activités récupérées et rétablit tout comme avant', async () => {
    const { session } = await createFromTemplate('builtin:out-long', '2026-12-12', d);
    const { activity: manual } = await markSessionDone(session.id, d);
    const { session: run } = await createFromTemplate('builtin:run-footing', '2026-12-10', d);
    await d.intervals.put({ id: 'intervals', enabled: true, connectedAt: 1 });
    await importIntervalsSnapshot(snap([rouvy('st1', '2026-12-12T09:00:00', 120), ride('s9', 'SUUNTO', '2026-12-10T18:30:00', 40, { type: 'Run', name: 'Footing' })]), d);
    expect((await d.sessions.get(run.id))?.status).toBe('done');

    expect(await revertIntervals(d)).toEqual({ removed: 2, restored: 1 });
    expect(await d.activities.toArray()).toEqual([manual]);
    expect((await d.sessions.get(session.id))?.status).toBe('done');
    expect((await d.sessions.get(run.id))?.status).not.toBe('done');
    expect(await d.intervals.count()).toBe(0);
  });

  it('remplace aussi une activité importée directement de Strava et suspend cet import', async () => {
    await createFromTemplate('builtin:out-long', '2026-12-12', d);
    await importStravaActivities(
      [{ id: 77, name: 'Gravel du samedi', sport_type: 'Ride', start_date: '2026-12-12T08:00:00Z', start_date_local: '2026-12-12T09:00:00Z', moving_time: 7200, elapsed_time: 7300, distance: 50000 } as never],
      d,
    );
    await d.intervals.put({ id: 'intervals', enabled: true, connectedAt: 1 });
    const r = await importIntervalsSnapshot(snap([rouvy('r77', '2026-12-12T09:00:00', 120)]), d);
    expect(r.replaced).toBe(1);
    expect((await d.activities.toArray()).map((a) => a.source)).toEqual(['intervals']);
    expect((await syncStrava({}, d)).error).toMatch(/intervals\.icu/);
  });
});

describe('mise à jour de la base du téléphone', () => {
  it('une base existante (version 4) passe en version 5 sans rien perdre', async () => {
    const { default: Dexie } = await import('dexie');
    const name = `v4-${n++}`;
    const old = new Dexie(name);
    old.version(1).stores({ sessions: 'id, date, status, sport', activities: 'id, date, sport, plannedSessionId, externalId', templates: 'id, sport, lastUsedAt', goals: 'id, date', settings: 'id' });
    old.version(2).stores({ sessions: 'id, date, status, sport, origin', weeks: 'weekStart', recommendations: 'id, weekStart, status' });
    old.version(3).stores({ activities: 'id, date, sport, plannedSessionId, externalId, source', integrations: 'id' });
    old.version(4).stores({ cloud: 'id' });
    await old.table('sessions').put({ id: 's', date: '2026-12-12', status: 'done', sport: 'gravel' });
    await old.table('activities').put({ id: 'a', source: 'manual', date: '2026-12-12', sport: 'gravel', environment: 'outdoor', durationSec: 3600, plannedSessionId: 's', rpe: 6 });
    await old.table('weeks').put({ weekStart: '2026-12-07', targetHours: 7 });
    await old.table('cloud').put({ id: 'cloud', passphrase: 'x' });
    old.close();

    const upgraded = new DesertusDB(name);
    expect(await upgraded.activities.get('a')).toMatchObject({ rpe: 6, plannedSessionId: 's' });
    expect(await upgraded.sessions.get('s')).toMatchObject({ status: 'done' });
    expect(await upgraded.weeks.get('2026-12-07')).toMatchObject({ targetHours: 7 });
    expect(await upgraded.cloud.get('cloud')).toMatchObject({ passphrase: 'x' });
    expect(await upgraded.archive.count()).toBe(0);
    expect(upgraded.verno).toBe(5);
  });
});

describe('débrief : mes mesures saisies à la main restent', () => {
  it('une FC et des watts complétés au débrief survivent aux récupérations suivantes, sauf si intervals.icu en fournit', async () => {
    const { saveDebrief } = await import('./actions');
    const first = await importIntervalsSnapshot(snap([rouvy('r1', '2026-12-15T07:00:00', 60)]), d);
    expect(first.newIds).toHaveLength(1);
    const id = first.newIds![0];
    await saveDebrief(id, { avgPower: 182, avgHr: 141, rpe: 6 }, d);
    expect(await d.activities.get(id)).toMatchObject({ avgPower: 182, avgHr: 141, rpe: 6, userKpis: ['avgHr', 'avgPower'] });

    // Rouvy change le titre : la puissance n'est toujours pas fournie, on garde la mienne.
    const again = await importIntervalsSnapshot(snap([rouvy('r1', '2026-12-15T07:00:00', 60, { name: 'Alpe' })], '2026-12-16T22:00:00Z'), d);
    expect(again.newIds ?? []).toEqual([]);
    const kept = await d.activities.get(id);
    expect(kept).toMatchObject({ title: 'Alpe', avgPower: 182, avgHr: 141, rpe: 6 });
    expect(kept?.reviewedAt).toBeGreaterThan(0);

    // intervals.icu finit par fournir la FC : la sienne prime.
    await importIntervalsSnapshot(snap([rouvy('r1', '2026-12-15T07:00:00', 60, { name: 'Alpe', average_heartrate: 138 })], '2026-12-17T13:00:00Z'), d);
    expect(await d.activities.get(id)).toMatchObject({ avgPower: 182, avgHr: 138 });
  });

  it('une saisie remplacée par l’activité récupérée lui passe sa FC et ses watts', async () => {
    const { session } = await createFromTemplate('builtin:out-long', '2026-12-12', d);
    const { activity: manual } = await markSessionDone(session.id, d);
    await d.activities.update(manual.id, { avgHr: 128 });
    await importIntervalsSnapshot(snap([ride('s1', 'SUUNTO', '2026-12-12T09:00:00', 200)]), d);
    const [a] = await d.activities.where('date').equals('2026-12-12').toArray();
    expect(a).toMatchObject({ source: 'intervals', avgHr: 128 });
  });
});
