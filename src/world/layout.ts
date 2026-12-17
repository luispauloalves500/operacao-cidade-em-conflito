/** Gerador determinístico (seed) do bairro de teste: fatia da Vila Esperança, Santa Guanabara.
 *  Puro (sem Three.js) para ser testável e reaproveitável no streaming por setores. */
import { Rng } from '../util/rng';

export type Face = 'N' | 'S' | 'E' | 'W';
export interface Rect { x0: number; z0: number; x1: number; z1: number; }
export type InteriorKind = 'bar' | 'farmacia' | 'mercadinho' | 'predio' | 'deposito' | /** v0.7.3 */ 'barbearia' | 'lanchonete' | 'oficina';
export interface Building extends Rect { special?: 'batalhao' | 'garagem' | 'galpao' | 'residencia'; /** v0.7.2: prédio com interior visitável */ interior?: InteriorKind; floors: number; style: 'reboco' | 'tijolo'; color: number; face: Face; shop: number; tank: boolean; rebar: boolean; balcony: boolean; ac: number; }
/** dir: mão única (+1 = sentido crescente do eixo da rua). Ruas estreitas da Vila são de mão única. */
export interface Road extends Rect { axis: 'x' | 'z'; dir: 1 | -1; /** v0.7.3: avenidas de mão dupla com 2 faixas por sentido (dir = sentido de referência) */ lanes?: 2; }
export interface Poi { name: string; x: number; z: number; }
/** Local da ocorrência de teste: fachada (x,z na parede) e normal para fora. */
export interface Incident extends Poi { nx: number; nz: number; w?: number; d?: number; /** v0.7.2: pontos livres DENTRO do prédio (o local negativo = para dentro, t) — evento no interior */ inside?: [number, number][]; }
export interface PropXZ { x: number; z: number; rot: number; }
export interface Car extends PropXZ { color: number; }
export interface Layout {
  seed: number; bounds: number;
  roads: Road[]; blocks: (Rect & { kind: 'casas' | 'praca' | 'base' })[]; buildings: Building[]; walls: (Rect & { h: number })[];
  lamps: PropXZ[]; poles: PropXZ[]; wires: [number, number][]; bins: PropXZ[]; cars: Car[]; trees: PropXZ[]; benches: PropXZ[];
  targets: PropXZ[]; barriers: PropXZ[]; spawn: PropXZ; carSpawn: PropXZ; pois: Poi[]; incident: Incident;
  /** CP04: local da abordagem (fachada de loja) e o galpão com interior (prisão com resistência). */
  stop: Incident; galpao: Incident;
  /** CP06: residência do jogador (apartamento térreo com interior). */
  residencia: Incident;
  /** v0.7.2: prédios com interior visitável (porta real, mobília, luz e colisão; montados sob demanda). */
  interiors: { kind: InteriorKind; name: string; b: Building }[];
}

export const SHOP_SIGNS = ['PADARIA ESPERANÇA', 'MERCADINHO DO ZÉ', 'FARMÁCIA BEM-ESTAR', 'BAR DO TONHÃO', 'AÇAÍ DA VILA', 'OFICINA DOIS IRMÃOS', 'SALÃO BELA VISTA', 'LANCHONETE GUANABARA', 'ARMARINHO CRUZEIRO', 'CHAVEIRO 24H', 'PAPELARIA ESTRELA', 'LAN HOUSE CONECTA'] as const;
/** Letreiros do atlas: lojas + placa do batalhão (índice 12). */
export const SIGN_TEXTS = [...SHOP_SIGNS, 'UOE · 1º BATALHÃO', 'BAR DA CIDA'] as const; // v0.7.5: 13 = Bar da Cida (Jardim Aurora)
export const BATTALION_SIGN = SHOP_SIGNS.length;
const PALETTE = [0xe8d3a0, 0xd9a47a, 0xb9cfa4, 0x9fc0c8, 0xe6b8b0, 0xf1e6cf, 0xc7b6d6, 0xd6c27a, 0xa9b8a0, 0xe3c9a8, 0x8fb3b0, 0xf0cfa0, 0xd98c6a, 0x7fa7c9, 0xe9e07a, 0xb7d98c, 0xf2b5c4, 0x9ad1c1]; // v0.7.2: paleta mais variada
const CAR_COLORS = [0xd9d9d9, 0x1d1f22, 0x8a1c1c, 0x2c4a7a, 0xe2e2e2, 0x6b6f72, 0x35553a, 0xb8a46a, 0xf2f2f2, 0x3a3a46];
export const SIDEWALK_H = 0.15;
/** v0.7.2 — larguras: ruas locais (mão única) 9–10,5 m, avenidas 12,5–14 m, calçadas 3,3 m (antes 6–8 m e 2,2 m). */
export const STREET_W = [9, 9.5, 10, 10.5], AVENUE_W = [12.5, 13, 13.5, 14], SIDEWALK_W = 3.3;
/** Índices das avenidas: 2ª rua norte–sul (x ≈ −22) e 2ª rua leste–oeste (z ≈ −18). */
export const AVENUE_X = 1, AVENUE_Z = 1;

