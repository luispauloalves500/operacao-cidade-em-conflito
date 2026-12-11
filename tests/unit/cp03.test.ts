import { describe, it, expect } from 'vitest';
import { generateLayout, SIDEWALK_H } from '../../src/world/layout';
import { CollisionWorld, rayCircles } from '../../src/world/collision';
import { Vehicle } from '../../src/vehicles/vehicle';
import { Rng } from '../../src/util/rng';
import { Vitals } from '../../src/combat/status';
import { DEFAULT_LOADOUT, sanitizeLoadout, weaponIds, speedMul, armorValue, saveLoadout, loadLoadout } from '../../src/combat/loadout';
import { WEAPONS, weaponById } from '../../src/combat/weapons';
import { makeActor, complianceChance, findCover, los, lineBlockedByFriends, type Target } from '../../src/ai/tactical';
import { makeSuspect, yellAt, updateSuspect, canCuff, cuff, stun, hitSuspect, isThreat, type SuspectEvent, type SuspectCtx } from '../../src/ai/suspects';
import { Squad, type SquadCtx, type SquadEvent } from '../../src/ai/squad';
import { Occurrence } from '../../src/missions/occurrence';

const look = { skin: 1, shirt: 2, pants: 3, hair: 4 };
const tgt = (x: number, z: number, id = 0): Target => ({ id, x, y: 0, z, alive: true, crouch: false, moving: false, isPlayer: id === 0 });
const sus = (x: number, z: number, ag = 0.5, armed = true) => { const a = makeActor(1, 'suspect', 'S', x, z, look); a.y = 0; return makeSuspect(a, ag, armed); };
const sctx = (w: CollisionWorld, targets: Target[], seed = 3): SuspectCtx => ({ world: w, rng: new Rng(seed), targets, bounds: 500 });
const step = (fn: (dt: number) => void, secs: number) => { for (let t = 0; t < secs; t += 1 / 30) fn(1 / 30); };

describe('CP03 · Equipamento e saúde', () => {
  it('colete absorve dano e se desgasta; capacete reduz tiro na cabeça', () => {
    const a = new Vitals(100, 50); const d = a.damage(30); expect(d).toBeCloseTo(12); expect(a.armor).toBeLessThan(50);
    const n = new Vitals(100, 0); expect(n.damage(30)).toBe(30);
    expect(new Vitals(100, 0, true).damage(20, true)).toBeLessThan(new Vitals(100, 0, false).damage(20, true));
    n.heal(100); expect(n.hp).toBe(100); n.damage(500); expect(n.alive).toBe(false); expect(n.heal(10)).toBe(0); n.revive(40); expect(n.hp).toBe(40);
  });
  it('loadout: sanitiza, ordena armas, pesa na velocidade e persiste', () => {
    const l = sanitizeLoadout({ primary: 'bazuca', flashbangs: 9, medkits: -3, armor: 'pesado', helmet: 'x' });
    expect(l.primary).toBe(DEFAULT_LOADOUT.primary); expect(l.flashbangs).toBe(2); expect(l.medkits).toBe(0); expect(l.armor).toBe('pesado'); expect(l.helmet).toBe(true);
    expect(weaponIds({ ...l, primary: 'sm7', lessLethal: true })).toEqual(['pt9', 'sm7', 'et1']); expect(weaponIds({ ...l, primary: 'nenhuma', lessLethal: false })).toEqual(['pt9']);
    expect(speedMul({ ...l, armor: 'pesado' })).toBeLessThan(speedMul({ ...l, armor: 'leve' })); expect(armorValue(l)).toBe(100);
    const m = new Map<string, string>(); const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    saveLoadout({ ...l, primary: 'sm7' }, st); expect(loadLoadout(st).primary).toBe('sm7');
  });
  it('SM-7 e ET-1 (menos letal: sem dano, atordoa, curto alcance)', () => {
    expect(weaponById('sm7').category).toBe('submetralhadora'); const e = weaponById('et1'); expect(e.damage).toBe(0); expect(e.stun).toBeGreaterThan(3); expect(e.range).toBeLessThan(15);
    expect(WEAPONS.every((w) => /^[A-Z]{2}-\d /.test(w.name))).toBe(true);
  });
});

