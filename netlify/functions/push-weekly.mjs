// Rappel du dimanche à 19 h (heure de Paris) : bilan de la semaine et préparation de la suivante.
// Netlify planifie en UTC : la fonction tourne toutes les heures et n'agit que le dimanche à 19 h à Paris
// (heure d'été et d'hiver suivies toutes seules), une seule fois par dimanche.

import { parisClock, sendPush, vapidKeys } from '../lib/webpush.mjs';
import { pushEnv, pushStore } from './push.mjs';

export const WEEKLY = { weekday: 7, hour: 19 };

export async function run(env, store, now = new Date(), f = fetch) {
  const c = parisClock(now);
  if (c.weekday !== WEEKLY.weekday || c.hour !== WEEKLY.hour) return { skipped: true };
  const last = await store.get('weekly-last', { type: 'json' });
  if (last?.date === c.date) return { skipped: true, reason: 'déjà envoyé' };
  const { blobs } = await store.list({ prefix: 'sub/' });
  if (!blobs.length) return { sent: 0 };
  const keys = await vapidKeys(store);
  let sent = 0;
  let removed = 0;
  for (const b of blobs) {
    const sub = await store.get(b.key, { type: 'json' });
    if (!sub?.endpoint) continue;
    try {
      const status = await sendPush(keys, sub, { subject: env.subject, f });
      if (status === 404 || status === 410) {
        await store.delete(b.key);
        removed += 1;
      } else if (status >= 200 && status < 300) sent += 1;
    } catch {
      /* service injoignable : on réessaiera dimanche prochain */
    }
  }
  await store.setJSON('weekly-last', { date: c.date, sent });
  return { sent, removed };
}

// Netlify n'exécute les fonctions planifiées que sur le déploiement publié (production).
export default async (_req, context) => {
  const r = await run(pushEnv(), pushStore(context));
  console.log('push hebdo', JSON.stringify(r));
};

export const config = { schedule: '0 * * * *' };
