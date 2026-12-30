import { describe, expect, it } from 'vitest';
import { debriefSession, expectedFtpPct, missingKpis, needsDebrief, targetHrZone } from './debrief';
import type { Activity, Block, PlannedSession, Profile } from './types';

const profile: Profile = { ftp: 250, hrMax: 190, hrRest: 50, vo2max: 55 };
const block = (label: string, sec: number, target: Block['target'], repeat = 1, recoverySec?: number): Block => ({ id: label, label, repeat, durationSec: sec, recoverySec, target });
const session = (over: Partial<PlannedSession>): PlannedSession =>
  ({ id: 's', date: '2026-12-15', title: 'Séance', sport: 'gravel', type: 'x', environment: 'indoor', targetDurationMin: 60, blocks: [], priority: 'optional', status: 'done', origin: 'generated', createdAt: 0, updatedAt: 0, ...over }) as PlannedSession;
const act = (over: Partial<Activity>): Activity => ({ id: 'a', source: 'intervals', sport: 'gravel', environment: 'indoor', date: '2026-12-15', durationSec: 3600, ...over });

// Sweet spot : 10' échauffement 55-65 %, 3 × 10' à 88-93 % (5' récup), 10' retour au calme 50-60 %.
const sweetSpot = session({
  priority: 'key',
  blocks: [block('Échauffement', 600, { ftpPct: [55, 65] }), block('Sweet spot', 600, { ftpPct: [88, 93] }, 3, 300), block('Retour', 600, { ftpPct: [50, 60] })],
});

describe('débrief : qualité de la séance face au prévu', () => {
  it('puissance moyenne visée par les blocs, récupérations comprises', () => {
    // échauffement 600 s × 60 + 3 × 600 s × 90,5 + 2 récup × 300 s × 50 + retour 600 s × 55 = 261 900 / 3 600 s = 72,75 %
    expect(expectedFtpPct(sweetSpot)).toBeCloseTo(72.75, 2);
  });

  it('home-trainer conforme, plus dur que prévu, en dessous des cibles', () => {
    expect(debriefSession(act({ avgPower: 182, avgHr: 140 }), sweetSpot, profile)).toMatchObject({ verdict: 'ok', missing: [] });
    const hard = debriefSession(act({ avgPower: 205, avgHr: 150 }), sweetSpot, profile);
    expect(hard.verdict).toBe('watch');
    expect(hard.lines.find((l) => l.label === 'Puissance')?.text).toContain('plus dur que prévu');
    expect(debriefSession(act({ avgPower: 150, avgHr: 130 }), sweetSpot, profile).lines.find((l) => l.label === 'Puissance')?.text).toContain('en dessous');
  });

  it('home-trainer sans watts ni FC : à compléter, la pastille reste jusqu’au débrief', () => {
    const a = act({});
    const d = debriefSession(a, sweetSpot, profile);
    expect(d).toMatchObject({ verdict: 'incomplete', missing: ['avgPower', 'avgHr'] });
    expect(d.headline).toContain('puissance moyenne');
    expect(needsDebrief(a)).toBe(true);
    expect(needsDebrief({ ...a, reviewedAt: 1 })).toBe(false);
    expect(needsDebrief({ ...a, source: 'manual' })).toBe(false);
  });

  it('endurance au home-trainer : au-dessus de la Z2, c’est à surveiller', () => {
    const endu = session({ blocks: [block('Endurance', 3600, { ftpPct: [60, 72] })] });
    expect(debriefSession(act({ avgPower: 170, avgHr: 130 }), endu, profile).verdict).toBe('ok');
    expect(debriefSession(act({ avgPower: 200, avgHr: 150 }), endu, profile).verdict).toBe('watch');
  });

  it('dehors et course : la FC face à la zone visée ; seule la FC est demandée', () => {
    const outdoor = session({ environment: 'outdoor', targetDurationMin: 150, blocks: [block('Endurance', 9000, { hrZone: 2 })] });
    expect(missingKpis(act({ environment: 'outdoor' }))).toEqual(['avgHr']);
    expect(targetHrZone(outdoor)).toBe(2);
    // Z2 = 60–70 % de 190 = 114–133 bpm.
    expect(debriefSession(act({ environment: 'outdoor', durationSec: 150 * 60, avgHr: 125 }), outdoor, profile).verdict).toBe('ok');
    const hot = debriefSession(act({ environment: 'outdoor', durationSec: 150 * 60, avgHr: 145 }), outdoor, profile);
    expect(hot.lines.find((l) => l.label === 'Cœur')?.text).toBe('145 bpm de moyenne pour la zone 2 (114–133 bpm) : plus intense que prévu.');
    expect(hot.headline).toBe('Cœur plus haut que prévu.');
    expect(missingKpis(act({ sport: 'run', environment: 'outdoor' }))).toEqual(['avgHr']);
    expect(missingKpis(act({ sport: 'football', environment: 'outdoor' }))).toEqual([]);
  });

  it('durée : complète, un peu courte, écourtée', () => {
    const s = session({ targetDurationMin: 120, environment: 'outdoor' });
    const v = (min: number) => debriefSession(act({ environment: 'outdoor', durationSec: min * 60, avgHr: 120 }), s, profile);
    expect(v(115).lines[0].text).toMatch(/^Complète/);
    expect(v(100)).toMatchObject({ verdict: 'watch' });
    expect(v(70)).toMatchObject({ verdict: 'gap', headline: 'Séance écourtée.' });
  });

  it('sortie longue avec du seuil : la FC est jugée sur la moyenne attendue de tous les blocs', () => {
    const mixed = session({
      environment: 'outdoor',
      targetDurationMin: 120,
      blocks: [block('Endurance', 5400, { hrZone: 2 }), block('Seuil', 360, { hrZone: 4 }, 4, 240)],
    });
    // Z2 = 114–133, Z4 = 152–171, Z1 = 95–114 : (5400×123,5 + 1440×161,5 + 720×104,5) / 7560 ≈ 129 bpm.
    const ok = debriefSession(act({ environment: 'outdoor', durationSec: 7200, avgHr: 134 }), mixed, profile);
    expect(ok.lines.find((l) => l.label === 'Cœur')?.text).toBe('134 bpm de moyenne pour ~129 bpm attendus : conforme.');
    expect(debriefSession(act({ environment: 'outdoor', durationSec: 7200, avgHr: 142 }), mixed, profile).verdict).toBe('watch');
  });
});
