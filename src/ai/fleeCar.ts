/** Veículo em fuga (perseguição, CP04 → v1.1.0): IA de direção dinâmica sobre a malha de ruas usando a mesma física da viatura.
 *  Nos cruzamentos avalia todas as saídas disponíveis contra o vetor de perseguição do jogador, liga seta, reduz na curva,
 *  fura sinal e recupera dando ré quando trava. Para quando a "integridade" zera (batidas/PIT) ou fica encurralado. Puro (sem Three.js). */
import { Vehicle, type DriveInput } from '../vehicles/vehicle';
import type { CollisionWorld, Circle } from '../world/collision';
import type { RoadNet } from '../world/roadnet';
import type { Rng } from '../util/rng';

export type FleeState = 'parked' | 'flee' | 'stopped';
export type FleeEvent = { type: 'hit'; dmg: number; pit: boolean; speed: number } | { type: 'stopped'; reason: 'dano' | 'cercado' } | { type: 'start' };
export const FLEE = { cruise: 18.5, corner: 8.5, hp: 100, pitMul: 4.2, rearMul: 1.6, wallMul: 1.3, boxedTime: 3, maxHit: 45 };

/** v1.1.0: avalia todas as saídas de um cruzamento contra o vetor de perseguição (evita o perseguidor, prefere fugir perpendicular/longe). Puro. */
export function chooseFleeExit(
  net: RoadNet,
  from: [number, number],
  prev: [number, number] | null,
  pursuer: { x: number; z: number; vx?: number; vz?: number },
  rng: Rng,
  inDir?: { x: number; z: number },
): { node: [number, number]; turn: -1 | 0 | 1; score: number } {
  const [i, j] = from;
  const cx = net.v[i].c, cz = net.h[j].c;
  const opts: [number, number][] = [];
  for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const a = i + di, b = j + dj;
    if (a < 0 || b < 0 || a >= net.v.length || b >= net.h.length) continue;
    if (prev && prev[0] === a && prev[1] === b) continue;
    opts.push([a, b]);
  }
  if (!opts.length && prev) return { node: prev, turn: 0, score: 0 };
  // vetor "para longe do perseguidor" (considerando também a velocidade dele, se houver)
  const px = pursuer.x + (pursuer.vx ?? 0) * 1.2, pz = pursuer.z + (pursuer.vz ?? 0) * 1.2;
  const awX = cx - px, awZ = cz - pz; const awL = Math.hypot(awX, awZ) || 1;
  const inX = prev ? cx - net.v[prev[0]].c : (inDir?.x ?? 0), inZ = prev ? cz - net.h[prev[1]].c : (inDir?.z ?? 0);
  const inL = Math.hypot(inX, inZ) || 1; const hasIn = Math.hypot(inX, inZ) > 0.1;
  let best = opts[0], bestTurn: -1 | 0 | 1 = 0, bs = -Infinity;
  for (const o of opts) {
    const ox = net.v[o[0]].c, oz = net.h[o[1]].c;
    const dx = ox - cx, dz = oz - cz; const dL = Math.hypot(dx, dz) || 1;
    const alignAway = (dx / dL) * (awX / awL) + (dz / dL) * (awZ / awL); // -1 = ir de encontro ao perseguidor, +1 = afastar
    const distGain = Math.hypot(ox - px, oz - pz);
    let turn: -1 | 0 | 1 = 0;
    if (hasIn) {
      const cross = (inX / inL) * (dz / dL) - (inZ / inL) * (dx / dL);
      turn = Math.abs(cross) < 0.25 ? 0 : cross > 0 ? 1 : -1;
    }
    // bônus tático para virar em cruzamentos quando o perseguidor vem logo atrás (quebra linha de visão)
    const evasiveTurn = turn !== 0 && Math.hypot(cx - px, cz - pz) < 55 ? 18 : 0;
    const score = distGain + alignAway * 45 + evasiveTurn + rng.next() * 14;
    if (score > bs) { bs = score; best = o; bestTurn = turn; }
  }
  return { node: best, turn: bestTurn, score: bs };
}

