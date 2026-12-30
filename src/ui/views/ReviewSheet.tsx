import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '../../db/db';
import { applyActions, capBlock, confirmWeek, generateProgram, loadReview, loadWeekAnalysis, loadWeekEvaluation, setParisDays, setWeekExcluded, type Decision } from '../../db/program';
import { addDays, cap, labelDay, labelWeek, labelWeekday, weekDays } from '../../engine/dates';
import { KIND_LABEL, parisDaysOf, PHASE_LABEL, toggleParisDay } from '../../engine/planner';
import type { ReviewItem, WeekReview } from '../../engine/review';
import { SPORT_META, sportKey } from '../../engine/sports';
import { isPending } from '../../engine/status';
import { formatDuration, formatHours } from '../../engine/zones';
import { IconStar } from '../components/Icons';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { useNav, useSettings, useToday } from '../hooks';
import type { WeekAnalysis } from '../../engine/weekly';

function fmtValue(v: number, unit?: string) {
  if (unit === 'h') return formatHours(v);
  return `${Math.round(v * 10) / 10}${unit ? ` ${unit}` : ''}`;
}

/** Chiffre qui justifie la recommandation, mis en avant. */
function Figure({ item }: { item: ReviewItem }) {
  const j = item.justification;
  return (
    <div className="flex items-baseline gap-2">
      <span className="text-2xl font-bold tabular-nums">{fmtValue(j.value, j.unit)}</span>
      <span className="text-xs text-muted">
        {j.metric} · seuil {fmtValue(j.threshold, j.unit)}
      </span>
    </div>
  );
}

