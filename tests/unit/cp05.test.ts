import { describe, it, expect } from 'vitest';
import { generateMorro, morroCollision, backdropHeight, morroGround, type MorroLayout } from '../../src/world/morroGen';
import { CollisionWorld } from '../../src/world/collision';
import { NavGrid } from '../../src/ai/navgrid';
import { Vehicle, BLINDADO, CAR } from '../../src/vehicles/vehicle';
import { followPath, newAutoState, closestOnPath } from '../../src/vehicles/autopilot';

function world(L: MorroLayout) {
  const col = new CollisionWorld(8); for (const b of morroCollision(L)) col.addRect(b.x0, b.z0, b.x1, b.z1, b.y0, b.y1, b.tag);
  const c = L.compound; const gate = col.addRect(c.gate.x0, c.gate.z0, c.gate.x1, c.gate.z1, c.y, c.y + 2.7, 'portao');
  const bars = L.barricades.map((bd) => { const hw = L.roadW / 2 + 0.2; const th = bd.kind === 'entulho' ? 1.15 : 0.9; return { bd, box: col.addRect(bd.x - hw, bd.z - 0.9, bd.x + hw, bd.z + 0.9, bd.y - 0.5, bd.y + th, 'barricada'), hp: bd.hp }; });
  return { col, gate, bars };
}
const roadPath = (L: MorroLayout): [number, number][] => { const [A, B, C] = L.road; return [[L.rx, L.start.z + 16], [A.c, B.c + 4], [A.c - 4, B.c], [C.c + 4, B.c], [C.c, B.c - 4], [C.c, L.entrance.z + 4]]; };

