/** CP07 — expansão do bairro por setores (puro, determinístico). Setor Industrial ao sul: as avenidas norte–sul do
 *  bairro continuam além do limite (z > B), cruzadas por duas ruas leste–oeste. 4 setores de 112 × 128 m. */
import { Rng } from '../util/rng';
import { type Layout, type Building, type Rect, type Road, type PropXZ, fillBlock, SIDEWALK_W, facadeOf, interiorFits } from './layout';

export const EXP_DEPTH = 256;
export interface Sector {
  id: number; name: string; rect: Rect; cx: number; cz: number;
  roads: Road[]; blocks: Rect[]; buildings: Building[]; lamps: PropXZ[]; walls: (Rect & { h: number })[]; cars: (PropXZ & { color: number })[];
  /** v0.7.5 (Jardim Aurora): árvores, gramados/quadras e peças soltas (caixa d'água, ponto de ônibus, bancos) */
  trees?: PropXZ[]; fields?: (Rect & { color: number })[]; deco?: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; color: number; solid?: boolean }[];
}
export interface Expansion { B: number; z0: number; z1: number; /** v0.7.3: área total (setor ao sul ou a leste) */ rect?: Rect; name?: string; water?: Rect; sectors: Sector[]; roads: Road[]; /** v0.7.2: depósito com escritório visitável */ interiors: { kind: 'deposito' | 'oficina' | 'bar' | 'mercadinho' | 'predio'; name: string; b: Building }[]; }
export const PORTO_W = 160, PORTO_PROM = 22;
const CAR_COLORS = [0x9a9a9a, 0x1c1c1c, 0xe8e8e8, 0x7a1f1f, 0x2c3e50, 0x5d6d3a, 0x8a6d3b];
const IND = [0x9aa0a0, 0x8a8f86, 0xa59f8c, 0x7f8a92, 0xb0a896];
const clip = (r: Rect, c: Rect): Rect | null => { const o = { x0: Math.max(r.x0, c.x0), z0: Math.max(r.z0, c.z0), x1: Math.min(r.x1, c.x1), z1: Math.min(r.z1, c.z1) }; return o.x1 - o.x0 > 0.01 && o.z1 - o.z0 > 0.01 ? o : null; };
const inside = (x: number, z: number, r: Rect) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;

