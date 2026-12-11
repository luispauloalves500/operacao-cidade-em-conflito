import { describe, it, expect } from 'vitest';
import { lighting, advance, clock, isNight, restUntilMorning, sunElevation, wrapHour } from '../../src/world/daynight';
import { newRegions, regionAt, applyOutcome, drift, sanitizeRegions, gangFraction, pedReaction, REGION_IDS } from '../../src/career/regions';
import { eventWeights, pickEvent, eventInterval, EVENT_SUBS } from '../../src/missions/streetEvents';
import { newCareer, migrate, importCareer, exportCareer, CAREER_VERSION, computeReward } from '../../src/career/career';
import { Occurrence } from '../../src/missions/occurrence';
import { Rng } from '../../src/util/rng';

describe('CP07 dia/noite', () => {
  it('relógio avança 1 min de jogo por segundo e dá a volta em 24h', () => {
    expect(advance(17, 60)).toBeCloseTo(18); expect(advance(23.5, 1440)).toBeCloseTo(23.5); expect(wrapHour(-1)).toBe(23); expect(clock(7.5)).toBe('07:30'); expect(clock(0)).toBe('00:00');
  });
  it('sol nasce às 6h, a pino ao meio-dia, abaixo do horizonte à meia-noite', () => {
    expect(sunElevation(12)).toBeCloseTo(1); expect(sunElevation(6)).toBeCloseTo(0); expect(sunElevation(0)).toBeLessThan(-0.9);
  });
  it('noite: postes acesos, faróis ligados, luz fraca; dia: o contrário', () => {
    const n = lighting(23), d = lighting(12);
    expect(n.night && n.headlights).toBe(true); expect(n.lamps).toBeGreaterThan(0.9); expect(d.lamps).toBeLessThan(0.05); expect(d.headlights).toBe(false);
    expect(n.sunIntensity).toBeLessThan(d.sunIntensity / 5); expect(n.hemiIntensity).toBeLessThan(d.hemiIntensity);
    const lum = (c: number[]) => c[0] + c[1] + c[2]; expect(lum(n.skyTop)).toBeLessThan(lum(d.skyTop) / 4); expect(lum(n.fog)).toBeLessThan(lum(d.fog) / 3);
    expect(Math.hypot(...d.sunDir)).toBeCloseTo(1); expect(d.sunDir[1]).toBeGreaterThan(0.8); expect(isNight(3)).toBe(true); expect(isNight(15)).toBe(false);
  });
  it('transição contínua (sem saltos bruscos entre minutos)', () => {
    for (let h = 0; h < 24; h += 1 / 60) { const a = lighting(h), b = lighting(h + 1 / 60); expect(Math.abs(a.sunIntensity - b.sunIntensity)).toBeLessThan(0.12); expect(Math.abs(a.hemiIntensity - b.hemiIntensity)).toBeLessThan(0.02); }
  });
  it('descanso em casa avança até a manhã seguinte', () => {
    expect(restUntilMorning(22)).toEqual({ hour: 7, days: 1 }); expect(restUntilMorning(3)).toEqual({ hour: 7, days: 0 }); expect(restUntilMorning(10).hour).toBeCloseTo(18);
  });
});

