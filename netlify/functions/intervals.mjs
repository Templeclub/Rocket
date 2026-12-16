// Relais intervals.icu (fonction Netlify) : lit mes activités (Suunto et Rouvy) et garde un relevé dans Netlify Blobs.
// Le relevé est rafraîchi chaque jour à 14 h et 23 h (fonction planifiée intervals-sync.mjs) et à la demande.
// Le téléphone le récupère et l'intègre au plan (src/db/intervals.ts).
//
// Variables d'environnement Netlify :
//  - INTERVALS_API_KEY : clé API intervals.icu (Settings → Developer Settings) ;
//  - INTERVALS_ATHLETE_ID : identifiant d'athlète (ex. i123456) ; « 0 » = l'athlète de la clé ;
//  - ASCESE_BACKUP_KEY : la phrase secrète de la sauvegarde en ligne, qui protège aussi l'accès à ce relevé.

import { getStore } from '@netlify/blobs';

const ICU = 'https://intervals.icu/api/v1';
/** Premier jour lu : 8 semaines avant le début du plan (CONFIG.planStart − 56 jours). */
export const HISTORY_FROM = '2026-09-14';
/** Fenêtre relue à chaque rafraîchissement (activités modifiées ou supprimées récemment). */
export const RECENT_DAYS = 21;
/** Heures (Europe/Paris) de la récupération planifiée. */
export const SYNC_HOURS = [14, 23];
const KEY = 'snapshot';

const FIELDS = [
  'id', 'start_date_local', 'start_date', 'type', 'name', 'moving_time', 'elapsed_time', 'distance', 'total_elevation_gain',
  'average_heartrate', 'icu_average_watts', 'average_watts', 'icu_ignore_power', 'trainer', 'icu_rpe', 'perceived_exertion', 'source', 'oauth_client_name', 'device_name', '_note',
];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function authToken(passphrase) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ascese-auth:${passphrase}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function same(a, b) {
  if (typeof a !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** Date du jour à Paris, décalée de n jours (AAAA-MM-JJ). */
export function parisDate(now, n = 0) {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

export function parisHour(now) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(now));
}

const slim = (a) => Object.fromEntries(FIELDS.filter((k) => a[k] !== undefined && a[k] !== null).map((k) => [k, a[k]]));

export async function fetchActivities(env, oldest, newest, f = fetch) {
  const athlete = encodeURIComponent(env.athlete || '0');
  const res = await f(`${ICU}/athlete/${athlete}/activities?oldest=${oldest}&newest=${newest}`, {
    headers: { authorization: `Basic ${btoa(`API_KEY:${env.icuKey}`)}`, accept: 'application/json' },
  });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('intervals.icu refuse la clé API (vérifie INTERVALS_API_KEY et INTERVALS_ATHLETE_ID).'), { code: 'icu_auth' });
  if (!res.ok) throw Object.assign(new Error(`intervals.icu a répondu ${res.status}.`), { code: 'icu_error' });
  const data = await res.json();
  if (!Array.isArray(data)) throw Object.assign(new Error('Réponse inattendue d’intervals.icu.'), { code: 'icu_error' });
  return data.map(slim);
}

/**
 * Relit intervals.icu et met à jour le relevé : la fenêtre relue remplace ce qu'elle couvre (suppressions comprises),
 * le reste du relevé est gardé. Sans relevé, ou avec `history`, tout est relu depuis HISTORY_FROM.
 */
export async function refresh(env, store, { history = false, now = new Date(), f = fetch } = {}) {
  const prev = history ? null : await store.get(KEY, { type: 'json' });
  const oldest = prev ? parisDate(now, -RECENT_DAYS) : HISTORY_FROM;
  const newest = parisDate(now, 1);
  const fresh = await fetchActivities(env, oldest, newest, f);
  const day = (a) => String(a.start_date_local ?? a.start_date ?? '').slice(0, 10);
  const keep = prev ? prev.activities.filter((a) => day(a) < oldest) : [];
  const snap = { fetchedAt: now.toISOString(), oldest: prev ? prev.oldest : HISTORY_FROM, newest, activities: [...keep, ...fresh] };
  await store.setJSON(KEY, snap);
  return snap;
}

export async function handle(req, env, store, opts = {}) {
  const url = new URL(req.url);
  const action = url.searchParams.get('action');
  const missing = [!env.icuKey && 'INTERVALS_API_KEY', !env.key && 'ASCESE_BACKUP_KEY'].filter(Boolean);
  if (action === 'status') {
    const snap = missing.length ? null : await store.get(KEY, { type: 'json' }).catch(() => null);
    return json({ configured: missing.length === 0, missing, fetchedAt: snap?.fetchedAt ?? null });
  }
  if (missing.length) return json({ error: 'not_configured', message: `À définir dans Netlify : ${missing.join(', ')}` }, 503);
  if (!same(req.headers.get('x-ascese-auth'), await authToken(env.key))) return json({ error: 'bad_passphrase' }, 401);
  try {
    if (action === 'latest') {
      const snap = await store.get(KEY, { type: 'json' });
      return json(snap ?? (await refresh(env, store, opts)));
    }
    if (action === 'refresh' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      return json(await refresh(env, store, { ...opts, history: body.history === true }));
    }
  } catch (e) {
    return json({ error: e.code ?? 'icu_error', message: e.message }, 502);
  }
  return json({ error: 'unknown_action' }, 400);
}

export const envFromProcess = () => ({ icuKey: process.env.INTERVALS_API_KEY, athlete: process.env.INTERVALS_ATHLETE_ID, key: process.env.ASCESE_BACKUP_KEY });
export const icuStore = () => getStore({ name: 'ascese-intervals', consistency: 'strong' });

export default (req) => handle(req, envFromProcess(), icuStore());

export const config = { path: '/api/intervals' };
