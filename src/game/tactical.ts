/** CP03/CP04 — Combate, equipe e missões: armário, vida/proteção, suspeitos, rendição/prisão, três bots com navegação em grade,
 *  granada de luz, kit médico, ocorrência de teste, relatório. Integra os módulos puros ao jogo (Three.js + DOM). */
import * as THREE from 'three';
import type { Game } from './Game';
import { Rng } from '../util/rng';
import { Vitals } from '../combat/status';
import { hitZone, ZONE_MUL, type HitZone, damageAngle, intensityParams } from '../combat/gunplay';
import { applyAdaptive } from './adaptiveDifficulty';
import { FF_SITES } from './firefight';
import { allowedPrimary, allowedArmor, allowedProfiles, caps } from '../career/career';
import { type Loadout, loadLoadout, saveLoadout, weaponIds, armorValue, speedMul, HANDCUFFS, PRIMARY_LABEL, ARMOR_LABEL, PROFILE_LABEL, } from '../combat/loadout';
import { WEAPONS, weaponById, type WeaponDef } from '../combat/weapons';
import { makeActor, los, freeSpot, type Actor, type Target, EYE } from '../ai/tactical';
import { type Suspect, type SuspectEvent, type SuspectCtx, updateSuspect, yellAt, canCuff, cuff, stun, hitSuspect, isThreat, isSubdued, frisk, release, tackle, limp, SUSPECT_DMG } from '../ai/suspects';
import { Squad, type Bot, type Victim, type SquadEvent, ORDER_LABEL, STATE_LABEL } from '../ai/squad';
import { Occurrence, type Evidence, type EncKind, ENC_ORDER, ENC_LABEL } from '../missions/occurrence';
import { EVENT_LABEL, EVENT_HINT, type EventSub } from '../missions/streetEvents';
import { dispatchDelay } from '../career/regions';
import type { Incident as Site } from '../world/layout';
import { NavGrid } from '../ai/navgrid';
import { FleeCar, type FleeEvent } from '../ai/fleeCar';
import { buildGalpao, openGalpao, closeGalpao, type Galpao } from '../world/galpao';
import { OrderWheel, type WheelId } from '../ui/wheel';
import { carGeo } from '../world/props';
import type { Incident } from '../world/layout';
import { roadYaw } from '../ai/traffic';
import { PedView, POSES, OUTFIT, type PersonLike } from '../ai/pedView';
import { rayCircles } from '../world/collision';
import { SIDEWALK_H } from '../world/layout';
import { MorroOp } from '../missions/morroOp';
import { SpecialOp } from './special';
import { type Gangster, yellGangster } from '../ai/gangster';
import type { Row } from '../ui/menu';

const SQUAD_LOOK = [{ skin: 0xc68642, name: 'Sgt. Vidal' }, { skin: 0x8d5524, name: 'Cb. Nunes' }, { skin: 0xe0ac69, name: 'Sd. Prado' }];
type Cand = { kind: 'armory' | 'cuff' | 'revive' | 'attend' | 'secure' | 'frisk' | 'release' | 'tackle' | 'door' | 'bed' | 'wardrobe' | 'locker'; label: string; hold: number; ref: Actor | Evidence | null; d: number };
interface Grenade { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; t: number; live: boolean; }

export class Tactical {
  loadout: Loadout; vitals = new Vitals(100, 50, true); flashbangs = 2; medkits = 1; cuffs = HANDCUFFS;
  squad!: Squad; occ!: Occurrence; rng = new Rng(4242);
  private actorView!: PedView; pmGuards: PersonLike[] = []; private gunView!: THREE.InstancedMesh; private evView!: THREE.InstancedMesh; private armory!: THREE.Group; armoryPos = { x: 0, z: 0 }; /** CP08: vezes que o jogador confirmou o armário */ armoryUses = 0;
  private grenades: Grenade[] = []; private white = 0; private hurt = 0; private yellCd = 0; private noise: { x: number; z: number; r: number } | null = null;
  private hold: { ref: unknown; t: number } | null = null; private frustum = new THREE.Frustum(); private pv = new THREE.Matrix4();
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private v = new THREE.Vector3(); private s1 = new THREE.Vector3(1, 1, 1);
  private hudT = 0; private sevents: SuspectEvent[] = []; private qevents: SquadEvent[] = []; private reportShown = false;
  stats = { yells: 0, surrenders: 0, cuffs: 0, flashes: 0, holdFire: 0, teleports: 0, frisks: 0, tackles: 0, rams: 0, pits: 0, wheel: 0, botFlashes: 0 };
  // ---- CP04 ----
  nav!: NavGrid; galpao: Galpao | null = null; flee: FleeCar | null = null; wheel!: OrderWheel; kind: EncKind = ENC_ORDER[0]; encIdx = 0;
  nextDispatchT = -1; private chaseSite!: Incident & { yaw: number }; fleeMesh!: THREE.Mesh; private fleeLights!: { mesh: THREE.Mesh; col: THREE.BufferAttribute; side: Float32Array }; private farT = 0; private breachT = -1; private botDownT = [0, 0, 0];
  lastWheel: WheelId | null = null; navMs = 0; /** CP10 */ legHits = 0; private prevPhase = 'dispatch';
  // ---- CP05 ----
  sp!: SpecialOp;
  get morroOp(): MorroOp | null { return this.occ instanceof MorroOp ? this.occ : null; }
  /** Grade de navegação ativa: a do morro quando o jogador está nele. */
  navFor(x: number, z: number): NavGrid { return this.g.morro.inZone(x, z, -2) ? this.g.morro.nav : this.nav; }
  get bounds(): number { const p = this.g.player.pos; return this.morroOp || this.g.morro.inZone(p.x, p.z, 8) || this.g.sectors?.inZone(p.x, p.z, 8) || this.g.porto?.inZone(p.x, p.z, 8) || this.g.aurora?.inZone(p.x, p.z, 8) ? 400 : this.g.net.bounds - 3; }
  constructor(private g: Game) { this.loadout = loadLoadout(); }

