import { describe, expect, it } from 'vitest';
import { authToken } from '../lib/auth.mjs';
import { parisClock, vapidJwt, vapidKeys } from '../lib/webpush.mjs';
import { handle } from '../functions/push.mjs';
import { run } from '../functions/push-weekly.mjs';
import { run as runSync } from '../functions/intervals-sync.mjs';
import { memoryStore } from './memory-store';

const PHRASE = 'une phrase secrète assez longue';
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: 'x', auth: 'y' } };
const env = { key: PHRASE, subject: 'https://ascese.test' };

async function call(store: ReturnType<typeof memoryStore>, action: string, body?: unknown, f?: typeof fetch, auth = true) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (auth) headers['x-ascese-auth'] = await authToken(PHRASE);
  const req = new Request(`https://ascese.test/api/push?action=${action}`, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
  return handle(req, env, store, f);
}

const b64 = (s: string) => Uint8Array.from(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));

describe('push web', () => {
  it('les clés VAPID sont créées une fois, gardées côté Netlify ; seule la clé publique sort', async () => {
    const store = memoryStore();
    const r1 = await (await call(store, 'key')).json();
    const r2 = await (await call(store, 'key')).json();
    expect(r1.publicKey).toBe(r2.publicKey);
    expect(b64(r1.publicKey)).toHaveLength(65);
    expect(JSON.stringify(r1)).not.toContain('"d"');
  });

  it('sans la phrase secrète : refusé', async () => {
    const store = memoryStore();
    expect((await call(store, 'key', undefined, undefined, false)).status).toBe(401);
    expect((await handle(new Request('https://ascese.test/api/push?action=key'), { key: undefined }, store)).status).toBe(503);
  });

  it('le jeton VAPID est un JWT ES256 vérifiable avec la clé publique', async () => {
    const keys = await vapidKeys(memoryStore());
    const jwt = await vapidJwt(keys, SUB.endpoint, 'https://ascese.test', Date.parse('2027-01-03T18:00:00Z'));
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: 'https://ascese.test' });
    const pub = await crypto.subtle.importKey('raw', b64(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64(s), new TextEncoder().encode(`${h}.${p}`))).toBe(true);
  });

  it('abonnement, essai (notification vide), désabonnement', async () => {
    const store = memoryStore();
    expect((await call(store, 'subscribe', { subscription: { endpoint: 'http://x' } })).status).toBe(400);
    expect((await call(store, 'subscribe', { subscription: SUB })).status).toBe(200);
    expect([...store.data.keys()].filter((k) => k.startsWith('sub/'))).toHaveLength(1);
    expect(store.data.get([...store.data.keys()].find((k) => k.startsWith('sub/'))!)!.value).not.toContain('p256dh');
    const sent: RequestInit[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      sent.push(init);
      return new Response(null, { status: 201 });
    }) as unknown as typeof fetch;
    expect((await call(store, 'test', { subscription: SUB }, f)).status).toBe(200);
    expect(sent[0].body).toBeUndefined();
    expect(String((sent[0].headers as Record<string, string>).Authorization)).toMatch(/^vapid t=.+, k=.+/);
    await call(store, 'unsubscribe', { subscription: SUB });
    expect([...store.data.keys()].filter((k) => k.startsWith('sub/'))).toHaveLength(0);
  });

  it('le dimanche à 19 h à Paris, une seule fois ; un abonnement expiré est oublié', async () => {
    const store = memoryStore();
    await call(store, 'subscribe', { subscription: SUB });
    await call(store, 'subscribe', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/old' } });
    const f = (async (u: string) => new Response(null, { status: u.endsWith('old') ? 410 : 201 })) as unknown as typeof fetch;
    // Hiver : 19 h à Paris = 18 h UTC.
    expect(await run(env, store, new Date('2027-01-03T17:00:00Z'), f)).toEqual({ skipped: true });
    expect(await run(env, store, new Date('2027-01-02T18:00:00Z'), f)).toEqual({ skipped: true });
    expect(await run(env, store, new Date('2027-01-03T18:00:00Z'), f)).toEqual({ sent: 1, removed: 1 });
    expect(await run(env, store, new Date('2027-01-03T18:30:00Z'), f)).toMatchObject({ skipped: true });
    // Été : 19 h à Paris = 17 h UTC.
    expect(parisClock(new Date('2027-04-11T17:00:00Z'))).toEqual({ weekday: 7, hour: 19, date: '2027-04-11' });
  });

  it('après la récupération de 14 h ou 23 h : une notification « séance » seulement pour une séance nouvelle, si l’abonnement l’accepte', async () => {
    const push = memoryStore();
    const icu = memoryStore();
    await call(push, 'subscribe', { subscription: SUB });
    await call(push, 'subscribe', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/nope' }, sessions: false });
    let acts: Record<string, unknown>[] = [{ id: 'a1', start_date_local: '2026-12-15T07:00:00', type: 'Ride', moving_time: 3600 }];
    const sent: string[] = [];
    const f = (async (u: string) => {
      if (u.includes('intervals.icu')) return new Response(JSON.stringify(acts), { headers: { 'content-type': 'application/json' } });
      sent.push(u);
      return new Response(null, { status: 201 });
    }) as unknown as typeof fetch;
    const icuEnv = { icuKey: 'k', athlete: 'i1', key: PHRASE };
    const p = { store: push, env };
    // Premier relevé : tout serait nouveau, pas de notification.
    expect(await runSync(icuEnv, icu, new Date('2026-12-16T13:00:00Z'), f, p)).toMatchObject({ fresh: 0, notified: 0 });
    // Rien de neuf à 23 h.
    expect(await runSync(icuEnv, icu, new Date('2026-12-16T22:00:00Z'), f, p)).toMatchObject({ fresh: 0, notified: 0 });
    acts = [...acts, { id: 'a2', start_date_local: '2026-12-17T07:00:00', type: 'VirtualRide', moving_time: 3600 }];
    expect(await runSync(icuEnv, icu, new Date('2026-12-17T13:00:00Z'), f, p)).toMatchObject({ fresh: 1, notified: 1 });
    expect(sent).toEqual([SUB.endpoint]);
    // Le service worker lit seulement la nature de la notification, sans phrase secrète ni donnée d'entraînement.
    const last = await (await call(push, 'last', undefined, undefined, false)).json();
    expect(last).toEqual({ kind: 'session', at: '2026-12-17T13:00:00.000Z' });
  });
});
