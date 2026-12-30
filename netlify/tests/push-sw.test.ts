import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';

/** Exécute public/push-sw.js comme le service worker, avec une base IndexedDB de test. */
function loadSw(indexedDB: IDBFactory) {
  const self: Record<string, unknown> = { addEventListener: () => {} };
  runInNewContext(readFileSync(new URL('../../public/push-sw.js', import.meta.url), 'utf8'), { self, indexedDB, Intl, Date, Promise, URL, String, Math, Number, AbortController, setTimeout, clearTimeout });
  return self.asceseWeeklyText as (now?: Date) => Promise<{ title: string; body: string }>;
}
type Notif = { title: string; body: string; url: string; kind: string };
function loadNotification(indexedDB: IDBFactory) {
  const self: Record<string, unknown> = { addEventListener: () => {} };
  runInNewContext(readFileSync(new URL('../../public/push-sw.js', import.meta.url), 'utf8'), { self, indexedDB, Intl, Date, Promise, URL, String, Math, Number, AbortController, setTimeout, clearTimeout });
  return self.asceseNotification as (now: Date, f: unknown) => Promise<Notif>;
}

async function seed(idb: IDBFactory, weeks: unknown[], activities: unknown[]) {
  await new Promise<void>((ok) => {
    const r = idb.open('desertusplan', 50);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('weeks', { keyPath: 'weekStart' });
      r.result.createObjectStore('activities', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      const tx = r.result.transaction(['weeks', 'activities'], 'readwrite');
      weeks.forEach((w) => tx.objectStore('weeks').put(w));
      activities.forEach((a) => tx.objectStore('activities').put(a));
      tx.oncomplete = () => (r.result.close(), ok());
    };
  });
}

const SUNDAY_19H = new Date('2026-12-13T18:00:00Z');

describe('texte de la notification du dimanche (écrit par le téléphone)', () => {
  it('endurance face à l’objectif du programme, vélo au global, semaine suivante', async () => {
    const idb = new IDBFactory();
    await seed(
      idb,
      [
        { weekStart: '2026-12-07', phase: 'base', targetHours: 4 },
        { weekStart: '2026-12-14', phase: 'base', targetHours: 4.5 },
      ],
      [
        { id: 'a', date: '2026-12-08', sport: 'gravel', environment: 'indoor', durationSec: 65 * 60 },
        { id: 'b', date: '2026-12-12', sport: 'gravel', environment: 'outdoor', durationSec: 140 * 60 },
        { id: 'c', date: '2026-12-10', sport: 'football', durationSec: 90 * 60 },
        { id: 'd', date: '2026-12-11', sport: 'run', durationSec: 30 * 60 },
        { id: 'old', date: '2026-12-06', sport: 'run', durationSec: 60 * 60 },
      ],
    );
    expect(await loadSw(idb)(SUNDAY_19H)).toEqual({
      title: 'Bilan de la semaine · Base',
      body: '3h55 d’endurance sur 4h00 (98 %), dont 3h25 de vélo. Planifie ta semaine du 14 déc. : 4h30 prévues.',
    });
  });

  it('sans base : un rappel simple, sans créer de base vide', async () => {
    const idb = new IDBFactory();
    expect(await loadSw(idb)(SUNDAY_19H)).toEqual({ title: 'Bilan de la semaine', body: 'Fais le bilan et planifie ta semaine.' });
    expect((await idb.databases()).map((d) => d.name)).not.toContain('desertusplan');
  });

  it('bilan ou séance récupérée : la nature vient du serveur, sinon de l’heure', async () => {
    const idb = new IDBFactory();
    const notif = loadNotification(idb);
    const last = (kind: string, at: string) => async () => new Response(JSON.stringify({ kind, at }));
    const offline = async () => {
      throw new Error('hors ligne');
    };
    const tue14h = new Date('2026-12-15T13:00:00Z');
    expect(await notif(tue14h, last('session', '2026-12-15T13:00:00Z'))).toMatchObject({ title: 'Séance récupérée', url: '/?debrief=1', kind: 'session' });
    expect(await notif(SUNDAY_19H, last('weekly', '2026-12-13T18:00:00Z'))).toMatchObject({ title: 'Bilan de la semaine', url: '/?bilan=1' });
    // Une indication trop ancienne ou absente : le dimanche soir c'est le bilan, sinon une séance.
    expect(await notif(SUNDAY_19H, offline)).toMatchObject({ kind: 'weekly' });
    expect(await notif(tue14h, last('weekly', '2026-12-13T18:00:00Z'))).toMatchObject({ kind: 'session' });
  });
});
