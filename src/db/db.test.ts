import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeBackup, parseBackup } from '../engine/backup';
import {
  cancelSession,
  createFromTemplate,
  deleteActivity,
  markSessionDone,
  postponeSession,
  saveActivity,
  swapSessions,
} from './actions';
import { DesertusDB, ensureSeeded, exportData, getSettings, importData } from './db';

const TODAY = '2026-11-09';
let d: DesertusDB;
let n = 0;

beforeEach(async () => {
  d = new DesertusDB(`test-${n++}`);
  await ensureSeeded(d);
});

describe('base locale', () => {
  it('ensemence la bibliothèque, l’objectif et les paramètres une seule fois', async () => {
    const t = await d.templates.count();
    expect(t).toBeGreaterThan(10);
    await ensureSeeded(d);
    expect(await d.templates.count()).toBe(t);
    expect((await d.goals.toArray())[0].name).toBe('Desertus Bikus');
    expect((await d.settings.get('app'))?.profile.ftp).toBe(184);
  });

  it('crée une séance depuis un modèle et met à jour « récemment utilisé »', async () => {
    const { session } = await createFromTemplate('builtin:ht-ss-3x10', '2026-11-10', d);
    expect((await d.sessions.get(session.id))?.title).toMatch(/Sweet spot/);
    expect((await d.templates.get('builtin:ht-ss-3x10'))?.lastUsedAt).toBeGreaterThan(0);
  });

  it('reporte puis annule le report', async () => {
    const { session } = await createFromTemplate('builtin:ht-z2-60', '2026-11-10', d);
    const undo = await postponeSession(session.id, '2026-11-11', TODAY, d);
    expect((await d.sessions.get(session.id))).toMatchObject({ date: '2026-11-11', status: 'postponed', originalDate: '2026-11-10' });
    await undo();
    expect((await d.sessions.get(session.id))).toMatchObject({ date: '2026-11-10', status: 'planned' });
  });

  it('échange deux séances', async () => {
    const a = (await createFromTemplate('builtin:ht-z2-60', '2026-11-10', d)).session;
    const b = (await createFromTemplate('builtin:run-footing', '2026-11-12', d)).session;
    await swapSessions(a.id, b.id, TODAY, d);
    expect((await d.sessions.get(a.id))?.date).toBe('2026-11-12');
    expect((await d.sessions.get(b.id))?.date).toBe('2026-11-10');
  });

  it('« fait comme prévu » crée le réalisé, et l’annulation le supprime', async () => {
    const { session } = await createFromTemplate('builtin:out-long', '2026-11-15', d);
    const { activity, undo } = await markSessionDone(session.id, d);
    expect((await d.sessions.get(session.id))?.status).toBe('done');
    expect(await d.activities.get(activity.id)).toMatchObject({ durationSec: 10800, distanceM: 65000, plannedSessionId: session.id });
    await undo();
    expect((await d.sessions.get(session.id))?.status).toBe('planned');
    expect(await d.activities.get(activity.id)).toBeUndefined();
  });

  it('supprimer le réalisé remet la séance en attente', async () => {
    const { session } = await createFromTemplate('builtin:ht-z2-60', '2026-11-10', d);
    const { activity } = await markSessionDone(session.id, d);
    await deleteActivity(activity.id, d);
    expect((await d.sessions.get(session.id))?.status).toBe('planned');
  });

  it('un réalisé saisi pour une séance la marque faite ; un réalisé libre n’a pas de séance', async () => {
    const { session } = await createFromTemplate('builtin:run-footing', '2026-11-11', d);
    await saveActivity({ id: 'r1', source: 'manual', sport: 'run', environment: 'outdoor', date: '2026-11-11', durationSec: 2400, plannedSessionId: session.id }, d);
    expect((await d.sessions.get(session.id))?.status).toBe('done');
    await saveActivity({ id: 'r2', source: 'manual', sport: 'enduro', environment: 'outdoor', date: '2026-11-14', durationSec: 9000 }, d);
    expect(await d.activities.count()).toBe(2);
  });

  it('annuler une séance', async () => {
    const { session } = await createFromTemplate('builtin:ht-z2-60', '2026-11-10', d);
    const undo = await cancelSession(session.id, d);
    expect((await d.sessions.get(session.id))?.status).toBe('cancelled');
    await undo();
    expect((await d.sessions.get(session.id))?.status).toBe('planned');
  });

  it('export puis import JSON dans une base vide restitue les mêmes données', async () => {
    const { session } = await createFromTemplate('builtin:ht-ss-3x10', '2026-11-10', d);
    await markSessionDone(session.id, d);
    const text = JSON.stringify(makeBackup(await exportData(d)));

    const other = new DesertusDB(`test-${n++}`);
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    await importData(parsed.backup.data, other);
    expect(await exportData(other)).toEqual(await exportData(d));
  });
});

