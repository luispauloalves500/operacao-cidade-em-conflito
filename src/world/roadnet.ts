/** Malha viária do bairro: eixos das ruas (mão única), cruzamentos e rota de GPS (Dijkstra). Puro, testável. */
import type { Layout, Road } from './layout';

export type Axis = 'v' | 'h'; // v = rua ao longo de Z (x fixo), h = rua ao longo de X (z fixo)
export interface RoadNet {
  bounds: number;
  /** v0.7.3: extensão retangular (setores fora do quadrado ±bounds, em coordenadas de mundo) */ ext?: { x0: number; z0: number; x1: number; z1: number };
  v: NetRoad[]; // ordenadas por x
  h: NetRoad[]; // ordenadas por z
}
/** v0.7.3: two = avenida de mão dupla (2 faixas por sentido, mão direita); ruas locais seguem de mão única (1 faixa). */
export interface NetRoad { c: number; half: number; dir: 1 | -1; road: Road; two: boolean; }
/** Deslocamento lateral (para a direita do motorista) do centro da faixa. Mão única: eixo da rua. */
export function laneOffset(r: NetRoad, lane: number): number { return r.two ? (r.half - 0.4) * (lane === 0 ? 0.27 : 0.73) : 0; }
/** Sentido(s) permitidos numa rua. */
export function roadDirs(r: NetRoad): (1 | -1)[] { return r.two ? [1, -1] : [r.dir]; }
export function buildRoadNetFrom(roads: Road[], bounds: number): RoadNet {
  const v = roads.filter((r) => r.axis === 'z').map((r) => ({ c: (r.x0 + r.x1) / 2, half: (r.x1 - r.x0) / 2, dir: r.dir, road: r, two: r.lanes === 2 })).sort((a, b) => a.c - b.c);
  const h = roads.filter((r) => r.axis === 'x').map((r) => ({ c: (r.z0 + r.z1) / 2, half: (r.z1 - r.z0) / 2, dir: r.dir, road: r, two: r.lanes === 2 })).sort((a, b) => a.c - b.c);
  return { bounds, v, h };
}
export interface RoadPoint { axis: Axis; idx: number; s: number; x: number; z: number; dist: number; }

export function buildRoadNet(L: Layout): RoadNet { return buildRoadNetFrom(L.roads, L.bounds); }
/** Ponto mais próximo no eixo de alguma rua. */
export function nearestRoadPoint(n: RoadNet, x: number, z: number): RoadPoint {
  let best: RoadPoint | null = null; const B = n.bounds - 2;
  n.v.forEach((r, idx) => { const s = Math.max(-B, Math.min(B, z)); const d = Math.hypot(x - r.c, z - s); if (!best || d < best.dist) best = { axis: 'v', idx, s, x: r.c, z: s, dist: d }; });
  n.h.forEach((r, idx) => { const s = Math.max(-B, Math.min(B, x)); const d = Math.hypot(x - s, z - r.c); if (!best || d < best.dist) best = { axis: 'h', idx, s, x: s, z: r.c, dist: d }; });
  return best!;
}
/** Coordenadas dos cruzamentos ao longo de uma rua (z para 'v', x para 'h'). */
export function crossings(n: RoadNet, axis: Axis): number[] { return (axis === 'v' ? n.h : n.v).map((r) => r.c); }

export interface Route { points: [number, number][]; length: number; }
/** Rota pelas ruas (ignora mão única: vale a pé e para orientação). */
/** Rota pelo grafo de cruzamentos. oneWay = true respeita a mão das ruas (viatura); se não houver caminho, ignora. */
export function route(n: RoadNet, fx: number, fz: number, tx: number, tz: number, oneWay = false): Route {
  if (oneWay) { const r = routeImpl(n, fx, fz, tx, tz, true); if (r) return r; }
  return routeImpl(n, fx, fz, tx, tz, false)!;
}
function routeImpl(n: RoadNet, fx: number, fz: number, tx: number, tz: number, oneWay: boolean): Route | null {
  const nv = n.v.length, nh = n.h.length; const N = nv * nh;
  const pos = (i: number): [number, number] => i < N ? [n.v[Math.floor(i / nh)].c, n.h[i % nh].c] : i === N ? [a.x, a.z] : [b.x, b.z];
  const a = nearestRoadPoint(n, fx, fz), b = nearestRoadPoint(n, tx, tz);
  const S = N, G = N + 1; const adj: [number, number][][] = Array.from({ length: N + 2 }, () => []);
  const link = (i: number, j: number, dir = 0) => { // dir: +1 só i→j, -1 só j→i, 0 ambos
    const p = pos(i), q = pos(j); const w = Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
    if (!oneWay || dir >= 0) adj[i].push([j, w]); if (!oneWay || dir <= 0) adj[j].push([i, w]);
  };
  const sgn = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);
  for (let i = 0; i < nv; i++) for (let j = 0; j < nh; j++) { const id = i * nh + j; if (j + 1 < nh) link(id, id + 1, n.v[i].two ? 0 : n.v[i].dir); if (i + 1 < nv) link(id, id + nh, n.h[j].two ? 0 : n.h[j].dir); }
  const roadDir = (p: RoadPoint) => { const r = p.axis === 'v' ? n.v[p.idx] : n.h[p.idx]; return r.two ? 0 : r.dir; };
  const attach = (p: RoadPoint, id: number) => {
    const cs = crossings(n, p.axis); let lo = -1, hi = -1;
    cs.forEach((c, k) => { if (c <= p.s && (lo < 0 || c > cs[lo])) lo = k; if (c >= p.s && (hi < 0 || c < cs[hi])) hi = k; });
    for (const k of [lo, hi]) if (k >= 0) {
      const along = sgn(cs[k] - p.s) * roadDir(p); // +1 se ir do ponto até o cruzamento é a favor da mão
      link(id, p.axis === 'v' ? p.idx * nh + k : k * nh + p.idx, along);
    }
  };
  attach(a, S); attach(b, G);
  if (a.axis === b.axis && a.idx === b.idx) link(S, G, sgn(b.s - a.s) * roadDir(a) || 0);
  const dist = new Array(N + 2).fill(Infinity), prev = new Array(N + 2).fill(-1), done = new Array(N + 2).fill(false); dist[S] = 0;
  for (;;) {
    let u = -1; for (let i = 0; i < N + 2; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || u === G) break; done[u] = true;
    for (const [w, c] of adj[u]) if (dist[u] + c < dist[w]) { dist[w] = dist[u] + c; prev[w] = u; }
  }
  if (dist[G] === Infinity) return null;
  const pts: [number, number][] = [[tx, tz]]; let u = G; while (u >= 0) { pts.push(pos(u)); u = prev[u]; } pts.push([fx, fz]); pts.reverse();
  const clean = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.05);
  let length = 0; for (let i = 1; i < clean.length; i++) length += Math.hypot(clean[i][0] - clean[i - 1][0], clean[i][1] - clean[i - 1][1]);
  return { points: clean, length };
}