export function generateLayout(seed = 1408): Layout {
  const rng = new Rng(seed);
  const B = 112;
  const L: Layout = { seed, bounds: B, roads: [], blocks: [], buildings: [], walls: [], lamps: [], poles: [], wires: [], bins: [], cars: [], trees: [], benches: [], targets: [], barriers: [], spawn: { x: 0, z: 0, rot: 0 }, carSpawn: { x: 0, z: 0, rot: 0 }, pois: [], incident: { name: '', x: 0, z: 0, nx: 0, nz: 1 }, stop: { name: '', x: 0, z: 0, nx: 0, nz: 1 }, galpao: { name: '', x: 0, z: 0, nx: 0, nz: 1, w: 10, d: 9 }, residencia: { name: '', x: 0, z: 0, nx: 0, nz: 1, w: 8, d: 8 }, interiors: [] };
  // eixos de ruas com irregularidade. v0.7.2: ruas 1,5× mais largas — locais 9–10,5 m, avenidas 12,5–14 m
  // (antes: 6–8 m). A mesma quantidade de sorteios do Rng mantém o resto do bairro determinístico.
  const xs = [-70, -22, 26, 72].map((v) => v + rng.range(-4, 4));
  const zs = [-66, -18, 30, 76].map((v) => v + rng.range(-4, 4));
  const wx = xs.map((_, i) => rng.pick(i === AVENUE_X ? AVENUE_W : STREET_W)), wz = zs.map((_, i) => rng.pick(i === AVENUE_Z ? AVENUE_W : STREET_W));
  xs.forEach((x, i) => L.roads.push({ axis: 'z', dir: i % 2 === 0 ? 1 : -1, x0: x - wx[i] / 2, x1: x + wx[i] / 2, z0: -B, z1: B, ...(i === AVENUE_X ? { lanes: 2 as const } : {}) }));
  zs.forEach((z, i) => L.roads.push({ axis: 'x', dir: i % 2 === 0 ? -1 : 1, z0: z - wz[i] / 2, z1: z + wz[i] / 2, x0: -B, x1: B, ...(i === AVENUE_Z ? { lanes: 2 as const } : {}) }));
  const xEdges = [-B, ...xs.flatMap((x, i) => [x - wx[i] / 2, x + wx[i] / 2]), B];
  const zEdges = [-B, ...zs.flatMap((z, i) => [z - wz[i] / 2, z + wz[i] / 2]), B];
  // quarteirões (calçada elevada = retângulo inteiro do quarteirão)
  for (let i = 0; i < xEdges.length; i += 2) for (let j = 0; j < zEdges.length; j += 2) {
    L.blocks.push({ x0: xEdges[i], x1: xEdges[i + 1], z0: zEdges[j], z1: zEdges[j + 1], kind: 'casas' });
  }
  // quarteirão central-ish vira praça; um vizinho vira posto avançado da UOE (estande de teste)
  const inner = L.blocks.filter((b) => b.x0 > -B && b.x1 < B && b.z0 > -B && b.z1 < B);
  const praca = inner[Math.floor(inner.length / 2)]; praca.kind = 'praca';
  const base = inner.find((b) => b !== praca && Math.abs(b.x0 - praca.x0) < 1)!; base.kind = 'base';
  for (const b of L.blocks) {
    const r = { x0: b.x0 + SIDEWALK_W, z0: b.z0 + SIDEWALK_W, x1: b.x1 - SIDEWALK_W, z1: b.z1 - SIDEWALK_W };
    if (b.kind === 'casas') fillBlock(rng, r, b, B, L);
    else if (b.kind === 'praca') fillPraca(rng, r, L);
    else fillBase(rng, r, L);
  }
  // postes de luz e de energia nas calçadas ao longo de cada rua (fiação emaranhada entre postes)
  for (const road of L.roads) {
    const along = road.axis === 'z';
    const a0 = -B + 6, a1 = B - 6;
    const sides = along ? [road.x0 - 0.6, road.x1 + 0.6] : [road.z0 - 0.6, road.z1 + 0.6];
    let prev = -1;
    for (let a = a0 + rng.range(0, 6); a < a1; a += rng.range(26, 32)) {
      if (nearCrossing(a, along ? zs : xs, along ? wz : wx)) continue;
      const s = sides[0];
      const p = along ? { x: s, z: a, rot: 0 } : { x: a, z: s, rot: Math.PI / 2 };
      const idx = L.poles.push(p) - 1;
      if (prev >= 0) L.wires.push([prev, idx]);
      prev = idx;
    }
    for (let a = a0 + 12; a < a1; a += 24) {
      if (nearCrossing(a, along ? zs : xs, along ? wz : wx)) continue;
      const s = sides[1];
      L.lamps.push(along ? { x: s, z: a, rot: -Math.PI / 2 } : { x: a, z: s, rot: Math.PI });
    }
    // carros estacionados junto ao meio-fio
    for (let a = a0 + rng.range(0, 8); a < a1; a += rng.range(6, 14)) {
      if (nearCrossing(a, along ? zs : xs, along ? wz : wx, 9) || !rng.chance(0.55)) continue;
      const side = rng.chance(0.5) ? 0 : 1;
      const off = side === 0 ? 1.1 : -1.1;
      const s = (along ? (side === 0 ? road.x0 : road.x1) : (side === 0 ? road.z0 : road.z1)) + off;
      const flip = rng.chance(0.5) ? 0 : Math.PI;
      const car = along ? { x: s, z: a, rot: flip } : { x: a, z: s, rot: Math.PI / 2 + flip };
      if (Math.abs(car.x) < B - 10 && Math.abs(car.z) < B - 10) L.cars.push({ ...car, color: rng.pick(CAR_COLORS) });
    }
    // barreiras nas pontas das ruas (limite do mapa de teste)
    // CP05: a ponta norte da 3ª avenida continua como estrada de acesso ao Morro do Cruzeiro (sem barreira)
    for (const end of [-B + 1.5, B - 1.5]) if (!(road === L.roads[2] && end < 0)) L.barriers.push(along ? { x: (road.x0 + road.x1) / 2, z: end, rot: 0 } : { x: end, z: (road.z0 + road.z1) / 2, rot: Math.PI / 2 });
  }
  // lixeiras
  for (const b of L.blocks) if (b.kind === 'casas') for (let k = 0; k < 3; k++) {
    const onX = rng.chance(0.5);
    L.bins.push(onX ? { x: rng.range(b.x0 + 4, b.x1 - 4), z: rng.chance(0.5) ? b.z0 + 0.7 : b.z1 - 0.7, rot: 0 } : { x: rng.chance(0.5) ? b.x0 + 0.7 : b.x1 - 0.7, z: rng.range(b.z0 + 4, b.z1 - 4), rot: 0 });
  }
  // pontos de patrulha (GPS): fachadas de lojas conhecidas, longe do batalhão e entre si
  const bx = L.spawn.x, bz = L.spawn.z; const used = new Set<number>();
  const shops = L.buildings.filter((b) => b.shop >= 0 && !b.special).map((b) => {
    const mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2; const o = 3.2;
    const p = b.face === 'N' ? { x: mx, z: b.z0 - o } : b.face === 'S' ? { x: mx, z: b.z1 + o } : b.face === 'E' ? { x: b.x1 + o, z: mz } : { x: b.x0 - o, z: mz };
    return { b, ...p, d: Math.hypot(p.x - bx, p.z - bz) };
  }).filter((s) => Math.abs(s.x) < B - 8 && Math.abs(s.z) < B - 8).sort((a, b) => a.d - b.d);
  for (const s of shops) {
    if (L.pois.length >= 3) break;
    if (s.d < 45 || used.has(s.b.shop) || L.pois.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 45)) continue;
    used.add(s.b.shop); L.pois.push({ name: SHOP_SIGNS[s.b.shop], x: s.x, z: s.z });
  }
  // ocorrência de teste: preferir o "Mercadinho do Zé" (ou outra loja) a 55–150 m do batalhão, fachada larga
  const cand = shops.filter((s) => s.d > 55 && s.d < 150 && !L.pois.some((p) => p.x === s.x && p.z === s.z)
    && ((s.b.face === 'N' || s.b.face === 'S') ? s.b.x1 - s.b.x0 : s.b.z1 - s.b.z0) >= 8);
  const pick = cand.find((s) => s.b.shop === 1) ?? cand[0] ?? shops[shops.length - 1];
  if (pick) {
    const b = pick.b; const n = b.face === 'N' ? [0, -1] : b.face === 'S' ? [0, 1] : b.face === 'E' ? [1, 0] : [-1, 0];
    const wx = b.face === 'E' ? b.x1 : b.face === 'W' ? b.x0 : (b.x0 + b.x1) / 2, wz = b.face === 'S' ? b.z1 : b.face === 'N' ? b.z0 : (b.z0 + b.z1) / 2;
    L.incident = { name: SHOP_SIGNS[b.shop], x: wx, z: wz, nx: n[0], nz: n[1] };
  }
  const facade = facadeOf;
  const far = (x: number, z: number, r: number) => Math.hypot(x - L.incident.x, z - L.incident.z) > r;
  // abordagem: outra fachada de loja, 50–140 m do batalhão, longe do assalto
  const st = shops.find((q) => q.d > 50 && q.d < 140 && far(q.x, q.z, 40) && q.b.shop !== 1) ?? shops[Math.floor(shops.length / 2)];
  if (st) L.stop = facade(st.b, SHOP_SIGNS[st.b.shop]);
  // galpão: prédio sem loja, fachada larga, dentro do bairro; vira um interior oco (montado pelo jogo)
  const inCasas = (b: Building) => L.blocks.some((k) => k.kind === 'casas' && b.x0 >= k.x0 - 0.5 && b.x1 <= k.x1 + 0.5 && b.z0 >= k.z0 - 0.5 && b.z1 <= k.z1 + 0.5);
  const gal = L.buildings.filter((b) => !b.special && b.shop < 0 && inCasas(b)).map((b) => ({ b, f: facade(b, 'GALPÃO') }))
    .filter(({ f }) => f.w! >= 9 && f.d! >= 8 && f.w! <= 16 && f.d! <= 14 && Math.abs(f.x) < B - 14 && Math.abs(f.z) < B - 14)
    .map((q) => ({ ...q, d: Math.hypot(q.f.x - bx, q.f.z - bz) }))
    .filter((q) => q.d > 60 && q.d < 160 && far(q.f.x, q.f.z, 35) && Math.hypot(q.f.x - L.stop.x, q.f.z - L.stop.z) > 35)
    .sort((a, b) => a.d - b.d)[0];
  if (gal) { gal.b.special = 'galpao'; gal.b.floors = 1; L.galpao = gal.f; }
  // residência (CP06): casa térrea pequena perto do batalhão, longe das ocorrências
  const nearAny = (x: number, z: number, r: number) => [L.incident, L.stop, L.galpao].some((q) => q && Math.hypot(q.x - x, q.z - z) < r);
  const resC = L.buildings.filter((b) => !b.special && b.shop < 0 && inCasas(b)).map((b) => ({ b, f: facade(b, 'RESIDÊNCIA') }))
    .filter(({ f }) => f.w! >= 6.5 && f.d! >= 6.5 && f.w! <= 13 && f.d! <= 12 && Math.abs(f.x) < B - 12 && Math.abs(f.z) < B - 12)
    .map((q) => ({ ...q, d: Math.hypot(q.f.x - bx, q.f.z - bz) }));
  const res = resC.filter((q) => q.d > 35 && q.d < 140 && !nearAny(q.f.x, q.f.z, 30)).sort((a, b) => a.d - b.d)[0] ?? resC.filter((q) => !nearAny(q.f.x, q.f.z, 12)).sort((a, b) => a.d - b.d)[0];
  if (res) { res.b.special = 'residencia'; res.b.floors = 1; L.residencia = { ...res.f, name: 'Residência' }; }
  pickInteriors(L, pick?.b ?? null, bx, bz);
  return L;
}

