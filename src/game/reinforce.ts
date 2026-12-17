/** CP10 — Carro de reforço: os atiradores das ondas 2/3 chegam de carro pela rua (faróis acesos), freiam derrapando
 *  perto do confronto, desembarcam do lado protegido e o carro fica como cobertura extra (caixa de colisão) até o fim.
 *  Parte pura (trajetória/pose/pontos de desembarque) testável sem Three.js; a malha usa o mesmo modelo do trânsito. */
import * as THREE from 'three';
import { carModel, CAR_LEN, type CarType } from '../vehicles/carModels';
import type { Box, CollisionWorld } from '../world/collision';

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

const BODY: Record<string, number> = { pickup: 0x26282b, sedan: 0x4a4f55, hatch: 0x6b1d1d, van: 0x2b3a4a };
/** Carro de reforço (1 draw call, material do trânsito). */
export class ReinforcementCar {
  readonly mesh: THREE.Mesh; state: ReinState = 'arriving'; t = 0; box: Box | null = null; x: number; z: number; yaw: number; speed = 0; disembarked = false;
  private st: THREE.BufferAttribute;
  constructor(readonly a: Arrival, mat: THREE.Material, private world: CollisionWorld, private ground: number) {
    const g = carModel(a.type); const col = g.attributes.color as THREE.BufferAttribute, k = g.attributes.aKind as THREE.BufferAttribute;
    const c = new THREE.Color(BODY[a.type] ?? 0x2a2a2a); for (let i = 0; i < col.count; i++) if (k.getX(i) < 0.5) col.setXYZ(i, col.getX(i) * c.r, col.getY(i) * c.g, col.getZ(i) * c.b);
    g.setAttribute('aUv', g.attributes.uv.clone()); this.st = new THREE.BufferAttribute(new Float32Array(col.count * 4), 4); g.setAttribute('aState', this.st); this.lights(1, 0);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.name = 'carro de reforço'; this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.x = a.sx; this.z = a.sz; this.yaw = a.yaw0; this.place();
  }
  /** faróis (x) e freio (y) via aState, como no trânsito */
  private lights(head: number, brake: number): void { const s = this.st; for (let i = 0; i < s.count; i++) s.setXYZW(i, head, brake, 0, 0); s.needsUpdate = true; }
  private place(): void { this.mesh.position.set(this.x, this.ground, this.z); this.mesh.rotation.set(0, this.yaw, 0); }
  /** Avança; retorna true no quadro em que para (hora de desembarcar). */
  update(dt: number): boolean {
    if (this.state !== 'arriving') return false; const was = this.t; this.t += dt; const p = carPose(this.a, this.t);
    this.x = p.x; this.z = p.z; this.yaw = p.yaw; this.speed = p.speed; this.place();
    if (was < this.a.T * 0.72 && this.t >= this.a.T * 0.72) this.lights(1, 1);
    if (p.done) { this.state = 'parked'; const b = carAabb(this.x, this.z, this.yaw, this.a.len); this.box = this.world.addRect(b.x0, b.z0, b.x1, b.z1, this.ground, this.ground + 1.25, 'carro'); return true; }
    return false;
  }
  dispose(scene: THREE.Object3D): void { if (this.box) { this.world.remove(this.box); this.box = null; } scene.remove(this.mesh); this.mesh.geometry.dispose(); this.state = 'gone'; }
}
