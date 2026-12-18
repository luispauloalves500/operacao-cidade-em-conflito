/** v1.2.0: Replay tático de ocorrência — gravador em ring-buffer (~10 Hz, até 50 s) + reprodutor com
 *  linha do tempo, marcadores de eventos, velocidade (0.5×/1×/2×), câmera livre ou acompanhar e 0 draw calls extras. */
import * as THREE from 'three';
import type { Pose } from '../ai/tactical';
import type { PersonLike } from '../ai/pedView';
import type { Input } from '../core/input';
import { clampPhotoPose, stepPhotoPose, type PhotoAnchor, type PhotoPose } from './photoMode';

export const REPLAY = { hz: 10, maxSeconds: 50, maxFrames: 500, speeds: [0.5, 1, 2] as const };
export type ReplaySpeed = (typeof REPLAY.speeds)[number];
export type ReplayCamMode = 'free' | 'follow';
export type ReplayEventKind = 'shot' | 'kill' | 'surrender' | 'backup' | 'cuff' | 'explosion';

export interface ReplayActorSnap {
  id: number;
  kind: 'player' | 'officer' | 'suspect' | 'civilian';
  x: number; y: number; z: number; yaw: number;
  pose: Pose; active: boolean;
  look: { skin: number; shirt: number; pants: number; hair: number; height: number };
}
export interface ReplayCarSnap { kind: 'viatura' | 'enemy' | 'ally' | 'flee'; x: number; y: number; z: number; yaw: number; }
export interface ReplayFrame { t: number; actors: ReplayActorSnap[]; cars: ReplayCarSnap[]; }
export interface ReplayEvent { t: number; kind: ReplayEventKind; label: string; }

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/** Ring-buffer compacto de quadros + eventos com interpolação suave. Puro, testável. */
export class ReplayBuffer {
  frames: ReplayFrame[] = [];
  events: ReplayEvent[] = [];
  constructor(readonly maxFrames = REPLAY.maxFrames) {}

  clear(): void { this.frames = []; this.events = []; }
  get startT(): number { return this.frames.length ? this.frames[0].t : 0; }
  get endT(): number { return this.frames.length ? this.frames[this.frames.length - 1].t : 0; }
  get duration(): number { return Math.max(0, this.endT - this.startT); }

  push(f: ReplayFrame): void {
    this.frames.push(f);
    if (this.frames.length > this.maxFrames) this.frames.shift();
    const minT = this.startT;
    if (this.events.length && this.events[0].t < minT) {
      this.events = this.events.filter((e) => e.t >= minT);
    }
  }

  addEvent(e: ReplayEvent): void {
    this.events.push(e);
    if (this.events.length > 200) this.events.shift();
  }

  /** Amostra interpolada no tempo absoluto t (ou início/fim se fora do intervalo). */
  sample(t: number): ReplayFrame | null {
    const n = this.frames.length;
    if (!n) return null;
    if (n === 1 || t <= this.frames[0].t) return this.frames[0];
    if (t >= this.frames[n - 1].t) return this.frames[n - 1];
    // busca binária pelo intervalo [i, i+1]
    let lo = 0, hi = n - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.frames[mid].t <= t) lo = mid; else hi = mid - 1; }
    const a = this.frames[lo], b = this.frames[lo + 1];
    const span = Math.max(1e-5, b.t - a.t);
    const k = Math.max(0, Math.min(1, (t - a.t) / span));
    const bMap = new Map(b.actors.map((x) => [x.id, x]));
    const actors: ReplayActorSnap[] = a.actors.map((x) => {
      const y = bMap.get(x.id);
      if (!y) return x;
      return {
        ...x,
        x: lerp(x.x, y.x, k), y: lerp(x.y, y.y, k), z: lerp(x.z, y.z, k),
        yaw: lerpAngle(x.yaw, y.yaw, k),
        pose: k < 0.5 ? x.pose : y.pose,
        active: x.active || y.active,
      };
    });
    const cMap = new Map(b.cars.map((x) => [x.kind, x]));
    const cars: ReplayCarSnap[] = a.cars.map((x) => {
      const y = cMap.get(x.kind);
      if (!y) return x;
      return { ...x, x: lerp(x.x, y.x, k), y: lerp(x.y, y.y, k), z: lerp(x.z, y.z, k), yaw: lerpAngle(x.yaw, y.yaw, k) };
    });
    return { t, actors, cars };
  }
}