/** v0.7.2 — escolhe os prédios com interior: o mercadinho do assalto (assalto acontece lá dentro), uma padaria/bar,
 *  uma farmácia e um prédio residencial com portaria e 2 apartamentos. Pós-processamento: não consome o Rng. */
function pickInteriors(L: Layout, store: Building | null, bx: number, bz: number): void {
  const B = L.bounds; const used: Building[] = [];
  const dims = (b: Building) => { const f = facadeOf(b, ''); return { f, W: f.w!, D: f.d! }; };
  const sites = [L.stop, L.galpao, L.residencia];
  const ok = (b: Building, kind: InteriorKind) => {
    const { f, W, D } = dims(b); if (b.special || b.interior || !interiorFits(kind, W, D)) return false;
    if (Math.abs(f.x) > B - 10 || Math.abs(f.z) > B - 10) return false;
    if (sites.some((q) => Math.hypot(q.x - f.x, q.z - f.z) < 6)) return false; // não mexe na abordagem/galpão/residência
    return !used.some((u) => { const g = facadeOf(u, ''); return Math.hypot(g.x - f.x, g.z - f.z) < 22; });
  };
  const dist = (b: Building) => { const f = facadeOf(b, ''); return Math.hypot(f.x - bx, f.z - bz); };
  const mark = (b: Building, kind: InteriorKind, name: string) => { b.interior = kind; used.push(b); L.interiors.push({ kind, name, b }); };
  if (store && ok(store, 'mercadinho')) mark(store, 'mercadinho', SHOP_SIGNS[store.shop] ?? 'MERCADINHO');
  const shopPick = (kind: InteriorKind, prefer: number[], fallbackSign: number) => {
    const c = L.buildings.filter((b) => b.shop >= 0 && ok(b, kind) && dist(b) > 30 && dist(b) < 160).sort((a, b) => (prefer.includes(b.shop) ? 0 : 1) - (prefer.includes(a.shop) ? 0 : 1) || dist(a) - dist(b));
    const b = c[0]; if (!b) return; if (!prefer.includes(b.shop)) b.shop = fallbackSign; mark(b, kind, SHOP_SIGNS[b.shop]);
  };
  shopPick('bar', [0, 3, 7], 3); shopPick('farmacia', [2], 2);
  const res = L.buildings.filter((b) => b.shop < 0 && b.floors >= 2 && ok(b, 'predio') && dist(b) > 30 && dist(b) < 170).sort((a, b) => dist(a) - dist(b))[0];
  if (res) { res.floors = Math.max(3, res.floors); res.balcony = true; mark(res, 'predio', 'EDIFÍCIO ESPERANÇA'); }
  // v0.7.3: mais interiores, espalhados (≥ 22 m entre si): salão/barbearia e lanchonete
  shopPick('barbearia', [6], 6); shopPick('lanchonete', [7, 4], 7);
}
/** Requisitos mínimos de planta por tipo (lado da fachada W × profundidade D). */
export function interiorFits(kind: InteriorKind, W: number, D: number): boolean {
  if (kind === 'deposito') return W >= 10 && D >= 9.5;
  if (kind === 'oficina') return W >= 8 && D >= 8.5;
  if (kind === 'predio') return W >= 7 && W <= 13 && D >= 8.6 && D <= 15;
  if (kind === 'mercadinho') return W >= 7 && D >= 8;
  return W >= 6 && D >= 7.5;
}