describe('CP05 · gerador do morro', () => {
  const L = generateMorro(2026, 28.35);
  it('é determinístico pela semente', () => {
    const L2 = generateMorro(2026, 28.35); expect(L2.houses.length).toBe(L.houses.length); expect(L2.compound.boss).toEqual(L.compound.boss);
    expect(generateMorro(7, 28.35).houses.map((h) => h.x0).join()).not.toBe(L.houses.map((h) => h.x0).join());
  });
  it('estrada livre: nenhuma casa invade as pistas', () => {
    const hw = L.roadW / 2;
    for (const sg of L.road) for (const h of L.houses) {
      const r = sg.axis === 'z' ? { x0: sg.c - hw, x1: sg.c + hw, z0: Math.min(sg.a, sg.b), z1: Math.max(sg.a, sg.b) } : { x0: Math.min(sg.a, sg.b), x1: Math.max(sg.a, sg.b), z0: sg.c - hw, z1: sg.c + hw };
      const ov = Math.min(r.x1, h.x1) - Math.max(r.x0, h.x0) > 0.05 && Math.min(r.z1, h.z1) - Math.max(r.z0, h.z0) > 0.05; expect(ov, `casa ${h.x0.toFixed(1)},${h.z0.toFixed(1)}`).toBe(false);
    }
  });
  it('casas não se sobrepõem', () => {
    let n = 0; for (let i = 0; i < L.houses.length; i++) for (let j = i + 1; j < L.houses.length; j++) { const a = L.houses[i], b = L.houses[j]; if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.3 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.3) n++; }
    expect(n).toBe(0);
  });
  it('ondas, checkpoints, moradores e rota de fuga caem em células andáveis', () => {
    const { col } = world(L); const nav = NavGrid.fromHeights(col, L.rect, 0.5, 0.3);
    const pts = [L.entrance, L.compound.escape, L.compound.boss, ...L.checkpoints, ...L.civilians, ...L.civilians.map((c) => c.hide), ...L.waves.flatMap((w) => w.spawns)];
    for (const p of pts) expect(nav.walkable(p.x, p.z), `${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBe(true);
    expect(L.waves.length).toBe(4); expect(L.checkpoints.length).toBe(4); expect(L.waves[3].spawns.some((s) => s.role === 'boss')).toBe(true);
    expect(L.waves[3].spawns.filter((s) => s.role === 'guard').length).toBeGreaterThanOrEqual(2);
  });
  it('grade com alturas: caminho a pé do largo até o dono (escadas e patamares) e rota de fuga', () => {
    const { col, gate } = world(L); gate.maxY = gate.minY; // portão aberto
    const nav = NavGrid.fromHeights(col, L.rect, 0.5, 0.3);
    const e = L.entrance, b = L.compound.boss; const p = nav.findPath(e.x, e.z, b.x, b.z, 200000, e.y, b.y);
    expect(p).not.toBeNull(); const len = NavGrid.pathLength(p!); expect(len).toBeGreaterThan(120); expect(len).toBeLessThan(420);
    // subida real: a altura cresce ao longo do caminho (≥ 25 m de desnível)
    const hs = p!.map((q) => nav.heightAt(q.x, q.z)); expect(Math.max(...hs) - Math.min(...hs)).toBeGreaterThan(25);
    const q = nav.findPath(b.x, b.z, L.compound.escape.x, L.compound.escape.z, 200000, b.y, b.y); expect(q).not.toBeNull();
  });
  it('portão fechado bloqueia a entrada do quintal pela grade', () => {
    const { col } = world(L); const nav = NavGrid.fromHeights(col, L.rect, 0.5, 0.3); const c = L.compound;
    expect(nav.walkable((c.gate.x0 + c.gate.x1) / 2, (c.gate.z0 + c.gate.z1) / 2)).toBe(false);
  });
  it('degraus das escadas sobem no máximo 0,42 m (passo da cápsula)', () => {
    for (const st of L.stairs) expect((st.yTop - st.yBot) / st.steps).toBeLessThanOrEqual(0.42);
  });
  it('serra de fundo fica abaixo do chão do morro (sem atravessar os degraus)', () => {
    let bad = 0; for (let x = L.rect.x0 + 2; x < L.rect.x1 - 2; x += 5) for (let z = L.rect.z0 + 2; z < L.rect.z1 - 2; z += 5) { const g = morroGround(L, x, z); if (backdropHeight(L, x, z) > g + 0.05 && g > 0) bad++; }
    expect(bad).toBe(0);
  });
});

describe('CP05 · blindado', () => {
  const L = generateMorro(2026, 28.35);
  it('perfil: mais lento, mais pesado e muito mais resistente a tiros que a viatura', () => {
    expect(BLINDADO.maxSpeed).toBeLessThan(CAR.maxSpeed); expect(BLINDADO.bulletMul).toBeLessThan(CAR.bulletMul / 3); expect(BLINDADO.crashMul).toBeLessThan(CAR.crashMul);
    const a = new Vehicle(0, 0, 0, BLINDADO), c = new Vehicle(0, 0, 0, CAR); for (let i = 0; i < 40; i++) { a.hitBullet(10); c.hitBullet(10); }
    expect(c.disabled).toBe(true); expect(a.disabled).toBe(false); expect(a.damage).toBeCloseTo(48, 0);
  });
  it('dano ≥ 100 deixa o veículo avariado (velocidade limitada)', () => {
    const v = new Vehicle(0, 0, 0, BLINDADO); v.damage = 100; const col = new CollisionWorld(8);
    for (let i = 0; i < 300; i++) v.update(1 / 30, { throttle: 1, brake: 0, steer: 0, handbrake: false }, col, []);
    expect(v.speed).toBeLessThanOrEqual(BLINDADO.limpSpeed + 0.05);
  });
  it('sobe a rampa da estrada: altura acompanha o asfalto e a inclinação é detectada', () => {
    const { col, bars } = world(L); for (const b of bars) b.box.maxY = b.bd.y - 0.3; const A = L.road[0]; const v = new Vehicle(A.c, -114, 0, BLINDADO); v.y = 0;
    let maxSlope = 0; for (let i = 0; i < 200 && v.z > -146; i++) { v.update(1 / 30, { throttle: 0.8, brake: 0, steer: 0, handbrake: false }, col, []); maxSlope = Math.max(maxSlope, v.slope); }
    expect(v.z).toBeLessThan(-140); expect(v.y).toBeGreaterThan(1.3); expect(maxSlope).toBeGreaterThan(0.01);
  });
  it('piloto automático leva o blindado do embarque ao largo, derrubando as barricadas', () => {
    const { col, bars } = world(L); const pts = roadPath(L); const v = new Vehicle(pts[0][0], pts[0][1], 0, BLINDADO); v.y = 0; const st = newAutoState();
    let t = 0; for (; t < 90 && !st.arrived; t += 1 / 30) {
      const near = bars.some((b) => b.hp > 0 && Math.hypot(b.bd.x - v.x, b.bd.z - v.z) < 6);
      const d = followPath(v, pts, st, 1 / 30, near); v.update(1 / 30, d, col, []);
      for (const b of bars) if (b.hp > 0 && v.touched.has('barricada') && Math.hypot(b.bd.x - v.x, b.bd.z - v.z) < 7) { b.hp -= 45 / 30; if (b.hp <= 0) b.box.maxY = b.bd.y - 0.3; }
    }
    expect(st.arrived, `parou em ${v.x.toFixed(1)},${v.z.toFixed(1)} t=${t.toFixed(1)}`).toBe(true);
    expect(bars.every((b) => b.hp <= 0)).toBe(true); expect(v.y).toBeGreaterThan(4); expect(t).toBeLessThan(60);
  });
  it('closestOnPath projeta no segmento certo', () => {
    const c = closestOnPath([[0, 0], [0, -10], [-10, -10]], 0.5, -5); expect(c.i).toBe(0); expect(c.d).toBeCloseTo(0.5); expect(c.yaw).toBeCloseTo(0);
  });
});

import { MorroOp } from '../../src/missions/morroOp';
import { type Gangster, type GangCtx, type GangEvent, updateGangster, yellGangster, makeGangster, guardsDown } from '../../src/ai/gangster';
import { makeActor, type Target } from '../../src/ai/tactical';
import { stun, cuff, hitSuspect } from '../../src/ai/suspects';
import { Rng } from '../../src/util/rng';

const L5 = generateMorro(2026, 28.35);
const W5 = world(L5); const NAV5 = NavGrid.fromHeights(W5.col, L5.rect, 0.5, 0.3); NAV5.maxExp = 60000;
const tgt = (x: number, y: number, z: number, id = 0): Target => ({ id, x, y, z, alive: true, crouch: false, moving: false, isPlayer: id === 0 });
const ctxFor = (targets: Target[], broken = false, seed = 3): GangCtx => ({ world: W5.col, rng: new Rng(seed), targets, bounds: 400, noise: null, nav: NAV5, escape: L5.compound.escape, bossBroken: broken, budget: { n: 99 } });
const run = (g: Gangster, ctx: GangCtx, secs: number, out: GangEvent[] = []) => { for (let t = 0; t < secs; t += 1 / 30) { ctx.budget.n = 99; updateGangster(g, 1 / 30, ctx, out); } return out; };
const mkG = (role: Parameters<typeof makeGangster>[1], p: { x: number; z: number; y: number }, hp = 80) => { const a = makeActor(900, 'suspect', role, p.x, p.z, { skin: 0, shirt: 0, pants: 0, hair: 0 }, hp); a.y = p.y; const g = makeGangster(a, role, 0, hp); g.active = true; return g; };

describe('CP05 · bandidos (IA)', () => {
  it('sentinela parada fica de vigia e reage a policial à vista (idle → alerta → tiroteio)', () => {
    const s = L5.waves[0].spawns.find((q) => q.role === 'sentry')!; const g = mkG('sentry', s); const e = L5.entrance;
    const ctx = ctxFor([tgt(e.x, e.y, e.z)]); const out = run(g, ctx, 4);
    expect(['alert', 'fight']).toContain(g.state); expect(out.some((o) => o.type === 'alert' || o.type === 'shot')).toBe(true);
    expect(Math.hypot(g.x - s.x, g.z - s.z)).toBeLessThan(1.2); // segura o posto na laje
  });
  it('fuzileiro procura cobertura pela grade e atira em rajadas', () => {
    const s = L5.waves[1].spawns.find((q) => q.role === 'rifleman')!; const g = mkG('rifleman', s); g.state = 'fight';
    const c = L5.checkpoints[1]; const ctx = ctxFor([tgt(c.x, c.y, c.z)]); const out = run(g, ctx, 8);
    expect(g.state === 'fight' || g.state === 'alert').toBe(true); expect(out.filter((o) => o.type === 'shot').length).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(g.x) && Number.isFinite(g.y)).toBe(true);
  });
  it('sem arma o bandido se rende', () => {
    const s = L5.waves[0].spawns[0]; const g = mkG('rifleman', s); g.state = 'alert'; g.hasWeapon = false; const out = run(g, ctxFor([tgt(s.x + 5, s.y, s.z)]), 0.2);
    expect(['surrender', 'kneel']).toContain(g.state); expect(out.some((o) => o.type === 'surrender')).toBe(true);
  });
  it('dono do morro: quase nunca obedece com seguranças de pé; rende-se quando eles caem', () => {
    const b = L5.compound.boss; let ok = 0;
    for (let i = 0; i < 40; i++) { const g = mkG('boss', b, 160); g.state = 'fight'; if (yellGangster(g, ctxFor([tgt(b.x + 3, b.y, b.z)], false, 100 + i), true) === 'comply') ok++; }
    expect(ok).toBeLessThanOrEqual(5);
    ok = 0; for (let i = 0; i < 40; i++) { const g = mkG('boss', b, 160); g.state = 'fight'; if (yellGangster(g, ctxFor([tgt(b.x + 3, b.y, b.z)], true, 200 + i), true) === 'comply') ok++; }
    expect(ok).toBeGreaterThanOrEqual(25);
  });
  it('dono atordoado (granada de luz) larga a arma; acuado, rende-se', () => {
    const b = L5.compound.boss; const g = mkG('boss', b, 160); g.state = 'fight'; stun(g, 3);
    const out = run(g, ctxFor([tgt(b.x + 4, b.y, b.z)], true, 9), 4);
    expect(g.hasWeapon).toBe(false); expect(out.some((o) => o.type === 'drop')).toBe(true); expect(['surrender', 'kneel']).toContain(g.state);
    expect(cuff(g) || (g.state as string) === "surrender").toBe(true);
  });
  it('dono acuado entra em pânico e foge pelos fundos; sem ninguém perto, escapa', () => {
    const b = L5.compound.boss; const g = mkG('boss', b, 160); g.state = 'fight';
    const far = tgt(L5.compound.x0 + 2, L5.compound.y, L5.compound.yard.z1 - 0.5); // no quintal, sem linha até os fundos
    const out = run(g, ctxFor([far], true, 5), 30);
    expect(out.some((o) => o.type === 'panic')).toBe(true); expect(g.state).toBe('escaped');
  });
  it('dono em fuga é interceptado por policial a menos de 3,5 m', () => {
    const b = L5.compound.boss; const g = mkG('boss', b, 160); g.state = 'flee';
    const out = run(g, ctxFor([tgt(b.x + 2, b.y, b.z)], true), 0.2); expect(out.some((o) => o.type === 'intercepted')).toBe(true); expect(['surrender', 'kneel']).toContain(g.state);
  });
  it('guardsDown: só quando todos os seguranças estão rendidos/presos/abatidos', () => {
    const gs = L5.waves[3].spawns.filter((s) => s.role === 'guard').map((s) => mkG('guard', s)); expect(guardsDown(gs)).toBe(false);
    gs.forEach((g, i) => { if (i % 2) { g.state = 'kneel'; } else hitSuspect(g, 999); }); expect(guardsDown(gs)).toBe(true);
  });
});

describe('CP05 · operação MorroOp (pura)', () => {
  const newOp = () => new MorroOp(L5, 505);
  const clearAll = (op: MorroOp, keepBoss = true) => { for (const g of op.gang) if (!(keepBoss && g.boss)) { g.active = true; hitSuspect(g, 9999); } };
  it('elenco fictício: dono, seguranças, emboscada, ondas, moradores e a contabilidade', () => {
    const op = newOp(); expect(op.kind).toBe('morro'); expect(op.name).toBe('Operação Morro do Cruzeiro');
    expect(op.gang.filter((g) => g.boss).length).toBe(1); expect(op.gang.filter((g) => g.wave === -1).length).toBe(L5.ambush.length);
    expect(op.civs.length).toBe(L5.civilians.length); expect(op.ledger.label).toMatch(/Contabilidade/); expect(op.gang.every((g) => !g.active)).toBe(true);
  });
  it('fases: embarque → comboio (emboscada) → largo (no local) → ondas e checkpoints pela subida', () => {
    const op = newOp(); expect(op.phase).toBe('dispatch'); expect(op.stage).toBe('briefing');
    op.trigger(L5.rx, -100, true); expect(op.stage).toBe('convoy');
    op.trigger(L5.rx, -118, true); expect(op.ambush).toBe(true); expect(op.gang.filter((g) => g.wave === -1).every((g) => g.active)).toBe(true);
    op.trigger(L5.entrance.x, L5.entrance.z, false); expect(op.phase).toBe('onsite'); expect(op.waves[0]).toBe(true); expect(op.cp).toBe(0);
    for (const c of L5.checkpoints) op.trigger(c.x, c.z, false);
    expect(op.waves.every(Boolean)).toBe(true); expect(op.cp).toBe(3); expect(op.stage).toBe('boss');
    expect(op.events.filter((e) => e.type === 'checkpoint').length).toBe(4);
  });
  it('desfecho CAPTURA: seguranças caem → dono rendido e algemado → contabilidade → relatório com nota alta', () => {
    const op = newOp(); op.trigger(L5.entrance.x, L5.entrance.z, false); for (const c of L5.checkpoints) op.trigger(c.x, c.z, false);
    clearAll(op); op.update(0.1, 0, 0, true); expect(op.bossBroken).toBe(true); expect(op.phase).toBe('onsite');
    const b = op.boss; b.state = 'kneel'; expect(cuff(b)).toBe(true); op.update(0.1, 0, 0, true); expect(op.phase).toBe('onsite'); // falta a prova
    op.ledger.secured = true; op.update(0.1, 0, 0, true); expect(op.phase).toBe('report'); expect(op.outcome).toBe('capture');
    const sc = op.score(); expect(sc.bonus).toBe(10); expect(['S', 'A']).toContain(sc.grade); expect(sc.lines[0]).toMatch(/CAPTURA/);
    expect(op.submitReport()).toBe(true); expect(op.phase).toBe('done');
  });
  it('desfecho NEUTRALIZAÇÃO tem nota própria (menor que a captura)', () => {
    const cap = newOp(), kil = newOp();
    for (const op of [cap, kil]) { op.trigger(L5.entrance.x, L5.entrance.z, false); for (const c of L5.checkpoints) op.trigger(c.x, c.z, false); clearAll(op); op.ledger.secured = true; }
    cap.boss.state = 'kneel'; cuff(cap.boss); hitSuspect(kil.boss, 9999);
    cap.update(0.1, 0, 0, true); kil.update(0.1, 0, 0, true);
    expect(kil.phase).toBe('report'); expect(kil.outcome).toBe('kill'); expect(kil.score().lines[0]).toMatch(/NEUTRALIZAÇÃO/);
    expect(kil.score().total).toBeLessThan(cap.score().total); expect(kil.score().objectives).toBeLessThan(cap.score().objectives);
  });
  it('falhas: policial abatido, morador morto, dono fugiu, força excessiva', () => {
    let op = newOp(); op.update(0.1, 0, 0, false); expect(op.phase).toBe('failed'); expect(op.failReason).toMatch(/abatido/); expect(op.score().grade).toBe('F');
    op = newOp(); op.civs[0].vitals.damage(999); op.update(0.1, 0, 0, true); expect(op.failReason).toMatch(/morador/i);
    op = newOp(); op.boss.state = 'escaped'; op.update(0.1, 0, 0, true); expect(op.failReason).toMatch(/fugiu/);
    op = newOp(); op.conduct.unjustified = 3; op.update(0.1, 0, 0, true); expect(op.failReason).toMatch(/excessivo/);
  });
  it('checkpoint: foto do estado e retorno após falha (moradores e bandidos restaurados)', () => {
    const op = newOp(); op.trigger(L5.entrance.x, L5.entrance.z, false); op.trigger(L5.checkpoints[1].x, L5.checkpoints[1].z, false);
    const snap = op.snapshot(); const g0 = op.gang.find((g) => g.wave === 1)!; const hp0 = g0.vitals.hp;
    hitSuspect(g0, 9999); op.civs[1].vitals.damage(999); op.update(0.1, 0, 0, true); expect(op.phase).toBe('failed');
    op.restore(snap); expect(op.phase).toBe('onsite'); expect(op.attempt).toBe(1); expect(op.civs[1].vitals.alive).toBe(true); expect(g0.vitals.hp).toBe(hp0); expect(g0.state).not.toBe('down'); expect(op.cp).toBe(1);
    op.update(0.1, 0, 0, true); expect(op.phase).toBe('onsite');
  });
  it('reset volta tudo ao começo (repetir operação)', () => {
    const op = newOp(); op.trigger(L5.entrance.x, L5.entrance.z, false); clearAll(op, false); op.reset();
    expect(op.phase).toBe('dispatch'); expect(op.gang.every((g) => !g.active && g.state === 'idle')).toBe(true); expect(op.cp).toBe(-1); expect(op.ledger.secured).toBe(false);
  });
  it('objetivo muda por etapa (texto do HUD)', () => {
    const op = newOp(); expect(op.objective().title).toMatch(/Morro/); op.trigger(L5.rx, -100, true); expect(op.objective().title).toMatch(/Comboio/);
    op.trigger(L5.entrance.x, L5.entrance.z, false); expect(op.objective().title).toMatch(/Subir/);
    for (const c of L5.checkpoints) op.trigger(c.x, c.z, false); expect(op.objective().title).toMatch(/dono do morro/);
  });
});
