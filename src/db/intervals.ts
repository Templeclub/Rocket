// Activités récupérées via intervals.icu (Suunto et Rouvy) et intégrées au plan.
//
// Le serveur (fonction Netlify) lit intervals.icu chaque jour à 14 h et 23 h et garde un relevé.
// Le téléphone récupère ce relevé à l'ouverture et quand on revient dans l'appli, puis l'intègre ici :
//  - doublons Rouvy / Suunto : seule l'activité Rouvy est gardée, avec le cœur de la montre si besoin (règle 1) ;
//  - une activité gardée remplace la saisie manuelle d'Ascèse du même jour et de la même discipline (règles 2 et 3) ;
//    la saisie remplacée est archivée (rétablissable), son effort perçu et ses notes sont repris ;
//  - une saisie manuelle sans activité correspondante reste telle quelle (règle 4) ;
//  - une activité déjà intégrée est mise à jour, jamais dupliquée ; supprimée chez intervals.icu, elle est retirée.

import { addDays } from '../engine/dates';
import { classifyIcu, dedupe, hasDetails, icuLocalDate, toActivity, type IcuActivity } from '../engine/intervals';
import { newId } from '../engine/library';
import { matchSession } from '../engine/strava';
import { isPending, markDone, undoDone } from '../engine/status';
import type { Activity, IntervalsIntegration, IntervalsReport, LocalDate } from '../engine/types';
import { authToken, backupNow } from './cloud';
import { db, type AsceseDB } from './db';

const API = '/api/intervals';
/** Au plus une lecture du relevé toutes les N minutes (ouverture et retour dans l'appli). */
export const AUTO_SYNC_MIN = 30;

export interface IcuSnapshot {
  fetchedAt: string;
  oldest: LocalDate;
  newest: LocalDate;
  activities: IcuActivity[];
}

export class IntervalsError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function call<T>(action: string, passphrase: string | null, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}?action=${action}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(passphrase ? { 'x-ascese-auth': await authToken(passphrase) } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new IntervalsError('Pas de connexion réseau.', 'offline');
  }
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) throw new IntervalsError('La fonction intervals.icu n’est pas déployée.', 'no_function');
  const data = await res.json();
  if (res.status === 401) throw new IntervalsError('Phrase secrète refusée par le serveur.', 'bad_passphrase');
  if (!res.ok) throw new IntervalsError(data.message ?? data.error ?? `Erreur ${res.status}`, data.error);
  return data as T;
}

export interface IntervalsServerStatus {
  configured: boolean;
  /** Il manque la clé intervals.icu, ou la phrase secrète de la sauvegarde, côté Netlify. */
  missing?: string[];
  fetchedAt?: string | null;
  missingFunction?: boolean;
}

export async function intervalsStatus(): Promise<IntervalsServerStatus> {
  try {
    return await call<IntervalsServerStatus>('status', null);
  } catch (e) {
    if (e instanceof IntervalsError && e.code === 'no_function') return { configured: false, missingFunction: true };
    throw e;
  }
}

async function passphrase(d: AsceseDB): Promise<string> {
  const c = await d.cloud.get('cloud');
  if (!c?.passphrase) throw new IntervalsError('Active d’abord la sauvegarde en ligne (Paramètres → Sauvegarde) : sa phrase secrète protège aussi tes activités.', 'no_passphrase');
  return c.passphrase;
}

/**
 * Récupère et intègre les activités.
 * - sans option : le dernier relevé du serveur (celui de 14 h ou 23 h), intégré seulement s'il est nouveau ;
 * - `refresh: 'recent'` : relit intervals.icu tout de suite (3 dernières semaines) ;
 * - `refresh: 'history'` : relit tout depuis 8 semaines avant le début du plan.
 */
export async function syncIntervals(opts: { refresh?: 'recent' | 'history' } = {}, d: AsceseDB = db): Promise<IntervalsReport | null> {
  const integ = await d.intervals.get('intervals');
  if (!integ?.enabled) throw new IntervalsError('La récupération intervals.icu n’est pas activée.', 'disabled');
  const pass = await passphrase(d);
  const snap = opts.refresh ? await call<IcuSnapshot>('refresh', pass, { history: opts.refresh === 'history' }) : await call<IcuSnapshot>('latest', pass);
  if (!opts.refresh && integ.lastFetchedAt === snap.fetchedAt) {
    await d.intervals.update('intervals', { lastSyncAt: Date.now() });
    return null;
  }
  const report = await importIntervalsSnapshot(snap, d);
  await d.intervals.update('intervals', { lastSyncAt: Date.now(), lastFetchedAt: snap.fetchedAt, lastReport: report });
  return report;
}