export function ReviewSheet({ weekStart }: { weekStart: string }) {
  const nav = useNav();
  const toast = useToast();
  const today = useToday();
  const [review, setReview] = useState<WeekReview | null>(null);
  const [decided, setDecided] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);
  const settings = useSettings();
  // Les séances de la semaine à planifier : le bilan se recalcule quand elles changent (Paris, réajustement).
  const weekSessions = useLiveQuery(() => db.sessions.where('date').between(weekStart, addDays(weekStart, 7), true, false).toArray(), [weekStart]);
  const evaluation = useLiveQuery(() => loadWeekEvaluation(weekStart, today), [weekStart, today, weekSessions, settings]);
  const analysis = useLiveQuery(() => (review ? loadWeekAnalysis(review.previousWeek) : undefined), [review?.previousWeek]);

  const reload = () => loadReview(weekStart, today).then(setReview);
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart, today, weekSessions]);

  if (!review) return null;
  const r = review;
  const pending = r.items.filter((i) => !(i.id in decided));

  const choose = async (item: ReviewItem, index: number | null) => {
    if (index !== null) {
      const choice = item.choices[index];
      const action = choice.actions[0];
      if (action?.kind === 'openGoal') {
        nav.open({ kind: 'settings', section: 'goal' });
        return;
      }
      setBusy(true);
      try {
        const undo =
          action?.kind === 'replan'
            ? (await generateProgram({ fromWeek: action.fromWeek, today })).undo
            : action?.kind === 'capWeek'
              ? await capBlock(action.weekStart, action.hours, today)
              : await applyActions(choice.actions);
        toast(`${choice.label} ✓`, { label: 'Annuler', run: async () => (await undo(), setDecided((d) => { const n = { ...d }; delete n[item.id]; return n; })) });
      } finally {
        setBusy(false);
      }
    }
    setDecided((d) => ({ ...d, [item.id]: index }));
    await reload();
  };

  const confirm = async () => {
    const decisions: Decision[] = review.items.map((item) => ({ item, choiceIndex: decided[item.id] ?? null }));
    await confirmWeek(weekStart, decisions);
    nav.close();
    toast(`Semaine du ${labelWeek(weekStart)} confirmée`);
  };

  const target = r.targetSessions.filter((s) => s.status !== 'cancelled').sort((a, b) => a.date.localeCompare(b.date));

  return (
    <Sheet
      title={`Bilan et semaine du ${labelWeek(weekStart)}`}
      onClose={nav.close}
      full
      footer={
        <button disabled={busy} onClick={confirm} className="w-full h-12 rounded-xl bg-sport font-semibold">
          Confirmer la semaine{pending.length ? ` (${pending.length} proposition${pending.length > 1 ? 's' : ''} ignorée${pending.length > 1 ? 's' : ''})` : ''}
        </button>
      }
    >
      <div className="space-y-4">
        <section className="rounded-xl bg-raised p-3 space-y-2">
          <h3 className="font-semibold">Semaine écoulée · {labelWeek(r.previousWeek)}</h3>
          {analysis && <Analysis a={analysis} />}
          {r.previous.completionRate !== null && <div className="text-xs text-muted">Séances faites : {Math.round(r.previous.completionRate * 100)} %</div>}
          {r.previousMissed.length > 0 && <div className="text-sm text-muted">Non faites : {r.previousMissed.map((s) => s.title).join(', ')}</div>}
          {evaluation?.progress && evaluation.progress.status !== 'start' && (
            <p className={`text-sm font-medium ${PROGRESS_CLS[evaluation.progress.status] ?? ''}`}>{evaluation.progress.text}</p>
          )}
        </section>

        <section className="rounded-xl bg-raised p-3 space-y-1">
          <h3 className="font-semibold">Rythme réel (4 semaines)</h3>
          <div className="text-sm">
            <span className="text-xl font-bold tabular-nums">{formatHours(r.rhythm.hours)}</span>
            <span className="text-muted">
              {' '}
              / semaine{r.plan ? ` · objectif ${formatHours(r.plan.targetHours)}` : ''}
            </span>
          </div>
          <div className="text-xs text-muted">
            {r.rhythm.weeks
              .map((w) => `${labelWeek(w.weekStart)} : ${formatHours(w.hours)}${w.assumed ? ' (départ)' : ''}`)
              .join(' · ')}
          </div>
          {(
            <button className="text-xs text-accent" onClick={async () => (await setWeekExcluded(r.previousWeek, true), reload())}>
              Exclure la semaine écoulée du rythme (semaine exceptionnelle)
            </button>
          )}
        </section>

        <section>
          <h3 className="font-semibold mb-2">
            Propositions {r.items.length === 0 && <span className="font-normal text-muted text-sm">· rien à signaler, le plan tient</span>}
          </h3>
          <div className="space-y-2">
            {r.items.map((item) => {
              const d = decided[item.id];
              const done = item.id in decided;
              return (
                <div key={item.id} className={`rounded-xl border border-line p-3 space-y-2 ${done ? 'opacity-60' : ''}`}>
                  <Figure item={item} />
                  <p className="text-sm">{item.text}</p>
                  {done ? (
                    <div className="text-sm text-muted">{d === null ? 'Ignorée' : `Acceptée : ${item.choices[d!]?.label}`}</div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {item.choices.map((c, i) => (
                        <button key={c.label} disabled={busy} onClick={() => choose(item, i)} className="h-10 px-3 rounded-lg bg-sport text-sm font-medium">
                          {c.label}
                        </button>
                      ))}
                      <button onClick={() => choose(item, null)} className="h-10 px-3 rounded-lg bg-raised text-sm">
                        Ignorer
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <ParisPicker weekStart={weekStart} issues={evaluation?.issues.length ?? 0} />

        <section>
          <h3 className="font-semibold">
            Semaine prévue · {formatHours(r.plannedHours)}
            {r.plan && (
              <span className="font-normal text-sm text-muted">
                {' '}
                · {PHASE_LABEL[r.plan.phase]}, {KIND_LABEL[r.plan.kind]}
              </span>
            )}
          </h3>
          {r.plan?.notes.map((n) => (
            <p key={n} className="text-xs text-muted mt-1">
              {n}
            </p>
          ))}
          <ul className="mt-2 divide-y divide-line rounded-xl bg-surface border border-line">
            {target.map((s) => {
              const m = SPORT_META[sportKey(s.sport, s.environment)];
              return (
                <li key={s.id}>
                  <button className="w-full text-left px-3 py-2 flex items-center gap-2 text-sm" onClick={() => nav.open({ kind: 'session', id: s.id })}>
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: m.color }} />
                    <span className="w-20 shrink-0 text-muted">{cap(labelDay(s.date))}</span>
                    <span className="flex-1 truncate">{s.title}</span>
                    {s.priority === 'key' && (
                      <span className="text-accent">
                        <IconStar />
                      </span>
                    )}
                    <span className="tabular-nums text-muted">{formatDuration(s.targetDurationMin * 60)}</span>
                    {!isPending(s) && <span className="text-ok">✓</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </Sheet>
  );
}

const PROGRESS_CLS: Record<string, string> = { behind: 'text-danger', 'on-track': 'text-ok', ahead: 'text-accent' };
const VERDICT: Record<WeekAnalysis['verdict'], { label: string; cls: string }> = {
  reached: { label: 'Objectif atteint', cls: 'bg-ok/15 text-ok' },
  close: { label: 'Presque', cls: 'bg-warn/15 text-warn' },
  below: { label: 'En dessous', cls: 'bg-danger/15 text-danger' },
};

/** Semaine écoulée face à l'objectif du programme : écart, vélo au global, sortie longue, semaine tenue. */
function Analysis({ a }: { a: WeekAnalysis }) {
  const v = VERDICT[a.verdict];
  const gap = Math.round(a.gapH * 60);
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-xl font-bold tabular-nums">{formatHours(a.doneH)}</span>
        <span className="text-muted">d’endurance sur {formatHours(a.targetH)} d’objectif · {Math.round(a.ratio * 100)} %</span>
        <span className={`ml-auto text-xs font-semibold px-2 py-0.5 rounded-full ${v.cls}`}>{v.label}</span>
      </div>
      {gap !== 0 && a.targetH > 0 && (
        <div className="text-muted">{gap < 0 ? `Il a manqué ${formatDuration(-gap * 60)} pour l’objectif.` : `${formatDuration(gap * 60)} au-delà de l’objectif.`}</div>
      )}
      {a.rows.length > 0 && (
        <div className="text-muted tabular-nums">
          {a.rows
            .filter((row) => row.doneH > 0 || row.plannedH > 0)
            .map((row) => `${ROW_LABEL[row.key]} ${formatHours(row.doneH)}${row.plannedH ? ` / ${formatHours(row.plannedH)}` : ''}`)
            .join(' · ')}
        </div>
      )}
      {a.longRideTargetMin ? (
        <div className="text-muted">
          Sortie longue : {a.longestRideMin ? formatDuration(a.longestRideMin * 60) : 'aucune'} sur {formatDuration(a.longRideTargetMin * 60)} prévues
          {a.longestRideMin >= a.longRideTargetMin * 0.9 ? ' ✓' : ''}
        </div>
      ) : null}
      {a.held && <div className={a.held.ok ? 'text-ok' : 'text-muted'}>{a.held.ok ? 'Semaine tenue' : 'Semaine non tenue'} · {a.held.reason}</div>}
    </div>
  );
}

const ROW_LABEL: Record<string, string> = { bike: 'Vélo', run: 'Course', swim: 'Natation', football: 'Foot', enduro: 'Enduro' };

/** Jours à Paris de la semaine à planifier, directement dans le bilan ; réajustement si des séances ne collent plus. */
function ParisPicker({ weekStart, issues }: { weekStart: string; issues: number }) {
  const nav = useNav();
  const toast = useToast();
  const settings = useSettings();
  const paris = parisDaysOf(weekStart, settings.availability);
  const set = new Set(paris);
  const tap = async (d: string) => {
    const next = toggleParisDay(paris, d, weekStart);
    const undo = await setParisDays(weekStart, next);
    toast(next.length ? `Paris : ${next.map((x) => labelWeekday(x)).join(', ')}` : 'Pas de Paris cette semaine', { label: 'Annuler', run: undo });
  };
  return (
    <section className="rounded-xl bg-raised p-3 space-y-2">
      <h3 className="font-semibold">Tes jours à Paris</h3>
      <div className="grid grid-cols-7 gap-1">
        {weekDays(weekStart).map((d) => (
          <button
            key={d}
            onClick={() => tap(d)}
            aria-pressed={set.has(d)}
            className={`h-12 rounded-xl flex flex-col items-center justify-center text-xs ${set.has(d) ? 'bg-ink text-bg font-semibold' : 'bg-surface text-muted'}`}
          >
            <span className="uppercase text-[10px]">{labelWeekday(d).slice(0, 3)}</span>
            <span className="tabular-nums">{+d.slice(8)}</span>
          </button>
        ))}
      </div>
      {issues > 0 ? (
        <div className="flex items-center gap-2">
          <span className="text-sm text-warn flex-1">
            {issues} point{issues > 1 ? 's' : ''} ne colle{issues > 1 ? 'nt' : ''} plus avec ces jours.
          </span>
          <button onClick={() => nav.open({ kind: 'replan', weekStart })} className="h-9 px-3 rounded-lg bg-sport text-sm font-medium">
            Réajuster la semaine
          </button>
        </div>
      ) : (
        <p className="text-xs text-muted">{paris.length ? 'Les séances tiennent compte de ces jours.' : 'Aucun jour à Paris : touche un jour pour l’indiquer.'}</p>
      )}
    </section>
  );
}
