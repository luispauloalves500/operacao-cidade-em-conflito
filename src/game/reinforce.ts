/** CP10 — Carro de reforço: os atiradores das ondas 2/3 chegam de carro pela rua (faróis acesos), freiam derrapando
 *  perto do confronto, desembarcam do lado protegido e o carro fica como cobertura extra (caixa de colisão) até o fim.
 *  Parte pura (trajetória/pose/pontos de desembarque) testável sem Three.js; a malha usa o mesmo modelo do trânsito. */
import * as THREE from 'three';
import { carModel, CAR_LEN, type CarType } from '../vehicles/carModels';
import type { Box, CollisionWorld } from '../world/collision';
import type { RoadNet } from '../world/roadnet';
import { lightFor, type Light } from '../ai/traffic';

export interface Arrival { sx: number; sz: number; ex: number; ez: number; yaw0: number; skid: number; T: number; type: CarType; len: number; }
export type ReinState = 'arriving' | 'parked' | 'gone';
export const REIN = { approach: 55, out: 12, T: 3.4, skid: 0.55, width: 2.0 };
const easeOut = (u: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 2.4);
/** Rota de chegada: vem pela rua (tangente à fachada) a REIN.approach m e para a REIN.out m da fachada. Puro. */
export function arrivalFor(f: { x: number; z: number; nx: number; nz: number }, side: 1 | -1, type: CarType = 'pickup', out = REIN.out): Arrival {
  const tx = -f.nz, tz = f.nx; const ex = f.x + f.nx * out, ez = f.z + f.nz * out; const sx = ex + tx * side * REIN.approach, sz = ez + tz * side * REIN.approach;
  const dx = ex - sx, dz = ez - sz; return { sx, sz, ex, ez, yaw0: Math.atan2(-dx, -dz), skid: REIN.skid * side, T: REIN.T, type, len: CAR_LEN[type] };
}
/** Pose no tempo t (s): desacelera até parar; nos últimos 25% gira (derrapagem). Puro. */
export function carPose(a: Arrival, t: number): { x: number; z: number; yaw: number; speed: number; done: boolean } {
  const u = Math.min(1, Math.max(0, t / a.T)); const k = easeOut(u); const L = Math.hypot(a.ex - a.sx, a.ez - a.sz);
  const sk = u > 0.75 ? easeOut((u - 0.75) / 0.25) * a.skid : 0; const speed = u >= 1 ? 0 : (L / a.T) * 2.4 * Math.pow(1 - u, 1.4);
  return { x: a.sx + (a.ex - a.sx) * k, z: a.sz + (a.ez - a.sz) * k, yaw: a.yaw0 + sk, speed, done: u >= 1 };
}
/** Pontos de desembarque: lado do carro oposto ao jogador (o carro vira cobertura), espalhados ao longo do carro. Puro. */
export function exitPoints(x: number, z: number, yaw: number, len: number, px: number, pz: number, n: number): { x: number; z: number }[] {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw); const rx = -fz, rz = fx; // frente e direita do carro
  const side = ((x - px) * rx + (z - pz) * rz) >= 0 ? 1 : -1; const out: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) { const along = (n === 1 ? 0 : (i / (n - 1) - 0.5)) * (len + 1.2); const off = REIN.width / 2 + 0.9 + (i % 2) * 0.9; out.push({ x: x + fx * along + rx * side * off, z: z + fz * along + rz * side * off }); }
  return out;
}
/** Caixa de colisão (AABB do carro girado), mais baixa que um homem em pé: cobre agachado. Puro. */
export function carAabb(x: number, z: number, yaw: number, len: number, w = REIN.width): { x0: number; z0: number; x1: number; z1: number } {
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)); const hx = (len / 2) * s + (w / 2) * c, hz = (len / 2) * c + (w / 2) * s;
  return { x0: x - hx * 0.85, z0: z - hz * 0.85, x1: x + hx * 0.85, z1: z + hz * 0.85 };
}

