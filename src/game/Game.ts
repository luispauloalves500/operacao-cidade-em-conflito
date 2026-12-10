/** Orquestra renderização, mundo, jogador, combate, UI e benchmark (CP01 — Fundação). */
import * as THREE from 'three';
import { Input } from '../core/input';
import { EventBus } from '../core/events';
import { PRESETS, saveSettings, type Settings, type GraphicsPreset } from '../core/settings';
import { FrameStats } from '../perf/stats';
import { generateLayout, type Layout } from '../world/layout';
import { makeCityTextures, type CityTextures } from '../world/textures';
import { District } from '../world/district';
import { makeSky, makeEnvironment, makeBackdrop, SUN_DIR } from '../world/sky';
import { PlayerController } from '../player/controller';
import { WEAPONS, WeaponState, recoilKick } from '../combat/weapons';
import { ViewModel } from '../combat/viewmodel';
import { Effects } from '../combat/effects';
import { TargetRange } from '../combat/targets';
import { Sfx } from '../audio/sfx';
import { Menu } from '../ui/menu';
import { Hud } from '../ui/hud';

type State = 'loading' | 'menu' | 'playing' | 'paused' | 'bench';
const FOG_COLOR = new THREE.Color(0xb4c2cf);
const yieldFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export interface BenchResult { seconds: number; frames: number; medianMs: number; p95Ms: number; avgFps: number; drawCallsAvg: number; drawCallsMax: number; trianglesAvg: number; trianglesMax: number; preset: string; resolution: string; gpu: string; }