export function generateExpansion(L: Layout, seed = 7707): Expansion {
  const B = L.bounds, z0 = B, z1 = B + EXP_DEPTH; const rng = new Rng(seed);
  const zRoads = L.roads.filter((r) => r.axis === 'z').sort((a, b) => a.x0 - b.x0);
  const cross = [z0 + 62 + rng.range(-3, 3), z0 + 190 + rng.range(-3, 3)]; const wc = cross.map((_, i) => rng.pick(i === 0 ? [12.5, 13] : [10, 10.5])); // v0.7.2: 1ª transversal é avenida (antes 7–8 m)
  const roads: Road[] = [
    ...zRoads.map((r) => ({ axis: 'z' as const, dir: r.dir, x0: r.x0, x1: r.x1, z0, z1, ...(r.lanes ? { lanes: r.lanes } : {}) })),
    ...cross.map((c, i) => ({ axis: 'x' as const, dir: (i % 2 ? 1 : -1) as 1 | -1, x0: -B, x1: B, z0: c - wc[i] / 2, z1: c + wc[i] / 2, ...(i === 0 ? { lanes: 2 as const } : {}) })),
  ];
  const xEdges = [-B, ...zRoads.flatMap((r) => [r.x0, r.x1]), B];
  const zEdges = [z0, ...cross.flatMap((c, i) => [c - wc[i] / 2, c + wc[i] / 2]), z1];
  const blocks: Rect[] = []; for (let i = 0; i < xEdges.length; i += 2) for (let j = 0; j < zEdges.length; j += 2) blocks.push({ x0: xEdges[i], x1: xEdges[i + 1], z0: zEdges[j], z1: zEdges[j + 1] });
  // prédios: quarteirões de casas/comércio (fillBlock do bairro) e galpões industriais largos
  const tmp = { buildings: [] as Building[] } as unknown as Layout; const SW = SIDEWALK_W;
  for (const b of blocks) {
    const r = { x0: b.x0 + SW, z0: b.z0 + SW, x1: b.x1 - SW, z1: b.z1 - SW }; if (r.x1 - r.x0 < 8 || r.z1 - r.z0 < 8) continue;
    const industrial = b.z0 > z0 + 40 && rng.chance(0.55);
    if (!industrial) { fillBlock(rng, r, b, 1e9, tmp); continue; }
    // galpões: 1–3 por quarteirão, frente para a rua leste–oeste mais próxima
    const n = (r.x1 - r.x0) > 30 ? rng.int(2, 3) : 1; const w = (r.x1 - r.x0) / n; const faceS = rng.chance(0.5);
    for (let k = 0; k < n; k++) {
      const d = Math.min(r.z1 - r.z0, rng.range(16, 28)); const x0 = r.x0 + k * w + 0.6, x1 = r.x0 + (k + 1) * w - 0.6; if (x1 - x0 < 6) continue;
      const bz0 = faceS ? r.z1 - d : r.z0, bz1 = faceS ? r.z1 : r.z0 + d;
      tmp.buildings.push({ x0, x1, z0: bz0, z1: bz1, floors: rng.chance(0.4) ? 3 : 2, style: rng.chance(0.4) ? 'tijolo' : 'reboco', color: rng.pick(IND), face: faceS ? 'S' : 'N', shop: -1, tank: false, rebar: false, balcony: false, ac: rng.int(0, 2) });
    }
  }
  // v0.7.2: o prédio largo mais perto do bairro vira o Depósito Guanabara (galpão com escritório visitável)
  const interiors: Expansion['interiors'] = [];
  const dep = tmp.buildings.filter((b) => { const f = facadeOf(b, ''); return interiorFits('deposito', f.w!, f.d!) && b.x0 > -B + 4 && b.x1 < B - 4; }).sort((a, b) => a.z0 - b.z0)[0];
  if (dep) { dep.interior = 'deposito'; dep.floors = Math.max(2, dep.floors); dep.shop = -1; dep.style = 'tijolo'; dep.balcony = false; interiors.push({ kind: 'deposito', name: 'DEPÓSITO GUANABARA', b: dep }); }
  // v0.7.3: oficina mecânica no Setor Industrial (loja de frente para a rua, longe do depósito)
  const ofi = tmp.buildings.filter((b) => { const f = facadeOf(b, ''); return b !== dep && !b.interior && interiorFits('oficina', f.w!, f.d!) && f.w! <= 16 && b.x0 > -B + 4 && b.x1 < B - 4 && (!dep || Math.hypot(f.x - facadeOf(dep, '').x, f.z - facadeOf(dep, '').z) > 40) && f.z < z0 + 150; }).sort((a, b) => a.z0 - b.z0)[0];
  if (ofi) { ofi.interior = 'oficina'; ofi.shop = 5; ofi.balcony = false; interiors.push({ kind: 'oficina', name: 'OFICINA DOIS IRMÃOS', b: ofi }); }
  const lamps: PropXZ[] = []; const cars: (PropXZ & { color: number })[] = [];
  const crossAt = (a: number, list: number[], hw = 7) => list.some((c) => Math.abs(a - c) < hw);
  for (const r of roads) {
    const along = r.axis === 'z'; const a0 = along ? z0 + 6 : -B + 6, a1 = along ? z1 - 6 : B - 6; const xc = zRoads.map((q) => (q.x0 + q.x1) / 2);
    for (let a = a0 + 10; a < a1; a += 26) { if (crossAt(a, along ? cross : xc)) continue; lamps.push(along ? { x: r.x1 + 0.6, z: a, rot: -Math.PI / 2 } : { x: a, z: r.z1 + 0.6, rot: Math.PI }); }
    for (let a = a0 + rng.range(0, 8); a < a1; a += rng.range(9, 18)) {
      if (crossAt(a, along ? cross : xc, 9) || !rng.chance(0.45)) continue; const side = rng.chance(0.5); const s = along ? (side ? r.x0 + 1.1 : r.x1 - 1.1) : (side ? r.z0 + 1.1 : r.z1 - 1.1);
      const flip = rng.chance(0.5) ? 0 : Math.PI; cars.push(along ? { x: s, z: a, rot: flip, color: rng.pick(CAR_COLORS) } : { x: a, z: s, rot: Math.PI / 2 + flip, color: rng.pick(CAR_COLORS) });
    }
  }
  const walls: (Rect & { h: number })[] = [
    { x0: -B - 0.5, x1: B + 0.5, z0: z1 - 0.3, z1: z1 + 0.3, h: 2.6 }, // muro do fim da expansão
    { x0: -B - 0.3, x1: -B + 0.3, z0, z1, h: 2.6 }, { x0: B - 0.3, x1: B + 0.3, z0, z1, h: 2.6 },
  ];
  const names = ['Setor Industrial — Oeste', 'Setor Industrial — Leste', 'Setor Industrial — Fundos Oeste', 'Setor Industrial — Fundos Leste'];
  const sectors: Sector[] = [];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const rect = { x0: i ? 0 : -B, x1: i ? B : 0, z0: z0 + j * (EXP_DEPTH / 2), z1: z0 + (j + 1) * (EXP_DEPTH / 2) }; const id = j * 2 + i;
    const mid = (q: Rect) => inside((q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2, rect);
    sectors.push({ id, name: names[id], rect, cx: (rect.x0 + rect.x1) / 2, cz: (rect.z0 + rect.z1) / 2,
      roads: roads.map((r) => { const c = clip(r, rect); return c ? { ...r, ...c } : null; }).filter((r): r is Road => !!r),
      blocks: blocks.map((b) => clip(b, rect)).filter((b): b is Rect => !!b),
      buildings: tmp.buildings.filter(mid), lamps: lamps.filter((p) => inside(p.x, p.z, rect)), cars: cars.filter((p) => inside(p.x, p.z, rect)),
      walls: walls.map((w) => { const c = clip(w, { x0: rect.x0 - (i ? 0 : 1), x1: rect.x1 + (i ? 1 : 0), z0: rect.z0, z1: rect.z1 + (j ? 1 : 0) }); return c ? { ...c, h: w.h } : null; }).filter((w): w is Rect & { h: number } => !!w) });
  }
  return { B, z0, z1, sectors, roads, interiors };
}
/** v0.7.3 — Orla do Porto: setor novo a LESTE do bairro (x de B a B+160). As ruas leste–oeste do bairro continuam
 *  até o calçadão do cais, cruzadas pela Avenida do Cais (mão dupla, 2 faixas por sentido). Armazéns perto do cais,
 *  sobrados e comércio no resto; calçadão de 22 m com guarda-corpo e o mar além dele. 4 setores de 80 × 112 m. */
