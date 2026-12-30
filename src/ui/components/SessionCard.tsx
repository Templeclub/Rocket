import { labelShort } from '../../engine/dates';
import type { CSSProperties } from 'react';
import { justChanged, vtName } from '../motion';
import { needsDebrief } from '../../engine/debrief';
import { ORIGIN_LABEL } from '../../engine/intervals';
import { SPORT_META, sportKey } from '../../engine/sports';
import { displayStatus, isPending } from '../../engine/status';
import type { Activity, PlannedSession } from '../../engine/types';
import { formatDuration } from '../../engine/zones';
import { useNav, useSessionActions } from '../hooks';
import { IconAlert, IconCheck, IconMore, IconStar } from './Icons';
import { SportGlyph } from './SportGlyph';

/** Provenance d'un réalisé récupéré automatiquement. */
const sourceLabel = (a: Activity) => (a.source === 'strava' ? ' · Strava' : a.source === 'intervals' ? ` · ${ORIGIN_LABEL[a.origin ?? 'other']}` : '');

/** Le réalisé en une ligne : durée, distance, dénivelé, puissance moyenne. */
export function doneParts(a: Activity): string[] {
  return [
    formatDuration(a.durationSec),
    a.distanceM ? `${(a.distanceM / 1000).toFixed(1)} km` : '',
    a.elevationM ? `${a.elevationM} m D+` : '',
    a.avgPower ? `${a.avgPower} W` : '',
  ].filter(Boolean);
}

/** Pastille « À compléter » : séance récupérée à qui il manque une mesure pour l'analyser. Ouvre le débrief. */
function DebriefChip({ activity }: { activity: Activity }) {
  const nav = useNav();
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        nav.open({ kind: 'debrief', ids: [activity.id] });
      }}
      className="h-7 px-2.5 rounded-full bg-accent-soft text-accent text-xs font-medium active:scale-95"
      aria-label="Compléter le débrief"
    >
      À compléter
    </button>
  );
}

/** Foot et course à pied : seul le réalisé compte, le prévu n'est pas rappelé. */
const hidePlannedWhenDone = (s: PlannedSession) => s.sport === 'football' || s.sport === 'run';

const statusStyle: Record<string, string> = {
  prévue: 'text-muted',
  reportée: 'text-warn',
  faite: 'text-ok',
  annulée: 'text-muted line-through',
  'non faite': 'text-danger',
};

/**
 * Carte compacte : une seule action visible (« ⋯ », qui ouvre toutes les actions en 1 tap).
 * Recommandée = bord pointillé et pastille « Confirmer » ; confirmée = carte pleine.
 */
