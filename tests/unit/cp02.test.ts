import { describe, it, expect } from 'vitest';
import { generateLayout, SIDEWALK_H, type Layout } from '../../src/world/layout';
import { CollisionWorld } from '../../src/world/collision';
import { buildRoadNet, route, nearestRoadPoint, roadDirs } from '../../src/world/roadnet';
import { Vehicle, CAR } from '../../src/vehicles/vehicle';
import { Traffic, lightFor, roadYaw } from '../../src/ai/traffic';
import { Peds, buildPedGraph } from '../../src/ai/peds';

const L = generateLayout(1408);
const net = buildRoadNet(L);
function cityWorld(Lx: Layout): CollisionWorld {
  const w = new CollisionWorld(8);
  for (const b of Lx.blocks) w.addRect(b.x0, b.z0, b.x1, b.z1, 0, SIDEWALK_H, 'calcada');
  for (const b of Lx.buildings) w.addRect(b.x0, b.z0, b.x1, b.z1, 0, 3 * b.floors, 'predio');
  for (const m of Lx.walls) w.addRect(m.x0, m.z0, m.x1, m.z1, 0, m.h, 'muro');
  return w;
}
const W = cityWorld(L);
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const run = (v: Vehicle, s: number, inp: typeof idle, w = new CollisionWorld(8)) => { for (let t = 0; t < s; t += 1 / 60) v.update(1 / 60, inp, w); };

describe('CP02 · Bairro piloto', () => {
  it('batalhão da UOE e garagem existem dentro da base; spawn e viatura no pátio', () => {
    const base = L.blocks.find((b) => b.kind === 'base')!;
    const bat = L.buildings.find((b) => b.special === 'batalhao')!; expect(bat).toBeTruthy(); expect(L.buildings.some((b) => b.special === 'garagem')).toBe(true);
    for (const p of [L.spawn, L.carSpawn]) { expect(p.x).toBeGreaterThan(base.x0); expect(p.x).toBeLessThan(base.x1); expect(p.z).toBeGreaterThan(base.z0); expect(p.z).toBeLessThan(base.z1); }
    // ninguém nasce dentro de prédio
    for (const p of [L.spawn, L.carSpawn]) expect(L.buildings.some((b) => p.x > b.x0 - 0.5 && p.x < b.x1 + 0.5 && p.z > b.z0 - 0.5 && p.z < b.z1 + 0.5)).toBe(false);
  });
  it('3 pontos de patrulha distintos, afastados entre si e do batalhão', () => {
    expect(L.pois).toHaveLength(3); expect(new Set(L.pois.map((p) => p.name)).size).toBe(3);
    for (const p of L.pois) { expect(Math.hypot(p.x - L.spawn.x, p.z - L.spawn.z)).toBeGreaterThanOrEqual(45); expect(L.buildings.some((b) => p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1)).toBe(false); }
  });
  it('ruas são de mão única alternada', () => { expect(net.v.map((r) => r.dir)).toEqual([1, -1, 1, -1]); expect(net.h.length).toBe(4); });
});

describe('GPS (malha viária)', () => {
  it('ponto mais próximo cai no eixo de uma rua', () => { const p = nearestRoadPoint(net, net.v[1].c + 2, 10); expect(p.axis).toBe('v'); expect(p.x).toBeCloseTo(net.v[1].c); });
  it('rota liga origem e destino só por segmentos retos ao longo das ruas', () => {
    for (const poi of L.pois) {
      const r = route(net, L.spawn.x, L.spawn.z, poi.x, poi.z);
      expect(r.points[0]).toEqual([L.spawn.x, L.spawn.z]); expect(r.points[r.points.length - 1]).toEqual([poi.x, poi.z]);
      expect(r.length).toBeGreaterThanOrEqual(Math.hypot(poi.x - L.spawn.x, poi.z - L.spawn.z) - 0.01);
      for (let i = 2; i < r.points.length - 1; i++) { const [a, b] = [r.points[i - 1], r.points[i]]; expect(Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]))).toBeLessThan(0.01); }
    }
  });
  it('rota na mesma rua é direta', () => { const x = net.v[2].c; const r = route(net, x, -40, x, 10); expect(r.length).toBeCloseTo(50, 1); });
});

