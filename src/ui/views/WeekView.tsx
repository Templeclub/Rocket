import { useLiveQuery } from 'dexie-react-hooks';
import type { CSSProperties } from 'react';
import { useEntrance } from '../motion';
import { CountHours } from '../components/CountHours';
import { useEffect, useRef } from 'react';
import { db } from '../../db/db';
import { addDays, cap, labelDay, weekDays } from '../../engine/dates';
import { parisDaysOf } from '../../engine/planner';
import { SPORT_META } from '../../engine/sports';
import { enduranceTarget, summarize, summaryRows, type SummaryRow } from '../../engine/stats';
import type { Activity, LocalDate, PlannedSession, SportKey, WeekPlan } from '../../engine/types';
import { formatHours } from '../../engine/zones';
import { IconPlus } from '../components/Icons';
import { GoalHero } from '../components/GoalHero';
import { ProgressStrip } from '../components/Progress';
import { PhaseTimeline } from '../components/Phases';
import { ProgramEmptyCard, ProgramUpgradeCard, ReminderBanner } from '../components/ProgramCards';
import { ActivityCard, SessionCard } from '../components/SessionCard';
import { useWeekEvaluation, WeekEvaluationCard, WeekStrip } from '../components/WeekEvaluation';
import { useNav, useSettings, useToday } from '../hooks';
import { SportGlyph } from '../components/SportGlyph';