// ---------- v1.0.0: rota pela malha de ruas, sirene e giroflex (puros) ----------
export type Pt = [number, number];
export interface RoadSeg { axis: 'v' | 'h'; c: number; lo: number; hi: number; }
/** Eixos das ruas de uma malha em coordenadas de mundo (oz = deslocamento em z da malha local). Puro. */
export function roadSegs(net: RoadNet, oz = 0): RoadSeg[] {
  return [...net.v.map((r) => ({ axis: 'v' as const, c: r.c, lo: r.road.z0 + oz, hi: r.road.z1 + oz })), ...net.h.map((r) => ({ axis: 'h' as const, c: r.c + oz, lo: r.road.x0, hi: r.road.x1 }))];
}
const segPt = (g: RoadSeg, s: number): Pt => (g.axis === 'v' ? [g.c, s] : [s, g.c]);
/** Ponto mais próximo no eixo de alguma rua (respeita a extensão real de cada rua). Puro. */
export function nearestSeg(segs: RoadSeg[], x: number, z: number): { g: RoadSeg; s: number; d: number } | null {
  let best: { g: RoadSeg; s: number; d: number } | null = null;
  for (const g of segs) { const along = g.axis === 'v' ? z : x, across = g.axis === 'v' ? x : z; const s = Math.max(g.lo + 1, Math.min(g.hi - 1, along)); const p = segPt(g, s); const d = Math.hypot(p[0] - x, p[1] - z); void across; if (!best || d < best.d) best = { g, s, d }; }
  return best;
}
/** Rota de chegada pelas ruas: vem por uma rua transversal, vira no cruzamento e para no eixo da rua do local,
 *  deslocado REIN_ROAD.shift m para o lado mais longe do jogador (não para em cima dele). Puro. */