describe('Viatura (física arcade)', () => {
  it('acelera para frente (-Z com yaw 0) e respeita a velocidade máxima', () => {
    const v = new Vehicle(0, 0, 0); run(v, 2, { ...idle, throttle: 1 }); expect(v.forwardSpeed).toBeGreaterThan(10); expect(v.z).toBeLessThan(-5);
    run(v, 20, { ...idle, throttle: 1 }); expect(v.forwardSpeed).toBeLessThanOrEqual(CAR.maxSpeed + 0.01);
  });
  it('freia até parar e depois dá ré limitada', () => {
    const v = new Vehicle(0, 0, 0); run(v, 3, { ...idle, throttle: 1 }); run(v, 2.5, { ...idle, brake: 1 }); expect(v.forwardSpeed).toBeLessThan(0.6);
    run(v, 6, { ...idle, brake: 1 }); expect(v.forwardSpeed).toBeLessThan(0); expect(v.forwardSpeed).toBeGreaterThanOrEqual(-CAR.reverseMax - 0.01);
  });
  it('sem pedal desacelera sozinha (peso/atrito)', () => { const v = new Vehicle(0, 0, 0); run(v, 3, { ...idle, throttle: 1 }); const s = v.speed; run(v, 3, idle); expect(v.speed).toBeLessThan(s * 0.8); });
  it('direção para a direita vira para a direita (yaw diminui)', () => {
    const v = new Vehicle(0, 0, 0); run(v, 1.5, { ...idle, throttle: 1 }); run(v, 1, { ...idle, throttle: 0.5, steer: 1 }); expect(v.yaw).toBeLessThan(-0.3); expect(v.x).toBeGreaterThan(0);
  });
  it('freio de mão causa deriva (velocidade lateral)', () => {
    const v = new Vehicle(0, 0, 0); run(v, 3, { ...idle, throttle: 1 });
    let maxLat = 0; for (let i = 0; i < 40; i++) { v.update(1 / 60, { ...idle, steer: 1, handbrake: true }, new CollisionWorld(8)); maxLat = Math.max(maxLat, Math.abs(v.vx * v.rightX + v.vz * v.rightZ)); }
    expect(maxLat).toBeGreaterThan(1);
  });
  it('bate no muro, não atravessa e registra impacto; sobe no meio-fio', () => {
    const w = new CollisionWorld(8); w.addRect(-5, -20, 5, -19, 0, 3, 'muro'); w.addRect(-5, -8, 5, -6, 0, SIDEWALK_H, 'calcada');
    const v = new Vehicle(0, 0, 0); let impact = 0;
    for (let t = 0; t < 4; t += 1 / 60) { v.update(1 / 60, { ...idle, throttle: 1 }, w); if (v.lastImpact) impact = Math.max(impact, v.lastImpact.speed); }
    expect(v.z).toBeGreaterThan(-19 + CAR.circleOff); expect(impact).toBeGreaterThan(3);
  });
  it('colide com obstáculo dinâmico (carro do trânsito)', () => {
    const v = new Vehicle(0, 0, 0); for (let t = 0; t < 3; t += 1 / 60) v.update(1 / 60, { ...idle, throttle: 1 }, new CollisionWorld(8), [{ x: 0, z: -12, r: 1, h: 1.5, tag: 'transito' }]);
    expect(v.z).toBeGreaterThan(-12 + 1 + CAR.circleR - 0.05 - CAR.circleOff);
  });
  it('detecta travamento e recupera para a rua', () => {
    const w = new CollisionWorld(8); w.addRect(-5, -2.5, 5, -2, 0, 3, 'muro');
    const v = new Vehicle(0, 0, 0); run(v, 3, { ...idle, throttle: 1 }, w); expect(v.stuckTime).toBeGreaterThan(1);
    v.recover({ x: 10, z: 10, yaw: Math.PI }); expect(v.speed).toBe(0); expect(v.stuckTime).toBe(0); expect(v.x).toBe(10);
  });
});

