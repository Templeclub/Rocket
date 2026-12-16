// Récupération planifiée des activités intervals.icu, chaque jour à 14 h et 23 h (heure de Paris).
// Netlify planifie en UTC : la fonction tourne toutes les heures et n'agit qu'à 14 h et 23 h à Paris,
// ce qui suit tout seul le passage heure d'été / heure d'hiver.

import { envFromProcess, icuStore, parisHour, refresh, SYNC_HOURS } from './intervals.mjs';

export async function run(env, store, now = new Date(), f = fetch) {
  if (!SYNC_HOURS.includes(parisHour(now))) return { skipped: true };
  if (!env.icuKey) return { skipped: true, reason: 'INTERVALS_API_KEY manquante' };
  const snap = await refresh(env, store, { now, f });
  return { fetchedAt: snap.fetchedAt, count: snap.activities.length };
}

export default async () => {
  const r = await run(envFromProcess(), icuStore());
  console.log('intervals.icu', JSON.stringify(r));
};

export const config = { schedule: '0 * * * *' };
