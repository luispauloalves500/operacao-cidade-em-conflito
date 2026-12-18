/** Base tática compartilhada por suspeitos, equipe e vítimas (GDD §04/§06): tipos, linha de visão, cobertura,
 *  prevenção de fogo amigo e chance de rendição. Puro (sem Three.js). */
import type { CollisionWorld } from '../world/collision';
import { Vitals } from '../combat/status';
import type { Rng } from '../util/rng';

export type Pose = 'walk' | 'aim' | 'crouchAim' | 'handsUp' | 'kneel' | 'kneelCuffed' | 'sit' | 'down';
export interface Actor {
  id: number; kind: 'suspect' | 'officer' | 'victim'; name: string;
  x: number; y: number; z: number; yaw: number; speed: number; phase: number; height: number; vy: number;
  vitals: Vitals; pose: Pose; armed: boolean; active: boolean;
  skin: number; shirt: number; pants: number; hair: number;
  /** v0.7.4: peças do modelo (bits LOOK de pedView), cor do equipamento e porte */ look?: number; gear?: number; build?: number; flinch?: number; recoil?: number;
}
export function makeActor(id: number, kind: Actor['kind'], name: string, x: number, z: number, look: { skin: number; shirt: number; pants: number; hair: number; height?: number }, hp = 100, armor = 0): Actor {
  return { id, kind, name, x, y: 0.15, z, yaw: 0, speed: 0, phase: 0, height: look.height ?? 1, vy: 0, vitals: new Vitals(hp, armor), pose: 'walk', armed: false, active: true, skin: look.skin, shirt: look.shirt, pants: look.pants, hair: look.hair };
}
export interface Target { id: number; x: number; y: number; z: number; alive: boolean; crouch: boolean; moving: boolean; isPlayer: boolean; }
export const EYE = 1.55;

/** Linha de visão entre dois pontos (caixas de colisão acima de 0,5 m bloqueiam). */
export function los(w: CollisionWorld, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax, dy = by - ay, dz = bz - az; const d = Math.hypot(dx, dy, dz); if (d < 0.01) return true;
  const h = w.raycast({ x: ax, y: ay, z: az }, { x: dx / d, y: dy / d, z: dz / d }, d - 0.05, (b) => b.maxY > 0.5 && b.tag !== 'target' && b.tag !== 'calcada');
  return !h;
}
/** Distância 2D de um ponto ao segmento AB. */
export function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax, vz = bz - az; const L = vx * vx + vz * vz; let t = L > 0 ? ((px - ax) * vx + (pz - az) * vz) / L : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}
/** Fogo amigo: true se a linha de tiro passa perto de alguém que não pode ser atingido. */
export function lineBlockedByFriends(ax: number, az: number, bx: number, bz: number, friends: { x: number; z: number }[], r = 0.75): boolean {
  const L = Math.hypot(bx - ax, bz - az);
  for (const f of friends) { const da = Math.hypot(f.x - ax, f.z - az); if (da < 0.4 || da > L + 0.5) continue; if (distToSegment(f.x, f.z, ax, az, bx, bz) < r) return true; }
  return false;
}
/** Ponto livre para uma cápsula (sem caixa sólida). */
export function freeSpot(w: CollisionWorld, x: number, z: number, r = 0.4, y?: number): boolean {
  // y (CP05): altura do chão do ator — no morro o terreno é feito de caixas, então só conta o que está acima do pé
  const lo = y === undefined ? 0.5 : y + 0.45, hi = y === undefined ? Infinity : y + 1.7;
  return !w.query(x - r, z - r, x + r, z + r).some((b) => b.maxY > lo && b.minY < hi && b.minX < x + r && b.maxX > x - r && b.minZ < z + r && b.maxZ > z - r);
}
/** Cobertura: ponto próximo onde o corpo agachado (1,0 m) fica protegido da ameaça, mas a cabeça em pé (1,55 m) enxerga (para atirar). */
export function findCover(w: CollisionWorld, fx: number, fz: number, tx: number, tz: number, maxR = 7, ground = 0.15, ty = 0): { x: number; z: number } | null {
  let best: { x: number; z: number; s: number } | null = null; const hill = ground > 1 || ty > 1;
  for (const r of [1.2, 2.2, 3.4, 5, maxR]) for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2; const x = fx + Math.cos(a) * r, z = fz + Math.sin(a) * r;
    if (!freeSpot(w, x, z, 0.4, hill ? ground : undefined)) continue;
    const gy = w.groundAt(x, z, 0.35, ground + 0.5);
    if (hill && Math.abs(gy - ground) > 0.6) continue; // outro patamar (beira de laje/arrimo)
    if (los(w, x, gy + 0.9, z, tx, ty + 1.2, tz)) continue; // agachado ainda exposto
    if (!los(w, x, gy + EYE + 0.15, z, tx, ty + 1.3, tz) && !los(w, x + 0.6, gy + 1.2, z, tx, ty + 1.3, tz) && !los(w, x - 0.6, gy + 1.2, z, tx, ty + 1.3, tz)) continue; // sem ângulo para espiar
    const s = r + Math.hypot(x - tx, z - tz) * 0.05; if (!best || s < best.s) best = { x, z, s };
  }
  return best ? { x: best.x, z: best.z } : null;
}

export interface Pressure { officersInSight: number; hpRatio: number; stunned: boolean; aimedAt: boolean; fighting: boolean; yells: number; weight: number; }
/** Chance de rendição por comando verbal (GDD §06: depende de contexto — pressão, ferimento, equipe; nunca de características pessoais). */
export function complianceChance(p: Pressure): number {
  let c = 0.22 + Math.min(4, p.officersInSight) * 0.13 + (1 - p.hpRatio) * 0.45 + (p.stunned ? 0.45 : 0) + (p.aimedAt ? 0.15 : 0) + Math.min(3, p.yells) * 0.06;
  if (p.fighting) c -= 0.2;
  return Math.max(0.05, Math.min(0.95, c * p.weight + (p.weight < 1 ? 0 : 0)));
}
/** Passo de movimento com colisão e gravidade (cápsula de NPC). */
export function moveActor(w: CollisionWorld, a: Actor, vx: number, vz: number, dt: number, B: number): number {
  const pos = { x: a.x, y: a.y, z: a.z }; const vel = { x: vx, y: a.vy - 17 * dt, z: vz };
  const g = w.moveCapsule(pos, vel, dt, 0.32, 1.7, 0.42, true);
  a.vy = g ? 0 : vel.y; const moved = Math.hypot(pos.x - a.x, pos.z - a.z);
  a.x = Math.max(-B, Math.min(B, pos.x)); a.y = pos.y; a.z = Math.max(-B, Math.min(B, pos.z));
  a.speed = moved / Math.max(dt, 1e-4); if (a.speed > 0.15) { a.yaw = Math.atan2(-vx, -vz); a.phase += dt * a.speed * 4; }
  return moved;
}
export function faceTo(a: Actor, x: number, z: number): void { a.yaw = Math.atan2(-(x - a.x), -(z - a.z)); }
export function roll(rng: Rng, p: number): boolean { return rng.next() < p; }