/** Première activation : sauvegarde en ligne d'abord (filet de sécurité), puis tout l'historique. */
export async function enableIntervals(d: AsceseDB = db): Promise<IntervalsReport | null> {
  await passphrase(d);
  await backupNow({ force: true }, d).catch(() => false);
  const prev = await d.intervals.get('intervals');
  await d.intervals.put({ ...(prev ?? {}), id: 'intervals', enabled: true, connectedAt: prev?.connectedAt ?? Date.now() });
  return syncIntervals({ refresh: 'history' }, d);
}

export function shouldAutoSync(s: IntervalsIntegration | undefined, now = Date.now()): boolean {
  return !!s?.enabled && (!s.lastSyncAt || now - s.lastSyncAt > AUTO_SYNC_MIN * 60_000);
}

const sameDiscipline = (a: Pick<Activity, 'sport'>, b: Pick<Activity, 'sport'>) => a.sport === b.sport;
/** Deux activités qui démarrent à moins de 30 min d'écart (une saisie manuelle n'a pas d'heure). */
const startsClose = (a: Pick<Activity, 'start'>, b: Pick<Activity, 'start'>) =>
  !!a.start && !!b.start && Math.abs(Date.parse(a.start) - Date.parse(b.start)) < 30 * 60_000;

/** Cœur de l'intégration (testable sans réseau). */
export async function importIntervalsSnapshot(snap: IcuSnapshot, d: AsceseDB = db): Promise<IntervalsReport> {
  const inRange = (date: LocalDate | null): date is LocalDate => !!date && date >= snap.oldest && date <= snap.newest;
  const list = snap.activities.filter((a) => inRange(icuLocalDate(a)));
  const { kept, dropped } = dedupe(list);
  const report: IntervalsReport = {
    at: Date.now(),
    fetchedAt: snap.fetchedAt,
    fetched: list.length,
    duplicates: dropped.length,
    imported: 0,
    updated: 0,
    removed: 0,
    linked: 0,
    replaced: 0,
    ignored: [],
  };

  // Activités voulues, après les règles 1 à 3.
  const wanted = new Map<string, Activity>();
  for (const k of kept) {
    const date = icuLocalDate(k)!;
    const c = classifyIcu(k);
    if (!hasDetails(k)) {
      report.ignored.push({ title: k.name ?? (k.origin === 'strava' ? 'Activité Strava' : 'Sans titre'), type: k.type ?? '?', date, reason: k.origin === 'strava' ? 'Strava ne transmet pas le détail à intervals.icu' : 'durée inconnue' });
      continue;
    }
    if (!c) {
      report.ignored.push({ title: k.name ?? '', type: k.type ?? '?', date, reason: 'discipline non reconnue' });
      continue;
    }
    const a = toActivity(k, c, '');
    wanted.set(a.externalId!, a);
  }

  await d.transaction('rw', d.activities, d.sessions, d.archive, async () => {
    const existing = (await d.activities.where('source').equals('intervals').toArray()).filter((a) => inRange(a.date));
    const byExt = new Map(existing.map((a) => [a.externalId!, a]));

    const unlink = async (a: Activity) => {
      if (!a.plannedSessionId) return;
      const others = await d.activities.where('plannedSessionId').equals(a.plannedSessionId).filter((x) => x.id !== a.id).count();
      const s = await d.sessions.get(a.plannedSessionId);
      if (s?.status === 'done' && others === 0) await d.sessions.put(undoDone(s));
    };

    // 1. Activités disparues (supprimées chez intervals.icu ou écartées comme doublon d'une activité Rouvy).
    for (const e of existing) {
      if (wanted.has(e.externalId!)) continue;
      await d.activities.delete(e.id);
      await unlink(e);
      report.removed++;
      // Les saisies qu'elle remplaçait passent à l'activité qui prend sa place (même jour, même discipline), sinon reviennent.
      const heir = [...wanted.values()].find((w) => w.date === e.date && sameDiscipline(w, e));
      for (const ar of await d.archive.where('replacedBy').equals(e.externalId!).toArray()) {
        if (heir) await d.archive.put({ ...ar, replacedBy: heir.externalId! });
        else await restoreArchived(ar.id, d);
      }
    }

    // 2. Activités voulues : mise à jour, ou création qui remplace la saisie manuelle correspondante.
    const ordered = [...wanted.values()].sort((a, b) => (a.start ?? a.date).localeCompare(b.start ?? b.date));
    for (const w of ordered) {
      const ex = byExt.get(w.externalId!);
      let act: Activity;
      if (ex) {
        const unchanged = ex.date === w.date && ex.sport === w.sport;
        // Mes saisies restent : effort perçu, notes, débrief, et les mesures entrées à la main si intervals.icu n'en a pas.
        const kept = Object.fromEntries((ex.userKpis ?? []).filter((k) => !w[k] && ex[k]).map((k) => [k, ex[k]]));
        act = { ...w, ...kept, id: ex.id, plannedSessionId: unchanged ? ex.plannedSessionId : undefined, rpe: ex.rpe ?? w.rpe, notes: ex.notes, reviewedAt: ex.reviewedAt, userKpis: ex.userKpis };
        await d.activities.put(act);
        report.updated++;
        if (unchanged) continue;
        await unlink(ex);
      } else {
        act = { ...w, id: newId() };
        // Saisie à remplacer : manuelle, ou importée directement de Strava avant intervals.icu (même jour, même discipline).
        const replaceable = (a: Activity) => (a.source === 'manual' || a.source === 'strava') && sameDiscipline(a, w);
        const manual = (await d.activities.where('date').equals(w.date).filter(replaceable).toArray()).sort(
          (x, y) =>
            Number(startsClose(y, w)) - Number(startsClose(x, w)) ||
            Number(y.environment === w.environment) - Number(x.environment === w.environment) ||
            Number(!!y.plannedSessionId) - Number(!!x.plannedSessionId),
        )[0];
        if (manual) {
          const s = manual.plannedSessionId ? await d.sessions.get(manual.plannedSessionId) : undefined;
          await d.archive.put({ id: manual.id, activity: manual, replacedBy: w.externalId!, sessionWasDone: s?.status === 'done', at: Date.now() });
          await d.activities.delete(manual.id);
          act = { ...act, rpe: act.rpe ?? manual.rpe, avgHr: act.avgHr ?? manual.avgHr, avgPower: act.avgPower ?? manual.avgPower, notes: manual.notes, plannedSessionId: s && s.status !== 'cancelled' ? s.id : undefined };
          report.replaced++;
        }
        await d.activities.add(act);
        report.imported++;
        (report.newIds ??= []).push(act.id);
      }

      // Rattachement au plan : même jour, même discipline (une séance déjà prise par un autre réalisé est laissée).
      if (act.plannedSessionId) {
        const s = await d.sessions.get(act.plannedSessionId);
        if (s && isPending(s)) await d.sessions.put({ ...markDone(s), confirmed: true });
        continue;
      }
      const day = await d.sessions.where('date').equals(act.date).toArray();
      const taken = new Set((await d.activities.where('date').equals(act.date).toArray()).map((a) => a.plannedSessionId).filter((x): x is string => !!x));
      const session = matchSession(act, day, taken);
      if (!session) continue;
      await d.activities.update(act.id, { plannedSessionId: session.id });
      if (isPending(session)) await d.sessions.put({ ...markDone(session), confirmed: true });
      report.linked++;
    }
  });
  return report;
}

