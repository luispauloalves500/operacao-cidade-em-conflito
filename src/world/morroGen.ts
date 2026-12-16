/** CP05 — Morro do Cruzeiro (fictício): gerador determinístico da favela jogável ao norte da Vila Esperança.
 *  Encosta em patamares (terraços), becos ao longo de cada patamar, escadarias ligando os becos, casas autoconstruídas
 *  coladas (1–3 andares), lajes de 1 andar acessíveis pelo beco de cima, estrada de acesso em S (sobe do bairro até o
 *  Largo da Entrada), barricadas, pontos de emboscada, ondas de inimigos, checkpoints e a casa fortificada do topo.
 *  Puro (sem Three.js): também gera as caixas de colisão (testável e usado pela grade de navegação 2,5D). */
import { Rng } from '../util/rng';

export interface MRect { x0: number; z0: number; x1: number; z1: number; }
export interface MBox extends MRect { y0: number; y1: number; tag: string; }
export interface MPoint { x: number; z: number; y: number; yaw?: number; }
export type GangRole = 'sentry' | 'rifleman' | 'flanker' | 'guard' | 'boss' | 'ambusher';
export interface SpawnDef extends MPoint { role: GangRole; name: string; hp?: number; }
export interface MHouse extends MRect { y: number; top: number; floors: number; style: 'tijolo' | 'reboco'; color: number; laje: boolean; terrace: number; doorX: number;
  tank: boolean; rebar: boolean; varal: boolean; antenna: boolean; front: 'N' | 'S' | 'E' | 'W'; foundation: number; }
/** Escadaria: sobe no sentido −Z, de zBot (yBot) até zTop (yTop). */
export interface MStair { x0: number; x1: number; zTop: number; zBot: number; yBot: number; yTop: number; steps: number; }
export interface MTerrace { i: number; z0: number; z1: number; y: number; becoZ0: number; becoZ1: number; rise: number; }
/** Trecho reto da estrada de acesso (eixo, linha central c, de a até b, alturas ya→yb). */
export interface RoadSeg { axis: 'x' | 'z'; c: number; a: number; b: number; ya: number; yb: number; }
export interface Wave { id: number; name: string; triggerZ: number; spawns: SpawnDef[]; }
export interface Checkpoint extends MPoint { id: number; name: string; triggerZ: number; }
export interface Barricade extends MPoint { kind: 'entulho' | 'pneus'; axis: 'x' | 'z'; hp: number; }
export interface Compound extends MRect { y: number; gate: MRect; house: MRect; frontDoor: MRect; rearDoor: MRect; rearGate: MRect; partitionX: number; escape: MPoint; boss: MPoint; ledger: MPoint; yard: MRect; car: MRect; }
export interface Civilian extends MPoint { hide: MPoint; name: string; }
export interface MorroLayout {
  seed: number; rx: number; rect: MRect; favela: MRect; road: RoadSeg[]; roadW: number; largo: MRect & { y: number };
  terraces: MTerrace[]; houses: MHouse[]; stairs: MStair[]; walls: MBox[]; barricades: Barricade[]; ambush: SpawnDef[]; waves: Wave[];
  checkpoints: Checkpoint[]; compound: Compound; civilians: Civilian[]; entrance: MPoint; start: MPoint; trees: MPoint[]; poles: MPoint[]; bar: MRect;
  /** Áreas fechadas (limite invisível) entre a estrada e o morro. */
  blocked: MRect[];
}

/** v0.7.3: estrada de acesso com 10 m (antes 7 m) — mesma largura da 3ª rua norte–sul do bairro, sem estreitamento na divisa. */
export const MORRO = { roadW: 10, sidewalk: 1.3, largoY: 5, floorH: 2.85, terraces: 9, step: 0.25, becoMin: 2.8, becoMax: 3.6 };
const PAL = [0xe8c99a, 0xd98f6a, 0x9fc3a8, 0x9ec2d6, 0xe6b0b0, 0xf2e6c8, 0xd6c27a, 0xc9a7d1, 0xb7d17a, 0xe7a35a, 0xf0d9a0, 0x8fb7c9];