import { applyActions, capBlock, confirmWeek, generateProgram, loadReview, repairUnreachableTargets, setBlockShift, setFootball, switchVariant, upgradeProgram } from './program';

describe('programme', () => {
  it('génère le programme jusqu’au Desertus à partir du 9 novembre', async () => {
    const r = await generateProgram({ today: '2026-11-06' }, d);
    expect(r.weeks).toBe(22);
    expect(await d.weeks.count()).toBe(22);
    expect(await d.sessions.where('origin').equals('generated').count()).toBe(r.sessions);
    expect((await d.sessions.orderBy('date').first())!.date >= '2026-11-09').toBe(true);
  });

  it('recalcul : garde le réalisé et les séances manuelles, remplace les séances générées en attente', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const first = (await d.sessions.where('date').equals('2026-11-09').first())!;
    await markSessionDone(first.id, d);
    const manual = (await createFromTemplate('builtin:enduro', '2026-11-22', d)).session;
    await generateProgram({ fromWeek: '2026-11-09', today: '2026-11-09' }, d);
    expect((await d.sessions.get(first.id))?.status).toBe('done');
    expect(await d.sessions.get(manual.id)).toBeDefined();
    const r = await generateProgram({ fromWeek: '2026-11-16', today: '2026-11-16', removeManual: true }, d);
    expect(r.removedManual).toBe(1);
    expect(await d.sessions.get(manual.id)).toBeUndefined();
  });

  it('bilan, application d’un choix avec annulation, puis confirmation de la semaine', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const review = await loadReview('2026-11-16', '2026-11-15', d);
    expect(review.cap).toBeGreaterThan(0);
    const target = review.targetSessions.find((s) => s.priority === 'optional' && s.sport === 'run')!;
    const undo = await applyActions([{ kind: 'cancel', sessionId: target.id }], d);
    expect((await d.sessions.get(target.id))?.status).toBe('cancelled');
    await undo();
    expect((await d.sessions.get(target.id))?.status).toBe('planned');
    const item = { id: 'x', type: 'reduce-volume' as const, text: 't', justification: { metric: 'm', value: 6, threshold: 5, unit: 'h' }, choices: [{ label: 'Alléger', actions: [] }] };
    await confirmWeek('2026-11-16', [{ item, choiceIndex: 0 }], d);
    expect((await d.weeks.get('2026-11-16'))?.confirmedAt).toBeGreaterThan(0);
    expect((await d.recommendations.toArray())[0]).toMatchObject({ status: 'accepted', choice: 'Alléger', justification: { value: 6 } });
  });

  it('bascule sur la variante home-trainer puis retour', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const ride = (await d.sessions.where('date').equals('2026-11-14').first())!;
    await switchVariant(ride.id, d);
    expect((await d.sessions.get(ride.id))?.environment).toBe('indoor');
    await switchVariant(ride.id, d);
    expect((await d.sessions.get(ride.id))?.environment).toBe('outdoor');
  });
});

import Dexie from 'dexie';

describe('migration depuis la phase 0', () => {
  it('ouvre une base v1 sans perte et complète les paramètres', async () => {
    const name = `legacy-${n++}`;
    const old = new Dexie(name);
    old.version(1).stores({ sessions: 'id, date, status, sport', activities: 'id, date, sport, plannedSessionId, externalId', templates: 'id, sport, lastUsedAt', goals: 'id, date', settings: 'id' });
    await old.table('settings').put({ id: 'app', profile: { ftp: 190, hrMax: 199, hrRest: 49, vo2max: 53.8 }, powerZoneUpperPct: [55, 75, 90, 105, 120, 150], hrZoneBoundsPct: [50, 60, 70, 80, 90, 100] });
    await old.table('sessions').put({ id: 's1', title: 'x', sport: 'run', type: 'footing', environment: 'outdoor', targetDurationMin: 30, blocks: [], priority: 'optional', date: '2026-11-07', status: 'planned', origin: 'manual', createdAt: 0, updatedAt: 0 });
    old.close();
    const upgraded = new DesertusDB(name);
    await ensureSeeded(upgraded);
    const s = await upgraded.settings.get('app');
    expect(s?.profile.ftp).toBe(190);
    expect(s?.availability.footballDays).toEqual([1, 4]);
    expect(s?.volume.startWeeklyHours).toBe(3);
    expect(await upgraded.sessions.get('s1')).toBeDefined();
    expect(await upgraded.weeks.count()).toBe(0);
  });
});

