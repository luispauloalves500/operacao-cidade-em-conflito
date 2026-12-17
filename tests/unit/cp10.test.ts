import { describe, it, expect } from 'vitest';
import viteCfg from '../../vite.config';
import { WeaponState, weaponById, WEAPONS } from '../../src/combat/weapons';
import { hitZone, ZONE_MUL, markerFor } from '../../src/combat/gunplay';
import { arrivalFor, carPose, exitPoints, carAabb, REIN } from '../../src/game/reinforce';
import { CollisionWorld } from '../../src/world/collision';
import { makeActor } from '../../src/ai/tactical';
import { makeSuspect, limp, limpFactor, LIMP } from '../../src/ai/suspects';
import { SIDE_MISSIONS, SIDE_IDS, completeSide, sideBoost } from '../../src/game/sideMissions';
import { sanitizeSide } from '../../src/career/side';
import { newCareer, migrate, exportCareer, importCareer, CAREER_VERSION } from '../../src/career/career';
import { newRegions } from '../../src/career/regions';

describe('CP10 · M12 cartucho a cartucho e bombeamento', () => {
  it('recarrega 1 cartucho por vez (shellMs) até encher', () => {
    const w = new WeaponState(weaponById('m12')); expect(w.def.shellMs).toBeGreaterThan(0); w.mag = 2; w.reserve = 10;
    expect(w.startReload(0)).toBe(true); let t = 0; const mags: number[] = [];
    for (let i = 0; i < 80; i++) { t += 50; w.update(t, 0.05); mags.push(w.mag); }
    expect(w.mag).toBe(6); expect(w.reserve).toBe(6); expect(w.shellsLoaded).toBe(4); expect(w.phase).toBe('ready');
    // sobe de um em um (nunca pula 2 de uma vez)
    for (let i = 1; i < mags.length; i++) expect(mags[i] - mags[i - 1]).toBeLessThanOrEqual(1);
  });
  it('o gatilho interrompe a recarga quando já há cartucho', () => {
    const w = new WeaponState(weaponById('m12')); w.mag = 1; w.reserve = 10; w.startReload(0); w.update(700, 0.7); expect(w.mag).toBe(2); expect(w.phase).toBe('reloading');
    expect(w.trigger(800, true)).toBe('fired'); expect(w.interrupted).toBe(1); expect(w.mag).toBe(1); expect(w.phase).toBe('ready');
  });
  it('vazia: o gatilho não interrompe (precisa de ao menos 1 cartucho)', () => {
    const w = new WeaponState(weaponById('m12')); w.mag = 0; w.reserve = 5; w.startReload(0); expect(w.trigger(100, true)).toBe('blocked'); expect(w.phase).toBe('reloading');
  });
  it('bombeamento após o tiro (pumpProgress 0→1→0) e só na espingarda', () => {
    const w = new WeaponState(weaponById('m12')); expect(w.trigger(1000, true)).toBe('fired'); expect(w.pumpProgress(1000)).toBeGreaterThan(0); expect(w.pumpProgress(1000 + w.pumpDur / 2)).toBeCloseTo(0.5, 1); expect(w.pumpProgress(1000 + w.pumpDur + 1)).toBe(0);
    const c = new WeaponState(weaponById('cr5')); c.trigger(1000, true); expect(c.pumpProgress(1000)).toBe(0); expect(c.shellReload).toBe(false);
  });
  it('as outras armas mantêm a recarga de carregador inteira', () => {
    for (const d of WEAPONS.filter((x) => x.id !== 'm12')) { expect(d.shellMs).toBeUndefined(); const w = new WeaponState(d); w.mag = 0; w.startReload(0); w.update(d.reloadEmptyMs + 1, 0.016); expect(w.mag).toBe(d.magSize); }
  });
});

describe('CP10 · zona de perna', () => {
  it('perna < corpo < cabeça e marcador de corpo', () => {
    expect(hitZone(0.4, 1.78)).toBe('legs'); expect(hitZone(1.2, 1.78)).toBe('body'); expect(hitZone(1.7, 1.78)).toBe('head');
    expect(ZONE_MUL.legs).toBeLessThan(ZONE_MUL.body); expect(markerFor('legs', 'hurt')).toBe('body');
  });
  it('tiro na perna faz mancar (velocidade reduzida, passa com o tempo, acumula)', () => {
    const s = makeSuspect(makeActor(1, 'suspect', 'S', 0, 0, { skin: 0, shirt: 0, pants: 0, hair: 0 }, 100, 0), 0.5, true);
    expect(limpFactor(s)).toBe(1); limp(s); expect(limpFactor(s)).toBe(LIMP.mul); expect(s.limpT).toBe(LIMP.time); limp(s); expect(s.limpT).toBe(LIMP.time * 2); expect(s.legHits).toBe(2);
    s.limpT = 0; expect(limpFactor(s)).toBe(1);
  });
});

