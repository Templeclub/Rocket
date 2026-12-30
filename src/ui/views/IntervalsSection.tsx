import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '../../db/db';
import { enableIntervals, intervalsStatus, revertIntervals, syncIntervals, type IntervalsServerStatus } from '../../db/intervals';
import { labelShort } from '../../engine/dates';
import { SPORT_TYPE_LABEL } from '../../engine/strava';
import { IconRefresh } from '../components/Icons';
import { useToast } from '../components/Toast';
import { useNav } from '../hooks';

const Code = ({ children }: { children: React.ReactNode }) => <code className="px-1.5 py-0.5 rounded bg-raised text-[13px] break-all">{children}</code>;
const when = (t?: number | string | null) => (t ? new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'jamais');

function Rules() {
  return (
    <section className="rounded-2xl bg-raised/60 p-3 space-y-1.5 text-sm">
      <h3 className="font-semibold">Comment les activités sont prises en compte</h3>
      <ol className="list-decimal pl-5 space-y-1 text-[13px] text-muted">
        <li>
          Une activité <b>Rouvy</b> qui recouvre (même jour, heures qui se chevauchent) une activité <b>Suunto</b> : seule l’activité Rouvy est gardée, avec le cœur
          de la montre s’il lui manque.
        </li>
        <li>Une activité Rouvy seule est gardée et remplace le réalisé saisi dans Ascèse ce jour-là pour la même discipline.</li>
        <li>Une activité Suunto seule est gardée et remplace aussi le réalisé saisi dans Ascèse.</li>
        <li>Un réalisé saisi dans Ascèse sans activité Rouvy ni Suunto correspondante est conservé.</li>
      </ol>
      <p className="text-[13px] text-muted">
        Les saisies remplacées ne sont pas perdues : leur effort perçu et leurs notes passent sur l’activité, et elles peuvent être rétablies en bas de cette page. La
        discipline se lit d’abord dans le <b>titre</b> (« Football », « Rouvy », « Natation »…), puis dans le type d’activité. Une activité valide la séance prévue le même
        jour dans la même discipline.
      </p>
    </section>
  );
}