describe('CP07 índices regionais', () => {
  it('áreas por coordenada (quadrantes + setor sul + morro)', () => {
    expect(regionAt(-50, -50)).toBe('centro'); expect(regionAt(50, -50)).toBe('vila_nova'); expect(regionAt(-50, 50)).toBe('jardim'); expect(regionAt(50, 50)).toBe('porto');
    expect(regionAt(0, 200)).toBe('industrial'); expect(regionAt(30, -150)).toBe('morro');
  });
  it('boa nota reduz crime e sobe confiança/presença; civil ferido derruba a confiança', () => {
    const r = newRegions(); const c0 = r.porto.crime, t0 = r.porto.trust;
    applyOutcome(r, 'porto', { ok: true, grade: 'S', captured: 2, killed: 0, civHurt: 0, unjustified: 0 });
    expect(r.porto.crime).toBeLessThan(c0); expect(r.porto.trust).toBeGreaterThan(t0); expect(r.porto.presence).toBeGreaterThan(30);
    const t1 = r.porto.trust; applyOutcome(r, 'porto', { ok: true, grade: 'B', captured: 0, killed: 0, civHurt: 2, unjustified: 1 }); expect(r.porto.trust).toBeLessThan(t1 - 10);
    const c2 = r.jardim.crime; applyOutcome(r, 'jardim', { ok: false, grade: 'F', captured: 0, killed: 0, civHurt: 0, unjustified: 0 }); expect(r.jardim.crime).toBeGreaterThan(c2);
  });
  it('limites 0–100, deriva e efeitos (pedestres, efetivo do morro)', () => {
    const r = newRegions(); for (let i = 0; i < 50; i++) applyOutcome(r, 'morro', { ok: true, grade: 'S', captured: 5, killed: 0, civHurt: 0, unjustified: 0, special: true });
    expect(r.morro.crime).toBe(0); expect(r.morro.presence).toBe(100); expect(gangFraction(r.morro)).toBeCloseTo(0.55); expect(gangFraction(newRegions().morro)).toBeGreaterThan(0.9);
    drift(r, 24); expect(r.morro.presence).toBeLessThan(100);
    expect(pedReaction({ crime: 50, trust: 10, presence: 0 }).alarmMul).toBeGreaterThan(pedReaction({ crime: 50, trust: 90, presence: 0 }).alarmMul);
    const s = sanitizeRegions({ centro: { crime: 999, trust: 'x' }, lixo: 1 }); expect(s.centro.crime).toBe(100); expect(s.centro.trust).toBe(55); expect(Object.keys(s)).toEqual(REGION_IDS);
  });
});

describe('CP07 eventos de rua', () => {
  it('pesos seguem hora e índices', () => {
    const calm = { crime: 10, trust: 80, presence: 50 }, hot = { crime: 90, trust: 20, presence: 10 };
    expect(eventWeights(23, calm).perturbacao).toBeGreaterThan(eventWeights(14, calm).perturbacao * 3);
    expect(eventWeights(14, hot).veiculo).toBeGreaterThan(eventWeights(14, calm).veiculo * 2);
    expect(eventInterval(23, hot)).toBeLessThan(eventInterval(10, calm));
    const rng = new Rng(5); const seen = new Set<string>(); for (let i = 0; i < 200; i++) seen.add(pickEvent(rng, 22, hot)); expect(seen.size).toBe(EVENT_SUBS.length);
  });
  it('cada evento gera uma ocorrência jogável com objetivo, relatório e recompensa', () => {
    const site = { x: 10, z: 10, nx: 0, nz: 1, name: 'Rua das Flores' } as never;
    for (const sub of EVENT_SUBS) {
      const o = new Occurrence(site, 3, 0.15, 'evento', sub);
      expect(o.name).toContain('Rua'); expect(o.objective().sub.length).toBeGreaterThan(5);
      if (sub === 'ferido') { expect(o.victims.length).toBe(1); expect(o.suspects.length).toBe(0); o.victims[0].attended = true; }
      else { expect(o.suspects.length).toBe(sub === 'briga' ? 2 : 1); for (const s of o.suspects) { s.state = 'cuffed'; s.frisk = 'clean'; } }
      o.update(0.1, 10, 12, true); expect(o.phase).toBe('report'); expect(o.submitReport()).toBe(true);
      const sc = o.score(); expect(sc.grade).not.toBe('F'); expect(sc.lines.join(' ')).toContain('Suspeitos');
    }
    const rw = computeReward({ kind: 'evento', grade: 'A', total: 90, failed: false, conduct: { unjustified: 0, civiliansHurt: 0, friendlyFire: 0, botsDown: 0 } });
    expect(rw.xp).toBe(100); expect(rw.money).toBe(100); expect(rw.pr).toBeGreaterThan(0);
  });
});

describe('CP07 save schema 3', () => {
  it('nova carreira já é v3 com mundo e regiões', () => {
    const c = newCareer(1); expect(CAREER_VERSION).toBeGreaterThanOrEqual(3); expect(c.world).toEqual({ hour: 17, day: 1 }); expect(c.regions.morro.crime).toBe(85); expect(c.progress.evento.done).toBe(0);
  });
  it('migra v2 → v3 preservando a carreira e criando mundo/regiões', () => {
    const v2 = { game: 'occ', schemaVersion: 2, created: 5, xp: 900, rank: 1, money: 4321, pr: 77, reputation: 61, owned: ['mobilia'], progress: { abordagem: { done: 3 } }, safe: { place: 'residencia' } };
    const c = migrate(v2, 10); expect(c.schemaVersion).toBe(CAREER_VERSION); expect(c.money).toBe(4321); expect(c.rank).toBe(1); expect(c.owned).toEqual(['mobilia']); expect(c.progress.abordagem.done).toBe(3);
    expect(c.world.hour).toBe(17); expect(c.regions.centro.crime).toBe(45); expect(c.safe.place).toBe('residencia');
  });
  it('round-trip v3 preserva hora, dia e índices', () => {
    const c = newCareer(1); c.world = { hour: 22.25, day: 4 }; c.regions.porto.crime = 12.5; const d = importCareer(exportCareer(c));
    expect(d.world).toEqual({ hour: 22.25, day: 4 }); expect(d.regions.porto.crime).toBe(12.5);
    expect(() => migrate({ game: 'occ', schemaVersion: CAREER_VERSION + 1 })).toThrow();
  });
});

