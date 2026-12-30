import { useEffect } from 'react';
import { db } from '../db/db';
import { shouldAutoSync, syncIntervals } from '../db/intervals';
import { useToast } from './components/Toast';
import { useNav } from './hooks';

/** À l'ouverture, au retour dans l'appli et toutes les 15 min tant qu'elle est ouverte : récupère le dernier relevé intervals.icu. */
export function IntervalsAutoSync() {
  const toast = useToast();
  const nav = useNav();
  useEffect(() => {
    let running = false;
    const run = async () => {
      if (running || !navigator.onLine || document.visibilityState !== 'visible') return;
      const s = await db.intervals.get('intervals');
      if (!shouldAutoSync(s)) return;
      running = true;
      try {
        const r = await syncIntervals();
        if (r && r.imported > 0) {
          const ids = r.newIds ?? [];
          toast(`${r.imported} séance${r.imported > 1 ? 's' : ''} récupérée${r.imported > 1 ? 's' : ''}, ${r.linked} au plan`, ...(ids.length ? [{ label: 'Débrief', run: () => nav.open({ kind: 'debrief', ids }) }] : []));
        }
      } catch (e) {
        await db.intervals.update('intervals', {
          lastSyncAt: Date.now(),
          lastReport: { at: Date.now(), fetched: 0, duplicates: 0, imported: 0, updated: 0, removed: 0, linked: 0, replaced: 0, ignored: [], error: (e as Error).message },
        });
      } finally {
        running = false;
      }
    };
    run();
    const timer = window.setInterval(run, 15 * 60_000);
    document.addEventListener('visibilitychange', run);
    window.addEventListener('online', run);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('online', run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