export class Game {
  state: State = 'loading';
  readonly events = new EventBus();
  readonly input = new Input();
  readonly sfx = new Sfx();
  readonly stats = new FrameStats(600);
  private dynStats = new FrameStats(90);
  renderer!: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1500);
  layout!: Layout; tex!: CityTextures; district!: District; backdrop!: ReturnType<typeof makeBackdrop>;
  sky!: THREE.Mesh; sun!: THREE.DirectionalLight; hemi!: THREE.HemisphereLight;
  player!: PlayerController; weapons: WeaponState[] = []; wi = 0;
  vm!: ViewModel; fx!: Effects; range!: TargetRange;
  menu: Menu; hud: Hud;
  private frustum = new THREE.Frustum(); private projView = new THREE.Matrix4();
  private aim = 0; private aimToggled = false; private recoil = { pitch: 0, yaw: 0 };
  private lastStepPhase = 0; private now = 0; private last = 0; private dynScale = 1; private dynTimer = 0;
  private shadowKey = ''; private shadowTimer = 0;
  private hitIds = new Set<number>(); private shotsFired = 0; private shotsHit = 0; private rangeStart = 0; private rangeDone = false;
  private bench: { t: number; dur: number; path: THREE.Vector3[]; dc: number[]; tri: number[]; done?: (r: BenchResult) => void } | null = null;
  lastBench: BenchResult | null = null;
  frameInfo = { calls: 0, triangles: 0, frameMs: 0 };
  frameCount = 0;
  private flyT = 0; private lockWanted = false; private gpu = 'desconhecida';
  private antialias: boolean;

  constructor(private container: HTMLElement, public settings: Settings) {
    this.antialias = this.preset.antialias;
    this.menu = new Menu(settings, {
      play: () => this.startPlay(), benchmark: () => this.startBenchmark(), resume: () => this.resume(), quit: () => this.toMenu(),
      restart: () => { this.resetRange(); this.resume(); }, settingsChanged: (s) => this.onSettings(s), uiSound: () => { this.sfx.ensure(); this.sfx.ui(); },
    });
    this.hud = new Hud();
  }
  get preset(): GraphicsPreset { return PRESETS[this.settings.preset]; }
  get weapon(): WeaponState { return this.weapons[this.wi]; }

  private createRenderer(): void {
    const r = new THREE.WebGLRenderer({ antialias: this.antialias, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    r.info.autoReset = false; r.autoClear = false;
    this.container.appendChild(r.domElement); this.renderer = r;
    r.domElement.addEventListener('click', () => { if (this.state === 'playing' && !document.pointerLockElement) this.lock(); });
    const gl = r.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'indisponível';
  }

  async init(progress: (p: number, msg: string) => void): Promise<void> {
    const t0 = performance.now();
    this.createRenderer();
    progress(0.1, 'Gerando texturas procedurais'); await yieldFrame();
    this.tex = makeCityTextures(this.preset.anisotropy, true);
    progress(0.3, 'Traçando ruas da Vila Esperança'); await yieldFrame();
    this.layout = generateLayout(1408);
    progress(0.45, 'Erguendo quarteirões'); await yieldFrame();
    this.district = new District(this.layout, this.tex, this.preset);
    this.scene.add(this.district.group);
    progress(0.6, 'Morro do Cruzeiro e céu'); await yieldFrame();
    this.backdrop = makeBackdrop(PRESETS.ultra.backdropHouses, this.layout.bounds); this.scene.add(this.backdrop.group);
    this.sky = makeSky(); this.scene.add(this.sky);
    this.scene.environment = makeEnvironment(this.renderer);
    this.scene.fog = new THREE.Fog(FOG_COLOR, 100, 200);
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x6b5a48, 0.85); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffe0b0, 2.7); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun, this.sun.target);
    progress(0.72, 'Equipamento da UOE'); await yieldFrame();
    this.weapons = WEAPONS.map((d) => new WeaponState(d));
    this.vm = new ViewModel(this.tex.flash); this.vm.scene.environment = this.scene.environment;
    this.fx = new Effects(this.tex.hole); this.scene.add(this.fx.group);
    this.range = new TargetRange(this.layout.targets, this.district.collision); this.scene.add(this.range.group);
    const sp = this.layout.spawn; this.player = new PlayerController(this.district.collision, sp.x, sp.z, sp.rot);
    this.hud.bakeMap(this.layout);
    progress(0.85, 'Compilando shaders'); await yieldFrame();
    this.applyPreset(true); this.resize();
    this.camera.position.set(0, 30, 60); this.camera.lookAt(0, 0, 0); this.camera.updateMatrixWorld();
    this.district.updateCulling(this.camera, this.frustum, true);
    await this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.compile(this.vm.scene, this.vm.camera);
    progress(1, 'Pronto'); await yieldFrame();
    addEventListener('resize', () => this.resize());
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && this.state === 'playing' && this.lockWanted) { this.lockWanted = false; this.pause(); }
    });
    this.state = 'menu'; this.menu.setReady(); this.menu.show('main');
    (window as unknown as Record<string, unknown>).__occReadyMs = performance.now() - t0;
    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private lock(): void {
    this.lockWanted = true;
    const el = this.renderer.domElement as HTMLCanvasElement & { requestPointerLock(o?: unknown): Promise<void> | void };
    try { const p = el.requestPointerLock({ unadjustedMovement: true }); if (p && 'catch' in p) p.catch(() => { try { el.requestPointerLock(); } catch { /* sem pointer lock */ } }); } catch { /* sem pointer lock */ }
  }
  private startPlay(): void {
    this.sfx.ensure(); this.sfx.setVolume(this.settings.volume);
    this.state = 'playing'; this.menu.show('none'); this.hud.show(true);
    if (!this.rangeStart) this.resetRange();
    this.lock();
  }
  private resume(): void { this.state = 'playing'; this.menu.show('none'); this.hud.show(true); this.lock(); this.skipMenuInput = true; }
  private pause(): void { if (this.state !== 'playing') return; this.state = 'paused'; this.menu.show('pause'); this.skipMenuInput = true; if (document.pointerLockElement) { this.lockWanted = false; document.exitPointerLock(); } }
  private toMenu(): void { this.state = 'menu'; this.hud.show(false); this.menu.show('main'); }
  private skipMenuInput = false;
  resetRange(): void {
    this.range.reset(); this.fx.clear(); this.hitIds.clear(); this.shotsFired = 0; this.shotsHit = 0; this.rangeDone = false; this.rangeStart = this.now || 1;
    this.weapons.forEach((w) => { w.mag = w.def.magSize; w.reserve = w.def.reserve; w.phase = 'ready'; });
    const sp = this.layout.spawn; Object.assign(this.player.pos, { x: sp.x, y: 0, z: sp.z }); this.player.yaw = sp.rot; this.player.pitch = 0;
    this.player.vel = { x: 0, y: 0, z: 0 };
  }
  private onSettings(s: Settings): void {
    saveSettings(s); this.sfx.setVolume(s.volume);
    if (PRESETS[s.preset].antialias !== this.antialias) this.recreateRenderer();
    this.applyPreset(false); this.resize();
  }
  private recreateRenderer(): void {
    this.antialias = this.preset.antialias;
    this.renderer.setAnimationLoop(null);
    const old = this.renderer; old.domElement.remove(); old.dispose(); old.forceContextLoss();
    this.createRenderer();
    this.scene.environment = makeEnvironment(this.renderer); this.vm.scene.environment = this.scene.environment;
    this.renderer.setAnimationLoop(() => this.frame());
  }
  applyPreset(first: boolean): void {
    const p = this.preset; const r = this.renderer;
    const shadows = p.shadows > 0;
    if (r.shadowMap.enabled !== shadows || first) {
      r.shadowMap.enabled = shadows; this.sun.castShadow = shadows;
      this.district.materials.forEach((m) => (m.needsUpdate = true)); this.range.group.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material; if (m) m.needsUpdate = true; });
    }
    if (shadows) {
      const sh = this.sun.shadow; if (sh.mapSize.x !== p.shadows) { sh.mapSize.set(p.shadows, p.shadows); sh.map?.dispose(); sh.map = null as unknown as THREE.WebGLRenderTarget; }
      const c = sh.camera; c.left = -p.shadowRange; c.right = p.shadowRange; c.top = p.shadowRange; c.bottom = -p.shadowRange; c.near = 1; c.far = 400; c.updateProjectionMatrix();
    }
    this.shadowKey = '';
    for (const set of [this.tex.asphalt, this.tex.sidewalk, this.tex.plaster, this.tex.brick, this.tex.shop, this.tex.roof]) {
      for (const t of [set.map, set.normalMap, set.roughnessMap]) if (t && t.anisotropy !== p.anisotropy) { t.anisotropy = Math.min(p.anisotropy, r.capabilities.getMaxAnisotropy()); t.needsUpdate = true; }
    }
    (this.scene.fog as THREE.Fog).near = p.viewDistance * 0.6; (this.scene.fog as THREE.Fog).far = p.viewDistance * 1.1;
    const houses = this.backdrop.group.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
    if (houses) houses.count = Math.min(p.backdropHouses, houses.instanceMatrix.count);
    this.district.applyPreset(p);
    this.dynScale = 1;
  }
  resize(): void {
    const w = innerWidth, h = innerHeight; const p = this.preset;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, p.maxDpr) * p.pixelRatio * this.dynScale);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.vm.aspect(w / h);
  }
  private hFovToV(h: number): number { return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(h) / 2) / this.camera.aspect)); }

  private frame(): void {
    const t = performance.now(); const rawMs = t - this.last; this.last = t;
    const dt = Math.min(0.05, rawMs / 1000); this.now += dt * 1000;
    this.input.poll();
    if (this.input.pressed('perf')) { this.settings.showPerf = !this.settings.showPerf; saveSettings(this.settings); this.menu.refreshValues(); }
    if (this.state === 'playing') this.updatePlay(dt);
    else if (this.state === 'bench') this.updateBench(dt);
    else if (this.state === 'menu') this.updateFlyover(dt);
    if (this.menu.open) { if (this.skipMenuInput) this.skipMenuInput = false; else this.menu.update(this.input); }
    this.render();
    if (this.state !== 'loading') { this.stats.push(rawMs); this.dynStats.push(rawMs); }
    this.updateDynamicRes(dt);
    this.input.endFrame(); this.frameCount++;
  }

  private updatePlay(dt: number): void {
    const inp = this.input, s = this.settings, pl = this.player;
    if (inp.pressed('pause')) { this.pause(); return; }
    // olhar
    const sens = s.sensitivity * (1 - this.aim * 0.35);
    const inv = s.invertY ? -1 : 1;
    pl.look(inp.mouseDX * 0.0022 * sens, inp.mouseDY * 0.0022 * sens * inv);
    const [lx, ly] = inp.padLook; const curve = (v: number) => Math.sign(v) * v * v;
    pl.look(curve(lx) * 2.8 * sens * dt, curve(ly) * 2.0 * sens * dt * inv);
    // mira
    const aimHeld = inp.held('aim');
    if (s.aimToggle) { if (inp.pressed('aim')) this.aimToggled = !this.aimToggled; } else this.aimToggled = aimHeld;
    const wantsAim = this.aimToggled && !pl.sprinting && this.weapon.phase !== 'reloading' && !this.vm.switching;
    this.aim += ((wantsAim ? 1 : 0) - this.aim) * Math.min(1, dt * 14);
    // movimento
    const [mx, my] = inp.move();
    pl.update(dt, { x: mx, y: my, sprint: inp.held('sprint'), crouch: inp.held('crouch'), jump: inp.pressed('jump'), aim: this.aim > 0.5 });
    if (pl.landKick > 0.05 && pl.grounded && this.lastLand !== pl.landKick) { this.lastLand = pl.landKick; this.sfx.land(); }
    if (pl.grounded && pl.horizontalSpeed > 0.5) { const ph = Math.floor(pl.bobPhase / Math.PI); if (ph !== this.lastStepPhase) { this.lastStepPhase = ph; this.sfx.step(pl.sprinting); } }
    // armas
    const w = this.weapon;
    if (w.update(this.now, dt)) this.events.emit('reload', { weapon: w.def.id });
    if (inp.keyPressed('Digit1')) this.switchWeapon(0); else if (inp.keyPressed('Digit2')) this.switchWeapon(1);
    else if (inp.pressed('switch') && !inp.keyPressed('Digit1') && !inp.keyPressed('Digit2')) this.switchWeapon((this.wi + 1) % this.weapons.length);
    if (inp.wheel) this.switchWeapon((this.wi + (inp.wheel > 0 ? 1 : this.weapons.length - 1)) % this.weapons.length);
    if (inp.pressed('reload') && w.startReload(this.now)) this.sfx.reload(w.mag === 0);
    if (!this.vm.switching && !pl.sprinting) {
      const r = w.trigger(this.now, inp.held('fire'));
      if (r === 'fired') this.fire();
      else if (r === 'empty') { this.sfx.dry(); if (w.startReload(this.now)) this.sfx.reload(true); }
    } else w.trigger(this.now, false);
    // recuperação do recuo
    const rec = w.def.recoilRecover * dt;
    const dp = Math.min(Math.max(0, this.recoil.pitch), rec); this.recoil.pitch -= dp;
    pl.pitch -= dp * 0.6; // a mira volta ~60% do recuo sozinha (recuo legível, controlável)
    this.updateCamera(dt);
    this.range.update(dt, this.now); this.fx.update(dt);
    const speedN = Math.min(1, pl.horizontalSpeed / 7);
    this.vm.update(dt, { aim: this.aim, reload: w.reloadProgress(this.now), bob: pl.bobPhase, move: pl.grounded ? speedN : 0, sprint: pl.sprinting ? 1 : 0, crouch: pl.crouching ? 1 : 0,
      lookX: (inp.mouseDX * 0.002 + lx * 0.05), lookY: (inp.mouseDY * 0.002 + ly * 0.05), land: pl.landKick, headBob: s.headBob });
    // objetivo
    const total = this.range.targets.length;
    if (!this.rangeDone && this.hitIds.size >= total) {
      this.rangeDone = true; const secs = ((this.now - this.rangeStart) / 1000).toFixed(1); const acc = this.shotsFired ? Math.round((this.shotsHit / this.shotsFired) * 100) : 0;
      this.hud.toast(`ESTANDE CONCLUÍDO<br><small>${secs} s · precisão ${acc}%</small>`, 4);
    }
    const objective = this.rangeDone ? 'Explore a Vila Esperança. Esc abre o menu de pausa.' : `Acerte as ${total} placas do estande da UOE (${this.hitIds.size}/${total})`;
    const status = w.phase === 'reloading' ? 'RECARREGANDO' : w.mag === 0 ? (w.reserve ? 'SEM MUNIÇÃO — R' : 'SEM MUNIÇÃO') : w.mag <= w.def.magSize * 0.25 ? 'POUCA MUNIÇÃO' : '';
    const spreadPx = (w.spread(this.aim, speedN) / THREE.MathUtils.degToRad(this.camera.fov)) * innerHeight;
    this.hud.update(dt, { objective, mag: w.mag, reserve: w.reserve, weapon: w.def.name, status, spreadPx, aim: this.aim, x: pl.pos.x, z: pl.pos.z, yaw: pl.yaw, perf: this.settings.showPerf ? this.perfText() : null, locked: !!document.pointerLockElement || this.input.lastDevice === 'pad', playing: true });
  }
  private lastLand = 0;
  private switchWeapon(i: number): void { if (i === this.wi || this.vm.switching) return; this.weapon.cancelReload(); this.wi = i; this.vm.switchTo(i); }

  private _dir = new THREE.Vector3(); private _o = new THREE.Vector3(); private _p = new THREE.Vector3(); private _n = new THREE.Vector3(); private _muzzle = new THREE.Vector3();
  /** Dispara: dispersão em cone, raycast na colisão, impacto/alvo, recuo legível e efeitos. */
  fire(): void {
    const w = this.weapon, pl = this.player; this.shotsFired++;
    const kick = recoilKick(w.def, w.shotsFired, this.aim);
    const spread = w.spread(this.aim, Math.min(1, pl.horizontalSpeed / 7));
    this.camera.getWorldDirection(this._dir);
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
    const right = new THREE.Vector3().crossVectors(this._dir, this.camera.up).normalize(); const up = new THREE.Vector3().crossVectors(right, this._dir).normalize();
    this._dir.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
    this._o.copy(this.camera.position);
    const hit = this.district.collision.raycast(this._o, this._dir, w.def.range, (b) => b.tag !== 'limite' && !(b.tag === 'target' && this.range.byBox(b)?.down));
    // posição aproximada do cano em coordenadas de mundo
    this._muzzle.copy(this.camera.position).addScaledVector(this._dir, 0.6).addScaledVector(right, 0.14 * (1 - this.aim)).addScaledVector(up, -0.1 * (1 - this.aim) - 0.03);
    let hitTarget = false;
    if (hit) {
      this._p.copy(this._o).addScaledVector(this._dir, hit.t); this._n.set(hit.nx, hit.ny, hit.nz);
      const tg = this.range.byBox(hit.box);
      if (tg) { hitTarget = true; this.range.hit(tg, this.now); this.hitIds.add(tg.box.id); this.shotsHit++; this.sfx.ding(); this.hud.hitmarker(); this.fx.impact(this._p, this._n, true); this.events.emit('targetDown', { id: tg.box.id, total: this.range.targets.length, down: this.range.downCount }); }
      else { this.fx.impact(this._p, this._n, hit.box?.tag === 'carro' || hit.box?.tag === 'poste'); this.sfx.thud(); }
      if (w.def.auto) this.fx.tracer(this._muzzle, this._p);
    }
    this.events.emit('shot', { weapon: w.def.id, hit: hitTarget });
    this.sfx.shot(w.def.id); this.vm.fire(w.def.category === 'pistola' ? 1 : 0.7); this.fx.muzzle(this._muzzle);
    pl.pitch = Math.min(1.5, pl.pitch + kick.pitch); pl.yaw -= kick.yaw; this.recoil.pitch += kick.pitch;
  }

  private updateCamera(dt: number): void {
    const pl = this.player, s = this.settings; const cam = this.camera;
    const bobAmt = (s.headBob ? 1 : 0.25) * (pl.grounded ? Math.min(1, pl.horizontalSpeed / 7) : 0) * (1 - this.aim * 0.8);
    const bobY = Math.sin(pl.bobPhase * 2) * 0.035 * bobAmt, bobX = Math.cos(pl.bobPhase) * 0.025 * bobAmt;
    cam.position.set(pl.pos.x, pl.pos.y + pl.eye + bobY - pl.landKick, pl.pos.z);
    cam.rotation.set(0, 0, 0, 'YXZ'); cam.rotation.y = pl.yaw; cam.rotation.x = pl.pitch; cam.rotation.z = bobX * 0.15 * (s.headBob ? 1 : 0);
    cam.translateX(bobX);
    const fov = this.hFovToV(s.fov) * (1 - this.aim * (1 - this.weapon.def.adsFov)) * (pl.sprinting ? 1.04 : 1);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    void dt;
  }

  private updateFlyover(dt: number): void {
    this.flyT += dt * 0.025; const r = 70, cam = this.camera;
    cam.position.set(Math.cos(this.flyT) * r, 26 + Math.sin(this.flyT * 2) * 4, Math.sin(this.flyT) * r);
    cam.lookAt(Math.cos(this.flyT + 0.9) * 20, 4, Math.sin(this.flyT + 0.9) * 20);
    const f = this.hFovToV(80); if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); }
  }

  /** Benchmark: percurso fixo de câmera pelas ruas, mede frame time, draw calls e triângulos. */
  startBenchmark(seconds = 20): Promise<BenchResult> {
    const L = this.layout; const xs = L.roads.filter((r) => r.axis === 'z').map((r) => (r.x0 + r.x1) / 2); const zs = L.roads.filter((r) => r.axis === 'x').map((r) => (r.z0 + r.z1) / 2);
    const y = 1.65; const P = (x: number, z: number) => new THREE.Vector3(x, y, z);
    const path = [P(xs[1], zs[2]), P(xs[1], zs[1]), P(xs[2], zs[1]), P(xs[2], zs[0]), P(xs[0], zs[0]), P(xs[0], zs[2]), P(xs[3], zs[2]), P(xs[3], zs[1]), P(xs[1], zs[1])];
    this.menu.show('none'); this.hud.show(false); this.state = 'bench'; this.stats.reset();
    return new Promise((res) => { this.bench = { t: 0, dur: seconds, path, dc: [], tri: [], done: res }; });
  }
  private updateBench(dt: number): void {
    const b = this.bench!; b.t += dt; const u = Math.min(1, b.t / b.dur) * (b.path.length - 1);
    const i = Math.min(b.path.length - 2, Math.floor(u)), f = u - i;
    const p = b.path[i].clone().lerp(b.path[i + 1], f); const ahead = b.path[Math.min(b.path.length - 1, i + 1)];
    this.camera.position.copy(p); this.camera.lookAt(ahead.x + Math.sin(b.t * 0.7) * 6, 1.6 + Math.sin(b.t * 0.5) * 1.2, ahead.z);
    const fv = this.hFovToV(this.settings.fov); if (Math.abs(this.camera.fov - fv) > 0.01) { this.camera.fov = fv; this.camera.updateProjectionMatrix(); }
    if (b.t > 0.5) { b.dc.push(this.frameInfo.calls); b.tri.push(this.frameInfo.triangles); } else this.stats.reset();
    if (b.t >= b.dur) {
      const avg = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / Math.max(1, a.length));
      const r: BenchResult = { seconds: b.dur, frames: this.stats.count, medianMs: +this.stats.median().toFixed(2), p95Ms: +this.stats.p95().toFixed(2), avgFps: +(1000 / Math.max(0.001, this.stats.mean())).toFixed(1),
        drawCallsAvg: avg(b.dc), drawCallsMax: Math.max(...b.dc), trianglesAvg: avg(b.tri), trianglesMax: Math.max(...b.tri), preset: this.preset.label,
        resolution: `${this.renderer.domElement.width}×${this.renderer.domElement.height}`, gpu: this.gpu };
      this.lastBench = r; (window as unknown as Record<string, unknown>).__occBench = r;
      this.menu.benchResult = `Perfil: ${r.preset} · ${r.resolution}\nGPU: ${r.gpu}\nFrames: ${r.frames} em ${r.seconds} s\nFrame time: mediana ${r.medianMs} ms · p95 ${r.p95Ms} ms\nFPS médio: ${r.avgFps}\nDraw calls: média ${r.drawCallsAvg} · máx ${r.drawCallsMax}\nTriângulos: média ${r.trianglesAvg.toLocaleString('pt-BR')} · máx ${r.trianglesMax.toLocaleString('pt-BR')}\nMetas GDD (GTX 1050): mediana ≤ 33,3 ms · p95 ≤ 45 ms · ≤ 250 draw calls · ≤ 350 mil triângulos`;
      this.bench = null; this.state = 'menu'; this.menu.show('bench'); b.done?.(r);
    }
  }

  private updateShadows(focus: THREE.Vector3): void {
    if (!this.sun.castShadow) return;
    const p = this.preset; const texel = (2 * p.shadowRange) / p.shadows;
    const fx = Math.round(focus.x / (texel * 8)) * texel * 8, fz = Math.round(focus.z / (texel * 8)) * texel * 8;
    this.sun.target.position.set(fx, 0, fz); this.sun.position.set(fx, 0, fz).addScaledVector(SUN_DIR, 200);
    this.sun.target.updateMatrixWorld(); this.sun.updateMatrixWorld();
    const key = `${fx},${fz}`;
    this.shadowTimer -= 1;
    // cache do mapa de sombras: só re-renderiza quando o foco anda ou alvos estão animando
    const animating = this.range.targets.some((t) => Math.abs(t.plate.rotation.x - (t.down ? -Math.PI / 2 : 0)) > 0.01);
    if (key !== this.shadowKey || (animating && this.shadowTimer <= 0)) { this.shadowKey = key; this.renderer.shadowMap.needsUpdate = true; this.shadowTimer = 3; }
  }

  private render(): void {
    const r = this.renderer, cam = this.camera;
    cam.updateMatrixWorld();
    this.sky.position.copy(cam.position);
    this.projView.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.projView);
    this.district.updateCulling(cam, this.frustum);
    const focus = this._p.copy(cam.position); if (this.state === 'playing' || this.state === 'paused') { const d = new THREE.Vector3(); cam.getWorldDirection(d); focus.addScaledVector(d.setY(0).normalize(), this.preset.shadowRange * 0.45); }
    this.updateShadows(focus);
    r.info.reset(); r.clear();
    r.render(this.scene, cam);
    this.frameInfo.calls = r.info.render.calls; this.frameInfo.triangles = r.info.render.triangles;
    if (this.state === 'playing' || this.state === 'paused') { r.clearDepth(); r.render(this.vm.scene, this.vm.camera); }
  }

  private updateDynamicRes(dt: number): void {
    if (!this.preset.dynamicRes || this.state === 'bench' || this.state === 'loading') return;
    this.dynTimer += dt; if (this.dynTimer < 2 || this.dynStats.count < 60) return; this.dynTimer = 0;
    const m = this.dynStats.median(); let s = this.dynScale;
    if (m > 24) s = Math.max(0.6, s - 0.1); else if (m < 14 && s < 1) s = Math.min(1, s + 0.1);
    if (s !== this.dynScale) { this.dynScale = +s.toFixed(2); this.resize(); this.dynStats.reset(); }
  }
  /** Utilitário para testes automatizados: aponta a mira do jogador para um ponto. */
  lookAtPoint(x: number, y: number, z: number): void {
    const pl = this.player; const ex = pl.pos.x, ey = pl.pos.y + pl.eye, ez = pl.pos.z;
    const dx = x - ex, dy = y - ey, dz = z - ez; pl.yaw = Math.atan2(-dx, -dz); pl.pitch = Math.atan2(dy, Math.hypot(dx, dz)); this.recoil.pitch = 0;
  }
  get aimAmount(): number { return this.aim; }
  get rangeHits(): number { return this.hitIds.size; }
  perfText(): string {
    const p = this.player.pos;
    return `FPS ${(1000 / Math.max(1, this.stats.mean())).toFixed(0)}  ·  ${this.stats.median().toFixed(1)} ms (p95 ${this.stats.p95().toFixed(1)})\n` +
      `draw calls ${this.frameInfo.calls}  ·  tris ${(this.frameInfo.triangles / 1000).toFixed(0)}k\n` +
      `perfil ${this.preset.label}  ·  escala ${(this.dynScale * 100).toFixed(0)}%  ·  ${this.renderer.domElement.width}×${this.renderer.domElement.height}\n` +
      `geo ${this.renderer.info.memory.geometries}  tex ${this.renderer.info.memory.textures}  prog ${this.renderer.info.programs?.length ?? 0}\n` +
      `pos ${p.x.toFixed(1)} ${p.y.toFixed(2)} ${p.z.toFixed(1)}`;
  }
}
