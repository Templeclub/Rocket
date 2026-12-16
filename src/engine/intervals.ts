// intervals.icu → activités réalisées. Module pur : origine, dédoublonnage Rouvy / Suunto, conversion.
//
// intervals.icu reçoit mes activités de la Suunto et de Rouvy : une séance de home-trainer peut donc arriver deux fois
// (Rouvy pour la puissance, la montre pour le cœur). Règles (dans l'ordre) :
//  1. une activité Rouvy qui recouvre (date et heure) une activité Suunto : seule l'activité Rouvy est gardée,
//     complétée par les mesures de la montre qui lui manquent (fréquence cardiaque, dénivelé…) ;
//  2. une activité Rouvy seule est gardée ;
//  3. une activité Suunto seule est gardée ;
//  (4. une saisie manuelle dans Ascèse sans activité correspondante reste : voir src/db/intervals.ts.)
// Les autres sources (téléversement, autre appli) passent après la Suunto. Strava ne transmet pas ses activités à
// l'API d'intervals.icu (résumé sans durée) : une activité Strava ne compte qu'en dernier recours, si elle est complète.

import { CONFIG } from './config';
import { addDays } from './dates';
import { classify, type Classification } from './strava';
import type { Activity, ActivityOrigin, LocalDate } from './types';

/** Champs utiles d'une activité de l'API intervals.icu (GET /api/v1/athlete/{id}/activities). */
export interface IcuActivity {
  id: string | number;
  /** Heure locale, sans fuseau : « 2026-12-14T09:12:30 ». */
  start_date_local?: string;
  /** Heure UTC : « 2026-12-14T08:12:30Z ». */
  start_date?: string;
  type?: string;
  name?: string;
  moving_time?: number;
  elapsed_time?: number;
  distance?: number;
  total_elevation_gain?: number;
  average_heartrate?: number;
  /** Puissance moyenne calculée par intervals.icu à partir du fichier (Rouvy, capteur). */
  icu_average_watts?: number;
  average_watts?: number;
  /** Puissance marquée comme fausse dans intervals.icu. */
  icu_ignore_power?: boolean;
  trainer?: boolean;
  icu_rpe?: number;
  perceived_exertion?: number;
  /** Origine : SUUNTO, OAUTH_CLIENT (appli connectée, dont Rouvy), STRAVA, UPLOAD… */
  source?: string;
  /** Appli connectée qui a envoyé l'activité (« ROUVY »). */
  oauth_client_name?: string;
  device_name?: string;
  /** Présent quand intervals.icu ne peut pas transmettre le détail (activités venues de Strava). */
  _note?: string;
}

/** Premier jour récupéré : 8 semaines avant le début du plan (pour le rythme réel). */
export const ICU_HISTORY_FROM: LocalDate = addDays(CONFIG.planStart, -56);
/** Fenêtre relue à chaque récupération planifiée (les activités modifiées ou supprimées récemment). */
export const ICU_RECENT_DAYS = 21;
/** Marge quand une activité n'a pas de durée connue (minutes de part et d'autre du départ). */
const POINT_MARGIN_MS = 10 * 60_000;

/** Rouvy arrive comme appli connectée (OAUTH_CLIENT) : on le reconnaît à son nom, celui de l'appareil ou du titre. */
const isRouvy = (a: Pick<IcuActivity, 'source' | 'oauth_client_name' | 'device_name' | 'name'>) =>
  [a.source, a.oauth_client_name, a.device_name].some((x) => /rouvy/i.test(x ?? '')) || /^rouvy\b/i.test(a.name ?? '');

export function originOf(a: Pick<IcuActivity, 'source' | 'oauth_client_name' | 'device_name' | 'name'>): ActivityOrigin {
  if (isRouvy(a)) return 'rouvy';
  const s = (a.source ?? '').toUpperCase();
  if (s.includes('SUUNTO')) return 'suunto';
  if (s.includes('STRAVA')) return 'strava';
  return 'other';
}

/** Priorité en cas de recouvrement : Rouvy, puis Suunto, puis le reste, Strava en dernier. */
const RANK: Record<ActivityOrigin, number> = { rouvy: 0, suunto: 1, other: 2, strava: 3 };

export function durationOf(a: IcuActivity): number {
  return Math.round(a.moving_time || a.elapsed_time || 0);
}

/** Une activité dont on connaît la discipline et la durée (une activité Strava n'arrive qu'en résumé). */
export function hasDetails(a: IcuActivity): boolean {
  return durationOf(a) > 0 && Boolean(a.type || a.name);
}

