/** Pedestres (GDD §04/§06): caminham pelas calçadas (grafo de esquinas), atravessam na faixa respeitando o semáforo,
 *  param de vez em quando, fogem de tiros, desviam de carros e caem (sem violência gráfica) se atingidos.
 *  Aparência variada (tons de pele, roupas, alturas) sorteada sem estereótipos. Puro, testável. */
import { Rng } from '../util/rng';
import type { Layout } from '../world/layout';
import { SIDEWALK_H } from '../world/layout';
import type { CollisionWorld } from '../world/collision';
import type { RoadNet, Axis } from '../world/roadnet';
import { lightFor } from './traffic';

export const PED_INSET = 1.45;
export interface PedNode { x: number; z: number; links: { to: number; cross: Axis | null }[]; }
export interface Ped {
  id: number; x: number; y: number; z: number; yaw: number; speed: number; baseSpeed: number;
  from: number; to: number; cross: Axis | null; state: 'walk' | 'idle' | 'wait' | 'flee' | 'dodge' | 'down' | 'return';
  timer: number; fx: number; fz: number; phase: number; height: number; skin: number; shirt: number; pants: number; active: boolean;
  vy: number; downYaw: number; hitCount: number; sx: number; sz: number;
}
// Paletas amplas e misturadas aleatoriamente (nenhuma combinação é ligada a um "tipo" de pessoa)
export const SKIN = [0x5a3a26, 0x6d4630, 0x8a5a3c, 0xa36d4a, 0xb98262, 0xc9967a, 0xdbb093, 0xe8c4a8, 0x7a4e35, 0x94633f];
export const SHIRT = [0x2f5d8a, 0xc23b22, 0xe2d6b5, 0x3b7a57, 0xf0f0f0, 0x6a3d7a, 0xd98f2b, 0x283040, 0x9c2f4f, 0x5aa0b8, 0xe8c547, 0x7d7d7d, 0xd96b52, 0x2d7a78, 0x5c6b3a, 0x7a2434, 0xc49a3c, 0x456b9c];
export const PANTS = [0x2a3346, 0x1d1f22, 0x5b4a36, 0x3c4a5a, 0x6e6a60, 0x24364f, 0x8a7d65, 0x40303a, 0x354966, 0x4e4a44, 0x2b3b36, 0x786c5c];

export function buildPedGraph(L: Layout): PedNode[] {
  const nodes: PedNode[] = []; const blocks = L.blocks.filter((b) => b.kind !== 'base');
  const idx: number[][] = [];
  for (const b of blocks) {
    const i = PED_INSET; const c = [[b.x0 + i, b.z0 + i], [b.x1 - i, b.z0 + i], [b.x1 - i, b.z1 - i], [b.x0 + i, b.z1 - i]];
    const ids = c.map(([x, z]) => nodes.push({ x, z, links: [] }) - 1); idx.push(ids);
    for (let k = 0; k < 4; k++) { const a = ids[k], d = ids[(k + 1) % 4]; nodes[a].links.push({ to: d, cross: null }); nodes[d].links.push({ to: a, cross: null }); }
  }
  // travessias: esquinas alinhadas de quarteirões vizinhos separados por uma rua
  for (let a = 0; a < nodes.length; a++) for (let b = a + 1; b < nodes.length; b++) {
    const A = nodes[a], Bn = nodes[b]; const dx = Math.abs(A.x - Bn.x), dz = Math.abs(A.z - Bn.z);
    let cross: Axis | null = null;
    if (dz < 0.6 && dx > 2 && dx < 20) cross = 'v'; else if (dx < 0.6 && dz > 2 && dz < 20) cross = 'h'; else continue;
    // precisa haver uma rua entre eles (não um quarteirão)
    const mx = (A.x + Bn.x) / 2, mz = (A.z + Bn.z) / 2;
    if (L.blocks.some((k) => mx > k.x0 && mx < k.x1 && mz > k.z0 && mz < k.z1)) continue;
    A.links.push({ to: b, cross }); Bn.links.push({ to: a, cross });
  }
  return nodes;
}

export interface PedCtx { time: number; cars: { x: number; z: number; vx: number; vz: number }[]; viewer: { x: number; z: number; fx?: number; fz?: number }; nearDist: number; recycle?: number; }