export class FleeCar {
  readonly v: Vehicle; state: FleeState = 'parked'; hp = FLEE.hp; hits = 0; pits = 0; boxedT = 0; distance = 0;
  /** v1.1.0: telemetria de fuga dinâmica pela malha */
  turnSignal: -1 | 0 | 1 = 0; turns = 0; braking = false;
  private cur: [number, number]; private prev: [number, number] | null = null; private next: [number, number] | null = null;
  private plannedTurn: -1 | 0 | 1 = 0;
  private revT = 0; private stuckT = 0; private hitCd = 0;
  constructor(readonly net: RoadNet, x: number, z: number, yaw: number, private rng: Rng) {
    this.v = new Vehicle(x, z, yaw); this.v.tag = 'fugitivo';
    this.cur = this.aheadNode();
  }
  pos(i: number, j: number): { x: number; z: number } { return { x: this.net.v[i].c, z: this.net.h[j].c }; }
  /** Cruzamento à frente do carro na direção atual. */
  private aheadNode(): [number, number] {
    const v = this.v; let best: [number, number] = [0, 0], bd = Infinity;
    for (let i = 0; i < this.net.v.length; i++) for (let j = 0; j < this.net.h.length; j++) {
      const p = this.pos(i, j); const dx = p.x - v.x, dz = p.z - v.z; const ahead = dx * v.fwdX + dz * v.fwdZ; const lat = Math.abs(dx * v.rightX + dz * v.rightZ);
      if (ahead < 4 || lat > 6) continue; if (ahead < bd) { bd = ahead; best = [i, j]; }
    }
    if (bd === Infinity) { let d0 = Infinity; for (let i = 0; i < this.net.v.length; i++) for (let j = 0; j < this.net.h.length; j++) { const p = this.pos(i, j); const d = Math.hypot(p.x - v.x, p.z - v.z); if (d < d0) { d0 = d; best = [i, j]; } } }
    return best;
  }
  start(): FleeEvent[] { if (this.state !== 'parked') return []; this.state = 'flee'; return [{ type: 'start' }]; }
  update(dt: number, world: CollisionWorld, obstacles: Circle[], pursuer: { x: number; z: number; vx?: number; vz?: number }): FleeEvent[] {
    const ev: FleeEvent[] = []; const v = this.v; this.hitCd -= dt; this.braking = false;
    let inp: DriveInput = { throttle: 0, brake: this.state === 'flee' ? 0 : 1, steer: 0, handbrake: this.state === 'stopped' };
    if (this.state === 'flee') {
      const t = this.pos(this.cur[0], this.cur[1]); const d = Math.hypot(t.x - v.x, t.z - v.z);
      if (!this.next && d < 28) {
        const ch = chooseFleeExit(this.net, this.cur, this.prev, pursuer, this.rng, { x: v.fwdX, z: v.fwdZ });
        this.next = ch.node; this.plannedTurn = ch.turn;
      }
      this.turnSignal = this.next && d < 26 ? this.plannedTurn : 0;
      if (d < 6 && this.next) {
        if (this.plannedTurn !== 0) this.turns++;
        this.prev = this.cur; this.cur = this.next; this.next = null; this.plannedTurn = 0; this.turnSignal = 0;
      }
      const tt = this.pos(this.cur[0], this.cur[1]);
      // desvia de carros parados/lentos à frente (ultrapassa pelo lado livre)
      let ax = tt.x, az = tt.z, slow = false;
      // "cenoura" no eixo da rua (prev → cur) 10 m à frente: mantém o carro no centro depois das curvas
      if (this.prev) {
        const A = this.pos(this.prev[0], this.prev[1]); const sx = tt.x - A.x, sz = tt.z - A.z; const L = Math.hypot(sx, sz) || 1;
        const pr = ((v.x - A.x) * sx + (v.z - A.z) * sz) / L; const k = Math.min(L, pr + 10); if (k < L - 0.5) { ax = A.x + (sx / L) * k; az = A.z + (sz / L) * k; }
      }
      for (const c of obstacles) {
        if (c.tag === 'viatura') continue; const dx = c.x - v.x, dz = c.z - v.z; const ah = dx * v.fwdX + dz * v.fwdZ; if (ah < 2 || ah > 16) continue;
        const lat = dx * v.rightX + dz * v.rightZ; if (Math.abs(lat) > 2.2) continue;
        const sgn = lat >= 0 ? -1 : 1; ax = c.x + v.rightX * sgn * 2.8 + v.fwdX * 2; az = c.z + v.rightZ * sgn * 2.8 + v.fwdZ * 2; slow = ah < 8; break;
      }
      let des = Math.atan2(-(ax - v.x), -(az - v.z)) - v.yaw; while (des > Math.PI) des -= Math.PI * 2; while (des < -Math.PI) des += Math.PI * 2;
      // curva à frente → reduz com frenagem progressiva
      const turn = this.plannedTurn !== 0;
      const target = (turn && d < 26) || Math.abs(des) > 0.55 ? FLEE.corner : slow ? 11 : FLEE.cruise; const sp = v.forwardSpeed;
      const brk = sp > target + 2.2 ? 0.85 : 0; this.braking = brk > 0;
      inp = { throttle: sp < target ? 1 : 0, brake: brk, steer: Math.max(-1, Math.min(1, -des * 2.6)), handbrake: false };
      // travado: dá ré girando ao contrário e reavalia cruzamento à frente
      if (Math.abs(sp) < 1.2) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt);
      if (this.stuckT > 1.4 && this.revT <= 0) { this.revT = 1.1; this.stuckT = 0; }
      if (this.revT > 0) {
        this.revT -= dt; inp = { throttle: 0, brake: 1, steer: des > 0 ? 1 : -1, handbrake: false };
        if (this.revT <= 0) { this.cur = this.aheadNode(); this.next = null; this.plannedTurn = 0; }
      }
      // encurralado pela viatura (parado, viatura colada)
      const dp = Math.hypot(pursuer.x - v.x, pursuer.z - v.z);
      if (v.speed < 2 && dp < 7) this.boxedT += dt; else this.boxedT = Math.max(0, this.boxedT - dt * 0.5);
      if (this.boxedT > FLEE.boxedTime) { this.state = 'stopped'; this.turnSignal = 0; ev.push({ type: 'stopped', reason: 'cercado' }); }
    } else { this.turnSignal = 0; }
    const x0 = v.x, z0 = v.z;
    v.update(dt, inp, world, obstacles); this.distance += Math.hypot(v.x - x0, v.z - z0);
    const imp = v.lastImpact;
    if (imp && imp.speed > 6 && imp.tag !== 'viatura' && this.hitCd <= 0 && this.state === 'flee') { this.hitCd = 0.35; this.damage(imp.speed * FLEE.wallMul, false, imp.speed, ev); }
    return ev;
  }
  private damage(dmg: number, pit: boolean, speed: number, ev: FleeEvent[]): void {
    this.hits++; this.hp -= dmg; ev.push({ type: 'hit', dmg, pit, speed });
    if (this.hp <= 0 && this.state === 'flee') { this.hp = 0; this.state = 'stopped'; this.turnSignal = 0; ev.push({ type: 'stopped', reason: 'dano' }); }
  }
  /** Batida da viatura (detectada do lado da viatura). n = direção do fugitivo para a viatura. Lateral traseira = PIT. */
  rammed(nx: number, nz: number, speed: number): FleeEvent[] {
    const ev: FleeEvent[] = []; const v = this.v; if (this.state === 'stopped' || this.hitCd > 0 || speed < 2) return ev;
    if (this.state === 'parked') ev.push(...this.start());
    this.hitCd = 0.35;
    const along = nx * v.fwdX + nz * v.fwdZ, sideS = nx * v.rightX + nz * v.rightZ;
    const pit = Math.abs(sideS) > 0.5 && along < 0.4;
    if (pit) { this.pits++; this.yawKick(sideS > 0 ? 1 : -1, speed); this.revT = 0; }
    v.vx -= nx * speed * 0.45; v.vz -= nz * speed * 0.45; // empurrão
    this.damage(Math.min(FLEE.maxHit, speed * (pit ? FLEE.pitMul : FLEE.rearMul)), pit, speed, ev);
    return ev;
  }
  private yawKick(sign: number, speed: number): void { this.v.yaw += sign * Math.min(0.9, speed * 0.06); this.v.vx *= 0.75; this.v.vz *= 0.75; }
  circles(): Circle[] { return this.v.circles(); }
}