const EV_COLOR: Record<ReplayEventKind, string> = {
  shot: '#f5c542', kill: '#ff5a52', surrender: '#5cd68d', backup: '#4da3ff', cuff: '#c58cff', explosion: '#ff6b1a',
};
const PLAYER_LOOK = { skin: 0xc68642, shirt: 0x162844, pants: 0x121926, hair: 0x1a1410, height: 1.78 };

export class ReplayController {
  readonly buf = new ReplayBuffer();
  active = false;
  playing = true;
  speedIdx = 1; // 1×
  camMode: ReplayCamMode = 'free';
  cursor = 0; // tempo relativo (0..duration)
  pose: PhotoPose = { x: 0, y: 5, z: 0, yaw: 0, pitch: -0.35, fov: 62 };
  anchor: PhotoAnchor = { x: 0, y: 1.5, z: 0 };
  private acc = 0;
  private recTime = 0;
  private occRef: unknown = null;
  private onExitCb: (() => void) | null = null;
  private savedCam: { pos: THREE.Vector3; rot: THREE.Euler; fov: number } | null = null;
  private savedCars: { obj: THREE.Object3D; pos: THREE.Vector3; rot: THREE.Euler; vis: boolean }[] = [];
  private bar: HTMLDivElement | null = null;
  private rangeEl: HTMLInputElement | null = null;
  private ticksEl: HTMLDivElement | null = null;
  private playBtn: HTMLButtonElement | null = null;
  private spdBtn: HTMLButtonElement | null = null;
  private camBtn: HTMLButtonElement | null = null;
  private timeEl: HTMLSpanElement | null = null;
  private curSnap: ReplayFrame | null = null;

  constructor() {
    if (typeof document !== 'undefined') this.buildUi();
  }

  get speed(): ReplaySpeed { return REPLAY.speeds[this.speedIdx]; }
  get frames(): ReplayFrame[] { return this.buf.frames; }
  get events(): ReplayEvent[] { return this.buf.events; }
  get canReplay(): boolean { return this.buf.frames.length >= 2; }

  private buildUi(): void {
    const d = document.createElement('div');
    d.id = 'replay-bar';
    d.className = 'hidden';
    d.innerHTML = `<div class="rp-top"><span class="rp-badge">REPLAY TÁTICO</span><button id="rp-play" type="button">⏸ Pausar</button><button id="rp-spd" type="button">1×</button><button id="rp-cam" type="button">Câmera: Livre</button><span id="rp-time">00.0 / 00.0 s</span><button id="rp-exit" type="button">Sair (Esc)</button></div><div class="rp-track"><input id="rp-range" type="range" min="0" max="1" step="0.01" value="0" /><div id="rp-ticks"></div></div><div class="rp-hint">Espaço: play/pausa · V: alternar câmera · WASD + Q/E + Mouse: câmera livre · Esc: sair</div>`;
    document.body.appendChild(d);
    this.bar = d;
    this.rangeEl = d.querySelector('#rp-range');
    this.ticksEl = d.querySelector('#rp-ticks');
    this.playBtn = d.querySelector('#rp-play');
    this.spdBtn = d.querySelector('#rp-spd');
    this.camBtn = d.querySelector('#rp-cam');
    this.timeEl = d.querySelector('#rp-time');
    this.playBtn?.addEventListener('click', () => this.togglePlay());
    this.spdBtn?.addEventListener('click', () => this.cycleSpeed());
    this.camBtn?.addEventListener('click', () => this.toggleCam());
    d.querySelector('#rp-exit')?.addEventListener('click', () => this.exitCallback?.());
    this.rangeEl?.addEventListener('input', () => {
      const v = parseFloat(this.rangeEl!.value);
      if (isFinite(v)) this.scrub(v * this.buf.duration);
    });
  }
  private exitCallback: (() => void) | null = null;

  /** Registra evento tático no tempo atual da gravação. */
  mark(kind: ReplayEventKind, label: string): void {
    if (this.active || !this.occRef) return;
    this.buf.addEvent({ t: +this.recTime.toFixed(2), kind, label });
  }

