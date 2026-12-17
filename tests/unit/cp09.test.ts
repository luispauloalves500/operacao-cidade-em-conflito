// CP09 — combate FPS: espingarda e chumbos, zonas de acerto/hitmarkers, indicador de dano, orçamento de efeitos,
// IA com intensidade (cadência, agressividade, flanqueio) e ondas dos confrontos.
import { describe, it, expect } from 'vitest';
import { WEAPONS, weaponById, WeaponState } from '../../src/combat/weapons';
import { sanitizeLoadout, weaponIds, PRIMARY_LABEL } from '../../src/combat/loadout';
import { pelletOffsets, pelletDamage, hitZone, ZONE_MUL, markerFor, damageAngle, crosshairGap, intensityParams, sanitizeIntensity, INTENSITIES, FX_BUDGET } from '../../src/combat/gunplay';
import { newCareer, allowedPrimary, buy } from '../../src/career/career';
import { SHOP } from '../../src/career/shop';
import { sanitize as sanitizeSettings } from '../../src/core/settings';
import { CollisionWorld } from '../../src/world/collision';
import { Rng } from '../../src/util/rng';
import { makeActor, type Target } from '../../src/ai/tactical';
import { makeSuspect, updateSuspect, flankPoint, type SuspectEvent, type SuspectCtx } from '../../src/ai/suspects';
import { waveSpec, FF_SITES, FF_NAME } from '../../src/game/firefight';

const look = { skin: 1, shirt: 2, pants: 3, hair: 4 };
const tgt = (x: number, z: number, id = 0): Target => ({ id, x, y: 0, z, alive: true, crouch: false, moving: false, isPlayer: id === 0 });
const sus = (x: number, z: number, ag = 0.8) => { const a = makeActor(1, 'suspect', 'S', x, z, look); a.y = 0; const s = makeSuspect(a, ag, true); s.state = 'fight'; return s; };

describe('CP09 · espingarda M12 e chumbos', () => {
  it('M12 Tática: espingarda cal. 12 com 8 chumbos, semi, carregador de 6, alcance curto', () => {
    const m = weaponById('m12'); expect(m.category).toBe('espingarda'); expect(m.pellets).toBe(8); expect(m.auto).toBe(false); expect(m.magSize).toBe(6); expect(m.range).toBeLessThan(60);
    expect(m.damage * m.pellets!).toBeGreaterThan(weaponById('cr5').damage * 3); expect(WEAPONS.map((w) => w.id)).toEqual(['pt9', 'cr5', 'sm7', 'et1', 'm12']);
  });
  it('chumbos: n offsets dentro do cone, espalhados (não todos iguais)', () => {
    const r = new Rng(5); const o = pelletOffsets(8, 0.075, () => r.next()); expect(o).toHaveLength(8);
    for (const p of o) expect(Math.hypot(p.dx, p.dy)).toBeLessThanOrEqual(0.075 + 1e-9);
    const angles = new Set(o.slice(1).map((p) => Math.round(Math.atan2(p.dy, p.dx) * 2))); expect(angles.size).toBeGreaterThanOrEqual(5);
  });
  it('dano por chumbo cai com a distância (forte de perto)', () => { expect(pelletDamage(15, 3, 40)).toBe(15); expect(pelletDamage(15, 25, 40)).toBeLessThan(8); expect(pelletDamage(15, 80, 40)).toBeGreaterThan(0); });
  it('loadout e carreira: M12 como arma principal após compra na loja', () => {
    expect(PRIMARY_LABEL.m12).toMatch(/M12/); expect(sanitizeLoadout({ primary: 'm12' }).primary).toBe('m12'); expect(weaponIds({ ...sanitizeLoadout({}), primary: 'm12' })).toEqual(['pt9', 'm12', 'et1']);
    const c = newCareer(1); expect(allowedPrimary(c)).not.toContain('m12'); expect(SHOP.some((i) => i.id === 'm12')).toBe(true);
    c.pr = 999; c.money = 99999; expect(buy(c, 'm12')).toBe('ok'); expect(allowedPrimary(c)).toContain('m12');
  });
  it('espingarda dispara uma vez por clique (semi) e recarrega', () => { const w = new WeaponState(weaponById('m12')); expect(w.trigger(0, true)).toBe('fired'); expect(w.trigger(100, true)).toBe('idle'); expect(w.mag).toBe(5); expect(w.startReload(1000)).toBe(true); w.update(4000, 0.1); expect(w.mag).toBe(6); });
});