function nearCrossing(a: number, centers: number[], widths: number[], margin = 6): boolean {
  return centers.some((c, i) => Math.abs(a - c) < widths[i] / 2 + margin);
}

export function fillBlock(rng: Rng, r: Rect, blk: Rect, B: number, L: Layout): void {
  const w = r.x1 - r.x0, d = r.z1 - r.z0;
  // divide em duas fileiras pelo eixo maior; cada lote fica de frente para uma rua
  const splitX = w < d;
  const mid = splitX ? (r.x0 + r.x1) / 2 : (r.z0 + r.z1) / 2;
  const rows: { rect: Rect; face: Face }[] = splitX
    ? [{ rect: { ...r, x1: mid }, face: 'W' }, { rect: { ...r, x0: mid }, face: 'E' }]
    : [{ rect: { ...r, z1: mid }, face: 'N' }, { rect: { ...r, z0: mid }, face: 'S' }];
  for (const row of rows) {
    // lados voltados para fora do mapa não têm rua: vira fundo; mantemos frente mesmo assim (fachada)
    const along0 = splitX ? row.rect.z0 : row.rect.x0, along1 = splitX ? row.rect.z1 : row.rect.x1;
    let a = along0;
    while (a < along1 - 3) {
      let f = rng.range(5, 10.5); if (along1 - (a + f) < 5) f = along1 - a;
      const gap = rng.chance(0.18) ? rng.range(1.2, 1.8) : 0; // beco
      const depthCut = rng.range(0, 3);
      const lot: Rect = splitX
        ? { x0: row.rect.x0 + (row.face === 'E' ? depthCut : 0), x1: row.rect.x1 - (row.face === 'W' ? depthCut : 0), z0: a, z1: a + f - gap }
        : { z0: row.rect.z0 + (row.face === 'S' ? depthCut : 0), z1: row.rect.z1 - (row.face === 'N' ? depthCut : 0), x0: a, x1: a + f - gap };
      // pequeno recuo/avanço de fachada para quebrar a linha
      const set = rng.range(0, 0.8);
      if (row.face === 'W') lot.x0 += set; if (row.face === 'E') lot.x1 -= set;
      if (row.face === 'N') lot.z0 += set; if (row.face === 'S') lot.z1 -= set;
      const floors = rng.chance(0.12) ? 4 : rng.chance(0.45) ? 3 : rng.chance(0.6) ? 2 : 1;
      const tijolo = rng.chance(0.3);
      const outer = Math.abs(blk.x0) >= B - 0.1 || Math.abs(blk.x1) >= B - 0.1 || Math.abs(blk.z0) >= B - 0.1 || Math.abs(blk.z1) >= B - 0.1;
      L.buildings.push({
        ...lot, floors: outer ? Math.max(floors, 3) : floors, style: tijolo ? 'tijolo' : 'reboco',
        color: tijolo ? 0xb0643c : rng.pick(PALETTE), face: row.face,
        shop: !tijolo && rng.chance(0.5) ? rng.int(0, SHOP_SIGNS.length - 1) : -1,
        tank: rng.chance(0.65), rebar: tijolo || rng.chance(0.2), balcony: floors > 1 && rng.chance(0.45), ac: rng.int(0, 2),
      });
      a += f;
    }
  }
}