function Bar({ row }: { row: SummaryRow }) {
  const max = Math.max(row.plannedH, row.doneH, 0.01);
  const k: SportKey = row.key === 'bike' ? 'gravel-out' : row.key;
  const color = SPORT_META[k].color;
  // Vélo : le réalisé se lit en deux couleurs (extérieur puis home-trainer), le prévu en fond.
  const segments = row.parts ? row.parts.filter((p) => p.doneH > 0) : [{ k, doneH: row.doneH }];
  const split = row.parts && row.parts.every((p) => p.doneH > 0);
  return (
    <div className="text-[13px]">
      <div className="flex items-center gap-2">
        <span className="w-24 shrink-0 truncate text-muted flex items-center gap-1.5">
          <SportGlyph k={k} size={18} badge={false} />
          {row.key === 'bike' ? 'Vélo' : SPORT_META[k].short}
        </span>
        <div className="flex-1 h-1.5 rounded-full bg-raised overflow-hidden relative">
          <div className="absolute inset-y-0 left-0 rounded-full opacity-30 bar-fill" style={{ width: `${(row.plannedH / max) * 100}%`, background: color }} />
          <div className="absolute inset-y-0 left-0 flex rounded-full overflow-hidden bar-fill" style={{ width: `${(row.doneH / max) * 100}%`, animationDelay: '140ms' }}>
            {segments.map((p) => (
              <div key={p.k} style={{ flexGrow: p.doneH, background: SPORT_META[p.k].color }} />
            ))}
          </div>
        </div>
        <span className="min-w-[4.5rem] shrink-0 text-right tabular-nums whitespace-nowrap">
          {formatHours(row.doneH)}
          <span className="text-muted"> / {formatHours(row.plannedH)}</span>
        </span>
      </div>
      {split && (
        <div className="pl-[6.5rem] text-[11px] text-muted tabular-nums flex gap-2.5">
          {row.parts!.map((p) => (
            <span key={p.k} className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: SPORT_META[p.k].color }} />
              {p.k === 'gravel-out' ? 'dehors' : 'home-trainer'} {formatHours(p.doneH)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function WeekSummaryPanel({ sessions, activities, weekStart, plan }: { sessions: PlannedSession[]; activities: Activity[]; weekStart: LocalDate; plan?: WeekPlan }) {
  const sum = summarize(sessions, activities, weekStart);
  const rows = summaryRows(sum);
  if (!rows.length) return null;
  const e = sum.endurance;
  return (
    <section className="rounded-2xl bg-surface card-shadow p-3.5 space-y-2" aria-label="Heures de la semaine">
      <div className="flex items-baseline gap-2">
        <CountHours className="font-display text-2xl font-semibold tabular-nums" hours={e.doneH} />
        <span className="text-sm text-muted">/ {formatHours(enduranceTarget(plan, sum))} d’endurance faites</span>
        {sum.completionRate !== null && <span className="ml-auto text-xs text-muted tabular-nums">{Math.round(sum.completionRate * 100)} % des séances</span>}
      </div>
      {rows.map((r) => (
        <Bar key={r.key} row={r} />
      ))}
    </section>
  );
}

export function WeekView({ weekStart, focusDate }: { weekStart: LocalDate; focusDate?: LocalDate }) {
  const nav = useNav();
  const today = useToday();
  const settings = useSettings();
  const end = addDays(weekStart, 7);
  const sessions = useLiveQuery(() => db.sessions.where('date').between(weekStart, end, true, false).toArray(), [weekStart]) ?? [];
  const activities = useLiveQuery(() => db.activities.where('date').between(weekStart, end, true, false).toArray(), [weekStart]) ?? [];
  const weekCount = useLiveQuery(() => db.weeks.count(), []);
  const plan = useLiveQuery(() => db.weeks.get(weekStart), [weekStart]);
  const evaluation = useWeekEvaluation(weekStart);
  const dayRefs = useRef<Record<string, HTMLElement | null>>({});
  const paris = new Set(parisDaysOf(weekStart, settings.availability));
  const entrance = useEntrance();

  const scrollTo = (d: LocalDate) => dayRefs.current[d]?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  useEffect(() => {
    const target = focusDate ?? today;
    const el = dayRefs.current[target];
    if (el && focusDate) el.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  }, [weekStart, focusDate, today]);

  const byId = new Map(activities.filter((a) => a.plannedSessionId).map((a) => [a.plannedSessionId!, a]));
  const issueBySession = new Map((evaluation?.issues ?? []).filter((i) => i.sessionId).map((i) => [i.sessionId!, i.text]));
  const order = { planned: 0, postponed: 0, done: 1, cancelled: 2 } as const;

  return (
    <div className="space-y-3">
      <GoalHero weekStart={weekStart} sessions={sessions} activities={activities} plan={plan} />
      <ProgressStrip />
      {weekCount === 0 && <ProgramEmptyCard />}
      <ProgramUpgradeCard />
      <ReminderBanner />
      <PhaseTimeline current={weekStart} onWeek={(w) => nav.goWeekOf(w)} compact />
      <WeekStrip weekStart={weekStart} sessions={sessions} onDay={scrollTo} />
      <WeekEvaluationCard weekStart={weekStart} sessions={sessions} evaluation={evaluation} />
      <WeekSummaryPanel sessions={sessions} activities={activities} weekStart={weekStart} plan={plan} />

      <div className="space-y-4 pt-1">
        {weekDays(weekStart).map((d, i) => {
          const daySessions = sessions
            .filter((s) => s.date === d)
            .sort((a, b) => order[a.status] - order[b.status] || (a.priority === 'key' ? -1 : 1));
          const free = activities.filter((a) => a.date === d && !a.plannedSessionId);
          const isToday = d === today;
          const empty = daySessions.length === 0 && free.length === 0;
          return (
            <section key={d} ref={(el) => void (dayRefs.current[d] = el)} className={`scroll-mt-16 ${entrance ? 'anim-rise' : ''}`} style={{ '--i': i } as CSSProperties}>
              <div className="flex items-center gap-2 mb-1.5 pl-1">
                <h2 className={`font-display font-semibold ${isToday ? 'text-accent' : d < today ? 'text-muted' : ''}`}>{cap(labelDay(d))}</h2>
                {isToday && <span className="text-[11px] font-medium text-accent">aujourd’hui</span>}
                {paris.has(d) && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-ink text-bg">PARIS</span>}
                {empty && <span className="text-xs text-muted">repos</span>}
                <button
                  onClick={() => nav.open({ kind: 'create', date: d })}
                  className="ml-auto w-9 h-9 -mr-1 grid place-items-center rounded-full text-muted active:bg-raised"
                  aria-label={`Ajouter une séance le ${labelDay(d)}`}
                >
                  <IconPlus className="w-5 h-5" />
                </button>
              </div>
              {!empty && (
                <div className="space-y-2">
                  {daySessions.map((s) => (
                    <SessionCard key={s.id} session={s} activity={byId.get(s.id)} issue={issueBySession.get(s.id)} />
                  ))}
                  {free.map((a) => (
                    <ActivityCard key={a.id} activity={a} />
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
