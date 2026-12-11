/** Controlador FPS (GDD §04): andar, correr, agachar, saltar, degraus, mira. Lógica pura sobre CollisionWorld. */
import type { CollisionWorld, Vec3 } from '../world/collision';

export interface MoveIntent { x: number; y: number; sprint: boolean; crouch: boolean; jump: boolean; aim: boolean; }
export const TUNING = {
  walk: 4.3, sprint: 7.0, crouch: 2.1, aimMul: 0.62, accelGround: 60, accelAir: 9, friction: 11,
  jump: 5.0, gravity: 17, radius: 0.36, standH: 1.78, crouchH: 1.15, eyeStand: 1.64, eyeCrouch: 1.02, step: 0.42,
  staminaMax: 6, staminaRegen: 1.4, mantle: 0.45,
};

export class PlayerController {
  pos: Vec3; vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number; pitch = 0; grounded = true; crouching = false; sprinting = false;
  /** Peso do equipamento (CP03). */
  speedMul = 1;
  eye = TUNING.eyeStand; height = TUNING.standH; stamina = TUNING.staminaMax;
  bobPhase = 0; landKick = 0; private airTime = 0;
  constructor(private world: CollisionWorld, x: number, z: number, yaw = 0) { this.pos = { x, y: 0, z }; this.yaw = yaw; }

  look(dx: number, dy: number): void {
    this.yaw -= dx; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy));
  }
  update(dt: number, m: MoveIntent): void {
    const T = TUNING;
    // agachar (não levanta se houver teto)
    if (m.crouch) this.crouching = true;
    else if (this.crouching) {
      const blocked = this.world.query(this.pos.x - T.radius, this.pos.z - T.radius, this.pos.x + T.radius, this.pos.z + T.radius)
        .some((b) => b.minY > this.pos.y + T.crouchH - 0.01 && b.minY < this.pos.y + T.standH && this.pos.x > b.minX - T.radius && this.pos.x < b.maxX + T.radius && this.pos.z > b.minZ - T.radius && this.pos.z < b.maxZ + T.radius);
      if (!blocked) this.crouching = false;
    }
    const mag = Math.hypot(m.x, m.y);
    const wantsSprint = m.sprint && m.y > 0.3 && !this.crouching && !m.aim && this.stamina > 0.2;
    this.sprinting = wantsSprint && this.grounded ? true : this.sprinting && wantsSprint;
    this.stamina = this.sprinting ? Math.max(0, this.stamina - dt) : Math.min(T.staminaMax, this.stamina + T.staminaRegen * dt);
    let speed = this.crouching ? T.crouch : this.sprinting ? T.sprint : T.walk;
    if (m.aim) speed *= T.aimMul;
    speed *= this.speedMul;
    // direção desejada no mundo (yaw 0 olha para -Z)
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const fx = -s, fz = -c, rx = c, rz = -s;
    let wx = (rx * m.x + fx * m.y), wz = (rz * m.x + fz * m.y);
    if (mag > 1) { wx /= mag; wz /= mag; }
    const tx = wx * speed, tz = wz * speed;
    const acc = this.grounded ? T.accelGround : T.accelAir;
    const dx = tx - this.vel.x, dz = tz - this.vel.z; const dl = Math.hypot(dx, dz);
    const maxStep = acc * dt;
    if (dl > maxStep) { this.vel.x += (dx / dl) * maxStep; this.vel.z += (dz / dl) * maxStep; } else { this.vel.x = tx; this.vel.z = tz; }
    if (this.grounded && mag < 0.01) { const f = Math.max(0, 1 - T.friction * dt); this.vel.x *= f; this.vel.z *= f; }
    if (m.jump && this.grounded && !this.crouching) { this.vel.y = T.jump; this.grounded = false; }
    this.vel.y -= T.gravity * dt;
    const fallSpeed = -this.vel.y;
    this.height = this.crouching ? T.crouchH : T.standH;
    const was = this.grounded;
    // assistência de escalada: perto do ápice do salto, sobe obstáculos baixos (até ~1,15 m) — "saltar obstáculos autorizados"
    const air = !this.grounded && this.vel.y < 1.5 ? T.mantle : 0.02;
    this.grounded = this.world.moveCapsule(this.pos, this.vel, dt, T.radius, this.height, T.step, this.grounded, air);
    if (!this.grounded) this.airTime += dt;
    if (this.grounded && !was && this.airTime > 0.15) this.landKick = Math.min(0.12, fallSpeed * 0.012);
    if (this.grounded) this.airTime = 0;
    // olho suaviza transição de agachar
    const targetEye = this.crouching ? T.eyeCrouch : T.eyeStand;
    this.eye += (targetEye - this.eye) * Math.min(1, dt * 12);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded) this.bobPhase += hs * dt * 1.9;
    this.landKick = Math.max(0, this.landKick - dt * 0.5);
  }
  get horizontalSpeed(): number { return Math.hypot(this.vel.x, this.vel.z); }
}