export function icuLocalDate(a: IcuActivity): LocalDate | null {
  const s = a.start_date_local ?? a.start_date;
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

/** Plage horaire de l'activité, en ms, à l'heure locale (toutes les activités sont comparées dans le même repère). */
export function spanOf(a: IcuActivity): [number, number] | null {
  const s = a.start_date_local ?? a.start_date;
  if (!s) return null;
  const start = Date.parse(`${s.slice(0, 19)}Z`);
  if (Number.isNaN(start)) return null;
  const len = (a.elapsed_time || a.moving_time || 0) * 1000;
  return len > 0 ? [start, start + len] : [start - POINT_MARGIN_MS, start + POINT_MARGIN_MS];
}

export function overlaps(a: IcuActivity, b: IcuActivity): boolean {
  const x = spanOf(a);
  const y = spanOf(b);
  return !!x && !!y && x[0] < y[1] && y[0] < x[1];
}

export interface KeptActivity extends IcuActivity {
  origin: ActivityOrigin;
  /** Activité écartée dont on a repris les mesures manquantes (cœur de la montre sur une séance Rouvy). */
  filledFrom?: string;
}

export interface Dedupe {
  kept: KeptActivity[];
  /** Activités écartées, avec celle qui les remplace. */
  dropped: { activity: IcuActivity; by: string }[];
}

const MEASURES = ['distance', 'total_elevation_gain', 'average_heartrate', 'icu_average_watts', 'average_watts', 'icu_rpe', 'perceived_exertion'] as const;

/** Applique les règles 1 à 3 : groupes d'activités qui se recouvrent, Rouvy prioritaire, puis Suunto. */
export function dedupe(list: IcuActivity[]): Dedupe {
  const items = list.filter((a) => spanOf(a)).sort((a, b) => spanOf(a)![0] - spanOf(b)![0]);
  const groups: IcuActivity[][] = [];
  for (const a of items) {
    const g = groups.find((grp) => grp.some((b) => overlaps(a, b)));
    if (g) g.push(a);
    else groups.push([a]);
  }
  const out: Dedupe = { kept: [], dropped: [] };
  for (const g of groups) {
    // Une activité complète passe avant un résumé ; puis Rouvy, Suunto, le reste, Strava ; puis la plus longue.
    const candidates = [...g].sort(
      (a, b) => Number(hasDetails(b)) - Number(hasDetails(a)) || RANK[originOf(a)] - RANK[originOf(b)] || durationOf(b) - durationOf(a),
    );
    const kept: IcuActivity[] = [];
    for (const c of candidates) if (!kept.some((k) => overlaps(k, c))) kept.push(c);
    for (const k of kept) {
      const m: KeptActivity = { ...k, origin: originOf(k) };
      // Mesures manquantes reprises de l'activité écartée qui la recouvre (ex. fréquence cardiaque de la Suunto).
      const twin = g.filter((x) => !kept.includes(x) && hasDetails(x) && overlaps(x, k)).sort((a, b) => durationOf(b) - durationOf(a))[0];
      if (twin) {
        const missing = MEASURES.filter((f) => !k[f] && twin[f]);
        for (const f of missing) Object.assign(m, { [f]: twin[f] });
        if (missing.length) m.filledFrom = String(twin.id);
      }
      out.kept.push(m);
    }
    for (const a of g) if (!kept.includes(a)) out.dropped.push({ activity: a, by: String(kept.find((k) => overlaps(k, a))?.id ?? kept[0].id) });
  }
  return out;
}

export function classifyIcu(a: IcuActivity): Classification | null {
  return classify({ name: a.name ?? '', sport_type: a.type, trainer: a.trainer });
}

const rpeOf = (a: IcuActivity) => {
  const r = a.icu_rpe ?? a.perceived_exertion;
  return r && r >= 1 && r <= 10 ? Math.round(r) : undefined;
};

export function toActivity(a: KeptActivity, c: Classification, id: string): Activity {
  const watts = a.icu_ignore_power ? undefined : a.icu_average_watts || a.average_watts;
  return {
    id,
    source: 'intervals',
    origin: a.origin,
    sport: c.sport,
    environment: c.environment,
    date: icuLocalDate(a)!,
    start: a.start_date ?? a.start_date_local,
    durationSec: durationOf(a),
    distanceM: a.distance ? Math.round(a.distance) : undefined,
    elevationM: a.total_elevation_gain ? Math.round(a.total_elevation_gain) : undefined,
    avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : undefined,
    avgPower: watts && watts > 0 ? Math.round(watts) : undefined,
    rpe: rpeOf(a),
    externalId: `icu:${a.id}`,
    title: a.name,
  };
}

export const ORIGIN_LABEL: Record<ActivityOrigin, string> = { rouvy: 'Rouvy', suunto: 'Suunto', strava: 'Strava', other: 'intervals.icu' };