import { generateExpansion, nextLod, rectDist, LOD, EXP_DEPTH } from '../../src/world/sectorGen';
import { generateLayout } from '../../src/world/layout';
describe('CP07 expansão por setores', () => {
  const L = generateLayout(1408); const E = generateExpansion(L);
  it('4 setores ao sul, determinísticos, avenidas contínuas com o bairro', () => {
    expect(E.sectors.length).toBe(4); expect(E.z0).toBe(L.bounds); expect(E.z1).toBe(L.bounds + EXP_DEPTH);
    expect(JSON.stringify(generateExpansion(generateLayout(1408)))).toBe(JSON.stringify(E));
    const zr = L.roads.filter((r) => r.axis === 'z'); for (const r of zr) expect(E.roads.some((q) => q.axis === 'z' && q.x0 === r.x0 && q.x1 === r.x1 && q.z0 === L.bounds)).toBe(true);
    const nb = E.sectors.reduce((s, x) => s + x.buildings.length, 0); expect(nb).toBeGreaterThan(40);
    for (const s of E.sectors) for (const b of s.buildings) { const mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2; expect(mx >= s.rect.x0 && mx < s.rect.x1 && mz >= s.rect.z0 && mz < s.rect.z1).toBe(true);
      for (const r of E.roads) expect(b.x1 <= r.x0 + 0.01 || b.x0 >= r.x1 - 0.01 || b.z1 <= r.z0 + 0.01 || b.z0 >= r.z1 - 0.01).toBe(true); } // prédio nunca na rua
  });
  it('LOD com histerese: off→lo→hi (só com detalhe pronto) e volta sem oscilar', () => {
    expect(nextLod('off', LOD.load + 1, false)).toBe('off'); expect(nextLod('off', LOD.load - 1, false)).toBe('lo');
    expect(nextLod('lo', LOD.unload - 1, false)).toBe('lo'); expect(nextLod('lo', LOD.unload + 1, false)).toBe('off');
    expect(nextLod('lo', LOD.hiIn - 1, false)).toBe('lo'); expect(nextLod('lo', LOD.hiIn - 1, true)).toBe('hi');
    expect(nextLod('hi', (LOD.hiIn + LOD.hiOut) / 2, true)).toBe('hi'); expect(nextLod('hi', LOD.hiOut + 1, true)).toBe('lo');
    // oscilação em torno do limiar não troca de estado a cada passo
    let s: 'off' | 'lo' | 'hi' = 'hi', swaps = 0; for (let i = 0; i < 100; i++) { const d = LOD.hiIn + 10 + Math.sin(i) * 8; const n = nextLod(s, d, true); if (n !== s) swaps++; s = n; } expect(swaps).toBe(0);
    expect(LOD.prep).toBeGreaterThan(LOD.hiIn); expect(LOD.unload).toBeGreaterThan(LOD.load); expect(rectDist(0, 0, { x0: -1, z0: -1, x1: 1, z1: 1 })).toBe(0); expect(rectDist(0, 10, { x0: -1, z0: -1, x1: 1, z1: 1 })).toBe(9);
  });
});
describe('CP07 residência (bug do tapete)', () => {
  it('reforma e mobília nascem ocultas', async () => {
    const { buildResidencia } = await import('../../src/world/residencia'); const { CollisionWorld } = await import('../../src/world/collision');
    const b = L0.buildings.find((q) => q.special === 'residencia')!; const r = buildResidencia(b, L0.residencia, new CollisionWorld(8));
    expect(r.reform.visible).toBe(false); expect(r.extra.visible).toBe(false);
  });
});
const L0 = generateLayout(1408);