describe('CP03 · Rendição e prisão', () => {
  it('chance de rendição cresce com pressão/ferimento/atordoamento e cai em combate', () => {
    const base = { officersInSight: 1, hpRatio: 1, stunned: false, aimedAt: false, fighting: false, yells: 0, weight: 1 };
    const c = complianceChance(base);
    expect(complianceChance({ ...base, officersInSight: 4 })).toBeGreaterThan(c); expect(complianceChance({ ...base, hpRatio: 0.3 })).toBeGreaterThan(c);
    expect(complianceChance({ ...base, stunned: true })).toBeGreaterThan(c); expect(complianceChance({ ...base, fighting: true })).toBeLessThan(c);
    expect(complianceChance({ ...base, officersInSight: 9, stunned: true, hpRatio: 0, aimedAt: true, yells: 9 })).toBeLessThanOrEqual(0.95);
  });
  it('rendição: larga a arma (prova), mãos ao alto → ajoelha → algema', () => {
    const w = new CollisionWorld(); const s = sus(0, 0, 0.2); const ctx = sctx(w, [tgt(0, 6), tgt(2, 6, 1), tgt(-2, 6, 2)]);
    s.vitals.hp = 40; let r = 'refuse'; for (let i = 0; i < 12 && r !== 'comply'; i++) r = yellAt(s, ctx, true);
    expect(r).toBe('comply'); expect(s.state).toBe('surrender'); expect(canCuff(s)).toBe(false);
    const ev: SuspectEvent[] = []; step((dt) => updateSuspect(s, dt, ctx, ev), 1.5);
    expect(ev.some((e) => e.type === 'drop')).toBe(true); expect(s.hasWeapon).toBe(false); expect(s.state).toBe('kneel'); expect(s.pose).toBe('kneel');
    expect(canCuff(s)).toBe(true); expect(cuff(s)).toBe(true); expect(s.state).toBe('cuffed'); expect(yellAt(s, ctx, true)).toBe('none');
  });
  it('atordoado pode ser algemado; dano zera → neutralizado (sem algema)', () => {
    const w = new CollisionWorld(); const s = sus(0, 0); stun(s, 4); expect(canCuff(s)).toBe(true);
    const s2 = sus(0, 0); expect(hitSuspect(s2, 500)).toBe('down'); expect(s2.state).toBe('down'); expect(canCuff(s2)).toBe(false); void w;
  });
  it('suspeito agressivo reage e atira com visão, mas não através de parede', () => {
    const open = new CollisionWorld(); const s = sus(0, 0, 1); const ctx = sctx(open, [tgt(0, 12)]); const ev: SuspectEvent[] = [];
    step((dt) => updateSuspect(s, dt, ctx, ev), 6); expect(isThreat(s) || s.state === 'fight').toBe(true); expect(ev.filter((e) => e.type === 'shot').length).toBeGreaterThan(0);
    const walled = new CollisionWorld(); walled.addRect(-30, 5, 30, 5.4, 0, 4, 'muro'); const s2 = sus(0, 0, 1); s2.state = 'fight'; const ev2: SuspectEvent[] = [];
    step((dt) => updateSuspect(s2, dt, sctx(walled, [tgt(0, 12)]), ev2), 6); expect(ev2.filter((e) => e.type === 'shot').length).toBe(0);
  });
});

describe('CP03 · Cobertura e fogo amigo', () => {
  it('encontra cobertura atrás de mureta: corpo protegido, cabeça com ângulo', () => {
    const w = new CollisionWorld(); w.addRect(-1.5, -2.4, 1.5, -2.0, 0, 1.2, 'mureta');
    const c = findCover(w, 0, 0, 0, -15)!; expect(c).toBeTruthy();
    expect(los(w, c.x, 0.9, c.z, 0, 1.2, -15)).toBe(false); expect(c.z).toBeGreaterThan(-2.0);
  });
  it('linha de tiro bloqueada por aliado; livre sem ninguém no caminho', () => {
    expect(lineBlockedByFriends(0, 0, 0, -20, [{ x: 0.3, z: -8 }])).toBe(true);
    expect(lineBlockedByFriends(0, 0, 0, -20, [{ x: 3, z: -8 }, { x: 0, z: 5 }])).toBe(false);
  });
  it('bala para na viatura (raio × círculos do veículo)', () => {
    const v = new Vehicle(); v.recover({ x: 0, z: -10, yaw: 0 }); const o = { x: 0, y: 1, z: 0 }, d = { x: 0, y: 0, z: -1 };
    const t = rayCircles(o, d, 100, v.circles().map((c) => ({ ...c, h: 1.45 })), 0.15); expect(t).not.toBeNull(); expect(t!).toBeGreaterThan(5); expect(t!).toBeLessThan(10);
    expect(rayCircles({ x: 0, y: 2.5, z: 0 }, d, 100, v.circles().map((c) => ({ ...c, h: 1.45 })), 0.15)).toBeNull(); // passa por cima
  });
});