import { applyReplanWeek, loadWeekEvaluation, previewReplanWeek, setConfirmed, setParisDays } from './program';

describe('Paris, confirmation et replanification', () => {
  it('séance générée = recommandée ; confirmer puis annuler', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const s = (await d.sessions.where('date').equals('2026-11-14').first())!;
    expect(s.confirmed).toBeFalsy();
    const undo = await setConfirmed([s.id], true, d);
    expect((await d.sessions.get(s.id))?.confirmed).toBe(true);
    await undo();
    expect((await d.sessions.get(s.id))?.confirmed).toBeFalsy();
  });

  it('reporter une séance la confirme', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const s = (await d.sessions.where('date').equals('2026-11-14').first())!;
    await postponeSession(s.id, '2026-11-15', '2026-11-09', d);
    expect((await d.sessions.get(s.id))?.confirmed).toBe(true);
  });

  it('Paris jeudi-vendredi → signalements, replanification proposée puis appliquée, annulable', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const W = '2026-11-16';
    await setParisDays(W, ['2026-11-19', '2026-11-20'], d);
    const ev = await loadWeekEvaluation(W, '2026-11-15', d);
    expect(ev.issues.length).toBeGreaterThan(0);
    const plan = await previewReplanWeek(W, '2026-11-15', d);
    const undo = await applyReplanWeek(plan, d);
    expect((await loadWeekEvaluation(W, '2026-11-15', d)).issues).toEqual([]);
    const thu = await d.sessions.where('date').equals('2026-11-19').toArray();
    expect(thu.every((s) => s.sport === 'run')).toBe(true);
    await undo();
    expect((await d.sessions.where('date').equals('2026-11-19').toArray()).some((s) => s.sport === 'football')).toBe(true);
  });
});

describe('recalcul en milieu de semaine', () => {
  it('ne touche pas aux jours passés de la semaine en cours', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const monday = (await d.sessions.where('date').equals('2026-11-16').toArray()).map((s) => s.id);
    await generateProgram({ fromWeek: '2026-11-16', today: '2026-11-18' }, d);
    expect((await d.sessions.where('date').equals('2026-11-16').toArray()).map((s) => s.id)).toEqual(monday);
    expect(await d.sessions.where('date').equals('2026-11-21').count()).toBe(1);
  });
});

import { importStravaActivities } from './strava';

describe('import Strava', () => {
  const sa = (id: number, name: string, sport_type: string, day: string, extra: Record<string, unknown> = {}) => ({
    id, name, sport_type, start_date_local: `${day}T07:30:00Z`, moving_time: 2700, ...extra,
  });

  it('associe par jour et discipline, ignore le reste, ne duplique jamais', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const list = [
      sa(1, 'Football', 'Workout', '2026-11-09', { moving_time: 4800 }),
      sa(2, 'Rouvy - Ventoux', 'VirtualRide', '2026-11-14', { trainer: true, moving_time: 3000 }),
      sa(3, 'Marche', 'Walk', '2026-11-12'),
      sa(4, 'Footing', 'Run', '2026-11-11'),
    ];
    const r = await importStravaActivities(list, d);
    expect(r).toMatchObject({ fetched: 4, imported: 3, linked: 2 });
    expect(r.ignored).toEqual([{ title: 'Marche', type: 'Walk', date: '2026-11-12' }]);
    const foot = (await d.sessions.where('date').equals('2026-11-09').first())!;
    expect(foot).toMatchObject({ sport: 'football', status: 'done', confirmed: true });
    // Sortie extérieure de 2h15 prévue samedi, faite en 50 min sur Rouvy : séance faite quand même
    expect((await d.sessions.where('date').equals('2026-11-14').first())!.status).toBe('done');
    // Footing un mercredi (Paris, rien de prévu) : activité non prévue
    const run = (await d.activities.where('externalId').equals('strava:4').first())!;
    expect(run.plannedSessionId).toBeUndefined();
    // Deuxième synchronisation : rien de neuf
    const r2 = await importStravaActivities(list, d);
    expect(r2).toMatchObject({ imported: 0, updated: 3, linked: 0 });
    expect(await d.activities.where('source').equals('strava').count()).toBe(3);
  });

  it('remplace un « Fait » saisi à la main le même jour', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const foot = (await d.sessions.where('date').equals('2026-11-09').first())!;
    await markSessionDone(foot.id, d);
    await importStravaActivities([sa(9, 'Entraînement foot', 'Workout', '2026-11-09')], d);
    const linked = await d.activities.where('plannedSessionId').equals(foot.id).toArray();
    expect(linked).toHaveLength(1);
    expect(linked[0].source).toBe('strava');
  });
});

