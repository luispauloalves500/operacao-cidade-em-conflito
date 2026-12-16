import { describe, it, expect } from 'vitest';
import { generateLayout, SIDEWALK_H, type Incident } from '../../src/world/layout';
import { CollisionWorld } from '../../src/world/collision';
import { buildRoadNet, route } from '../../src/world/roadnet';
import { Rng } from '../../src/util/rng';
import { NavGrid } from '../../src/ai/navgrid';
import { makeActor, type Target } from '../../src/ai/tactical';
import { makeSuspect, yellAt, updateSuspect, frisk, release, tackle, cuff, isResolved, type SuspectEvent, type SuspectCtx } from '../../src/ai/suspects';
import { Squad, type SquadCtx, type SquadEvent } from '../../src/ai/squad';
import { Occurrence, ENC_ORDER, FORCE_LIMIT } from '../../src/missions/occurrence';
import { FleeCar, FLEE } from '../../src/ai/fleeCar';
import { wheelSector, WHEEL_ITEMS } from '../../src/ui/wheel';
import { buildGalpao, openGalpao, closeGalpao } from '../../src/world/galpao';

const look = { skin: 1, shirt: 2, pants: 3, hair: 4 };
const tgt = (x: number, z: number, id = 0): Target => ({ id, x, y: 0, z, alive: true, crouch: false, moving: false, isPlayer: id === 0 });
const sus = (x: number, z: number, ag = 0.5, armed = true) => { const a = makeActor(1, 'suspect', 'S', x, z, look); a.y = 0; return makeSuspect(a, ag, armed); };
const sctx = (w: CollisionWorld, targets: Target[], seed = 3): SuspectCtx => ({ world: w, rng: new Rng(seed), targets, bounds: 500 });
const step = (fn: (dt: number) => void, secs: number) => { for (let t = 0; t < secs; t += 1 / 30) fn(1 / 30); };
function squadCtx(w: CollisionWorld, px: number, pz: number, extra: Partial<SquadCtx> = {}): SquadCtx {
  return { world: w, rng: new Rng(5), bounds: 500, player: { x: px, y: 0, z: pz, yaw: 0, alive: true, inCar: false }, suspects: [], victims: [], civilians: [], suspectCtx: sctx(w, [tgt(px, pz)]), profile: 'apoio', ...extra };
}
const mkSquad = (x = 0, z = 3) => new Squad([0, 1, 2].map((i) => { const a = makeActor(10 + i, 'officer', 'B' + i, x + i, z, look, 100, 50); a.y = 0; return Squad.makeBot(a, i); }));
const L = generateLayout(1408);

