/** v1.1.0: Modo Foto (tecla P ou menu de pausa) — congela a simulação, oculta todo o HUD
 *  e libera câmera livre (WASD + Q/E + mouse + roda/Z/X para FOV) limitada ao redor do jogador. */
import * as THREE from 'three';
import type { Input } from '../core/input';

export const PHOTO = { maxDist: 45, minY: 0.4, maxUp: 30, minFov: 28, maxFov: 95, speed: 10, fastMul: 2.2, fovSpeed: 42 };

export interface PhotoPose { x: number; y: number; z: number; yaw: number; pitch: number; fov: number; }
export interface PhotoAnchor { x: number; y: number; z: number; }

/** Clampa posição, pitch e FOV da câmera livre ao redor do ponto de ancoragem (jogador). Puro. */
export function clampPhotoPose(p: PhotoPose, anchor: PhotoAnchor): PhotoPose {
  let dx = p.x - anchor.x, dz = p.z - anchor.z;
  const r = Math.hypot(dx, dz);
  if (r > PHOTO.maxDist) { const s = PHOTO.maxDist / r; dx *= s; dz *= s; }
  const minY = Math.max(PHOTO.minY, anchor.y - 0.5);
  const maxY = anchor.y + PHOTO.maxUp;
  return {
    x: anchor.x + dx,
    y: Math.max(minY, Math.min(maxY, p.y)),
    z: anchor.z + dz,
    yaw: p.yaw,
    pitch: Math.max(-1.45, Math.min(1.45, p.pitch)),
    fov: Math.max(PHOTO.minFov, Math.min(PHOTO.maxFov, p.fov)),
  };
}

/** Aplica um passo de movimento/rotação/zoom à pose da câmera livre. Puro. */
export function stepPhotoPose(
  p: PhotoPose,
  anchor: PhotoAnchor,
  in_: { fwd: number; right: number; up: number; dyaw: number; dpitch: number; dfov: number; fast?: boolean },
  dt: number,
): PhotoPose {
  const yaw = p.yaw + in_.dyaw;
  const pitch = p.pitch + in_.dpitch;
  const sp = PHOTO.speed * (in_.fast ? PHOTO.fastMul : 1) * dt;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const next: PhotoPose = {
    x: p.x + (fx * in_.fwd + rx * in_.right) * sp,
    y: p.y + in_.up * sp,
    z: p.z + (fz * in_.fwd + rz * in_.right) * sp,
    yaw,
    pitch,
    fov: p.fov + in_.dfov,
  };
  return clampPhotoPose(next, anchor);
}

export class PhotoMode {
  active = false;
  hints = true;
  pose: PhotoPose = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, fov: 60 };
  anchor: PhotoAnchor = { x: 0, y: 0, z: 0 };
  private saved: { pos: THREE.Vector3; rot: THREE.Euler; fov: number } | null = null;
  private bar: HTMLDivElement | null = null;

  constructor(private onExit?: () => void) {
    if (typeof document !== 'undefined') {
      const d = document.createElement('div');
      d.id = 'photo-bar';
      d.className = 'hidden';
      d.innerHTML = '<b>MODO FOTO</b> · WASD mover · Q/E altura · Mouse girar · Roda/Z/X zoom · H ocultar dicas · P/Esc voltar';
      document.body.appendChild(d);
      this.bar = d;
    }
  }

  enter(cam: THREE.PerspectiveCamera, anchor: PhotoAnchor): void {
    if (this.active) return;
    this.active = true;
    this.hints = true;
    this.anchor = { x: anchor.x, y: anchor.y, z: anchor.z };
    this.saved = { pos: cam.position.clone(), rot: cam.rotation.clone(), fov: cam.fov };
    const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ');
    this.pose = clampPhotoPose({ x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw: e.y, pitch: e.x, fov: cam.fov }, this.anchor);
    if (typeof document !== 'undefined') {
      document.body.classList.add('photo-open');
      this.bar?.classList.remove('hidden');
    }
    this.apply(cam);
  }

  exit(cam: THREE.PerspectiveCamera): void {
    if (!this.active) return;
    this.active = false;
    if (this.saved) {
      cam.position.copy(this.saved.pos);
      cam.rotation.copy(this.saved.rot);
      cam.fov = this.saved.fov;
      cam.updateProjectionMatrix();
      this.saved = null;
    }
    if (typeof document !== 'undefined') {
      document.body.classList.remove('photo-open');
      this.bar?.classList.add('hidden');
    }
    this.onExit?.();
  }

  toggleHints(): void {
    this.hints = !this.hints;
    this.bar?.classList.toggle('hidden', !this.hints || !this.active);
  }

  update(dt: number, input: Input, cam: THREE.PerspectiveCamera): void {
    if (!this.active) return;
    if (input.pressed('photo') || input.keyPressed('Escape')) { this.exit(cam); return; }
    if (input.keyPressed('KeyH')) this.toggleHints();
    const fwd = (input.down.has('KeyW') || input.down.has('ArrowUp') ? 1 : 0) - (input.down.has('KeyS') || input.down.has('ArrowDown') ? 1 : 0);
    const right = (input.down.has('KeyD') || input.down.has('ArrowRight') ? 1 : 0) - (input.down.has('KeyA') || input.down.has('ArrowLeft') ? 1 : 0);
    const up = (input.down.has('KeyE') ? 1 : 0) - (input.down.has('KeyQ') ? 1 : 0);
    const dyaw = -input.mouseDX * 0.0024 - input.padLook[0] * 1.9 * dt;
    const dpitch = -input.mouseDY * 0.0024 - input.padLook[1] * 1.5 * dt;
    const keyZoom = ((input.down.has('KeyX') ? 1 : 0) - (input.down.has('KeyZ') ? 1 : 0)) * PHOTO.fovSpeed * dt;
    const dfov = input.wheel * 4 + keyZoom;
    this.pose = stepPhotoPose(this.pose, this.anchor, { fwd, right, up, dyaw, dpitch, dfov, fast: input.held('sprint') }, dt);
    this.apply(cam);
  }

  /** Reposiciona a câmera diretamente (útil para testes/capturas). */
  setPose(p: Partial<PhotoPose>, cam: THREE.PerspectiveCamera): void {
    this.pose = clampPhotoPose({ ...this.pose, ...p }, this.anchor);
    this.apply(cam);
  }

  private apply(cam: THREE.PerspectiveCamera): void {
    cam.position.set(this.pose.x, this.pose.y, this.pose.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.set(this.pose.pitch, this.pose.yaw, 0);
    if (Math.abs(cam.fov - this.pose.fov) > 1e-3) { cam.fov = this.pose.fov; cam.updateProjectionMatrix(); }
  }
}