describe('CP10 · carro de reforço', () => {
  const f = { x: 10, z: 20, nx: 0, nz: 1 };
  it('vem pela rua e para a REIN.out m da fachada, desacelerando', () => {
    const a = arrivalFor(f, 1); expect(Math.hypot(a.sx - a.ex, a.sz - a.ez)).toBeCloseTo(REIN.approach, 3); expect(a.ez).toBeCloseTo(20 + REIN.out, 5);
    const p0 = carPose(a, 0), p1 = carPose(a, a.T * 0.5), p2 = carPose(a, a.T + 0.1); expect(p0.speed).toBeGreaterThan(p1.speed); expect(p2.done).toBe(true); expect(p2.speed).toBe(0);
    expect(p2.x).toBeCloseTo(a.ex, 5); expect(Math.abs(p2.yaw - a.yaw0)).toBeCloseTo(REIN.skid, 3); // derrapagem no fim
  });
  it('frente do carro aponta para onde ele anda (frente = −z local)', () => {
    const a = arrivalFor(f, 1); const fx = -Math.sin(a.yaw0), fz = -Math.cos(a.yaw0); const dx = a.ex - a.sx, dz = a.ez - a.sz, d = Math.hypot(dx, dz);
    expect(fx * dx / d + fz * dz / d).toBeCloseTo(1, 5);
  });
  it('desembarque do lado oposto ao jogador (carro vira cobertura)', () => {
    const pts = exitPoints(0, 0, 0, 4.9, 0, 0 + 0, 4); // carro em (0,0) apontando −z; jogador em x = −20
    const pts2 = exitPoints(0, 0, 0, 4.9, -20, 0, 4); expect(pts.length).toBe(4); for (const p of pts2) expect(p.x).toBeGreaterThan(1);
    const pts3 = exitPoints(0, 0, 0, 4.9, 20, 0, 3); for (const p of pts3) expect(p.x).toBeLessThan(-1);
  });
  it('caixa de colisão entra e sai do mundo (sem lixo)', () => {
    const w = new CollisionWorld(); const n0 = w.boxes.length; const b = carAabb(5, 5, 0.3, 4.9); const box = w.addRect(b.x0, b.z0, b.x1, b.z1, 0, 1.2, 'carro');
    expect(w.query(4, 4, 6, 6)).toContain(box); expect(w.remove(box)).toBe(true); expect(w.boxes.length).toBe(n0); expect(w.query(4, 4, 6, 6)).not.toContain(box); expect(w.remove(box)).toBe(false);
  });
});

describe('CP10 · missões secundárias regionais', () => {
  it('4 missões em 4 áreas diferentes (Orla, Industrial, Aurora, Centro Velho)', () => {
    expect(SIDE_MISSIONS.length).toBe(4); expect(new Set(SIDE_MISSIONS.map((m) => m.region)).size).toBe(4); expect(SIDE_IDS).toEqual(SIDE_MISSIONS.map((m) => m.id));
    expect(SIDE_MISSIONS.map((m) => m.region).sort()).toEqual(['aurora', 'centro', 'industrial', 'porto']);
    for (const m of SIDE_MISSIONS) { expect(m.evidence.length).toBeGreaterThan(0); expect(m.suspects.length).toBeGreaterThan(0); }
  });
  it('concluir: crime cai, confiança e presença sobem; XP/R$/PR na carreira; repetir rende metade', () => {
    const c = newCareer(1); const r0 = { ...c.regions.porto }; const x0 = c.xp, m0 = c.money, p0 = c.pr;
    const a = completeSide(c, 'cais', 'A'); expect(a.first).toBe(true); expect(c.regions.porto.crime).toBeLessThan(r0.crime - 5); expect(c.regions.porto.trust).toBeGreaterThan(r0.trust + 5); expect(c.regions.porto.presence).toBeGreaterThan(r0.presence);
    expect(c.xp - x0).toBe(a.xp); expect(c.money - m0).toBe(a.money); expect(c.pr - p0).toBe(a.pr); expect(c.side!.cais).toEqual({ done: 1, best: 'A' });
    const b = completeSide(c, 'cais', 'S'); expect(b.first).toBe(false); expect(b.xp).toBeLessThan(a.xp); expect(c.side!.cais).toEqual({ done: 2, best: 'S' });
  });
  it('impulso regional muito maior que zero e limitado a 0..100', () => {
    const r = newRegions(); r.centro.trust = 99; const d = sideBoost(r, 'centro', 'S', true); expect(d.trust).toBeGreaterThan(10); expect(r.centro.trust).toBe(100);
  });
  it('save: schema v4 mantido, campo side sobrevive export/import e saves antigos carregam sem ele', () => {
    expect(CAREER_VERSION).toBe(4); const c = newCareer(1); completeSide(c, 'deposito', 'B'); const back = importCareer(exportCareer(c)); expect(back.side!.deposito).toEqual({ done: 1, best: 'B' });
    const old = JSON.parse(exportCareer(newCareer(1))); delete old.side; const m = migrate(old); expect(m.side).toEqual({});
    expect(sanitizeSide({ cais: { done: 'x', best: 'Z' }, bogus: { done: 3 } })).toEqual({ cais: { done: 0, best: '' } });
  });
});

describe('CP10 · divisão do pacote', () => {
  it('vite.config separa three, mundo e campanha', () => {
    const b = (viteCfg as { build: { chunkSizeWarningLimit: number; rolldownOptions: { output: { codeSplitting: { groups: { name: string }[] } } } } }).build;
    expect(b.chunkSizeWarningLimit).toBe(600); expect(b.rolldownOptions.output.codeSplitting.groups.map((g) => g.name)).toEqual(['three', 'campanha', 'mundo']);
  });
});