describe('CP04 · Navegação em grade (A*)', () => {
  // parede em U entre o bot e o jogador
  const w = new CollisionWorld(); w.addRect(-10, -0.3, 10, 0.3, 0, 3); w.addRect(-10.3, -0.3, -9.7, 12, 0, 3); w.addRect(9.7, -0.3, 10.3, 12, 0, 3);
  const nav = NavGrid.fromCollision(w, 40);
  it('marca células livres/ocupadas a partir da colisão', () => { expect(nav.walkable(0, 0)).toBe(false); expect(nav.walkable(0, 5)).toBe(true); expect(nav.walkable(0, -5)).toBe(true); });
  it('contorna a parede, caminho suavizado e livre', () => {
    const p = nav.findPath(0, 5, 0, -5)!; expect(p).not.toBeNull(); expect(p.length).toBeGreaterThan(2); expect(p.length).toBeLessThan(10);
    let len = 0; for (let i = 1; i < p.length; i++) { expect(nav.lineFree(p[i - 1], p[i])).toBe(true); len += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z); }
    expect(len).toBeGreaterThan(30); expect(len).toBeLessThan(55); expect(Math.abs(p[0].x)).toBeLessThan(0.6); expect(p[p.length - 1].z).toBeCloseTo(-5, 0);
  });
  it('porta: bloqueio dinâmico fecha e abre a passagem', () => {
    const w2 = new CollisionWorld(); w2.addRect(-20, -0.3, -1, 0.3, 0, 3); w2.addRect(1, -0.3, 20, 0.3, 0, 3); const n2 = NavGrid.fromCollision(w2, 20);
    const short = n2.findPath(0, 4, 0, -4)!; expect(short.length).toBeLessThanOrEqual(3);
    n2.setBlocked(-1, -0.3, 1, 0.3, true); const blocked = n2.findPath(0, 4, 0, -4); expect(blocked === null || blocked.reduce((a, p, i) => a + (i ? Math.hypot(p.x - blocked[i - 1].x, p.z - blocked[i - 1].z) : 0), 0) > 20).toBe(true);
    n2.setBlocked(-1, -0.3, 1, 0.3, false); expect(n2.findPath(0, 4, 0, -4)!.length).toBeLessThanOrEqual(3);
  });
  it('alvo cercado = inalcançável (null); ponto mais próximo livre', () => {
    const w3 = new CollisionWorld(); w3.addRect(4, 4, 8, 4.4, 0, 3); w3.addRect(4, 7.6, 8, 8, 0, 3); w3.addRect(4, 4, 4.4, 8, 0, 3); w3.addRect(7.6, 4, 8, 8, 0, 3);
    const n3 = NavGrid.fromCollision(w3, 20); expect(n3.findPath(-5, -5, 6, 6)).toBeNull(); expect(n3.nearestFree(4.2, 6)).toBeGreaterThanOrEqual(0);
  });
  it('bairro inteiro: grade de 1 m, caminhos entre calçadas sem atravessar prédios', () => {
    const cw = new CollisionWorld(); for (const b of L.buildings) cw.addRect(b.x0, b.z0, b.x1, b.z1, 0, 3 * b.floors);
    const ng = NavGrid.fromCollision(cw, L.bounds); const free = ng.cells.reduce((a, c) => a + c, 0); expect(free / ng.cells.length).toBeGreaterThan(0.4);
    const a = L.spawn, b = L.incident; const p = ng.findPath(a.x, a.z, b.x + b.nx * 3, b.z + b.nz * 3, 30000)!; expect(p).not.toBeNull();
    for (let i = 1; i < p.length; i++) expect(ng.lineFree(p[i - 1], p[i])).toBe(true);
  });
  it('parceiro atrás de parede chega ao jogador pelo caminho, sem teleporte', () => {
    const sq = mkSquad(0, 6); const ev: SquadEvent[] = []; sq.resetTrail(0, -6);
    step((dt) => sq.update(dt, squadCtx(w, 0, -6, { nav, inView: () => true }), ev), 16);
    expect(ev.some((e) => e.type === 'teleport')).toBe(false); for (const b of sq.bots) expect(Math.hypot(b.x, b.z + 6)).toBeLessThan(6);
  });
  it('teleporte só como último recurso: longe e fora de vista', () => {
    const sq = mkSquad(0, 6); const b = sq.bots[0]; const w4 = new CollisionWorld(); w4.addRect(18, 18, 22, 18.4, 0, 3); w4.addRect(18, 21.6, 22, 22, 0, 3); w4.addRect(18, 18, 18.4, 22, 0, 3); w4.addRect(21.6, 18, 22, 22, 0, 3);
    const n4 = NavGrid.fromCollision(w4, 40); b.x = 20; b.z = 20; const ev: SquadEvent[] = []; sq.resetTrail(0, 0); for (let z = 10; z >= 0; z -= 0.5) sq.pushTrail(0, z);
    step((dt) => sq.update(dt, squadCtx(w4, 0, 0, { nav: n4, inView: () => true }), ev), 10); expect(ev.some((e) => e.type === 'teleport')).toBe(false); // em vista: não teleporta
    step((dt) => sq.update(dt, squadCtx(w4, 0, 0, { nav: n4, inView: () => false }), ev), 8); expect(ev.some((e) => e.type === 'teleport' && e.bot === b)).toBe(true);
  });
});

describe('CP04 · Novas ordens e roda', () => {
  it('roda: setores por direção (topo = 0, sentido horário) e zona morta', () => {
    const n = WHEEL_ITEMS.length; expect(n).toBe(7); expect(wheelSector(0, 1, n)).toBe(0); expect(wheelSector(1, 0, n)).toBe(2); expect(wheelSector(-1, 0, n)).toBe(5); expect(wheelSector(0, -1, n)).toBe(4);
    expect(wheelSector(0.1, 0.1, n)).toBe(-1); expect(WHEEL_ITEMS.map((i) => i.id)).toEqual(['follow', 'hold', 'stack', 'cover', 'arrest', 'flash', 'regroup']);
  });
  it('me cubram: posições próximas ao jogador, agachados, olhando para onde ele olha', () => {
    const w = new CollisionWorld(); const sq = mkSquad(); sq.order('cover'); const ev: SquadEvent[] = [];
    step((dt) => sq.update(dt, squadCtx(w, 0, -10), ev), 6); for (const b of sq.bots) { expect(Math.hypot(b.x, b.z + 10)).toBeLessThan(3.2); expect(b.pose).toBe('crouchAim'); }
  });
  it('reagrupar: correm até o jogador e voltam a seguir', () => {
    const w = new CollisionWorld(); const sq = mkSquad(20, 20); sq.order('regroup'); const ev: SquadEvent[] = [];
    step((dt) => sq.update(dt, squadCtx(w, 0, 0), ev), 8); for (const b of sq.bots) { expect(Math.hypot(b.x, b.z)).toBeLessThan(4); expect(b.order).toBe('follow'); }
  });
  it('prender: amplia o alcance para algemar rendidos', () => {
    const w = new CollisionWorld(); const s = sus(0, -25, 0); s.state = 'kneel'; s.hasWeapon = false; const ev: SquadEvent[] = [];
    const a = mkSquad(); a.order('hold'); step((dt) => a.update(dt, squadCtx(w, 0, 0, { suspects: [s] }), ev), 4); expect(s.state).toBe('kneel');
    a.arrestT = 12; step((dt) => a.update(dt, squadCtx(w, 0, 0, { suspects: [s] }), ev), 10); expect(s.state).toBe('cuffed');
  });
});

