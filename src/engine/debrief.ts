// Débrief d'une séance faite : qualité par rapport au prévu, et mesures manquantes pour l'analyser.
//  - durée : complète, un peu courte, écourtée, plus longue ;
//  - intensité : home-trainer → puissance moyenne face à la moyenne visée (blocs en % FTP) ;
//    extérieur, course → FC moyenne face à la zone visée (la plus longue des blocs) ;
//    foot, enduro, natation : durée et effort perçu seulement ;
//  - mesures manquantes : watts et FC pour le home-trainer, FC pour l'extérieur et la course.

import { CONFIG } from './config';
import type { Activity, PlannedSession, Profile } from './types';
import { blockDurationSec, formatDuration, hrZones, type Zone } from './zones';

const D = CONFIG.debrief;

export type DebriefVerdict = 'ok' | 'watch' | 'gap' | 'incomplete';
export type DebriefKpi = 'avgPower' | 'avgHr';
export type DebriefTone = 'ok' | 'warn' | 'bad' | 'muted';

export interface DebriefLine {
  label: string;
  text: string;
  tone: DebriefTone;
  /** Résumé pour la phrase de synthèse, quand la ligne signale un écart. */
  short?: string;
}

export interface Debrief {
  verdict: DebriefVerdict;
  /** Une phrase de synthèse. */
  headline: string;
  lines: DebriefLine[];
  /** Mesures à compléter pour juger l'intensité. */
  missing: DebriefKpi[];
}

export const KPI_LABEL: Record<DebriefKpi, string> = { avgPower: 'puissance moyenne (W)', avgHr: 'fréquence cardiaque moyenne (bpm)' };

/** Mesures utiles à l'analyse selon la discipline. */
export function neededKpis(a: Pick<Activity, 'sport' | 'environment'>): DebriefKpi[] {
  if (a.sport === 'gravel') return a.environment === 'indoor' ? ['avgPower', 'avgHr'] : ['avgHr'];
  if (a.sport === 'run') return ['avgHr'];
  return [];
}

export function missingKpis(a: Activity): DebriefKpi[] {
  return neededKpis(a).filter((k) => !a[k]);
}

/** Une séance importée encore à débriefer : il manque une mesure utile et je ne l'ai pas encore regardée. */
export function needsDebrief(a: Activity): boolean {
  return a.source !== 'manual' && !a.reviewedAt && missingKpis(a).length > 0;
}

/** Puissance moyenne visée par les blocs (% FTP, récupérations comprises), ou null sans cible de puissance. */
export function expectedFtpPct(s: Pick<PlannedSession, 'blocks'>): number | null {
  let sec = 0;
  let sum = 0;
  for (const b of s.blocks) {
    if (!b.target.ftpPct) continue;
    const reps = Math.max(1, b.repeat);
    const work = (b.durationSec ?? 0) * reps;
    const rec = (b.recoverySec ?? 0) * (reps - 1);
    const mid = (b.target.ftpPct[0] + b.target.ftpPct[1]) / 2;
    sec += work + rec;
    sum += work * mid + rec * D.recoveryFtpPct;
  }
  return sec > 0 ? sum / sec : null;
}

/** Séance d'endurance : toutes les cibles de puissance sous le haut de la Z2. */
function isEndurancePower(s: Pick<PlannedSession, 'blocks'>): boolean {
  const t = s.blocks.filter((b) => b.target.ftpPct);
  return t.length > 0 && t.every((b) => b.target.ftpPct![1] <= D.enduranceMaxFtpPct);
}

/**
 * FC moyenne attendue (bpm) : milieu de la zone de chaque bloc pondéré par sa durée, récupérations en zone 1.
 * Une sortie longue avec du seuil attend ainsi plus qu'une sortie toute en zone 2. Null sans zone de FC.
 */
export function expectedHr(s: Pick<PlannedSession, 'blocks'>, zones: Zone[]): number | null {
  const mid = (z: number) => {
    const zone = zones[Math.min(zones.length, Math.max(1, z)) - 1];
    return zone ? (zone.low + (zone.high ?? zone.low)) / 2 : null;
  };
  let sec = 0;
  let sum = 0;
  for (const b of s.blocks) {
    const m = b.target.hrZone ? mid(b.target.hrZone) : null;
    if (m === null) continue;
    const reps = Math.max(1, b.repeat);
    const work = (b.durationSec ?? 0) * reps;
    const rec = (b.recoverySec ?? 0) * (reps - 1);
    sec += work + rec;
    sum += work * m + rec * (mid(1) ?? m);
  }
  return sec > 0 ? Math.round(sum / sec) : null;
}

/** Zone de FC visée : celle du bloc le plus long qui en a une. */
export function targetHrZone(s: Pick<PlannedSession, 'blocks'>): number | null {
  const withHr = s.blocks.filter((b) => b.target.hrZone).sort((a, b) => blockDurationSec(b) - blockDurationSec(a));
  return withHr[0]?.target.hrZone ?? null;
}