export function IntervalsSection() {
  const toast = useToast();
  const nav = useNav();
  const integ = useLiveQuery(() => db.intervals.get('intervals'), []);
  const cloud = useLiveQuery(() => db.cloud.get('cloud'), []);
  const archived = useLiveQuery(() => db.archive.count(), []) ?? 0;
  const [status, setStatus] = useState<IntervalsServerStatus | { error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    intervalsStatus().then(setStatus, (e) => setStatus({ error: (e as Error).message }));
  }, []);

  const act = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (integ?.enabled) {
    const r = integ.lastReport;
    return (
      <div className="space-y-3">
        <section className="rounded-2xl bg-raised/60 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-ok" />
            <span className="font-semibold">Activée</span>
          </div>
          <p className="text-xs text-muted">
            intervals.icu est relu chaque jour à 14 h et 23 h ; l’appli récupère ce relevé à l’ouverture et quand tu y reviens. Dernier relevé : {when(integ.lastFetchedAt)}.
            Dernier passage du téléphone : {when(integ.lastSyncAt)}.
          </p>
          <div className="flex gap-2">
            <button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const x = await syncIntervals({ refresh: 'recent' });
                  if (x) toast(`${x.imported} nouvelle(s), ${x.updated} mise(s) à jour, ${x.linked} au plan`, ...(x.newIds?.length ? [{ label: 'Débrief', run: () => nav.open({ kind: 'debrief', ids: x.newIds! }) }] : []));
                })
              }
              className="flex-1 h-11 rounded-xl bg-sport font-medium flex items-center justify-center gap-2"
            >
              <IconRefresh className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} /> {busy ? 'Récupération…' : 'Récupérer maintenant'}
            </button>
            <button disabled={busy} onClick={() => act(() => syncIntervals({ refresh: 'history' }))} className="h-11 px-3 rounded-xl bg-raised text-sm">
              Tout relire
            </button>
          </div>
        </section>

        {r && (
          <section className="rounded-2xl bg-raised/60 p-3 space-y-2">
            <h3 className="font-semibold text-sm">Dernière intégration · {when(r.at)}</h3>
            {r.error && <p className="text-sm text-danger">{r.error}</p>}
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                ['lues', r.fetched],
                ['doublons écartés', r.duplicates],
                ['nouvelles', r.imported],
                ['saisies remplacées', r.replaced],
                ['au plan', r.linked],
                ['ignorées', r.ignored.length],
              ].map(([l, v]) => (
                <div key={l as string} className="rounded-xl bg-surface p-2">
                  <div className="font-display text-xl font-semibold tabular-nums">{v}</div>
                  <div className="text-[11px] text-muted leading-tight">{l}</div>
                </div>
              ))}
            </div>
            {r.ignored.length > 0 && (
              <details className="text-sm">
                <summary className="text-muted">Activités ignorées</summary>
                <ul className="mt-1 space-y-0.5">
                  {r.ignored.slice(0, 40).map((x, i) => (
                    <li key={i} className="text-[13px]">
                      <span className="text-muted">{labelShort(x.date)} ·</span> {x.title || 'Sans titre'}{' '}
                      <span className="text-muted">
                        ({SPORT_TYPE_LABEL[x.type] ?? x.type}
                        {x.reason ? ` · ${x.reason}` : ''})
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}

        <Rules />

        <section className="rounded-2xl bg-raised/60 p-3 space-y-2 text-sm">
          <h3 className="font-semibold">Revenir en arrière</h3>
          <p className="text-[13px] text-muted">
            {archived} saisie{archived > 1 ? 's' : ''} manuelle{archived > 1 ? 's' : ''} remplacée{archived > 1 ? 's' : ''} et gardée{archived > 1 ? 's' : ''} de côté. Désactiver
            retire les activités récupérées et rétablit ces saisies.
          </p>
          <button
            disabled={busy}
            onClick={() => {
              if (!window.confirm('Désactiver intervals.icu ? Les activités récupérées sont retirées et tes saisies manuelles remplacées reviennent.')) return;
              act(async () => {
                const x = await revertIntervals();
                toast(`${x.removed} activité(s) retirée(s), ${x.restored} saisie(s) rétablie(s)`);
              });
            }}
            className="text-danger"
          >
            Désactiver et rétablir mes saisies
          </button>
        </section>
      </div>
    );
  }

  const s = status && 'configured' in status ? status : null;
  const ready = !!s?.configured && !!cloud?.passphrase;
  return (
    <div className="space-y-3">
      <section className="rounded-2xl bg-raised/60 p-3 space-y-2 text-sm">
        <p>
          intervals.icu reçoit déjà tes activités de la <b>Suunto</b> et de <b>Rouvy</b>. Ascèse les y récupère chaque jour à <b>14 h</b> et <b>23 h</b> : elles cochent les
          séances faites et comptent dans le réalisé et le rythme réel.
        </p>
        <ol className="list-decimal pl-5 space-y-1.5 text-[13px]">
          <li>
            Sur intervals.icu : <b>Settings → Developer Settings</b>, note ta clé API et ton identifiant d’athlète (<Code>i…</Code>).
          </li>
          <li>
            Dans Netlify → <i>Site configuration</i> → <i>Environment variables</i> : <Code>INTERVALS_API_KEY</Code> (la clé) et <Code>INTERVALS_ATHLETE_ID</Code> (l’identifiant),
            puis redéploie.
          </li>
          <li>La sauvegarde en ligne doit être active : sa phrase secrète protège aussi l’accès à tes activités.</li>
        </ol>
        {status && 'error' in status && <p className="text-danger text-[13px]">{status.error}</p>}
        {s?.missingFunction && <p className="text-danger text-[13px]">La fonction intervals.icu n’est pas encore déployée sur Netlify.</p>}
        {s && !s.configured && !s.missingFunction && <p className="text-danger text-[13px]">À définir dans Netlify : {(s.missing ?? []).join(', ')}.</p>}
        {!cloud?.passphrase && <p className="text-danger text-[13px]">Sauvegarde en ligne non activée sur ce téléphone (Paramètres → Sauvegarde).</p>}
      </section>
      <Rules />
      <section className="rounded-2xl bg-raised/60 p-3 space-y-2 text-sm">
        <p className="text-[13px] text-muted">
          À l’activation, une sauvegarde en ligne de tes données est faite d’abord, puis tout l’historique depuis le {labelShort('2026-09-14')} est relu et intégré avec ces
          règles. Tes séances, ton programme et tes saisies sans équivalent restent tels quels.
        </p>
        <button
          disabled={busy || !ready}
          onClick={() =>
            act(async () => {
              const x = await enableIntervals();
              if (x) toast(`${x.imported} activité(s) récupérée(s), ${x.replaced} saisie(s) remplacée(s), ${x.duplicates} doublon(s) écarté(s)`);
            })
          }
          className="w-full h-11 rounded-xl bg-sport font-medium disabled:opacity-40"
        >
          {busy ? 'Import de l’historique…' : 'Activer et importer l’historique'}
        </button>
      </section>
    </div>
  );
}
