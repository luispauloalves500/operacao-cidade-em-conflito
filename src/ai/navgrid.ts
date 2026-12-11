/** Navegação dos parceiros (CP04): grade de 1 m sobre ruas, calçadas e interiores, construída a partir da colisão.
 *  A* 8-conexo sem cortar quinas + suavização por linha de visão na grade. Células bloqueáveis (portas). Puro. */
import type { CollisionWorld } from '../world/collision';

export interface P2 { x: number; z: number; }
export class NavGrid {
  readonly n: number; readonly cells: Uint8Array; // 1 = livre
  private dyn: Uint8Array; // 1 = bloqueio dinâmico (porta fechada)
  private g: Float32Array; private f: Float32Array; private from: Int32Array; private stamp: Uint32Array; private closed: Uint32Array; private run = 0;
  private heap: Int32Array; private hn = 0;
  searches = 0; expansions = 0;
  constructor(readonly bounds: number, readonly cell = 1) {
    this.n = Math.ceil((bounds * 2) / cell); const N = this.n * this.n;
    this.cells = new Uint8Array(N); this.dyn = new Uint8Array(N);
    this.g = new Float32Array(N); this.f = new Float32Array(N); this.from = new Int32Array(N); this.stamp = new Uint32Array(N); this.closed = new Uint32Array(N); this.heap = new Int32Array(N);
  }
  /** Marca livres as células cujo centro comporta um círculo de raio r sem caixa sólida (> 0,5 m de altura). */
  static fromCollision(col: CollisionWorld, bounds: number, cell = 1, r = 0.3): NavGrid {
    const ng = new NavGrid(bounds, cell); const tmp: import('../world/collision').Box[] = [];
    for (let iz = 0; iz < ng.n; iz++) for (let ix = 0; ix < ng.n; ix++) {
      const x = -bounds + (ix + 0.5) * cell, z = -bounds + (iz + 0.5) * cell;
      let free = true;
      for (const b of col.query(x - r, z - r, x + r, z + r, tmp)) { if (b.maxY > 0.5 && b.minY < 1.6 && b.minX < x + r && b.maxX > x - r && b.minZ < z + r && b.maxZ > z - r) { free = false; break; } }
      ng.cells[iz * ng.n + ix] = free ? 1 : 0;
    }
    return ng;
  }
  idx(x: number, z: number): number { const ix = Math.floor((x + this.bounds) / this.cell), iz = Math.floor((z + this.bounds) / this.cell); if (ix < 0 || iz < 0 || ix >= this.n || iz >= this.n) return -1; return iz * this.n + ix; }
  center(i: number): P2 { return { x: -this.bounds + ((i % this.n) + 0.5) * this.cell, z: -this.bounds + (Math.floor(i / this.n) + 0.5) * this.cell }; }
  ok(i: number): boolean { return i >= 0 && this.cells[i] === 1 && this.dyn[i] === 0; }
  walkable(x: number, z: number): boolean { return this.ok(this.idx(x, z)); }
  /** Bloqueia/libera um retângulo (porta fechada/aberta). */
  setBlocked(x0: number, z0: number, x1: number, z1: number, on: boolean): void {
    for (let z = Math.min(z0, z1); z <= Math.max(z0, z1) + 1e-6; z += this.cell * 0.5) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1) + 1e-6; x += this.cell * 0.5) { const i = this.idx(x, z); if (i >= 0) this.dyn[i] = on ? 1 : 0; }
  }
  /** Célula livre mais próxima (busca em anéis). */
  nearestFree(x: number, z: number, maxR = 6): number {
    const i0 = this.idx(x, z); if (this.ok(i0)) return i0;
    const ix0 = Math.floor((x + this.bounds) / this.cell), iz0 = Math.floor((z + this.bounds) / this.cell);
    let best = -1, bd = Infinity;
    for (let r = 1; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue; const ix = ix0 + dx, iz = iz0 + dz; if (ix < 0 || iz < 0 || ix >= this.n || iz >= this.n) continue;
        const i = iz * this.n + ix; if (!this.ok(i)) continue; const c = this.center(i); const d = (c.x - x) ** 2 + (c.z - z) ** 2; if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  /** Linha reta livre na grade (amostragem a cada 1/3 de célula, com folga lateral). */
  lineFree(a: P2, b: P2): boolean {
    const d = Math.hypot(b.x - a.x, b.z - a.z); const steps = Math.max(1, Math.ceil(d / (this.cell / 3)));
    const px = -(b.z - a.z) / (d || 1) * 0.25, pz = (b.x - a.x) / (d || 1) * 0.25;
    for (let k = 0; k <= steps; k++) { const t = k / steps; const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t; if (!this.walkable(x, z) || !this.walkable(x + px, z + pz) || !this.walkable(x - px, z - pz)) return false; }
    return true;
  }
  private push(i: number): void { let k = this.hn++; const h = this.heap, f = this.f; h[k] = i; while (k > 0) { const p = (k - 1) >> 1; if (f[h[p]] <= f[i]) break; h[k] = h[p]; h[p] = i; k = p; } }
  private pop(): number {
    const h = this.heap, f = this.f; const top = h[0]; const last = h[--this.hn]; let k = 0;
    if (this.hn > 0) { h[0] = last; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < this.hn && f[h[l]] < f[h[m]]) m = l; if (r < this.hn && f[h[r]] < f[h[m]]) m = r; if (m === k) break; const t = h[k]; h[k] = h[m]; h[m] = t; k = m; } }
    return top;
  }
  /** Caminho de a até b (pontos no mundo, já suavizado) ou null se inalcançável dentro do limite de expansões. */
  findPath(ax: number, az: number, bx: number, bz: number, maxExp = 12000): P2[] | null {
    const s = this.nearestFree(ax, az), t = this.nearestFree(bx, bz); if (s < 0 || t < 0) return null;
    this.searches++; const run = ++this.run; const n = this.n; const tc = this.center(t);
    const H = (i: number) => { const c = this.center(i); const dx = Math.abs(c.x - tc.x), dz = Math.abs(c.z - tc.z); return (Math.max(dx, dz) + 0.4142 * Math.min(dx, dz)) * 1.001; };
    this.hn = 0; this.g[s] = 0; this.f[s] = H(s); this.from[s] = -1; this.stamp[s] = run; this.push(s);
    let exp = 0; let found = s === t;
    while (this.hn > 0 && !found) {
      const u = this.pop(); if (this.closed[u] === run) continue; this.closed[u] = run; if (u === t) { found = true; break; }
      if (++exp > maxExp) break;
      const ux = u % n, uz = (u / n) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue; const vx = ux + dx, vz = uz + dz; if (vx < 0 || vz < 0 || vx >= n || vz >= n) continue;
        const v = vz * n + vx; if (!this.ok(v) || this.closed[v] === run) continue;
        if (dx && dz && (!this.ok(uz * n + vx) || !this.ok(vz * n + ux))) continue; // sem cortar quinas
        const ng = this.g[u] + (dx && dz ? 1.4142 : 1) * this.cell;
        if (this.stamp[v] !== run || ng < this.g[v]) { this.stamp[v] = run; this.g[v] = ng; this.f[v] = ng + H(v); this.from[v] = u; this.push(v); }
      }
    }
    this.expansions += exp;
    if (!found) return null;
    const raw: P2[] = []; for (let u = t; u >= 0; u = this.from[u]) raw.push(this.center(u)); raw.reverse();
    raw[0] = this.walkable(ax, az) ? { x: ax, z: az } : raw[0]; raw.push({ x: bx, z: bz }); if (!this.walkable(bx, bz)) raw.pop();
    // suavização: pula pontos enquanto a reta continuar livre
    const out: P2[] = [raw[0]]; let i = 0;
    while (i < raw.length - 1) { let j = i + 1; while (j + 1 < raw.length && Math.hypot(raw[j + 1].x - raw[i].x, raw[j + 1].z - raw[i].z) < 40 && this.lineFree(raw[i], raw[j + 1])) j++; out.push(raw[j]); i = j; }
    return out;
  }
}