function squadCtx(w: CollisionWorld, px: number, pz: number, extra: Partial<SquadCtx> = {}): SquadCtx {
  return { world: w, rng: new Rng(5), bounds: 500, player: { x: px, y: 0, z: pz, yaw: 0, alive: true, inCar: false }, suspects: [], victims: [], civilians: [], suspectCtx: sctx(w, [tgt(px, pz)]), profile: 'apoio', ...extra };
}
const mkSquad = () => new Squad([0, 1, 2].map((i) => { const a = makeActor(10 + i, 'officer', 'B' + i, i, 3, look, 100, 50); a.y = 0; return Squad.makeBot(a, i); }));

describe('CP03 · Equipe (3 bots)', () => {
  it('seguem o jogador pela trilha em formação', () => {
    const w = new CollisionWorld(); const sq = mkSquad(); const ev: SquadEvent[] = []; let pz = 0;
    sq.resetTrail(0, 0); step((dt) => { pz -= 4 * dt; sq.pushTrail(0, pz); sq.update(dt, squadCtx(w, 0, pz), ev); }, 6);
    for (const b of sq.bots) { const d = Math.hypot(b.x, b.z - pz); expect(d).toBeLessThan(8); expect(d).toBeGreaterThan(0.8); }
  });
  it('nunca presos: bot cercado por paredes reaparece perto do jogador', () => {
    const w = new CollisionWorld(); w.addRect(18, 18, 22, 18.4, 0, 3); w.addRect(18, 21.6, 22, 22, 0, 3); w.addRect(18, 18, 18.4, 22, 0, 3); w.addRect(21.6, 18, 22, 22, 0, 3);
    const sq = mkSquad(); const b = sq.bots[0]; b.x = 20; b.z = 20; const ev: SquadEvent[] = [];
    sq.resetTrail(0, 10); for (let z = 10; z >= 0; z -= 0.5) sq.pushTrail(0, z);
    step((dt) => sq.update(dt, squadCtx(w, 0, 0, { inView: () => false }), ev), 10);
    expect(ev.some((e) => e.type === 'teleport' && e.bot === b)).toBe(true); expect(Math.hypot(b.x, b.z)).toBeLessThan(16);
  });
  it('ordens: aguardar mantém posição; empilhar 2× no mesmo ponto vira entrar', () => {
    const w = new CollisionWorld(); const sq = mkSquad(); sq.order('hold'); const p0 = sq.bots.map((b) => [b.x, b.z]); const ev: SquadEvent[] = [];
    step((dt) => sq.update(dt, squadCtx(w, 0, -20), ev), 2); sq.bots.forEach((b, i) => expect(Math.hypot(b.x - p0[i][0], b.z - p0[i][1])).toBeLessThan(0.6));
    expect(sq.order('stack', { x: 5, z: -5 }, 0)).toBe('stack'); expect(sq.order('stack', { x: 5, z: -5 }, 0)).toBe('breach');
    step((dt) => sq.update(dt, squadCtx(w, 0, 0), ev), 5); for (const b of sq.bots) expect(b.z).toBeLessThan(-6);
  });
  it('não atira com o jogador na linha de tiro (abre ângulo); atira com linha limpa', () => {
    const w = new CollisionWorld(); const sq = new Squad([Squad.makeBot(Object.assign(makeActor(10, 'officer', 'B', 0, 0, look), { y: 0 }), 0)]);
    const s = sus(0, -20, 1); s.state = 'fight'; sq.order('hold'); const ev: SquadEvent[] = [];
    sq.update(1 / 30, squadCtx(w, 0, -8, { suspects: [s] }), ev);
    expect(ev.some((e) => e.type === 'shot')).toBe(false); expect(ev.some((e) => e.type === 'holdFire')).toBe(true);
    const ev2: SquadEvent[] = []; sq.bots[0].shotCd = 0; sq.update(1 / 30, squadCtx(w, 6, 2, { suspects: [s] }), ev2); expect(ev2.some((e) => e.type === 'shot')).toBe(true);
  });
  it('algemam suspeito rendido quando não há ameaça; embarcam e desembarcam da viatura', () => {
    const w = new CollisionWorld(); const sq = mkSquad(); const s = sus(4, -4, 0); s.state = 'kneel'; s.hasWeapon = false; const ev: SquadEvent[] = [];
    step((dt) => sq.update(dt, squadCtx(w, 0, 0, { suspects: [s] }), ev), 6); expect(s.state).toBe('cuffed'); expect(ev.some((e) => e.type === 'cuffed')).toBe(true);
    const c = squadCtx(w, 10, 10); c.player.inCar = true; sq.update(1 / 30, c, ev); expect(sq.bots.every((b) => !b.active && b.state === 'riding')).toBe(true);
    c.player.inCar = false; sq.resetTrail(10, 10); sq.update(1 / 30, c, ev); for (const b of sq.bots) { expect(b.active).toBe(true); expect(Math.hypot(b.x - 10, b.z - 10)).toBeLessThan(4); }
  });
});