export function debriefSession(
  a: Activity,
  s: PlannedSession | undefined,
  profile: Profile,
  hrBoundsPct: readonly number[] = CONFIG.hrZoneBoundsPct,
): Debrief {
  const lines: DebriefLine[] = [];
  const missing = missingKpis(a);
  let worst = 'ok' as DebriefTone;
  const note = (l: DebriefLine) => {
    lines.push(l);
    if (l.tone === 'bad' || (l.tone === 'warn' && worst !== 'bad')) worst = l.tone;
  };

  // Durée.
  if (s && s.targetDurationMin > 0) {
    const r = a.durationSec / 60 / s.targetDurationMin;
    const what = `${formatDuration(a.durationSec)} sur ${formatDuration(s.targetDurationMin * 60)}`;
    if (r >= D.longRatio) note({ label: 'Durée', text: `Plus longue que prévu : ${what}.`, tone: 'warn', short: 'Séance plus longue que prévu' });
    else if (r >= D.completeRatio) note({ label: 'Durée', text: `Complète : ${what}.`, tone: 'ok' });
    else if (r >= D.shortRatio) note({ label: 'Durée', text: `Un peu courte : ${what}.`, tone: 'warn', short: 'Séance un peu courte' });
    else note({ label: 'Durée', text: `Écourtée : ${what}.`, tone: 'bad', short: 'Séance écourtée' });
  } else {
    note({ label: 'Durée', text: `${formatDuration(a.durationSec)} (séance non prévue).`, tone: 'muted' });
  }

  // Intensité.
  const key = s?.priority === 'key';
  const pct = s ? expectedFtpPct(s) : null;
  if (s && a.sport === 'gravel' && pct !== null && a.avgPower) {
    const target = Math.round((profile.ftp * pct) / 100);
    const r = a.avgPower / target;
    if (isEndurancePower(s)) {
      const z2 = Math.round((profile.ftp * D.enduranceMaxFtpPct) / 100);
      if (a.avgPower > z2) note({ label: 'Puissance', text: `${a.avgPower} W de moyenne, au-dessus de la Z2 (≤ ${z2} W) : reste plus souple la prochaine fois.`, tone: 'warn', short: 'Endurance trop appuyée' });
      else note({ label: 'Puissance', text: `${a.avgPower} W de moyenne, bien en endurance (visé ~${target} W).`, tone: 'ok' });
    } else if (r > D.powerHighRatio) note({ label: 'Puissance', text: `${a.avgPower} W de moyenne pour ~${target} W visés : plus dur que prévu.`, tone: 'warn', short: 'Puissance au-dessus du prévu' });
    else if (r < D.powerLowRatio && key) note({ label: 'Puissance', text: `${a.avgPower} W de moyenne pour ~${target} W visés : en dessous des cibles.`, tone: 'warn', short: 'Puissance sous les cibles' });
    else note({ label: 'Puissance', text: `${a.avgPower} W de moyenne pour ~${target} W visés : conforme.`, tone: 'ok' });
  }
  const zones = hrZones(profile.hrMax, hrBoundsPct);
  const zone = s ? targetHrZone(s) : null;
  const hrTarget = s ? expectedHr(s, zones) : null;
  const judgeHr = a.sport === 'run' || (a.sport === 'gravel' && (pct === null || !a.avgPower));
  if (s && zone && hrTarget && a.avgHr && judgeHr) {
    // Une seule zone visée : on la cite ; sinon, la FC moyenne attendue sur l'ensemble des blocs.
    const single = new Set(s.blocks.map((b) => b.target.hrZone).filter(Boolean)).size === 1;
    const z = zones[zone - 1];
    const low = single && z ? z.low : hrTarget - D.hrLowMarginBpm;
    const high = single && z?.high ? z.high : hrTarget + D.hrHighMarginBpm;
    const ref = single && z ? `la zone ${zone} (${z.low}–${z.high} bpm)` : `~${hrTarget} bpm attendus`;
    if (a.avgHr > high + D.hrHighMarginBpm) note({ label: 'Cœur', text: `${a.avgHr} bpm de moyenne pour ${ref} : plus intense que prévu.`, tone: 'warn', short: 'Cœur plus haut que prévu' });
    else if (key && a.avgHr < low - D.hrLowMarginBpm) note({ label: 'Cœur', text: `${a.avgHr} bpm de moyenne pour ${ref} : en dessous des cibles.`, tone: 'warn', short: 'Cœur sous les cibles' });
    else note({ label: 'Cœur', text: `${a.avgHr} bpm de moyenne pour ${ref} : conforme.`, tone: 'ok' });
  } else if (a.avgHr) {
    note({ label: 'Cœur', text: `${a.avgHr} bpm de moyenne.`, tone: 'muted' });
  }

  // Effort perçu.
  if (a.rpe) {
    const expected = s?.rpe;
    const tone: DebriefTone = expected && a.rpe >= expected + 2 ? 'warn' : 'muted';
    note({ label: 'Effort', text: `Ressenti ${a.rpe}/10${expected ? ` (visé ${expected}/10)` : ''}${tone === 'warn' ? ' : plus dur que prévu.' : '.'}`, tone, short: 'Ressenti plus dur que prévu' });
  }

  const intensityKnown = lines.some((l) => l.label === 'Puissance' || (l.label === 'Cœur' && l.tone !== 'muted'));
  const verdict: DebriefVerdict = worst === 'bad' ? 'gap' : worst === 'warn' ? 'watch' : missing.length && !intensityKnown && neededKpis(a).length ? 'incomplete' : 'ok';
  const firstIssue = lines.find((l) => l.tone === 'bad') ?? lines.find((l) => l.tone === 'warn');
  const headline =
    verdict === 'incomplete'
      ? `Complète la ${missing.map((k) => KPI_LABEL[k].split(' (')[0]).join(' et la ')} pour juger l’intensité.`
      : firstIssue
        ? `${firstIssue.short ?? firstIssue.label}.`
        : missing.length
          ? 'Conforme sur ce qui est mesuré.'
          : 'Séance conforme au prévu.';
  return { verdict, headline, lines, missing };
}

export const VERDICT_LABEL: Record<DebriefVerdict, string> = { ok: 'Conforme', watch: 'À surveiller', gap: 'Écart', incomplete: 'À compléter' };
