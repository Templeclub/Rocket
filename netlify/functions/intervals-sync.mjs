// Récupération planifiée des activités intervals.icu, chaque jour à 14 h et 23 h (heure de Paris).
// Netlify planifie en UTC : la fonction tourne toutes les heures et n'agit qu'à 14 h et 23 h à Paris,
// ce qui suit tout seul le passage heure d'été / heure d'hiver.

// Quand une séance nouvelle arrive, une notification « séance récupérée » invite au débrief (si l'abonnement l'accepte).

import { envFromProcess, icuStore, parisHour, refresh, SYNC_HOURS } from './intervals.mjs';
import { notifyAll, pushEnv, pushStore } from './push.mjs';

const KEY = 'snapshot';

export async function run(env, store, now = new Date(), f = fetch, push = null) {
  if (!SYNC_HOURS.includes(parisHour(now))) return { skipped: true };
  if (!env.icuKey) return { skipped: true, reason: 'INTERVALS_API_KEY manquante' };
  const prev = await store.get(KEY, { type: 'json' });
  const snap = await refresh(env, store, { now, f });
  // Sans relevé précédent (premier passage), tout serait « nouveau » : pas de notification.
  const known = new Set((prev?.activities ?? []).map((a) => String(a.id)));
  const fresh = prev ? snap.activities.filter((a) => !known.has(String(a.id))).length : 0;
  let notified = 0;
  if (fresh && push) notified = (await notifyAll(push.store, push.env, { kind: 'session', accept: (s) => s.sessions !== false, ttl: 6 * 3600, now, f })).sent;
  return { fetchedAt: snap.fetchedAt, count: snap.activities.length, fresh, notified };
}

export default async (_req, context) => {
  const r = await run(envFromProcess(), icuStore(), new Date(), fetch, { store: pushStore(context), env: pushEnv() });
  console.log('intervals.icu', JSON.stringify(r));
};

export const config = { schedule: '0 * * * *' };