import { addDays } from '../engine/dates';
import { getLongRide, placeLongRide, removeLongRide } from './milestone';

describe('sortie de 6 h en mars', () => {
  const week = async (w: string) => d.sessions.where('date').between(w, addDays(w, 7), true, false).toArray();
  const endurance = (list: { sport: string; targetDurationMin: number; status: string }[]) =>
    list.filter((s) => s.status !== 'cancelled' && s.sport !== 'football').reduce((t, s) => t + s.targetDurationMin, 0) / 60;

  it('posée le samedi du long week-end : remplace la grande journée, le reste est raccourci, une seule séance par jour', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const before = await week('2027-03-08');
    expect(before.find((s) => s.date === '2027-03-13')!.title).toMatch(/Bloc J2/);
    await placeLongRide('2027-03-13', 360, { today: '2026-11-09' }, d);
    const after = await week('2027-03-08');
    const sat = after.filter((s) => s.date === '2027-03-13');
    expect(sat).toHaveLength(1);
    expect(sat[0]).toMatchObject({ title: 'Sortie de 6h', targetDurationMin: 360, milestone: true, confirmed: true, priority: 'key' });
    expect(after.find((s) => s.date === '2027-03-12')!.targetDurationMin).toBeLessThan(before.find((s) => s.date === '2027-03-12')!.targetDurationMin);
    const plan = (await d.weeks.get('2027-03-08'))!;
    expect(Math.abs(endurance(after) - plan.targetHours)).toBeLessThanOrEqual(0.75);
    expect((await getLongRide(d))).toMatchObject({ date: '2027-03-13', durationMin: 360, kind: 'milestone' });
  });

  it('déplacée au 21 mars : le long week-end retrouve sa grande journée ; annulable', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    await placeLongRide('2027-03-13', 360, { today: '2026-11-09' }, d);
    const undo = await placeLongRide('2027-03-21', 420, { today: '2026-11-09' }, d);
    expect((await week('2027-03-08')).find((s) => s.date === '2027-03-13')!.title).toMatch(/Bloc J2/);
    expect((await week('2027-03-15')).find((s) => s.date === '2027-03-21')!.title).toBe('Sortie de 7h');
    expect((await getLongRide(d))?.date).toBe('2027-03-21');
    await undo();
    expect((await getLongRide(d))?.date).toBe('2027-03-13');
    expect((await week('2027-03-08')).find((s) => s.date === '2027-03-13')!.title).toBe('Sortie de 6h');
  });

  it('gardée quand on recalcule le programme (et pas proposée à la suppression)', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    await placeLongRide('2027-03-13', 360, { today: '2026-11-09' }, d);
    const r = await generateProgram({ fromWeek: '2026-11-16', today: '2026-11-16', removeManual: true }, d);
    expect(r.removedManual).toBe(0);
    const sat = (await week('2027-03-08')).filter((s) => s.date === '2027-03-13');
    expect(sat).toHaveLength(1);
    expect(sat[0].title).toBe('Sortie de 6h');
  });

  it('retirée : la semaine retrouve son programme', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    await placeLongRide('2027-03-13', 360, { today: '2026-11-09' }, d);
    await removeLongRide({ today: '2026-11-09' }, d);
    expect(await getLongRide(d)).toBeUndefined();
    expect((await week('2027-03-08')).find((s) => s.date === '2027-03-13')!.title).toMatch(/Bloc J2/);
  });
});