export const REIN_ROAD = { shift: 10, cross: 14, approach: 45, cruise: 13, corner: 6, accel: 5, brake: 6 };
export function roadRoute(segs: RoadSeg[], tx: number, tz: number, px: number, pz: number): { pts: Pt[]; stop: Pt; turned: boolean } | null {
  const n = nearestSeg(segs, tx, tz); if (!n) return null; const g = n.g;
  const cands = [n.s + REIN_ROAD.shift, n.s - REIN_ROAD.shift].map((s) => Math.max(g.lo + 2, Math.min(g.hi - 2, s)));
  const far = (s: number) => { const p = segPt(g, s); return Math.hypot(p[0] - px, p[1] - pz); };
  const s0 = far(cands[0]) >= far(cands[1]) ? cands[0] : cands[1]; const stop = segPt(g, s0);
  // cruzamentos: ruas perpendiculares que cruzam esta (dentro das duas extensões)
  const cross = segs.filter((q) => q.axis !== g.axis && g.c >= q.lo - 0.5 && g.c <= q.hi + 0.5 && q.c >= g.lo - 0.5 && q.c <= g.hi + 0.5);
  // escolhe o cruzamento a ≥ REIN_ROAD.cross m do ponto de parada, do lado oposto ao jogador quando possível
  const sideP = Math.sign((g.axis === 'v' ? pz : px) - s0) || 1;
  let best: RoadSeg | null = null, bs = Infinity;
  for (const q of cross) { const d = Math.abs(q.c - s0); if (d < REIN_ROAD.cross || d > 140) continue; const away = Math.sign(q.c - s0) !== sideP ? 0 : 25; const sc = d + away; if (sc < bs) { bs = sc; best = q; } }
  if (best) {
    const C = segPt(g, best.c); // cruzamento (na rua do local)
    // início na transversal, REIN_ROAD.approach m para um dos lados (o que couber)
    const opts = [best.c + 0, 0].map(() => 0); void opts; const room = [best.hi - g.c, g.c - best.lo]; const dir = room[0] >= room[1] ? 1 : -1; const len = Math.min(REIN_ROAD.approach, Math.max(18, room[dir > 0 ? 0 : 1] - 2));
    const S = segPt(best, g.c + dir * len); return { pts: [S, C, stop], stop, turned: true };
  }
  // sem cruzamento: reta pela própria rua
  const sd = s0 - sideP * REIN_ROAD.approach; const S = segPt(g, Math.max(g.lo + 1, Math.min(g.hi - 1, sd))); return { pts: [S, stop], stop, turned: false };
}
export function pathLength(pts: Pt[]): number { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
export function pointAt(pts: Pt[], s: number): Pt {
  let acc = 0; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (acc + l >= s || i === pts.length - 1) { const k = l > 0 ? Math.max(0, Math.min(1, (s - acc) / l)) : 0; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; } acc += l; }
  return pts[pts.length - 1];
}
/** Segue a rota: acelera até o cruzeiro, reduz nas curvas (vértices internos) e freia até parar no fim. Puro. */
export class PathFollower {
  s = 0; v: number; L: number; yaw: number; done = false; maxCornerV = 0; private verts: number[] = [];
  constructor(readonly pts: Pt[], v0 = REIN_ROAD.cruise) {
    this.L = pathLength(pts); this.v = v0; let acc = 0; for (let i = 1; i < pts.length - 1; i++) { acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); this.verts.push(acc); }
    const a = pts[0], b = pts[1] ?? pts[0]; this.yaw = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
  }
  get pos(): Pt { return pointAt(this.pts, this.s); }
  update(dt: number, speedCap = Infinity): { x: number; z: number; yaw: number; speed: number; done: boolean } {
    if (!this.done) {
      const rem = this.L - this.s; let vmax = Math.min(REIN_ROAD.cruise, speedCap, Math.sqrt(2 * REIN_ROAD.brake * Math.max(0, rem)) + 0.4);
      for (const c of this.verts) { const d = c - this.s; if (d >= -2 && d < 30) vmax = Math.min(vmax, Math.sqrt(REIN_ROAD.corner ** 2 + 2 * 7 * Math.max(0, d))); }
      this.v = this.v < vmax ? Math.min(vmax, this.v + REIN_ROAD.accel * dt) : Math.max(vmax, this.v - REIN_ROAD.brake * 1.8 * dt);
      for (const c of this.verts) if (Math.abs(c - this.s) < 1.2) this.maxCornerV = Math.max(this.maxCornerV, this.v);
      this.s = Math.min(this.L, this.s + this.v * dt); if (this.L - this.s < 0.05) { this.s = this.L; this.v = 0; this.done = true; }
      const p = this.pos, q = pointAt(this.pts, Math.min(this.L, this.s + 3.5)); const dx = q[0] - p[0], dz = q[1] - p[1];
      if (Math.hypot(dx, dz) > 0.2) { const ty = Math.atan2(-dx, -dz); let dy = ty - this.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; this.yaw += dy * Math.min(1, dt * 6); }
    }
    const p = this.pos; return { x: p[0], z: p[1], yaw: this.yaw, speed: this.v, done: this.done };
  }
}
/** v1.2.0: desvio lateral de trânsito civil à frente da viatura roteada (evita atravessar carros). Puro. */
export function avoidTraffic(
  pos: { x: number; z: number },
  fwd: { x: number; z: number },
  cars: readonly { x: number; z: number }[],
): { latTarget: number; speedMul: number; avoiding: boolean } {
  const rx = -fwd.z, rz = fwd.x; // vetor direita no plano XZ
  let closest = Infinity, closeLat = 0, blockL = false, blockR = false;
  for (const c of cars) {
    const dx = c.x - pos.x, dz = c.z - pos.z;
    const ahead = dx * fwd.x + dz * fwd.z;
    if (ahead < 1.2 || ahead > 22) continue;
    const lat = dx * rx + dz * rz;
    if (Math.abs(lat) < 2.6 && ahead < closest) { closest = ahead; closeLat = lat; }
    if (ahead < 16 && lat < -1.0 && lat > -3.8) blockL = true;
    if (ahead < 16 && lat > 1.0 && lat < 3.8) blockR = true;
  }
  if (closest === Infinity) return { latTarget: 0, speedMul: 1, avoiding: false };
  // escolhe o lado mais livre para ultrapassar; se os dois lados ocupados, freia com segurança
  const preferSide = closeLat >= 0 ? -1 : 1;
  const side = preferSide < 0 ? (blockL && !blockR ? 1 : -1) : (blockR && !blockL ? -1 : 1);
  const bothBlocked = blockL && blockR;
  const latTarget = bothBlocked ? 0 : side * 2.15;
  const speedMul = bothBlocked || closest < 6.5 ? 0.35 : closest < 12 ? 0.72 : 0.9;
  return { latTarget, speedMul, avoiding: true };
}