describe('Trânsito', () => {
  it('semáforo alterna e nunca dá verde para os dois eixos', () => {
    for (let t = 0; t < 36; t += 0.25) expect(lightFor('v', t) !== 'red' && lightFor('h', t) !== 'red').toBe(false);
    expect(lightFor('v', 1)).toBe('green'); expect(lightFor('h', 10)).toBe('green');
  });
  it('carros andam no eixo da rua e no sentido da via', () => {
    const tr = new Traffic(net, 12); const viewer = { x: 0, z: 0, fx: 0, fz: -1 };
    for (let i = 0; i < 600; i++) tr.update(1 / 30, { time: i / 30, obstacles: [], siren: null, viewer, nearDist: 1000 });
    for (const a of tr.active) {
      const r = tr.road(a.axis, a.idx); expect(roadDirs(r)).toContain(a.dir); expect(a.yaw).toBeCloseTo(roadYaw(a.axis, a.dir));
      // v0.7.3: mão única = eixo da rua; avenida de mão dupla = centro da faixa à direita do motorista
      const lane = r.two ? r.half - 0.4 : 1.4; if (a.axis === 'v') expect(Math.abs(a.x - r.c)).toBeLessThan(lane); else expect(Math.abs(a.z - r.c)).toBeLessThan(lane);
      expect(Math.abs(a.x)).toBeLessThanOrEqual(L.bounds); expect(Math.abs(a.z)).toBeLessThanOrEqual(L.bounds);
    }
    expect(tr.active.some((a) => a.speed > 3)).toBe(true);
  });
  it('param no vermelho antes da faixa', () => {
    const tr = new Traffic(net, 1); const a = tr.agents[0]; const h = net.h[1];
    a.axis = 'v'; a.idx = 0; a.dir = net.v[0].dir; a.yaw = a.visYaw = roadYaw('v', a.dir); a.s = h.c - a.dir * 40; a.speed = 9; a.lateral = 0; a.lastCross = NaN;
    const viewer = { x: 0, z: 0, fx: 0, fz: -1 };
    for (let i = 0; i < 300; i++) tr.update(1 / 30, { time: 12, obstacles: [], siren: null, viewer, nearDist: 1000 }); // t=12 → V vermelho
    expect(a.speed).toBeLessThan(0.3); const dist = (h.c - a.s) * a.dir; expect(dist).toBeGreaterThan(h.half + 3); expect(dist).toBeLessThan(h.half + 8);
  });
  it('mantém distância do carro da frente e freia para pedestre', () => {
    const tr = new Traffic(net, 2); const [a, b] = tr.agents; const r = net.v[1];
    for (const [ag, s] of [[a, 0], [b, -r.dir * 20]] as const) { ag.axis = 'v'; ag.idx = 1; ag.dir = r.dir; ag.yaw = ag.visYaw = roadYaw('v', r.dir); ag.s = s + 5; ag.speed = 0; ag.lateral = 0; ag.lastCross = NaN; }
    a.maxSpeed = 1e-3; // parado
    const viewer = { x: 0, z: 0, fx: 0, fz: -1 };
    for (let i = 0; i < 240; i++) tr.update(1 / 30, { time: 3, obstacles: [], siren: null, viewer, nearDist: 1000 });
    expect(Math.abs(a.s - b.s)).toBeGreaterThan(5);
    const tr2 = new Traffic(net, 1); const c = tr2.agents[0]; c.axis = 'v'; c.idx = 1; c.dir = r.dir; c.yaw = roadYaw('v', r.dir); c.s = 5; c.speed = 9; c.lateral = 0;
    const ped = { x: r.c, z: 5 + r.dir * 14, r: 0.3 };
    for (let i = 0; i < 120; i++) tr2.update(1 / 30, { time: 3, obstacles: [ped], siren: null, viewer, nearDist: 1000 });
    expect((ped.z - c.z) * r.dir).toBeGreaterThan(2.5);
  });
  it('abre passagem para a sirene (encosta à direita e reduz)', () => {
    const tr = new Traffic(net, 1); const a = tr.agents[0]; const r = net.v[2];
    a.axis = 'v'; a.idx = 2; a.dir = r.dir; a.yaw = roadYaw('v', r.dir); a.s = 10; a.speed = 9; a.lateral = 0;
    const fz = -Math.cos(a.yaw);
    for (let i = 0; i < 90; i++) tr.update(1 / 30, { time: 3, obstacles: [], siren: { x: a.x, z: a.z - fz * 12, fx: 0, fz }, viewer: { x: 0, z: 0, fx: 0, fz: -1 }, nearDist: 1000 });
    expect(a.lateral).toBeGreaterThan(0.4); expect(a.speed).toBeLessThan(3.1);
  });
  it('reciclagem de trânsito traz carros para perto sem surgir à vista', () => {
    const tr = new Traffic(net, 12); const v = { x: 30, z: 30, fx: 0, fz: -1 };
    for (let i = 0; i < 200; i++) tr.update(1 / 30, { time: i / 30, obstacles: [], siren: null, viewer: v, nearDist: 1000, recycle: 110 });
    const near = tr.active.filter((a) => Math.hypot(a.x - 30, a.z - 30) < 110).length; expect(near).toBeGreaterThanOrEqual(8);
  });
  it('reposiciona longe do jogador', () => { const tr = new Traffic(net, 4); const a = tr.agents[0]; expect(tr.spawn(a, { x: 0, z: 0 })).toBe(true); expect(Math.hypot(a.x, a.z)).toBeGreaterThanOrEqual(45); });
});