export function generatePorto(L: Layout, seed = 5150): Expansion {
  const B = L.bounds, x0 = B, x1 = B + PORTO_W, xp = x1 - PORTO_PROM; const rng = new Rng(seed);
  const xRoads = L.roads.filter((r) => r.axis === 'x').sort((a, b) => a.z0 - b.z0);
  const ac = x0 + 62 + rng.range(-3, 3), aw = 13;
  const roads: Road[] = [
    ...xRoads.map((r) => ({ axis: 'x' as const, dir: r.dir, z0: r.z0, z1: r.z1, x0, x1: xp, ...(r.lanes ? { lanes: r.lanes } : {}) })),
    { axis: 'z', dir: 1, lanes: 2, x0: ac - aw / 2, x1: ac + aw / 2, z0: -B, z1: B },
  ];
  const zEdges = [-B, ...xRoads.flatMap((r) => [r.z0, r.z1]), B]; const xEdges = [x0, ac - aw / 2, ac + aw / 2, xp];
  const blocks: Rect[] = []; for (let i = 0; i < xEdges.length; i += 2) for (let j = 0; j < zEdges.length; j += 2) blocks.push({ x0: xEdges[i], x1: xEdges[i + 1], z0: zEdges[j], z1: zEdges[j + 1] });
  blocks.push({ x0: xp, x1: x1, z0: -B, z1: B }); // calçadão do cais
  const tmp = { buildings: [] as Building[] } as unknown as Layout; const SW = SIDEWALK_W;
  const WH = [0x9fb3b8, 0xb8a98c, 0x8fa3a0, 0xc2b49a];
  for (const b of blocks) {
    if (b.x0 >= xp) continue; const r = { x0: b.x0 + SW, z0: b.z0 + SW, x1: b.x1 - SW, z1: b.z1 - SW }; if (r.x1 - r.x0 < 8 || r.z1 - r.z0 < 8) continue;
    if (b.x0 > ac) { // armazéns do cais: 2–3 por quarteirão, frente para o leste (calçadão) ou oeste (avenida)
      const n = (r.z1 - r.z0) > 34 ? 3 : 2; const w = (r.z1 - r.z0) / n; const faceE = rng.chance(0.5);
      for (let k = 0; k < n; k++) { const z0 = r.z0 + k * w + 0.6, z1 = r.z0 + (k + 1) * w - 0.6; if (z1 - z0 < 6) continue; const d = Math.min(r.x1 - r.x0, rng.range(18, 30));
        tmp.buildings.push({ z0, z1, x0: faceE ? r.x1 - d : r.x0, x1: faceE ? r.x1 : r.x0 + d, floors: rng.chance(0.5) ? 3 : 2, style: rng.chance(0.5) ? 'tijolo' : 'reboco', color: rng.pick(WH), face: faceE ? 'E' : 'W', shop: -1, tank: false, rebar: false, balcony: false, ac: rng.int(0, 2) }); }
    } else fillBlock(rng, r, b, 1e9, tmp);
  }
  const lamps: PropXZ[] = []; const cars: (PropXZ & { color: number })[] = [];
  const zc = xRoads.map((q) => (q.z0 + q.z1) / 2);
  for (const r of roads) {
    const along = r.axis === 'z'; const a0 = along ? -B + 6 : x0 + 6, a1 = along ? B - 6 : xp - 4;
    for (let a = a0 + 8; a < a1; a += 26) { if (along ? zc.some((c) => Math.abs(a - c) < 8) : Math.abs(a - ac) < 9) continue; lamps.push(along ? { x: r.x1 + 0.6, z: a, rot: -Math.PI / 2 } : { x: a, z: r.z1 + 0.6, rot: Math.PI }); }
    for (let a = a0 + rng.range(0, 8); a < a1; a += rng.range(10, 18)) { if ((along ? zc.some((c) => Math.abs(a - c) < 10) : Math.abs(a - ac) < 10) || !rng.chance(0.4)) continue; const side = rng.chance(0.5);
      const s = along ? (side ? r.x0 + 1.1 : r.x1 - 1.1) : (side ? r.z0 + 1.1 : r.z1 - 1.1); const flip = rng.chance(0.5) ? 0 : Math.PI; cars.push(along ? { x: s, z: a, rot: flip, color: rng.pick(CAR_COLORS) } : { x: a, z: s, rot: Math.PI / 2 + flip, color: rng.pick(CAR_COLORS) }); }
  }
  for (let z = -B + 10; z < B - 6; z += 24) lamps.push({ x: xp + 3, z, rot: 0 }); // postes do calçadão
  const walls: (Rect & { h: number })[] = [
    { x0: x1 - 0.3, x1: x1 + 0.3, z0: -B, z1: B, h: 1.1 }, // guarda-corpo do cais (o mar fica além)
    { x0, x1: x1 + 0.3, z0: -B - 0.3, z1: -B + 0.3, h: 2.6 }, { x0, x1: x1 + 0.3, z0: B - 0.3, z1: B + 0.3, h: 2.6 },
  ];
  const names = ['Orla do Porto — Norte', 'Cais do Porto — Norte', 'Orla do Porto — Sul', 'Cais do Porto — Sul'];
  const sectors: Sector[] = [];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const rect = { x0: x0 + i * (PORTO_W / 2), x1: x0 + (i + 1) * (PORTO_W / 2), z0: j ? 0 : -B, z1: j ? B : 0 }; const id = 10 + j * 2 + i;
    const mid = (q: Rect) => inside((q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2, rect);
    sectors.push({ id, name: names[j * 2 + i], rect, cx: (rect.x0 + rect.x1) / 2, cz: (rect.z0 + rect.z1) / 2,
      roads: roads.map((r) => { const c = clip(r, rect); return c ? { ...r, ...c } : null; }).filter((r): r is Road => !!r),
      blocks: blocks.map((b) => clip(b, rect)).filter((b): b is Rect => !!b),
      buildings: tmp.buildings.filter(mid), lamps: lamps.filter((p) => inside(p.x, p.z, rect)), cars: cars.filter((p) => inside(p.x, p.z, rect)),
      walls: walls.map((w) => { const c = clip(w, { x0: rect.x0, x1: rect.x1 + (i ? 1 : 0), z0: rect.z0 - (j ? 0 : 1), z1: rect.z1 + (j ? 1 : 0) }); return c ? { ...c, h: w.h } : null; }).filter((w): w is Rect & { h: number } => !!w) });
  }
  return { B, z0: -B, z1: B, rect: { x0, x1: x1 + 0.5, z0: -B, z1: B }, name: 'Orla do Porto', water: { x0: x1 + 0.3, x1: x1 + 420, z0: -B - 300, z1: B + 300 }, sectors, roads, interiors: [] };
}
/** Distância horizontal de um ponto ao retângulo (0 dentro). */
export function rectDist(x: number, z: number, r: Rect): number { const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1); return Math.hypot(dx, dz); }
export type LodState = 'off' | 'lo' | 'hi';
export interface LodCfg { load: number; unload: number; hiIn: number; hiOut: number; prep: number; }
export const LOD: LodCfg = { load: 200, unload: 240, hiIn: 95, hiOut: 120, prep: 140 };
/** Máquina de estados do LOD com histerese: off ↔ lo ↔ hi. 'hiReady' = detalhe já montado (assíncrono). */
export function nextLod(cur: LodState, d: number, hiReady: boolean, c: LodCfg = LOD): LodState {
  if (cur === 'off') return d < c.load ? 'lo' : 'off';
  if (d > c.unload) return 'off';
  if (cur === 'lo') return d < c.hiIn && hiReady ? 'hi' : 'lo';
  return d > c.hiOut ? 'lo' : 'hi';
}