describe('CP03 · Ocorrência de teste', () => {
  const L = generateLayout(1408);
  it('local da ocorrência é uma fachada de loja longe do batalhão', () => {
    const i = L.incident; expect(i.name).toBeTruthy(); expect(Math.hypot(i.nx, i.nz)).toBeCloseTo(1);
    const d = Math.hypot(i.x - L.spawn.x, i.z - L.spawn.z); expect(d).toBeGreaterThan(50); expect(d).toBeLessThan(160);
    const w = new CollisionWorld(); for (const b of L.buildings) w.addRect(b.x0, b.z0, b.x1, b.z1, 0, 3 * b.floors);
    const o = new Occurrence(L.incident, 1, SIDEWALK_H); for (const a of [...o.suspects, ...o.victims]) expect(L.buildings.some((b) => a.x > b.x0 && a.x < b.x1 && a.z > b.z0 && a.z < b.z1)).toBe(false);
    expect(o.suspects).toHaveLength(3); expect(o.victims).toHaveLength(2); expect(o.suspects.filter((s) => s.hasWeapon)).toHaveLength(2);
  });
  it('fluxo completo: despacho → local → relatório → concluída, com nota máxima pacífica', () => {
    const o = new Occurrence(L.incident); o.update(1, L.spawn.x, L.spawn.z, true); expect(o.phase).toBe('dispatch');
    o.update(1, o.sx, o.sz, true); expect(o.phase).toBe('onsite');
    for (const s of o.suspects) { s.state = 'cuffed'; } o.addEvidence(0, 0, 0); o.update(1, o.sx, o.sz, true); expect(o.phase).toBe('onsite');
    o.evidence[0].secured = true; for (const v of o.victims) v.attended = true; o.update(1, o.sx, o.sz, true); expect(o.phase).toBe('report');
    expect(o.submitReport()).toBe(true); expect(o.phase).toBe('done'); const sc = o.score(); expect(sc.total).toBe(110); expect(sc.grade).toBe('S');
  });
  it('falha se o jogador for incapacitado ou uma vítima for ferida pela polícia; reinicia', () => {
    const o = new Occurrence(L.incident); o.update(1, 0, 0, false); expect(o.phase).toBe('failed'); expect(o.score().grade).toBe('F');
    o.reset(); expect(o.phase).toBe('dispatch'); expect(o.suspects.every((s) => s.state === 'idle')).toBe(true);
    o.victims[0].vitals.damage(999); o.victims[0].hurtByPolice = true; o.update(1, 0, 0, true); expect(o.phase).toBe('failed');
  });
  it('força contra rendido e fogo amigo reduzem conduta/equipe', () => {
    const o = new Occurrence(L.incident); o.conduct.unjustified = 1; o.conduct.friendlyFire = 1; const s = o.score(); expect(s.conduct).toBe(6); expect(s.team).toBe(7); expect(s.bonus).toBe(0);
  });
});