describe('CP09 · acertos, hitmarkers e HUD', () => {
  it('zona de acerto: cabeça (×2), corpo, pernas (×0,75)', () => {
    expect(hitZone(1.7, 1.78)).toBe('head'); expect(hitZone(1.1, 1.78)).toBe('body'); expect(hitZone(0.5, 1.78)).toBe('legs'); expect(hitZone(1.7, 1.78, true)).toBe('body');
    expect(ZONE_MUL.head).toBe(2); expect(ZONE_MUL.legs).toBeLessThan(1);
  });
  it('hitmarker: neutralização > cabeça > corpo', () => { expect(markerFor('head', 'hurt')).toBe('head'); expect(markerFor('body', 'hurt')).toBe('body'); expect(markerFor('body', 'down')).toBe('kill'); expect(markerFor('head', 'down')).toBe('kill'); });
  it('indicador de dano: frente 0, direita +90°, esquerda −90°, atrás ±180° (qualquer yaw)', () => {
    expect(damageAngle(0, 0, 0, 0, -10)).toBeCloseTo(0); expect(damageAngle(0, 0, 0, 10, 0)).toBeCloseTo(Math.PI / 2); expect(damageAngle(0, 0, 0, -10, 0)).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(damageAngle(0, 0, 0, 0, 10))).toBeCloseTo(Math.PI); expect(damageAngle(5, 5, Math.PI / 2, -5, 5)).toBeCloseTo(0);
  });
  it('mira dinâmica: abre com a dispersão e fecha mirando (ADS)', () => {
    const w = new WeaponState(weaponById('cr5')); const hip = crosshairGap(w.spread(0, 1), 85, 720), ads = crosshairGap(w.spread(1, 0), 85 * 0.6, 720); expect(hip).toBeGreaterThan(ads);
    expect(crosshairGap(weaponById('m12').spreadHip, 85, 720)).toBeGreaterThan(crosshairGap(weaponById('pt9').spreadHip, 85, 720));
  });
  it('orçamento dos efeitos: pools fixos (traçantes/clarões) em ≤ 4 draw calls', () => { expect(FX_BUDGET.tracers).toBeGreaterThanOrEqual(32); expect(FX_BUDGET.flashes).toBeGreaterThanOrEqual(16); expect(FX_BUDGET.drawCalls).toBeLessThanOrEqual(4); });
});

describe('CP09 · IA e intensidade de ação', () => {
  it('Tático = comportamento original; Ação/Intenso escalam agressividade, cadência, flanqueio e reforços', () => {
    const t = intensityParams('tatico'), a = intensityParams('acao'), i = intensityParams('intenso');
    expect(t).toEqual({ aggr: 1, fireRate: 1, accuracy: 1, armedChance: 0, flank: 0, reinforce: 1 });
    expect(a.fireRate).toBeGreaterThan(1); expect(i.fireRate).toBeGreaterThan(a.fireRate); expect(i.flank).toBeGreaterThan(a.flank); expect(i.armedChance).toBeGreaterThan(a.armedChance); expect(i.reinforce).toBe(3);
    expect(INTENSITIES).toEqual(['tatico', 'acao', 'intenso']); expect(sanitizeIntensity('x')).toBe('tatico');
    expect(sanitizeSettings({ intensity: 'intenso' }).intensity).toBe('intenso'); expect(sanitizeSettings({ intensity: 'lol' }).intensity).toBeUndefined();
  });
  const fire = (act?: SuspectCtx['act']) => { const w = new CollisionWorld(); const s = sus(0, 0); const ctx: SuspectCtx = { world: w, rng: new Rng(11), targets: [tgt(0, 14)], bounds: 500, ...(act ? { act } : {}) }; const out: SuspectEvent[] = []; for (let t = 0; t < 12; t += 1 / 30) updateSuspect(s, 1 / 30, ctx, out); return out.filter((e) => e.type === 'shot').length; };
  it('suspeito em combate atira em rajadas; no Intenso a cadência é maior', () => { const base = fire(); const hot = fire(intensityParams('intenso')); expect(base).toBeGreaterThanOrEqual(6); expect(hot).toBeGreaterThan(base * 1.3); });
  it('cobertura e flanqueio: atrás de um muro, troca de cobertura para um ponto lateral', () => {
    const w = new CollisionWorld(); for (let k = -4; k <= 4; k++) w.addRect(k * 5 - 1, 4, k * 5 + 1, 4.6, 0, 1.2, 'muro');
    const s = sus(0, 2); const ctx: SuspectCtx = { world: w, rng: new Rng(3), targets: [tgt(0, 18)], bounds: 500, act: { ...intensityParams('intenso'), flank: 1 } }; const out: SuspectEvent[] = [];
    for (let t = 0; t < 20; t += 1 / 30) updateSuspect(s, 1 / 30, ctx, out);
    expect((s.coverUses ?? 0)).toBeGreaterThanOrEqual(1); expect((s.flanks ?? 0)).toBeGreaterThanOrEqual(1); expect(out.some((e) => e.type === 'shot')).toBe(true);
    const fp = flankPoint({ x: 0, z: 0 }, { x: 0, z: 20 }, 1); expect(Math.abs(fp.x)).toBeCloseTo(6); expect(fp.z).toBeCloseTo(2);
  });
});

describe('CP09 · confrontos armados', () => {
  it('3 confrontos: Orla do Porto, Setor Industrial, Jardim Aurora', () => { expect(FF_SITES).toEqual(['orla', 'industrial', 'aurora']); expect(FF_NAME.orla).toMatch(/Orla/); expect(FF_NAME.industrial).toMatch(/Industrial/); expect(FF_NAME.aurora).toMatch(/Aurora/); });
  it('ondas: todos armados e agressivos; reforços crescem com a onda e a intensidade (máx. 7)', () => {
    for (const k of FF_SITES) { const w1 = waveSpec(k, 1); expect(w1.length).toBeGreaterThanOrEqual(3); expect(w1.every((s) => s.armed && (s.aggr ?? 0) >= 0.78)).toBe(true); expect(waveSpec(k, 3, 3).length).toBeGreaterThan(w1.length); expect(waveSpec(k, 9, 3).length).toBeLessThanOrEqual(7); }
    expect(waveSpec('industrial', 1).filter((s) => 'o' in s.at && s.at.o < 0).length).toBe(2); // dois lá dentro (CQB)
  });
});
