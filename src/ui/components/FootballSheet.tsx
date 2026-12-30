import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { addDays, cap, labelDay, labelWeek } from '../../engine/dates';
import { canShiftBlock, footballSlots, isShiftedBlock, type FootballMode } from '../../engine/planner';
import { isEndurance } from '../../engine/sports';
import type { LocalDate } from '../../engine/types';
import { formatHours } from '../../engine/zones';
import { useNav, useSessionActions, useSettings, useToday } from '../hooks';
import { IconRefresh } from './Icons';
import { Sheet } from './Sheet';

/** Écart (heures) entre la cible et les séances prévues à partir duquel on propose de replanifier. */
const REPLAN_GAP_H = 0.75;

function Choice<T extends string>({ value, options, onPick, disabled, label }: { value: T; options: [T, string][]; onPick: (v: T) => void; disabled?: boolean; label: string }) {
  return (
    <div className="grid grid-flow-col auto-cols-fr gap-1 rounded-2xl bg-raised p-1" role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button
          key={k}
          disabled={disabled}
          onClick={() => k !== value && onPick(k)}
          aria-pressed={k === value}
          className={`h-11 rounded-xl text-sm font-medium disabled:opacity-50 ${k === value ? 'bg-ink text-bg' : 'text-muted'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Les foots d'une semaine (joué, vélo à la place, repos), et le bloc décalé quand le lundi suivant est férié. */
export function FootballSheet({ weekStart }: { weekStart: LocalDate }) {
  const nav = useNav();
  const act = useSessionActions();
  const today = useToday();
  const a = useSettings().availability;
  const plan = useLiveQuery(() => db.weeks.get(weekStart), [weekStart]);
  const sessions = useLiveQuery(() => db.sessions.where('date').between(weekStart, addDays(weekStart, 7), true, false).toArray(), [weekStart]);
  if (!plan || !sessions) return null;
  const slots = footballSlots(weekStart, a);
  const live = sessions.filter((s) => s.status !== 'cancelled');
  const plannedH = live.filter((s) => isEndurance(s.sport)).reduce((t, s) => t + s.targetDurationMin, 0) / 60;
  const gap = Math.abs(plan.targetHours - plannedH) >= REPLAN_GAP_H;

  return (
    <Sheet title={canShiftBlock(plan) ? 'Foot et long week-end' : 'Foot de la semaine'} onClose={nav.close}>
      <div className="space-y-4">
        <p className="text-sm text-muted -mt-1">Semaine du {labelWeek(weekStart)}. Le vélo s’ajoute à la semaine, sans raccourcir tes sorties longues.</p>
        {slots.map((s) => {
          const done = live.some((x) => x.date === s.date && x.status === 'done');
          return (
            <section key={s.date}>
              <h3 className="text-sm font-semibold mb-1.5">{cap(labelDay(s.date))}</h3>
              <Choice<FootballMode>
                label={`Foot du ${labelDay(s.date)}`}
                value={s.mode}
                disabled={done || s.date < today}
                onPick={(m) => act.setFootball(s.date, m)}
                options={[
                  ['play', 'Foot'],
                  ['bike', `Vélo ${formatHours(a.footballMin / 60)}`],
                  ['rest', 'Repos'],
                ]}
              />
            </section>
          );
        })}
        {canShiftBlock(plan) && (
          <section>
            <h3 className="text-sm font-semibold mb-1.5">Le long week-end</h3>
            <Choice
              label="Jours du long week-end"
              value={isShiftedBlock(plan, a) ? 'mon' : 'fri'}
              disabled={addDays(weekStart, 4) < today}
              onPick={(v) => act.setBlockShift(weekStart, v === 'mon')}
              options={[
                ['fri', 'Ven · sam · dim'],
                ['mon', 'Sam · dim · lun férié'],
              ]}
            />
            <p className="text-xs text-muted mt-1.5">Avec le lundi férié, pas de vendredi à poser. Cette semaine et la suivante sont réajustées tout de suite.</p>
          </section>
        )}
        {gap && (
          <button onClick={() => nav.replace({ kind: 'replan', weekStart })} className="w-full min-h-12 py-2 rounded-xl bg-sport font-semibold flex items-center justify-center gap-2">
            <IconRefresh className="w-4 h-4" /> Réajuster à {formatHours(plan.targetHours)} ({formatHours(plannedH)} prévues)
          </button>
        )}
      </div>
    </Sheet>
  );
}