export function SessionCard({ session, activity, issue }: { session: PlannedSession; activity?: Activity; issue?: string }) {
  const nav = useNav();
  const act = useSessionActions();
  const status = displayStatus(session, act.today);
  const pending = isPending(session);
  const cancelled = session.status === 'cancelled';
  const done = session.status === 'done';
  const reco = pending && !session.confirmed;
  // Cochée à l'instant : la coche se dessine et la carte rebondit.
  const fresh = done && justChanged(session.updatedAt);

  return (
    <div
      onClick={() => nav.open({ kind: 'session', id: session.id })}
      style={{ '--vt': vtName('card', session.id).viewTransitionName } as CSSProperties}
      className={`vt-card press relative rounded-2xl border flex items-stretch overflow-hidden ${fresh ? 'done-pop' : ''} ${
        reco ? 'card-reco border-muted/40' : 'bg-surface border-transparent card-shadow'
      } ${cancelled ? 'opacity-50' : ''} ${issue ? 'ring-1 ring-warn/60' : ''}`}
    >
      <div className="pl-2.5 py-2.5 shrink-0">
        <SportGlyph k={sportKey(session.sport, session.environment)} size={40} muted={reco || cancelled} />
      </div>
      <div className="flex-1 min-w-0 pl-2.5 py-2.5">
        <div className="flex items-center gap-1.5">
          <span className={`font-medium truncate ${cancelled ? 'line-through' : ''} ${done ? 'text-muted' : ''}`}>{session.title}</span>
          {session.priority === 'key' && (
            <span className="text-accent shrink-0" title="Séance clé">
              <IconStar className="w-3 h-3" />
            </span>
          )}
          {done && (
            <span className="text-ok shrink-0" title="Faite">
              <IconCheck className={`w-4 h-4 ${fresh ? 'check-draw' : ''}`} />
            </span>
          )}
        </div>
        {activity ? (
          // Réalisé d'abord (vert, gras), puis le prévu de base en discret (sauf foot et course).
          <div className="text-[13px] text-muted mt-0.5 flex flex-wrap items-center gap-x-1.5 tabular-nums">
            <span className="text-ok font-semibold">{doneParts(activity).join(' · ')}</span>
            {sourceLabel(activity) && <span className="text-ok">{sourceLabel(activity)}</span>}
            {!hidePlannedWhenDone(session) && (
              <span>
                · prévu {formatDuration(session.targetDurationMin * 60)}
                {session.targetDistanceKm ? ` · ${session.targetDistanceKm} km` : ''}
                {session.targetElevationM ? ` · ${session.targetElevationM} m D+` : ''}
              </span>
            )}
          </div>
        ) : (
          <div className="text-[13px] text-muted mt-0.5 flex flex-wrap items-center gap-x-1.5 tabular-nums">
            <span>{formatDuration(session.targetDurationMin * 60)}</span>
            {session.targetDistanceKm ? <span>· {session.targetDistanceKm} km</span> : null}
            {session.targetElevationM ? <span>· {session.targetElevationM} m D+</span> : null}
            {status !== 'prévue' && <span className={statusStyle[status]}>· {status}</span>}
            {session.originalDate && pending && <span className="text-warn">(du {labelShort(session.originalDate)})</span>}
          </div>
        )}
        {(reco || issue || (activity && needsDebrief(activity))) && (
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
            {activity && needsDebrief(activity) && <DebriefChip activity={activity} />}
            {reco && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  act.setConfirmed([session.id], true);
                }}
                className="h-7 pl-2 pr-2.5 rounded-full border border-dashed border-muted/60 text-xs text-muted flex items-center gap-1 active:scale-95"
                aria-label={`Confirmer « ${session.title} »`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-muted/60" />
                Recommandée · <span className="text-accent font-medium">Confirmer</span>
              </button>
            )}
            {issue && (
              <span className="text-xs text-warn flex items-center gap-1">
                <IconAlert className="w-3.5 h-3.5" /> {issue}
              </span>
            )}
          </div>
        )}
      </div>
      <button
        onClick={(e) => {
          e.stopPropagation();
          nav.open({ kind: 'actions', id: session.id });
        }}
        aria-label={`Actions pour « ${session.title} »`}
        className="w-12 shrink-0 grid place-items-center text-muted active:bg-raised"
      >
        <IconMore />
      </button>
    </div>
  );
}

/** Activité réalisée sans séance prévue. */
export function ActivityCard({ activity }: { activity: Activity }) {
  const nav = useNav();
  const meta = SPORT_META[sportKey(activity.sport, activity.environment)];
  return (
    <button
      onClick={() => nav.open({ kind: 'activity', id: activity.id })}
      style={{ '--vt': vtName('act', activity.id).viewTransitionName } as CSSProperties}
      className="vt-card press w-full text-left rounded-2xl bg-surface card-shadow overflow-hidden flex"
    >
      <div className="pl-2.5 py-2.5 shrink-0">
        <SportGlyph k={sportKey(activity.sport, activity.environment)} size={40} />
      </div>
      <div className="flex-1 min-w-0 pl-2.5 py-2.5">
        <div className="flex items-center gap-1.5">
          <span className="font-medium truncate">{activity.title ?? meta.label}</span>
          <span className="text-xs text-muted shrink-0">non prévue{sourceLabel(activity)}</span>
          <span className="text-ok">
            <IconCheck className="w-4 h-4" />
          </span>
        </div>
        <div className="text-[13px] text-muted mt-0.5 flex gap-1.5 tabular-nums">
          <span className="text-ok font-semibold">{doneParts(activity).join(' · ')}</span>
        </div>
        {needsDebrief(activity) && (
          <div className="mt-1.5">
            <DebriefChip activity={activity} />
          </div>
        )}
      </div>
    </button>
  );
}