describe('foot remplacé et bloc de Pâques', () => {
  const all = async () => ({ s: (await d.sessions.toArray()).sort((x, y) => x.id.localeCompare(y.id)), w: await d.weeks.orderBy('weekStart').toArray(), a: (await getSettings(d)).availability });
  const on = (date: string) => d.sessions.where('date').equals(date).toArray();
  beforeEach(() => generateProgram({ today: '2026-11-06' }, d).then(() => undefined));

  it('foot → vélo : une seule séance ce jour-là, cible +1h30, rien d’autre ne bouge ; annulable', async () => {
    const before = await all();
    const undo = await setFootball('2027-03-04', 'bike', d);
    expect(await on('2027-03-04')).toMatchObject([{ sport: 'gravel', targetDurationMin: 90, confirmed: true }]);
    const w = (await d.weeks.get('2027-03-01'))!;
    expect(w.targetHours).toBe(before.w.find((x) => x.weekStart === '2027-03-01')!.targetHours + 1.5);
    expect((await d.sessions.where('date').equals('2027-03-06').first())!.targetDurationMin).toBe(before.s.find((x) => x.date === '2027-03-06')!.targetDurationMin);
    expect((await loadWeekEvaluation('2027-03-01', '2027-02-28', d)).issues).toEqual([]);
    await undo();
    expect(await all()).toEqual(before);
  });

  it('foot remis avant un bloc : la cible redescend, la replanification raccourcit les trois jours', async () => {
    await setFootball('2027-03-11', 'play', d);
    expect((await on('2027-03-11')).map((s) => s.sport)).toEqual(['football']);
    expect((await d.weeks.get('2027-03-08'))!.targetHours).toBe(10.25);
    await applyReplanWeek(await previewReplanWeek('2027-03-08', '2026-11-09', d), d);
    expect((await on('2027-03-13'))[0].targetDurationMin).toBe(270);
    await setFootball('2027-03-11', 'rest', d);
    expect(await on('2027-03-11')).toEqual([]);
    expect((await d.weeks.get('2027-03-08'))!.targetHours).toBe(11.5);
  });

  it('séance faite ce jour-là : gardée, rien n’est posé par-dessus', async () => {
    const [foot] = await on('2027-03-04');
    await markSessionDone(foot.id, d);
    await setFootball('2027-03-04', 'bike', d);
    expect((await on('2027-03-04')).map((s) => s.id)).toEqual([foot.id]);
  });

  it('bloc décalé au lundi de Pâques, puis remis, puis annulé', async () => {
    const before = await all();
    const undo = await setBlockShift('2027-03-22', true, '2026-11-09', d);
    expect(await on('2027-03-26')).toEqual([]);
    expect((await on('2027-03-29')).map((s) => s.title)).toEqual(['Répétition générale J3']);
    expect((await d.weeks.get('2027-03-22'))!.notes.join()).toMatch(/lundi férié/);
    const shifted = await all();
    await setBlockShift('2027-03-22', false, '2026-11-09', d);
    expect((await on('2027-03-29'))).toEqual([]);
    expect((await d.weeks.orderBy('weekStart').toArray()).map((w) => [w.targetHours, w.notes])).toEqual(before.w.map((w) => [w.targetHours, w.notes]));
    expect(shifted.a.blockShift).toEqual(['2027-03-22']);
    await undo();
    expect(await all()).toEqual({ ...before, a: { ...before.a, blockShift: [] } });
  });

  it('réglages enregistrés avant cette version : choix de foot par défaut ajoutés, le reste conservé', async () => {
    const s = await getSettings(d);
    const { footballOff: _f, blockShift: _b, ...old } = s.availability;
    await d.settings.put({ ...s, profile: { ...s.profile, ftp: 240 }, availability: { ...old, footballMin: 75 } });
    const r = await getSettings(d);
    expect(r.profile.ftp).toBe(240);
    expect(r.availability.footballMin).toBe(75);
    expect(r.availability.footballOff?.['2027-03-25']).toBe('rest');
  });
});

