/** Colisão simplificada (GDD §07: física simples primeiro): AABBs estáticos em grade hash,
 *  cápsula do jogador aproximada por círculo XZ + altura, degraus e raycast por slabs. */
export interface Box { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number; id: number; tag: string; }
export interface Vec3 { x: number; y: number; z: number; }
/** Obstáculo dinâmico circular (viatura, trânsito) — atualizado a cada frame, não entra na grade. */
export interface Circle { x: number; z: number; r: number; h: number; tag?: string; }
export interface RayHit { t: number; nx: number; ny: number; nz: number; box: Box | null; }

export class CollisionWorld {
  readonly boxes: Box[] = [];
  dynamic: Circle[] = [];
  private grid = new Map<number, Box[]>();
  private stamp = 0; private marks = new Map<Box, number>();
  constructor(readonly cell = 8) {}
  private key(ix: number, iz: number): number { return (ix + 4096) * 8192 + (iz + 4096); }
  add(b: Omit<Box, 'id'> & { id?: number }): Box {
    const box: Box = { ...b, id: b.id ?? this.boxes.length } as Box;
    this.boxes.push(box);
    const c = this.cell;
    for (let ix = Math.floor(box.minX / c); ix <= Math.floor(box.maxX / c); ix++)
      for (let iz = Math.floor(box.minZ / c); iz <= Math.floor(box.maxZ / c); iz++) {
        const k = this.key(ix, iz); let l = this.grid.get(k); if (!l) this.grid.set(k, (l = [])); l.push(box);
      }
    return box;
  }
  /** CP10: remove uma caixa (obstáculo temporário, ex.: carro de reforço). */
  remove(box: Box): boolean {
    const i = this.boxes.indexOf(box); if (i < 0) return false; this.boxes.splice(i, 1); const c = this.cell;
    for (let ix = Math.floor(box.minX / c); ix <= Math.floor(box.maxX / c); ix++)
      for (let iz = Math.floor(box.minZ / c); iz <= Math.floor(box.maxZ / c); iz++) { const l = this.grid.get(this.key(ix, iz)); if (!l) continue; const j = l.indexOf(box); if (j >= 0) l.splice(j, 1); }
    this.marks.delete(box); return true;
  }
  addRect(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, tag = 'solid'): Box {
    return this.add({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY: y0, maxY: y1, tag });
  }
  /** Caixas cujas células tocam o retângulo (sem duplicatas). */
  query(x0: number, z0: number, x1: number, z1: number, out: Box[] = []): Box[] {
    out.length = 0; const c = this.cell; const st = ++this.stamp;
    for (let ix = Math.floor(x0 / c); ix <= Math.floor(x1 / c); ix++)
      for (let iz = Math.floor(z0 / c); iz <= Math.floor(z1 / c); iz++) {
        const l = this.grid.get(this.key(ix, iz)); if (!l) continue;
        for (const b of l) if (this.marks.get(b) !== st) { this.marks.set(b, st); out.push(b); }
      }
    return out;
  }
  private tmp: Box[] = [];
  /** Altura do chão sob o círculo (x,z,r), considerando só superfícies até maxTop. */
  groundAt(x: number, z: number, r: number, maxTop: number): number {
    let g = 0; const rr = r * 0.6;
    for (const b of this.query(x - rr, z - rr, x + rr, z + rr, this.tmp)) {
      if (b.maxY > maxTop) continue;
      if (x + rr > b.minX && x - rr < b.maxX && z + rr > b.minZ && z - rr < b.maxZ) g = Math.max(g, b.maxY);
    }
    return g;
  }
  /** Move a cápsula (pos = pés). Retorna se terminou apoiada no chão. */
  moveCapsule(pos: Vec3, vel: Vec3, dt: number, radius: number, height: number, step: number, wasGrounded: boolean, airStep = 0.02): boolean {
    const dist = Math.hypot(vel.x, vel.z) * dt;
    const n = Math.max(1, Math.ceil(dist / (radius * 0.5)));
    const h = dt / n;
    for (let s = 0; s < n; s++) {
      pos.x += vel.x * h; pos.z += vel.z * h;
      this.resolveHorizontal(pos, vel, radius, height, wasGrounded ? step : airStep);
    }
    // vertical
    const oldY = pos.y;
    pos.y += vel.y * dt;
    if (vel.y > 0) {
      for (const b of this.query(pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius, this.tmp)) {
        if (!this.circleHits(pos.x, pos.z, radius * 0.9, b)) continue;
        if (b.minY >= oldY + height - 0.01 && b.minY < pos.y + height) { pos.y = b.minY - height; vel.y = 0; }
      }
    }
    const ground = this.groundAt(pos.x, pos.z, radius, Math.max(oldY, pos.y) + (wasGrounded ? step : Math.max(0.05, airStep)));
    if (pos.y <= ground || (wasGrounded && vel.y <= 0 && pos.y - ground < step)) {
      pos.y = ground; if (vel.y < 0) vel.y = 0; return true;
    }
    return false;
  }
  private circleHits(px: number, pz: number, r: number, b: Box): boolean {
    const cx = Math.min(Math.max(px, b.minX), b.maxX), cz = Math.min(Math.max(pz, b.minZ), b.maxZ);
    return (px - cx) ** 2 + (pz - cz) ** 2 < r * r;
  }
  private resolveHorizontal(pos: Vec3, vel: Vec3, r: number, height: number, step: number): void {
    for (const c of this.dynamic) {
      if (c.h <= pos.y + step) continue;
      let dx = pos.x - c.x, dz = pos.z - c.z; const d = Math.hypot(dx, dz), m = r + c.r;
      if (d >= m || d < 1e-6) continue; dx /= d; dz /= d; pos.x += dx * (m - d); pos.z += dz * (m - d);
      const vn = vel.x * dx + vel.z * dz; if (vn < 0) { vel.x -= vn * dx; vel.z -= vn * dz; }
    }
    for (const b of this.query(pos.x - r, pos.z - r, pos.x + r, pos.z + r, this.tmp)) {
      if (b.maxY <= pos.y + step || b.minY >= pos.y + height) continue; // degrau/chão ou acima da cabeça
      const cx = Math.min(Math.max(pos.x, b.minX), b.maxX), cz = Math.min(Math.max(pos.z, b.minZ), b.maxZ);
      let dx = pos.x - cx, dz = pos.z - cz; const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2); dx /= d; dz /= d; const pen = r - d;
        pos.x += dx * pen; pos.z += dz * pen;
        const vn = vel.x * dx + vel.z * dz; if (vn < 0) { vel.x -= vn * dx; vel.z -= vn * dz; }
      } else {
        const pens = [pos.x - b.minX + r, b.maxX - pos.x + r, pos.z - b.minZ + r, b.maxZ - pos.z + r];
        const m = pens.indexOf(Math.min(...pens));
        if (m === 0) { pos.x -= pens[0]; vel.x = Math.min(0, vel.x); } else if (m === 1) { pos.x += pens[1]; vel.x = Math.max(0, vel.x); }
        else if (m === 2) { pos.z -= pens[2]; vel.z = Math.min(0, vel.z); } else { pos.z += pens[3]; vel.z = Math.max(0, vel.z); }
      }
    }
  }
  /** Raycast contra todas as caixas (slab) e o plano do chão y=0. */
  raycast(o: Vec3, d: Vec3, maxDist: number, filter?: (b: Box) => boolean): RayHit | null {
    let best: RayHit | null = null;
    if (d.y < -1e-6) { const t = -o.y / d.y; if (t >= 0 && t <= maxDist) best = { t, nx: 0, ny: 1, nz: 0, box: null }; }
    const ex = o.x + d.x * maxDist, ez = o.z + d.z * maxDist;
    const cand = maxDist <= 64 ? this.query(Math.min(o.x, ex), Math.min(o.z, ez), Math.max(o.x, ex), Math.max(o.z, ez), []) : this.boxes;
    for (const b of cand) {
      if (filter && !filter(b)) continue;
      const t = rayBox(o, d, b, best ? best.t : maxDist);
      if (t !== null) {
        const p = { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t }; const e = 1e-3;
        let nx = 0, ny = 0, nz = 0;
        if (Math.abs(p.x - b.minX) < e) nx = -1; else if (Math.abs(p.x - b.maxX) < e) nx = 1;
        else if (Math.abs(p.y - b.maxY) < e) ny = 1; else if (Math.abs(p.y - b.minY) < e) ny = -1;
        else if (Math.abs(p.z - b.minZ) < e) nz = -1; else nz = 1;
        best = { t, nx, ny, nz, box: b };
      }
    }
    return best;
  }
}
export function rayBox(o: Vec3, d: Vec3, b: Box, maxT: number): number | null {
  let t0 = 0, t1 = maxT;
  const axes: [number, number, number, number][] = [[o.x, d.x, b.minX, b.maxX], [o.y, d.y, b.minY, b.maxY], [o.z, d.z, b.minZ, b.maxZ]];
  for (const [oo, dd, mn, mx] of axes) {
    if (Math.abs(dd) < 1e-9) { if (oo < mn || oo > mx) return null; continue; }
    let a = (mn - oo) / dd, c = (mx - oo) / dd; if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) return null;
  }
  return t0;
}

/** Raio × cilindros verticais (viatura/trânsito como círculos de altura h a partir de y0). Retorna o menor t ou null. */
export function rayCircles(o: Vec3, d: Vec3, maxT: number, circles: Circle[], y0 = 0): number | null {
  let best: number | null = null;
  for (const c of circles) {
    const ox = o.x - c.x, oz = o.z - c.z; const a = d.x * d.x + d.z * d.z; if (a < 1e-9) continue;
    const b = ox * d.x + oz * d.z; const cc = ox * ox + oz * oz - c.r * c.r; const disc = b * b - a * cc; if (disc < 0) continue;
    const s = Math.sqrt(disc); let t = (-b - s) / a; if (t < 0) t = cc < 0 ? 0 : (-b + s) / a; if (t < 0 || t > maxT) continue;
    const y = o.y + d.y * t; if (y < y0 || y > y0 + c.h) continue;
    if (best === null || t < best) best = t;
  }
  return best;
}
