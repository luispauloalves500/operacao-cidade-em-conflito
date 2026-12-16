import { describe, it, expect } from 'vitest';
import { generateLayout } from '../../src/world/layout';
import { buildRoadNet, route, laneOffset } from '../../src/world/roadnet';
import { Traffic } from '../../src/ai/traffic';

const L = generateLayout(); const net = buildRoadNet(L);

describe('v0.7.3 · avenidas com 2 faixas por sentido', () => {
  it('as duas avenidas são de mão dupla e as ruas locais seguem de mão única', () => {
    expect(net.v.filter((r) => r.two).length).toBe(1); expect(net.h.filter((r) => r.two).length).toBe(1);
    for (const r of [...net.v, ...net.h]) if (r.two) { expect(r.half * 2).toBeGreaterThanOrEqual(12.5); expect(laneOffset(r, 1) + 1).toBeLessThan(r.half); expect(laneOffset(r, 0) - 1).toBeGreaterThan(0); }
  });
  it('trânsito usa as duas faixas e os dois sentidos da avenida, e troca de faixa', () => {
    const tr = new Traffic(net, 26, 5); const viewer = { x: 0, z: 0, fx: 0, fz: -1 };
    const seen = new Set<string>(); let changes = 0;
    for (let i = 0; i < 3000; i++) {
      tr.update(1 / 30, { time: i / 30, obstacles: [], siren: null, viewer, nearDist: 1000 });
      if (i % 30 === 0) for (const a of tr.active) { const r = tr.road(a.axis, a.idx); if (r.two && a.state === 'drive') seen.add(a.dir + ':' + a.lane); }
    }
    for (const a of tr.agents) changes += a.laneChanges;
    expect(seen.size).toBe(4); expect(changes).toBeGreaterThan(0);
  });
  it('GPS da viatura pode usar a avenida nos dois sentidos', () => {
    const av = net.v.find((r) => r.two)!; const [h0, h1] = [net.h[0].c, net.h[net.h.length - 1].c];
    const a = route(net, av.c, h0 + 5, av.c, h1 - 5, true), b = route(net, av.c, h1 - 5, av.c, h0 + 5, true);
    const straight = Math.abs(h1 - h0) - 10; expect(a.length).toBeLessThan(straight + 1); expect(b.length).toBeLessThan(straight + 1);
  });
});

import { generateExpansion } from '../../src/world/sectorGen';
import { CollisionWorld } from '../../src/world/collision';
import { Interiors, tileFor, TILE } from '../../src/world/interiors';
import { generateMorro, MORRO } from '../../src/world/morroGen';