/** v1.2.0: cautela em cruzamentos semaforizados — verifica fase do semáforo à frente e reduz no vermelho. Puro. */
export function signalCaution(
  pos: { x: number; z: number },
  fwd: { x: number; z: number },
  segs: readonly RoadSeg[],
  simTime: number,
): { checked: boolean; caution: boolean; speedCap: number; light: Light } {
  const axis: 'v' | 'h' = Math.abs(fwd.z) >= Math.abs(fwd.x) ? 'v' : 'h';
  const dir = axis === 'v' ? Math.sign(fwd.z) : Math.sign(fwd.x);
  if (!dir) return { checked: false, caution: false, speedCap: Infinity, light: 'green' };
  const sCur = axis === 'v' ? pos.z : pos.x;
  const cCur = axis === 'v' ? pos.x : pos.z;
  let nearCross = false;
  for (const q of segs) {
    if (q.axis === axis) continue;
    if (cCur < q.lo - 2 || cCur > q.hi + 2) continue;
    const ahead = (q.c - sCur) * dir;
    if (ahead >= 4 && ahead <= 22) { nearCross = true; break; }
  }
  if (!nearCross) return { checked: false, caution: false, speedCap: Infinity, light: 'green' };
  const light = lightFor(axis, simTime);
  const caution = light === 'red' || light === 'yellow';
  return { checked: true, caution, speedCap: light === 'red' ? 5.2 : light === 'yellow' ? 7.5 : Infinity, light };
}

export interface ReinUpdateCtx { cars?: readonly { x: number; z: number }[]; segs?: readonly RoadSeg[]; time?: number; }

/** Giroflex: alterna vermelho/azul (duplo flash) — fase pelo tempo. Puro. */
export function lightbar(t: number): { red: boolean; blue: boolean } { const k = Math.floor(t / 0.09) % 8; return { red: k === 0 || k === 2, blue: k === 4 || k === 6 }; }
/** v1.1.0: giroflex policial aliado — alterna azul/branco (duplo flash). Puro. */
export function backupLightbar(t: number): { blue: boolean; white: boolean } { const k = Math.floor(t / 0.08) % 8; return { blue: k === 0 || k === 2, white: k === 4 || k === 6 }; }
/** Volume da sirene: cheio chegando; some em 1,5 s depois de parar. Puro. */
export function sirenLevel(state: ReinState, sinceParked: number): number { return state === 'arriving' ? 1 : state === 'parked' ? Math.max(0, 1 - sinceParked / 1.5) : 0; }