describe('Pedestres', () => {
  const nodes = buildPedGraph(L);
  it('grafo nas calçadas: nenhum nó dentro de prédio e há travessias', () => {
    for (const n of nodes) expect(L.buildings.some((b) => n.x > b.x0 && n.x < b.x1 && n.z > b.z0 && n.z < b.z1)).toBe(false);
    expect(nodes.some((n) => n.links.some((l) => l.cross))).toBe(true);
    const base = L.blocks.find((b) => b.kind === 'base')!; for (const n of nodes) expect(n.x > base.x0 && n.x < base.x1 && n.z > base.z0 && n.z < base.z1).toBe(false);
  });
  it('caminham e ficam fora dos prédios', () => {
    const P = new Peds(nodes, W, net, 30); const start = P.peds.map((p) => [p.x, p.z]);
    for (let i = 0; i < 300; i++) P.update(1 / 30, { time: i / 30, cars: [], viewer: { x: 0, z: 0 }, nearDist: 1000 });
    expect(P.peds.filter((p, i) => Math.hypot(p.x - start[i][0], p.z - start[i][1]) > 1).length).toBeGreaterThan(15);
    for (const p of P.peds) expect(L.buildings.some((b) => p.x > b.x0 + 0.05 && p.x < b.x1 - 0.05 && p.z > b.z0 + 0.05 && p.z < b.z1 - 0.05)).toBe(false);
  });
  it('fogem de disparos (afastam-se da origem)', () => {
    const P = new Peds(nodes, W, net, 40); const p = P.peds[0]; const sx = p.x + 6, sz = p.z;
    expect(P.alarm(sx, sz)).toBeGreaterThan(0); const d0 = Math.hypot(p.x - sx, p.z - sz);
    for (let i = 0; i < 60; i++) P.update(1 / 30, { time: 0, cars: [], viewer: { x: 0, z: 0 }, nearDist: 1000 });
    expect(p.state).toBe('flee'); expect(Math.hypot(p.x - sx, p.z - sz)).toBeGreaterThan(d0 + 1);
  });
  it('desviam/caem com carro e acertos de raio funcionam', () => {
    const P = new Peds(nodes, W, net, 5); const p = P.peds[0];
    P.update(1 / 30, { time: 0, cars: [{ x: p.x, z: p.z + 1, vx: 0, vz: -8 }], viewer: { x: 0, z: 0 }, nearDist: 1000 });
    expect(p.state).toBe('down'); expect(P.events[0].type).toBe('hit-car');
    const q = P.peds[1]; const hit = P.raycast({ x: q.x + 5, y: q.y + 1.2, z: q.z }, { x: -1, y: 0, z: 0 }, 50); expect(hit?.ped).toBe(q); expect(hit!.t).toBeCloseTo(4.7, 1);
  });
  it('reciclagem mantém pedestres perto do jogador, sem surgir à frente', () => {
    const P = new Peds(nodes, W, net, 30); const v = { x: 0, z: 0, fx: 0, fz: -1 };
    for (let i = 0; i < 10; i++) P.update(1 / 30, { time: 0, cars: [], viewer: v, nearDist: 1000, recycle: 80 });
    for (const p of P.peds) expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(80 + 2);
  });
  it('aparência variada (vários tons de pele e roupas)', () => {
    const P = new Peds(nodes, W, net, 60); expect(new Set(P.peds.map((p) => p.skin)).size).toBeGreaterThanOrEqual(6); expect(new Set(P.peds.map((p) => p.shirt)).size).toBeGreaterThanOrEqual(8);
  });
});

describe('Colisão dinâmica', () => {
  it('cápsula do jogador é bloqueada pela viatura parada', () => {
    const w = new CollisionWorld(8); w.dynamic = [{ x: 0, z: -3, r: 1, h: 1.5 }];
    const pos = { x: 0, y: 0, z: 0 }, vel = { x: 0, y: 0, z: -4 };
    for (let i = 0; i < 60; i++) { vel.z = -4; w.moveCapsule(pos, vel, 1 / 60, 0.35, 1.7, 0.42, true); }
    expect(pos.z).toBeGreaterThan(-3 + 1.34);
  });
});
