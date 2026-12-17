/** v0.7.5 — Bairro afastado: Conjunto Jardim Aurora, a OESTE do bairro central, ligado pela Estrada da Aurora
 *  (continuação da avenida de mão dupla, 96 m entre campos com guard-rail e postes). Identidade própria: conjunto
 *  habitacional de blocos de 4 andares com quadra no pátio, casas modestas de reboco/tijolo, Praça da Caixa d'Água
 *  com a caixa d'água e o ponto final do ônibus. 2 setores da estrada (48 × 192 m) + 4 setores do bairro (72 × 96 m),
 *  no mesmo streaming/LOD dos setores (lo = impostor mesclado com janelas que acendem à noite; hi = completo). Puro. */
import { Rng } from '../util/rng';
import { type Layout, type Building, type Rect, type Road, type PropXZ, fillBlock, SIDEWALK_W, facadeOf, interiorFits } from './layout';
import type { Expansion, Sector } from './sectorGen';

export const AURORA_ROAD = 96, AURORA_W = 144, AURORA_Z0 = -112, AURORA_Z1 = 76;
/** Sinal novo do atlas de letreiros (SIGN_TEXTS[13]). */
export const SIGN_BAR_CIDA = 13;
export interface Deco { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; color: number; solid?: boolean; }
export interface Landmark { id: string; name: string; x: number; z: number; note: string; }
const CAR_COLORS = [0x9a9a9a, 0x1c1c1c, 0xe8e8e8, 0x7a1f1f, 0x2c3e50, 0x5d6d3a, 0x8a6d3b, 0xb8b2a0];
const CONJ = [0xd9c9a3, 0xc7d4c0, 0xe0c0a8, 0xc9cfd8]; // pastéis do conjunto
const clip = (r: Rect, c: Rect): Rect | null => { const o = { x0: Math.max(r.x0, c.x0), z0: Math.max(r.z0, c.z0), x1: Math.min(r.x1, c.x1), z1: Math.min(r.z1, c.z1) }; return o.x1 - o.x0 > 0.01 && o.z1 - o.z0 > 0.01 ? o : null; };
const inside = (x: number, z: number, r: Rect) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;

