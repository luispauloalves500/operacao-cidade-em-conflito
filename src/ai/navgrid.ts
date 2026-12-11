/** Navegação dos parceiros e inimigos. CP04: grade de 1 m sobre ruas, calçadas e interiores, construída a partir da colisão.
 *  CP05: grade retangular com ALTURA por célula (2,5D) — escadarias, becos em degraus e lajes do morro. Duas células vizinhas
 *  só se ligam se o desnível couber num degrau (climb). A* 8-conexo sem cortar quinas + suavização por linha de visão
 *  que também respeita os desníveis. Células bloqueáveis (portas/portões). Puro (sem Three.js). */
import type { CollisionWorld, Box } from '../world/collision';

export interface P2 { x: number; z: number; }
export interface NavRect { x0: number; z0: number; x1: number; z1: number; }
export interface HeightOpts { /** desnível máximo entre células vizinhas (degrau) */ climb?: number; /** altura livre necessária acima do piso */ clear?: number;
  /** menor dimensão de uma caixa para servir de piso (muros/muretas finos não são piso) */ minSurface?: number; /** tags que não servem de piso (tetos, limites) */ noSurface?: string[]; }

export class NavGrid {
  readonly nx: number; readonly nz: number; readonly x0: number; readonly z0: number;
  readonly cells: Uint8Array; // 1 = livre
  /** altura do piso de cada célula (0 na grade plana do bairro) */
  readonly h: Float32Array;
  climb = 0.45;
  private dyn: Uint8Array; // 1 = bloqueio dinâmico (porta fechada)
  private g: Float32Array; private f: Float32Array; private from: Int32Array; private stamp: Uint32Array; private closed: Uint32Array; private run = 0;
  private heap: Int32Array; private hn = 0;
  searches = 0; expansions = 0;
  /** Grade quadrada centrada (±bounds) ou retangular (rect). */
  constructor(readonly bounds: number, readonly cell = 1, rect?: NavRect) {
    const r = rect ?? { x0: -bounds, z0: -bounds, x1: bounds, z1: bounds };
    this.x0 = r.x0; this.z0 = r.z0; this.nx = Math.ceil((r.x1 - r.x0) / cell); this.nz = Math.ceil((r.z1 - r.z0) / cell); const N = this.nx * this.nz;
    this.cells = new Uint8Array(N); this.h = new Float32Array(N); this.dyn = new Uint8Array(N);
    this.g = new Float32Array(N); this.f = new Float32Array(N); this.from = new Int32Array(N); this.stamp = new Uint32Array(N); this.closed = new Uint32Array(N); this.heap = new Int32Array(N);
  }
  /** Largura da grade em células (compatibilidade com o CP04). */
  get n(): number { return this.nx; }
  get rect(): NavRect { return { x0: this.x0, z0: this.z0, x1: this.x0 + this.nx * this.cell, z1: this.z0 + this.nz * this.cell }; }
  /** CP04 (plano): livres as células cujo centro comporta um círculo de raio r sem caixa sólida (> 0,5 m de altura). */
  static fromCollision(col: CollisionWorld, bounds: number, cell = 1, r = 0.3): NavGrid {
    const ng = new NavGrid(bounds, cell); const tmp: Box[] = [];
    for (let iz = 0; iz < ng.nz; iz++) for (let ix = 0; ix < ng.nx; ix++) {
      const x = ng.x0 + (ix + 0.5) * cell, z = ng.z0 + (iz + 0.5) * cell;
      let free = true;
      for (const b of col.query(x - r, z - r, x + r, z + r, tmp)) { if (b.maxY > 0.5 && b.minY < 1.6 && b.minX < x + r && b.maxX > x - r && b.minZ < z + r && b.maxZ > z - r) { free = false; break; } }
      ng.cells[iz * ng.nx + ix] = free ? 1 : 0;
    }
    return ng;
  }
  /** CP05 (2,5D): piso = topo da caixa mais alta sob o centro da célula (ou o chão y=0); livre se nenhuma caixa ao redor
   *  (raio r) passa de piso+climb dentro da altura livre. Consultas em blocos de 8×8 células (carga rápida). */
  static fromHeights(col: CollisionWorld, rect: NavRect, cell = 0.5, r = 0.3, o: HeightOpts = {}): NavGrid {
    const ng = new NavGrid(0, cell, rect); const climb = o.climb ?? 0.45, clear = o.clear ?? 1.7, minS = o.minSurface ?? 0.45; const noS = new Set(o.noSurface ?? ['teto', 'limite']);
    ng.climb = climb; const tmp: Box[] = []; const B = 8;
    for (let bz = 0; bz < ng.nz; bz += B) for (let bx = 0; bx < ng.nx; bx += B) {
      const qx0 = ng.x0 + bx * cell - r, qz0 = ng.z0 + bz * cell - r, qx1 = ng.x0 + Math.min(ng.nx, bx + B) * cell + r, qz1 = ng.z0 + Math.min(ng.nz, bz + B) * cell + r;
      const list = col.query(qx0, qz0, qx1, qz1, tmp).filter((b) => b.maxX > qx0 && b.minX < qx1 && b.maxZ > qz0 && b.minZ < qz1);
      for (let iz = bz; iz < Math.min(ng.nz, bz + B); iz++) for (let ix = bx; ix < Math.min(ng.nx, bx + B); ix++) {
        const x = ng.x0 + (ix + 0.5) * cell, z = ng.z0 + (iz + 0.5) * cell; let T = 0;
        for (const b of list) {
          if (noS.has(b.tag) || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
          if (Math.min(b.maxX - b.minX, b.maxZ - b.minZ) < minS) continue;
          if (b.maxY > T) T = b.maxY;
        }
        let free = true;
        for (const b of list) { if (b.maxY > T + climb && b.minY < T + clear && b.minX < x + r && b.maxX > x - r && b.minZ < z + r && b.maxZ > z - r) { free = false; break; } }
        const i = iz * ng.nx + ix; ng.cells[i] = free ? 1 : 0; ng.h[i] = T;
      }
    }
    return ng;
  }
  idx(x: number, z: number): number { const ix = Math.floor((x - this.x0) / this.cell), iz = Math.floor((z - this.z0) / this.cell); if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return -1; return iz * this.nx + ix; }
  center(i: number): P2 { return { x: this.x0 + ((i % this.nx) + 0.5) * this.cell, z: this.z0 + (Math.floor(i / this.nx) + 0.5) * this.cell }; }
  ok(i: number): boolean { return i >= 0 && this.cells[i] === 1 && this.dyn[i] === 0; }
  walkable(x: number, z: number): boolean { return this.ok(this.idx(x, z)); }
  inside(x: number, z: number): boolean { return this.idx(x, z) >= 0; }
  /** Altura do piso no ponto (NaN fora da grade). */
  heightAt(x: number, z: number): number { const i = this.idx(x, z); return i < 0 ? NaN : this.h[i]; }
  /** Duas células vizinhas se ligam (desnível de um degrau). */
  linked(a: number, b: number): boolean { return Math.abs(this.h[a] - this.h[b]) <= this.climb; }
  /** Bloqueia/libera um retângulo (porta fechada/aberta). */
  setBlocked(x0: number, z0: number, x1: number, z1: number, on: boolean): void {
    for (let z = Math.min(z0, z1); z <= Math.max(z0, z1) + 1e-6; z += this.cell * 0.5) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1) + 1e-6; x += this.cell * 0.5) { const i = this.idx(x, z); if (i >= 0) this.dyn[i] = on ? 1 : 0; }
  }
  /** Célula livre mais próxima (busca em anéis). Com y, prefere o piso de altura parecida (não "pula" para a laje de cima). */
  nearestFree(x: number, z: number, maxR = 6, y?: number): number {
    const i0 = this.idx(x, z); if (this.ok(i0) && (y === undefined || Math.abs(this.h[i0] - y) < 1.2)) return i0;
    const ix0 = Math.floor((x - this.x0) / this.cell), iz0 = Math.floor((z - this.z0) / this.cell);
    let best = -1, bd = Infinity; const R = Math.ceil(maxR / this.cell);
    for (let r = 1; r <= R; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue; const ix = ix0 + dx, iz = iz0 + dz; if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) continue;
        const i = iz * this.nx + ix; if (!this.ok(i)) continue; const c = this.center(i); let d = (c.x - x) ** 2 + (c.z - z) ** 2;
        if (y !== undefined) { const dh = Math.abs(this.h[i] - y); if (dh > 1.2) d += 400 + dh * dh * 25; }
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0 && bd < 400) return best;
    }
    return best;
  }
  /** Linha reta livre na grade (amostragem a cada 1/3 de célula, com folga lateral) sem desnível maior que um degrau. */
  lineFree(a: P2, b: P2): boolean {
    const d = Math.hypot(b.x - a.x, b.z - a.z); const steps = Math.max(1, Math.ceil(d / (this.cell / 3)));
    const px = -(b.z - a.z) / (d || 1) * 0.25, pz = (b.x - a.x) / (d || 1) * 0.25; let prev = -1;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps; const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t; const i = this.idx(x, z);
      if (!this.ok(i) || !this.walkable(x + px, z + pz) || !this.walkable(x - px, z - pz)) return false;
      if (prev >= 0 && i !== prev && !this.linked(i, prev)) return false;
      const il = this.idx(x + px, z + pz), ir = this.idx(x - px, z - pz); if (!this.linked(i, il) || !this.linked(i, ir)) return false;
      prev = i;
    }
    return true;
  }
  private push(i: number): void { let k = this.hn++; const h = this.heap, f = this.f; h[k] = i; while (k > 0) { const p = (k - 1) >> 1; if (f[h[p]] <= f[i]) break; h[k] = h[p]; h[p] = i; k = p; } }
  private pop(): number {
    const h = this.heap, f = this.f; const top = h[0]; const last = h[--this.hn]; let k = 0;
    if (this.hn > 0) { h[0] = last; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < this.hn && f[h[l]] < f[h[m]]) m = l; if (r < this.hn && f[h[r]] < f[h[m]]) m = r; if (m === k) break; const t = h[k]; h[k] = h[m]; h[m] = t; k = m; } }
    return top;
  }
  /** Caminho de a até b (pontos no mundo, já suavizado) ou null se inalcançável dentro do limite de expansões.
   *  ay/by: altura de quem anda e do alvo (escolhe o piso certo quando há lajes por perto). */
  /** Limite padrão de expansões do A* (o morro usa um valor maior). */
  maxExp = 12000;
  findPath(ax: number, az: number, bx: number, bz: number, maxExp = this.maxExp, ay?: number, by?: number): P2[] | null {
    const s = this.nearestFree(ax, az, 6, ay), t = this.nearestFree(bx, bz, 6, by); if (s < 0 || t < 0) return null;
    this.searches++; const run = ++this.run; const n = this.nx; const tc = this.center(t);
    const H = (i: number) => { const c = this.center(i); const dx = Math.abs(c.x - tc.x), dz = Math.abs(c.z - tc.z); return (Math.max(dx, dz) + 0.4142 * Math.min(dx, dz)) * 1.001; };
    this.hn = 0; this.g[s] = 0; this.f[s] = H(s); this.from[s] = -1; this.stamp[s] = run; this.push(s);
    let exp = 0; let found = s === t;
    while (this.hn > 0 && !found) {
      const u = this.pop(); if (this.closed[u] === run) continue; this.closed[u] = run; if (u === t) { found = true; break; }
      if (++exp > maxExp) break;
      const ux = u % n, uz = (u / n) | 0; const hu = this.h[u];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue; const vx = ux + dx, vz = uz + dz; if (vx < 0 || vz < 0 || vx >= n || vz >= this.nz) continue;
        const v = vz * n + vx; if (!this.ok(v) || this.closed[v] === run || Math.abs(this.h[v] - hu) > this.climb) continue;
        if (dx && dz) { const a = uz * n + vx, b = vz * n + ux; if (!this.ok(a) || !this.ok(b) || Math.abs(this.h[a] - hu) > this.climb || Math.abs(this.h[b] - hu) > this.climb) continue; } // sem cortar quinas
        const ng = this.g[u] + (dx && dz ? 1.4142 : 1) * this.cell;
        if (this.stamp[v] !== run || ng < this.g[v]) { this.stamp[v] = run; this.g[v] = ng; this.f[v] = ng + H(v); this.from[v] = u; this.push(v); }
      }
    }
    this.expansions += exp;
    if (!found) return null;
    const raw: P2[] = []; for (let u = t; u >= 0; u = this.from[u]) raw.push(this.center(u)); raw.reverse();
    const ia = this.idx(ax, az), ib = this.idx(bx, bz);
    raw[0] = ia === s ? { x: ax, z: az } : raw[0]; if (ib === t) raw.push({ x: bx, z: bz });
    // suavização: pula pontos enquanto a reta continuar livre (e sem degrau alto)
    const out: P2[] = [raw[0]]; let i = 0;
    while (i < raw.length - 1) { let j = i + 1; while (j + 1 < raw.length && Math.hypot(raw[j + 1].x - raw[i].x, raw[j + 1].z - raw[i].z) < 40 && this.lineFree(raw[i], raw[j + 1])) j++; out.push(raw[j]); i = j; }
    return out;
  }
  /** Comprimento de um caminho (m). */
  static pathLength(p: P2[]): number { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z); return L; }
}
