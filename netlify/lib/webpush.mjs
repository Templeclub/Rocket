// Push web sans contenu (RFC 8030 + VAPID, RFC 8292), sans dépendance : WebCrypto seulement.
// Aucune donnée de santé ne passe par le service de notification : le message est vide,
// le téléphone compose lui-même le texte à partir de sa base locale (public/push-sw.js).
// Les clés VAPID sont créées par la fonction au premier besoin et rangées dans Netlify Blobs :
// la clé privée ne quitte jamais Netlify, rien n'est à saisir ni à mettre dans le dépôt.

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Clés VAPID : lues dans le magasin, sinon créées (P-256). */
export async function vapidKeys(store) {
  const saved = await store.get('vapid', { type: 'json' });
  if (saved?.publicKey && saved?.privateJwk) return saved;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = b64url(await crypto.subtle.exportKey('raw', pair.publicKey));
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const keys = { publicKey, privateJwk, createdAt: new Date().toISOString() };
  await store.setJSON('vapid', keys);
  return keys;
}

/** Jeton VAPID (JWT ES256) pour l'origine du service de notification. */
export async function vapidJwt(keys, endpoint, subject, now = Date.now()) {
  const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const head = enc({ typ: 'JWT', alg: 'ES256' });
  const body = enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject });
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
}

/** Envoie une notification vide. Renvoie le code HTTP (404 ou 410 : abonnement expiré). */
export async function sendPush(keys, sub, { subject, ttl = 24 * 3600, f = fetch, now } = {}) {
  const jwt = await vapidJwt(keys, sub.endpoint, subject, now);
  const res = await f(sub.endpoint, {
    method: 'POST',
    headers: { TTL: String(ttl), Urgency: 'normal', Authorization: `vapid t=${jwt}, k=${keys.publicKey}`, 'Content-Length': '0' },
  });
  return res.status;
}

/** Jour (1 = lundi … 7 = dimanche), heure et date à Paris. */
export function parisClock(now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday) + 1;
  return { weekday, hour: Number(parts.hour), date: `${parts.year}-${parts.month}-${parts.day}` };
}