  /** Grava um quadro (~10 Hz) enquanto houver ocorrência ativa. */
  record(
    dt: number,
    occRef: unknown,
    snap: () => { player: { x: number; y: number; z: number; yaw: number }; actors: ReplayActorSnap[]; cars: ReplayCarSnap[] },
  ): void {
    if (this.active) return;
    if (occRef !== this.occRef) {
      this.occRef = occRef;
      this.buf.clear();
      this.acc = 0;
      this.recTime = 0;
    }
    if (!occRef) return;
    this.recTime += dt;
    this.acc += dt;
    const step = 1 / REPLAY.hz;
    if (this.acc < step && this.buf.frames.length > 0) return;
    this.acc = Math.max(0, this.acc - step);
    const s = snap();
    const pActor: ReplayActorSnap = { id: 0, kind: 'player', x: s.player.x, y: s.player.y, z: s.player.z, yaw: s.player.yaw, pose: 'aim', active: true, look: PLAYER_LOOK };
    this.buf.push({ t: +this.recTime.toFixed(2), actors: [pActor, ...s.actors], cars: s.cars });
  }

  enter(
    cam: THREE.PerspectiveCamera,
    carObjs: Partial<Record<ReplayCarSnap['kind'], THREE.Object3D | null>>,
    onExit: () => void,
  ): boolean {
    if (!this.canReplay || this.active) return false;
    this.active = true;
    this.playing = true;
    this.speedIdx = 1;
    this.camMode = 'free';
    this.cursor = 0;
    this.onExitCb = onExit;
    this.exitCallback = () => this.exit(cam);
    this.savedCam = { pos: cam.position.clone(), rot: cam.rotation.clone(), fov: cam.fov };
    this.savedCars = [];
    for (const obj of Object.values(carObjs)) {
      if (obj) this.savedCars.push({ obj, pos: obj.position.clone(), rot: obj.rotation.clone(), vis: obj.visible });
    }
    const f0 = this.buf.frames[0];
    const p0 = f0.actors[0] ?? { x: cam.position.x, y: 1.5, z: cam.position.z, yaw: 0 };
    this.anchor = { x: p0.x, y: p0.y, z: p0.z };
    this.pose = clampPhotoPose({ x: p0.x + 10, y: p0.y + 7.5, z: p0.z + 10, yaw: Math.atan2(-10, -10), pitch: -0.45, fov: 62 }, this.anchor);
    if (typeof document !== 'undefined') {
      document.body.classList.add('replay-open');
      this.bar?.classList.remove('hidden');
      this.renderTicks();
    }
    this.syncUi();
    this.applyFrame(carObjs, cam);
    return true;
  }

  exit(cam: THREE.PerspectiveCamera): void {
    if (!this.active) return;
    this.active = false;
    this.curSnap = null;
    if (this.savedCam) {
      cam.position.copy(this.savedCam.pos);
      cam.rotation.copy(this.savedCam.rot);
      cam.fov = this.savedCam.fov;
      cam.updateProjectionMatrix();
      this.savedCam = null;
    }
    for (const c of this.savedCars) {
      c.obj.position.copy(c.pos);
      c.obj.rotation.copy(c.rot);
      c.obj.visible = c.vis;
    }
    this.savedCars = [];
    if (typeof document !== 'undefined') {
      document.body.classList.remove('replay-open');
      this.bar?.classList.add('hidden');
    }
    const cb = this.onExitCb;
    this.onExitCb = null;
    this.exitCallback = null;
    cb?.();
  }

  togglePlay(): void { this.playing = !this.playing; this.syncUi(); }
  cycleSpeed(): void { this.speedIdx = (this.speedIdx + 1) % REPLAY.speeds.length; this.syncUi(); }
  toggleCam(): void { this.camMode = this.camMode === 'free' ? 'follow' : 'free'; this.syncUi(); }
  scrub(relSec: number): void {
    this.cursor = Math.max(0, Math.min(this.buf.duration, relSec));
    this.syncUi();
  }

