// Notifications push web (rappel du dimanche) : clé publique, abonnement, désabonnement, essai.
// Même accès que la sauvegarde en ligne (en-tête x-ascese-auth, variable ASCESE_BACKUP_KEY).
// Un abonnement n'est qu'une adresse de notification du téléphone : aucune donnée d'entraînement.

import { getStore } from '@netlify/blobs';
import { authorized, json, storeName } from '../lib/auth.mjs';
import { sendPush, vapidKeys } from '../lib/webpush.mjs';

const SUB = 'sub/';

async function subKey(endpoint) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return SUB + [...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function validSub(s) {
  try {
    return s && typeof s.endpoint === 'string' && new URL(s.endpoint).protocol === 'https:' && s.endpoint.length < 2000;
  } catch {
    return false;
  }
}

/** Nature de la dernière notification envoyée, lue par le service worker pour choisir son texte (aucune donnée d'entraînement). */
export const LAST_KEY = 'last';

/**
 * Envoie une notification vide à chaque abonnement (filtré au besoin) et retient sa nature.
 * Les abonnements expirés (404, 410) sont supprimés.
 */
export async function notifyAll(store, env, { kind, accept = () => true, ttl, now = new Date(), f = fetch }) {
  const { blobs } = await store.list({ prefix: 'sub/' });
  const subs = [];
  for (const b of blobs) {
    const sub = await store.get(b.key, { type: 'json' });
    if (sub?.endpoint && accept(sub)) subs.push([b.key, sub]);
  }
  if (!subs.length) return { sent: 0, removed: 0 };
  await store.setJSON(LAST_KEY, { kind, at: now.toISOString() });
  const keys = await vapidKeys(store);
  let sent = 0;
  let removed = 0;
  for (const [key, sub] of subs) {
    try {
      const status = await sendPush(keys, sub, { subject: env.subject, ttl, f });
      if (status === 404 || status === 410) {
        await store.delete(key);
        removed += 1;
      } else if (status >= 200 && status < 300) sent += 1;
    } catch {
      /* service injoignable : on réessaiera à la prochaine occasion */
    }
  }
  return { sent, removed };
}

export async function handle(req, env, store, f = fetch) {
  const url = new URL(req.url);
  const action = url.searchParams.get('action');
  // Public : seulement « bilan » ou « séance » et l'heure, pour que le service worker choisisse son texte.
  if (action === 'last' && req.method === 'GET') return json((await store.get(LAST_KEY, { type: 'json' })) ?? {});
  if (!env.key) return json({ error: 'not_configured' }, 503);
  if (!(await authorized(req, env.key))) return json({ error: 'bad_passphrase' }, 401);

  if (action === 'key') return json({ publicKey: (await vapidKeys(store)).publicKey });

  if (req.method !== 'POST') return json({ error: 'unknown_action' }, 400);
  let body = null;
  try {
    body = await req.json();
  } catch {
    /* corps illisible */
  }
  const sub = body?.subscription;
  if (!validSub(sub)) return json({ error: 'bad_subscription' }, 400);
  const key = await subKey(sub.endpoint);

  if (action === 'subscribe') {
    const prev = await store.get(key, { type: 'json' });
    await store.setJSON(key, { endpoint: sub.endpoint, createdAt: prev?.createdAt ?? new Date().toISOString(), sessions: body.sessions !== false });
    return json({ ok: true });
  }
  if (action === 'unsubscribe') {
    await store.delete(key);
    return json({ ok: true });
  }
  if (action === 'test') {
    await store.setJSON(LAST_KEY, { kind: 'weekly', at: new Date().toISOString() });
    const status = await sendPush(await vapidKeys(store), sub, { subject: env.subject, ttl: 600, f });
    if (status === 404 || status === 410) await store.delete(key);
    return json({ ok: status >= 200 && status < 300, status }, status >= 200 && status < 300 ? 200 : 502);
  }
  return json({ error: 'unknown_action' }, 400);
}

export const pushStore = (context) => getStore({ name: storeName('ascese-push', context), consistency: 'strong' });
export const pushEnv = () => ({ key: process.env.ASCESE_BACKUP_KEY, subject: process.env.URL || 'https://ascese.netlify.app' });

export default (req, context) => handle(req, pushEnv(), pushStore(context));

export const config = { path: '/api/push' };