export class Peds {
  peds: Ped[] = []; private rng: Rng; private frame = 0; events: { type: 'hit-car' | 'hit-shot'; ped: Ped }[] = [];
  /** v0.7.3: limite retangular (Setor Industrial); sem ele, ±bounds da malha */
  clamp: { x0: number; z0: number; x1: number; z1: number } | null = null;
  constructor(readonly nodes: PedNode[], readonly world: CollisionWorld, readonly net: RoadNet, count: number, seed = 7) {
    this.rng = new Rng(seed); this.setCount(count);
  }
  setCount(n: number): void {
    while (this.peds.length < n) this.peds.push(this.make(this.peds.length));
    this.peds.forEach((p, i) => (p.active = i < n));
  }
  get active(): Ped[] { return this.peds.filter((p) => p.active); }
  private make(id: number): Ped {
    const r = this.rng; const from = r.int(0, this.nodes.length - 1); const link = r.pick(this.nodes[from].links.filter((l) => !l.cross));
    const t = r.next(); const A = this.nodes[from], B = this.nodes[link.to];
    const base = r.range(1.05, 1.55);
    return { id, x: A.x + (B.x - A.x) * t, y: SIDEWALK_H, z: A.z + (B.z - A.z) * t, yaw: 0, speed: base, baseSpeed: base, from, to: link.to, cross: null, state: 'walk', timer: 0,
      fx: 0, fz: 0, phase: r.range(0, 6.28), height: r.range(0.9, 1.08), skin: r.pick(SKIN), shirt: r.pick(SHIRT), pants: r.pick(PANTS), active: true, vy: 0, downYaw: 0, hitCount: 0, sx: 0, sz: 0 };
  }
  /** Disparo: pedestres num raio fogem para longe da origem. */
  alarm(x: number, z: number, radius = 35): number {
    let n = 0;
    for (const p of this.peds) {
      if (!p.active || p.state === 'down') continue;
      const dx = p.x - x, dz = p.z - z; const d = Math.hypot(dx, dz); if (d > radius) continue;
      p.state = 'flee'; p.timer = this.rng.range(5, 8); p.fx = dx / (d || 1); p.fz = dz / (d || 1); p.sx = x; p.sz = z; n++;
    }
    return n;
  }
  /** Raio contra pedestres (cápsula simplificada). Retorna o mais próximo antes de maxT. */
  raycast(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, maxT: number): { ped: Ped; t: number } | null {
    let best: { ped: Ped; t: number } | null = null;
    for (const p of this.peds) {
      if (!p.active || p.state === 'down') continue;
      const ox = o.x - p.x, oz = o.z - p.z; const a = d.x * d.x + d.z * d.z; const b = ox * d.x + oz * d.z; const c = ox * ox + oz * oz - 0.3 * 0.3;
      const disc = b * b - a * c; if (disc < 0 || a < 1e-8) continue;
      const t = (-b - Math.sqrt(disc)) / a; if (t < 0 || t > maxT || (best && t > best.t)) continue;
      const y = o.y + d.y * t; if (y < p.y || y > p.y + 1.75 * p.height) continue;
      best = { ped: p, t };
    }
    return best;
  }
  knockDown(p: Ped, type: 'hit-car' | 'hit-shot', fromX: number, fromZ: number): void {
    if (p.state === 'down') return;
    p.state = 'down'; p.sx = fromX; p.sz = fromZ; p.timer = type === 'hit-shot' ? 9 : 3; p.downYaw = Math.atan2(-(p.x - fromX), -(p.z - fromZ)); p.hitCount++;
    this.events.push({ type, ped: p });
  }
  update(dt: number, ctx: PedCtx): void {
    this.frame++;
    for (const p of this.peds) {
      if (!p.active) continue;
      const dist = Math.hypot(p.x - ctx.viewer.x, p.z - ctx.viewer.z); const far = dist > ctx.nearDist;
      // reciclagem: quem está longe demais reaparece perto do jogador, fora do campo de visão (densidade constante)
      if (ctx.recycle && dist > ctx.recycle && (p.state === 'walk' || p.state === 'idle' || p.state === 'wait') && this.recycle(p, ctx)) continue;
      if (far && p.state === 'walk' && (this.frame + p.id) % 3 !== 0) continue;
      this.step(p, far && p.state === 'walk' ? dt * 3 : dt, ctx, far);
    }
  }
  private step(p: Ped, dt: number, ctx: PedCtx, far: boolean): void {
    p.timer -= dt;
    // carros: desvia se um vem na direção dele; é derrubado se atingido em velocidade
    if (!far && p.state !== 'down') for (const c of ctx.cars) {
      const sp = Math.hypot(c.vx, c.vz); if (sp < 2) continue;
      const dx = p.x - c.x, dz = p.z - c.z; const d = Math.hypot(dx, dz);
      if (d < 1.35 && sp > 3) { this.knockDown(p, 'hit-car', c.x, c.z); break; }
      const ux = c.vx / sp, uz = c.vz / sp; const ahead = dx * ux + dz * uz; const side = dx * -uz + dz * ux;
      if (ahead > 0 && ahead < 7 + sp * 0.4 && Math.abs(side) < 1.6 && p.state !== 'dodge') {
        const s = side >= 0 ? 1 : -1; p.state = 'dodge'; p.timer = 0.7; p.fx = -uz * s; p.fz = ux * s;
      }
    }
    switch (p.state) {
      case 'down': p.speed = 0; if (p.timer <= 0) { p.state = 'flee'; p.timer = 5; p.fx = Math.sin(p.downYaw); p.fz = Math.cos(p.downYaw); } return;
      case 'idle': p.speed = 0; if (p.timer <= 0) p.state = 'walk'; return;
      case 'flee': case 'dodge': {
        const sp = p.state === 'flee' ? 3.8 : 3.2; const ox = p.x, oz = p.z; this.moveFree(p, p.fx * sp, p.fz * sp, dt);
        if (Math.hypot(p.x - ox, p.z - oz) < sp * dt * 0.35) { // bloqueado: contorna pelo lado que mais se afasta da ameaça
          const ax = p.x - p.sx, az = p.z - p.sz; const c1 = -p.fz * ax + p.fx * az; const s = c1 >= 0 ? 1 : -1; const fx = p.fx; p.fx = -p.fz * s; p.fz = fx * s;
        }
        if (p.timer <= 0) p.state = p.state === 'dodge' ? 'walk' : 'return';
        if (p.state === 'walk') this.snapBack(p);
        return;
      }
      case 'return': {
        const n = this.nearestNode(p.x, p.z); const N = this.nodes[n]; const dx = N.x - p.x, dz = N.z - p.z; const d = Math.hypot(dx, dz);
        if (d < 0.4 || p.timer < -10) { p.x = N.x; p.z = N.z; p.from = n; this.pickNext(p, -1); p.state = 'walk'; return; }
        this.moveFree(p, dx / d * 1.6, dz / d * 1.6, dt); return;
      }
    }
    // caminhada no grafo
    const A = this.nodes[p.from], B = this.nodes[p.to];
    if (p.state === 'wait') {
      if (lightFor(p.cross!, ctx.time) === 'red' && ((ctx.time % 18) + 18) % 18 % 9 < 6.5) p.state = 'walk'; else { p.speed = 0; return; }
    }
    const dx = B.x - p.x, dz = B.z - p.z; const d = Math.hypot(dx, dz);
    const spd = p.cross ? p.baseSpeed * 1.25 : p.baseSpeed; p.speed = spd;
    if (d <= spd * dt) {
      p.x = B.x; p.z = B.z; const prev = p.from; p.from = p.to; this.pickNext(p, prev);
      if (p.cross && lightFor(p.cross, ctx.time) !== 'red') p.state = 'wait';
      else if (!p.cross && this.rng.chance(0.12)) { p.state = 'idle'; p.timer = this.rng.range(1.5, 5); }
      return;
    }
    p.x += dx / d * spd * dt; p.z += dz / d * spd * dt; p.yaw = Math.atan2(-dx, -dz);
    p.y = p.cross && Math.min(Math.hypot(p.x - A.x, p.z - A.z), d) > PED_INSET + 0.2 ? 0 : SIDEWALK_H;
    p.phase += dt * spd * 4.2;
  }
  private recycle(p: Ped, ctx: PedCtx): boolean {
    const v = ctx.viewer, R = ctx.recycle!;
    for (let t = 0; t < 8; t++) {
      const i = this.rng.int(0, this.nodes.length - 1); const n = this.nodes[i]; const dx = n.x - v.x, dz = n.z - v.z; const d = Math.hypot(dx, dz);
      if (d < 22 || d > R * 0.85) continue;
      if (v.fx !== undefined && d < R * 0.6 && (dx * v.fx + dz * (v.fz ?? 0)) / d > 0.2) continue; // não surge na frente
      p.x = n.x; p.z = n.z; p.y = SIDEWALK_H; p.from = i; this.pickNext(p, -1); p.state = 'walk'; return true;
    }
    return false;
  }
  private pickNext(p: Ped, prev: number): void {
    const links = this.nodes[p.from].links; const opts = links.filter((l) => l.to !== prev);
    const l = (opts.length ? this.rng.pick(opts) : links[0]); p.to = l.to; p.cross = l.cross;
  }
  private moveFree(p: Ped, vx: number, vz: number, dt: number): void {
    const pos = { x: p.x, y: p.y, z: p.z }; const vel = { x: vx, y: p.vy - 17 * dt, z: vz };
    const g = this.world.moveCapsule(pos, vel, dt, 0.3, 1.7, 0.42, true);
    p.vy = g ? 0 : vel.y; p.x = pos.x; p.y = pos.y; p.z = pos.z;
    if (this.clamp) { const c = this.clamp; p.x = Math.max(c.x0, Math.min(c.x1, p.x)); p.z = Math.max(c.z0, Math.min(c.z1, p.z)); } else { const B = this.net.bounds - 3; p.x = Math.max(-B, Math.min(B, p.x)); p.z = Math.max(-B, Math.min(B, p.z)); }
    p.speed = Math.hypot(vel.x, vel.z); if (p.speed > 0.1) p.yaw = Math.atan2(-vel.x, -vel.z); p.phase += dt * p.speed * 3.4;
  }
  private snapBack(p: Ped): void { p.state = 'return'; p.timer = 0; }
  nearestNode(x: number, z: number): number { let b = 0, bd = Infinity; this.nodes.forEach((n, i) => { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; b = i; } }); return b; }
}