function fillPraca(rng: Rng, r: Rect, L: Layout): void {
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  for (let k = 0; k < 16; k++) {
    const t = (k / 16) * Math.PI * 2, rr = Math.min(r.x1 - r.x0, r.z1 - r.z0) * 0.38;
    L.trees.push({ x: cx + Math.cos(t) * rr + rng.range(-1, 1), z: cz + Math.sin(t) * rr + rng.range(-1, 1), rot: rng.range(0, 6.28) });
  }
  for (let k = 0; k < 8; k++) {
    const t = (k / 8) * Math.PI * 2 + 0.2, rr = Math.min(r.x1 - r.x0, r.z1 - r.z0) * 0.24;
    L.benches.push({ x: cx + Math.cos(t) * rr, z: cz + Math.sin(t) * rr, rot: -t + Math.PI / 2 });
  }
  L.walls.push({ x0: cx - 1.6, x1: cx + 1.6, z0: cz - 1.6, z1: cz + 1.6, h: 0.9 }); // chafariz/canteiro central
}

function fillBase(rng: Rng, r: Rect, L: Layout): void {
  // muro perimetral com portão voltado para a praça (norte/sul) e estande com alvos de aço
  const h = 2.4, t = 0.3;
  const gate = (r.x0 + r.x1) / 2;
  L.walls.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z0 + t, h });
  L.walls.push({ x0: r.x0, x1: gate - 3, z0: r.z1 - t, z1: r.z1, h });
  L.walls.push({ x0: gate + 3, x1: r.x1, z0: r.z1 - t, z1: r.z1, h });
  L.walls.push({ x0: r.x0, x1: r.x0 + t, z0: r.z0, z1: r.z1, h });
  L.walls.push({ x0: r.x1 - t, x1: r.x1, z0: r.z0, z1: r.z1, h });
  // garagem (galpão) e prédio do 1º Batalhão da UOE (base do jogador)
  L.buildings.push({ special: 'garagem', x0: r.x0 + 1, x1: r.x0 + 12, z0: r.z0 + 1, z1: r.z0 + 11, floors: 2, style: 'reboco', color: 0x8fa3a8, face: 'E', shop: -1, tank: true, rebar: false, balcony: false, ac: 2 });
  L.buildings.push({ special: 'batalhao', x0: r.x0 + 1, x1: r.x0 + 12, // v0.7.2: 2 m mais estreito (pátio menor com as ruas largas)
    z0: r.z0 + 13, z1: r.z1 - 1.5, floors: 3, style: 'reboco', color: 0x7f97a0, face: 'E', shop: BATTALION_SIGN, tank: true, rebar: false, balcony: true, ac: 2 });
  // estande: linha de tiro ao fundo (sul), divisórias e alvos em distâncias variadas
  for (let k = 0; k < 8; k++) {
    const x = r.x0 + 16 + k * ((r.x1 - r.x0 - 20) / 7);
    const z = r.z0 + 3 + (k % 3) * 2.5;
    L.targets.push({ x, z, rot: 0 });
  }
  L.walls.push({ x0: r.x0 + 14, x1: r.x1 - 2, z0: r.z0 + 0.4, z1: r.z0 + 1.2, h: 3.2 }); // espaldão
  for (let k = 0; k < 3; k++) L.walls.push({ x0: gate - 5.4 + k * 8, x1: gate - 5.0 + k * 8, z0: r.z1 - 14, z1: r.z1 - 11, h: 1.2 }); // barricadas (v0.7.2: relativas ao portão)
  L.spawn = { x: gate - 3.9, z: r.z1 - 8, rot: 0 }; // v0.7.2: relativo ao portão (com ruas largas o pátio encolheu)
  L.carSpawn = { x: gate, z: r.z1 - 7, rot: Math.PI }; // viatura de frente para o portão (sul)
  void rng;
}
/** Fachada de um prédio como local de ocorrência (ponto na parede + normal para a rua). */
export function facadeOf(b: Building, name: string): Incident {
  const n = b.face === 'N' ? [0, -1] : b.face === 'S' ? [0, 1] : b.face === 'E' ? [1, 0] : [-1, 0];
  const wx = b.face === 'E' ? b.x1 : b.face === 'W' ? b.x0 : (b.x0 + b.x1) / 2, wz = b.face === 'S' ? b.z1 : b.face === 'N' ? b.z0 : (b.z0 + b.z1) / 2;
  const ns = b.face === 'N' || b.face === 'S'; return { name, x: wx, z: wz, nx: n[0], nz: n[1], w: ns ? b.x1 - b.x0 : b.z1 - b.z0, d: ns ? b.z1 - b.z0 : b.x1 - b.x0 };
}
