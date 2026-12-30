// Accès aux fonctions : en-tête « x-ascese-auth » = SHA-256 de « ascese-auth:<phrase secrète> » (comme la sauvegarde).
// Variable Netlify ASCESE_BACKUP_KEY : la phrase secrète, ou directement ce jeton (64 caractères hexadécimaux).
// Rangé hors de netlify/functions : Netlify ne le déploie pas comme une fonction, il est inclus par celles qui l'importent.

export const AUTH_HEADER = 'x-ascese-auth';

export async function authToken(passphrase) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ascese-auth:${passphrase}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Jeton attendu, d'après la variable Netlify (jeton ou phrase). */
export async function expectedToken(key) {
  const k = String(key ?? '').trim();
  return /^[0-9a-f]{64}$/i.test(k) ? k.toLowerCase() : authToken(k);
}

/** Comparaison à temps constant. */
export function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function authorized(req, key) {
  return same(req.headers.get(AUTH_HEADER), await expectedToken(key));
}

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Magasin Netlify Blobs selon le contexte : un aperçu de branche n'écrit jamais dans celui de la production. */
export function storeName(base, context) {
  const c = context?.deploy?.context;
  return !c || c === 'production' ? base : `${base}-${String(c).replace(/[^a-z0-9-]/gi, '')}`;
}