describe('passage au programme de mars (méthode v3)', () => {
  it('ne touche ni janvier ni le réalisé, et donne le même mois de mars qu’un programme neuf', async () => {
    await generateProgram({ today: '2026-11-06' }, d);
    const fresh = await d.weeks.where('weekStart').aboveOrEqual('2027-02-15').toArray();
    const freshS = (await d.sessions.where('date').aboveOrEqual('2027-02-15').sortBy('date')).map((s) => `${s.date} ${s.title} ${s.targetDurationMin}`);
    // Programme v2 sur le téléphone : foot partout, blocs à 10 h, pas de cible de base.
    await d.weeks.toCollection().modify((w) => {
      w.version = 2;
      delete w.baseHours;
      if (w.kind === 'block' && w.phase === 'specific' && w.weekStart > '2027-03-01') w.targetHours = 10.25;
    });
    const [first] = await d.sessions.where('date').equals('2026-11-14').toArray();
    await markSessionDone(first.id, d);
    const before = await d.sessions.where('date').below('2027-02-15').sortBy('id');
    const acts = await d.activities.toArray();
    await upgradeProgram({ today: '2026-12-30' }, d);
    expect(await d.sessions.where('date').below('2027-02-15').sortBy('id')).toEqual(before);
    expect(await d.activities.toArray()).toEqual(acts);
    expect((await d.sessions.where('date').aboveOrEqual('2027-02-15').sortBy('date')).map((s) => `${s.date} ${s.title} ${s.targetDurationMin}`)).toEqual(freshS);
    expect((await d.weeks.where('weekStart').aboveOrEqual('2027-02-15').toArray()).map((w) => w.targetHours)).toEqual(fresh.map((w) => w.targetHours));
    expect((await d.weeks.where('weekStart').aboveOrEqual('2026-12-28').toArray()).every((w) => w.version === 3)).toBe(true);
  });
});

describe('adaptation du programme', () => {
  const log = (date: string, h: number) => d.activities.add({ id: 'x' + date, source: 'manual', sport: 'gravel', environment: 'outdoor', date, durationSec: h * 3600 });
  const state = async () => ({ s: await d.sessions.orderBy('id').toArray(), w: await d.weeks.orderBy('weekStart').toArray() });
  beforeEach(() => generateProgram({ today: '2026-11-06' }, d).then(() => undefined));

  it('recalculer un plan suivi ne change rien ; un plan non suivi repart plus bas, annulable', async () => {
    const targets = async () => (await d.weeks.orderBy('weekStart').toArray()).map((w) => w.targetHours);
    const before = await targets();
    await log('2026-11-14', 3);
    await generateProgram({ fromWeek: '2026-11-16', today: '2026-11-16' }, d);
    expect(await targets()).toEqual(before);

    await d.activities.clear();
    await log('2026-11-14', 1);
    const saved = await state();
    const r = await generateProgram({ fromWeek: '2026-11-16', today: '2026-11-16' }, d);
    expect((await d.weeks.get('2026-11-16'))).toMatchObject({ adapted: true, kind: 'load' });
    expect((await d.weeks.get('2026-11-16'))!.targetHours).toBeLessThan(3);
    expect((await loadReview('2026-11-16', '2026-11-16', d)).items.some((i) => i.type === 'adapt')).toBe(false);
    await r.undo();
    expect(await state()).toEqual(saved);
  });

  it('bloc ramené au garde-fou : objectif, séances et sortie longue suivent ; annulable', async () => {
    const saved = await state();
    const undo = await capBlock('2027-03-08', 9, '2027-03-08', d);
    const week = await d.sessions.where('date').between('2027-03-08', '2027-03-15', true, false).toArray();
    const rides = week.filter((s) => s.sport === 'gravel').map((s) => s.targetDurationMin);
    expect(rides.reduce((t, m) => t + m, 0) / 60).toBe(9);
    expect(await d.weeks.get('2027-03-08')).toMatchObject({ targetHours: 9, longRideMin: Math.max(...rides) });
    await undo();
    expect(await state()).toEqual(saved);
  });

  it('semaine du 1er février déjà sur le téléphone : objectif corrigé, séances intactes, une seule fois', async () => {
    await d.weeks.update('2027-02-01', { targetHours: 5.5, baseHours: undefined, level: undefined });
    const { s } = await state();
    await repairUnreachableTargets('2026-12-30', d);
    expect((await d.weeks.get('2027-02-01'))!.targetHours).toBe(2);
    const after = await state();
    expect(after.s).toEqual(s);
    await repairUnreachableTargets('2026-12-30', d);
    expect(await state()).toEqual(after);
  });
});
