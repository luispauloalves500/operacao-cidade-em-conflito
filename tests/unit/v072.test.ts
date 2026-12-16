import { describe, it, expect } from 'vitest';
import { generateLayout, facadeOf, STREET_W, AVENUE_W, SIDEWALK_W, AVENUE_X, AVENUE_Z, type Rect } from '../../src/world/layout';
import { generateExpansion } from '../../src/world/sectorGen';
import { planInterior, insideOf, IN_H, type InteriorPlan } from '../../src/world/interiorPlan';
import { Occurrence } from '../../src/missions/occurrence';
import { pickIndoorEvent, EVENT_SUBS, EVENT_LABEL } from '../../src/missions/streetEvents';
import { buildPedGraph } from '../../src/ai/peds';
import { Rng } from '../../src/util/rng';

const L = generateLayout(1408); const E = generateExpansion(L);
const overlap = (a: Rect, b: Rect, m = 0) => a.x0 < b.x1 - m && a.x1 > b.x0 + m && a.z0 < b.z1 - m && a.z1 > b.z0 + m;
const width = (r: { axis: string } & Rect) => (r.axis === 'z' ? r.x1 - r.x0 : r.z1 - r.z0);

describe('v0.7.2 · ruas mais largas', () => {
  it('ruas locais 9–10,5 m e avenidas 12,5–14 m (antes 6–8 m); avenidas mais largas que as locais', () => {
    const zr = L.roads.filter((r) => r.axis === 'z'), xr = L.roads.filter((r) => r.axis === 'x');
    zr.forEach((r, i) => expect((i === AVENUE_X ? AVENUE_W : STREET_W)).toContain(width(r)));
    xr.forEach((r, i) => expect((i === AVENUE_Z ? AVENUE_W : STREET_W)).toContain(width(r)));
    const av = [zr[AVENUE_X], xr[AVENUE_Z]].map(width), loc = [...zr.filter((_, i) => i !== AVENUE_X), ...xr.filter((_, i) => i !== AVENUE_Z)].map(width);
    expect(Math.min(...av)).toBeGreaterThan(Math.max(...loc)); expect(Math.min(...loc)).toBeGreaterThanOrEqual(9);
    const avg = L.roads.reduce((s, r) => s + width(r), 0) / L.roads.length; expect(avg).toBeGreaterThan(6.9 * 1.45);
  });
  it('nenhum prédio sobre rua ou calçada (recuo ≥ 3,3 m do meio-fio), no bairro e no Setor Industrial', () => {
    for (const b of L.buildings) { expect(L.roads.some((r) => overlap(b, r))).toBe(false); const blk = L.blocks.find((k) => overlap(b, k))!; expect(b.x0 - blk.x0).toBeGreaterThanOrEqual(SIDEWALK_W - 0.01); expect(blk.x1 - b.x1).toBeGreaterThanOrEqual(SIDEWALK_W - 0.01); }
    for (const s of E.sectors) for (const b of s.buildings) expect(E.roads.some((r) => overlap(b, r))).toBe(false);
    for (const r of E.roads.filter((r) => r.axis === 'x')) expect(width(r)).toBeGreaterThanOrEqual(10);
  });
  it('postes, lixeiras, árvores e muros fora do asfalto; carros estacionados junto ao meio-fio', () => {
    const pt = (p: { x: number; z: number }, m = 0.2) => ({ x0: p.x - m, x1: p.x + m, z0: p.z - m, z1: p.z + m });
    for (const p of [...L.lamps, ...L.poles, ...L.bins, ...L.trees, ...L.benches]) expect(L.roads.some((r) => overlap(pt(p), r))).toBe(false);
    for (const w of L.walls) expect(L.roads.some((r) => overlap(w, r, 0.01))).toBe(false);
    for (const c of L.cars) { const r = L.roads.find((q) => c.x >= q.x0 && c.x <= q.x1 && c.z >= q.z0 && c.z <= q.z1)!; expect(r).toBeTruthy(); const d = r.axis === 'z' ? Math.min(c.x - r.x0, r.x1 - c.x) : Math.min(c.z - r.z0, r.z1 - c.z); expect(d).toBeCloseTo(1.1, 1); }
  });
  it('pedestres atravessam as ruas largas (faixas ligando quarteirões vizinhos)', () => {
    const g = buildPedGraph(L); const cross = g.reduce((s, n) => s + n.links.filter((l) => l.cross).length, 0) / 2; expect(cross).toBeGreaterThan(40);
  });
  it('pátio do batalhão: spawn, viatura e barricadas sem sobreposição', () => {
    const sp = L.spawn, cs = L.carSpawn; expect(Math.abs(sp.x - cs.x)).toBeGreaterThan(3); for (const w of L.walls.filter((w) => w.h === 1.2)) { expect(overlap(w, { x0: cs.x - 1.3, x1: cs.x + 1.3, z0: cs.z - 2.6, z1: cs.z + 2.6 })).toBe(false); expect(overlap(w, { x0: sp.x - 0.5, x1: sp.x + 0.5, z0: sp.z - 0.5, z1: sp.z + 0.5 })).toBe(false); }
  });
});

