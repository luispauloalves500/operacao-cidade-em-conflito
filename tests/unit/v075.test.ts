import { describe, it, expect } from 'vitest';
import { generateLayout, facadeOf, interiorFits, SIGN_TEXTS } from '../../src/world/layout';
import { buildRoadNet, buildRoadNetFrom } from '../../src/world/roadnet';
import { Traffic } from '../../src/ai/traffic';
import { generateAurora, AURORA_ROAD, SIGN_BAR_CIDA } from '../../src/world/bairro';
import { regionAt, sanitizeRegions, REGION_IDS, REGION_LABEL } from '../../src/career/regions';

const L = generateLayout(1408); const A = generateAurora(L); const B = L.bounds;
describe('v0.7.5 · Jardim Aurora (bairro afastado a oeste)', () => {
  it('fica a oeste, longe do Morro (norte), do Setor Industrial (sul) e da Orla (leste); 2 setores da estrada + 4 do bairro', () => {
    const r = A.rect!; expect(r.x1).toBe(-B); expect(r.x0).toBeLessThan(-B - AURORA_ROAD - 100); expect(r.z0).toBeGreaterThanOrEqual(-B); expect(r.z1).toBeLessThanOrEqual(B);
    expect(A.sectors.length).toBe(6); expect(new Set(A.sectors.map((s) => s.id)).size).toBe(6);
    expect(A.sectors.reduce((n, s) => n + s.buildings.length, 0)).toBeGreaterThan(60);
  });
  it('Estrada da Aurora continua a avenida do bairro (mesma faixa) até o conjunto, sem muro na pista', () => {
    const av = L.roads.find((q) => q.axis === 'x' && q.lanes)!; expect(A.link.z0).toBe(av.z0); expect(A.link.z1).toBe(av.z1); expect(A.link.x1).toBe(-B); expect(A.link.lanes).toBe(2);
    const walls = A.sectors.flatMap((s) => s.walls); for (const w of walls) expect(w.z1 <= A.link.z0 || w.z0 >= A.link.z1 || w.x1 <= A.rect!.x0 + 1).toBe(true);
    const lamps = A.sectors.flatMap((s) => s.lamps).filter((p) => p.x > -B - AURORA_ROAD); expect(lamps.length).toBeGreaterThanOrEqual(5);
  });
  it('prédios fora das ruas e dentro do bairro; conjunto de 4 andares + praça com caixa d\u2019água', () => {
    const bs = A.sectors.flatMap((s) => s.buildings); for (const b of bs) { for (const r of A.roads) expect(b.x1 <= r.x0 || b.x0 >= r.x1 || b.z1 <= r.z0 || b.z0 >= r.z1).toBe(true); expect(b.x0).toBeGreaterThanOrEqual(A.rect!.x0); expect(b.x1).toBeLessThanOrEqual(-B - AURORA_ROAD); }
    expect(bs.filter((b) => b.floors === 4).length).toBeGreaterThanOrEqual(8);
    expect(A.sectors.flatMap((s) => s.deco ?? []).some((d) => d.y1 > 15)).toBe(true);
  });
  it('3 interiores (bar com letreiro novo, mercadinho, bloco do conjunto) e ≥ 4 marcos documentados para o CP08', () => {
    expect(A.interiors.map((i) => i.kind).sort()).toEqual(['bar', 'mercadinho', 'predio']);
    for (const it of A.interiors) { const f = facadeOf(it.b, ''); expect(interiorFits(it.kind as 'bar', f.w!, f.d!)).toBe(true); expect(it.b.interior).toBe(it.kind); }
    expect(SIGN_TEXTS[SIGN_BAR_CIDA]).toBe('BAR DA CIDA'); expect(A.interiors.find((i) => i.kind === 'bar')!.b.shop).toBe(SIGN_BAR_CIDA);
    expect(A.landmarks.length).toBeGreaterThanOrEqual(4); expect(new Set(A.landmarks.map((l) => l.id)).size).toBe(A.landmarks.length);
    for (const l of A.landmarks) expect(l.x).toBeLessThan(-B);
    expect(JSON.stringify(generateAurora(L))).toBe(JSON.stringify(A)); // determinístico
  });
  it('7º índice regional; saves antigos (6 regiões) carregam com o índice base do Jardim Aurora', () => {
    expect(REGION_IDS).toContain('aurora'); expect(REGION_LABEL.aurora).toMatch(/Aurora/);
    expect(regionAt(-150, -20)).toBe('aurora'); expect(regionAt(-300, 40)).toBe('aurora'); expect(regionAt(-50, -50)).toBe('centro'); expect(regionAt(-50, B + 40)).toBe('industrial');
    const old = sanitizeRegions({ centro: { crime: 10, trust: 90, presence: 50 }, vila_nova: {}, jardim: {}, porto: {}, industrial: {}, morro: {} });
    expect(old.centro.crime).toBe(10); expect(old.aurora.crime).toBeGreaterThan(0); expect(Object.keys(old).length).toBe(7);
  });
  it('trânsito atravessa a emenda bairro central ↔ Jardim Aurora e continua nas ruas', () => {
    const core = new Traffic(buildRoadNet(L), 14, 7); const ar = A.rect!; const an = buildRoadNetFrom(A.roads, A.B); an.ext = { x0: ar.x0 + 0.5, x1: ar.x1, z0: ar.z0, z1: ar.z1 };
    const au = new Traffic(an, 10, 717); core.links = [au]; au.links = [core];
    const viewer = { x: 0, z: 80, fx: 0, fz: 1 }; const ctx = (t: number) => ({ time: t, obstacles: [], siren: null, viewer, nearDist: 400 });
    for (let k = 0; k < 30 * 300; k++) { const t = k / 30; core.update(1 / 30, ctx(t)); au.update(1 / 30, ctx(t)); }
    expect(core.handoffs).toBeGreaterThan(0); expect(au.handoffs).toBeGreaterThan(0);
    for (const T of [core, au]) for (const a of T.active) { const r = T.road(a.axis, a.idx); const off = a.axis === 'v' ? Math.abs(a.x - r.c) : Math.abs(a.z - (r.c + T.oz)); expect(off).toBeLessThan(r.half + 1.5); }
  });
});
