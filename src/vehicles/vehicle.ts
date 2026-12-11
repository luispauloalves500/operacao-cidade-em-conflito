/** Física arcade "com peso" da viatura (modelo bicicleta): aceleração com curva, freio, ré, freio de mão com
 *  deriva, direção que endurece com a velocidade, colisão por 3 círculos contra caixas e obstáculos dinâmicos,
 *  detecção de travamento e recuperação para a rua. Puro (sem Three.js). */
import type { CollisionWorld, Circle } from '../world/collision';

export interface DriveInput { throttle: number; brake: number; steer: number; handbrake: boolean; }
export const CAR = {
  maxSpeed: 27, reverseMax: 7, accel: 8.5, brake: 16, roll: 0.9, drag: 0.0016, engineBrake: 1.6,
  wheelBase: 2.55, maxSteer: 0.62, steerRate: 3.2, grip: 10, handbrakeGrip: 1.6,
  circleR: 0.92, circleOff: 1.15, height: 1.5, restitution: 0.25,
};
export interface Impact { speed: number; nx: number; nz: number; tag: string; }

export class Vehicle {
  x: number; z: number; y = 0; yaw: number;
  vx = 0; vz = 0; steer = 0; yawRate = 0;
  roll = 0; pitch = 0; private prevFwd = 0;
  stuckTime = 0; damage = 0; lastImpact: Impact | null = null; skid = 0; tag = 'viatura';
  constructor(x: number, z: number, yaw: number) { this.x = x; this.z = z; this.yaw = yaw; }
  get fwdX(): number { return -Math.sin(this.yaw); } get fwdZ(): number { return -Math.cos(this.yaw); }
  get rightX(): number { return Math.cos(this.yaw); } get rightZ(): number { return -Math.sin(this.yaw); }
  get forwardSpeed(): number { return this.vx * this.fwdX + this.vz * this.fwdZ; }
  get speed(): number { return Math.hypot(this.vx, this.vz); }
  get kmh(): number { return this.speed * 3.6; }
  /** Centros dos círculos de colisão (traseira, meio, frente). */
  circles(): Circle[] { const o = CAR.circleOff; return [-o, 0, o].map((k) => ({ x: this.x + this.fwdX * k, z: this.z + this.fwdZ * k, r: CAR.circleR, h: CAR.height, tag: this.tag })); }

  update(dt: number, inp: DriveInput, world: CollisionWorld, obstacles: Circle[] = []): void {
    let fwd = this.forwardSpeed; let lat = this.vx * this.rightX + this.vz * this.rightZ;
    // motor / freio / ré
    if (inp.throttle > 0 && fwd > -0.5) fwd += CAR.accel * inp.throttle * Math.max(0.15, 1 - fwd / CAR.maxSpeed) * dt;
    else if (inp.throttle > 0) fwd += CAR.brake * inp.throttle * dt; // acelerar enquanto anda de ré = freio
    if (inp.brake > 0) {
      if (fwd > 0.5) fwd = Math.max(0, fwd - CAR.brake * inp.brake * dt);
      else fwd = Math.max(-CAR.reverseMax, fwd - CAR.accel * 0.55 * inp.brake * dt);
    }
    if (inp.handbrake) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), 7 * dt);
    if (!inp.throttle && !inp.brake) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), (CAR.roll + CAR.engineBrake * Math.min(1, Math.abs(fwd) / 10)) * dt);
    fwd -= CAR.drag * fwd * Math.abs(fwd) * dt * 10;
    // direção: menos ângulo em alta velocidade (estabilidade)
    const target = inp.steer * CAR.maxSteer / (1 + Math.abs(fwd) / 16);
    this.steer += Math.max(-CAR.steerRate * dt, Math.min(CAR.steerRate * dt, target - this.steer));
    this.yawRate = -fwd * Math.tan(this.steer) / CAR.wheelBase;
    if (inp.handbrake && Math.abs(fwd) > 4) this.yawRate *= 1.35;
    const ofx = this.fwdX, ofz = this.fwdZ, orx = this.rightX, orz = this.rightZ;
    this.yaw += this.yawRate * dt;
    // aderência lateral (freio de mão = deriva)
    const grip = inp.handbrake ? CAR.handbrakeGrip : CAR.grip;
    lat -= lat * Math.min(1, grip * dt);
    this.skid = Math.min(1, Math.abs(lat) / 4 + (inp.handbrake && Math.abs(fwd) > 5 ? 0.5 : 0));
    // velocidade fica no referencial antigo; a aderência a alinha ao novo rumo no próximo passo (gera deriva)
    this.vx = ofx * fwd + orx * lat; this.vz = ofz * fwd + orz * lat;
    // inclinações visuais (peso)
    const acc = (fwd - this.prevFwd) / Math.max(dt, 1e-4); this.prevFwd = fwd;
    this.pitch += (Math.max(-0.06, Math.min(0.06, acc * 0.006)) - this.pitch) * Math.min(1, dt * 6);
    this.roll += (Math.max(-0.07, Math.min(0.07, this.yawRate * fwd * 0.004)) - this.roll) * Math.min(1, dt * 6);
    // integração com sub-passos + colisão
    const steps = Math.max(1, Math.ceil((this.speed * dt) / 0.4)); const h = dt / steps; this.lastImpact = null;
    for (let s = 0; s < steps; s++) { this.x += this.vx * h; this.z += this.vz * h; this.collide(world, obstacles); }
    this.y += (world.groundAt(this.x, this.z, 0.8, 0.5) - this.y) * Math.min(1, dt * 12);
    const pushing = (inp.throttle > 0.3 || inp.brake > 0.3) && this.speed < 0.6;
    this.stuckTime = pushing ? this.stuckTime + dt : Math.max(0, this.stuckTime - dt * 2);
  }
  private collide(world: CollisionWorld, obstacles: Circle[]): void {
    for (const c of this.circles()) {
      for (const b of world.query(c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r)) {
        if (b.maxY < 0.5 || b.tag === 'calcada') continue; // meio-fio não bloqueia (sobe na calçada)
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
    this.x += nx * pen; this.z += nz * pen;
    const vn = this.vx * nx + this.vz * nz;
    if (vn < 0) {
      this.vx -= (1 + CAR.restitution) * vn * nx; this.vz -= (1 + CAR.restitution) * vn * nz;
      const sp = -vn; if (sp > 2) this.damage = Math.min(100, this.damage + sp * 0.8);
      if (!this.lastImpact || sp > this.lastImpact.speed) this.lastImpact = { speed: sp, nx, nz, tag };
      this.vx *= 0.92; this.vz *= 0.92;
    }
  }
  /** Recupera a viatura (travada/presa): coloca no eixo da rua mais próxima, alinhada ao sentido da via. */
  recover(p: { x: number; z: number; yaw: number }): void {
    this.x = p.x; this.z = p.z; this.yaw = p.yaw; this.vx = this.vz = 0; this.steer = 0; this.stuckTime = 0; this.roll = this.pitch = 0;
  }
}