  update(
    dt: number,
    input: Input,
    cam: THREE.PerspectiveCamera,
    carObjs: Partial<Record<ReplayCarSnap['kind'], THREE.Object3D | null>>,
  ): void {
    if (!this.active) return;
    if (input.keyPressed('Escape')) { this.exit(cam); return; }
    if (input.keyPressed('Space')) this.togglePlay();
    if (input.keyPressed('KeyV')) this.toggleCam();
    if (this.playing && this.buf.duration > 0) {
      this.cursor += dt * this.speed;
      if (this.cursor >= this.buf.duration) this.cursor = 0; // loop suave
    }
    if (this.camMode === 'free') {
      const fwd = (input.down.has('KeyW') || input.down.has('ArrowUp') ? 1 : 0) - (input.down.has('KeyS') || input.down.has('ArrowDown') ? 1 : 0);
      const right = (input.down.has('KeyD') || input.down.has('ArrowRight') ? 1 : 0) - (input.down.has('KeyA') || input.down.has('ArrowLeft') ? 1 : 0);
      const up = (input.down.has('KeyE') ? 1 : 0) - (input.down.has('KeyQ') ? 1 : 0);
      const dyaw = -input.mouseDX * 0.0024 - input.padLook[0] * 1.9 * dt;
      const dpitch = -input.mouseDY * 0.0024 - input.padLook[1] * 1.5 * dt;
      const dfov = input.wheel * 4 + ((input.down.has('KeyX') ? 1 : 0) - (input.down.has('KeyZ') ? 1 : 0)) * 42 * dt;
      this.pose = stepPhotoPose(this.pose, this.anchor, { fwd, right, up, dyaw, dpitch, dfov, fast: input.held('sprint') }, dt);
    }
    this.applyFrame(carObjs, cam);
    this.syncUi();
  }

  private applyFrame(carObjs: Partial<Record<ReplayCarSnap['kind'], THREE.Object3D | null>>, cam: THREE.PerspectiveCamera): void {
    const snap = this.buf.sample(this.buf.startT + this.cursor);
    this.curSnap = snap;
    if (!snap) return;
    for (const c of snap.cars) {
      const obj = carObjs[c.kind];
      if (obj) { obj.visible = true; obj.position.set(c.x, c.y, c.z); obj.rotation.set(0, c.yaw, 0); }
    }
    const p = snap.actors[0];
    if (p) this.anchor = { x: p.x, y: p.y, z: p.z };
    if (this.camMode === 'follow' && p) {
      const bx = p.x + Math.sin(p.yaw) * 6.5, bz = p.z + Math.cos(p.yaw) * 6.5;
      cam.position.set(bx, p.y + 3.4, bz);
      cam.lookAt(p.x, p.y + 1.3, p.z);
    } else {
      cam.position.set(this.pose.x, this.pose.y, this.pose.z);
      cam.rotation.order = 'YXZ';
      cam.rotation.set(this.pose.pitch, this.pose.yaw, 0);
      if (Math.abs(cam.fov - this.pose.fov) > 1e-3) { cam.fov = this.pose.fov; cam.updateProjectionMatrix(); }
    }
  }

  /** Atores interpolados no formato PersonLike para reutilizar o PedView existente (0 draw calls extras). */
  replayPersons(): PersonLike[] | null {
    if (!this.active || !this.curSnap) return null;
    return this.curSnap.actors.filter((a) => a.active).map((a) => ({
      id: a.id, x: a.x, y: a.y, z: a.z, yaw: a.yaw, speed: 0, phase: 0,
      height: a.look.height, skin: a.look.skin, shirt: a.look.shirt, pants: a.look.pants, hair: a.look.hair,
      active: true, pose: a.pose,
    }));
  }

  private renderTicks(): void {
    if (!this.ticksEl) return;
    const dur = Math.max(0.01, this.buf.duration);
    this.ticksEl.innerHTML = this.buf.events.map((e) => {
      const pct = Math.max(0, Math.min(100, ((e.t - this.buf.startT) / dur) * 100));
      return `<span class="rp-tick" style="left:${pct.toFixed(1)}%;background:${EV_COLOR[e.kind]}" title="${e.label}"></span>`;
    }).join('');
  }

  private syncUi(): void {
    if (!this.bar) return;
    const dur = Math.max(0.01, this.buf.duration);
    if (this.rangeEl) this.rangeEl.value = (this.cursor / dur).toFixed(3);
    if (this.playBtn) this.playBtn.textContent = this.playing ? '⏸ Pausar' : '▶ Reproduzir';
    if (this.spdBtn) this.spdBtn.textContent = `${this.speed}×`;
    if (this.camBtn) this.camBtn.textContent = this.camMode === 'free' ? 'Câmera: Livre' : 'Câmera: Acompanhar';
    if (this.timeEl) this.timeEl.textContent = `${this.cursor.toFixed(1)} / ${this.buf.duration.toFixed(1)} s`;
  }
}
