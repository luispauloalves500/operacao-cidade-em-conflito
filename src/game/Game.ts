/** Orquestra renderização, mundo, jogador, combate, viatura, trânsito, pedestres, GPS, UI e benchmark (CP02) + equipe/ocorrência (CP03). */
import { roadSegs, type RoadSeg } from './reinforce';
import * as THREE from 'three';
import { Input } from '../core/input';
import { EventBus } from '../core/events';
import { PRESETS, saveSettings, type Settings, type GraphicsPreset } from '../core/settings';
import { FrameStats } from '../perf/stats';
import { generateLayout, type Layout } from '../world/layout';
import { makeCityTextures, type CityTextures } from '../world/textures';
import { District, SHADOW_LAYER } from '../world/district';
import { MorroWorld } from '../world/morro';
import { generateMorro, type MorroLayout } from '../world/morroGen';
import { makeSky, makeEnvironment, makeBackdrop, SUN_DIR } from '../world/sky';
import { WorldLayer } from './worldLayer';
import { SectorStreamer } from '../world/sectors';
import { generatePorto, PORTO_PROM } from '../world/sectorGen';
import { generateAurora } from '../world/bairro';
import { Interiors } from '../world/interiors';
import { CampaignLayer } from './campaignLayer';
import { generateExpansion } from '../world/sectorGen';
import { PlayerController } from '../player/controller';
import { WeaponState, recoilKick, weaponById } from '../combat/weapons';
import { FirefightLayer } from './firefight';
import { BackupLayer } from './backup';
import { PhotoMode } from './photoMode';
import { ReplayController, type ReplayActorSnap, type ReplayCarSnap } from './replay';
import { adaptiveStatus, type AdaptiveStatus } from './adaptiveDifficulty';
import type { Listener2D } from '../audio/sirenSpatial';
import { SideMissionLayer } from './sideMissions';
import { pelletOffsets, pelletDamage, markerFor, damageAngle, crosshairGap, intensityParams } from '../combat/gunplay';
import { Tactical } from './tactical';
import { ViewModel } from '../combat/viewmodel';
import { Effects } from '../combat/effects';
import { TargetRange } from '../combat/targets';
import { Sfx } from '../audio/sfx';
import { Menu, type Row } from '../ui/menu';
import { CareerLayer } from './careerLayer';
import { Hud } from '../ui/hud';
import { buildRoadNet, buildRoadNetFrom, nearestRoadPoint, route, type RoadNet } from '../world/roadnet';
import { Vehicle, BLINDADO, CAR, type DriveInput } from '../vehicles/vehicle';
import { BlindadoView } from '../vehicles/blindado';
import { CarExplosionManager } from '../vehicles/carExplosion';
import { ViaturaView, TrafficView, SignalView, blobTexture } from '../vehicles/render';
import { Traffic, roadYaw } from '../ai/traffic';
import { Peds, buildPedGraph } from '../ai/peds';
import { PedView } from '../ai/pedView';
import { rayCircles, type Circle } from '../world/collision';

type State = 'loading' | 'menu' | 'playing' | 'paused' | 'bench' | 'freecam';
const FOG_COLOR = new THREE.Color(0xb4c2cf);
const yieldFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export interface BenchResult { seconds: number; frames: number; medianMs: number; p95Ms: number; avgFps: number; drawCallsAvg: number; drawCallsMax: number; trianglesAvg: number; trianglesMax: number; preset: string; resolution: string; gpu: string; }