describe('v0.7.2 · interiores visitáveis', () => {
  const plans: InteriorPlan[] = [...L.interiors, ...E.interiors].map((q) => planInterior(q.b, q.kind, q.name));
  it('5 interiores: mercadinho (assalto), padaria/bar, farmácia, prédio com 2 aptos e depósito industrial', () => {
    for (const k of ['bar', 'deposito', 'farmacia', 'mercadinho', 'predio']) expect(plans.filter((p) => p.kind === k).length).toBe(1); // v0.7.3: +3 interiores (ver v073.test)
    const m = plans.find((p) => p.kind === 'mercadinho')!; const f = facadeOf(m.b, ''); expect(Math.hypot(f.x - L.incident.x, f.z - L.incident.z)).toBeLessThan(0.01);
    expect(plans.find((p) => p.kind === 'farmacia')!.b.shop).toBe(2); expect(plans.find((p) => p.kind === 'predio')!.b.floors).toBeGreaterThanOrEqual(3);
  });
  it('porta livre: da calçada até o ponto "dentro" nenhuma caixa sólida no caminho; pontos de interesse livres', () => {
    for (const p of plans) {
      const solid = p.boxes.filter((b) => b.col && b.y1 > 0.5 && b.y0 < 1.8);
      const free = (x: number, z: number, r = 0.3) => !solid.some((b) => x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1);
      const a = p.spots.outside, c = p.spots.inside;
      for (let k = 0; k <= 20; k++) { const t = k / 20; expect(free(a.x + (c.x - a.x) * t, a.z + (c.z - a.z) * t), `${p.kind} porta ${t}`).toBe(true); }
      for (const [n, s] of Object.entries({ inside: p.spots.inside, counter: p.spots.counter, robber: p.spots.robber, deep: p.spots.deep })) { expect(free(s.x, s.z, 0.25), `${p.kind} ${n}`).toBe(true); expect(insideOf(p, s.x, s.z)).toBe(true); }
      for (const b of p.boxes.filter((b) => b.col)) { expect(b.x0).toBeGreaterThanOrEqual(p.rect.x0 - 1e-6); expect(b.x1).toBeLessThanOrEqual(p.rect.x1 + 1e-6); expect(b.z0).toBeGreaterThanOrEqual(p.rect.z0 - 1e-6); expect(b.z1).toBeLessThanOrEqual(p.rect.z1 + 1e-6); }
      expect(p.lights.length).toBeGreaterThan(0); expect(p.boxes.some((b) => b.emi)).toBe(true);
      expect(p.door.w).toBeGreaterThanOrEqual(1.6); // cabe a equipe (grade de 1 m, raio 0,3)
    }
  });
  it('prédio: escada com degraus ≤ 0,25 m até a laje do 1º andar, vão na laje e 2 apartamentos', () => {
    const p = plans.find((q) => q.kind === 'predio')!; const steps = p.boxes.filter((b) => b.tag === 'escada').sort((a, b) => a.y1 - b.y1);
    expect(steps.length).toBe(Math.round(IN_H / 0.25)); for (let i = 1; i < steps.length; i++) expect(steps[i].y1 - steps[i - 1].y1).toBeCloseTo(0.25, 5);
    const yF = p.spots.up!.y; expect(steps[steps.length - 1].y1).toBeCloseTo(yF, 5);
    const slabs = p.boxes.filter((b) => b.tag === 'laje'); expect(slabs.length).toBe(3);
    const mid = steps[Math.floor(steps.length / 2)]; const cx = (mid.x0 + mid.x1) / 2, cz = (mid.z0 + mid.z1) / 2; expect(slabs.some((s) => cx > s.x0 && cx < s.x1 && cz > s.z0 && cz < s.z1)).toBe(false); // vão sobre a escada
    expect(p.spots.apt!.length).toBe(2); for (const a of p.spots.apt!) expect(slabs.some((s) => a.x > s.x0 && a.x < s.x1 && a.z > s.z0 && a.z < s.z1)).toBe(true);
    expect(p.hollow).toBeCloseTo(2 * IN_H);
  });
  it('depósito no Setor Industrial com escritório (mesa, arquivo) e estantes', () => {
    const p = plans.find((q) => q.kind === 'deposito')!; expect(p.b.z0).toBeGreaterThan(L.bounds);
    expect(p.boxes.some((b) => b.tag === 'mesa')).toBe(true); expect(p.boxes.some((b) => b.tag === 'arquivo')).toBe(true); expect(p.boxes.filter((b) => b.tag === 'estante').length).toBeGreaterThan(4);
  });
  it('roubo na loja: assaltante e vítima nascem DENTRO do interior; sorteio de eventos internos', () => {
    const p = plans.find((q) => q.kind === 'mercadinho')!; const f = facadeOf(p.b, p.name);
    const loc = (q: { x: number; z: number }): [number, number] => { const dx = q.x - f.x, dz = q.z - f.z; return [dx * f.nx + dz * f.nz, -dx * f.nz + dz * f.nx]; };
    const o = new Occurrence({ ...f, inside: [loc(p.spots.robber), loc(p.spots.counter)] }, 9100, 0.15, 'evento', 'roubo');
    expect(o.suspects).toHaveLength(1); expect(o.victims).toHaveLength(1);
    for (const a of [...o.suspects, ...o.victims]) expect(insideOf(p, a.x, a.z)).toBe(true);
    expect(o.name).toContain('Roubo'); expect(EVENT_SUBS).not.toContain('roubo'); expect(EVENT_LABEL.roubo).toBe('Roubo na loja');
    const rng = new Rng(3); const seen = new Set<string>(); for (let i = 0; i < 100; i++) seen.add(pickIndoorEvent(rng, 20, { crime: 60, trust: 40, presence: 30 }, true)); expect(seen.has('roubo')).toBe(true); expect(seen.has('veiculo')).toBe(false);
  });
});