export function generateMorro(seed = 2026, rx = 26, roadW = MORRO.roadW): MorroLayout {
  const rng = new Rng(seed); const RW = roadW, SW = MORRO.sidewalk; const Y0 = MORRO.largoY;
  const FX0 = -36, FX1 = 90; // largura da favela
  const rect: MRect = { x0: FX0 - 4, z0: -346, x1: FX1 + 4, z1: -110 };
  const L: MorroLayout = { seed, rx, rect, favela: { x0: FX0, x1: FX1, z0: -342, z1: -178 }, road: [], roadW: RW, largo: { x0: FX0, x1: FX1, z0: -196, z1: -178, y: Y0 },
    terraces: [], houses: [], stairs: [], walls: [], barricades: [], ambush: [], waves: [], checkpoints: [], compound: null as unknown as Compound, civilians: [],
    entrance: { x: 0, z: 0, y: Y0 }, start: { x: rx, z: -112, y: 0 }, trees: [], poles: [], bar: { x0: 0, z0: 0, x1: 0, z1: 0 }, blocked: [] };
  // ---------- estrada de acesso: sobe 5 m em três trechos retos (curvas em ângulo reto, como nas subidas reais) ----------
  const cxC = rx - 26;
  L.road = [
    { axis: 'z', c: rx, a: -112, b: -150, ya: 0, yb: 2.0 },
    { axis: 'x', c: -150, a: rx, b: cxC, ya: 2.0, yb: 3.4 },
    { axis: 'z', c: cxC, a: -150, b: -178, ya: 3.4, yb: Y0 },
  ];
  L.entrance = { x: cxC, z: -186, y: Y0, yaw: 0 };
  L.blocked = [
    { x0: rect.x0, x1: cxC - RW / 2 - SW - 7.5, z0: -178, z1: rect.z1 },
    { x0: rx + RW / 2 + SW + 7.5, x1: rect.x1, z0: -178, z1: rect.z1 },
    { x0: cxC - RW / 2 - SW - 7.5, x1: rx - RW / 2 - SW - 7.5, z0: -150 + RW / 2 + SW + 7.5, z1: rect.z1 },
    { x0: cxC + RW / 2 + SW + 7.5, x1: rx + RW / 2 + SW + 7.5, z0: -178, z1: -150 - RW / 2 - SW - 7.5 },
  ];
  // casario ao longo da estrada (sólido, 1–2 andares) e emboscadas nas lajes
  const roadsideRow = (axis: 'x' | 'z', c: number, a: number, b: number, side: 1 | -1, yAt: (s: number) => number, avoid: [number, number][]) => {
    const lo = Math.min(a, b), hi = Math.max(a, b); let s = lo; const off = RW / 2 + SW;
    while (s < hi - 2) {
      const w = Math.min(hi - s, rng.range(4.2, 7.2)); const m = s + w / 2;
      if (avoid.some(([p, q]) => m > p && m < q)) { s += w; continue; }
      const dep = rng.range(5.5, 7.2), floors = rng.chance(0.45) ? 2 : 1, y = yAt(m); const h = floors * MORRO.floorH + (floors === 1 ? 0.3 : 0);
      const r = axis === 'z' ? { x0: side > 0 ? c + off : c - off - dep, x1: side > 0 ? c + off + dep : c - off, z0: s, z1: s + w } : { z0: side > 0 ? c + off : c - off - dep, z1: side > 0 ? c + off + dep : c - off, x0: s, x1: s + w };
      const front = axis === 'z' ? (side > 0 ? 'W' : 'E') : (side > 0 ? 'N' : 'S');
      L.houses.push({ ...r, y, top: y + h, floors, style: rng.chance(0.55) ? 'tijolo' : 'reboco', color: rng.pick(PAL), laje: false, terrace: -1, doorX: m, tank: rng.chance(0.6), rebar: rng.chance(0.35), varal: rng.chance(0.25), antenna: rng.chance(0.3), front, foundation: y + 0.5 });
      s += w;
    }
  };
  const segY = (g: RoadSeg) => (s: number) => g.ya + (g.yb - g.ya) * Math.max(0, Math.min(1, (s - g.a) / (g.b - g.a)));
  const A = L.road[0], Bs = L.road[1], C = L.road[2];
  const cornerAB: [number, number] = [-150 - RW / 2 - SW - 7.5, -150 + RW / 2 + SW + 0.1], cornerBC: [number, number] = [cxC - RW / 2 - SW - 7.5, cxC + RW / 2 + SW + 7.5];
  roadsideRow('z', A.c, -150 + RW / 2 + SW, A.a - 0.5, 1, segY(A), []);
  roadsideRow('z', A.c, -150 + RW / 2 + SW + 0.1, A.a - 0.5, -1, segY(A), []);
  roadsideRow('z', A.c, -150 - RW / 2 - SW - 7.5, -150 + RW / 2 + SW, 1, () => 2.0, []);
  roadsideRow('x', Bs.c, cxC + RW / 2 + SW, rx - RW / 2 - SW - 7.5, 1, segY(Bs), []); // lado sul de B: termina antes do casario da pista A
  roadsideRow('x', Bs.c, cxC + RW / 2 + SW + 7.5, rx - RW / 2 - SW, -1, segY(Bs), []); // lado norte de B: começa depois do casario da pista C
  roadsideRow('z', C.c, -178, -150 - RW / 2 - SW, 1, segY(C), []);
  roadsideRow('z', C.c, -178, -150 + RW / 2 + SW, -1, segY(C), [cornerAB]);
  void cornerBC;
  // emboscada: atiradores nas lajes do casario (sentinelas)
  const roadHouses = L.houses.slice();
  const pickRoof = (pred: (h: MHouse) => boolean, k: number) => { const c = roadHouses.filter(pred); const out: MHouse[] = []; for (let i = 0; i < k && c.length; i++) out.push(c.splice(Math.floor(rng.next() * c.length), 1)[0]); return out; };
  const amb = [
    ...pickRoof((h) => h.x0 > rx && h.z0 > -146 && h.z1 < -114, 1), ...pickRoof((h) => h.x1 < rx && h.z0 > -146 && h.z1 < -114, 1),
    ...pickRoof((h) => h.z0 < -154 && h.x0 > cxC + 4 && h.x1 < rx, 1), ...pickRoof((h) => h.z1 > -146 && h.x0 > cxC - 6 && h.x1 < rx - 6, 1),
    ...pickRoof((h) => h.x0 > cxC && h.z0 > -178 && h.z1 < -156, 1), ...pickRoof((h) => h.x1 < cxC && h.z0 > -178 && h.z1 < -156, 1),
  ];
  amb.forEach((h, i) => { const fx = (h.front === 'W' ? h.x0 + 0.8 : h.front === 'E' ? h.x1 - 0.8 : (h.x0 + h.x1) / 2), fz = (h.front === 'N' ? h.z0 + 0.8 : h.front === 'S' ? h.z1 - 0.8 : (h.z0 + h.z1) / 2);
    L.ambush.push({ x: fx, z: fz, y: h.top, role: 'ambusher', name: `Olheiro ${i + 1}`, hp: 70 }); });
  // barricadas: entulho + carcaça no trecho A, pneus em chamas no trecho C
  L.barricades.push({ x: A.c, z: -133, y: segY(A)(-133), kind: 'entulho', axis: 'z', hp: 100 });
  L.barricades.push({ x: C.c, z: -166, y: segY(C)(-166), kind: 'pneus', axis: 'z', hp: 70 });

  // ---------- patamares da favela ----------
  let z1 = -196, y = Y0; const N = MORRO.terraces;
  for (let t = 0; t < N; t++) {
    const top = t === N - 1; const D = top ? 22 : rng.range(11, 13); const rise = rng.pick([3.0, 3.2, 3.4]); y += rise;
    const bw = rng.range(MORRO.becoMin, MORRO.becoMax);
    L.terraces.push({ i: t, z0: z1 - D, z1, y, becoZ0: z1 - bw, becoZ1: z1, rise });
    z1 -= D;
  }
  const TT = L.terraces;
  // escadarias: principal em zigue-zague + 1–2 secundárias por patamar (afastadas entre si e das bordas)
  const stairX: number[][] = [];
  for (let t = 0; t < N - 1; t++) {
    const xs: number[] = [Math.max(FX0 + 8, Math.min(FX1 - 8, 22 + (t % 2 ? -12 : 10) + rng.range(-3, 3)))];
    for (let k = 0, tries = 0; k < 2 && tries < 40; tries++) { const x = rng.range(FX0 + 6, FX1 - 6); if (xs.every((o) => Math.abs(o - x) > 18)) { xs.push(x); k++; } }
    stairX.push(xs.sort((a, b) => a - b));
  }
  const compoundCX = 22; const CW = 11;
  for (let t = 0; t < N; t++) {
    const T = TT[t]; const next = TT[t + 1]; const gaps: [number, number][] = [];
    if (next) for (const gx of stairX[t]) {
      const w = rng.range(2.2, 2.8); const g: [number, number] = [gx - w / 2, gx + w / 2]; gaps.push(g);
      const yTop = next.y, steps = Math.ceil((yTop - T.y) / MORRO.step - 1e-6);
      L.stairs.push({ x0: g[0], x1: g[1], zTop: T.z0, zBot: T.becoZ0, yBot: T.y, yTop, steps });
    }
    const blocks: [number, number][] = [];
    if (t === N - 1) blocks.push([compoundCX - CW - 0.01, compoundCX + CW + 0.01]);
    // casas ao longo do patamar (fachada para o beco, ao sul)
    let x = FX0; const busy = [...gaps, ...blocks].sort((a, b) => a[0] - b[0]);
    while (x < FX1 - 1.5) {
      const nb = busy.find((g) => g[1] > x + 0.01); if (nb && nb[0] <= x + 0.01) { x = nb[1]; continue; }
      const lim = Math.min(FX1, nb ? nb[0] : FX1); let w = rng.range(3.8, 7.4); if (lim - (x + w) < 3.2) w = lim - x; if (w < 1.2) { x = lim; continue; }
      const setback = rng.chance(0.4) ? rng.range(0.3, 1.2) : 0; const hz1 = T.becoZ0 - setback;
      let floors = rng.chance(0.36) ? 1 : rng.chance(0.68) ? 2 : 3; if (t === N - 1 && floors === 3) floors = 2;
      const h = floors === 1 && next ? next.y - T.y - MORRO.step : floors * MORRO.floorH + (floors === 1 ? 0.15 : 0);
      const laje = floors === 1 && !!next && setback === 0;
      const tijolo = rng.chance(0.55);
      L.houses.push({ x0: x, x1: x + w, z0: T.z0, z1: hz1, y: T.y, top: T.y + h, floors, style: tijolo ? 'tijolo' : 'reboco', color: rng.pick(PAL), laje, terrace: t, doorX: x + w * rng.range(0.3, 0.7),
        tank: !laje && rng.chance(0.65), rebar: rng.chance(laje ? 0.15 : 0.4), varal: rng.chance(0.3), antenna: rng.chance(0.25), front: 'S', foundation: T.y });
      x += w;
    }
  }
  // largo: casario na borda sul (exceto a chegada da estrada), boteco, escadas até o beco 0
  { const zS = L.largo.z1; let x = FX0;
    while (x < FX1 - 1.5) {
      const w = Math.min(FX1 - x, rng.range(4.5, 7.5)); const m = x + w / 2;
      if (Math.abs(m - cxC) < RW / 2 + SW + w / 2) { x += w; continue; }
      const floors = rng.chance(0.5) ? 2 : 1; const h = floors * MORRO.floorH + 0.2;
      L.houses.push({ x0: x, x1: x + w, z0: zS - 5.5, z1: zS, y: Y0, top: Y0 + h, floors, style: rng.chance(0.5) ? 'tijolo' : 'reboco', color: rng.pick(PAL), laje: false, terrace: -2, doorX: m, tank: rng.chance(0.5), rebar: rng.chance(0.3), varal: rng.chance(0.3), antenna: rng.chance(0.3), front: 'N', foundation: 0 });
      x += w;
    }
    const barH = L.houses.filter((h) => h.terrace === -2).sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - (cxC + 14)) - Math.abs((b.x0 + b.x1) / 2 - (cxC + 14)))[0];
    if (barH) L.bar = { x0: barH.x0, x1: barH.x1, z0: barH.z0, z1: barH.z1 };
    const T0 = TT[0];
    for (const gx of [cxC - 12, cxC + 17]) { const w = 2.6; const steps = Math.ceil((T0.y - Y0) / MORRO.step - 1e-6); const run = steps * 0.55; L.stairs.push({ x0: gx - w / 2, x1: gx + w / 2, zTop: L.largo.z0, zBot: L.largo.z0 + run, yBot: Y0, yTop: T0.y, steps }); }
  }
  // ---------- casa fortificada do topo ----------
  { const T = TT[N - 1]; const cx = compoundCX; const z1c = T.becoZ0, z0c = T.z0 + 0.6;
    const house: MRect = { x0: cx - 7.5, x1: cx + 7.5, z1: z1c - 5.8, z0: z1c - 5.8 - 9 };
    L.compound = { x0: cx - CW, x1: cx + CW, z0: z0c, z1: z1c, y: T.y, gate: { x0: cx - 1.3, x1: cx + 1.3, z0: z1c - 0.3, z1: z1c }, house,
      frontDoor: { x0: cx + 1.8, x1: cx + 3.2, z0: house.z1 - 0.25, z1: house.z1 }, rearDoor: { x0: cx - 6.4, x1: cx - 5.2, z0: house.z0, z1: house.z0 + 0.25 },
      rearGate: { x0: cx - 6.6, x1: cx - 5.0, z0: z0c, z1: z0c + 0.3 }, partitionX: cx - 1, escape: { x: cx - 5.8, z: T.z0 - 21, y: T.y },
      boss: { x: cx - 4.5, z: house.z0 + 4.5, y: T.y, yaw: 0 }, ledger: { x: cx - 3.0, z: house.z0 + 2.2, y: T.y + 0.8 },
      yard: { x0: cx - CW + 0.3, x1: cx + CW - 0.3, z0: house.z1, z1: z1c - 0.3 }, car: { x0: cx + 4.2, x1: cx + 6.0, z0: house.z1 + 0.9, z1: house.z1 + 5.0 } };
  }
  // ---------- ondas, checkpoints, moradores ----------
  const becoMid = (t: number) => (TT[t].becoZ0 + TT[t].becoZ1) / 2;
  const clearX = (t: number, x: number) => { // no beco, longe das escadas
    const xs = [...(stairX[t] ?? []), ...(stairX[t - 1] ?? [])]; let best = x; let tries = 0; while (xs.some((s) => Math.abs(s - best) < 3) && tries++ < 20) best += 3.1; return Math.max(FX0 + 3, Math.min(FX1 - 3, best)); };
  const inBeco = (t: number, x: number, role: GangRole, name: string): SpawnDef => ({ x: clearX(t, x), z: becoMid(t), y: TT[t].y, role, name });
  const usedLaje = new Set<MHouse>();
  const onLaje = (t: number, nearX: number, name: string): SpawnDef => {
    const hs = L.houses.filter((h) => h.terrace === t && h.laje && h.x1 - h.x0 > 3 && !usedLaje.has(h)).sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - nearX) - Math.abs((b.x0 + b.x1) / 2 - nearX));
    const hh = hs[0] ?? L.houses.filter((h) => h.terrace === t && !usedLaje.has(h)).sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - nearX) - Math.abs((b.x0 + b.x1) / 2 - nearX))[0];
    usedLaje.add(hh); return { x: (hh.x0 + hh.x1) / 2, z: hh.z1 - 1.2, y: hh.top, role: 'sentry', name };
  };
  const SX = (t: number, k: number) => stairX[t]?.[k % (stairX[t]?.length || 1)] ?? 20;
  L.waves = [
    { id: 0, name: 'Largo e primeiros becos', triggerZ: -177, spawns: [onLaje(0, cxC - 6, 'Atirador da laje'), onLaje(0, cxC + 22, 'Vigia da laje'), inBeco(0, SX(0, 0) + 4, 'rifleman', 'Soldado 1'), inBeco(0, SX(0, 1) - 4, 'rifleman', 'Soldado 2'), inBeco(1, SX(1, 0) + 5, 'flanker', 'Contenção 1')] },
    { id: 1, name: 'Becos do meio', triggerZ: TT[1].z1 - 0.5, spawns: [onLaje(2, SX(2, 0), 'Vigia 2'), onLaje(3, SX(3, 1), 'Atirador 2'), inBeco(2, SX(2, 1) + 5, 'rifleman', 'Soldado 3'), inBeco(3, SX(3, 0) - 5, 'rifleman', 'Soldado 4'), inBeco(3, SX(3, 2) + 4, 'flanker', 'Contenção 2')] },
    { id: 2, name: 'Escadaria alta', triggerZ: TT[4].z1 - 0.5, spawns: [onLaje(5, SX(5, 0), 'Vigia 3'), onLaje(6, SX(6, 1), 'Atirador 3'), inBeco(5, SX(5, 1) - 5, 'rifleman', 'Soldado 5'), inBeco(6, SX(6, 0) + 5, 'rifleman', 'Soldado 6'), inBeco(6, SX(6, 2) - 4, 'flanker', 'Contenção 3'), inBeco(7, SX(7, 0) + 6, 'rifleman', 'Soldado 7')] },
  ];
  const cp = L.compound; const hz = cp.house;
  L.waves.push({ id: 3, name: 'Casa do dono', triggerZ: TT[7].z1 - 0.5, spawns: [
    { x: cp.x1 - 3.2, z: (cp.yard.z0 + cp.yard.z1) / 2 - 0.4, y: cp.y, role: 'guard', name: 'Segurança 1', hp: 110 },
    { x: cp.x0 + 3.2, z: cp.yard.z1 - 1.0, y: cp.y, role: 'guard', name: 'Segurança 2', hp: 110 },
    { x: (hz.x0 + hz.x1) / 2 + 4.5, z: hz.z0 + 4.5, y: cp.y, role: 'guard', name: 'Segurança 3', hp: 110 },
    { x: (hz.x0 + hz.x1) / 2 + 3, z: hz.z1 - 1.2, y: cp.y + 6.0 + 0.0, role: 'sentry', name: 'Vigia do telhado' },
    { x: cp.boss.x, z: cp.boss.z, y: cp.y, role: 'boss', name: 'Baltazar "Rei do Cruzeiro"', hp: 160 },
  ] });
  L.checkpoints = [
    { id: 0, name: 'Largo da Entrada', x: cxC + 4, z: -186, y: Y0, triggerZ: -177 },
    { id: 1, name: 'Beco do Meio', x: clearX(3, 20), z: becoMid(3), y: TT[3].y, triggerZ: TT[3].z1 - 0.5 },
    { id: 2, name: 'Escadaria Alta', x: clearX(6, 20), z: becoMid(6), y: TT[6].y, triggerZ: TT[6].z1 - 0.5 },
    { id: 3, name: 'Portão do Dono', x: clearX(8, cp.x0 - 6), z: becoMid(8), y: TT[8].y, triggerZ: TT[8].z1 - 0.5 },
  ];
  // moradores (civis): no largo e em becos; escondem-se na porta mais próxima quando começa o tiroteio
  const civAt = (t: number, x: number, name: string): Civilian => {
    const b = inBeco(t, x, 'rifleman', name); const hs = L.houses.filter((h) => h.terrace === t).sort((a, c) => Math.abs(a.doorX - b.x) - Math.abs(c.doorX - b.x))[0];
    return { x: b.x, z: b.z, y: b.y, name, hide: { x: hs ? hs.doorX : b.x, z: hs ? hs.z1 + 0.8 : b.z, y: b.y } };
  };
  L.civilians = [
    { x: (L.bar.x0 + L.bar.x1) / 2, z: L.bar.z0 - 1.5, y: Y0, name: 'Dono do boteco', hide: { x: (L.bar.x0 + L.bar.x1) / 2, z: L.bar.z0 - 0.9, y: Y0 } },
    civAt(1, 40, 'Moradora'), civAt(2, -10, 'Morador'), civAt(4, 55, 'Moradora'), civAt(5, 5, 'Morador'), civAt(7, 60, 'Moradora'),
  ];
  // vegetação: pontas dos patamares e mata do topo (trilha de fuga livre)
  for (const T of TT) for (const x of [FX0 + 1.2, FX1 - 1.2]) L.trees.push({ x, z: (T.z0 + T.becoZ0) / 2, y: T.y });
  for (let k = 0; k < 46; k++) { const x = rng.range(FX0 + 2, FX1 - 2), z = rng.range(rect.z0 + 3, TT[N - 1].z0 - 2); if (Math.abs(x - cp.escape.x) < 3.5 || (Math.abs(x - cp.escape.x) < 9 && z > TT[N - 1].z0 - 4)) continue; L.trees.push({ x, z, y: TT[N - 1].y }); }
  // postes nos becos (perto das escadas)
  for (let t = 0; t < N; t++) for (const sx of stairX[t] ?? []) L.poles.push({ x: sx + 2.2, z: TT[t].becoZ1 - 0.35, y: TT[t].y });
  return L;
}