  init(): void {
    const g = this.g, L = g.layout, col = g.district.collision;
    // galpão com interior (prisão com resistência)
    const gb = L.buildings.find((b) => b.special === 'galpao');
    if (gb) { this.galpao = buildGalpao(gb, L.galpao, col); g.scene.add(this.galpao.group); }
    this.chaseSite = this.pickChaseSite();
    const props = [...new Occurrence(L.incident, 77, SIDEWALK_H, 'assalto').props(), ...(gb ? new Occurrence(L.galpao, 77, SIDEWALK_H, 'resistencia').props() : [])];
    for (const p of props) {
      col.addRect(p.x - p.w / 2, p.z - p.d / 2, p.x + p.w / 2, p.z + p.d / 2, 0, SIDEWALK_H + p.h, 'caixote');
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), new THREE.MeshStandardMaterial({ color: 0x7a5a32, roughness: 0.9 }));
      mesh.position.set(p.x, SIDEWALK_H + p.h / 2, p.z); mesh.castShadow = true; mesh.receiveShadow = true; g.scene.add(mesh);
    }
    // armário do batalhão: ponto livre perto do spawn
    const sp = L.spawn; let ap = { x: sp.x + 2.2, z: sp.z + 1.2 };
    for (const [dx, dz] of [[2.2, 1.2], [-2.2, 1.2], [2.5, -1], [-2.5, -1], [0, 2.5]]) { if (freeSpot(col, sp.x + dx, sp.z + dz, 0.9)) { ap = { x: sp.x + dx, z: sp.z + dz }; break; } }
    this.armoryPos = ap; this.armory = this.makeArmory(); this.armory.position.set(ap.x, col.groundAt(ap.x, ap.z, 0.3, 1), ap.z); this.armory.rotation.y = Math.atan2(sp.x - ap.x, sp.z - ap.z); g.scene.add(this.armory);
    col.addRect(ap.x - 0.45, ap.z - 0.45, ap.x + 0.45, ap.z + 0.45, 0, 2, 'armario');
    // equipe
    const bots = SQUAD_LOOK.map((l, i) => { const a = makeActor(10 + i, 'officer', l.name, sp.x + (i - 1) * 1.2, sp.z + 2.5 + i * 0.8, { skin: l.skin, shirt: OUTFIT.uoe.shirt, pants: OUTFIT.uoe.pants, hair: OUTFIT.uoe.hair }, 100, 50); a.look = OUTFIT.uoe.look; a.gear = OUTFIT.uoe.gear; a.build = 1.02 + i * 0.03; return Squad.makeBot(a, i); }); // v0.7.4: farda tática da UOE
    this.squad = new Squad(bots); this.squad.resetTrail(sp.x, sp.z);
    // v0.7.4: dois PMs de farda azul na guarita do batalhão (mostram a diferença PM × UOE)
    { const gate = L.buildings.find((b) => b.special === 'batalhao'); const gx = sp.x + 3.2, gz = sp.z - 3.5; void gate;
      this.pmGuards = [0, 1].map((k) => ({ id: 900 + k, active: true, x: gx + k * 1.3, y: col.groundAt(gx + k * 1.3, gz, 0.3, 1), z: gz, yaw: Math.PI * (k ? 0.85 : 1.15), speed: 0, phase: k * 2, height: 0.98 + k * 0.05, skin: k ? 0x8d5524 : 0xe0ac69, shirt: OUTFIT.pm.shirt, pants: OUTFIT.pm.pants, hair: OUTFIT.pm.hair, look: OUTFIT.pm.look, gear: OUTFIT.pm.gear, build: 1 + k * 0.1, pose: 'walk' as const }));
    }
    g.career.buildWorld(); // CP06: residência (interior) antes da grade
    // grade de navegação (depois de toda a colisão estática); porta do galpão começa fechada
    if (this.galpao) openGalpao(this.galpao); // células da porta entram na grade; o bloqueio é dinâmico
    const t0 = performance.now(); this.nav = NavGrid.fromCollision(col, L.bounds, 1, 0.3); this.navMs = performance.now() - t0;
    this.setDoor(false);
    // carro do fugitivo (1 draw call, só visível na perseguição)
    this.fleeMesh = new THREE.Mesh(carGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x8c1d1d, roughness: 0.4, metalness: 0.3 })); this.fleeMesh.castShadow = true; this.fleeMesh.visible = false; g.scene.add(this.fleeMesh);
    { // v1.1.0: setas traseiras e luz de freio do carro fugitivo (1 draw call, só visível na perseguição)
      const lg = new THREE.BoxGeometry(1.55, 0.14, 0.08).toNonIndexed(); const n = lg.attributes.position.count;
      const col = new THREE.BufferAttribute(new Float32Array(n * 3), 3); lg.setAttribute('color', col);
      const side = new Float32Array(n); for (let i = 0; i < n; i++) side[i] = lg.attributes.position.getX(i) < 0 ? -1 : 1;
      const lm = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })); lm.position.set(0, 0.72, 2.08); this.fleeMesh.add(lm);
      this.fleeLights = { mesh: lm, col, side };
    }
    this.wheel = new OrderWheel(document.body); this.sp = new SpecialOp(g, this);
    this.occ = this.makeOcc(this.kind);
    // render: 1 InstancedMesh para todos os atores (≤ 12), armas e provas instanciadas
    this.actorView = new PedView(40); g.scene.add(this.actorView.mesh);
    const gunGeo = new THREE.BoxGeometry(0.05, 0.08, 0.36); gunGeo.translate(0, 0, -0.08);
    const metal = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.45, metalness: 0.6 });
    this.gunView = new THREE.InstancedMesh(gunGeo, metal, 40); this.gunView.frustumCulled = false; this.gunView.count = 0; g.scene.add(this.gunView);
    const evGeo = new THREE.BoxGeometry(0.06, 0.12, 0.3); this.evView = new THREE.InstancedMesh(evGeo, new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.4, metalness: 0.6, emissive: 0x3a2400 }), 24); this.evView.frustumCulled = false; this.evView.count = 0; g.scene.add(this.evView);
    const gm = new THREE.MeshStandardMaterial({ color: 0x3d4a3a, roughness: 0.6, metalness: 0.3 });
    for (let i = 0; i < 2; i++) { const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 8), gm); mesh.visible = false; g.scene.add(mesh); this.grenades.push({ mesh, pos: new THREE.Vector3(), vel: new THREE.Vector3(), t: 0, live: false }); }
    this.applyLoadout(false);
  }
  private makeArmory(): THREE.Group {
    const grp = new THREE.Group(); const steel = new THREE.MeshStandardMaterial({ color: 0x55606a, roughness: 0.5, metalness: 0.6 }); const dark = new THREE.MeshStandardMaterial({ color: 0x23282c, roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.95, 0.55), steel); body.position.y = 0.975; body.castShadow = true; grp.add(body);
    for (const x of [-0.22, 0.22]) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.8, 0.02), steel); d.position.set(x, 0.98, 0.285); grp.add(d); const h = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.03), dark); h.position.set(x * 0.25, 1.05, 0.305); grp.add(h); }
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d')!; x.fillStyle = '#e0a23a'; x.fillRect(0, 0, 256, 64); x.fillStyle = '#111'; x.font = 'bold 30px sans-serif'; x.textAlign = 'center'; x.fillText('ARMÁRIO · UOE', 128, 43);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.2), new THREE.MeshBasicMaterial({ map: t })); sign.position.set(0, 1.75, 0.3); grp.add(sign);
    return grp;
  }
  /** Equipa: armas na ordem 1/2/3, proteção, utilitários, peso → velocidade. */
  applyLoadout(toast = true): void {
    const g = this.g, l = this.loadout;
    g.setWeapons(weaponIds(l));
    this.vitals = new Vitals(100, armorValue(l), l.helmet); this.flashbangs = l.flashbangs; this.medkits = l.medkits; this.cuffs = HANDCUFFS;
    g.player.speedMul = speedMul(l);
    if (toast) { g.hud.toast(`EQUIPAMENTO ATUALIZADO<br><small>${weaponIds(l).map((id) => weaponById(id).name).join(' · ')}</small>`, 3); g.sfx.reload(false); }
  }
  get playerAlive(): boolean { return this.vitals.alive; }
  vmIndex(def: WeaponDef): number { return WEAPONS.indexOf(def); }

  // ---------- armário ----------
  openArmory(home = false, keep?: Loadout): void {
    const g = this.g; const cr = g.career; const d: Loadout = keep ?? { ...this.loadout };
    const prim = allowedPrimary(cr.c), arm = allowedArmor(cr.c), profs = allowedProfiles(cr.c), cp = caps(cr.c);
    const cyc = <T,>(arr: T[], v: T, k: number) => arr[(Math.max(0, arr.indexOf(v)) + k + arr.length) % arr.length];
    const lock = (n: number) => (n > 0 ? ` <small>+${n} na loja</small>` : '');
    const rows: Row[] = [
      { id: 'prim', label: 'Arma principal' + lock(4 - prim.length), value: () => PRIMARY_LABEL[d.primary], left: () => { d.primary = cyc(prim, d.primary, -1); g.menu.refreshValues(); }, right: () => { d.primary = cyc(prim, d.primary, 1); g.menu.refreshValues(); } },
      { id: 'll', label: 'Menos letal (ET-1 Sabiá)', value: () => (d.lessLethal ? 'Sim' : 'Não'), left: () => { d.lessLethal = !d.lessLethal; g.menu.refreshValues(); }, right: () => { d.lessLethal = !d.lessLethal; g.menu.refreshValues(); } },
      { id: 'vest', label: 'Colete' + lock(3 - arm.length), value: () => ARMOR_LABEL[d.armor], left: () => { d.armor = cyc(arm, d.armor, -1); g.menu.refreshValues(); }, right: () => { d.armor = cyc(arm, d.armor, 1); g.menu.refreshValues(); } },
      { id: 'helm', label: 'Capacete', value: () => (d.helmet ? 'Sim' : 'Não'), left: () => { d.helmet = !d.helmet; g.menu.refreshValues(); }, right: () => { d.helmet = !d.helmet; g.menu.refreshValues(); } },
      { id: 'flash', label: `Granadas de luz (GL-1) <small>máx. ${cp.flash}</small>`, value: () => String(d.flashbangs), left: () => { d.flashbangs = Math.max(0, d.flashbangs - 1); g.menu.refreshValues(); }, right: () => { d.flashbangs = Math.min(cp.flash, d.flashbangs + 1); g.menu.refreshValues(); } },
      { id: 'med', label: `Kits médicos <small>máx. ${cp.med}</small>`, value: () => String(d.medkits), left: () => { d.medkits = Math.max(0, d.medkits - 1); g.menu.refreshValues(); }, right: () => { d.medkits = Math.min(cp.med, d.medkits + 1); g.menu.refreshValues(); } },
      { id: 'prof', label: 'Perfil da equipe' + lock(2 - profs.length), value: () => PROFILE_LABEL[d.profile].split(' (')[0], left: () => { d.profile = cyc(profs, d.profile, -1); g.menu.refreshValues(); }, right: () => { d.profile = cyc(profs, d.profile, 1); g.menu.refreshValues(); } },
      { id: 'speed', label: 'Mobilidade', value: () => `${Math.round(speedMul(d) * 100)}%` , left: () => {}, right: () => {} },
      { id: 'ok', label: 'Confirmar e equipar', confirm: () => { this.armoryUses++; this.loadout = d; cr.c.loadout = { ...d }; saveLoadout(d); this.applyLoadout(true); void cr.save('Equipamento salvo', false); g.resumeGame(); } },
      ...(home ? [] : [{ id: 'shop', label: 'Loja do batalhão (equipamento, viatura, roupas)', confirm: () => cr.openShop(() => this.openArmory(false, d)) }]),
      { id: 'cancel', label: 'Cancelar', confirm: () => g.resumeGame() },
    ];
    g.openScreen(() => g.menu.showCustom('armory', home ? '<h2>Armário pessoal</h2>' : '<h2>Armário do batalhão</h2>', `<p class="hint">${cr.rankName} · ${cr.c.pr} PR · R$ ${cr.c.money.toLocaleString('pt-BR')} · algemas: ${HANDCUFFS} (fixo) · rádio, lanterna e câmera corporal sempre inclusos · ◀ ▶ altera</p>`, rows, () => g.resumeGame()));
  }

  // ---------- simulação ----------
  private targets(): Target[] {
    const g = this.g, p = g.player.pos; const inCar = g.mode === 'car';
    const t: Target[] = [{ id: 0, x: p.x, y: inCar ? g.vehicle.y + (g.seat === 'gunner' ? 1.9 : 0) : p.y, z: p.z, alive: this.vitals.alive, crouch: inCar ? g.seat === 'gunner' : g.player.crouching, moving: g.player.horizontalSpeed > 1.5, isPlayer: true }];
    for (const b of this.squad.bots) if (b.active && b.state !== 'down') t.push({ id: 1 + b.slot, x: b.x, y: b.y, z: b.z, alive: true, crouch: b.pose === 'crouchAim', moving: b.speed > 1, isPlayer: false });
    return t;
  }
  sctx(): SuspectCtx { const i = this.g.settings.intensity; const c: SuspectCtx = { world: this.g.district.collision, rng: this.rng, targets: this.targets(), bounds: this.bounds, noise: this.noise }; if (i || this.g.firefight?.active) c.act = intensityParams(this.g.firefight?.active ? (i === 'intenso' ? 'intenso' : 'acao') : i); return c; }
  private inView = (x: number, z: number): boolean => { const c = this.g.camera.position; if (Math.hypot(x - c.x, z - c.z) > 45) return false; return this.frustum.containsPoint(this.v.set(x, 1, z)); };

  update(dt: number): void {
    const g = this.g, pl = g.player, occ = this.occ; const inCar = g.mode === 'car';
    this.pv.multiplyMatrices(g.camera.projectionMatrix, g.camera.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.pv);
    this.white = Math.max(0, this.white - dt * 0.45); this.hurt = Math.max(0, this.hurt - dt * 1.6); this.yellCd -= dt;
    if (!inCar) this.squad.pushTrail(pl.pos.x, pl.pos.z); else { this.squad.resetTrail(g.vehicle.x, g.vehicle.z); if (this.wheel.open) this.wheel.cancel(); }
    // sirene perto do local alerta os suspeitos
    const cc = this.center();
    if (inCar && g.siren && occ.kind !== 'resistencia' && Math.hypot(g.vehicle.x - cc.x, g.vehicle.z - cc.z) < 55) this.noise = { x: g.vehicle.x, z: g.vehicle.z, r: 80 };
    // próximo chamado do rádio
    if (this.nextDispatchT > 0 && g.career.onDuty) { this.nextDispatchT -= dt; if (this.nextDispatchT <= 0) { const ff = g.firefight; const ch = intensityParams(g.settings.intensity).armedChance * 0.5; if (ff && !g.campaign?.active && ch > 0 && this.rng.next() < ch) ff.start(FF_SITES[this.rng.int(0, FF_SITES.length - 1)], false); else this.dispatchNext(); } }
    // CP07: evento de rua presenciado na patrulha (antes do próximo chamado)
    const wl = g.world; if (wl && wl.eventT > 0 && g.career.onDuty && !this.active) { wl.eventT -= dt; if (wl.eventT <= 0) this.startEvent(); }
    if (occ.kind === 'evento' && occ.phase === 'report' && !this.reportShown) { this.submitReport(); return; } // relatório pelo rádio
    this.updateChase(dt);
    if (this.breachT > 0) { this.breachT -= dt; if (this.breachT <= 0) { if (this.morroOp) this.sp.breachGate('A equipe arrombou o portão'); else this.openDoor('A equipe arrombou a porta'); } }
    const near = Math.hypot(pl.pos.x - cc.x, pl.pos.z - cc.z) < 130;
    const sctx = this.sctx(); this.sevents.length = 0;
    if (this.morroOp) this.sp.update(dt);
    else if (near && (occ.phase === 'onsite' || occ.phase === 'report')) for (const s of occ.suspects) updateSuspect(s, dt, sctx, this.sevents); // no despacho ficam no roteiro (tiros no estande não espantam)
    else if (near) for (const s of occ.suspects) if (s.state === 'cuffed' || s.state === 'kneel' || s.state === 'down') updateSuspect(s, dt, sctx, this.sevents);
    this.noise = null;
    for (const e of this.sevents) this.onSuspectEvent(e);
    // equipe
    const civ: { x: number; z: number }[] = []; for (const pd of g.peds.active) if (pd.state !== 'down' && Math.abs(pd.x - pl.pos.x) < 40 && Math.abs(pd.z - pl.pos.z) < 40) civ.push(pd);
    this.qevents.length = 0;
    this.squad.update(dt, { world: g.district.collision, rng: this.rng, bounds: this.bounds, player: { x: inCar ? g.vehicle.x : pl.pos.x, y: inCar ? g.vehicle.y : pl.pos.y, z: inCar ? g.vehicle.z : pl.pos.z, yaw: inCar ? g.vehicle.yaw : pl.yaw, alive: this.vitals.alive, inCar },
      suspects: occ.suspects, victims: occ.victims, civilians: civ, suspectCtx: sctx, profile: this.loadout.profile, inView: this.inView, nav: this.navFor(inCar ? g.vehicle.x : pl.pos.x, inCar ? g.vehicle.z : pl.pos.z), levels: g.interiors ? (bx, by, bz, tx, ty, tz) => g.interiors.stairLink(bx, by, bz, tx, ty, tz) : undefined }, this.qevents);
    for (const e of this.qevents) this.onSquadEvent(e);
    this.updateGrenades(dt);
    // ocorrência
    // policial ferido sem socorro por muito tempo = falha
    this.squad.bots.forEach((b, i) => { this.botDownT[i] = b.state === 'down' ? this.botDownT[i] + dt : 0; if (this.botDownT[i] > 45 && this.active) occ.fail(`Policial ferido sem socorro: ${b.name}.`); });
    occ.update(dt, pl.pos.x, pl.pos.z, this.vitals.alive);
    // mudança de fase detectada entre quadros (falhas podem vir de fora do update: viatura, fuga do carro, jogador abatido)
    if (this.prevPhase !== occ.phase) { this.prevPhase = occ.phase; this.onPhase(occ.phase); }
  }
  private onPhase(ph: string): void {
    const g = this.g;
    if (ph === 'onsite') { const k = this.occ.kind; g.sfx.radio(); g.hud.toast(`${k === 'morro' ? 'LARGO DA ENTRADA' : 'NO LOCAL'}<br><small>${k === 'morro' ? 'Desembarque e suba pelos becos com a equipe · cuidado com os moradores' : k === 'perseguicao' ? 'Veículo à vista · aproxime-se' : k === 'abordagem' ? 'Aborde: comando verbal (F), revista (E)' : k === 'resistencia' ? 'Empilhe na porta (Tab → Empilhar) e entre' : 'Identifique ameaças pelo comportamento'}</small>`, 3.5); }
    else if (ph === 'report') { g.sfx.ding(); g.hud.toast(this.morroOp ? `${this.morroOp.outcome === 'capture' ? 'DONO DO MORRO CAPTURADO' : 'DONO DO MORRO NEUTRALIZADO'}<br><small>Área segura · relatório pelo rádio</small>` : 'LOCAL SEGURO<br><small>Volte à viatura e envie o relatório</small>', 3.5); }
    else if (ph === 'failed' && !g.campaign?.active) { g.sfx.radio(); this.showReport(); } // CP08: na campanha quem mostra a falha é a missão
  }
  private shooterPos(a: Actor): THREE.Vector3 { const f = -Math.sin(a.yaw), z = -Math.cos(a.yaw); return new THREE.Vector3(a.x + f * 0.5 + Math.cos(a.yaw) * 0.12, a.y + (a.pose === 'crouchAim' ? 1.05 : 1.38) * a.height, a.z + z * 0.5 - Math.sin(a.yaw) * 0.12); }
  /** Disparo de NPC: a viatura bloqueia (corrige balas atravessando o carro). */
  private npcShot(from: THREE.Vector3, to: THREE.Vector3, hit: boolean, kind: string, dmg = 0): boolean {
    const g = this.g; const d = this.v.copy(to).sub(from); const len = d.length(); d.normalize();
    const vc = rayCircles(from, d, len, g.vehicle.circles(), g.vehicle.y + 0.15);
    let end = to.clone(); let ok = hit;
    const tc = g.rayTraffic(from, d, vc !== null ? vc : len);
    if (tc && tc.t < len - 0.3) { end = from.clone().addScaledVector(d, tc.t); ok = false; g.fx.impact(end, d.clone().negate(), true); g.damageTrafficCar(tc.key, tc.agent, Math.max(14, dmg || 18), false); }
    else if (vc !== null && vc < len - 0.3) { end = from.clone().addScaledVector(d, vc); ok = false; g.fx.impact(end, d.clone().negate(), true); if (dmg && hit && g.mode === 'car') { g.vehicle.hitBullet(dmg); this.sp.stats.vehicleHits++; if (Math.random() < 0.3) g.sfx.thud(); } }
    else if (!hit) end.add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.3) * 1.2, (Math.random() - 0.5) * 1.6));
    g.fx.tracer(from, end, kind !== 'squad'); g.fx.muzzle(from); g.sfx.shotAt(kind, from.distanceTo(g.camera.position));
    return ok;
  }
  handleSuspectEvent(e: SuspectEvent): void { this.onSuspectEvent(e); }
  makeNoise(x: number, z: number, r: number): void { this.noise = { x, z, r }; }
  restoreVitals(hp: number, armor: number, flash: number, med: number, cuffs: number): void { this.vitals = new Vitals(100, armor, this.loadout.helmet); this.vitals.hp = hp; this.flashbangs = flash; this.medkits = med; this.cuffs = cuffs; this.white = 0; this.hurt = 0; }
  afterRestore(): void { this.prevPhase = this.occ.phase; this.reportShown = false; this.botDownT = [0, 0, 0]; this.releaseHold(); this.wheel.cancel(); for (const gr of this.grenades) { gr.live = false; gr.mesh.visible = false; } }
  private onSuspectEvent(e: SuspectEvent): void {
    const g = this.g, occ = this.occ;
    if (e.type === 'shot') {
      const tp = new THREE.Vector3(e.target.x, e.target.y + (e.target.crouch ? 0.9 : 1.3), e.target.z);
      e.s.recoil = 1;
      const hit = this.npcShot(this.shooterPos(e.s), tp, e.hit, 'cr5', e.dmg);
      g.peds.alarm(e.s.x, e.s.z, 40); g.interiors?.alarm(e.s.x, e.s.z, 30);
      if (!hit) { if (e.target.isPlayer) g.sfx.whiz(); return; }
      if (e.target.isPlayer) { const p = g.player.pos; g.hud.damageFrom(damageAngle(p.x, p.z, g.player.yaw, e.s.x, e.s.z)); g.camPunch = Math.min(1, g.camPunch + 0.5); }
      if (e.target.isPlayer && (g.mode === 'foot' || g.seat === 'gunner')) { this.vitals.damage(e.dmg * (g.mode === 'car' ? 0.4 : 1)); /* escotilha: escudo protege o atirador */ this.hurt = Math.min(1, this.hurt + 0.55); g.sfx.hurt(); if (!this.vitals.alive) this.playerDown(); }
      else { const b = this.squad.bots[e.target.id - 1]; if (b) { b.vitals.damage(e.dmg); if (!b.vitals.alive) { occ.conduct.botsDown++; g.hud.toast(`${b.name.toUpperCase()} FERIDO<br><small>Segure E perto dele para socorrer</small>`, 2.5); } } }
    } else if (e.type === 'drop') { const y = g.district.collision.groundAt(e.x, e.z, 0.2, e.s.y + 0.6); occ.addEvidence(e.x, y, e.z); }
    else if (e.type === 'surrender') { this.stats.surrenders++; this.g.replay?.mark('surrender', 'Suspeito se rendeu'); g.hud.toast('SUSPEITO SE RENDEU<br><small>Aproxime-se e segure E para algemar</small>', 2.5); }
    else if (e.type === 'escaped') { g.hud.toast('SUSPEITO FUGIU', 2); occ.note(`${e.s.name} fugiu.`); }
  }
  private onSquadEvent(e: SquadEvent): void {
    const g = this.g;
    if (e.type === 'shot') {
      const tp = new THREE.Vector3(e.s.x, e.s.y + (e.s.pose === 'crouchAim' ? 0.9 : 1.3), e.s.z);
      e.bot.recoil = 1;
      const hit = this.npcShot(this.shooterPos(e.bot), tp, e.hit, 'squad');
      if (hit) e.s.flinch = 1;
      if (hit && hitSuspect(e.s, e.dmg) === 'down') { g.hud.toast(`${e.s.name.toUpperCase()} NEUTRALIZADO<br><small>pela equipe</small>`, 2); }
    } else if (e.type === 'cuffed') { this.stats.cuffs++; this.g.replay?.mark('cuff', 'Suspeito algemado'); g.sfx.cuff(); g.hud.toast(`${e.bot.name.toUpperCase()} ALGEMOU UM SUSPEITO`, 2); }
    else if (e.type === 'attended') g.hud.toast(`${e.bot.name.toUpperCase()} ATENDEU A VÍTIMA`, 2);
    else if (e.type === 'revived') g.hud.toast(`${e.bot.name.toUpperCase()} SOCORREU ${e.other.name.toUpperCase()}`, 2);
    else if (e.type === 'teleport') this.stats.teleports++;
    else if (e.type === 'holdFire') this.stats.holdFire++;
    else if (e.type === 'yell' && Math.hypot(e.bot.x - g.player.pos.x, e.bot.z - g.player.pos.z) < 40) g.sfx.yell();
  }
  /** v1.3.0: aplica dano de explosão de veículo a suspeitos, equipe e jogador. */
  applyBlast(ex: number, ez: number, radius: number, maxDmg: number): number {
    const g = this.g; let hits = 0;
    const fall = (x: number, z: number) => { const d = Math.hypot(x - ex, z - ez); if (d >= radius) return 0; return maxDmg * Math.pow(Math.max(0, 1 - d / radius), 1.3); };
    if (this.occ) {
      for (const s of this.occ.suspects) {
        if (!s.active || s.state === 'down' || s.state === 'cuffed') continue;
        const dm = fall(s.x, s.z); if (dm <= 1) continue; hits++;
        const r = hitSuspect(s, dm * 1.15);
        if (r === 'down') { this.g.replay?.mark('kill', `${s.name} neutralizado (explosão)`); g.hud.toast(`${s.name.toUpperCase()} NEUTRALIZADO<br><small>explosão de veículo</small>`, 2.2); }
      }
    }
    for (const b of this.squad.bots) {
      if (!b.active || !b.vitals.alive) continue;
      const dm = fall(b.x, b.z) * 0.45; if (dm > 2) { hits++; b.vitals.damage(dm); }
    }
    if (g.state === 'playing') {
      const pl = g.player.pos; const dm = fall(pl.x, pl.z) * (g.mode === 'car' ? 0.35 : 0.8);
      if (dm > 2) {
        hits++;
        g.hud.damageFrom(damageAngle(pl.x, pl.z, g.player.yaw, ex, ez));
        this.vitals.damage(dm); this.hurt = Math.min(1, this.hurt + 0.7); g.sfx.hurt();
        if (!this.vitals.alive) this.playerDown();
      }
    }
    return hits;
  }
  playerDown(): void {
    const g = this.g; const active = this.occ.phase === 'onsite' || this.occ.phase === 'dispatch' || this.occ.phase === 'report';
    if (active) this.occ.fail('Policial abatido: você foi incapacitado.'); else { this.vitals.revive(100); g.hud.toast('VOCÊ FOI SOCORRIDO', 2); }
  }

  // ---------- ações do jogador (a pé) ----------
  /** Retorna o texto do prompt e se a interação consumiu o botão E. */
  updateFoot(dt: number): { prompt: string; consumed: boolean } {
    const g = this.g, inp = g.input, pl = g.player; const pad = inp.lastDevice === 'pad'; const K = (k: string, p: string) => `<b>${pad ? p : k}</b>`;
    // roda de ordens: segure Tab/LB, escolha com mouse/analógico direito, solte para confirmar
    if (inp.held('wheel')) {
      if (!this.wheel.open) this.wheel.show();
      this.wheel.feedMouse(inp.mouseDX, inp.mouseDY); this.wheel.feedStick(inp.padLook[0], inp.padLook[1]);
      inp.mouseDX = 0; inp.mouseDY = 0; inp.padLook = [0, 0];
    } else if (this.wheel.open) { const id = this.wheel.hide(); if (id) this.wheelOrder(id); }
    if (inp.pressed('yell') && this.yellCd <= 0) this.yell();
    if (inp.pressed('orderFollow')) this.wheelOrder('follow', false);
    if (inp.pressed('orderHold')) this.wheelOrder('hold', false);
    if (inp.pressed('orderStack')) this.wheelOrder('stack', false);
    void pl;
    if (inp.pressed('grenade')) this.throwFlash();
    if (inp.pressed('medkit')) this.useMedkit();
    // interação contextual
    const c = this.candidate();
    if (!c) { this.releaseHold(); return { prompt: '', consumed: false }; }
    const key = K('E', 'X');
    if (c.hold <= 0) {
      if (inp.pressed('interact')) { this.complete(c); return { prompt: '', consumed: true }; }
      return { prompt: `${key} — ${c.label}`, consumed: false };
    }
    if (inp.held('interact')) {
      if (!this.hold || this.hold.ref !== c.ref) { this.releaseHold(); this.hold = { ref: c.ref, t: 0 }; if (c.kind === 'cuff' || c.kind === 'frisk') (c.ref as Suspect).claimed = 0; }
      this.hold.t += dt;
      if (this.hold.t >= c.hold) { this.complete(c); this.releaseHold(); return { prompt: '', consumed: true }; }
      return { prompt: `${key} — ${c.label} <i class="hold"><u style="width:${Math.round((this.hold.t / c.hold) * 100)}%"></u></i>`, consumed: true };
    }
    this.releaseHold();
    return { prompt: `${key} (segure) — ${c.label}`, consumed: inp.pressed('interact') };
  }
  private releaseHold(): void { if (this.hold && (this.hold.ref as Suspect)?.claimed === 0) (this.hold.ref as Suspect).claimed = -1; this.hold = null; }
  private orderToast(t: string): void { this.g.sfx.radio(); this.g.hud.toast(`EQUIPE: ${t}`, 1.6); }
  /** CP07: colega que reservou a prisão mas está longe (preso no caminho) não bloqueia o jogador. */
  /** CP08: o colega só "segura" a prisão quando já está algemando de fato (perto e com o cronômetro correndo);
   *  reserva feita de longe, ou colega travado no caminho, nunca bloqueia o jogador. */
  private botAway(s: Suspect): boolean { const b = this.squad.bots.find((q) => q.id === s.claimed); return !b || b.state !== 'cuff' || b.taskT <= 0 || Math.hypot(b.x - s.x, b.z - s.z) > 1.6; }
  candidate(): Cand | null {
    const p = this.g.player.pos; const list: Cand[] = []; const dist = (x: number, z: number) => Math.hypot(x - p.x, z - p.z);
    const da = dist(this.armoryPos.x, this.armoryPos.z); if (da < 2.4) list.push({ kind: 'armory', label: 'Armário e loja do batalhão', hold: 0, ref: null, d: da });
    this.g.career.candidates(p.x, p.z, list as never);
    for (const s of this.occ.suspects) { const d = dist(s.x, s.z); if (canCuff(s) && d < 2 && (s.claimed === -1 || s.claimed === 0 || this.botAway(s))) list.push({ kind: 'cuff', label: this.cuffs > 0 ? 'Algemar suspeito' : 'Sem algemas', hold: this.cuffs > 0 ? 1.0 : 0, ref: s, d }); }
    for (const b of this.squad.bots) { const d = dist(b.x, b.z); if (b.state === 'down' && d < 2) list.push({ kind: 'revive', label: `Socorrer ${b.name}`, hold: 1.5, ref: b, d }); }
    for (const v of this.occ.victims) { const d = dist(v.x, v.z); if (v.active && !v.attended && v.vitals.alive && d < 2) list.push({ kind: 'attend', label: 'Atender vítima', hold: 1.3, ref: v, d }); }
    for (const e of this.occ.evidence) { const d = dist(e.x, e.z); if (!e.secured && d < 1.9) list.push({ kind: 'secure', label: `Apreender ${e.label.toLowerCase()} (prova)`, hold: 0, ref: e, d }); }
    if (this.occ.friskFlow || this.occ.kind === 'perseguicao') for (const s of this.occ.suspects) {
      const d = dist(s.x, s.z); if (!s.active || d > 2.3) continue;
      if (s.state === 'flee') list.push({ kind: 'tackle', label: 'Imobilizar suspeito', hold: 0, ref: s, d: d - 1 });
      else if ((s.state === 'kneel' || s.state === 'cuffed') && s.frisk === 'none' && d < 2) list.push({ kind: 'frisk', label: 'Revistar / identificar', hold: 1.4, ref: s, d: d - 0.5 });
      else if (s.state === 'kneel' && s.frisk === 'clean' && d < 2) list.push({ kind: 'release', label: 'Liberar (nada encontrado)', hold: 0, ref: s, d: d - 0.3 });
    }
    if (this.galpao && !this.galpao.open && this.occ.kind === 'resistencia') { const dr = this.galpao.doorRect; const d = dist((dr[0] + dr[2]) / 2, (dr[1] + dr[3]) / 2); if (d < 2.4) list.push({ kind: 'door', label: 'Arrombar a porta', hold: 1.0, ref: null, d }); }
    if (this.morroOp && this.sp.gateClosed) { const c = this.sp.gateCenter(); const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < 2.8 && Math.abs(p.y - c.y) < 1.5) list.push({ kind: 'door', label: 'Arrombar o portão', hold: 1.0, ref: null, d }); }
    if (!list.length) return null; list.sort((a, b) => (a.d - (a.kind === 'secure' ? 0.6 : 0)) - (b.d - (b.kind === 'secure' ? 0.6 : 0))); return list[0];
  }
  private complete(c: Cand): void {
    const g = this.g;
    if (c.kind === 'armory' || c.kind === 'locker') this.openArmory(c.kind === 'locker');
    else if (c.kind === 'bed') g.career.rest();
    else if (c.kind === 'wardrobe') g.openScreen(() => g.career.openWardrobe(() => g.resumeGame()));
    else if (c.kind === 'frisk') this.doFrisk(c.ref as Suspect);
    else if (c.kind === 'release') { if (release(c.ref as Suspect)) { g.sfx.radio(); g.hud.toast('INDIVÍDUO LIBERADO<br><small>Abordagem registrada sem ocorrência</small>', 2.5); this.occ.note('Abordado liberado após revista.'); } }
    else if (c.kind === 'tackle') { if (tackle(c.ref as Suspect)) { this.stats.tackles++; g.sfx.thud(); g.hud.toast('SUSPEITO IMOBILIZADO<br><small>Revistar / algemar</small>', 2); } }
    else if (c.kind === 'door') { if (this.morroOp) this.sp.breachGate(); else this.openDoor('Porta arrombada'); }
    else if (c.kind === 'cuff' && this.cuffs > 0) { const cs = c.ref as Suspect; if (this.occ.friskFlow && cs.frisk === 'clean') { this.occ.conduct.unjustified++; g.hud.toast('PRISÃO SEM FUNDAMENTO<br><small>Nada foi encontrado na revista · conduta registrada</small>', 2.5); } if (cuff(cs)) { this.cuffs--; this.stats.cuffs++; this.g.replay?.mark('cuff', 'Suspeito algemado'); g.sfx.cuff(); g.hud.toast('SUSPEITO ALGEMADO<br><small>Prisão registrada</small>', 2); this.occ.note(`${(c.ref as Suspect).name} detido.`); } }
    else if (c.kind === 'revive') { const b = c.ref as Bot; b.vitals.revive(45); b.state = 'idle'; b.pose = 'walk'; g.sfx.ding(); g.hud.toast(`${b.name.toUpperCase()} SOCORRIDO`, 2); }
    else if (c.kind === 'attend') { (c.ref as Victim).attended = true; g.sfx.ding(); g.hud.toast('VÍTIMA ATENDIDA<br><small>Encaminhada com segurança</small>', 2); }
    else if (c.kind === 'secure') { const ev = c.ref as Evidence; ev.secured = true; g.sfx.reload(false); g.hud.toast(ev.label.startsWith('Contabilidade') ? 'CONTABILIDADE APREENDIDA<br><small>Prova principal da operação</small>' : 'ARMA APREENDIDA<br><small>Prova registrada</small>', 2); }
  }
  yell(): void {
    const g = this.g, cam = g.camera.position; this.yellCd = 0.8; this.occ.conduct.yells++; this.stats.yells++; g.sfx.yell();
    const fwd = g.camera.getWorldDirection(new THREE.Vector3()); const sctx = this.sctx(); let comply = 0, heard = 0;
    for (const s of this.occ.suspects) {
      if (!s.active) continue; const d = Math.hypot(s.x - cam.x, s.z - cam.z); if (d > 26) continue;
      const vis = los(g.district.collision, cam.x, cam.y, cam.z, s.x, s.y + 1.4, s.z); if (!vis && d > 9) continue;
      const dir = this.v.set(s.x - cam.x, s.y + 1.2 - cam.y, s.z - cam.z).normalize(); const aimed = vis && dir.dot(fwd) > 0.985;
      const r = this.morroOp ? yellGangster(s as Gangster, this.sp.gctx(), aimed) : yellAt(s, sctx, aimed, 1); if (r !== 'none') heard++; if (r === 'comply') { comply++; this.stats.surrenders++; this.g.replay?.mark('surrender', 'Suspeito se rendeu'); }
    }
    g.hud.toast(`<b>“POLÍCIA! MÃOS NA CABEÇA!”</b>${comply ? `<br><small>${comply} suspeito(s) obedeceu(ram)</small>` : heard ? '<br><small>Sem resposta — aumente a pressão</small>' : ''}`, 1.8);
    g.peds.alarm(cam.x, cam.z, 12);
  }
  throwFlash(): void {
    const g = this.g; if (this.flashbangs <= 0) { g.hud.toast('Sem granadas de luz', 1.2); return; }
    const gr = this.grenades.find((x) => !x.live); if (!gr) return;
    this.flashbangs--; this.stats.flashes++; const d = g.camera.getWorldDirection(new THREE.Vector3());
    gr.pos.copy(g.camera.position).addScaledVector(d, 0.5); gr.vel.copy(d).multiplyScalar(13).add(new THREE.Vector3(0, 3, 0)); gr.t = 1.5; gr.live = true; gr.mesh.visible = true;
    g.hud.toast('GRANADA DE LUZ!', 1); g.sfx.door();
  }
  private updateGrenades(dt: number): void {
    const g = this.g, col = g.district.collision;
    for (const gr of this.grenades) {
      if (!gr.live) continue; gr.t -= dt; gr.vel.y -= 17 * dt;
      const step = gr.vel.length() * dt; if (step > 1e-4) {
        const d = gr.vel.clone().normalize(); const h = col.raycast(gr.pos, d, step + 0.05, (b) => b.tag !== 'limite');
        if (h) { gr.pos.addScaledVector(d, Math.max(0, h.t - 0.05)); const n = new THREE.Vector3(h.nx, h.ny, h.nz); gr.vel.reflect(n).multiplyScalar(0.4); }
        else gr.pos.addScaledVector(gr.vel, dt);
      }
      const gy = col.groundAt(gr.pos.x, gr.pos.z, 0.05, gr.pos.y + 0.1) + 0.05; if (gr.pos.y < gy) { gr.pos.y = gy; gr.vel.y = Math.abs(gr.vel.y) * 0.3; gr.vel.x *= 0.7; gr.vel.z *= 0.7; }
      gr.mesh.position.copy(gr.pos); gr.mesh.rotation.x += dt * 9;
      if (gr.t <= 0) { gr.live = false; gr.mesh.visible = false; this.detonate(gr.pos); }
    }
  }
  detonate(p: THREE.Vector3): void {
    const g = this.g, col = g.district.collision; g.fx.burst(p, 80, 0.22); g.sfx.bang(); g.peds.alarm(p.x, p.z, 30); g.interiors?.alarm(p.x, p.z, 20);
    for (const s of this.occ.suspects) { if (!s.active) continue; const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < 9 && los(col, p.x, p.y + 0.3, p.z, s.x, s.y + EYE, s.z)) stun(s, 4.5 - d * 0.2); }
    const c = g.camera.position; const d = c.distanceTo(p);
    if (g.mode === 'foot' && d < 14 && los(col, p.x, p.y + 0.3, p.z, c.x, c.y, c.z)) { const f = g.camera.getWorldDirection(new THREE.Vector3()).dot(this.v.copy(p).sub(c).normalize()); this.white = Math.min(1.6, (1 - d / 14) * (f > 0.3 ? 2 : 0.8)); }
    this.noise = { x: p.x, z: p.z, r: 40 };
  }
  useMedkit(): void {
    const g = this.g; if (this.medkits <= 0) { g.hud.toast('Sem kit médico', 1.2); return; } if (this.vitals.hp >= 100) { g.hud.toast('Vida cheia', 1); return; }
    this.medkits--; this.vitals.heal(50); g.sfx.ding(); g.hud.toast('KIT MÉDICO +50', 1.5);
  }
  /** Tiro do jogador contra atores (suspeitos, equipe, vítimas). */
  rayActors(o: THREE.Vector3, d: THREE.Vector3, maxT: number): { t: number; a: Actor; head: boolean; zone: HitZone } | null {
    let best: { t: number; a: Actor; head: boolean; zone: HitZone } | null = null;
    const all: Actor[] = [...this.occ.suspects, ...this.squad.bots, ...this.occ.victims];
    for (const a of all) {
      if (!a.active) continue; const pose = POSES[a.pose]; const down = a.pose === 'down';
      const top = down ? 0.45 : (1.78 - pose[4]) * a.height; const r = down ? 0.55 : 0.33;
      const t = rayCircles(o, d, best ? best.t : maxT, [{ x: a.x, z: a.z, r, h: top }], a.y); if (t === null) continue;
      const y = o.y + d.y * t - a.y; const zone = hitZone(y, top, down); best = { t, a, head: zone === 'head', zone }; // CP10: pernas = zona própria
    }
    return best;
  }
  /** Efeito do acerto do jogador; registra conduta (força contra rendido, fogo amigo, civil). */
  onPlayerHit(h: { a: Actor; head: boolean; zone?: HitZone }, def: WeaponDef): string {
    const g = this.g, a = h.a, occ = this.occ; const less = !!def.stun;
    if (a.kind === 'suspect') {
      const s = a as Suspect; const justified = isThreat(s) || (s.state === 'flee' && s.hasWeapon);
      if (!justified && (isSubdued(s) || s.state === 'cuffed' || !s.hasWeapon)) { occ.conduct.unjustified++; g.hud.toast('USO DE FORÇA INJUSTIFICADO<br><small>Suspeito sem ameaça — conduta registrada</small>', 2.5); }
      if (less) { stun(s, def.stun!); g.hud.toast('SUSPEITO ATORDOADO<br><small>Ordene a rendição (F) ou algeme (E)</small>', 2); return 'stun'; }
      const zone: HitZone = h.zone ?? (h.head ? 'head' : 'body');
      s.flinch = 1; const r = hitSuspect(s, def.damage * ZONE_MUL[zone]); g.hud.hitmarker();
      // CP10: tiro na perna — dano reduzido e o suspeito manca (lento), chance de largar a briga (tático, sem matar)
      if (zone === 'legs' && r !== 'down') { const first = !(s.limpT && s.limpT > 0); limp(s); this.legHits++; if (first) g.hud.toast(`${s.name.toUpperCase()} ATINGIDO NA PERNA<br><small>Mancando · ordene a rendição (F)</small>`, 1.8); }
      if (r === 'down') { g.hud.toast(`${s.name.toUpperCase()} NEUTRALIZADO`, 2); occ.note(`${s.name} neutralizado.`); }
      return r;
    }
    if (a.kind === 'officer') { occ.conduct.friendlyFire++; g.hud.toast('FOGO AMIGO!<br><small>Conduta registrada · verifique a linha de tiro</small>', 2.5); if (!less) a.vitals.damage(def.damage * 0.3); return 'ff'; }
    const v = a as Victim; occ.conduct.civiliansHurt++; g.hud.toast('VÍTIMA ATINGIDA!<br><small>Sanção grave · a ocorrência pode falhar</small>', 3);
    if (!less) { v.vitals.damage(def.damage * 1.6); if (!v.vitals.alive) { v.hurtByPolice = true; v.pose = 'down'; } }
    return 'civ';
  }
  onPlayerShotNoise(): void { const p = this.g.player.pos; this.noise = { x: p.x, z: p.z, r: 55 }; }

  // ---------- relatório ----------
  showReport(): void {
    const g = this.g, occ = this.occ, sc = occ.score(); const failed = occ.phase === 'failed';
    const mm = Math.floor(occ.time / 60), ss = Math.floor(occ.time % 60); const mo = this.morroOp;
    const tbl = mo ? `<tr><td>Objetivos (captura 22 · neutralização 14 + bandidos)</td><td>${sc.objectives}/30</td></tr>` : `<tr><td>Objetivos</td><td>${sc.objectives}/30</td></tr>`;
    const body = `<div class="report"><span class="grade">${sc.grade}</span>
      <b>${occ.name}</b><br>${failed ? `<span style="color:#ff7a5a">Falhou: ${occ.failReason}</span>` : 'Concluída'} · tempo ${mm}:${String(ss).padStart(2, '0')}
      <table>${tbl}<tr><td>${mo ? 'Proteção de moradores' : 'Proteção de civis'}</td><td>${sc.civilians}/30</td></tr><tr><td>Provas</td><td>${sc.evidence}/20</td></tr>
      <tr><td>Equipe</td><td>${sc.team}/10</td></tr><tr><td>Conduta</td><td>${sc.conduct}/10</td></tr><tr><td>Bônus</td><td>+${sc.bonus}</td></tr><tr><td><b>Total</b></td><td><b>${sc.total}</b></td></tr></table>
      <small>${sc.lines.join('<br>')}</small>${g.career.reportHtml(this.careerReward(sc, failed))}${g.side?.onReport(occ, failed, sc.grade) ?? ''}</div>`;
    const rows: Row[] = mo ? [
      ...(failed && this.sp.hasCheckpoint ? [{ id: 'checkpoint', label: `Voltar ao checkpoint (${mo.L.checkpoints[mo.cp]?.name ?? ''})`, confirm: () => { this.sp.restoreCheckpoint(); g.resumeGame(); } }] : []),
      ...(g.replay?.canReplay ? [{ id: 'replay', label: 'Replay tático (câmera livre)', confirm: () => g.openReplay(() => this.showReport()) }] : []),
      { id: 'again', label: 'Repetir operação (do início)', confirm: () => g.restartOccurrence() },
      { id: 'cont', label: 'Voltar ao batalhão (patrulha)', confirm: () => { this.sp.end(); g.respawnAtBase(); this.backToPatrol(); g.resumeGame(); } },
    ] : [
      ...(g.replay?.canReplay ? [{ id: 'replay', label: 'Replay tático (câmera livre)', confirm: () => g.openReplay(() => this.showReport()) }] : []),
      { id: 'again', label: 'Repetir ocorrência', confirm: () => g.restartOccurrence() },
      { id: 'cont', label: failed ? 'Voltar ao batalhão (patrulha)' : 'Voltar à patrulha (próximo chamado)', confirm: () => { if (failed) g.respawnAtBase(); this.backToPatrol(); g.resumeGame(); } },
    ];
    this.reportShown = true; g.hud.show(false); // CP10: HUD some por trás do relatório (sem mira/munição vazando)
    g.openScreen(() => g.menu.showCustom('report', `<h2>${failed ? (mo ? 'Operação falhou' : 'Ocorrência falhou') : (mo ? 'Relatório da operação especial' : 'Relatório da ocorrência')}</h2>`, body, rows, null));
  }
  /** CP06: aplica a avaliação na carreira (uma vez por tentativa/desfecho) e autosalva. */
  private occIds = new WeakMap<object, number>(); private occSerial = 0; private regionKeys = new Set<string>();
  private careerReward(sc: { grade: string; total: number }, failed: boolean) {
    const occ = this.occ, mo = this.morroOp; const c = occ.conduct;
    let id = this.occIds.get(occ); if (id === undefined) { id = ++this.occSerial; this.occIds.set(occ, id); }
    const key = `${id}:${occ.kind}:${occ.attempt}:${failed ? 'f' : 'd'}:${this.sp.stats.restores}`;
    const arrests = occ.suspects.filter((s) => s.state === 'cuffed').length, neutralized = occ.suspects.filter((s) => s.state === 'down').length;
    if (!this.regionKeys.has(key)) { this.regionKeys.add(key); const ctr = mo ? { x: this.g.morroL.rx, z: this.g.morroL.start.z - 30 } : { x: occ.sx, z: occ.sz };
      this.g.world?.onOutcome(ctr.x, ctr.z, { ok: !failed, grade: failed ? 'F' : sc.grade, captured: arrests + (mo && mo.outcome === 'capture' ? 3 : 0), killed: neutralized, civHurt: c.civiliansHurt, unjustified: c.unjustified, special: !!mo });
      if (occ.kind === 'evento' && !failed) this.g.world.eventsDone++; }
    return this.g.career.onReport(occ.kind, sc, failed, { unjustified: c.unjustified, civiliansHurt: c.civiliansHurt, friendlyFire: c.friendlyFire, botsDown: c.botsDown }, key, mo ? mo.outcome : null, arrests, neutralized, c.playerShots);
  }
  get reportOpen(): boolean { return this.reportShown; }
  submitReport(): boolean { if (this.g.campaign?.active) return false; /* CP08: a etapa da missão fecha o relatório */ if (!this.occ.submitReport()) return false; this.g.sfx.radio(); this.showReport(); return true; }
  reset(): void {
    this.occ.attempt++; this.occ.reset(); this.setupKind(); this.prevPhase = this.occ.phase; this.nextDispatchT = -1; this.wheel.cancel(); this.releaseHold(); this.reportShown = false; this.vitals = new Vitals(100, armorValue(this.loadout), this.loadout.helmet);
    this.flashbangs = this.loadout.flashbangs; this.medkits = this.loadout.medkits; this.cuffs = HANDCUFFS; this.white = 0; this.hurt = 0;
    for (const gr of this.grenades) { gr.live = false; gr.mesh.visible = false; }
    const p = this.g.player.pos; this.squad.resetTrail(p.x, p.z);
    for (const b of this.squad.bots) { b.vitals = new Vitals(100, 50); b.state = 'idle'; b.order = 'follow'; b.goal = null; b.active = true; b.taskRef = null; b.x = p.x + (b.slot - 1) * 1.2; b.z = p.z + 2.5 + b.slot * 0.8; b.y = p.y; }
    if (this.morroOp) this.sp.start();
    const ap = this.armoryPos; void ap;
  }
  /** Obstáculos para o trânsito (carros param para policiais e suspeitos). */
  obstacles(out: { x: number; z: number; r: number }[]): void { for (const a of [...this.occ.suspects, ...this.squad.bots, ...(this.g.backup?.officers ?? []), ...this.occ.victims]) if (a.active) out.push({ x: a.x, z: a.z, r: 0.4 }); if (this.flee && this.fleeMesh.visible) for (const c of this.flee.circles()) out.push({ x: c.x, z: c.z, r: c.r }); }
  /** Círculos do carro do fugitivo (colisão da viatura e do jogador a pé). */
  extraCircles(out: import('../world/collision').Circle[]): void { if (this.flee && this.fleeMesh.visible) for (const c of this.flee.circles()) out.push(c); }
  gpsTarget(): { name: string; x: number; z: number; y?: number } | null {
    const cr = this.g.career; if (cr.gpsHome) { if (cr.atHome(this.g.player.pos.x, this.g.player.pos.z)) cr.gpsHome = false; else { const h = cr.homeTarget(); if (h) return h; } }
    if (this.morroOp) return this.sp.gpsTarget();
    const o = this.occ; if (o.phase === 'dispatch' || o.phase === 'onsite') { const c = this.center(); return { name: o.kind === 'perseguicao' ? (o.carStopped ? 'Motorista' : 'Veículo suspeito') : o.kind === 'resistencia' ? 'Galpão (resistência)' : o.site.name, x: c.x, z: c.z }; }
    if (o.phase === 'report') return { name: 'Viatura UOE-01', x: this.g.vehicle.x, z: this.g.vehicle.z };
    return null;
  }
  get active(): boolean { return this.occ.phase === 'dispatch' || this.occ.phase === 'onsite' || this.occ.phase === 'report'; }


  // ---------- CP04: encontros, roda de ordens, perseguição, galpão ----------
  /** Local de cada modelo de ocorrência. */
  siteFor(k: EncKind): Incident { const L = this.g.layout; return k === 'assalto' ? L.incident : k === 'abordagem' ? L.stop : k === 'resistencia' ? L.galpao : this.chaseSite; }
  private makeOcc(k: EncKind): Occurrence { if (k === 'morro') { const op = new MorroOp(this.g.morroL, 505); const w = this.g.world; if (w) { op.gangFrac = w.gangFrac(); op.reset(); } return op; } return new Occurrence(this.siteFor(k), 77 + ENC_ORDER.indexOf(k) * 101, SIDEWALK_H, k); }
  /** Segmento de rua (eixo Z) a ~110 m do batalhão para o carro suspeito começar. */
  private pickChaseSite(): Incident & { yaw: number } {
    const n = this.g.net, sp = this.g.layout.spawn; let best = { name: 'VEÍCULO SUSPEITO', x: n.v[0].c, z: 0, nx: 0, nz: 1, yaw: 0 }, bs = Infinity;
    for (const v of n.v) for (let j = 0; j + 1 < n.h.length; j++) {
      const z = (n.h[j].c + n.h[j + 1].c) / 2; const d = Math.hypot(v.c - sp.x, z - sp.z); const sc = Math.abs(d - 110);
      if (Math.abs(z) > n.bounds - 15) continue; if (sc < bs) { bs = sc; best = { name: 'VEÍCULO SUSPEITO', x: v.c, z, nx: 0, nz: 1, yaw: roadYaw('v', v.dir) }; }
    }
    return best;
  }
  /** Centro dinâmico da ocorrência (perseguição: o carro ou o motorista). */
  center(): { x: number; z: number } {
    const o = this.occ; if (this.morroOp) { const t = this.sp.gpsTarget(); const p = this.g.player.pos; return t ?? { x: p.x, z: p.z }; }
    if (o.kind === 'perseguicao' && this.flee) { const d = o.suspects[0]; return d && d.active ? { x: d.x, z: d.z } : { x: this.flee.v.x, z: this.flee.v.z }; }
    return { x: o.sx, z: o.sz };
  }
  private setDoor(open: boolean): void {
    const gp = this.galpao; if (!gp) return; if (open) openGalpao(gp); else closeGalpao(gp);
    const r = gp.doorRect; this.nav.setBlocked(r[0] - 0.2, r[1] - 0.2, r[2] + 0.2, r[3] + 0.2, !open);
  }
  openDoor(why: string): void {
    if (!this.galpao || this.galpao.open) return; this.setDoor(true); this.occ.doorOpen = true; this.breachT = -1;
    const r = this.galpao.doorRect; const x = (r[0] + r[2]) / 2, z = (r[1] + r[3]) / 2; this.noise = { x, z, r: 22 };
    this.g.sfx.bang(); this.g.hud.toast(`${why.toUpperCase()}<br><small>Suspeitos armados lá dentro · use a granada de luz</small>`, 2.5); this.occ.note(why + '.');
  }
  /** Preparação específica do modelo (porta fechada, carro do fugitivo). */
  private setupKind(): void {
    const o = this.occ; this.farT = 0; this.breachT = -1; this.botDownT = [0, 0, 0];
    if (this.galpao) this.setDoor(false);
    if (o.kind === 'perseguicao') { const cs = this.chaseSite; this.flee = new FleeCar(this.g.net, cs.x, cs.z, cs.yaw, new Rng(o.seed + o.attempt * 17)); }
    else this.flee = null;
    for (const b of this.squad.bots) b.flashes = 1;
  }
  /** Novo chamado pelo rádio. */
  startEncounter(k: EncKind): void {
    const wasMorro = !!this.morroOp; if (wasMorro) this.sp.end();
    this.kind = k; if (k !== 'morro') this.encIdx = ENC_ORDER.indexOf(k); this.nextDispatchT = -1; if (this.g.world) this.g.world.eventT = -1; this.reportShown = false; this.releaseHold();
    this.occ = this.makeOcc(k); this.setupKind(); this.prevPhase = this.occ.phase;
    if (k === 'morro') { this.squad.bots.forEach((b) => { b.vitals = new Vitals(100, 50); b.flashes = 1; }); this.vitals = new Vitals(100, armorValue(this.loadout), this.loadout.helmet); this.flashbangs = this.loadout.flashbangs; this.medkits = this.loadout.medkits; this.cuffs = HANDCUFFS; this.sp.start(); return; }
    this.g.sfx.radio(); this.g.hud.toast(`CENTRAL → UOE-01<br><small>${ENC_LABEL[k]}: ${this.occ.name} · siga o GPS</small>`, 4);
  }
  /** CP08: ocorrência roteirizada da campanha (mesmos sistemas, elenco definido pela missão). */
  startScripted(o: Occurrence): void {
    if (this.morroOp) this.sp.end(); this.kind = o.kind as EncKind; this.nextDispatchT = -1; if (this.g.world) this.g.world.eventT = -1; this.reportShown = false; this.releaseHold();
    this.occ = o; this.setupKind(); this.prevPhase = this.occ.phase;
  }
  /** CP08: sem ocorrência ativa (antes/depois das etapas da missão). */
  clearOcc(): void {
    if (this.morroOp) this.sp.end(); this.releaseHold(); this.reportShown = false; this.flee = null; if (this.fleeMesh) this.fleeMesh.visible = false;
    const o = new Occurrence(this.g.layout.stop, 1, SIDEWALK_H, 'abordagem'); o.suspects = []; o.victims = []; o.evidence = []; o.phase = 'done'; this.occ = o; this.prevPhase = 'done';
  }
  dispatchNext(): void { this.startEncounter(ENC_ORDER[(this.encIdx + 1) % ENC_ORDER.length]); }
  /** Volta à patrulha após o relatório: próximo chamado em alguns segundos. */
  backToPatrol(delay = 8): void { const w = this.g.world; if (w && delay === 8) { const p = this.g.player.pos; delay = dispatchDelay(w.idx(p.x, p.z)); } this.reportShown = false; this.nextDispatchT = delay; this.g.world?.onPatrol(delay); }
  /** CP07: evento aleatório de rua perto do jogador (tipo pelos índices da área e hora). */
  startEvent(force?: EventSub, site?: Site): boolean {
    const g = this.g; const plan = site ? { sub: force ?? 'briga', site, region: g.world.regionAt(site.x, site.z) } : g.world.planEvent(force); if (!plan) return false;
    const wasMorro = !!this.morroOp; if (wasMorro) this.sp.end();
    this.kind = 'evento'; this.nextDispatchT = -1; g.world.eventT = -1; this.reportShown = false; this.releaseHold();
    this.occ = new Occurrence(plan.site, 9000 + this.occSerial * 13 + g.world.eventsDone * 7, SIDEWALK_H, 'evento', plan.sub as EventSub); this.setupKind(); this.prevPhase = this.occ.phase;
    g.world.lastEvent = { sub: plan.sub as EventSub, region: plan.region };
    g.sfx.radio(); g.hud.toast(`EVENTO DE RUA · ${EVENT_LABEL[plan.sub as EventSub].toUpperCase()}<br><small>${plan.site.name} · ${EVENT_HINT[plan.sub as EventSub]}</small>`, 4);
    return true;
  }
  private doFrisk(s: Suspect): void {
    const g = this.g; const r = frisk(s); this.stats.frisks++;
    if (r === 'contraband') { const y = g.district.collision.groundAt(s.x, s.z, 0.2, s.y + 0.6); this.occ.addEvidence(s.x + 0.4, y, s.z + 0.2, 'Arma escondida', true); g.sfx.reload(false); g.hud.toast('ARMA ESCONDIDA ENCONTRADA<br><small>Prova apreendida · algeme o suspeito</small>', 2.8); this.occ.note('Revista: arma escondida.'); }
    else if (r === 'clean') { g.sfx.ding(); g.hud.toast('NADA ENCONTRADO<br><small>Documento ok · libere o indivíduo (E)</small>', 2.8); this.occ.note('Revista: nada encontrado.'); }
  }
  /** Ponto mirado (até 30 m) para empilhar / lançar granada. */
  private aimPoint(maxT = 30): { x: number; y: number; z: number } {
    const g = this.g; const o = g.camera.position, d = g.camera.getWorldDirection(new THREE.Vector3());
    const h = g.district.collision.raycast(o, d, maxT, (b) => b.maxY > 0.5 && b.tag !== 'limite');
    const t = h ? Math.max(1, h.t - 0.7) : Math.min(12, maxT); return { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t };
  }
  /** Executa uma ordem (roda ou atalho). */
  wheelOrder(id: WheelId, fromWheel = true): void {
    const g = this.g, pl = g.player; if (fromWheel) this.stats.wheel++; this.lastWheel = id;
    switch (id) {
      case 'follow': this.squad.order('follow'); this.orderToast('SEGUIR'); break;
      case 'hold': this.squad.order('hold'); this.orderToast('AGUARDAR'); break;
      case 'cover': this.squad.order('cover'); this.orderToast('ME CUBRAM'); break;
      case 'regroup': this.squad.order('regroup'); this.orderToast('REAGRUPAR'); break;
      case 'stack': {
        let pt: { x: number; z: number } = this.aimPoint(); let yaw = pl.yaw;
        const gp = this.galpao; let atDoor = false;
        if (gp && !gp.open && this.occ.kind === 'resistencia') { // gruda na porta do galpão
          const s = this.occ.site; const dx = (gp.doorRect[0] + gp.doorRect[2]) / 2, dz = (gp.doorRect[1] + gp.doorRect[3]) / 2;
          if (Math.hypot(pt.x - dx, pt.z - dz) < 9 || Math.hypot(pl.pos.x - dx, pl.pos.z - dz) < 9) { pt = { x: dx + s.nx * 0.6, z: dz + s.nz * 0.6 }; yaw = Math.atan2(s.nx, s.nz); atDoor = true; }
        }
        if (this.morroOp && this.sp.gateClosed) {
          const c = this.sp.gateCenter(); if (Math.hypot(pt.x - c.x, pt.z - c.z) < 10 || Math.hypot(pl.pos.x - c.x, pl.pos.z - c.z) < 10) { pt = { x: c.x, z: c.z + 0.9 }; yaw = 0; atDoor = true; }
        }
        const r = this.squad.order('stack', pt, yaw);
        if (r === 'breach' && atDoor && ((gp && !gp.open && this.occ.kind === 'resistencia') || (this.morroOp && this.sp.gateClosed))) this.breachT = 0.9;
        this.orderToast(r === 'breach' ? (atDoor ? 'ARROMBAR E ENTRAR' : 'ENTRAR / LIMPAR') : atDoor ? (this.morroOp ? 'EMPILHAR NO PORTÃO' : 'EMPILHAR NA PORTA') : 'EMPILHAR NO PONTO');
        break;
      }
      case 'arrest': {
        this.squad.arrestT = 12; const n = this.occ.suspects.filter((s) => canCuff(s)).length;
        this.orderToast(n ? `PRENDER RENDIDOS (${n})` : 'PRENDER · nenhum rendido no momento'); break;
      }
      case 'flash': this.botFlash(); break;
    }
  }
  /** Um parceiro lança granada de luz no ponto mirado (arco balístico). */
  botFlash(): boolean {
    const g = this.g; const tp = this.aimPoint(25); const gr = this.grenades.find((x) => !x.live);
    const cand = this.squad.bots.filter((b) => b.active && b.state !== 'down' && b.flashes > 0 && Math.hypot(b.x - tp.x, b.z - tp.z) < 30).sort((a, b) => Math.hypot(a.x - tp.x, a.z - tp.z) - Math.hypot(b.x - tp.x, b.z - tp.z));
    const b = cand[0]; if (!b || !gr) { this.orderToast('GRANADA · equipe sem granadas'); return false; }
    b.flashes--; this.stats.botFlashes++; const T = 0.9; const from = new THREE.Vector3(b.x, b.y + 1.5, b.z);
    gr.pos.copy(from); gr.vel.set((tp.x - from.x) / T, (tp.y - from.y + 0.5 * 17 * T * T) / T, (tp.z - from.z) / T); gr.t = 1.4; gr.live = true; gr.mesh.visible = true;
    this.orderToast(`${b.name.toUpperCase()}: GRANADA!`); g.sfx.door(); return true;
  }
  get wheelOpen(): boolean { return !!this.wheel?.open; }
  /** Viatura bateu no fugitivo (detectado na física da viatura). n = do fugitivo para a viatura. */
  onRam(nx: number, nz: number, speed: number): void {
    if (!this.flee || this.occ.kind !== 'perseguicao' || !this.active) return;
    const ev = this.flee.rammed(nx, nz, speed); if (ev.length) this.stats.rams++; this.onFlee(ev);
  }
  /** Testes/smoke: o fugitivo para (como após um PIT bem-sucedido). */
  debugStopChase(): void { const f = this.flee; if (!f || this.occ.carStopped) return; f.v.vx = 0; f.v.vz = 0; this.onFlee([{ type: 'stopped', reason: 'dano' } as FleeEvent]); }
  private onFlee(ev: FleeEvent[]): void {
    const g = this.g, o = this.occ, f = this.flee!;
    for (const e of ev) {
      if (e.type === 'start') { o.chaseStarted = true; g.sfx.radio(); g.hud.toast('O VEÍCULO ARRANCOU!<br><small>Perseguição: ligue a sirene e encoste na lateral traseira (PIT)</small>', 3.5); o.note('Veículo suspeito em fuga.'); }
      else if (e.type === 'hit' && e.pit) { this.stats.pits++; g.hud.toast(`PIT!<br><small>Integridade do veículo: ${Math.max(0, Math.round(f.hp))}%</small>`, 1.5); }
      else if (e.type === 'stopped') {
        const v = f.v; const x = v.x - v.rightX * 1.7, z = v.z - v.rightZ * 1.7; const col = g.district.collision;
        o.spawnDriver(x, z, v.yaw + Math.PI / 2, col.groundAt(x, z, 0.3, 1));
        o.addEvidence(v.x - v.fwdX * 2.8, col.groundAt(v.x - v.fwdX * 2.8, v.z - v.fwdZ * 2.8, 0.2, 1), v.z - v.fwdZ * 2.8, 'Carga roubada');
        g.sfx.crash(8); g.hud.toast(`VEÍCULO PARADO${e.reason === 'cercado' ? ' (CERCADO)' : ''}<br><small>Desça e prenda o motorista · apreenda a carga</small>`, 3.5);
      }
    }
  }
  private updateChase(dt: number): void {
    const f = this.flee, o = this.occ, g = this.g; this.fleeMesh.visible = !!f && o.kind === 'perseguicao' && (this.active || o.phase === 'failed');
    if (!f || o.kind !== 'perseguicao') return;
    const px = g.mode === 'car' ? g.vehicle.x : g.player.pos.x, pz = g.mode === 'car' ? g.vehicle.z : g.player.pos.z;
    const d = Math.hypot(f.v.x - px, f.v.z - pz);
    if (this.active) {
      if (f.state === 'parked' && o.phase === 'onsite' && (d < (g.mode === 'car' ? 45 : 22) || (g.siren && d < 65))) this.onFlee(f.start());
      const obs = g.trafficCircles(f.v.x, f.v.z, 30); for (const c of g.vehicle.circles()) obs.push(c);
      this.onFlee(f.update(dt, g.district.collision, obs, { x: px, z: pz }));
      if (f.state === 'flee') { this.farT = d > 110 ? this.farT + dt : Math.max(0, this.farT - dt * 2); if (this.farT > 12) o.fail('O veículo suspeito escapou.'); }
      if (Math.abs(f.v.x) > g.net.bounds - 2 || Math.abs(f.v.z) > g.net.bounds - 2) { f.v.x = Math.max(-g.net.bounds + 3, Math.min(g.net.bounds - 3, f.v.x)); f.v.z = Math.max(-g.net.bounds + 3, Math.min(g.net.bounds - 3, f.v.z)); }
    }
    const m = this.fleeMesh; m.position.set(f.v.x, f.v.y, f.v.z); m.rotation.set(f.v.pitch, f.v.yaw, f.v.roll, 'YXZ');
    if (this.fleeLights) {
      const blink = Math.floor(performance.now() / 260) % 2 === 0; const fl = this.fleeLights;
      for (let i = 0; i < fl.side.length; i++) {
        const isL = fl.side[i] < 0; const sig = (isL && f.turnSignal < 0) || (!isL && f.turnSignal > 0);
        if (sig && blink) fl.col.setXYZ(i, 1, 0.65, 0.05);
        else if (f.braking) fl.col.setXYZ(i, 1, 0.1, 0.08);
        else fl.col.setXYZ(i, 0.35, 0.05, 0.04);
      }
      fl.col.needsUpdate = true;
    }
  }

  // ---------- render / HUD ----------
  render(cam: THREE.Camera, frustum: THREE.Frustum, maxDist: number): number {
    const rp = this.g.replay?.replayPersons();
    if (rp) { const n = this.actorView.update(rp, cam, frustum, maxDist); this.gunView.count = 0; this.gunView.instanceMatrix.needsUpdate = true; return n; }
    const all: Actor[] = [...this.occ.suspects, ...this.squad.bots, ...(this.g.backup?.officers ?? []), ...this.occ.victims];
    const n = this.actorView.update([...all, ...this.pmGuards] as PersonLike[], cam, frustum, maxDist);
    let k = 0; const gm = this.gunView;
    for (const a of all) {
      if (!a.active || a.pose === 'down' || k >= 40) continue;
      const armed = a.kind === 'officer' || (a.kind === 'suspect' && (a as Suspect).hasWeapon); if (!armed) continue;
      if (Math.hypot(a.x - cam.position.x, a.z - cam.position.z) > maxDist) continue;
      const pose = POSES[a.pose]; const h = a.height; const aiming = pose[0] > 1 && pose[0] < 2;
      const lx = aiming ? 0.1 : 0.24, ly = aiming ? (1.36 - pose[4]) * h : 0.93 * h, lz = aiming ? -0.48 : -0.1;
      const c = Math.cos(a.yaw), s = Math.sin(a.yaw);
      this.v.set(a.x + lx * c + lz * s, a.y + ly, a.z - lx * s + lz * c);
      this.e.set(aiming ? 0 : -0.9, a.yaw, 0); this.q.setFromEuler(this.e); this.m.compose(this.v, this.q, this.s1); gm.setMatrixAt(k++, this.m);
    }
    gm.count = k; gm.instanceMatrix.needsUpdate = true;
    let j = 0; for (const e of this.occ.evidence) { if (e.secured || j >= 24) continue; this.v.set(e.x, e.y + 0.035, e.z); this.e.set(0, e.id * 1.7, Math.PI / 2); this.q.setFromEuler(this.e); this.m.compose(this.v, this.q, this.s1); this.evView.setMatrixAt(j++, this.m); }
    this.evView.count = j; this.evView.instanceMatrix.needsUpdate = true;
    return n;
  }
  hud(dt: number): void {
    const g = this.g; this.hudT -= dt;
    const tags: { x: number; y: number; text: string; cls: string }[] = [];
    if (g.mode === 'foot' && (g.state === 'playing')) {
      const cam = g.camera, cp = cam.position, col = g.district.collision; const W = innerWidth, H = innerHeight;
      const put = (x: number, y: number, z: number, text: string, cls: string) => { this.v.set(x, y, z).project(cam); if (this.v.z > 1 || Math.abs(this.v.x) > 1.05 || Math.abs(this.v.y) > 1.05) return; tags.push({ x: (this.v.x * 0.5 + 0.5) * W, y: (-this.v.y * 0.5 + 0.5) * H, text, cls }); };
      for (const s of this.occ.suspects) {
        if (!s.active) continue; const d = Math.hypot(s.x - cp.x, s.z - cp.z); if (d > 32) continue;
        if (!los(col, cp.x, cp.y, cp.z, s.x, s.y + 1.3, s.z)) continue;
        let t = '', c = 'sub';
        if (s.state === 'cuffed') { t = 'DETIDO'; c = 'ok'; } else if (s.state === 'down') { t = 'NEUTRALIZADO'; c = 'ok'; }
        else if (s.state === 'released') { t = 'LIBERADO'; c = 'ok'; }
        else if ((s.state === 'kneel' || s.state === 'surrender') && this.occ.friskFlow) { t = s.frisk === 'none' ? 'ABORDADO · REVISTAR' : s.frisk === 'clean' ? 'NADA CONSTA · LIBERAR' : 'ARMA ENCONTRADA · ALGEMAR'; }
        else if (s.state === 'kneel' || s.state === 'surrender') { t = 'RENDIDO · ALGEMAR'; } else if (s.state === 'stunned') { t = 'ATORDOADO'; }
        else if (s.hasWeapon) { t = s.state === 'fight' ? 'AMEAÇA · ATIRANDO' : 'SUSPEITO ARMADO'; c = 'threat'; } else if (s.state !== 'idle') { t = s.state === 'flee' ? 'SUSPEITO EM FUGA' : 'SUSPEITO'; }
        if (t && (s as Gangster).boss) t = `DONO DO MORRO · ${t}`;
        if (t) put(s.x, s.y + 2.05 * s.height - POSES[s.pose][4], s.z, t, c);
      }
      for (const v of this.occ.victims) { const d = Math.hypot(v.x - cp.x, v.z - cp.z); if (v.active && d < 25) put(v.x, v.y + 1.6, v.z, (v as { civ?: boolean }).civ ? (v.vitals.alive ? 'MORADOR' : 'MORADOR FERIDO') : v.attended ? 'VÍTIMA ATENDIDA' : 'VÍTIMA · ATENDER', 'vic'); }
      for (const b of this.g.backup?.officers ?? []) { const d = Math.hypot(b.x - cp.x, b.z - cp.z); if (b.active && d < 50 && d > 1.5) put(b.x, b.y + (b.pose === 'down' ? 0.9 : 2.05 - POSES[b.pose][4]), b.z, `${b.name} · REFORÇO`, 'bot'); }
      for (const b of this.squad.bots) { const d = Math.hypot(b.x - cp.x, b.z - cp.z); if (b.active && d < 50 && d > 1.5) put(b.x, b.y + (b.state === 'down' ? 0.9 : 2.05 - POSES[b.pose][4]), b.z, b.state === 'down' ? `${b.name} · FERIDO` : b.name, b.state === 'down' ? 'threat' : 'team'); }
      for (const e of this.occ.evidence) if (!e.secured && Math.hypot(e.x - cp.x, e.z - cp.z) < 12) put(e.x, e.y + 0.5, e.z, e.label.startsWith('Contabilidade') ? 'CONTABILIDADE · APREENDER' : 'ARMA · APREENDER', 'ev');
    }
    // evita etiquetas sobrepostas: empurra para cima as que colidem
    tags.sort((a, b) => b.y - a.y);
    for (let i = 0; i < tags.length; i++) for (let j = 0; j < i; j++) { const A = tags[i], B = tags[j]; if (Math.abs(A.x - B.x) < 120 && Math.abs(A.y - B.y) < 20) A.y = B.y - 20; }
    let squad = '';
    if (this.hudT <= 0 || true) {
      const o = this.squad.bots[0]?.order ?? 'follow';
      squad = `<div class="hd">EQUIPE · ${ORDER_LABEL[o].toUpperCase()} · ${this.loadout.profile === 'apoio' ? 'APOIO' : 'ATENDIMENTO'}</div>` + this.squad.bots.map((b) => `<div class="bot${b.state === 'down' ? ' down' : ''}">${b.name} · <span class="ord">${STATE_LABEL[b.state]}</span><i><u style="width:${Math.max(0, Math.round(b.vitals.hp))}%"></u></i></div>`).join('');
    }
    const pad = g.input.lastDevice === 'pad';
    const util = `<b>${pad ? 'RB' : 'G'}</b> Luz ×${this.flashbangs} · <b>${pad ? 'R3' : 'H'}</b> Kit ×${this.medkits} · Algemas ×${this.cuffs} · <b>${pad ? 'LB' : 'Tab'}</b> Ordens`;
    g.hud.tactical({ hp: this.vitals.hp, armor: this.vitals.armor, util, squad, tags, white: this.white, hurt: this.hurt });
  }
  /** Estado resumido para testes automatizados. */
  debug(): Record<string, unknown> {
    return { phase: this.occ.phase, hp: this.vitals.hp, armor: this.vitals.armor, flash: this.flashbangs, med: this.medkits, cuffs: this.cuffs,
      suspects: this.occ.suspects.map((s) => ({ state: s.state, claimed: s.claimed, x: +s.x.toFixed(2), z: +s.z.toFixed(2), armed: s.hasWeapon, hp: s.vitals.hp })),
      bots: this.squad.bots.map((b) => ({ state: b.state, order: b.order, x: +b.x.toFixed(2), z: +b.z.toFixed(2), active: b.active, hp: b.vitals.hp, taskT: +b.taskT.toFixed(2), stuckT: b.stuckT, trail: b.useTrail, ref: b.taskRef?.id ?? null })),
      victims: this.occ.victims.map((v) => ({ attended: v.attended, x: +v.x.toFixed(2), z: +v.z.toFixed(2) })), evidence: this.occ.evidence.map((e) => ({ secured: e.secured, x: +e.x.toFixed(2), z: +e.z.toFixed(2) })),
      kind: this.occ.kind, name: this.occ.name, fail: this.occ.failReason, attempt: this.occ.attempt, next: this.nextDispatchT, door: this.galpao?.open ?? null,
      flee: this.flee ? { state: this.flee.state, hp: +this.flee.hp.toFixed(1), x: +this.flee.v.x.toFixed(2), z: +this.flee.v.z.toFixed(2), speed: +this.flee.v.speed.toFixed(2), dist: +this.flee.distance.toFixed(1), pits: this.flee.pits, turns: this.flee.turns, turnSignal: this.flee.turnSignal, braking: this.flee.braking } : null,
      frisk: this.occ.suspects.map((s) => s.frisk), wheel: { open: this.wheel.open, sel: this.wheel.sel, last: this.lastWheel }, nav: { ms: +this.navMs.toFixed(1), searches: this.nav.searches, expansions: this.nav.expansions },
      bpath: this.squad.bots.map((b) => (b.path ? b.path.length : -1)), bflash: this.squad.bots.map((b) => b.flashes),
      conduct: { ...this.occ.conduct }, stats: { ...this.stats }, morro: this.sp.debug(), loadout: { ...this.loadout }, armory: { ...this.armoryPos }, site: { x: this.occ.sx, z: this.occ.sz, nx: this.occ.site.nx, nz: this.occ.site.nz }, score: this.occ.score() };
  }
}
export { SUSPECT_DMG };