describe('CP04 · Abordagem (suspeitos)', () => {
  it('revista revela item escondido; limpo pode ser liberado e vai embora', () => {
    const s = sus(0, 0, 0.1, false); s.hidden = true; expect(frisk(s)).toBe('none'); s.state = 'kneel'; expect(frisk(s)).toBe('contraband'); expect(release(s)).toBe(false);
    const c = sus(0, 0, 0.1, false); c.state = 'kneel'; expect(frisk(c)).toBe('clean'); expect(release(c)).toBe(true); expect(isResolved(c)).toBe(true);
    const w = new CollisionWorld(); const ev: SuspectEvent[] = []; step((dt) => updateSuspect(c, dt, sctx(w, [tgt(0, 5)]), ev), 30); expect(c.active).toBe(false);
  });
  it('fuga cansa (mais lento e mais propenso a obedecer); imobilizar quem corre', () => {
    const w = new CollisionWorld(); const s = sus(0, 0, 0.1, false); s.state = 'flee'; s.escapeR = 500; const ev: SuspectEvent[] = []; const T = tgt(0, 6); const ctx = sctx(w, [T]);
    step((dt) => { T.x = s.x; T.z = s.z + 6; updateSuspect(s, dt, ctx, ev); }, 10); expect(s.fleeT).toBeGreaterThan(9); const z0 = s.z; step((dt) => { T.x = s.x; T.z = s.z + 6; updateSuspect(s, dt, ctx, ev); }, 1); expect(Math.abs(s.z - z0)).toBeLessThan(4.3);
    let ok = 0; for (let i = 0; i < 40; i++) { const t = sus(0, 0, 0.1, false); t.state = 'flee'; t.fleeT = 10; if (yellAt(t, sctx(w, [tgt(0, 6)], i), false) === 'comply') ok++; }
    let ok2 = 0; for (let i = 0; i < 40; i++) { const t = sus(0, 0, 0.1, false); t.state = 'flee'; t.fleeT = 0; if (yellAt(t, sctx(w, [tgt(0, 6)], i), false) === 'comply') ok2++; }
    expect(ok).toBeGreaterThan(ok2); expect(tackle(s)).toBe(true); expect(s.state).toBe('kneel'); expect(cuff(s)).toBe(true);
  });
});