/** Altura do piso da favela/estrada sob (x,z) — para a encosta de fundo encostar sem aparecer por cima. NaN fora da zona. */
export function morroGround(L: MorroLayout, x: number, z: number): number {
  const r = L.rect; if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) return NaN;
  if (z <= L.largo.z1) { if (z >= L.largo.z0) return L.largo.y; for (const T of L.terraces) if (z >= T.z0) return T.y; return L.terraces[L.terraces.length - 1].y; }
  return roadProfile(L, z);
}
/** Altura aproximada da estrada em função de z (para a encosta). */
export function roadProfile(L: MorroLayout, z: number): number { const t = Math.max(0, Math.min(1, (-112 - z) / 66)); return t * L.largo.y; }
/** Altura da estrada no ponto (x,z), ou NaN fora dela (inclui calçadas). */
export function roadHeightAt(L: MorroLayout, x: number, z: number): number {
  const hw = L.roadW / 2 + MORRO.sidewalk; let best = NaN;
  for (const g of L.road) {
    const along = g.axis === 'z' ? z : x, across = g.axis === 'z' ? x : z; const lo = Math.min(g.a, g.b) - hw, hi = Math.max(g.a, g.b) + hw;
    if (Math.abs(across - g.c) > hw || along < lo || along > hi) continue;
    const t = Math.max(0, Math.min(1, (along - g.a) / (g.b - g.a))); const y = g.ya + (g.yb - g.ya) * t; if (!(y <= best)) best = y;
  }
  return best;
}
/** Encosta de fundo (fora e ao redor da favela): perfil que sobe para o norte, com flancos. */
export function hillProfile(x: number, z: number): number {
  let p: number;
  if (z >= -112) p = 0; else if (z >= -178) p = ((-112 - z) / 66) * 5; else if (z >= -342) p = 5 + (-178 - z) * 0.18; else p = 34.5 + Math.min(1, (-342 - z) / 120) * 30 - Math.max(0, (-470 - z)) * 0.5;
  const w = Math.abs(x - 27); const f = w < 72 ? 1 : Math.exp(-(((w - 72) / 150) ** 2));
  return Math.max(0, p * f + 2.5 * Math.sin(x * 0.045) * Math.cos(z * 0.05) * Math.min(1, -Math.min(0, z + 116) / 30));
}
/** Encosta de fundo já recortada para não cobrir a favela (fica 1,2 m abaixo do piso jogável). */
export function backdropHeight(L: MorroLayout | null, x: number, z: number): number {
  const h = hillProfile(x, z); if (!L) return h;
  const r = L.rect; const m = 6;
  if (x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1) {
    // amostra 8 m ao sul (patamar de baixo): a malha de fundo tem 5 m de resolução e não pode atravessar o degrau
    const gx = Math.max(r.x0, Math.min(r.x1, x)), gz = Math.max(r.z0, Math.min(r.z1, z + 8)); const g = morroGround(L, gx, gz);
    if (!Number.isNaN(g)) { const inside = x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1; return Math.min(h, g - (inside ? 1.2 : 0.4)); }
  }
  return h;
}

