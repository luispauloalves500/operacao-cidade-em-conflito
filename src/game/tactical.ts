/** CP03 — Combate e equipe: armário (loadout), vida/proteção, suspeitos, rendição/prisão, três bots,
 *  granada de luz, kit médico, ocorrência de teste, relatório. Integra os módulos puros ao jogo (Three.js + DOM). */
import * as THREE from 'three';
import type { Game } from './Game';
import { Rng } from '../util/rng';
import { Vitals } from '../combat/status';
import { type Loadout, loadLoadout, saveLoadout, weaponIds, armorValue, speedMul, HANDCUFFS, PRIMARY_LABEL, ARMOR_LABEL, PROFILE_LABEL, type Primary, type ArmorKind } from '../combat/loadout';
import { WEAPONS, weaponById, type WeaponDef } from '../combat/weapons';
import { makeActor, los, freeSpot, type Actor, type Target, EYE } from '../ai/tactical';
import { type Suspect, type SuspectEvent, type SuspectCtx, updateSuspect, yellAt, canCuff, cuff, stun, hitSuspect, isThreat, isSubdued, SUSPECT_DMG } from '../ai/suspects';
import { Squad, type Bot, type Victim, type SquadEvent, ORDER_LABEL, STATE_LABEL } from '../ai/squad';
import { Occurrence, type Evidence } from '../missions/occurrence';
import { PedView, POSES } from '../ai/pedView';
import { rayCircles } from '../world/collision';
import { SIDEWALK_H } from '../world/layout';
import type { Row } from '../ui/menu';

const SQUAD_LOOK = [{ skin: 0xc68642, name: 'Sgt. Vidal' }, { skin: 0x8d5524, name: 'Cb. Nunes' }, { skin: 0xe0ac69, name: 'Sd. Prado' }];
type Cand = { kind: 'armory' | 'cuff' | 'revive' | 'attend' | 'secure'; label: string; hold: number; ref: Actor | Evidence | null; d: number };
interface Grenade { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; t: number; live: boolean; }

export class Tactical {
  loadout: Loadout; vitals = new Vitals(100, 50, true); flashbangs = 2; medkits = 1; cuffs = HANDCUFFS;
  squad!: Squad; occ!: Occurrence; rng = new Rng(4242);
  private actorView!: PedView; private gunView!: THREE.InstancedMesh; private evView!: THREE.InstancedMesh; private armory!: THREE.Group; armoryPos = { x: 0, z: 0 };
  private grenades: Grenade[] = []; private white = 0; private hurt = 0; private yellCd = 0; private noise: { x: number; z: number; r: number } | null = null;
  private hold: { ref: unknown; t: number } | null = null; private frustum = new THREE.Frustum(); private pv = new THREE.Matrix4();
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private v = new THREE.Vector3(); private s1 = new THREE.Vector3(1, 1, 1);
  private hudT = 0; private sevents: SuspectEvent[] = []; private qevents: SquadEvent[] = []; private reportShown = false;
  stats = { yells: 0, surrenders: 0, cuffs: 0, flashes: 0, holdFire: 0, teleports: 0 };
  constructor(private g: Game) { this.loadout = loadLoadout(); }