describe('v0.7.3 · interiores', () => {
  const mk = () => new Interiors([...L.interiors, ...generateExpansion(L).interiors], new CollisionWorld());
  it('estrada do morro com a largura da 3ª rua (10 m, antes 7 m)', () => {
    const r = L.roads.filter((q) => q.axis === 'z')[2]; const m = generateMorro(2026, (r.x0 + r.x1) / 2, r.x1 - r.x0);
    expect(MORRO.roadW).toBe(10); expect(m.roadW).toBeCloseTo(r.x1 - r.x0); expect(m.road[0].c).toBeCloseTo((r.x0 + r.x1) / 2);
  });
  it('texturas por caixa: piso, parede, madeira', () => {
    expect(tileFor('mercadinho', { x0: 0, y0: 0, z0: 0, x1: 1, y1: 1, z1: 1, c: 0xbfb8a6, tag: 'piso' })).toBe(TILE.floor);
    expect(tileFor('bar', { x0: 0, y0: 0, z0: 0, x1: 1, y1: 1, z1: 1, c: 0x9a7a58, tag: 'piso' })).toBe(TILE.wood);
    expect(tileFor('farmacia', { x0: 0, y0: 0, z0: 0, x1: 1, y1: 1, z1: 1, c: 0xcfdcd6, tag: 'parede' })).toBe(TILE.tile);
    expect(tileFor('predio', { x0: 0, y0: 0, z0: 0, x1: 1, y1: 1, z1: 1, c: 0xe6dfcf, tag: 'parede' })).toBe(TILE.plaster);
    expect(tileFor('bar', { x0: 0, y0: 0, z0: 0, x1: 1, y1: 1, z1: 1, c: 0x6e4b2a, tag: 'balcao' })).toBe(TILE.wood);
  });
  it('NPCs: atendente se abaixa e cliente foge ou se esconde com tiro perto', () => {
    const it = mk(); const i = it.plans.findIndex((p) => p.kind === 'mercadinho'); const p = it.plans[i];
    expect(it.npcs[i].map((n) => n.def.role)).toEqual(['clerk', 'customer']);
    (it as unknown as { loaded: Map<number, unknown> }).loaded.set(i, { mesh: null, emi: null, npcs: [] }); // simula montado (sem malha)
    (it as unknown as { syncNpcs: () => void }).syncNpcs = () => {};
    expect(it.alarm(p.spots.inside.x, p.spots.inside.z, 30)).toBeGreaterThanOrEqual(2);
    for (let k = 0; k < 120; k++) it.updateNpcs(0.05, []);
    const [c, cu] = it.npcs[i]; expect(c.state).toBe('duck'); expect(c.crouch).toBe(1); expect(['gone', 'hide', 'flee']).toContain(cu.state);
    expect(Math.hypot(cu.x - cu.def.x, cu.z - cu.def.z)).toBeGreaterThan(1);
  });
  it('vítima no lugar do atendente esconde o NPC (roubo: a vítima é o atendente)', () => {
    const it = mk(); const i = it.plans.findIndex((p) => p.kind === 'mercadinho');
    (it as unknown as { loaded: Map<number, unknown> }).loaded.set(i, {}); (it as unknown as { syncNpcs: () => void }).syncNpcs = () => {};
    it.updateNpcs(0.1, [{ x: it.plans[i].spots.clerk.x, z: it.plans[i].spots.clerk.z }]); expect(it.npcs[i][0].hidden).toBe(true);
  });
  it('ligação de escada: térreo → pé da escada (pela grade) → topo (direto) → porta do apto', () => {
    const it = mk(); const p = it.plans.find((q) => q.kind === 'predio')!; const st = p.stair!; const a = p.spots.apt![1];
    const l0 = it.stairLink(p.spots.inside.x, 0.15, p.spots.inside.z, a.x, a.y, a.z)!; expect(l0.direct).toBe(false); expect(l0.x).toBeCloseTo(st.bottom.x);
    const l1 = it.stairLink(st.bottom.x, 0.15, st.bottom.z, a.x, a.y, a.z)!; expect(l1.direct).toBe(true); expect(l1.x).toBeCloseTo(st.top.x);
    const l2 = it.stairLink(st.top.x, st.yF, st.top.z, a.x, a.y, a.z)!; expect(l2.x).toBeCloseTo(st.door.x);
    expect(it.stairLink(p.spots.inside.x, 0.15, p.spots.inside.z, p.spots.deep.x, 0.15, p.spots.deep.z)).toBeNull();
    const d = it.stairLink(a.x, a.y, a.z, p.spots.inside.x, 0.15, p.spots.inside.z)!; expect(d.x).toBeCloseTo(st.door.x); // descer: porta → topo → pé
  });
});

