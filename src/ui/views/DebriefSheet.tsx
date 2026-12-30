import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { saveDebrief } from '../../db/actions';
import { db } from '../../db/db';
import { cap, labelDay } from '../../engine/dates';
import { debriefSession, KPI_LABEL, neededKpis, VERDICT_LABEL, type Debrief, type DebriefTone } from '../../engine/debrief';
import { ORIGIN_LABEL } from '../../engine/intervals';
import { SPORT_META, sportKey } from '../../engine/sports';
import type { Activity, AppSettings, PlannedSession } from '../../engine/types';
import { NumberInput, RpeSelect } from '../components/Form';
import { Sheet } from '../components/Sheet';
import { SportGlyph } from '../components/SportGlyph';
import { useToast } from '../components/Toast';
import { useNav, useSettings } from '../hooks';

const VERDICT_CLS: Record<Debrief['verdict'], string> = {
  ok: 'bg-ok/15 text-ok',
  watch: 'bg-warn/15 text-warn',
  gap: 'bg-danger/15 text-danger',
  incomplete: 'bg-accent-soft text-accent',
};
const TONE_CLS: Record<DebriefTone, string> = { ok: 'text-ok', warn: 'text-warn', bad: 'text-danger', muted: 'text-muted' };

export function debriefOf(a: Activity, s: PlannedSession | undefined, settings: AppSettings): Debrief {
  return debriefSession(a, s, settings.profile, settings.hrZoneBoundsPct);
}

/** Verdict et lignes d'analyse d'une séance (aussi dans la fiche séance). */
export function DebriefView({ d }: { d: Debrief }) {
  return (
    <div className="space-y-1 text-sm">
      <div className="flex items-center gap-2">
        <span className={`shrink-0 whitespace-nowrap text-xs font-semibold px-2 py-0.5 rounded-full ${VERDICT_CLS[d.verdict]}`}>{VERDICT_LABEL[d.verdict]}</span>
        <span className="text-muted">{d.headline}</span>
      </div>
      <ul className="space-y-0.5">
        {d.lines.map((l) => (
          <li key={l.label} className="flex gap-2">
            <span className="w-[4.5rem] shrink-0 text-muted">{l.label}</span>
            <span className={TONE_CLS[l.tone]}>{l.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DebriefCard({ a, onSaved }: { a: Activity; onSaved: () => void }) {
  const settings = useSettings();
  const toast = useToast();
  const session = useLiveQuery(() => (a.plannedSessionId ? db.sessions.get(a.plannedSessionId) : undefined), [a.plannedSessionId]);
  const [values, setValues] = useState<{ avgHr?: number; avgPower?: number; rpe?: number }>({});
  const preview = { ...a, ...Object.fromEntries(Object.entries(values).filter(([, v]) => v)) } as Activity;
  const d = debriefOf(preview, session, settings);
  const ask = neededKpis(a).filter((k) => !a[k]);
  const k = sportKey(a.sport, a.environment);
  const save = async () => {
    await saveDebrief(a.id, values);
    toast('Débrief enregistré');
    onSaved();
  };
  return (
    <section className="rounded-2xl bg-surface card-shadow p-3 space-y-2.5">
      <div className="flex items-center gap-2.5">
        <SportGlyph k={k} size={36} />
        <div className="min-w-0">
          <div className="font-medium truncate">{session?.title ?? a.title ?? SPORT_META[k].label}</div>
          <div className="text-xs text-muted">
            {cap(labelDay(a.date))}
            {a.source === 'intervals' ? ` · ${ORIGIN_LABEL[a.origin ?? 'other']}` : ''}
            {a.title && session && a.title !== session.title ? ` · « ${a.title} »` : ''}
          </div>
        </div>
      </div>
      <DebriefView d={d} />
      {(ask.length > 0 || !a.rpe) && (
        <div className="rounded-xl bg-raised p-2.5 space-y-2">
          <p className="text-xs text-muted">{ask.length ? 'Il manque des mesures pour analyser l’intensité : reporte-les depuis la montre ou Rouvy.' : 'Ajoute ton ressenti pour la charge de la semaine.'}</p>
          {ask.map((key) => (
            <label key={key} className="flex items-center justify-between gap-3 text-sm">
              <span>{cap(KPI_LABEL[key])}</span>
              <span className="w-28 shrink-0">
              <NumberInput
                value={values[key]}
                onChange={(v) => setValues((x) => ({ ...x, [key]: v }))}
                placeholder={key === 'avgPower' ? 'W' : 'bpm'}
                min={key === 'avgPower' ? 30 : 60}
                max={key === 'avgPower' ? 600 : 210}
              />
              </span>
            </label>
          ))}
          {!a.rpe && (
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>Effort perçu (1 à 10)</span>
              <span className="w-28 shrink-0">
                <RpeSelect value={values.rpe} onChange={(rpe) => setValues((x) => ({ ...x, rpe }))} />
              </span>
            </label>
          )}
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={save} className="flex-1 h-11 rounded-xl bg-sport font-medium">
          {Object.values(values).some(Boolean) ? 'Enregistrer' : 'Vu'}
        </button>
      </div>
    </section>
  );
}

/** Débrief des séances récupérées : qualité par rapport au prévu, mesures à compléter. */
export function DebriefSheet({ ids }: { ids: string[] }) {
  const nav = useNav();
  const list = useLiveQuery(async () => (await db.activities.bulkGet(ids)).filter((a): a is Activity => !!a), [ids.join()]) ?? [];
  const [done, setDone] = useState<string[]>([]);
  const left = list.filter((a) => !done.includes(a.id));
  return (
    <Sheet title={ids.length > 1 ? `Débrief · ${ids.length} séances` : 'Débrief de la séance'} onClose={nav.close} full>
      <div className="space-y-3">
        {left.map((a) => (
          <DebriefCard key={a.id} a={a} onSaved={() => (left.length <= 1 ? nav.close() : setDone((x) => [...x, a.id]))} />
        ))}
        {list.length > 0 && left.length === 0 && <p className="text-sm text-muted text-center">Tout est débriefé.</p>}
      </div>
    </Sheet>
  );
}