  init(): void {
    const g = this.g, L = g.layout, col = g.district.collision;
    this.occ = new Occurrence(L.incident, 77, SIDEWALK_H);
    for (const p of this.occ.props()) {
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
    const bots = SQUAD_LOOK.map((l, i) => { const a = makeActor(10 + i, 'officer', l.name, sp.x + (i - 1) * 1.2, sp.z + 2.5 + i * 0.8, { skin: l.skin, shirt: 0x1f3a44, pants: 0x1d2328, hair: 0x2b3034 }, 100, 50); return Squad.makeBot(a, i); });
    this.squad = new Squad(bots); this.squad.resetTrail(sp.x, sp.z);
    // render: 1 InstancedMesh para todos os atores (≤ 12), armas e provas instanciadas
    this.actorView = new PedView(12); g.scene.add(this.actorView.mesh);
    const gunGeo = new THREE.BoxGeometry(0.05, 0.08, 0.36); gunGeo.translate(0, 0, -0.08);
    const metal = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.45, metalness: 0.6 });
    this.gunView = new THREE.InstancedMesh(gunGeo, metal, 16); this.gunView.frustumCulled = false; this.gunView.count = 0; g.scene.add(this.gunView);
    const evGeo = new THREE.BoxGeometry(0.06, 0.12, 0.3); this.evView = new THREE.InstancedMesh(evGeo, new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.4, metalness: 0.6, emissive: 0x3a2400 }), 8); this.evView.frustumCulled = false; this.evView.count = 0; g.scene.add(this.evView);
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
  openArmory(): void {
    const g = this.g; const d: Loadout = { ...this.loadout };
    const prim: Primary[] = ['cr5', 'sm7', 'nenhuma']; const arm: ArmorKind[] = ['leve', 'pesado', 'nenhum'];
    const cyc = <T,>(arr: T[], v: T, k: number) => arr[(arr.indexOf(v) + k + arr.length) % arr.length];
    const rows: Row[] = [
      { id: 'prim', label: 'Arma principal', value: () => PRIMARY_LABEL[d.primary], left: () => { d.primary = cyc(prim, d.primary, -1); g.menu.refreshValues(); }, right: () => { d.primary = cyc(prim, d.primary, 1); g.menu.refreshValues(); } },
      { id: 'll', label: 'Menos letal (ET-1 Sabiá)', value: () => (d.lessLethal ? 'Sim' : 'Não'), left: () => { d.lessLethal = !d.lessLethal; g.menu.refreshValues(); }, right: () => { d.lessLethal = !d.lessLethal; g.menu.refreshValues(); } },
      { id: 'vest', label: 'Colete', value: () => ARMOR_LABEL[d.armor], left: () => { d.armor = cyc(arm, d.armor, -1); g.menu.refreshValues(); }, right: () => { d.armor = cyc(arm, d.armor, 1); g.menu.refreshValues(); } },
      { id: 'helm', label: 'Capacete', value: () => (d.helmet ? 'Sim' : 'Não'), left: () => { d.helmet = !d.helmet; g.menu.refreshValues(); }, right: () => { d.helmet = !d.helmet; g.menu.refreshValues(); } },
      { id: 'flash', label: 'Granadas de luz (GL-1)', value: () => String(d.flashbangs), left: () => { d.flashbangs = Math.max(0, d.flashbangs - 1); g.menu.refreshValues(); }, right: () => { d.flashbangs = Math.min(2, d.flashbangs + 1); g.menu.refreshValues(); } },
      { id: 'med', label: 'Kits médicos', value: () => String(d.medkits), left: () => { d.medkits = Math.max(0, d.medkits - 1); g.menu.refreshValues(); }, right: () => { d.medkits = Math.min(2, d.medkits + 1); g.menu.refreshValues(); } },
      { id: 'prof', label: 'Perfil da equipe', value: () => PROFILE_LABEL[d.profile].split(' (')[0], left: () => { d.profile = d.profile === 'apoio' ? 'atendimento' : 'apoio'; g.menu.refreshValues(); }, right: () => { d.profile = d.profile === 'apoio' ? 'atendimento' : 'apoio'; g.menu.refreshValues(); } },
      { id: 'speed', label: 'Mobilidade', value: () => `${Math.round(speedMul(d) * 100)}%` , left: () => {}, right: () => {} },
      { id: 'ok', label: 'Confirmar e equipar', confirm: () => { this.loadout = d; saveLoadout(d); this.applyLoadout(true); g.resumeGame(); } },
      { id: 'cancel', label: 'Cancelar', confirm: () => g.resumeGame() },
    ];
    g.openScreen(() => g.menu.showCustom('armory', '<h2>Armário do batalhão</h2>', `<p class="hint">Algemas: ${HANDCUFFS} (fixo) · rádio, lanterna e câmera corporal sempre inclusos · ◀ ▶ altera</p>`, rows, () => g.resumeGame()));
  }

  // ---------- simulação ----------
  private targets(): Target[] {
    const g = this.g, p = g.player.pos; const inCar = g.mode === 'car';
    const t: Target[] = [{ id: 0, x: p.x, y: inCar ? g.vehicle.y : p.y, z: p.z, alive: this.vitals.alive, crouch: !inCar && g.player.crouching, moving: g.player.horizontalSpeed > 1.5, isPlayer: true }];
    for (const b of this.squad.bots) if (b.active && b.state !== 'down') t.push({ id: 1 + b.slot, x: b.x, y: b.y, z: b.z, alive: true, crouch: b.pose === 'crouchAim', moving: b.speed > 1, isPlayer: false });
    return t;
  }
  sctx(): SuspectCtx { return { world: this.g.district.collision, rng: this.rng, targets: this.targets(), bounds: this.g.net.bounds - 3, noise: this.noise }; }
  private inView = (x: number, z: number): boolean => { const c = this.g.camera.position; if (Math.hypot(x - c.x, z - c.z) > 45) return false; return this.frustum.containsPoint(this.v.set(x, 1, z)); };

  update(dt: number): void {
    const g = this.g, pl = g.player, occ = this.occ; const inCar = g.mode === 'car';
    this.pv.multiplyMatrices(g.camera.projectionMatrix, g.camera.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.pv);
    this.white = Math.max(0, this.white - dt * 0.45); this.hurt = Math.max(0, this.hurt - dt * 1.6); this.yellCd -= dt;
    if (!inCar) this.squad.pushTrail(pl.pos.x, pl.pos.z); else this.squad.resetTrail(g.vehicle.x, g.vehicle.z);
    // sirene perto do local alerta os suspeitos
    if (inCar && g.siren && Math.hypot(g.vehicle.x - occ.sx, g.vehicle.z - occ.sz) < 55) this.noise = { x: g.vehicle.x, z: g.vehicle.z, r: 80 };
    const near = Math.hypot(pl.pos.x - occ.sx, pl.pos.z - occ.sz) < 130;
    const sctx = this.sctx(); this.sevents.length = 0;
    if (near && occ.phase !== 'done' && occ.phase !== 'failed') for (const s of occ.suspects) updateSuspect(s, dt, sctx, this.sevents);
    else if (near) for (const s of occ.suspects) if (s.state === 'cuffed' || s.state === 'kneel' || s.state === 'down') updateSuspect(s, dt, sctx, this.sevents);
    this.noise = null;
    for (const e of this.sevents) this.onSuspectEvent(e);
    // equipe
    const civ: { x: number; z: number }[] = []; for (const pd of g.peds.active) if (pd.state !== 'down' && Math.abs(pd.x - pl.pos.x) < 40 && Math.abs(pd.z - pl.pos.z) < 40) civ.push(pd);
    this.qevents.length = 0;
    this.squad.update(dt, { world: g.district.collision, rng: this.rng, bounds: g.net.bounds - 3, player: { x: inCar ? g.vehicle.x : pl.pos.x, y: inCar ? g.vehicle.y : pl.pos.y, z: inCar ? g.vehicle.z : pl.pos.z, yaw: inCar ? g.vehicle.yaw : pl.yaw, alive: this.vitals.alive, inCar },
      suspects: occ.suspects, victims: occ.victims, civilians: civ, suspectCtx: sctx, profile: this.loadout.profile, inView: this.inView }, this.qevents);
    for (const e of this.qevents) this.onSquadEvent(e);
    this.updateGrenades(dt);
    // ocorrência
    const before = occ.phase;
    occ.update(dt, pl.pos.x, pl.pos.z, this.vitals.alive);
    if (before !== occ.phase) this.onPhase(occ.phase);
  }
  private onPhase(ph: string): void {
    const g = this.g;
    if (ph === 'onsite') { g.sfx.radio(); g.hud.toast(`NO LOCAL<br><small>${this.occ.name} · identifique ameaças pelo comportamento</small>`, 3.5); }
    else if (ph === 'report') { g.sfx.ding(); g.hud.toast('LOCAL SEGURO<br><small>Volte à viatura e envie o relatório</small>', 3.5); }
    else if (ph === 'failed') { g.sfx.radio(); this.showReport(); }
  }
  private shooterPos(a: Actor): THREE.Vector3 { const f = -Math.sin(a.yaw), z = -Math.cos(a.yaw); return new THREE.Vector3(a.x + f * 0.5 + Math.cos(a.yaw) * 0.12, a.y + (a.pose === 'crouchAim' ? 1.05 : 1.38) * a.height, a.z + z * 0.5 - Math.sin(a.yaw) * 0.12); }
  /** Disparo de NPC: a viatura bloqueia (corrige balas atravessando o carro). */
  private npcShot(from: THREE.Vector3, to: THREE.Vector3, hit: boolean, kind: string): boolean {
    const g = this.g; const d = this.v.copy(to).sub(from); const len = d.length(); d.normalize();
    const vc = rayCircles(from, d, len, g.vehicle.circles(), g.vehicle.y + 0.15);
    let end = to.clone(); let ok = hit;
    if (vc !== null && vc < len - 0.3) { end = from.clone().addScaledVector(d, vc); ok = false; g.fx.impact(end, d.clone().negate(), true); }
    else if (!hit) end.add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.3) * 1.2, (Math.random() - 0.5) * 1.6));
    g.fx.tracer(from, end); g.fx.muzzle(from); g.sfx.shotAt(kind, from.distanceTo(g.camera.position));
    return ok;
  }
  private onSuspectEvent(e: SuspectEvent): void {
    const g = this.g, occ = this.occ;
    if (e.type === 'shot') {
      const tp = new THREE.Vector3(e.target.x, e.target.y + (e.target.crouch ? 0.9 : 1.3), e.target.z);
      const hit = this.npcShot(this.shooterPos(e.s), tp, e.hit, 'cr5');
      g.peds.alarm(e.s.x, e.s.z, 40);
      if (!hit) return;
      if (e.target.isPlayer && g.mode === 'foot') { this.vitals.damage(e.dmg); this.hurt = Math.min(1, this.hurt + 0.55); g.sfx.hurt(); if (!this.vitals.alive) this.playerDown(); }
      else { const b = this.squad.bots[e.target.id - 1]; if (b) { b.vitals.damage(e.dmg); if (!b.vitals.alive) { occ.conduct.botsDown++; g.hud.toast(`${b.name.toUpperCase()} FERIDO<br><small>Segure E perto dele para socorrer</small>`, 2.5); } } }
    } else if (e.type === 'drop') { const y = g.district.collision.groundAt(e.x, e.z, 0.2, e.s.y + 0.6); occ.addEvidence(e.x, y, e.z); }
    else if (e.type === 'surrender') { this.stats.surrenders++; g.hud.toast('SUSPEITO SE RENDEU<br><small>Aproxime-se e segure E para algemar</small>', 2.5); }
    else if (e.type === 'escaped') { g.hud.toast('SUSPEITO FUGIU', 2); occ.note(`${e.s.name} fugiu.`); }
  }
  private onSquadEvent(e: SquadEvent): void {
    const g = this.g;
    if (e.type === 'shot') {
      const tp = new THREE.Vector3(e.s.x, e.s.y + (e.s.pose === 'crouchAim' ? 0.9 : 1.3), e.s.z);
      const hit = this.npcShot(this.shooterPos(e.bot), tp, e.hit, 'cr5');
      if (hit && hitSuspect(e.s, e.dmg) === 'down') { g.hud.toast(`${e.s.name.toUpperCase()} NEUTRALIZADO<br><small>pela equipe</small>`, 2); }
    } else if (e.type === 'cuffed') { this.stats.cuffs++; g.sfx.cuff(); g.hud.toast(`${e.bot.name.toUpperCase()} ALGEMOU UM SUSPEITO`, 2); }
    else if (e.type === 'attended') g.hud.toast(`${e.bot.name.toUpperCase()} ATENDEU A VÍTIMA`, 2);
    else if (e.type === 'revived') g.hud.toast(`${e.bot.name.toUpperCase()} SOCORREU ${e.other.name.toUpperCase()}`, 2);
    else if (e.type === 'teleport') this.stats.teleports++;
    else if (e.type === 'holdFire') this.stats.holdFire++;
    else if (e.type === 'yell' && Math.hypot(e.bot.x - g.player.pos.x, e.bot.z - g.player.pos.z) < 40) g.sfx.yell();
  }
  playerDown(): void {
    const g = this.g; const active = this.occ.phase === 'onsite' || this.occ.phase === 'dispatch' || this.occ.phase === 'report';
    if (active) this.occ.fail('Você foi incapacitado.'); else { this.vitals.revive(100); g.hud.toast('VOCÊ FOI SOCORRIDO', 2); }
  }

  // ---------- ações do jogador (a pé) ----------
  /** Retorna o texto do prompt e se a interação consumiu o botão E. */
  updateFoot(dt: number): { prompt: string; consumed: boolean } {
    const g = this.g, inp = g.input, pl = g.player; const pad = inp.lastDevice === 'pad'; const K = (k: string, p: string) => `<b>${pad ? p : k}</b>`;
    if (inp.pressed('yell') && this.yellCd <= 0) this.yell();
    if (inp.pressed('orderFollow')) { this.squad.order('follow'); this.orderToast('SEGUIR'); }
    if (inp.pressed('orderHold')) { this.squad.order('hold'); this.orderToast('AGUARDAR'); }
    if (inp.pressed('orderStack')) {
      const o = g.camera.position, d = g.camera.getWorldDirection(new THREE.Vector3());
      const h = g.district.collision.raycast(o, d, 30, (b) => b.maxY > 0.5 && b.tag !== 'limite');
      const t = h ? Math.max(1, h.t - 0.7) : 12; const pt = { x: o.x + d.x * t, z: o.z + d.z * t };
      const r = this.squad.order('stack', pt, pl.yaw); this.orderToast(r === 'breach' ? 'ENTRAR / LIMPAR' : 'EMPILHAR NO PONTO');
    }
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
      if (!this.hold || this.hold.ref !== c.ref) { this.releaseHold(); this.hold = { ref: c.ref, t: 0 }; if (c.kind === 'cuff') (c.ref as Suspect).claimed = 0; }
      this.hold.t += dt;
      if (this.hold.t >= c.hold) { this.complete(c); this.releaseHold(); return { prompt: '', consumed: true }; }
      return { prompt: `${key} — ${c.label} <i class="hold"><u style="width:${Math.round((this.hold.t / c.hold) * 100)}%"></u></i>`, consumed: true };
    }
    this.releaseHold();
    return { prompt: `${key} (segure) — ${c.label}`, consumed: inp.pressed('interact') };
  }
  private releaseHold(): void { if (this.hold && (this.hold.ref as Suspect)?.claimed === 0) (this.hold.ref as Suspect).claimed = -1; this.hold = null; }
  private orderToast(t: string): void { this.g.sfx.radio(); this.g.hud.toast(`EQUIPE: ${t}`, 1.6); }
  candidate(): Cand | null {
    const p = this.g.player.pos; const list: Cand[] = []; const dist = (x: number, z: number) => Math.hypot(x - p.x, z - p.z);
    const da = dist(this.armoryPos.x, this.armoryPos.z); if (da < 2.4) list.push({ kind: 'armory', label: 'Armário (equipamento)', hold: 0, ref: null, d: da });
    for (const s of this.occ.suspects) { const d = dist(s.x, s.z); if (canCuff(s) && d < 2 && (s.claimed === -1 || s.claimed === 0)) list.push({ kind: 'cuff', label: this.cuffs > 0 ? 'Algemar suspeito' : 'Sem algemas', hold: this.cuffs > 0 ? 1.0 : 0, ref: s, d }); }
    for (const b of this.squad.bots) { const d = dist(b.x, b.z); if (b.state === 'down' && d < 2) list.push({ kind: 'revive', label: `Socorrer ${b.name}`, hold: 1.5, ref: b, d }); }
    for (const v of this.occ.victims) { const d = dist(v.x, v.z); if (v.active && !v.attended && v.vitals.alive && d < 2) list.push({ kind: 'attend', label: 'Atender vítima', hold: 1.3, ref: v, d }); }
    for (const e of this.occ.evidence) { const d = dist(e.x, e.z); if (!e.secured && d < 1.9) list.push({ kind: 'secure', label: 'Apreender arma (prova)', hold: 0, ref: e, d }); }
    if (!list.length) return null; list.sort((a, b) => (a.d - (a.kind === 'secure' ? 0.6 : 0)) - (b.d - (b.kind === 'secure' ? 0.6 : 0))); return list[0];
  }
  private complete(c: Cand): void {
    const g = this.g;
    if (c.kind === 'armory') this.openArmory();
    else if (c.kind === 'cuff' && this.cuffs > 0) { if (cuff(c.ref as Suspect)) { this.cuffs--; this.stats.cuffs++; g.sfx.cuff(); g.hud.toast('SUSPEITO ALGEMADO<br><small>Prisão registrada</small>', 2); this.occ.note(`${(c.ref as Suspect).name} detido.`); } }
    else if (c.kind === 'revive') { const b = c.ref as Bot; b.vitals.revive(45); b.state = 'idle'; b.pose = 'walk'; g.sfx.ding(); g.hud.toast(`${b.name.toUpperCase()} SOCORRIDO`, 2); }
    else if (c.kind === 'attend') { (c.ref as Victim).attended = true; g.sfx.ding(); g.hud.toast('VÍTIMA ATENDIDA<br><small>Encaminhada com segurança</small>', 2); }
    else if (c.kind === 'secure') { (c.ref as Evidence).secured = true; g.sfx.reload(false); g.hud.toast('ARMA APREENDIDA<br><small>Prova registrada</small>', 2); }
  }
  yell(): void {
    const g = this.g, cam = g.camera.position; this.yellCd = 0.8; this.occ.conduct.yells++; this.stats.yells++; g.sfx.yell();
    const fwd = g.camera.getWorldDirection(new THREE.Vector3()); const sctx = this.sctx(); let comply = 0, heard = 0;
    for (const s of this.occ.suspects) {
      if (!s.active) continue; const d = Math.hypot(s.x - cam.x, s.z - cam.z); if (d > 26) continue;
      const vis = los(g.district.collision, cam.x, cam.y, cam.z, s.x, s.y + 1.4, s.z); if (!vis && d > 9) continue;
      const dir = this.v.set(s.x - cam.x, s.y + 1.2 - cam.y, s.z - cam.z).normalize(); const aimed = vis && dir.dot(fwd) > 0.985;
      const r = yellAt(s, sctx, aimed, 1); if (r !== 'none') heard++; if (r === 'comply') { comply++; this.stats.surrenders++; }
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
    const g = this.g, col = g.district.collision; g.fx.burst(p, 80, 0.22); g.sfx.bang(); g.peds.alarm(p.x, p.z, 30);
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
  rayActors(o: THREE.Vector3, d: THREE.Vector3, maxT: number): { t: number; a: Actor; head: boolean } | null {
    let best: { t: number; a: Actor; head: boolean } | null = null;
    const all: Actor[] = [...this.occ.suspects, ...this.squad.bots, ...this.occ.victims];
    for (const a of all) {
      if (!a.active) continue; const pose = POSES[a.pose]; const down = a.pose === 'down';
      const top = down ? 0.45 : (1.78 - pose[4]) * a.height; const r = down ? 0.55 : 0.33;
      const t = rayCircles(o, d, best ? best.t : maxT, [{ x: a.x, z: a.z, r, h: top }], a.y); if (t === null) continue;
      const y = o.y + d.y * t - a.y; best = { t, a, head: !down && y > top - 0.27 };
    }
    return best;
  }
  /** Efeito do acerto do jogador; registra conduta (força contra rendido, fogo amigo, civil). */
  onPlayerHit(h: { a: Actor; head: boolean }, def: WeaponDef): string {
    const g = this.g, a = h.a, occ = this.occ; const less = !!def.stun;
    if (a.kind === 'suspect') {
      const s = a as Suspect; const justified = isThreat(s) || (s.state === 'flee' && s.hasWeapon);
      if (!justified && (isSubdued(s) || s.state === 'cuffed' || !s.hasWeapon)) { occ.conduct.unjustified++; g.hud.toast('USO DE FORÇA INJUSTIFICADO<br><small>Suspeito sem ameaça — conduta registrada</small>', 2.5); }
      if (less) { stun(s, def.stun!); g.hud.toast('SUSPEITO ATORDOADO<br><small>Ordene a rendição (F) ou algeme (E)</small>', 2); return 'stun'; }
      const r = hitSuspect(s, def.damage * (h.head ? 2 : 1)); g.hud.hitmarker();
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
    const mm = Math.floor(occ.time / 60), ss = Math.floor(occ.time % 60);
    const body = `<div class="report"><span class="grade">${sc.grade}</span>
      <b>${occ.name}</b><br>${failed ? `<span style="color:#ff7a5a">Falhou: ${occ.failReason}</span>` : 'Concluída'} · tempo ${mm}:${String(ss).padStart(2, '0')}
      <table><tr><td>Objetivos</td><td>${sc.objectives}/30</td></tr><tr><td>Proteção de civis</td><td>${sc.civilians}/30</td></tr><tr><td>Provas</td><td>${sc.evidence}/20</td></tr>
      <tr><td>Equipe</td><td>${sc.team}/10</td></tr><tr><td>Conduta</td><td>${sc.conduct}/10</td></tr><tr><td>Bônus</td><td>+${sc.bonus}</td></tr><tr><td><b>Total</b></td><td><b>${sc.total}</b></td></tr></table>
      <small>${sc.lines.join('<br>')}</small></div>`;
    const rows: Row[] = [
      { id: 'again', label: 'Repetir ocorrência', confirm: () => g.restartOccurrence() },
      { id: 'cont', label: failed ? 'Voltar ao batalhão' : 'Continuar patrulha', confirm: () => { if (failed) g.respawnAtBase(); g.resumeGame(); } },
    ];
    this.reportShown = true;
    g.openScreen(() => g.menu.showCustom('report', `<h2>${failed ? 'Ocorrência falhou' : 'Relatório da ocorrência'}</h2>`, body, rows, null));
  }
  get reportOpen(): boolean { return this.reportShown; }
  submitReport(): boolean { if (!this.occ.submitReport()) return false; this.g.sfx.radio(); this.showReport(); return true; }
  reset(): void {
    this.occ.reset(); this.releaseHold(); this.reportShown = false; this.vitals = new Vitals(100, armorValue(this.loadout), this.loadout.helmet);
    this.flashbangs = this.loadout.flashbangs; this.medkits = this.loadout.medkits; this.cuffs = HANDCUFFS; this.white = 0; this.hurt = 0;
    for (const gr of this.grenades) { gr.live = false; gr.mesh.visible = false; }
    const p = this.g.player.pos; this.squad.resetTrail(p.x, p.z);
    for (const b of this.squad.bots) { b.vitals = new Vitals(100, 50); b.state = 'idle'; b.order = 'follow'; b.goal = null; b.active = true; b.taskRef = null; b.x = p.x + (b.slot - 1) * 1.2; b.z = p.z + 2.5 + b.slot * 0.8; b.y = p.y; }
    const ap = this.armoryPos; void ap;
  }
  /** Obstáculos para o trânsito (carros param para policiais e suspeitos). */
  obstacles(out: { x: number; z: number; r: number }[]): void { for (const a of [...this.occ.suspects, ...this.squad.bots, ...this.occ.victims]) if (a.active) out.push({ x: a.x, z: a.z, r: 0.4 }); }
  gpsTarget(): { name: string; x: number; z: number } | null {
    const o = this.occ; if (o.phase === 'dispatch' || o.phase === 'onsite') return { name: o.site.name, x: o.sx, z: o.sz };
    if (o.phase === 'report') return { name: 'Viatura UOE-01', x: this.g.vehicle.x, z: this.g.vehicle.z };
    return null;
  }
  get active(): boolean { return this.occ.phase === 'dispatch' || this.occ.phase === 'onsite' || this.occ.phase === 'report'; }

  // ---------- render / HUD ----------
  render(cam: THREE.Camera, frustum: THREE.Frustum, maxDist: number): number {
    const all: Actor[] = [...this.occ.suspects, ...this.squad.bots, ...this.occ.victims];
    const n = this.actorView.update(all, cam, frustum, maxDist);
    let k = 0; const gm = this.gunView;
    for (const a of all) {
      if (!a.active || a.pose === 'down' || k >= 16) continue;
      const armed = a.kind === 'officer' || (a.kind === 'suspect' && (a as Suspect).hasWeapon); if (!armed) continue;
      if (Math.hypot(a.x - cam.position.x, a.z - cam.position.z) > maxDist) continue;
      const pose = POSES[a.pose]; const h = a.height; const aiming = pose[0] > 1 && pose[0] < 2;
      const lx = aiming ? 0.1 : 0.24, ly = aiming ? (1.36 - pose[4]) * h : 0.93 * h, lz = aiming ? -0.48 : -0.1;
      const c = Math.cos(a.yaw), s = Math.sin(a.yaw);
      this.v.set(a.x + lx * c + lz * s, a.y + ly, a.z - lx * s + lz * c);
      this.e.set(aiming ? 0 : -0.9, a.yaw, 0); this.q.setFromEuler(this.e); this.m.compose(this.v, this.q, this.s1); gm.setMatrixAt(k++, this.m);
    }
    gm.count = k; gm.instanceMatrix.needsUpdate = true;
    let j = 0; for (const e of this.occ.evidence) { if (e.secured || j >= 8) continue; this.v.set(e.x, e.y + 0.035, e.z); this.e.set(0, e.id * 1.7, Math.PI / 2); this.q.setFromEuler(this.e); this.m.compose(this.v, this.q, this.s1); this.evView.setMatrixAt(j++, this.m); }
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
        else if (s.state === 'kneel' || s.state === 'surrender') { t = 'RENDIDO · ALGEMAR'; } else if (s.state === 'stunned') { t = 'ATORDOADO'; }
        else if (s.hasWeapon) { t = s.state === 'fight' ? 'AMEAÇA · ATIRANDO' : 'SUSPEITO ARMADO'; c = 'threat'; } else if (s.state !== 'idle') { t = s.state === 'flee' ? 'SUSPEITO EM FUGA' : 'SUSPEITO'; }
        if (t) put(s.x, s.y + 2.05 * s.height - POSES[s.pose][4], s.z, t, c);
      }
      for (const v of this.occ.victims) { const d = Math.hypot(v.x - cp.x, v.z - cp.z); if (v.active && d < 25) put(v.x, v.y + 1.6, v.z, v.attended ? 'VÍTIMA ATENDIDA' : 'VÍTIMA · ATENDER', 'vic'); }
      for (const b of this.squad.bots) { const d = Math.hypot(b.x - cp.x, b.z - cp.z); if (b.active && d < 50 && d > 1.5) put(b.x, b.y + (b.state === 'down' ? 0.9 : 2.05 - POSES[b.pose][4]), b.z, b.state === 'down' ? `${b.name} · FERIDO` : b.name, b.state === 'down' ? 'threat' : 'team'); }
      for (const e of this.occ.evidence) if (!e.secured && Math.hypot(e.x - cp.x, e.z - cp.z) < 12) put(e.x, e.y + 0.5, e.z, 'ARMA · APREENDER', 'ev');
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
    const util = `<b>${pad ? 'RB' : 'G'}</b> Luz ×${this.flashbangs} · <b>${pad ? 'R3' : 'H'}</b> Kit ×${this.medkits} · Algemas ×${this.cuffs}`;
    g.hud.tactical({ hp: this.vitals.hp, armor: this.vitals.armor, util, squad, tags, white: this.white, hurt: this.hurt });
  }
  /** Estado resumido para testes automatizados. */
  debug(): Record<string, unknown> {
    return { phase: this.occ.phase, hp: this.vitals.hp, armor: this.vitals.armor, flash: this.flashbangs, med: this.medkits, cuffs: this.cuffs,
      suspects: this.occ.suspects.map((s) => ({ state: s.state, claimed: s.claimed, x: +s.x.toFixed(2), z: +s.z.toFixed(2), armed: s.hasWeapon, hp: s.vitals.hp })),
      bots: this.squad.bots.map((b) => ({ state: b.state, order: b.order, x: +b.x.toFixed(2), z: +b.z.toFixed(2), active: b.active, hp: b.vitals.hp, taskT: +b.taskT.toFixed(2), stuckT: b.stuckT, trail: b.useTrail, ref: b.taskRef?.id ?? null })),
      victims: this.occ.victims.map((v) => ({ attended: v.attended, x: +v.x.toFixed(2), z: +v.z.toFixed(2) })), evidence: this.occ.evidence.map((e) => ({ secured: e.secured, x: +e.x.toFixed(2), z: +e.z.toFixed(2) })),
      conduct: { ...this.occ.conduct }, stats: { ...this.stats }, loadout: { ...this.loadout }, armory: { ...this.armoryPos }, site: { x: this.occ.sx, z: this.occ.sz, nx: this.occ.site.nx, nz: this.occ.site.nz }, score: this.occ.score() };
  }
}
export { SUSPECT_DMG };
