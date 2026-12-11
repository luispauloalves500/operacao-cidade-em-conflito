/** Física arcade "com peso" da viatura (modelo bicicleta): aceleração com curva, freio, ré, freio de mão com
 *  deriva, direção que endurece com a velocidade, colisão por 3 círculos contra caixas e obstáculos dinâmicos,
 *  detecção de travamento e recuperação para a rua. Puro (sem Three.js). */
import type { CollisionWorld, Circle } from '../world/collision';

export interface DriveInput { throttle: number; brake: number; steer: number; handbrake: boolean; }
export const CAR = {
  maxSpeed: 27, reverseMax: 7, accel: 8.5, brake: 16, roll: 0.9, drag: 0.0016, engineBrake: 1.6,
  wheelBase: 2.55, maxSteer: 0.62, steerRate: 3.2, grip: 10, handbrakeGrip: 1.6,
  circleR: 0.92, circleOff: 1.15, height: 1.5, restitution: 0.25,
  /** Multiplicadores de dano (tiro / batida) e velocidade máxima quando avariado (dano 100). */
  bulletMul: 0.6, crashMul: 1, limpSpeed: 4.5,
};
export type CarSpec = typeof CAR;
/** CP05: blindado da UOE (fictício) — pesado, lento, grande, quase imune a tiros de fuzil leve. */
export const BLINDADO: CarSpec = {
  ...CAR, maxSpeed: 19, reverseMax: 5, accel: 6.2, brake: 12, roll: 1.1, engineBrake: 2.2, wheelBase: 3.5, maxSteer: 0.55, steerRate: 2.4, grip: 12, handbrakeGrip: 3,
  circleR: 1.25, circleOff: 1.75, height: 2.6, restitution: 0.08, bulletMul: 0.12, crashMul: 0.25, limpSpeed: 3.5,
};
export interface Impact { speed: number; nx: number; nz: number; tag: string; }

export class Vehicle {
  x: number; z: number; y = 0; yaw: number;
  vx = 0; vz = 0; steer = 0; yawRate = 0;
  roll = 0; pitch = 0; private prevFwd = 0;
  stuckTime = 0; damage = 0; lastImpact: Impact | null = null; readonly touched = new Set<string>(); skid = 0; tag = 'viatura';
  /** Inclinação do terreno (rampa) sob o veículo, em rad (positivo = subindo à frente). */
  slope = 0;
  constructor(x: number, z: number, yaw: number, readonly spec: CarSpec = CAR) { this.x = x; this.z = z; this.yaw = yaw; }
  /** Avariado: dano máximo, anda devagar ("mancando"). */
  get disabled(): boolean { return this.damage >= 100; }
  /** Tiro na lataria: dano escalado pela blindagem. */
  hitBullet(dmg: number): void { this.damage = Math.min(100, this.damage + dmg * this.spec.bulletMul); }
  get fwdX(): number { return -Math.sin(this.yaw); } get fwdZ(): number { return -Math.cos(this.yaw); }
  get rightX(): number { return Math.cos(this.yaw); } get rightZ(): number { return -Math.sin(this.yaw); }
  get forwardSpeed(): number { return this.vx * this.fwdX + this.vz * this.fwdZ; }
  get speed(): number { return Math.hypot(this.vx, this.vz); }
  get kmh(): number { return this.speed * 3.6; }
  /** Centros dos círculos de colisão (traseira, meio, frente). */
  circles(): Circle[] { const S = this.spec; const o = S.circleOff; return [-o, 0, o].map((k) => ({ x: this.x + this.fwdX * k, z: this.z + this.fwdZ * k, r: S.circleR, h: S.height, tag: this.tag })); }

