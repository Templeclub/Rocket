import { describe, expect, it } from 'vitest';
// @ts-expect-error module JavaScript de la fonction Netlify
import { authToken, handle, parisHour, refresh } from '../functions/intervals.mjs';
// @ts-expect-error module JavaScript de la fonction Netlify
import { run } from '../functions/intervals-sync.mjs';

function memStore() {
  const m = new Map<string, unknown>();
  return {
    m,
    async setJSON(k: string, v: unknown) {
      m.set(k, JSON.parse(JSON.stringify(v)));
    },
    async get(k: string) {
      return m.get(k) ?? null;
    },
  };
}

const KEY = 'une phrase secrète assez longue';
const env = { icuKey: 'cle-icu', athlete: 'i42', key: KEY };

/** Faux intervals.icu : renvoie les activités demandées et garde les URL appelées. */
function fakeIcu(activities: Record<string, unknown>[], status = 200) {
  const calls: { url: string; auth: string | null }[] = [];
  const f = async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get('authorization') });
    const u = new URL(url);
    const [o, n] = [u.searchParams.get('oldest')!, u.searchParams.get('newest')!];
    const list = activities.filter((a) => String(a.start_date_local).slice(0, 10) >= o && String(a.start_date_local).slice(0, 10) <= n);
    return new Response(JSON.stringify(list), { status, headers: { 'content-type': 'application/json' } });
  };
  return { f, calls };
}

const req = async (action: string, init: RequestInit = {}, pass = KEY) =>
  new Request(`https://ascese.netlify.app/api/intervals?action=${action}`, { ...init, headers: { ...(init.headers ?? {}), 'x-ascese-auth': await authToken(pass) } });

describe('fonction intervals.icu', () => {
  it('indique ce qu’il manque dans Netlify', async () => {
    const res = await handle(new Request('https://x/api/intervals?action=status'), { key: KEY }, memStore());
    expect(await res.json()).toMatchObject({ configured: false, missing: ['INTERVALS_API_KEY'] });
  });

  it('refuse une mauvaise phrase secrète', async () => {
    const res = await handle(await req('latest', {}, 'autre'), env, memStore());
    expect(res.status).toBe(401);
  });

  it('premier relevé : tout l’historique, avec la clé en Basic API_KEY, champs inutiles retirés', async () => {
    const { f, calls } = fakeIcu([{ id: 'a', start_date_local: '2026-10-01T09:00:00', source: 'SUUNTO', type: 'Ride', moving_time: 60, icu_zone_times: [1, 2] }]);
    const store = memStore();
    const res = await handle(await req('latest'), env, store, { f, now: new Date('2026-12-16T13:00:00Z') });
    const snap = await res.json();
    expect(calls[0].url).toBe('https://intervals.icu/api/v1/athlete/i42/activities?oldest=2026-09-14&newest=2026-12-17');
    expect(calls[0].auth).toBe(`Basic ${btoa('API_KEY:cle-icu')}`);
    expect(snap).toMatchObject({ oldest: '2026-09-14', newest: '2026-12-17', activities: [{ id: 'a', source: 'SUUNTO' }] });
    expect(snap.activities[0].icu_zone_times).toBeUndefined();
  });

  it('rafraîchissement : relit les 21 derniers jours, garde le plus ancien, oublie ce qui a été supprimé', async () => {
    const store = memStore();
    const old = { id: 'old', start_date_local: '2026-10-01T09:00:00' };
    const gone = { id: 'gone', start_date_local: '2026-12-10T09:00:00' };
    await refresh(env, store, { now: new Date('2026-12-12T13:00:00Z'), f: fakeIcu([old, gone]).f });
    const { f, calls } = fakeIcu([old, { id: 'new', start_date_local: '2026-12-16T08:00:00' }]);
    const snap = await refresh(env, store, { now: new Date('2026-12-16T22:00:00Z'), f });
    expect(calls[0].url).toContain('oldest=2026-11-25&newest=2026-12-17');
    expect(snap.activities.map((a: { id: string }) => a.id)).toEqual(['old', 'new']);
    expect(snap.oldest).toBe('2026-09-14');
  });

  it('clé refusée par intervals.icu : erreur claire', async () => {
    const res = await handle(await req('refresh', { method: 'POST', body: '{}' }), env, memStore(), { f: fakeIcu([], 401).f });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: 'icu_auth' });
  });
});

describe('récupération planifiée à 14 h et 23 h (heure de Paris)', () => {
  it('suit l’heure d’hiver et l’heure d’été', () => {
    expect(parisHour(new Date('2026-12-16T13:00:00Z'))).toBe(14);
    expect(parisHour(new Date('2026-12-16T22:00:00Z'))).toBe(23);
    expect(parisHour(new Date('2027-04-05T12:00:00Z'))).toBe(14);
    expect(parisHour(new Date('2027-04-05T21:00:00Z'))).toBe(23);
  });

  it('n’appelle intervals.icu qu’à ces heures-là', async () => {
    const store = memStore();
    const { f, calls } = fakeIcu([]);
    expect(await run(env, store, new Date('2026-12-16T12:00:00Z'), f)).toEqual({ skipped: true });
    expect(calls).toHaveLength(0);
    expect(await run(env, store, new Date('2026-12-16T13:00:00Z'), f)).toMatchObject({ count: 0 });
    await run(env, store, new Date('2026-12-16T22:00:00Z'), f);
    expect(calls).toHaveLength(2);
  });
});