describe('CP04 · Ocorrências (três modelos + assalto)', () => {
  const site: Incident = { name: 'TESTE', x: 0, z: 0, nx: 0, nz: 1, w: 10, d: 9 };
  it('rotação do rádio e locais distintos no bairro', () => {
    expect(ENC_ORDER).toEqual(['abordagem', 'perseguicao', 'resistencia', 'assalto']);
    expect(L.stop.name).toBeTruthy(); expect(L.galpao.name).toBe('GALPÃO'); expect(L.buildings.filter((b) => b.special === 'galpao').length).toBe(1);
    const pts = [L.incident, L.stop, L.galpao]; for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z)).toBeGreaterThan(30);
  });
  it('abordagem: 1 indivíduo desarmado; conclui ao revistar e liberar (ou prender com arma)', () => {
    const o = new Occurrence(site, 5, SIDEWALK_H, 'abordagem'); expect(o.suspects.length).toBe(1); expect(o.suspects[0].hasWeapon).toBe(false); expect(o.victims.length).toBe(0);
    o.update(0.1, 0, 2, true); expect(o.phase).toBe('onsite'); const s = o.suspects[0]; s.state = 'kneel'; s.hidden = false; frisk(s); release(s);
    o.update(0.1, 0, 2, true); expect(o.phase).toBe('report'); expect(o.score().objectives).toBe(30);
    const o2 = new Occurrence(site, 5, SIDEWALK_H, 'abordagem'); o2.update(0.1, 0, 2, true); const s2 = o2.suspects[0]; s2.state = 'kneel'; s2.hidden = false; cuff(s2);
    o2.update(0.1, 0, 2, true); expect(o2.phase).toBe('onsite'); frisk(s2); o2.update(0.1, 0, 2, true); expect(o2.phase).toBe('report'); expect(o2.score().objectives).toBe(15); // preso sem motivo vale metade
  });
  it('variação com seed: tentativas diferentes mudam o indivíduo (arma escondida, agressividade)', () => {
    const o = new Occurrence(site, 5, SIDEWALK_H, 'abordagem'); const seen = new Set<string>();
    for (let k = 0; k < 8; k++) { o.attempt = k; o.reset(); seen.add(`${o.suspects[0].hidden}`); } expect(seen.size).toBe(2);
  });
  it('perseguição: só conclui depois que o carro para; motorista + carga como prova', () => {
    const o = new Occurrence(site, 5, SIDEWALK_H, 'perseguicao'); expect(o.suspects.length).toBe(0); o.update(0.1, 0, 0, true); expect(o.phase).toBe('onsite');
    o.update(0.1, 0, 0, true); expect(o.phase).toBe('onsite'); const d = o.spawnDriver(3, 3, 0); o.addEvidence(1, 0, 1, 'Carga roubada'); expect(o.carStopped).toBe(true);
    d.state = 'kneel'; cuff(d); o.update(0.1, 0, 0, true); expect(o.phase).toBe('onsite'); o.evidence[0].secured = true; o.update(0.1, 0, 0, true); expect(o.phase).toBe('report');
  });
  it('prisão com resistência: 2 armados + comparsa dentro do galpão e um refém', () => {
    const o = new Occurrence(site, 5, SIDEWALK_H, 'resistencia'); expect(o.suspects.filter((s) => s.hasWeapon).length).toBe(2); expect(o.victims.length).toBe(1);
    for (const s of o.suspects) expect(s.z).toBeLessThan(0); // dentro (atrás da fachada)
    expect(o.props().length).toBe(3); expect(o.objective().title).toContain('Resistência');
  });
  it('falhas: refém morto, fuga (abordagem), uso excessivo da força, policial abatido', () => {
    const a = new Occurrence(site, 5, SIDEWALK_H, 'resistencia'); a.victims[0].vitals.damage(999); a.update(0.1, 0, 0, true); expect(a.phase).toBe('failed'); expect(a.failReason).toContain('refém'); expect(a.score().grade).toBe('F');
    const b = new Occurrence(site, 5, SIDEWALK_H, 'abordagem'); b.suspects[0].state = 'escaped'; b.update(0.1, 0, 0, true); expect(b.failReason).toContain('fugiu');
    const c = new Occurrence(site, 5, SIDEWALK_H, 'assalto'); c.suspects[2].state = 'escaped'; c.update(0.1, 0, 0, true); expect(c.phase).not.toBe('failed'); // assalto: fuga parcial só penaliza
    const d = new Occurrence(site, 5, SIDEWALK_H, 'assalto'); d.conduct.unjustified = FORCE_LIMIT; d.update(0.1, 0, 0, true); expect(d.failReason).toContain('excessivo');
    const e = new Occurrence(site, 5, SIDEWALK_H, 'perseguicao'); e.update(0.1, 0, 0, false); expect(e.failReason).toContain('abatido');
    e.attempt++; e.reset(); expect(e.phase).toBe('dispatch'); expect(e.failReason).toBe('');
  });
});