/** v0.7.3: máximo de carros/pedestres do Setor Industrial (somados ao bairro na mesma malha instanciada: sem draw call extra). */
export const IND_MAX = { cars: 14, peds: 22 };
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
  layout!: Layout; tex!: CityTextures; district!: District; morroL!: MorroLayout; morro!: MorroWorld; backdrop!: ReturnType<typeof makeBackdrop>;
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
  /** CP06: carreira (save, loja, residência) e multiplicador de dispersão (treinamento). */
  career!: CareerLayer; /** CP09: confrontos armados */ firefight: FirefightLayer | null = null; /** CP10: missões secundárias regionais */ side: SideMissionLayer | null = null; /** v1.1.0: reforço policial aliado */ backup: BackupLayer | null = null; /** v1.1.0: Modo Foto */ photo!: PhotoMode; /** v1.2.0: Replay tático */ replay!: ReplayController; spreadMul = 1; world!: WorldLayer; sectors!: SectorStreamer; /** v0.7.3: Orla do Porto (setor a leste, mesmo streaming/LOD) */ porto!: SectorStreamer; interiors!: Interiors; /** CP08: campanha (capítulos, briefing, etapas, cenas, relatório) */ campaign!: CampaignLayer;
  private flyT = 0; private lockWanted = false; private gpu = 'desconhecida';
  private antialias: boolean;
  // CP02
  net!: RoadNet; /** v0.7.3: trânsito e pedestres do Setor Industrial (densidade pela hora) */ indTraffic: Traffic | null = null; indPeds: Peds | null = null; portoTraffic: Traffic | null = null; portoPeds: Peds | null = null; /** v0.7.5: Jardim Aurora (bairro afastado a oeste) */ auroraTraffic: Traffic | null = null; auroraPeds: Peds | null = null; aurora!: SectorStreamer; auroraLink: [number, number] = [0, 0]; vehicle!: Vehicle; viatura!: ViaturaView; traffic!: Traffic; trafficView!: TrafficView; signals!: SignalView; peds!: Peds; pedView!: PedView;
  // CP05: blindado UOE (operação especial) — `vehicle` é sempre o veículo em uso
  viaturaCar!: Vehicle; blindado!: Vehicle; blindadoView!: BlindadoView; seat: 'driver' | 'gunner' = 'driver'; private camY = NaN;
  mode: 'foot' | 'car' = 'foot'; camMode: 'cockpit' | 'chase' = 'cockpit'; siren = false; simTime = 0; stage = 0; conduct = 0;
  gpsRoute: [number, number][] | null = null; private routeT = 0; private routeFrom = { x: 1e9, z: 1e9 }; private beam!: THREE.Group;
  private chase = new THREE.Vector3(); private chaseInit = false; private freeLook = { yaw: 0, pitch: 0 }; private shake = 0;
  drive: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false }; private stuckHint = false; visibleActors = { cars: 0, peds: 0, tac: 0 };

  constructor(private container: HTMLElement, public settings: Settings) {
    this.antialias = this.preset.antialias;
    this.menu = new Menu(settings, {
      play: () => this.startPlay(), benchmark: () => this.startBenchmark(), resume: () => this.resume(), quit: () => this.toMenu(),
      restart: () => { this.resetRange(); this.resume(); }, restartOcc: () => this.restartOccurrence(), special: () => this.startSpecial(),
      playLabel: () => this.career.playLabel(), mainExtra: () => [{ id: 'campaign', label: 'Campanha — Linha de Ruptura (capítulos e missões)', confirm: () => this.openCampaign(true), disabled: () => !this.menu.ready }, { id: 'confronto', label: 'Confronto aberto — tiroteio rápido (ondas de reforços)', confirm: () => { this.sfx.ensure(); this.sfx.setVolume(this.settings.volume); this.firefight!.openMenu(); }, disabled: () => !this.menu.ready }, ...this.career.mainRows()], pauseExtra: () => this.pauseRows(), adaptiveInfo: () => { const a = this.adaptiveStatus(); return `${a.tier} (${a.mul.toFixed(2)}×${a.samples ? ` · média ${a.avg}` : ''})`; }, settingsChanged: (s) => this.onSettings(s), uiSound: () => { this.sfx.ensure(); this.sfx.ui(); },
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
    { const B = this.layout.bounds; this.layout.barriers = this.layout.barriers.filter((b) => b.z < B - 3 && b.x < B - 3); } // v0.7.3: pontas leste abertas (Orla do Porto) // CP07: pontas sul abertas (Setor Industrial)
    const aur = generateAurora(this.layout); this.auroraLink = [aur.link.z0 - 2.4, aur.link.z1 + 2.4];
    { const B = this.layout.bounds; this.layout.barriers = this.layout.barriers.filter((b) => !(b.x < -B + 3 && b.z > aur.link.z0 && b.z < aur.link.z1)); } // v0.7.5: ponta oeste da avenida aberta (Estrada da Aurora)
    this.district = new District(this.layout, this.tex, this.preset, { openSouth: true, openEast: true, westGap: this.auroraLink });
    this.scene.add(this.district.group);
    // v0.7.2: interiores visitáveis (colisão já agora, antes da grade de navegação da equipe; malhas sob demanda)
    this.interiors = new Interiors([...this.layout.interiors, ...generateExpansion(this.layout).interiors, ...aur.interiors], this.district.collision); this.scene.add(this.interiors.group);
    progress(0.55, 'Subindo o Morro do Cruzeiro'); await yieldFrame();
    this.morroL = generateMorro(2026, (this.district.northGap[0] + this.district.northGap[1]) / 2, this.district.northGap[1] - this.district.northGap[0] - 2.6);
    const dm = this.district.mats;
    this.morro = new MorroWorld(this.morroL, { facade: dm.facade, brick: dm.brick, roof: dm.roof, asphalt: dm.asphalt, detail: dm.detail, prop: dm.prop, car: dm.car }, this.district.collision);
    this.scene.add(this.morro.group);
    progress(0.62, 'Céu e serra'); await yieldFrame();
    this.backdrop = makeBackdrop(PRESETS.ultra.backdropHouses, this.layout.bounds, this.morroL); this.scene.add(this.backdrop.group);
    this.sky = makeSky(); this.scene.add(this.sky);
    this.scene.environment = makeEnvironment(this.renderer);
    this.scene.fog = new THREE.Fog(FOG_COLOR, 100, 200);
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x6b5a48, 0.85); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffe0b0, 2.7); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035; this.sun.shadow.camera.layers.enable(SHADOW_LAYER); // v0.7.4: proxy de sombra dos prédios
    this.scene.add(this.sun, this.sun.target);
    progress(0.72, 'Equipamento da UOE'); await yieldFrame();
    this.weapons = [new WeaponState(weaponById('pt9'))];
    this.vm = new ViewModel(this.tex.flash); this.vm.scene.environment = this.scene.environment;
    this.fx = new Effects(this.tex.hole); this.scene.add(this.fx.group);
    this.range = new TargetRange(this.layout.targets, this.district.collision); this.scene.add(this.range.group);
    const sp = this.layout.spawn; this.player = new PlayerController(this.district.collision, sp.x, sp.z, sp.rot);
    this.hud.bakeMap(this.layout, this.morroL);
    progress(0.78, 'Viatura, trânsito e moradores'); await yieldFrame();
    this.net = buildRoadNet(this.layout); const blob = blobTexture();
    const cs = this.layout.carSpawn; this.vehicle = this.viaturaCar = new Vehicle(cs.x, cs.z, cs.rot, { ...CAR });
    this.viatura = new ViaturaView(this.tex.flash, blob); this.scene.add(this.viatura.group);
    const bs = this.blindadoSpot(); this.blindado = new Vehicle(bs.x, bs.z, bs.yaw, BLINDADO); this.blindado.tag = 'blindado';
    this.blindadoView = new BlindadoView(blob); this.scene.add(this.blindadoView.group);
    this.traffic = new Traffic(this.net, PRESETS.ultra.traffic); this.trafficView = new TrafficView(this.district.carMaterial, blob, PRESETS.ultra.traffic + IND_MAX.cars * 2); this.scene.add(this.trafficView.group);
    this.signals = new SignalView(this.net, this.district.collision); this.scene.add(this.signals.group);
    this.peds = new Peds(buildPedGraph(this.layout), this.district.collision, this.net, PRESETS.ultra.peds); this.pedView = new PedView(PRESETS.ultra.peds + IND_MAX.peds * 2); this.scene.add(this.pedView.mesh);
    this.beam = this.makeBeam(); this.scene.add(this.beam);
    progress(0.82, 'Equipe UOE e ocorrência'); await yieldFrame();
    progress(0.83, 'Carreira (save)'); this.career = new CareerLayer(this); await this.career.load();
    this.tac = new Tactical(this); this.tac.init(); this.career.applyAll();
    this.world = new WorldLayer(this);
    this.campaign = new CampaignLayer(this); this.firefight = new FirefightLayer(this); this.side = new SideMissionLayer(this); this.backup = new BackupLayer(this); this.photo = new PhotoMode(() => { this.skipMenuInput = true; }); this.replay = new ReplayController();
    this.sectors = new SectorStreamer(this.layout, this.district, this.district.collision, this.world.lamps); this.sectors.setRange(this.preset.viewDistance * 1.1); this.scene.add(this.sectors.group);
    this.porto = new SectorStreamer(this.layout, this.district, this.district.collision, this.world.lamps, generatePorto(this.layout)); this.porto.setRange(this.preset.viewDistance * 1.1); this.scene.add(this.porto.group);
    this.aurora = new SectorStreamer(this.layout, this.district, this.district.collision, this.world.lamps, generateAurora(this.layout)); this.aurora.setRange(this.preset.viewDistance * 1.1); this.scene.add(this.aurora.group);
    this.hud.bakeMap(this.layout, this.morroL, this.sectors.exp, this.porto.exp, this.aurora.exp);
    { // v0.7.3: Setor Industrial com trânsito (malha local centrada em zc) e pedestres nas calçadas dos quarteirões
      const ex = this.sectors.exp, zc = (ex.z0 + ex.z1) / 2; const sh = ex.roads.map((r) => ({ ...r, z0: r.z0 - zc, z1: r.z1 - zc }));
      const inet = buildRoadNetFrom(sh, ex.B); inet.ext = { x0: -ex.B, x1: ex.B, z0: ex.z0 - zc, z1: ex.z1 - zc }; // v0.7.4: trecho exato (emenda com o bairro em z0)
      this.indTraffic = new Traffic(inet, IND_MAX.cars, 313, zc);
      this.indPeds = new Peds(buildPedGraph({ blocks: ex.sectors.flatMap((s) => s.blocks).map((b) => ({ ...b, kind: 'casas' })) } as unknown as Layout), this.district.collision, this.net, IND_MAX.peds, 31);
      this.indPeds.clamp = { x0: -ex.B + 2, x1: ex.B - 2, z0: ex.z0 + 2, z1: ex.z1 - 2 };
      const po = this.porto.exp, pr = po.rect!; const pn = buildRoadNetFrom(po.roads, po.B); pn.ext = { x0: pr.x0, x1: pr.x1 - PORTO_PROM, z0: pr.z0, z1: pr.z1 };
      this.portoTraffic = new Traffic(pn, IND_MAX.cars, 515);
      this.traffic.links = [this.indTraffic, this.portoTraffic]; this.indTraffic.links = [this.traffic]; this.portoTraffic.links = [this.traffic]; // v0.7.4: carros atravessam as emendas
      this.portoPeds = new Peds(buildPedGraph({ blocks: po.sectors.flatMap((s) => s.blocks).map((b) => ({ ...b, kind: 'casas' })) } as unknown as Layout), this.district.collision, this.net, IND_MAX.peds, 51);
      this.portoPeds.clamp = { x0: pr.x0 + 1, x1: pr.x1 - 1, z0: pr.z0 + 2, z1: pr.z1 - 2 };
      const au = this.aurora.exp, ar = au.rect!; const an = buildRoadNetFrom(au.roads, au.B); an.ext = { x0: ar.x0 + 0.5, x1: ar.x1, z0: ar.z0, z1: ar.z1 }; // v0.7.5: Jardim Aurora + Estrada da Aurora
      this.auroraTraffic = new Traffic(an, IND_MAX.cars, 717); this.traffic.links.push(this.auroraTraffic); this.auroraTraffic.links = [this.traffic];
      this.auroraPeds = new Peds(buildPedGraph({ blocks: au.sectors.flatMap((s) => s.blocks).map((b) => ({ ...b, kind: 'casas' })) } as unknown as Layout), this.district.collision, this.net, IND_MAX.peds, 71);
      this.auroraPeds.clamp = { x0: ar.x0 + 1.5, x1: ar.x1 - 1, z0: ar.z0 + 2, z1: ar.z1 - 2 }; this.setIndustrialDensity();
    }
    this.updateWorld(0.016, this.camera.position.x, this.camera.position.z, 0, -1);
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

  /** Vaga do blindado: rua norte do bairro, de frente para a estrada do morro. */
  blindadoSpot(): { x: number; z: number; yaw: number } { return { x: this.morroL.rx, z: this.morroL.start.z + 16, yaw: 0 }; }
  /** Troca o veículo em uso (a pé). O outro fica estacionado onde está. */
  useVehicle(k: 'viatura' | 'blindado'): void { const v = k === 'blindado' ? this.blindado : this.viaturaCar; if (this.vehicle === v) return; if (this.mode === 'car') this.exitCar(true); this.vehicle = v; this.seat = 'driver'; }
  get otherVehicle(): Vehicle { return this.vehicle === this.blindado ? this.viaturaCar : this.blindado; }
  get vehicleName(): string { return this.vehicle === this.blindado ? 'blindado' : 'viatura'; }
  /** Testes automatizados: avança a simulação sem renderizar (passos fixos), para cenas longas no SwiftShader. */
  stepSim(seconds: number, dt = 1 / 30, until?: () => boolean): number {
    let t = 0; while (t < seconds && this.state === 'playing') { this.now += dt * 1000; this.updatePlay(dt); this.morro.update(dt, this.camera); this.input.endFrame(); t += dt; if (until && until()) break; }
    return t;
  }
  /** Depuração/smoke: câmera livre (sem jogo) olhando de (x,y,z) para (tx,ty,tz). */
  freeCam(x: number, y: number, z: number, tx: number, ty: number, tz: number): void {
    this.state = 'freecam'; this.menu.show('none'); this.hud.show(false);
    this.camera.position.set(x, y, z); this.camera.lookAt(tx, ty, tz); this.camera.updateMatrixWorld(); this.renderer.shadowMap.needsUpdate = true;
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
  /** Abre uma tela de menu sobre o jogo (armário, relatório): pausa e libera o cursor. */
  /** v1.0.0: eixos de TODAS as malhas de ruas (bairro + Industrial + Porto + Aurora) em coordenadas de mundo — rota dos reforços. */
  /** v1.1.0: posição e vetor direita da câmera no plano XZ para sirene estéreo + Doppler. */
  /** v1.2.0: status da dificuldade adaptativa (média móvel das últimas 5 notas da carreira). */
  /** v1.2.0: abre o Replay tático (esconde menu e HUD; Esc volta ao chamador ou ao jogo). */
  replayCarObjs(): Partial<Record<ReplayCarSnap['kind'], THREE.Object3D | null>> {
    return { viatura: this.viatura?.group ?? null, enemy: this.firefight?.car?.mesh ?? null, ally: this.backup?.car?.mesh ?? null, flee: this.tac?.fleeMesh ?? null };
  }
  openReplay(onReturn?: () => void): boolean {
    if (!this.replay?.canReplay) return false;
    this.sfx.stopAllSirens();
    this.menu.show('none');
    this.state = 'playing';
    this.skipMenuInput = true;
    return this.replay.enter(this.camera, this.replayCarObjs(), () => {
      this.skipMenuInput = true;
      if (onReturn) onReturn();
      else this.resume();
    });
  }
  adaptiveStatus(): AdaptiveStatus { return adaptiveStatus(this.career?.c?.history ?? [], this.settings.adaptiveDifficulty !== false); }
  listener2D(): Listener2D {
    const c = this.camera; const m = c.matrixWorld.elements;
    const rx = m[0], rz = m[2]; const len = Math.hypot(rx, rz) || 1;
    return { x: c.position.x, z: c.position.z, rightX: rx / len, rightZ: rz / len };
  }
  private segsCache: RoadSeg[] | null = null;
  /** v1.2.0: carros civis ativos em todas as malhas (para desvio das viaturas de reforço). */
  allTrafficCars(): { x: number; z: number }[] { return [this.traffic, this.indTraffic, this.portoTraffic, this.auroraTraffic].filter((t): t is Traffic => !!t).flatMap((t) => t.active); }
  roadSegs(): RoadSeg[] { return this.segsCache ??= [this.traffic, this.indTraffic, this.portoTraffic, this.auroraTraffic].filter((t): t is Traffic => !!t).flatMap((t) => roadSegs(t.net, t.oz)); }
  openScreen(fn: () => void): void { this.state = 'paused'; this.sfx.stopAllSirens(); this.skipMenuInput = true; if (document.pointerLockElement) { this.lockWanted = false; document.exitPointerLock(); } fn(); }
  resumeGame(): void { this.resume(); }
  setWeapons(ids: string[]): void { this.weapons = ids.map((id) => new WeaponState(weaponById(id))); this.wi = 0; this.vm.setGun(this.tac ? this.tac.vmIndex(this.weapons[0].def) : 0); }
  /** CP05: despacha a operação especial (menu principal ou pausa). */
  startSpecial(): void {
    if (this.state === 'menu') { this.sfx.ensure(); this.sfx.setVolume(this.settings.volume); if (!this.rangeStart) this.resetRange(); }
    if (this.mode === 'car') this.exitCar(true);
    this.tac.startEncounter('morro'); this.state = 'playing'; this.menu.show('none'); this.hud.show(true); this.lock(); this.skipMenuInput = true;
  }
  /** CP06: linhas extras da pausa (carreira, GPS da residência, salvar). */
  pauseRows(): Row[] {
    return [
      { id: 'campaign', label: this.campaign?.active ? `Campanha: ${this.campaign.m!.title} (seleção de capítulos)` : 'Campanha (capítulos e missões)', confirm: () => this.openCampaign(false) },
      { id: 'side', label: this.side?.active ? `Missão secundária: ${this.side.o!.name} (trocar)` : 'Missões secundárias (por região)', confirm: () => this.side!.openMenu() },
      { id: 'confronto', label: this.firefight?.active ? `Confronto: ${this.firefight.o!.name} · onda ${this.firefight.wave}/${this.firefight.waves}` : 'Confronto aberto (tiroteio rápido)', confirm: () => this.firefight!.openMenu() },
      { id: 'backup', label: this.backup && this.backup.cooldown > 0 ? `Pedir reforço policial (aguarde ${Math.ceil(this.backup.cooldown)} s)` : 'Pedir reforço policial (K)', confirm: () => { this.resume(); this.backup?.call(); } },
      { id: 'photo', label: 'Modo Foto (P)', confirm: () => { this.resume(); this.photo.enter(this.camera, this.player.pos); } },
      ...(this.replay?.canReplay ? [{ id: 'replay', label: 'Replay tático (câmera livre)', confirm: () => this.openReplay(() => { this.state = 'paused'; this.menu.show('pause'); }) }] : []),
      ...(this.campaign?.active ? [{ id: 'abortMission', label: 'Abandonar missão e voltar à patrulha', confirm: () => { this.campaign.abort(); this.resume(); } }] : []),
      { id: 'career', label: 'Carreira', confirm: () => this.career.openCareer(() => this.menu.show('pause')) },
      { id: 'gpshome', label: this.career.gpsHome ? 'GPS: cancelar rota da residência' : 'GPS: ir para a residência', confirm: () => { this.career.gpsHome = !this.career.gpsHome; this.resume(); } },
    ];
  }
  /** CP08: seleção de capítulos (menu principal ou pausa). */
  openCampaign(fromMain: boolean): void {
    if (fromMain) { this.sfx.ensure(); this.sfx.setVolume(this.settings.volume); }
    this.campaign.openSelect(fromMain ? () => { this.state = 'menu'; this.menu.show('main'); } : () => { this.state = 'paused'; this.menu.show('pause'); });
  }
  /** CP08: começa a jogar a missão (vinda do menu principal ou da pausa). */
  startCampaignPlay(): void {
    if (this.mode === 'car') this.exitCar(true); this.sfx.ensure(); this.sfx.setVolume(this.settings.volume);
    this.state = 'playing'; this.menu.show('none'); this.hud.show(true); this.lock(); this.skipMenuInput = true;
  }
  restartOccurrence(): void { this.resetRange(); this.tac.reset(); this.stage = 0; this.resume(); this.hud.toast(`OCORRÊNCIA REINICIADA<br><small>${this.tac.occ.name}</small>`, 2.5); }
  respawnAtBase(): void { this.resetRange(); this.tac.vitals.revive(100); const p = this.player.pos; this.tac.squad.resetTrail(p.x, p.z); for (const b of this.tac.squad.bots) { b.vitals.revive(100); b.state = 'idle'; b.active = true; b.x = p.x + (b.slot - 1) * 1.2; b.z = p.z + 2.5; b.y = p.y; } }
  private resume(): void { this.state = 'playing'; this.menu.show('none'); this.hud.show(true); this.lock(); this.skipMenuInput = true; }
  private pause(): void { if (this.state !== 'playing') return; this.state = 'paused'; this.sfx.stopAllSirens(); this.menu.show('pause'); this.skipMenuInput = true; if (document.pointerLockElement) { this.lockWanted = false; document.exitPointerLock(); } }
  private toMenu(): void { this.state = 'menu'; this.hud.show(false); this.menu.show('main'); }
  private skipMenuInput = false;
  resetRange(): void {
    this.range.reset(); this.fx.clear(); this.hitIds.clear(); this.shotsFired = 0; this.shotsHit = 0; this.rangeDone = false; this.rangeStart = this.now || 1;
    this.weapons.forEach((w) => { w.mag = w.def.magSize; w.reserve = w.def.reserve; w.phase = 'ready'; });
    if (this.mode === 'car') this.exitCar(true);
    const cs = this.layout.carSpawn; this.viaturaCar.recover({ x: cs.x, z: cs.z, yaw: cs.rot, y: 0 }); this.viaturaCar.damage = 0;
    const bs = this.blindadoSpot(); this.blindado.recover({ x: bs.x, z: bs.z, yaw: bs.yaw, y: 0 }); this.blindado.damage = 0; this.seat = 'driver'; this.camY = NaN;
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
      this.district.materials.forEach((m) => (m.needsUpdate = true)); this.morro.materials.forEach((m) => (m.needsUpdate = true)); this.range.group.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material; if (m) m.needsUpdate = true; });
    }
    if (shadows) {
      const sh = this.sun.shadow; if (sh.mapSize.x !== p.shadows) { sh.mapSize.set(p.shadows, p.shadows); sh.map?.dispose(); sh.map = null as unknown as THREE.WebGLRenderTarget; }
      const c = sh.camera; c.left = -p.shadowRange; c.right = p.shadowRange; c.top = p.shadowRange; c.bottom = -p.shadowRange; c.near = 1; c.far = 400; c.updateProjectionMatrix();
    }
    this.shadowKey = '';
    for (const set of [this.tex.asphalt, this.tex.sidewalk, this.tex.plaster, this.tex.brick, this.tex.shop, this.tex.roof]) {
      for (const t of [set.map, set.normalMap, set.roughnessMap]) if (t && t.anisotropy !== p.anisotropy) { t.anisotropy = Math.min(p.anisotropy, r.capabilities.getMaxAnisotropy()); t.needsUpdate = true; }
    }
    (this.scene.fog as THREE.Fog).near = p.viewDistance * 0.6; (this.scene.fog as THREE.Fog).far = p.viewDistance * 1.1; this.sectors?.setRange(p.viewDistance * 1.1); this.porto?.setRange(p.viewDistance * 1.1); this.aurora?.setRange(p.viewDistance * 1.1);
    const houses = this.backdrop.group.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
    if (houses) houses.count = Math.min(p.backdropHouses, houses.instanceMatrix.count);
    this.district.applyPreset(p);
    this.traffic.setCount(p.traffic); this.peds.setCount(p.peds);
    this.dynScale = 1;
  }
  resize(): void {
    const w = innerWidth, h = innerHeight; const p = this.preset;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, p.maxDpr) * p.pixelRatio * this.dynScale);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.vm.aspect(w / h);
  }
  private hFovToV(h: number): number { return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(h) / 2) / this.camera.aspect)); }

  /** v1.0.0 (testes/capturas): congela a simulação e só renderiza o quadro atual. */
  debugFreeze = false;
  private frame(): void {
    const t = performance.now(); const rawMs = t - this.last; this.last = t;
    const realDt = Math.min(0.05, rawMs / 1000); const frozen = this.debugFreeze || !!this.photo?.active || !!this.replay?.active;
    const dt = frozen ? 0 : realDt; this.now += dt * 1000;
    this.input.poll();
    if (this.input.pressed('perf')) { this.settings.showPerf = !this.settings.showPerf; saveSettings(this.settings); this.menu.refreshValues(); }
    if (this.replay?.active) this.replay.update(realDt, this.input, this.camera, this.replayCarObjs());
    else if (this.photo?.active) this.photo.update(realDt, this.input, this.camera);
    else if (this.state === 'playing' && !this.debugFreeze) this.updatePlay(dt);
    else if (this.state === 'bench') this.updateBench(dt);
    else if (this.state === 'menu') this.updateFlyover(dt);
    this.morro.update(dt, this.camera); this.world?.apply();
    if (this.state === 'menu' || this.state === 'bench' || this.state === 'freecam') { const c = this.camera; const d = c.getWorldDirection(this._v1); this.updateWorld(dt, c.position.x, c.position.z, d.x, d.z); }
    if (this.menu.open) { if (this.skipMenuInput) this.skipMenuInput = false; else this.menu.update(this.input); }
    this.render();
    if (this.state !== 'loading') { this.stats.push(rawMs); this.dynStats.push(rawMs); }
    this.updateDynamicRes(dt);
    this.input.endFrame(); this.frameCount++;
  }

  private updatePlay(dt: number): void {
    const inp = this.input, s = this.settings, pl = this.player;
    if (this.campaign?.sceneActive) { this.simTime += dt; this.world.tick(dt); this.campaign.updateScene(dt); const c = this.camera; const d = c.getWorldDirection(this._v1); this.updateWorld(dt, c.position.x, c.position.z, d.x, d.z); if (!this.campaign.sceneActive) this.campaign.update(0); return; } // CP08: cena no motor
    if (inp.pressed('pause')) { this.pause(); return; }
    this.simTime += dt; this.world.tick(dt);
    this.tac.update(dt); this.tac.hud(dt);
    if (this.input.pressed('photo')) { this.sfx.stopAllSirens(); this.photo.enter(this.camera, this.player.pos); return; }
    if (this.input.pressed('backup')) this.backup?.call();
    this.firefight?.update(dt); this.backup?.update(dt); this.side?.update();
    if (this.tac?.active && this.tac.occ) {
      this.replay?.record(dt, this.tac.occ, () => {
        const o = this.tac.occ;
        const actors: ReplayActorSnap[] = [...this.tac.squad.bots, ...(this.backup?.officers ?? []), ...o.suspects, ...o.victims].map((a) => ({
          id: a.id, kind: a.kind === 'officer' ? 'officer' : a.kind === 'suspect' ? 'suspect' : 'civilian',
          x: a.x, y: a.y, z: a.z, yaw: a.yaw, pose: a.pose, active: a.active,
          look: { skin: a.skin, shirt: a.shirt, pants: a.pants, hair: a.hair, height: a.height },
        }));
        const cars: ReplayCarSnap[] = [{ kind: 'viatura', x: this.viaturaCar.x, y: this.viaturaCar.y, z: this.viaturaCar.z, yaw: this.viaturaCar.yaw }];
        if (this.firefight?.car && this.firefight.car.state !== 'gone') cars.push({ kind: 'enemy', x: this.firefight.car.x, y: this.firefight.car.mesh.position.y, z: this.firefight.car.z, yaw: this.firefight.car.yaw });
        if (this.backup?.car && this.backup.car.state !== 'gone') cars.push({ kind: 'ally', x: this.backup.car.x, y: this.backup.car.mesh.position.y, z: this.backup.car.z, yaw: this.backup.car.yaw });
        if (this.tac.flee && this.tac.fleeMesh?.visible) cars.push({ kind: 'flee', x: this.tac.flee.v.x, y: this.tac.flee.v.y, z: this.tac.flee.v.z, yaw: this.tac.flee.v.yaw });
        return { player: { x: this.player.pos.x, y: this.player.pos.y, z: this.player.pos.z, yaw: this.player.yaw }, actors, cars };
      });
    }
    if (this.campaign?.active) { this.campaign.update(dt); if (this.state !== 'playing' || this.campaign.sceneActive) return; }
    if (this.state !== 'playing') return; // relatório/falha abriu uma tela
    if (this.mode === 'car' && this.tac.occ.phase === 'report') { this.tac.submitReport(); return; }
    if (this.mode === 'car') { this.updateDrive(dt); this.updatePatrol(dt); return; }
    // obstáculos dinâmicos (viatura parada + carros próximos) para a cápsula do jogador
    this.district.collision.dynamic = this.dynamicNear(pl.pos.x, pl.pos.z, 25, true);
    const nearCar = Math.hypot(pl.pos.x - this.vehicle.x, pl.pos.z - this.vehicle.z) < (this.vehicle === this.blindado ? 4.3 : 3.4) && Math.abs(pl.pos.y - this.vehicle.y) < 2;
    const tf = this.tac.updateFoot(dt); if (this.state !== 'playing') return;
    const reporting = this.tac.occ.phase === 'report';
    if (nearCar && !tf.consumed && !tf.prompt && inp.pressed('interact')) { this.enterCar(); if (reporting) this.tac.submitReport(); return; }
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
    if (w.shellTick !== w.shellHeard) { w.shellHeard = w.shellTick; this.sfx.shell(); if (w.phase !== 'reloading') this.sfx.pump(); } // CP10: cartucho a cartucho
    if (inp.keyPressed('Digit1')) this.switchWeapon(0); else if (inp.keyPressed('Digit2')) this.switchWeapon(1); else if (inp.keyPressed('Digit3')) this.switchWeapon(2);
    else if (inp.pressed('switch') && !inp.keyPressed('Digit1') && !inp.keyPressed('Digit2') && !inp.keyPressed('Digit3')) this.switchWeapon((this.wi + 1) % this.weapons.length);
    if (inp.wheel) this.switchWeapon((this.wi + (inp.wheel > 0 ? 1 : this.weapons.length - 1)) % this.weapons.length);
    if (inp.pressed('reload') && !(inp.lastDevice === 'pad' && tf.prompt) && w.startReload(this.now)) this.sfx.reload(w.mag === 0);
    if (!this.vm.switching && !pl.sprinting) {
      const r = w.trigger(this.now, inp.held('fire') && !this.tac.wheelOpen);
      if (r === 'fired') this.fire();
      else if (r === 'empty') { this.sfx.dry(); if (w.startReload(this.now)) this.sfx.reload(true); }
    } else w.trigger(this.now, false);
    // recuperação do recuo
    const rec = w.def.recoilRecover * dt;
    const dp = Math.min(Math.max(0, this.recoil.pitch), rec); this.recoil.pitch -= dp;
    pl.pitch -= dp * 0.6; // a mira volta ~60% do recuo sozinha (recuo legível, controlável)
    this.updateCamera(dt);
    this.range.update(dt, this.now); this.fx.update(dt);
    this.updateWorld(dt, pl.pos.x, pl.pos.z, -Math.sin(pl.yaw), -Math.cos(pl.yaw));
    this.updatePatrol(dt, tf.prompt || (nearCar ? `<b>${this.input.lastDevice === 'pad' ? 'X' : 'E'}</b> — ${reporting ? `Entrar no${this.vehicle === this.blindado ? ' blindado' : 'a viatura'} e enviar o relatório` : this.vehicle === this.blindado ? 'Embarcar no blindado (equipe embarca junto)' : 'Entrar na viatura'}` : ''));
    const speedN = Math.min(1, pl.horizontalSpeed / 7);
    this.vm.update(dt, { aim: this.aim, reload: w.reloadProgress(this.now), pump: w.pumpProgress(this.now), shell: w.shellReload, bob: pl.bobPhase, move: pl.grounded ? speedN : 0, sprint: pl.sprinting ? 1 : 0, crouch: pl.crouching ? 1 : 0,
      lookX: (inp.mouseDX * 0.002 + lx * 0.05), lookY: (inp.mouseDY * 0.002 + ly * 0.05), land: pl.landKick, headBob: s.headBob });
    // objetivo
    const total = this.range.targets.length;
    if (!this.rangeDone && this.hitIds.size >= total) {
      this.rangeDone = true; const secs = ((this.now - this.rangeStart) / 1000).toFixed(1); const acc = this.shotsFired ? Math.round((this.shotsHit / this.shotsFired) * 100) : 0;
      this.hud.toast(`ESTANDE CONCLUÍDO<br><small>${secs} s · precisão ${acc}%</small>`, 4);
    }
    const objective = this.objectiveText();
    const status = w.phase === 'reloading' ? 'RECARREGANDO' : w.mag === 0 ? (w.reserve ? 'SEM MUNIÇÃO — R' : 'SEM MUNIÇÃO') : w.mag <= w.def.magSize * 0.25 ? 'POUCA MUNIÇÃO' : '';
    const spreadPx = ((w.spread(this.aim, speedN) + Math.max(0, this.recoil.pitch) * 0.16) / THREE.MathUtils.degToRad(this.camera.fov)) * innerHeight;
    this.hud.setCareer(this.career.hudLine());
    this.hud.update(dt, { objective, mag: w.mag, reserve: w.reserve, weapon: w.def.name, status, spreadPx, aim: this.aim, x: pl.pos.x, z: pl.pos.z, yaw: pl.yaw, perf: this.settings.showPerf ? this.perfText() : null, locked: !!document.pointerLockElement || this.input.lastDevice === 'pad', playing: true, reload01: w.phase === 'reloading' ? w.reloadProgress(this.now) : 0 });
  }
  private lastLand = 0; lastActorHit = ''; viaturaHits = 0; tac!: Tactical; carDamage = new CarExplosionManager();
  private switchWeapon(i: number): void { if (i === this.wi || i >= this.weapons.length || this.vm.switching) return; this.weapon.cancelReload(); this.wi = i; this.vm.switchTo(this.tac.vmIndex(this.weapon.def)); }

  private _dir = new THREE.Vector3(); private _o = new THREE.Vector3(); private _p = new THREE.Vector3(); private _n = new THREE.Vector3(); private _muzzle = new THREE.Vector3();
  /** Dispara: dispersão em cone, raycast na colisão, impacto/alvo, recuo legível e efeitos. */
  fire(): void {
    const w = this.weapon, pl = this.player; this.shotsFired++;
    const kick = recoilKick(w.def, w.shotsFired, this.aim);
    const spread = w.spread(this.aim, Math.min(1, pl.horizontalSpeed / 7)) * this.spreadMul;
    this.camera.getWorldDirection(this._base);
    const right = this._right.crossVectors(this._base, this.camera.up).normalize(); const up = this._up.crossVectors(right, this._base).normalize();
    this._o.copy(this.camera.position);
    // posição aproximada do cano em coordenadas de mundo
    this._muzzle.copy(this.camera.position).addScaledVector(this._base, 0.6).addScaledVector(right, 0.14 * (1 - this.aim)).addScaledVector(up, -0.1 * (1 - this.aim) - 0.03);
    this.peds.alarm(pl.pos.x, pl.pos.z, this.world.alarmRadius(pl.pos.x, pl.pos.z, 35)); this.interiors.alarm(pl.pos.x, pl.pos.z, 30); this.tac.onPlayerShotNoise();
    const n = w.def.pellets ?? 1; let hitTarget = false; this.replay?.mark('shot', `Disparo (${w.def.name})`); this.shotHits = { body: 0, head: 0, kill: 0, vehicle: 0, pellets: n };
    const offs = n > 1 ? pelletOffsets(n, spread, Math.random) : null;
    for (let i = 0; i < n; i++) {
      this._dir.copy(this._base);
      if (offs) { this._dir.addScaledVector(right, offs[i].dx).addScaledVector(up, offs[i].dy).normalize(); }
      else { const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread; this._dir.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize(); }
      if (this.castShot(w, i === 0 || i % 2 === 0)) hitTarget = true;
    }
    const sh = this.shotHits; if (sh.kill) { this.hud.hitmarker('kill'); this.sfx.hitmark('kill'); } else if (sh.head) { this.hud.hitmarker('head'); this.sfx.hitmark('head'); } else if (sh.body) { this.hud.hitmarker('body'); this.sfx.hitmark('body'); } else if (sh.vehicle) { this.hud.hitmarker('vehicle'); this.sfx.hitmark('vehicle'); }
    this.events.emit('shot', { weapon: w.def.id, hit: hitTarget });
    const heavy = w.def.category === 'espingarda';
    this.sfx.shot(w.def.id); this.vm.fire(w.def.category === 'pistola' || w.def.category === 'menos-letal' ? 1 : heavy ? 1.6 : 0.7); if (w.def.stun) this.fx.electricArc(this._muzzle, this._base); else { this.fx.muzzle(this._muzzle, heavy ? 1.8 : 1); this.fx.ejectCasing(this._muzzle, right, up, this._base); }
    if (heavy) this.sfx.pump(); this.camPunch = Math.min(1, this.camPunch + (heavy ? 0.6 : 0.12));
    pl.pitch = Math.min(1.5, pl.pitch + kick.pitch); pl.yaw -= kick.yaw; this.recoil.pitch += kick.pitch;
  }
  /** CP09: acertos do último disparo (todos os chumbos) — para hitmarker/sons e testes. */
  shotHits = { body: 0, head: 0, kill: 0, vehicle: 0, pellets: 1 }; camPunch = 0; private _base = new THREE.Vector3(); private _right = new THREE.Vector3(); private _up = new THREE.Vector3();
  /** Um raio (bala ou chumbo): colisão, viatura, atores, pedestres, trânsito, alvos do estande. Retorna true se acertou alvo do estande. */
  private castShot(w: WeaponState, tracer: boolean): boolean {
    const pl = this.player;
    const hit = this.district.collision.raycast(this._o, this._dir, w.def.range, (b) => b.tag !== 'limite' && !(b.tag === 'target' && this.range.byBox(b)?.down));
    let hitTarget = false;
    let maxT = hit ? hit.t : w.def.range;
    // CP03: a viatura bloqueia balas (antes atravessavam) e atores táticos podem ser atingidos
    const vt = this.mode === 'car' ? null : rayCircles(this._o, this._dir, maxT, this.vehicle.circles(), this.vehicle.y + 0.15); if (vt !== null) maxT = vt;
    const ah = this.tac.rayActors(this._o, this._dir, maxT); if (ah) maxT = ah.t;
    const ph = this.peds.raycast(this._o, this._dir, maxT);
    const th = this.rayTraffic(this._o, this._dir, ph ? ph.t : maxT);
    const tr = () => { if (tracer) this.fx.tracer(this._muzzle, this._p); };
    if (w.def.stun && !ph && !th) this.fx.tracer(this._muzzle, this._p.copy(this._o).addScaledVector(this._dir, maxT));
    if (ph && !th) {
      this.peds.knockDown(ph.ped, 'hit-shot', pl.pos.x, pl.pos.z); this._p.copy(this._o).addScaledVector(this._dir, ph.t); tr();
    } else if (th) {
      this._p.copy(this._o).addScaledVector(this._dir, th.t); this._n.copy(this._dir).negate(); this.fx.impact(this._p, this._n, true); this.sfx.thud(); th.traffic.bump(th.agent); if (!w.def.stun) { const vd = w.def.pellets ? Math.max(10, w.def.damage * 0.55) : Math.max(18, w.def.damage * 0.95); this.damageTrafficCar(th.key, th.agent, vd, true); this.shotHits.vehicle++; } tr();
    } else if (ah) {
      this._p.copy(this._o).addScaledVector(this._dir, ah.t); const dmgMul = w.def.pellets ? pelletDamage(1, ah.t, w.def.range) : 1;
      this.lastActorHit = this.tac.onPlayerHit(ah, dmgMul === 1 ? w.def : { ...w.def, damage: w.def.damage * dmgMul });
      if (ah.a.kind === 'suspect' && !w.def.stun) { const k = markerFor(ah.zone, this.lastActorHit); this.shotHits[k]++; this._n.copy(this._dir).negate(); this.fx.blood(this._p, this._n); }
      tr();
    } else if (vt !== null) {
      this._p.copy(this._o).addScaledVector(this._dir, vt); this._n.copy(this._dir).negate(); this.fx.impact(this._p, this._n, true); this.sfx.thud(); this.viaturaHits++; tr();
    } else if (hit) {
      this._p.copy(this._o).addScaledVector(this._dir, hit.t); this._n.set(hit.nx, hit.ny, hit.nz);
      const tg = this.range.byBox(hit.box);
      if (tg) { hitTarget = true; this.range.hit(tg, this.now); this.hitIds.add(tg.box.id); this.shotsHit++; this.sfx.ding(); this.hud.hitmarker(); this.fx.impact(this._p, this._n, true); this.events.emit('targetDown', { id: tg.box.id, total: this.range.targets.length, down: this.range.downCount }); }
      else { const isCar = hit.box?.tag === 'carro'; this.fx.impact(this._p, this._n, isCar || hit.box?.tag === 'poste'); this.sfx.thud(); if (isCar && hit.box && !w.def.stun) { const vd = w.def.pellets ? Math.max(10, w.def.damage * 0.55) : Math.max(18, w.def.damage * 0.95); this.damageParkedCar(hit.box, vd); this.shotHits.vehicle++; } }
      tr();
    } else if (tracer) { this._p.copy(this._o).addScaledVector(this._dir, Math.min(w.def.range, 80)); tr(); }
    return hitTarget;
  }

  private updateCamera(dt: number): void {
    const pl = this.player, s = this.settings; const cam = this.camera;
    const bobAmt = (s.headBob ? 1 : 0.25) * (pl.grounded ? Math.min(1, pl.horizontalSpeed / 7) : 0) * (1 - this.aim * 0.8);
    const bobY = Math.sin(pl.bobPhase * 2) * 0.035 * bobAmt, bobX = Math.cos(pl.bobPhase) * 0.025 * bobAmt;
    const ty = pl.pos.y; if (!Number.isFinite(this.camY) || Math.abs(ty - this.camY) > 1.2 || !pl.grounded) this.camY = ty; else this.camY += (ty - this.camY) * Math.min(1, dt * 16); // degraus: sobe suave
    cam.position.set(pl.pos.x, this.camY + pl.eye + bobY - pl.landKick, pl.pos.z);
    cam.rotation.set(0, 0, 0, 'YXZ'); cam.rotation.y = pl.yaw; cam.rotation.x = pl.pitch; cam.rotation.z = bobX * 0.15 * (s.headBob ? 1 : 0);
    if (this.camPunch > 0.001) { const k = this.camPunch * this.camPunch; cam.rotation.x += k * 0.035; cam.rotation.z += Math.sin(this.now * 0.09) * k * 0.025; this.camPunch = Math.max(0, this.camPunch - dt * 4); } // CP09: soco de câmera (tiro pesado / dano)
    cam.translateX(bobX);
    const fov = this.hFovToV(s.fov) * (1 - this.aim * (1 - this.weapon.def.adsFov)) * (pl.sprinting ? 1.04 : 1);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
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

  /** CP07: o sol se move — força re-render do mapa de sombras. */
  forceShadowUpdate(): void { this.shadowKey = ''; }
  private updateShadows(focus: THREE.Vector3): void {
    if (!this.sun.castShadow) return;
    const p = this.preset; const texel = (2 * p.shadowRange) / p.shadows;
    const snap = texel * (this.mode === 'car' ? 24 : 8); // dirigindo: grade maior = menos re-render do mapa de sombras
    const fx = Math.round(focus.x / snap) * snap, fz = Math.round(focus.z / snap) * snap;
    const fy = this.state === 'playing' || this.state === 'paused' ? Math.round(Math.max(0, this.player.pos.y) / 3) * 3 : 0; // morro: centra a sombra na altura do jogador
    this.sun.target.position.set(fx, fy, fz); this.sun.position.set(fx, fy, fz).addScaledVector(this.world?.sunDir ?? SUN_DIR, 200);
    this.sun.target.updateMatrixWorld(); this.sun.updateMatrixWorld();
    const key = `${fx},${fy},${fz}`;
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
    this.morro.updateLOD(cam, this.preset.detailDistance, this.preset.viewDistance);
    if (this.state !== 'loading') {
      const ad = this.preset.actorDistance;
      this.visibleActors.cars = this.trafficView.update(this.indTraffic && this.portoTraffic ? [...this.traffic.agents, ...this.indTraffic.agents, ...this.portoTraffic.agents, ...(this.auroraTraffic?.agents ?? [])] : this.traffic.agents, cam, this.frustum, ad);
      this.visibleActors.peds = this.pedView.update(this.indPeds && this.portoPeds ? [...this.peds.peds, ...this.indPeds.peds, ...this.portoPeds.peds, ...(this.auroraPeds?.peds ?? [])] : this.peds.peds, cam, this.frustum, ad * 0.75);
      this.visibleActors.tac = this.tac.render(cam, this.frustum, ad);
      this.signals.update(this.simTime);
      const drivingV = this.mode === 'car' && this.state !== 'menu'; const braking = this.mode === 'car' && this.drive.brake > 0.1 && this.vehicle.forwardSpeed > 0.3;
      const vi = this.vehicle === this.viaturaCar;
      this.viatura.update(this.viaturaCar, this.siren && vi, this.simTime, drivingV && vi && this.camMode === 'cockpit', braking && vi);
      this.blindadoView.update(this.blindado, this.siren && !vi, this.simTime, drivingV && !vi && this.camMode === 'cockpit' && this.seat === 'driver', braking && !vi, !vi && this.mode === 'car' && this.seat === 'gunner');
    }
    const focus = this._p.copy(cam.position); if (this.state === 'playing' || this.state === 'paused') { const d = new THREE.Vector3(); cam.getWorldDirection(d); focus.addScaledVector(d.setY(0).normalize(), this.preset.shadowRange * 0.45); }
    this.updateShadows(focus);
    r.info.reset(); r.clear();
    r.render(this.scene, cam);
    this.frameInfo.calls = r.info.render.calls; this.frameInfo.triangles = r.info.render.triangles;
    if ((this.state === 'playing' || this.state === 'paused') && !this.photo?.active && !this.replay?.active && (this.mode === 'foot' || this.seat === 'gunner')) { r.clearDepth(); r.render(this.vm.scene, this.vm.camera); }
  }

  private updateDynamicRes(dt: number): void {
    if (!this.preset.dynamicRes || this.state === 'bench' || this.state === 'loading') return;
    this.dynTimer += dt; if (this.dynTimer < 2 || this.dynStats.count < 60) return; this.dynTimer = 0;
    const m = this.dynStats.median(); let s = this.dynScale;
    if (m > 24) s = Math.max(0.6, s - 0.1); else if (m < 14 && s < 1) s = Math.min(1, s + 0.1);
    if (s !== this.dynScale) { this.dynScale = +s.toFixed(2); this.resize(); this.dynStats.reset(); }
  }
  // ===================== CP02 =====================
  private _v1 = new THREE.Vector3();
  /** Simulação do bairro (trânsito, pedestres, semáforos) — roda também no menu/benchmark. */
  updateWorld(dt: number, vx: number, vz: number, fx: number, fz: number): void {
    this.sectors?.update(vx, vz); this.porto?.update(vx, vz); this.aurora?.update(vx, vz);
    this.interiors?.update(vx, this.player ? this.player.pos.y : 0, vz);
    if (this.interiors && this.tac?.occ) { const o = this.tac.occ; this.interiors.updateNpcs(dt, [...o.suspects, ...o.victims].filter((a) => a.active)); }
    if (this.state !== 'playing') this.simTime += dt;
    const p = this.preset; const v = this.vehicle; const inCar = this.mode === 'car';
    const obstacles: { x: number; z: number; r: number }[] = [];
    for (const pd of this.peds.peds) if (pd.active && pd.state !== 'down' && Math.abs(pd.x - vx) < 90 && Math.abs(pd.z - vz) < 90) obstacles.push({ x: pd.x, z: pd.z, r: 0.35 });
    if (!inCar && this.state === 'playing') obstacles.push({ x: this.player.pos.x, z: this.player.pos.z, r: 0.4 });
    if (this.tac) this.tac.obstacles(obstacles);
    for (const c of v.circles()) obstacles.push({ x: c.x, z: c.z, r: c.r });
    for (const c of this.otherVehicle.circles()) obstacles.push({ x: c.x, z: c.z, r: c.r });
    const siren = inCar && this.siren ? { x: v.x, z: v.z, fx: v.fwdX, fz: v.fwdZ } : null;
    const sirens = [...(siren ? [siren] : []), ...[this.backup?.car, this.firefight?.car].filter((c): c is NonNullable<typeof c> => !!c && c.state === 'arriving').map((c) => ({ x: c.x, z: c.z, fx: -Math.sin(c.yaw), fz: -Math.cos(c.yaw) }))];
    this.traffic.update(dt, { time: this.simTime, obstacles, siren, sirens, viewer: { x: vx, z: vz, fx, fz }, nearDist: p.simNear, recycle: p.actorDistance * 1.1 });
    const cars = this.traffic.active.map((a) => ({ x: a.x, z: a.z, vx: -Math.sin(a.yaw) * a.speed, vz: -Math.cos(a.yaw) * a.speed }));
    cars.push({ x: v.x + v.fwdX * 1.2, z: v.z + v.fwdZ * 1.2, vx: v.vx, vz: v.vz }, { x: v.x, z: v.z, vx: v.vx, vz: v.vz }, { x: v.x - v.fwdX * 1.2, z: v.z - v.fwdZ * 1.2, vx: v.vx, vz: v.vz });
    this.peds.update(dt, { time: this.simTime, cars, viewer: { x: vx, z: vz, fx, fz }, nearDist: p.simNear, recycle: p.actorDistance * 0.75 });
    // v0.7.3: Setor Industrial — simula só com o jogador por perto (perto da divisa ou dentro), densidade pela hora do dia
    if (this.indTraffic && this.indPeds && this.sectors && vz > this.sectors.exp.z0 - 70) {
      this.indDensityT -= dt; if (this.indDensityT <= 0) { this.indDensityT = 5; this.setIndustrialDensity(); }
      this.indTraffic.update(dt, { time: this.simTime, obstacles, siren, sirens, viewer: { x: vx, z: vz, fx, fz }, nearDist: p.simNear });
      const ic = this.indTraffic.active.map((a) => ({ x: a.x, z: a.z, vx: -Math.sin(a.yaw) * a.speed, vz: -Math.cos(a.yaw) * a.speed })); ic.push(...cars.slice(-3));
      this.indPeds.update(dt, { time: this.simTime, cars: ic, viewer: { x: vx, z: vz, fx, fz }, nearDist: p.simNear });
    }
    if (this.portoTraffic && this.portoPeds && this.porto && vx > this.porto.exp.rect!.x0 - 70) { // v0.7.3: Orla do Porto
      this.indDensityT -= dt; if (this.indDensityT <= 0) { this.indDensityT = 5; this.setIndustrialDensity(); }
      this.portoTraffic.update(dt, { time: this.simTime, obstacles, siren, sirens, viewer: { x: vx, z: vz, fx, fz }, nearDist: p.simNear });
      const pc = this.portoTraffic.active.map((a) => ({ x: a.x, z: a.z, vx: -Math.sin(a.yaw) * a.speed, vz: -Math.cos(a.yaw) * a.speed })); pc.push(...cars.slice(-3));
      this.portoPeds.update(dt, { time: this.simTime, cars: pc, viewer: { x: vx, z: vz, fx, fz }, nearDist: p.simNear });
    }
    if (this.auroraTraffic && this.auroraPeds && this.aurora && vx < this.aurora.exp.rect!.x1 + 70) { // v0.7.5: Jardim Aurora
      this.indDensityT -= dt; if (this.indDensityT <= 0) { this.indDensityT = 5; this.setIndustrialDensity(); }
      this.auroraTraffic.update(dt, { time: this.simTime, obstacles, siren, sirens, viewer: { x: vx, z: vz, fx, fz }, nearDist: p.simNear });
      const ac = this.auroraTraffic.active.map((a) => ({ x: a.x, z: a.z, vx: -Math.sin(a.yaw) * a.speed, vz: -Math.cos(a.yaw) * a.speed })); ac.push(...cars.slice(-3));
      this.auroraPeds.update(dt, { time: this.simTime, cars: ac, viewer: { x: vx, z: vz, fx, fz }, nearDist: p.simNear });
    }
    // eventos: atropelamento / disparo em civil → registro de conduta (sem violência gráfica)
    for (const e of this.peds.events) {
      if (this.state !== 'playing') continue;
      if (e.type === 'hit-car' && Math.hypot(e.ped.x - v.x, e.ped.z - v.z) < 4) { this.conduct++; if (this.tac?.active) this.tac.occ.conduct.civiliansHurt++; this.hud.toast('PEDESTRE ATINGIDO PELA VIATURA<br><small>Conduta registrada · reduza a velocidade</small>', 3); this.sfx.thud(); }
      else if (e.type === 'hit-shot') { this.conduct++; this.hud.toast('CIVIL ATINGIDO<br><small>Conduta registrada · atire apenas no estande</small>', 3); }
    }
    this.peds.events.length = 0;
    for (const a of this.traffic.agents) if (a.honkEvent) { a.honkEvent = false; const d = Math.hypot(a.x - vx, a.z - vz); if (d < 60 && this.state === 'playing') this.sfx.honk(d); }
    this.updateCarExplosions(dt, vx, vz);
  }
  /** Obstáculos dinâmicos (círculos) perto de um ponto: viatura (se parada / jogador a pé) e carros do trânsito. */
  /** Círculos dos carros do trânsito perto de um ponto (usado pela IA do fugitivo). */
  private indDensityT = 0;
  /** v0.7.3: densidade do Setor Industrial pela hora (turno de dia cheio, madrugada quase vazia) × perfil gráfico. */
  industrialDensity(hour: number): { cars: number; peds: number } {
    const h = ((hour % 24) + 24) % 24; const day = h >= 7 && h < 18 ? 1 : h >= 5 && h < 7 ? (h - 5) / 2 : h >= 18 && h < 22 ? 1 - (h - 18) / 4 * 0.8 : 0.15;
    const k = Math.min(1, this.preset.traffic / PRESETS.ultra.traffic);
    return { cars: Math.max(1, Math.round(IND_MAX.cars * day * k)), peds: Math.max(1, Math.round(IND_MAX.peds * day * Math.min(1, this.preset.peds / PRESETS.ultra.peds))) };
  }
  setIndustrialDensity(): void { if (!this.indTraffic || !this.indPeds) return; const h = this.world ? this.world.hour : 12; const d = this.industrialDensity(h); this.indTraffic.setCount(d.cars); this.indPeds.setCount(d.peds);
    if (this.portoTraffic && this.portoPeds) { const q = this.industrialDensity(h >= 18 && h < 23 ? 12 : h); this.portoTraffic.setCount(q.cars); this.portoPeds.setCount(q.peds); }
    if (this.auroraTraffic && this.auroraPeds) { const q = this.industrialDensity(h >= 18 && h < 22 ? 12 : h); this.auroraTraffic.setCount(q.cars); this.auroraPeds.setCount(q.peds); } } // orla: movimento também à noite até as 23h
  trafficCircles(x: number, z: number, r: number): Circle[] { return this.dynamicNear(x, z, r, false, false); }
  private dynamicNear(x: number, z: number, r: number, withViatura: boolean, extra = true): Circle[] {
    const out: Circle[] = [];
    if (withViatura) for (const c of this.vehicle.circles()) out.push(c);
    const ov = this.otherVehicle; if (Math.abs(ov.x - x) < r && Math.abs(ov.z - z) < r) for (const c of ov.circles()) out.push(c);
    if (extra && this.tac) this.tac.extraCircles(out);
    for (const a of this.traffic.active) {
      if (Math.abs(a.x - x) > r || Math.abs(a.z - z) > r) continue;
      const fx = -Math.sin(a.visYaw), fz = -Math.cos(a.visYaw);
      for (const k of [-1.15, 0, 1.15]) out.push({ x: a.x + fx * k, z: a.z + fz * k, r: 0.92, h: 1.5, tag: 'transito' });
    }
    return out;
  }
  /** v1.3.0: todas as frotas de trânsito ativas (bairro + Industrial + Porto + Aurora) com chave única. */
  private allTrafficFleets(): { idx: number; t: Traffic }[] {
    const out: { idx: number; t: Traffic }[] = [{ idx: 0, t: this.traffic }];
    if (this.indTraffic) out.push({ idx: 1, t: this.indTraffic });
    if (this.portoTraffic) out.push({ idx: 2, t: this.portoTraffic });
    if (this.auroraTraffic) out.push({ idx: 3, t: this.auroraTraffic });
    return out;
  }
  rayTraffic(o: THREE.Vector3, d: THREE.Vector3, maxT: number): { t: number; agent: import('../ai/traffic').Agent; traffic: Traffic; key: string } | null {
    let best: { t: number; agent: import('../ai/traffic').Agent; traffic: Traffic; key: string } | null = null;
    for (const fl of this.allTrafficFleets()) {
      for (const a of fl.t.active) {
        const fx = -Math.sin(a.visYaw), fz = -Math.cos(a.visYaw);
        for (const k of [-1.15, 0, 1.15]) {
          const cx = a.x + fx * k, cz = a.z + fz * k; const ox = o.x - cx, oz = o.z - cz; const A = d.x * d.x + d.z * d.z, B = ox * d.x + oz * d.z, C = ox * ox + oz * oz - 0.9 * 0.9;
          const disc = B * B - A * C; if (disc < 0 || A < 1e-8) continue; const t = (-B - Math.sqrt(disc)) / A; if (t < 0 || t > maxT) continue;
          const y = o.y + d.y * t; if (y < 0.15 || y > 1.65) continue;
          if (!best || t < best.t) best = { t, agent: a, traffic: fl.t, key: `t:${fl.idx}:${a.id}` };
        }
      }
    }
    return best;
  }
  private trafficAgentMap = new Map<string, import('../ai/traffic').Agent>();
  /** v1.3.0: aplica dano de tiro em carro do trânsito (fumaça -> incêndio -> explosão). */
  damageTrafficCar(key: string, a: import('../ai/traffic').Agent, dmg: number, byPlayer = true): void {
    this.trafficAgentMap.set(key, a);
    const res = this.carDamage.damage(key, { kind: 'traffic', x: a.x, y: 0, z: a.z, yaw: a.visYaw }, dmg);
    if (res.state === 'burning') {
      a.burning = true;
      if (res.justIgnited) {
        this.peds.alarm(a.x, a.z, 32); this.indPeds?.alarm(a.x, a.z, 32); this.portoPeds?.alarm(a.x, a.z, 32); this.auroraPeds?.alarm(a.x, a.z, 32);
        if (byPlayer && this.state === 'playing') this.hud.toast('VEÍCULO EM CHAMAS!<br><small>Afaste-se antes da explosão</small>', 2.2);
      }
    }
  }
  /** v1.3.0: aplica dano de tiro em carro estacionado (hitbox tag="carro"). */
  damageParkedCar(box: { id: string | number; minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }, dmg: number): void {
    const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2;
    const res = this.carDamage.damage(`p:${box.id}`, { kind: 'parked', x: cx, y: Math.max(0, box.minY), z: cz }, dmg);
    if (res.justIgnited) {
      this.peds.alarm(cx, cz, 32); this.indPeds?.alarm(cx, cz, 32);
      if (this.state === 'playing') this.hud.toast('VEÍCULO EM CHAMAS!<br><small>Afaste-se antes da explosão</small>', 2.2);
    }
  }
  /** v1.3.0: utilitário para testes/smoke — aplica dano ao carro de trânsito mais próximo do jogador. */
  damageNearestCar(dmg = 80): { key: string; state: string; hp: number; x: number; z: number } | null {
    const pl = this.player.pos; let best: { key: string; a: import('../ai/traffic').Agent; d: number } | null = null;
    for (const fl of this.allTrafficFleets()) {
      for (const a of fl.t.active) {
        const d = Math.hypot(a.x - pl.x, a.z - pl.z);
        if (!best || d < best.d) best = { key: `t:${fl.idx}:${a.id}`, a, d };
      }
    }
    if (!best) return null;
    this.damageTrafficCar(best.key, best.a, dmg, true);
    const e = this.carDamage.entries.get(best.key)!;
    return { key: best.key, state: e.state, hp: e.hp, x: best.a.x, z: best.a.z };
  }
  /** v1.3.0: atualiza fumaça, chamas, explosões, onda de choque e reação em cadeia dos veículos. */
  private updateCarExplosions(dt: number, vx: number, vz: number): void {
    for (const [key, a] of this.trafficAgentMap) {
      if (!a.active) { this.carDamage.remove(key); this.trafficAgentMap.delete(key); continue; }
      this.carDamage.syncPosition(key, a.x, 0, a.z, a.visYaw);
    }
    const { explosions, emitters, crackles } = this.carDamage.update(dt);
    for (const em of emitters) {
      if (Math.hypot(em.x - vx, em.z - vz) > 95) continue;
      if (em.state === 'burning') this.fx.fire(em.x, em.y, em.z, em.intensity, 3);
      else if (em.state === 'exploded') this.fx.smoke(em.x, em.y, em.z, 0.16, 2, 0.7);
      else this.fx.smoke(em.x, em.y, em.z, 0.36, 2, 0.45);
    }
    if (this.state === 'playing') {
      for (const cr of crackles) this.sfx.fireCrackle(Math.hypot(cr.x - vx, cr.z - vz));
    }
    for (const ev of explosions) {
      const a = this.trafficAgentMap.get(ev.key);
      if (a) { a.burning = false; a.wreck = true; a.speed = 0; }
      const p = new THREE.Vector3(ev.x, ev.y, ev.z);
      this.fx.explosion(p, ev.radius);
      const dist = Math.hypot(ev.x - vx, ev.z - vz);
      if (this.state === 'playing') {
        this.sfx.explosion(dist);
        if (dist < 32) this.camPunch = Math.min(1.4, this.camPunch + Math.max(0.15, (1 - dist / 32) * 1.15));
      }
      // Alarme e derrubada de pedestres próximos
      for (const pedSys of [this.peds, this.indPeds, this.portoPeds, this.auroraPeds]) {
        if (!pedSys) continue;
        pedSys.alarm(ev.x, ev.z, 45);
        for (const ped of pedSys.active) {
          if (ped.state !== 'down' && Math.hypot(ped.x - ev.x, ped.z - ev.z) < 5.2) pedSys.knockDown(ped, 'hit-car', ev.x, ev.z);
        }
      }
      // Dano em área em suspeitos, equipe e jogador
      const bh = this.tac?.applyBlast(ev.x, ev.z, ev.radius, ev.maxDamage) ?? 0;
      this.carDamage.stats.blastHits += bh;
      // Reação em cadeia em veículos vizinhos
      for (const fl of this.allTrafficFleets()) {
        for (const o of fl.t.active) {
          const ok = `t:${fl.idx}:${o.id}`; if (ok === ev.key || o.wreck) continue;
          const od = Math.hypot(o.x - ev.x, o.z - ev.z);
          if (od < ev.chainRadius) {
            this.trafficAgentMap.set(ok, o);
            const cd = ev.chainDamage * Math.max(0.25, 1 - od / ev.chainRadius);
            const cr = this.carDamage.damage(ok, { kind: 'traffic', x: o.x, y: 0, z: o.z, yaw: o.visYaw }, cd, true);
            if (cr.state === 'burning') o.burning = true;
          }
        }
      }
      this.replay?.mark('explosion', 'Veículo explodiu');
    }
    if (this.state === 'playing') {
      const warn = this.carDamage.nearestBurning(vx, vz, 13);
      this.hud.setCarWarning(warn);
    } else {
      this.hud.setCarWarning(null);
    }
  }
  enterCar(): void {
    this.mode = 'car'; this.camMode = this.camMode || 'cockpit'; this.aim = 0; this.aimToggled = false; this.weapon.cancelReload(); this.chaseInit = false; this.freeLook = { yaw: 0, pitch: 0 };
    this.district.collision.dynamic = []; this.sfx.door(); this.sfx.engineStart(); if (this.siren) this.sfx.siren(true);
    this.seat = 'driver';
    if (this.vehicle === this.blindado) { this.sfx.ding(); this.hud.toast(`BLINDADO UOE<br><small>Equipe embarcada · <b>${this.input.lastDevice === 'pad' ? 'D-pad ↑' : 'T'}</b> posto de atirador (motorista da equipe dirige)</small>`, 3.2); this.stage = Math.max(1, this.stage); }
    else if (this.stage === 0) { this.stage = 1; this.sfx.ding(); this.hud.toast(this.tac.active ? 'VIATURA UOE-01<br><small>Equipe embarcada · siga o GPS até a ocorrência</small>' : 'VIATURA UOE-01<br><small>Siga o GPS até os pontos de patrulha</small>', 3); }
    this.routeT = 0; this.routeFrom.x = 1e9;
    this.events.emit('enterCar', {});
  }
  /** Sai pela porta do motorista (esquerda); se bloqueada, tenta direita/trás/frente. */
  exitCar(force = false): boolean {
    const v = this.vehicle; if (!force && v.speed > 3) { this.hud.toast(`Reduza para sair d${this.vehicle === this.blindado ? 'o blindado' : 'a viatura'}`, 1.5); return false; }
    const col = this.district.collision; const S = v.spec; const sx = S.circleR + 0.75, fz0 = S.circleOff + S.circleR + 0.7;
    const cand: [number, number][] = [[-sx, 0.2], [sx, 0.2], [0, fz0], [0, -fz0], [-sx, fz0 * 0.7], [sx, fz0 * 0.7]];
    let placed = false;
    for (const [rx, fz] of cand) {
      const x = v.x + v.rightX * rx + v.fwdX * fz, z = v.z + v.rightZ * rx + v.fwdZ * fz;
      const gy = col.groundAt(x, z, 0.35, v.y + 1); if (Math.abs(gy - v.y) > 1.2) continue;
      if (col.query(x - 0.4, z - 0.4, x + 0.4, z + 0.4).some((b) => b.maxY > gy + 0.45 && b.minY < gy + 1.7 && b.minX < x + 0.4 && b.maxX > x - 0.4 && b.minZ < z + 0.4 && b.maxZ > z - 0.4)) continue;
      Object.assign(this.player.pos, { x, y: gy, z }); placed = true; break;
    }
    if (!placed && !force) { this.hud.toast('Saída bloqueada — use R para recuperar o veículo', 2); return false; }
    if (!placed) Object.assign(this.player.pos, { x: v.x, y: v.y + 0.2, z: v.z });
    this.player.vel = { x: 0, y: 0, z: 0 }; this.player.yaw = v.yaw; this.player.pitch = 0;
    this.mode = 'foot'; this.seat = 'driver'; this.camY = NaN; this.drive = { throttle: 0, brake: 0, steer: 0, handbrake: false }; this.sfx.engineStop(); this.sfx.door();
    v.vx = v.vz = 0; this.events.emit('exitCar', {}); return true;
  }
  recoverCar(): void {
    if (this.tac.sp.recoverInZone()) { this.chaseInit = false; this.stuckHint = false; this.hud.toast('Blindado recuperado na estrada do morro', 1.5); this.events.emit('recover', {}); return; }
    const v = this.vehicle; const rp = nearestRoadPoint(this.net, v.x, v.z); const road = (rp.axis === 'v' ? this.net.v : this.net.h)[rp.idx];
    const B = this.net.bounds - 10; let s = Math.max(-B, Math.min(B, rp.s));
    for (let k = 0; k < 12 && this.traffic.active.some((a) => Math.hypot(a.x - (rp.axis === 'v' ? road.c : s), a.z - (rp.axis === 'v' ? s : road.c)) < 7); k++) s += road.dir * 6;
    v.recover({ x: rp.axis === 'v' ? road.c : s, z: rp.axis === 'v' ? s : road.c, yaw: roadYaw(rp.axis, road.dir), y: 0 });
    this.chaseInit = false; this.stuckHint = false; this.hud.toast('Viatura recuperada', 1.5); this.events.emit('recover', {});
  }
  private updateDrive(dt: number): void {
    const inp = this.input, v = this.vehicle, s = this.settings;
    if (inp.pressed('seat') && v === this.blindado) {
      this.seat = this.seat === 'driver' ? 'gunner' : 'driver'; this.aim = 0; this.aimToggled = false; this.sfx.door(); this.player.pitch = 0; this.player.yaw = v.yaw;
      this.hud.toast(this.seat === 'gunner' ? 'POSTO DE ATIRADOR<br><small>O motorista da equipe dirige pela estrada · atire nos agressores (cuidado com moradores)</small>' : 'VOLANTE<br><small>Você dirige o blindado</small>', 2.4);
    }
    const gunner = this.seat === 'gunner' && v === this.blindado;
    if (gunner) this.drive = this.tac.sp.autopilot(dt);
    else {
      const kx = (inp.held('right') ? 1 : 0) - (inp.held('left') ? 1 : 0);
      this.drive = {
        throttle: Math.max(inp.held('forward') ? 1 : 0, inp.padValue(7)), brake: Math.max(inp.held('back') ? 1 : 0, inp.padValue(6)),
        steer: kx || inp.padMove[0], handbrake: inp.held('handbrake'),
      };
    }
    if (inp.pressed('interact')) { if (this.exitCar()) return; }
    if (gunner) { this.updateGunner(dt); }
    else if (inp.pressed('siren')) { this.siren = !this.siren; this.sfx.siren(this.siren); this.events.emit('siren', { on: this.siren }); }
    if (inp.pressed('horn')) this.sfx.horn();
    if (inp.pressed('camera')) { this.camMode = this.camMode === 'cockpit' ? 'chase' : 'cockpit'; this.chaseInit = false; }
    const outside = (Math.abs(v.x) > this.net.bounds - 1 || Math.abs(v.z) > this.net.bounds - 1) && !this.morro.inZone(v.x, v.z, 3) && !this.sectors.inZone(v.x, v.z, 2) && !this.porto?.inZone(v.x, v.z, 2) && !this.aurora?.inZone(v.x, v.z, 2);
    if ((!gunner && inp.pressed('recover')) || outside || v.y < -3) this.recoverCar();
    if (v.stuckTime > 2.5 && !this.stuckHint && !gunner) { this.stuckHint = true; this.hud.toast(`Viatura presa? <b>${inp.lastDevice === 'pad' ? 'D-pad ↓' : 'R'}</b> recupera`, 3); }
    const obstacles: Circle[] = this.dynamicNear(v.x, v.z, 30, false);
    v.update(dt, this.drive, this.district.collision, obstacles);
    const imp = v.lastImpact;
    if (imp && imp.speed > 2.2) {
      this.sfx.crash(imp.speed); this.shake = Math.min(1, imp.speed / 10);
      if (imp.tag === 'fugitivo') this.tac.onRam(imp.nx, imp.nz, imp.speed);
      if (imp.tag === 'transito') { let best = null as null | import('../ai/traffic').Agent, bd = 1e9; for (const a of this.traffic.active) { const d = Math.hypot(a.x - v.x, a.z - v.z); if (d < bd) { bd = d; best = a; } } if (best && bd < 6) this.traffic.bump(best); }
    }
    this.shake = Math.max(0, this.shake - dt * 2.5);
    // olhar livre (mouse/analógico direito), volta ao centro sozinho (no posto de atirador o olhar é do jogador)
    const sens = gunner ? 0 : s.sensitivity; const [lx, ly] = inp.padLook; const inv = s.invertY ? -1 : 1;
    this.freeLook.yaw -= inp.mouseDX * 0.0022 * sens + lx * 2.2 * dt; this.freeLook.pitch -= (inp.mouseDY * 0.0022 * sens + ly * 1.6 * dt) * inv;
    this.freeLook.yaw = THREE.MathUtils.clamp(this.freeLook.yaw, -1.9, 1.9); this.freeLook.pitch = THREE.MathUtils.clamp(this.freeLook.pitch, -0.6, 0.45);
    if (!inp.mouseDX && !lx) this.freeLook.yaw *= Math.max(0, 1 - dt * (v.speed > 3 ? 1.6 : 0.3));
    if (!inp.mouseDY && !ly) this.freeLook.pitch *= Math.max(0, 1 - dt * (v.speed > 3 ? 1.6 : 0.3));
    // o jogador acompanha a viatura (minimapa, GPS, pedestres)
    const pl = this.player; pl.pos.x = v.x; pl.pos.z = v.z; pl.pos.y = v.y; if (!gunner) pl.yaw = v.yaw + this.freeLook.yaw;
    this.updateCarCamera(dt);
    // som: marcha/rotação simuladas por faixas de velocidade
    const kmh = v.kmh; const bands = [0, 22, 45, 70, 100, 200]; let g = 1; while (g < bands.length - 1 && kmh > bands[g]) g++;
    const rpm = v.forwardSpeed < -0.3 ? Math.min(1, -v.forwardSpeed / v.spec.reverseMax) : THREE.MathUtils.clamp((kmh - bands[g - 1]) / (bands[g] - bands[g - 1]), 0, 1) * 0.75 + this.drive.throttle * 0.2;
    this.sfx.engineUpdate(rpm, this.drive.throttle, v.skid);
    this.range.update(dt, this.now); this.fx.update(dt);
    this.updateWorld(dt, v.x, v.z, v.fwdX, v.fwdZ);
    const gear = v.forwardSpeed < -0.3 ? 'R' : v.speed < 0.3 ? 'N' : `D${g}`;
    const w = this.weapon; const spreadPx = gunner ? (w.spread(this.aim, 0.3) / THREE.MathUtils.degToRad(this.camera.fov)) * innerHeight : 0;
    this.hud.update(dt, { objective: this.objectiveText(), mag: w.mag, reserve: w.reserve, weapon: w.def.name, status: gunner && w.phase === 'reloading' ? 'RECARREGANDO' : '', spreadPx, aim: gunner ? this.aim : 0, x: v.x, z: v.z, yaw: gunner ? pl.yaw : v.yaw, perf: s.showPerf ? this.perfText() : null, locked: !!document.pointerLockElement || inp.lastDevice === 'pad', playing: true });
    this.hudDrive = { kmh, gear, siren: this.siren, damage: v.damage };
  }
  /** Posto de atirador do blindado: olhar livre 360°, mira, recarga e tiro (a arma do jogador). */
  private updateGunner(dt: number): void {
    const inp = this.input, s = this.settings, pl = this.player; const w = this.weapon;
    const sens = s.sensitivity * (1 - this.aim * 0.35), inv = s.invertY ? -1 : 1; const [lx, ly] = inp.padLook; const curve = (x: number) => Math.sign(x) * x * x;
    pl.look(inp.mouseDX * 0.0022 * sens, inp.mouseDY * 0.0022 * sens * inv); pl.look(curve(lx) * 2.8 * sens * dt, curve(ly) * 2.0 * sens * dt * inv);
    pl.pitch = THREE.MathUtils.clamp(pl.pitch, -0.55, 0.9);
    const aimHeld = inp.held('aim'); if (s.aimToggle) { if (inp.pressed('aim')) this.aimToggled = !this.aimToggled; } else this.aimToggled = aimHeld;
    this.aim += ((this.aimToggled && w.phase !== 'reloading' ? 1 : 0) - this.aim) * Math.min(1, dt * 14);
    if (w.update(this.now, dt)) this.events.emit('reload', { weapon: w.def.id });
    if (w.shellTick !== w.shellHeard) { w.shellHeard = w.shellTick; this.sfx.shell(); }
    if (inp.keyPressed('Digit1')) this.switchWeapon(0); else if (inp.keyPressed('Digit2')) this.switchWeapon(1); else if (inp.keyPressed('Digit3')) this.switchWeapon(2);
    if (inp.pressed('reload') && w.startReload(this.now)) this.sfx.reload(w.mag === 0);
    if (!this.vm.switching) { const r = w.trigger(this.now, inp.held('fire')); if (r === 'fired') this.fire(); else if (r === 'empty') { this.sfx.dry(); if (w.startReload(this.now)) this.sfx.reload(true); } } else w.trigger(this.now, false);
    const rec = w.def.recoilRecover * dt; const dp = Math.min(Math.max(0, this.recoil.pitch), rec); this.recoil.pitch -= dp; pl.pitch -= dp * 0.6;
    this.vm.update(dt, { aim: this.aim, reload: w.reloadProgress(this.now), pump: w.pumpProgress(this.now), shell: w.shellReload, bob: 0, move: Math.min(1, this.vehicle.speed / 10) * 0.3, sprint: 0, crouch: 0, lookX: inp.mouseDX * 0.002 + lx * 0.05, lookY: inp.mouseDY * 0.002 + ly * 0.05, land: 0, headBob: s.headBob });
  }
  private hudDrive: { kmh: number; gear: string; siren: boolean; damage: number } | null = null;
  private updateCarCamera(dt: number): void {
    const v = this.vehicle, cam = this.camera; const sh = this.shake * 0.04; const bl = v === this.blindado;
    if (bl && this.seat === 'gunner') { // escotilha: cabeça acima do teto, olhar do jogador
      const pl = this.player; cam.position.set(v.x - v.fwdX * 0.6, v.y + 3.15 + (Math.random() - 0.5) * sh, v.z - v.fwdZ * 0.6);
      cam.rotation.set(0, 0, 0, 'YXZ'); cam.rotation.y = pl.yaw; cam.rotation.x = pl.pitch;
      const fov = this.hFovToV(this.settings.fov) * (1 - this.aim * (1 - this.weapon.def.adsFov)); if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
      return;
    }
    if (this.camMode === 'cockpit') {
      const lx = bl ? -0.55 : -0.38, ly = bl ? 2.1 : 1.26, lz = bl ? -0.15 : 0.42; // banco do motorista (esquerda)
      cam.position.set(v.x + v.rightX * lx + v.fwdX * -lz, v.y + ly + (Math.random() - 0.5) * sh, v.z + v.rightZ * lx + v.fwdZ * -lz);
      cam.rotation.set(0, 0, 0, 'YXZ'); cam.rotation.y = v.yaw + this.freeLook.yaw; cam.rotation.x = this.freeLook.pitch - 0.06 + v.pitch * 0.6; cam.rotation.z = -v.roll * 0.6;
    } else {
      const back = (bl ? 8.6 : 6.4) + v.speed * 0.06, up = bl ? 3.6 : 2.4; const yaw = v.yaw + this.freeLook.yaw;
      const tx = v.x + Math.sin(yaw) * back, tz = v.z + Math.cos(yaw) * back, ty = v.y + up;
      if (!this.chaseInit) { this.chase.set(tx, ty, tz); this.chaseInit = true; }
      const k = Math.min(1, dt * 6); this.chase.x += (tx - this.chase.x) * k; this.chase.y += (ty - this.chase.y) * k; this.chase.z += (tz - this.chase.z) * k;
      // não atravessar paredes: raio do carro até a câmera
      const o = this._v1.set(v.x, v.y + 1.6, v.z); const d = this._n.copy(this.chase).sub(o); const len = d.length(); d.normalize();
      const hit = this.district.collision.raycast(o, d, len, (b) => b.maxY > 1.2 && b.tag !== 'limite');
      cam.position.copy(hit ? o.addScaledVector(d, Math.max(1.2, hit.t - 0.3)) : this.chase);
      cam.position.y += (Math.random() - 0.5) * sh;
      cam.lookAt(v.x + v.fwdX * 2.5, v.y + 1.1 + this.freeLook.pitch * 3, v.z + v.fwdZ * 2.5);
    }
    const fov = this.hFovToV(this.settings.fov) * (1 + Math.min(0.08, this.vehicle.speed * 0.003));
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }
  /** Cadeia de objetivos do CP02 + GPS (rota no minimapa, seta/distância no HUD, feixe no mundo). */
  private updatePatrol(dt: number, prompt = ''): void {
    const L = this.layout; const pl = this.player; const px = pl.pos.x, pz = pl.pos.z;
    let target: { name: string; x: number; z: number; y?: number } | null = null;
    const camOn = !!this.campaign?.active; const tt = camOn ? this.campaign.gpsTarget() : this.tac.gpsTarget(); const occOn = !!tt || camOn;
    if (camOn) target = tt;
    else if (this.stage === 0) target = { name: 'Viatura UOE-01', x: this.vehicle.x, z: this.vehicle.z };
    else if (tt) target = tt;
    else if (this.stage <= L.pois.length) target = L.pois[this.stage - 1];
    if (target && !occOn && this.stage > 0 && Math.hypot(px - target.x, pz - target.z) < 8) {
      this.sfx.ding(); this.hud.toast(`PONTO VERIFICADO<br><small>${target.name} · ${this.stage}/${L.pois.length}</small>`, 2.6); this.events.emit('poi', { stage: this.stage });
      this.stage++; this.routeFrom.x = 1e9; target = this.stage <= L.pois.length ? L.pois[this.stage - 1] : null;
      if (!target) this.hud.toast('PATRULHA CONCLUÍDA<br><small>Bairro livre para exploração</small>', 4);
    }
    // rota: recalcula a cada 1 s ou quando o jogador anda 8 m
    this.routeT -= dt;
    if (target && this.stage > 0 && (this.routeT <= 0 || Math.hypot(px - this.routeFrom.x, pz - this.routeFrom.z) > 8)) {
      const viaMorro = !!this.tac.morroOp || this.morro.inZone(target.x, target.z, 1) || this.morro.inZone(px, pz, 1);
      this.gpsRoute = viaMorro ? this.tac.sp.gpsRoute(px, pz, target.x, target.z, this.mode === 'car') : route(this.net, px, pz, target.x, target.z, this.mode === 'car').points; this.routeT = 1; this.routeFrom = { x: px, z: pz };
    } else if (!target || this.stage === 0) this.gpsRoute = null;
    let gps: { name: string; dist: number; rel: number } | null = null;
    if (target) {
      let nx = target.x, nz = target.z, dist = Math.hypot(px - target.x, pz - target.z);
      if (this.gpsRoute) { dist = 0; let prev: [number, number] = [px, pz]; let picked = false; for (const pt of this.gpsRoute.slice(1)) { dist += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]); prev = pt; if (!picked && Math.hypot(pt[0] - px, pt[1] - pz) > 6) { nx = pt[0]; nz = pt[1]; picked = true; } } }
      const camYaw = this.mode === 'car' ? this.vehicle.yaw + this.freeLook.yaw : pl.yaw;
      let rel = Math.atan2(-(nx - px), -(nz - pz)) - camYaw; while (rel > Math.PI) rel -= Math.PI * 2; while (rel < -Math.PI) rel += Math.PI * 2;
      gps = { name: target.name, dist, rel };
    }
    this.beam.visible = !!target && this.stage > 0; if (target && this.stage > 0) { this.beam.position.set(target.x, (target.y ?? 0) + 0.05, target.z); const m = (this.beam.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial; m.opacity = 0.22 + Math.sin(this.simTime * 3) * 0.08; }
    const markers = [{ x: this.vehicle.x, z: this.vehicle.z, color: '#ffffff', r: this.mode === 'car' ? 0 : 4 }];
    if (target && this.stage > 0) markers.push({ x: target.x, z: target.z, color: '#f0b040', r: 5 });
    const drive = this.mode === 'car' ? this.hudDrive : null;
    this.hud.extra({ sub: this.subText(), gps, drive, prompt, route: this.gpsRoute, markers: markers.filter((m) => m.r > 0) });
  }
  objectiveText(): string {
    const n = this.layout.pois.length;
    const o = this.tac.occ;
    if (this.campaign?.active) return this.campaign.objective().title;
    if (this.tac.active || o.phase === 'failed') return o.objective().title;
    if (this.stage === 0) return 'Entre na viatura UOE-01 no pátio do batalhão';
    if (this.stage <= n) return `Patrulha: siga o GPS até ${this.layout.pois[this.stage - 1].name} (${this.stage}/${n})`;
    return 'Patrulha concluída. Explore a Vila Esperança (Esc: pausa)';
  }
  private subText(): string {
    const total = this.range.targets.length; const o = this.tac.occ;
    if (this.campaign?.active) { const cs = this.campaign.objective().sub; const os = this.tac.active ? o.objective().sub : ''; return (cs && os && (cs.includes(os) || os.includes(cs)) ? (cs.length >= os.length ? cs : os) : [cs, os].filter(Boolean).join(' · ')) || 'Siga o GPS'; }
    const occ = this.tac.active || o.phase === 'failed' ? (o.phase === 'dispatch' && this.stage === 0 ? 'Armário (E) perto do spawn · depois entre na viatura UOE-01' : o.objective().sub) + ' · ' : '';
    return `${occ}Estande ${this.hitIds.size}/${total}${this.conduct ? ` · Conduta: ${this.conduct} registro${this.conduct > 1 ? 's' : ''}` : ''}`;
  }
  private makeBeam(): THREE.Group {
    const g = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color: 0xf0b040, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 60, 16, 1, true), m); beam.position.y = 30; g.add(beam);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.2, 32), new THREE.MeshBasicMaterial({ color: 0xf0b040, transparent: true, opacity: 0.55, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.2; g.add(ring);
    g.visible = false; return g;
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
      `carros ${this.visibleActors.cars}/${this.traffic.active.length}  ·  pedestres ${this.visibleActors.peds}/${this.peds.active.length}  ·  equipe/ocorrência ${this.visibleActors.tac}\n` +
      `pos ${p.x.toFixed(1)} ${p.y.toFixed(2)} ${p.z.toFixed(1)}`;
  }
}