import { planInterior } from '../../src/world/interiorPlan';
import { facadeOf } from '../../src/world/layout';
describe('v0.7.3 · novos interiores', () => {
  const all = [...L.interiors, ...generateExpansion(L).interiors]; const plans = all.map((q) => planInterior(q.b, q.kind, q.name));
  it('8 interiores: + barbearia, lanchonete e oficina (Setor Industrial), espalhados ≥ 22 m', () => {
    expect(new Set(plans.map((p) => p.kind)).size).toBe(8);
    for (const k of ['barbearia', 'lanchonete', 'oficina']) expect(plans.filter((p) => p.kind === k).length).toBe(1);
    expect(plans.find((p) => p.kind === 'oficina')!.b.z0).toBeGreaterThan(L.bounds);
    const f = plans.map((p) => facadeOf(p.b, '')); for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) expect(Math.hypot(f[i].x - f[j].x, f[i].z - f[j].z)).toBeGreaterThan(21.9);
  });
  it('cada novo interior tem atendente + cliente(s), mobília com colisão e luz', () => {
    for (const p of plans.filter((q) => ['barbearia', 'lanchonete', 'oficina'].includes(q.kind))) {
      expect(p.npcs.filter((n) => n.role === 'clerk').length).toBe(1); expect(p.npcs.length).toBeGreaterThanOrEqual(2);
      expect(p.boxes.filter((b) => b.col && b.tag !== 'parede').length).toBeGreaterThanOrEqual(4); expect(p.lights.length).toBeGreaterThanOrEqual(1);
    }
  });
});

import { generatePorto, PORTO_W } from '../../src/world/sectorGen';
import { regionAt } from '../../src/career/regions';
import { buildRoadNetFrom } from '../../src/world/roadnet';

describe('v0.7.3 · Orla do Porto (setor leste)', () => {
  const L = generateLayout(1337);
  const P = generatePorto(L);
  const B = L.bounds;
  it('4 setores a leste do limite, com mar além do cais', () => {
    expect(P.sectors.length).toBe(4);
    expect(P.rect!.x0).toBeCloseTo(B); expect(Math.abs(P.rect!.x1 - (B + PORTO_W))).toBeLessThan(1);
    expect(!!P.water && P.water!.x0 >= P.rect!.x1 - 0.5).toBe(true);
    for (const b of P.sectors.flatMap((s) => s.buildings)) { expect(b.x0).toBeGreaterThanOrEqual(B - 0.01); expect(b.x1).toBeLessThanOrEqual(P.rect!.x1); }
  });
  it('ruas x do núcleo continuam no setor (mesmo z) e há uma avenida de 2 faixas', () => {
    const coreH = L.roads.filter((r) => r.axis === 'x');
    const ph = P.roads.filter((r) => r.axis === 'x');
    expect(ph.length).toBeGreaterThanOrEqual(2);
    for (const r of ph) expect(coreH.some((c) => Math.abs((c.z0 + c.z1) / 2 - (r.z0 + r.z1) / 2) < 0.01)).toBe(true);
    expect(P.roads.some((r) => r.lanes === 2)).toBe(true);
  });
  it('prédios não invadem ruas; região "porto"', () => {
    for (const b of P.sectors.flatMap((s) => s.buildings)) for (const r of P.roads) expect(b.x1 <= r.x0 || b.x0 >= r.x1 || b.z1 <= r.z0 || b.z0 >= r.z1).toBe(true);
    expect(regionAt(B + 30, -50, B)).toBe('porto');
    expect(regionAt(-30, -50, B)).toBe('centro');
  });
  it('rede viária do setor gera rotas e trânsito em coordenadas do mundo', () => {
    const net = buildRoadNetFrom(P.roads, P.B); net.ext = { x0: P.rect!.x0, x1: P.rect!.x1 - 22, z0: P.rect!.z0, z1: P.rect!.z1 };
    const T = new Traffic(net, 8, 3);
    for (let i = 0; i < 300; i++) T.update(1 / 30, { time: i / 30, obstacles: [], siren: null, viewer: { x: B + 60, z: 0, fx: 1, fz: 0 }, nearDist: 60 });
    expect(T.active.length).toBeGreaterThan(0);
    for (const a of T.active) { expect(a.x).toBeGreaterThan(B - 2); expect(a.x).toBeLessThan(P.rect!.x1 + 2); }
  });
});