const BODY: Record<string, number> = { pickup: 0x26282b, sedan: 0x4a4f55, hatch: 0x6b1d1d, van: 0x2b3a4a };
/** Carro de reforço: segue a rota pelas ruas (PathFollower), giroflex no teto e sirene; 2 draw calls (carro + giroflex). */
export class ReinforcementCar {
  readonly mesh: THREE.Mesh; readonly bar: THREE.Mesh; state: ReinState = 'arriving'; t = 0; parkedT = 0; box: Box | null = null; x: number; z: number; yaw: number; speed = 0; vx = 0; vz = 0; disembarked = false;
  readonly f: PathFollower; readonly a: { ex: number; ez: number; len: number; type: CarType }; flashes = 0; latOffset = 0; telemetry = { avoidances: 0, signalChecks: 0, redCautions: 0, maxLatOffset: 0 }; private wasAvoiding = false; private wasChecked = false;
  private st: THREE.BufferAttribute; private barCol: THREE.BufferAttribute; private barSide: Float32Array; private lastLB = '';
  constructor(pts: Pt[], type: CarType, mat: THREE.Material, private world: CollisionWorld, private ground: number, readonly role: 'enemy' | 'ally' = 'enemy') {
    this.f = new PathFollower(pts); const e = pts[pts.length - 1]; this.a = { ex: e[0], ez: e[1], len: CAR_LEN[type], type };
    const g = carModel(type); const col = g.attributes.color as THREE.BufferAttribute, k = g.attributes.aKind as THREE.BufferAttribute;
    const c = new THREE.Color(role === 'ally' ? 0x162b4d : (BODY[type] ?? 0x2a2a2a)); for (let i = 0; i < col.count; i++) if (k.getX(i) < 0.5) col.setXYZ(i, col.getX(i) * c.r, col.getY(i) * c.g, col.getZ(i) * c.b);
    g.setAttribute('aUv', g.attributes.uv.clone()); this.st = new THREE.BufferAttribute(new Float32Array(col.count * 4), 4); g.setAttribute('aState', this.st); this.lights(1, 0);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.name = role === 'ally' ? 'viatura de reforço aliado' : 'carro de reforço'; this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    // giroflex: barra no teto, metade vermelha (x<0) e metade azul (x>0), cores trocadas por vértice
    g.computeBoundingBox(); const top = g.boundingBox!.max.y; const zc = type === 'pickup' ? -0.2 : 0.1;
    const bg = new THREE.BoxGeometry(1.3, 0.17, 0.32).toNonIndexed(); const n = bg.attributes.position.count; this.barCol = new THREE.BufferAttribute(new Float32Array(n * 3), 3); bg.setAttribute('color', this.barCol);
    this.barSide = new Float32Array(n); for (let i = 0; i < n; i++) this.barSide[i] = bg.attributes.position.getX(i) < 0 ? -1 : 1;
    this.bar = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })); this.bar.position.set(0, top + 0.085, zc); this.bar.name = 'giroflex'; this.mesh.add(this.bar); this.setBar(0);
    const p0 = this.f.update(0); this.x = p0.x; this.z = p0.z; this.yaw = p0.yaw; this.place();
  }
  private lights(head: number, brake: number): void { const s = this.st; for (let i = 0; i < s.count; i++) s.setXYZW(i, head, brake, 0, 0); s.needsUpdate = true; }
  private setBar(t: number): void {
    if (this.role === 'ally') {
      const lb = backupLightbar(t); const key = `a${lb.blue}${lb.white}`; if (key === this.lastLB) return; this.lastLB = key; if (lb.blue || lb.white) this.flashes++;
      for (let i = 0; i < this.barSide.length; i++) { const left = this.barSide[i] < 0; const on = left ? lb.blue : lb.white; if (left) this.barCol.setXYZ(i, on ? 0.08 : 0.02, on ? 0.45 : 0.05, on ? 1 : 0.25); else this.barCol.setXYZ(i, on ? 1 : 0.22, on ? 1 : 0.22, on ? 1 : 0.25); }
      this.barCol.needsUpdate = true; return;
    }
    const lb = lightbar(t); const key = `${lb.red}${lb.blue}`; if (key === this.lastLB) return; this.lastLB = key; if (lb.red || lb.blue) this.flashes++;
    for (let i = 0; i < this.barSide.length; i++) { const red = this.barSide[i] < 0; const on = red ? lb.red : lb.blue; if (red) this.barCol.setXYZ(i, on ? 1 : 0.25, on ? 0.08 : 0.02, on ? 0.05 : 0.02); else this.barCol.setXYZ(i, on ? 0.1 : 0.02, on ? 0.35 : 0.04, on ? 1 : 0.25); }
    this.barCol.needsUpdate = true;
  }
  get light(): { red: boolean; blue: boolean } { return lightbar(this.t); }
  get allyLight(): { blue: boolean; white: boolean } { return backupLightbar(this.t); }
  get siren(): number { return sirenLevel(this.state, this.parkedT); }
  private place(): void { this.mesh.position.set(this.x, this.ground, this.z); this.mesh.rotation.set(0, this.yaw, 0); }
  /** Avança; retorna true no quadro em que para (hora de desembarcar). */
  update(dt: number, ctx?: ReinUpdateCtx): boolean {
    this.t += dt; if (this.state !== 'gone') this.setBar(this.t);
    if (this.state === 'parked') { this.parkedT += dt; return false; }
    if (this.state !== 'arriving') return false;
    const rem = this.f.L - this.f.s;
    const fwd = { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
    let cap = Infinity, latT = 0, braking = rem < 14;
    if (ctx?.cars && rem > 6) {
      const av = avoidTraffic({ x: this.x, z: this.z }, fwd, ctx.cars);
      if (av.avoiding) { latT = av.latTarget; cap = Math.min(cap, REIN_ROAD.cruise * av.speedMul); if (av.speedMul < 0.8) braking = true; if (!this.wasAvoiding) this.telemetry.avoidances++; }
      this.wasAvoiding = av.avoiding;
    }
    if (ctx?.segs && ctx.time !== undefined && rem > 6) {
      const sg = signalCaution({ x: this.x, z: this.z }, fwd, ctx.segs, ctx.time);
      if (sg.checked) {
        if (!this.wasChecked) this.telemetry.signalChecks++;
        if (sg.caution) { cap = Math.min(cap, sg.speedCap); braking = true; if (!this.wasChecked) this.telemetry.redCautions++; }
      }
      this.wasChecked = sg.checked;
    }
    const p = this.f.update(dt, cap);
    if (rem < 8) latT = 0; // realinha no ponto de parada final
    this.latOffset += (latT - this.latOffset) * Math.min(1, dt * 4.5);
    this.telemetry.maxLatOffset = Math.max(this.telemetry.maxLatOffset, Math.abs(this.latOffset));
    const rx = -Math.cos(p.yaw), rz = Math.sin(p.yaw); // direita relativa ao forward (-sin, -cos): (-(-cos), -sin)? wait: right = (cos yaw, -sin yaw)
    const rightX = Math.cos(p.yaw), rightZ = -Math.sin(p.yaw);
    void rx; void rz;
    this.x = p.x + rightX * this.latOffset; this.z = p.z + rightZ * this.latOffset;
    this.yaw = p.yaw; this.speed = p.speed; this.vx = -Math.sin(this.yaw) * this.speed; this.vz = -Math.cos(this.yaw) * this.speed; this.place();
    this.lights(1, braking ? 1 : 0);
    if (p.done) { this.state = 'parked'; this.speed = 0; this.vx = 0; this.vz = 0; this.latOffset = 0; this.x = p.x; this.z = p.z; this.place(); const b = carAabb(this.x, this.z, this.yaw, this.a.len); this.box = this.world.addRect(b.x0, b.z0, b.x1, b.z1, this.ground, this.ground + 1.25, 'carro'); return true; }
    return false;
  }
  dispose(scene: THREE.Object3D): void { if (this.box) { this.world.remove(this.box); this.box = null; } scene.remove(this.mesh); this.mesh.geometry.dispose(); this.bar.geometry.dispose(); (this.bar.material as THREE.Material).dispose(); this.state = 'gone'; }
}