/** Remet une saisie manuelle archivée (et la séance liée à « faite » si elle l'était). */
async function restoreArchived(id: string, d: AsceseDB): Promise<void> {
  const ar = await d.archive.get(id);
  if (!ar) return;
  await d.activities.put(ar.activity);
  const sid = ar.activity.plannedSessionId;
  if (sid) {
    const s = await d.sessions.get(sid);
    if (s && isPending(s) && ar.sessionWasDone !== false) await d.sessions.put(markDone(s));
  }
  await d.archive.delete(id);
}

/**
 * Désactive intervals.icu et remet le réalisé comme avant : les activités récupérées sont retirées,
 * les saisies manuelles remplacées reviennent.
 */
export async function revertIntervals(d: AsceseDB = db): Promise<{ removed: number; restored: number }> {
  let removed = 0;
  let restored = 0;
  await d.transaction('rw', d.activities, d.sessions, d.archive, d.intervals, async () => {
    const list = await d.activities.where('source').equals('intervals').toArray();
    for (const a of list) {
      await d.activities.delete(a.id);
      if (a.plannedSessionId) {
        const others = await d.activities.where('plannedSessionId').equals(a.plannedSessionId).count();
        const s = await d.sessions.get(a.plannedSessionId);
        if (s?.status === 'done' && others === 0) await d.sessions.put(undoDone(s));
      }
      removed++;
    }
    for (const ar of await d.archive.toArray()) {
      await restoreArchived(ar.id, d);
      restored++;
    }
    await d.intervals.delete('intervals');
  });
  return { removed, restored };
}

/**
 * Séances à débriefer après la notification « séance récupérée » : on intègre le dernier relevé,
 * puis on garde les nouvelles, ou à défaut les séances récupérées des 3 derniers jours pas encore regardées.
 */
export async function debriefAfterSync(today: LocalDate, d: AsceseDB = db): Promise<string[]> {
  const integ = await d.intervals.get('intervals');
  const r = integ?.enabled ? await syncIntervals({}, d).catch(() => null) : null;
  if (r?.newIds?.length) return r.newIds;
  const recent = await d.activities.where('date').between(addDays(today, -2), addDays(today, 1), true, false).toArray();
  return recent.filter((a) => a.source === 'intervals' && !a.reviewedAt).sort((a, b) => (b.start ?? b.date).localeCompare(a.start ?? a.date)).map((a) => a.id);
}