describe('CP04 · Perseguição (IA do veículo)', () => {
  const net = buildRoadNet(L); const cw = new CollisionWorld(); for (const b of L.buildings) cw.addRect(b.x0, b.z0, b.x1, b.z1, 0, 6);
  const v0 = net.v[1]; const z0 = (net.h[1].c + net.h[2].c) / 2; const yaw = v0.dir > 0 ? Math.PI : 0;
  it('foge pela malha de ruas sem entrar em prédios e se afasta do perseguidor', () => {
    const f = new FleeCar(net, v0.c, z0, yaw, new Rng(3)); f.start(); const P = { x: v0.c, z: z0 - v0.dir * 25 };
    step((dt) => f.update(dt, cw, [], P), 20); expect(f.distance).toBeGreaterThan(150);
    expect(cw.query(f.v.x - 0.1, f.v.z - 0.1, f.v.x + 0.1, f.v.z + 0.1).some((b) => f.v.x > b.minX && f.v.x < b.maxX && f.v.z > b.minZ && f.v.z < b.maxZ)).toBe(false);
  });
  it('PIT na lateral traseira causa mais dano que batida de frente; integridade zera = para', () => {
    const f = new FleeCar(net, v0.c, z0, yaw, new Rng(3)); f.start();
    const side = f.rammed(f.v.rightX, f.v.rightZ, 10); const hp1 = f.hp; expect(side.some((e) => e.type === 'hit' && e.pit)).toBe(true);
    const g = new FleeCar(net, v0.c, z0, yaw, new Rng(3)); g.start(); g.rammed(g.v.fwdX, g.v.fwdZ, 10); expect(FLEE.hp - g.hp).toBeLessThan(FLEE.hp - hp1);
    let stopped = false; for (let i = 0; i < 10 && !stopped; i++) { step((dt) => f.update(dt, cw, [], { x: 0, z: 0 }), 0.5); stopped = f.rammed(-f.v.rightX, -f.v.rightZ, 10).some((e) => e.type === 'stopped'); }
    expect(stopped).toBe(true); expect(f.state).toBe('stopped');
  });
  it('encurralado pela viatura por alguns segundos = para', () => {
    const w = new CollisionWorld(); const f = new FleeCar(net, v0.c, z0, yaw, new Rng(3)); f.start();
    // cercado: paredes em volta (não consegue andar) e viatura colada
    w.addRect(v0.c - 3, z0 - 3.2, v0.c + 3, z0 - 3, 0, 2); w.addRect(v0.c - 3, z0 + 3, v0.c + 3, z0 + 3.2, 0, 2); w.addRect(v0.c - 3.2, z0 - 3, v0.c - 3, z0 + 3, 0, 2); w.addRect(v0.c + 3, z0 - 3, v0.c + 3.2, z0 + 3, 0, 2);
    step((dt) => f.update(dt, w, [], { x: v0.c + 2, z: z0 }), 6); expect(f.state).toBe('stopped');
  });
});

describe('CP04 · GPS respeita mão única', () => {
  const net = buildRoadNet(L);
  it('na viatura, cada trecho reto anda a favor da mão da rua', () => {
    const pairs = [[L.spawn, L.incident], [L.incident, L.galpao], [L.galpao, L.stop], [L.stop, L.spawn]];
    for (const [a, b] of pairs) {
      const r = route(net, a.x, a.z, b.x, b.z, true); const pts = r.points;
      for (let i = 2; i < pts.length - 1; i++) { // ignora o trecho de saída e o de chegada (fora da rua)
        const [x0, z0] = pts[i - 1], [x1, z1] = pts[i]; const v = net.v.find((q) => Math.abs(q.c - x0) < 0.1 && Math.abs(q.c - x1) < 0.1), h = net.h.find((q) => Math.abs(q.c - z0) < 0.1 && Math.abs(q.c - z1) < 0.1);
        if (v && !v.two && Math.abs(z1 - z0) > 0.5) expect(Math.sign(z1 - z0)).toBe(v.dir); if (h && !h.two && Math.abs(x1 - x0) > 0.5) expect(Math.sign(x1 - x0)).toBe(h.dir); // v0.7.3: avenidas são de mão dupla
      }
      expect(r.length).toBeGreaterThanOrEqual(route(net, a.x, a.z, b.x, b.z, false).length - 0.01);
    }
  });
});

describe('CP04 · Galpão com porta arrombável', () => {
  it('paredes colidem, porta fecha a passagem e abre ao arrombar', () => {
    const b = L.buildings.find((q) => q.special === 'galpao')!; const w = new CollisionWorld(); const g = buildGalpao(b, L.galpao, w);
    const s = L.galpao; const dx = (g.doorRect[0] + g.doorRect[2]) / 2, dz = (g.doorRect[1] + g.doorRect[3]) / 2;
    const ray = (o: number) => w.raycast({ x: dx + s.nx * 2, y: 1, z: dz + s.nz * 2 }, { x: -s.nx, y: 0, z: -s.nz }, o, (q) => q.maxY > 0.5);
    expect(ray(4)).not.toBeNull(); openGalpao(g); expect(ray(4)).toBeNull(); closeGalpao(g); expect(ray(4)).not.toBeNull();
    const n = NavGrid.fromCollision(w, L.bounds); const inside = { x: s.x - s.nx * 4, z: s.z - s.nz * 4 }; expect(n.walkable(inside.x, inside.z)).toBe(true);
  });
});