/** Caixas de colisão do morro (terreno, estrada, casas, escadas, muretas, casa do dono, limites). Portão e barricadas são dinâmicos. */
export function morroCollision(L: MorroLayout): MBox[] {
  const out: MBox[] = []; const add = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, tag: string) => out.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), y0, y1, tag });
  const RW = L.roadW, SW = MORRO.sidewalk, hw = RW / 2;
  // estrada: faixas de 1 m (degraus de poucos cm) + calçadas; quinas planas
  for (const g of L.road) {
    const n = Math.ceil(Math.abs(g.b - g.a)); const dir = Math.sign(g.b - g.a);
    for (let k = 0; k < n; k++) {
      const a = g.a + dir * k, b = g.a + dir * Math.min(Math.abs(g.b - g.a), k + 1); const t = (k + 0.5) / n; const yy = g.ya + (g.yb - g.ya) * t;
      if (g.axis === 'z') { add(g.c - hw, a, g.c + hw, b, 0, yy, 'rua'); add(g.c - hw - SW, a, g.c - hw, b, 0, yy + 0.15, 'calcada'); add(g.c + hw, a, g.c + hw + SW, b, 0, yy + 0.15, 'calcada'); }
      else { add(a, g.c - hw, b, g.c + hw, 0, yy, 'rua'); add(a, g.c - hw - SW, b, g.c - hw, 0, yy + 0.15, 'calcada'); add(a, g.c + hw, b, g.c + hw + SW, 0, yy + 0.15, 'calcada'); }
    }
    const cxa = g.axis === 'z' ? g.c : g.b, cza = g.axis === 'z' ? g.b : g.c; // quina no fim do trecho
    if (g !== L.road[L.road.length - 1]) add(cxa - hw - SW, cza - hw - SW, cxa + hw + SW, cza + hw + SW, 0, g.yb, 'rua');
  }
  // largo e patamares (caixas cheias até o piso: o muro de arrimo é a face sul)
  const F = L.favela; add(F.x0, L.largo.z0, F.x1, L.largo.z1, 0, L.largo.y, 'morro');
  for (const T of L.terraces) add(F.x0, T.z0, F.x1, T.z1, 0, T.y, 'morro');
  const top = L.terraces[L.terraces.length - 1]; add(F.x0, L.rect.z0, F.x1, top.z0, 0, top.y, 'morro'); // mata do topo
  // mureta no beco 0 sobre o largo (exceto nas escadas)
  const st0 = L.stairs.filter((s) => s.yBot === L.largo.y).sort((a, b) => a.x0 - b.x0); let mx = F.x0;
  for (const s of [...st0, { x0: F.x1, x1: F.x1 } as MStair]) { if (s.x0 - mx > 0.2) add(mx, L.largo.z0 - 0.18, s.x0, L.largo.z0, 0, L.terraces[0].y + 1.0, 'mureta'); mx = s.x1; }
  // escadas: caixas empilhadas (cada degrau vai até o topo da escada)
  for (const s of L.stairs) { const tread = (s.zBot - s.zTop) / s.steps; for (let k = 1; k <= s.steps; k++) add(s.x0, s.zTop, s.x1, s.zBot - (k - 1) * tread, s.yBot, s.yBot + ((s.yTop - s.yBot) * k) / s.steps, 'escada'); }
  // casas (sólidas) + muretas das lajes
  for (const h of L.houses) {
    add(h.x0, h.z0, h.x1, h.z1, Math.min(h.foundation, h.y) - (h.terrace >= 0 ? 0 : 3), h.top, 'casa');
    if (h.laje) { const t = 0.16, ph = 0.95; add(h.x0, h.z1 - t, h.x1, h.z1, h.top, h.top + ph, 'mureta'); add(h.x0, h.z0 + 0.6, h.x0 + t, h.z1, h.top, h.top + ph, 'mureta'); add(h.x1 - t, h.z0 + 0.6, h.x1, h.z1, h.top, h.top + ph, 'mureta'); }
  }
  // casa do dono: muro com portão (aberto na colisão: o portão é dinâmico), casa oca no térreo, laje/andar de cima (teto)
  const c = L.compound, y = c.y, mh = y + 2.8, mt = 0.3;
  add(c.x0, c.z1 - mt, c.gate.x0, c.z1, y, mh, 'muro'); add(c.gate.x1, c.z1 - mt, c.x1, c.z1, y, mh, 'muro');
  add(c.x0, c.z0, c.rearGate.x0, c.z0 + mt, y, mh, 'muro'); add(c.rearGate.x1, c.z0, c.x1, c.z0 + mt, y, mh, 'muro');
  add(c.x0, c.z0, c.x0 + mt, c.z1, y, mh, 'muro'); add(c.x1 - mt, c.z0, c.x1, c.z1, y, mh, 'muro');
  const H = c.house, wt = 0.25, gh = y + 3.0;
  add(H.x0, H.z1 - wt, c.frontDoor.x0, H.z1, y, gh, 'parede'); add(c.frontDoor.x1, H.z1 - wt, H.x1, H.z1, y, gh, 'parede');
  add(H.x0, H.z0, c.rearDoor.x0, H.z0 + wt, y, gh, 'parede'); add(c.rearDoor.x1, H.z0, H.x1, H.z0 + wt, y, gh, 'parede');
  add(H.x0, H.z0, H.x0 + wt, H.z1, y, gh, 'parede'); add(H.x1 - wt, H.z0, H.x1, H.z1, y, gh, 'parede');
  const pm = (H.z0 + H.z1) / 2; add(c.partitionX - 0.1, H.z0, c.partitionX + 0.1, pm - 0.7, y, gh, 'parede'); add(c.partitionX - 0.1, pm + 0.7, c.partitionX + 0.1, H.z1, y, gh, 'parede');
  add(H.x0, H.z0, H.x1, H.z1, gh, gh + 0.25, 'teto'); add(H.x0, H.z0, H.x1, H.z1, gh + 0.25, y + 6.0, 'teto');
  add(c.ledger.x - 0.8, c.ledger.z - 0.45, c.ledger.x + 0.8, c.ledger.z + 0.45, y, y + 0.78, 'mesa');
  add(c.car.x0, c.car.z0, c.car.x1, c.car.z1, y, y + 1.6, 'carro');
  add(c.x0 + 2.2, c.yard.z0 + 1.6, c.x0 + 4.4, c.yard.z0 + 2.4, y, y + 1.0, 'mureta'); // jardineira (cobertura)
  // árvores (troncos)
  for (const t of L.trees) add(t.x - 0.3, t.z - 0.3, t.x + 0.3, t.z + 0.3, t.y, t.y + 6, 'arvore');
  for (const p of L.poles) add(p.x - 0.18, p.z - 0.18, p.x + 0.18, p.z + 0.18, p.y, p.y + 9, 'poste');
  // limites invisíveis: bordas da zona e áreas entre a estrada e o morro
  const r = L.rect, LH = 80;
  add(r.x0 - 4, r.z0 - 4, r.x1 + 4, r.z0, 0, LH, 'limite'); add(r.x0 - 4, r.z0, F.x0, r.z1, 0, LH, 'limite'); add(F.x1, r.z0, r.x1 + 4, r.z1, 0, LH, 'limite');
  for (const b of L.blocked) add(b.x0, b.z0, b.x1, b.z1, 0, LH, 'limite');
  return out;
}