  update(dt: number, inp: DriveInput, world: CollisionWorld, obstacles: Circle[] = []): void {
    const S = this.spec; const maxV = this.disabled ? Math.min(S.maxSpeed, S.limpSpeed) : S.maxSpeed;
    let fwd = this.forwardSpeed; let lat = this.vx * this.rightX + this.vz * this.rightZ;
    // motor / freio / ré
    if (inp.throttle > 0 && fwd > -0.5) fwd += S.accel * inp.throttle * Math.max(0.15, 1 - fwd / maxV) * dt;
    else if (inp.throttle > 0) fwd += S.brake * inp.throttle * dt; // acelerar enquanto anda de ré = freio
    if (inp.brake > 0) {
      if (fwd > 0.5) fwd = Math.max(0, fwd - S.brake * inp.brake * dt);
      else fwd = Math.max(-S.reverseMax, fwd - S.accel * 0.55 * inp.brake * dt);
    }
    if (inp.handbrake) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), 7 * dt);
    if (!inp.throttle && !inp.brake) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), (S.roll + S.engineBrake * Math.min(1, Math.abs(fwd) / 10)) * dt);
    fwd -= S.drag * fwd * Math.abs(fwd) * dt * 10;
    if (fwd > maxV) fwd = Math.max(maxV, fwd - 6 * dt);
    fwd -= 9.8 * Math.sin(this.slope) * 0.35 * dt; // rampa: perde velocidade subindo
    // direção: menos ângulo em alta velocidade (estabilidade)
    const target = inp.steer * S.maxSteer / (1 + Math.abs(fwd) / 16);
    this.steer += Math.max(-S.steerRate * dt, Math.min(S.steerRate * dt, target - this.steer));
    this.yawRate = -fwd * Math.tan(this.steer) / S.wheelBase;
    if (inp.handbrake && Math.abs(fwd) > 4) this.yawRate *= 1.35;
    const ofx = this.fwdX, ofz = this.fwdZ, orx = this.rightX, orz = this.rightZ;
    this.yaw += this.yawRate * dt;
    // aderência lateral (freio de mão = deriva)
    const grip = inp.handbrake ? S.handbrakeGrip : S.grip;
    lat -= lat * Math.min(1, grip * dt);
    this.skid = Math.min(1, Math.abs(lat) / 4 + (inp.handbrake && Math.abs(fwd) > 5 ? 0.5 : 0));
    // velocidade fica no referencial antigo; a aderência a alinha ao novo rumo no próximo passo (gera deriva)
    this.vx = ofx * fwd + orx * lat; this.vz = ofz * fwd + orz * lat;
    // inclinações visuais (peso)
    const acc = (fwd - this.prevFwd) / Math.max(dt, 1e-4); this.prevFwd = fwd;
    this.pitch += (Math.max(-0.06, Math.min(0.06, acc * 0.006)) - this.pitch) * Math.min(1, dt * 6);
    this.roll += (Math.max(-0.07, Math.min(0.07, this.yawRate * fwd * 0.004)) - this.roll) * Math.min(1, dt * 6);
    // integração com sub-passos + colisão
    const steps = Math.max(1, Math.ceil((this.speed * dt) / 0.4)); const h = dt / steps; this.lastImpact = null; this.touched.clear();
    for (let s = 0; s < steps; s++) { this.x += this.vx * h; this.z += this.vz * h; this.collide(world, obstacles); }
    // chão relativo à altura atual (rampas da estrada do morro); inclinação pela diferença frente/trás
    const top = this.y + 0.55; const g0 = world.groundAt(this.x, this.z, 0.8, top);
    const o = S.circleOff; const gF = world.groundAt(this.x + this.fwdX * o, this.z + this.fwdZ * o, 0.5, top), gB = world.groundAt(this.x - this.fwdX * o, this.z - this.fwdZ * o, 0.5, top);
    this.slope += (Math.atan2(gF - gB, 2 * o) - this.slope) * Math.min(1, dt * 8);
    const gy = Math.max(g0, (gF + gB) / 2);
    this.y += (gy - this.y) * Math.min(1, dt * 12);
    const pushing = (inp.throttle > 0.3 || inp.brake > 0.3) && this.speed < 0.6;
    this.stuckTime = pushing ? this.stuckTime + dt : Math.max(0, this.stuckTime - dt * 2);
  }
  private collide(world: CollisionWorld, obstacles: Circle[]): void {
    const low = this.y + 0.5, high = this.y + this.spec.height;
    for (const c of this.circles()) {
      for (const b of world.query(c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r)) {
        if (b.maxY < low || b.minY > high || b.tag === 'calcada') continue; // meio-fio não bloqueia (sobe na calçada)
        const px = Math.min(Math.max(c.x, b.minX), b.maxX), pz = Math.min(Math.max(c.z, b.minZ), b.maxZ);
        let dx = c.x - px, dz = c.z - pz; let d = Math.hypot(dx, dz);
        if (d >= c.r) continue;
        if (d < 1e-6) { dx = c.x - (b.minX + b.maxX) / 2; dz = c.z - (b.minZ + b.maxZ) / 2; d = Math.hypot(dx, dz) || 1; }
        this.push(dx / d, dz / d, c.r - d, b.tag);
      }
      for (const o of obstacles) {
        let dx = c.x - o.x, dz = c.z - o.z; const d = Math.hypot(dx, dz), m = c.r + o.r;
        if (d >= m || d < 1e-6) continue; dx /= d; dz /= d; this.push(dx, dz, m - d, o.tag || 'obstaculo');
      }
    }
  }
  private push(nx: number, nz: number, pen: number, tag: string): void {
    const S = this.spec;
    this.x += nx * pen; this.z += nz * pen; this.touched.add(tag);
    const vn = this.vx * nx + this.vz * nz;
    if (vn < 0) {
      this.vx -= (1 + S.restitution) * vn * nx; this.vz -= (1 + S.restitution) * vn * nz;
      const sp = -vn; if (sp > 2) this.damage = Math.min(100, this.damage + sp * 0.8 * S.crashMul);
      if (!this.lastImpact || sp > this.lastImpact.speed) this.lastImpact = { speed: sp, nx, nz, tag };
      this.vx *= 0.92; this.vz *= 0.92;
    }
  }
  /** Recupera a viatura (travada/presa): coloca no eixo da rua mais próxima, alinhada ao sentido da via. */
  recover(p: { x: number; z: number; yaw: number; y?: number }): void {
    if (p.y !== undefined) this.y = p.y;
    this.x = p.x; this.z = p.z; this.yaw = p.yaw; this.vx = this.vz = 0; this.steer = 0; this.stuckTime = 0; this.roll = this.pitch = 0; this.slope = 0;
  }
}