export function generateAurora(L: Layout, seed = 2026): Expansion & { landmarks: Landmark[]; link: Road } {
  const B = L.bounds, rng = new Rng(seed);
  const xr = L.roads.filter((r) => r.axis === 'x'); const main = xr.find((r) => r.lanes) ?? xr[Math.floor(xr.length / 2)];
  const X1 = -B, XB = -B - AURORA_ROAD, X0 = XB - AURORA_W, Z0 = AURORA_Z0, Z1 = AURORA_Z1;
  // ruas: a estrada (continua a avenida até o fim do conjunto), 2 ruas norte–sul e 2 leste–oeste dentro do bairro
  const link: Road = { axis: 'x', dir: main.dir, z0: main.z0, z1: main.z1, x0: X0, x1: X1, ...(main.lanes ? { lanes: main.lanes } : {}) };
  const zr = [{ c: XB - 28, w: 10, dir: 1 as const }, { c: XB - 92, w: 9, dir: -1 as const }];
  const xc = [{ c: -78, w: 9, dir: 1 as const }, { c: 40, w: 9, dir: -1 as const }];
  const roads: Road[] = [link,
    ...zr.map((q) => ({ axis: 'z' as const, dir: q.dir, x0: q.c - q.w / 2, x1: q.c + q.w / 2, z0: Z0, z1: Z1 })),
    ...xc.map((q) => ({ axis: 'x' as const, dir: q.dir, z0: q.c - q.w / 2, z1: q.c + q.w / 2, x0: X0, x1: XB }))];
  const xEdges = [X0, ...[...zr].sort((a, b) => a.c - b.c).flatMap((q) => [q.c - q.w / 2, q.c + q.w / 2]), XB];
  const zl = [...xc.map((q) => ({ z0: q.c - q.w / 2, z1: q.c + q.w / 2 })), { z0: main.z0, z1: main.z1 }].sort((a, b) => a.z0 - b.z0);
  const zEdges = [Z0, ...zl.flatMap((q) => [q.z0, q.z1]), Z1];
  const blocks: Rect[] = []; for (let i = 0; i < xEdges.length; i += 2) for (let j = 0; j < zEdges.length; j += 2) blocks.push({ x0: xEdges[i], x1: xEdges[i + 1], z0: zEdges[j], z1: zEdges[j + 1] });
  const tmp = { buildings: [] as Building[] } as unknown as Layout; const SW = SIDEWALK_W;
  const deco: Deco[] = []; const trees: PropXZ[] = []; const fields: (Rect & { color: number })[] = []; const landmarks: Landmark[] = [];
  const col = (b: Rect) => xEdges.indexOf(b.x0) / 2, row = (b: Rect) => zEdges.indexOf(b.z0) / 2;
  let praca: Rect | null = null; const conj: Building[] = [];
  for (const b of blocks) {
    const r = { x0: b.x0 + SW, z0: b.z0 + SW, x1: b.x1 - SW, z1: b.z1 - SW }; if (r.x1 - r.x0 < 8 || r.z1 - r.z0 < 8) continue;
    const c = col(b), j = row(b);
    if (c === 1 && (j === 1 || j === 2)) { // conjunto habitacional: blocos de 4 andares (12 × 10) nas duas frentes, quadra no pátio
      const n = Math.floor((r.x1 - r.x0 + 4) / 16); const w = 12, gap = (r.x1 - r.x0 - n * w) / Math.max(1, n - 1);
      for (const faceN of [true, false]) for (let k = 0; k < n; k++) {
        const x0 = r.x0 + k * (w + gap); const bz0 = faceN ? r.z0 : r.z1 - 10;
        const bd: Building = { x0, x1: x0 + w, z0: bz0, z1: bz0 + 10, floors: 4, style: 'reboco', color: rng.pick(CONJ), face: faceN ? 'N' : 'S', shop: -1, tank: true, rebar: false, balcony: rng.chance(0.5), ac: rng.int(0, 2) };
        tmp.buildings.push(bd); conj.push(bd);
      }
      const cz = (r.z0 + r.z1) / 2, cx = (r.x0 + r.x1) / 2;
      if (j === 2) { // quadra de futebol com traves e alambrado baixo
        fields.push({ x0: cx - 13, x1: cx + 13, z0: cz - 7, z1: cz + 7, color: 0x3f7a4a }); fields.push({ x0: cx - 0.1, x1: cx + 0.1, z0: cz - 7, z1: cz + 7, color: 0xe8e8e0 });
        for (const s of [-1, 1]) { deco.push({ x0: cx + s * 13 - 0.1, y0: 0, z0: cz - 1.6, x1: cx + s * 13 + 0.1, y1: 2.1, z1: cz + 1.6, color: 0xf0f0f0 }); }
        landmarks.push({ id: 'quadra', name: 'Quadra do Conjunto', x: cx, z: cz, note: 'pátio entre os blocos; boa para encontro/negociação ou emboscada (cercada pelos blocos de 4 andares)' });
      } else fields.push({ x0: cx - 10, x1: cx + 10, z0: cz - 5, z1: cz + 5, color: 0x58704a });
      for (let k = 0; k < 4; k++) trees.push({ x: r.x0 + 4 + k * ((r.x1 - r.x0 - 8) / 3), z: cz + (k % 2 ? 9 : -9), rot: k });
      continue;
    }
    if (c === 0 && j === 2 && !praca) { // Praça da Caixa d'Água
      praca = r; const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
      fields.push({ ...r, color: 0x5d7a45 }); fields.push({ x0: cx - 1.5, x1: cx + 1.5, z0: r.z0, z1: r.z1, color: 0xb8b0a0 }); fields.push({ x0: r.x0, x1: r.x1, z0: cz - 1.5, z1: cz + 1.5, color: 0xb8b0a0 });
      // caixa d'água: coluna + reservatório (sólida)
      const tx = cx + 10, tz = cz + 10;
      deco.push({ x0: tx - 1, y0: 0, z0: tz - 1, x1: tx + 1, y1: 13, z1: tz + 1, color: 0xbdb6a8, solid: true });
      deco.push({ x0: tx - 3, y0: 13, z0: tz - 3, x1: tx + 3, y1: 17.5, z1: tz + 3, color: 0xd8d2c4 });
      deco.push({ x0: tx - 3.2, y0: 17.5, z0: tz - 3.2, x1: tx + 3.2, y1: 17.8, z1: tz + 3.2, color: 0x6c6a66 });
      for (const [bx, bz] of [[-8, -6], [8, -6], [-8, 6]]) deco.push({ x0: cx + bx - 1, y0: 0.15, z0: cz + bz - 0.25, x1: cx + bx + 1, y1: 0.6, z1: cz + bz + 0.25, color: 0x7a5a3c }); // bancos
      for (let k = 0; k < 6; k++) trees.push({ x: r.x0 + 3 + (k % 3) * ((r.x1 - r.x0 - 6) / 2), z: k < 3 ? r.z0 + 3 : r.z1 - 3, rot: k });
      landmarks.push({ id: 'praca', name: "Praça da Caixa d'Água", x: cx, z: cz, note: "praça aberta com a caixa d'água (ponto alto visível de longe); bom ponto de encontro, campana ou troca" });
      // ponto final do ônibus na calçada da estrada (lado norte da praça)
      const sz = b.z0 + 1.2, sx = cx - 6; deco.push({ x0: sx - 2, y0: 2.4, z0: sz - 0.8, x1: sx + 2, y1: 2.55, z1: sz + 0.8, color: 0x3a5a7a }); for (const dx of [-1.8, 1.8]) deco.push({ x0: sx + dx - 0.06, y0: 0.15, z0: sz + 0.6, x1: sx + dx + 0.06, y1: 2.4, z1: sz + 0.72, color: 0x8a8a8a });
      deco.push({ x0: sx - 1.6, y0: 0.15, z0: sz + 0.2, x1: sx + 1.6, y1: 0.55, z1: sz + 0.6, color: 0x6a6a6a });
      landmarks.push({ id: 'ponto', name: 'Ponto Final da Aurora', x: sx, z: sz, note: 'ponto final do ônibus na Estrada da Aurora, na entrada do conjunto; chegada/saída de testemunhas e suspeitos' });
      continue;
    }
    fillBlock(rng, r, b, 1e9, tmp);
    for (const bd of tmp.buildings) if (inside((bd.x0 + bd.x1) / 2, (bd.z0 + bd.z1) / 2, r) && !conj.includes(bd) && bd.floors > 3) bd.floors = 3; // periferia: casas baixas
  }
  // interiores: bar (letreiro novo), mercadinho e um bloco do conjunto (prédio com portaria e apartamentos)
  const interiors: Expansion['interiors'] = []; const used: Building[] = [];
  const far = (b: Building) => !used.some((u) => Math.hypot(facadeOf(u, '').x - facadeOf(b, '').x, facadeOf(u, '').z - facadeOf(b, '').z) < 22);
  const fits = (b: Building, k: 'bar' | 'mercadinho' | 'predio') => { const f = facadeOf(b, ''); return !b.interior && interiorFits(k, f.w!, f.d!) && b.x0 > X0 + 4 && b.x1 < XB - 2 && b.z0 > Z0 + 4 && b.z1 < Z1 - 4 && far(b) && roads.some((q) => f.x > q.x0 - 5 && f.x < q.x1 + 5 && f.z > q.z0 - 5 && f.z < q.z1 + 5 && !(q === link && f.x > XB)); };
  const near = (b: Building) => { const f = facadeOf(b, ''); return Math.hypot(f.x - (XB - 30), f.z - (main.z0 + main.z1) / 2); };
  const pick = (k: 'bar' | 'mercadinho' | 'predio', name: string, list: Building[], shop?: number) => { const b = list.filter((q) => fits(q, k)).sort((a, c) => near(a) - near(c))[0]; if (!b) return; b.interior = k; if (shop !== undefined) b.shop = shop; b.balcony = false; used.push(b); interiors.push({ kind: k as Expansion['interiors'][number]['kind'], name, b }); };
  const houses = tmp.buildings.filter((b) => !conj.includes(b));
  pick('bar', 'BAR DA CIDA', houses.filter((b) => b.shop >= 0), SIGN_BAR_CIDA);
  pick('mercadinho', 'MERCADINHO DO ZÉ — AURORA', houses.filter((b) => b.shop >= 0), 1);
  pick('predio', 'CONJUNTO AURORA — BLOCO 4', conj);
  for (const it of interiors) { const f = facadeOf(it.b, it.name); landmarks.push({ id: it.kind === 'bar' ? 'bar' : it.kind === 'predio' ? 'bloco4' : 'mercadinho', name: it.name, x: f.x, z: f.z, note: it.kind === 'bar' ? 'bar de esquina com interior (balcão, mesas); ponto de informantes e briga' : it.kind === 'predio' ? 'bloco do conjunto com portaria e apartamentos visitáveis; cativeiro/esconderijo ou mandado de busca' : 'mercadinho com interior; roubo/extorsão do comércio local' }); }
  // postes e carros estacionados
  const lamps: PropXZ[] = []; const cars: (PropXZ & { color: number })[] = [];
  const zcs = zr.map((q) => q.c), xcs = [...xc.map((q) => q.c), (main.z0 + main.z1) / 2];
  for (const r of roads) {
    const along = r.axis === 'z'; const isLink = r === link;
    const a0 = along ? Z0 + 6 : X0 + 6, a1 = along ? Z1 - 6 : (isLink ? X1 - 4 : XB - 4);
    for (let a = a0 + 8; a < a1; a += 26) { if (along ? xcs.some((c) => Math.abs(a - c) < 9) : zcs.some((c) => Math.abs(a - c) < 9)) continue; lamps.push(along ? { x: r.x1 + 0.6, z: a, rot: -Math.PI / 2 } : { x: a, z: r.z1 + 0.6, rot: Math.PI }); if (isLink && a > XB) lamps.push({ x: a + 13, z: r.z0 - 0.6, rot: 0 }); }
    for (let a = a0 + rng.range(0, 8); a < Math.min(a1, along ? a1 : XB - 4); a += rng.range(10, 18)) { if ((along ? xcs.some((c) => Math.abs(a - c) < 10) : zcs.some((c) => Math.abs(a - c) < 10)) || !rng.chance(0.4)) continue; const side = rng.chance(0.5);
      const s = along ? (side ? r.x0 + 1.1 : r.x1 - 1.1) : (side ? r.z0 + 1.1 : r.z1 - 1.1); const flip = rng.chance(0.5) ? 0 : Math.PI; cars.push(along ? { x: s, z: a, rot: flip, color: rng.pick(CAR_COLORS) } : { x: a, z: s, rot: Math.PI / 2 + flip, color: rng.pick(CAR_COLORS) }); }
  }
  // estrada: campos dos dois lados, guard-rail visível (não há barreira invisível — a pista e o acostamento são livres)
  fields.push({ x0: XB, x1: X1, z0: Z0, z1: main.z0 - 2.5, color: 0x6a7a4a }, { x0: XB, x1: X1, z0: main.z1 + 2.5, z1: Z1, color: 0x6a7a4a });
  fields.push({ x0: XB, x1: X1, z0: main.z0 - 2.5, z1: main.z0, color: 0x8a8578 }, { x0: XB, x1: X1, z0: main.z1, z1: main.z1 + 2.5, color: 0x8a8578 }); // acostamento
  for (let k = 0; k < 10; k++) trees.push({ x: XB + 6 + k * 9.5, z: k % 2 ? main.z0 - 9 - rng.range(0, 14) : main.z1 + 9 + rng.range(0, 14), rot: k });
  const walls: (Rect & { h: number })[] = [
    { x0: XB + 2, x1: X1 - 0.6, z0: main.z0 - 2.8, z1: main.z0 - 2.5, h: 0.8 }, { x0: XB + 2, x1: X1 - 0.6, z0: main.z1 + 2.5, z1: main.z1 + 2.8, h: 0.8 }, // guard-rails
    { x0: X0 - 0.3, x1: X0 + 0.3, z0: Z0, z1: Z1, h: 2.6 }, { x0: X0, x1: X1, z0: Z0 - 0.3, z1: Z0 + 0.3, h: 2.6 }, { x0: X0, x1: X1, z0: Z1 - 0.3, z1: Z1 + 0.3, h: 2.6 },
  ];
  landmarks.unshift({ id: 'trevo', name: 'Trevo da Estrada da Aurora', x: XB - 28, z: (main.z0 + main.z1) / 2, note: 'cruzamento da estrada com a Rua da Caixa d\u2019Água na entrada do conjunto; ponto natural para blitz/bloqueio e perseguição' });
  // setores: 2 da estrada (48 m) + 4 do bairro
  const rects: { r: Rect; name: string }[] = [
    { r: { x0: XB + 48, x1: X1, z0: Z0, z1: Z1 }, name: 'Estrada da Aurora — Leste' }, { r: { x0: XB, x1: XB + 48, z0: Z0, z1: Z1 }, name: 'Estrada da Aurora — Oeste' },
    { r: { x0: XB - 72, x1: XB, z0: Z0, z1: (Z0 + Z1) / 2 }, name: 'Jardim Aurora — Conjunto Norte' }, { r: { x0: X0, x1: XB - 72, z0: Z0, z1: (Z0 + Z1) / 2 }, name: 'Jardim Aurora — Norte' },
    { r: { x0: XB - 72, x1: XB, z0: (Z0 + Z1) / 2, z1: Z1 }, name: 'Jardim Aurora — Conjunto Sul' }, { r: { x0: X0, x1: XB - 72, z0: (Z0 + Z1) / 2, z1: Z1 }, name: 'Jardim Aurora — Praça' },
  ];
  const ctr = (q: { x0: number; x1: number; z0: number; z1: number }) => [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2] as const;
  const sectors: Sector[] = rects.map(({ r: rect, name }, k) => {
    const mid = (q: Rect) => inside(...ctr(q), rect); const pad = { x0: rect.x0 - (rect.x0 <= X0 ? 1 : 0), x1: rect.x1, z0: rect.z0 - (rect.z0 <= Z0 ? 1 : 0), z1: rect.z1 + (rect.z1 >= Z1 ? 1 : 0) };
    return { id: 20 + k, name, rect, cx: (rect.x0 + rect.x1) / 2, cz: (rect.z0 + rect.z1) / 2,
      roads: roads.map((q) => { const c = clip(q, rect); return c ? { ...q, ...c } : null; }).filter((q): q is Road => !!q),
      blocks: blocks.map((b) => clip(b, rect)).filter((b): b is Rect => !!b), buildings: tmp.buildings.filter(mid),
      lamps: lamps.filter((p) => inside(p.x, p.z, rect)), cars: cars.filter((p) => inside(p.x, p.z, rect)),
      walls: walls.map((w) => { const c = clip(w, pad); return c ? { ...c, h: w.h } : null; }).filter((w): w is Rect & { h: number } => !!w),
      trees: trees.filter((p) => inside(p.x, p.z, rect)), fields: fields.map((f) => { const c = clip(f, rect); return c ? { ...c, color: f.color } : null; }).filter((f): f is Rect & { color: number } => !!f),
      deco: deco.filter((d) => inside((d.x0 + d.x1) / 2, (d.z0 + d.z1) / 2, rect)) } as Sector;
  });
  return { B, z0: Z0, z1: Z1, rect: { x0: X0 - 0.5, x1: X1, z0: Z0, z1: Z1 }, name: 'Jardim Aurora', sectors, roads, interiors, landmarks, link };
}
