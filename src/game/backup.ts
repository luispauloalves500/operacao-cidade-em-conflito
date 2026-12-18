/** v1.1.0: Reforço policial aliado ("Pedir reforço" — tecla K ou menu de pausa).
 *  Roteia uma viatura PM/UOE pelas ruas com giroflex azul/branco e sirene posicional com Doppler;
 *  ao estacionar, desembarca 2 policiais aliados que dão cobertura e engajam apenas suspeitos armados. */
import * as THREE from 'three';
import type { Game } from './Game';
import { makeActor, moveActor, type Actor } from '../ai/tactical';
import type { Suspect } from '../ai/suspects';
import { ReinforcementCar, arrivalFor, exitPoints, nearestSeg, roadRoute, type Pt } from './reinforce';

export const BACKUP = { cooldown: 45, officers: 2, fireRange: 48, fireCd: 0.72, dmg: 24 };

export interface BackupOfficer extends Actor { shotCd: number; anchorX: number; anchorZ: number; targetId: number; }

/** Verifica se o jogador pode pedir reforço policial agora. Puro. */
export function canCallBackup(s: { active: boolean; cooldown: number; occActive: boolean; phase: string }): { ok: boolean; reason?: string } {
  if (!s.occActive || s.phase === 'done' || s.phase === 'failed') return { ok: false, reason: 'Sem ocorrência ativa no momento.' };
  if (s.active) return { ok: false, reason: 'Reforço policial já está no local ou a caminho.' };
  if (s.cooldown > 0.05) return { ok: false, reason: `Aguarde ${Math.ceil(s.cooldown)} s para pedir novo reforço.` };
  return { ok: true };
}

/** Escolhe o suspeito armado/em combate mais próximo (nunca atira em civis, rendidos ou algemados). Puro. */
export function selectBackupTarget(pos: { x: number; z: number }, suspects: readonly Suspect[], maxRange = BACKUP.fireRange): Suspect | null {
  let best: Suspect | null = null, bd = maxRange;
  for (const s of suspects) {
    if (!s.active || !s.vitals.alive) continue;
    if (s.state !== 'fight' && !(s.hasWeapon && s.state === 'alert')) continue;
    const d = Math.hypot(s.x - pos.x, s.z - pos.z);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

const NAMES = ['Cb. Rocha', 'Sd. Lima'];

export class BackupLayer {
  car: ReinforcementCar | null = null;
  officers: BackupOfficer[] = [];
  cooldown = 0;
  lastRoute: { pts: Pt[]; stop: Pt; turned: boolean } | null = null;
  stats = { calls: 0, arrived: 0, disembarked: 0, shots: 0, hits: 0, cleaned: 0, routed: 0 };
  private occRef: unknown = null;
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();

  constructor(private g: Game) {}

  get active(): boolean { return !!this.car || this.officers.length > 0; }

  /** Pede reforço policial aliado (tecla K ou menu de pausa). */
  call(): boolean {
    const g = this.g, o = g.tac.occ;
    const chk = canCallBackup({ active: this.active, cooldown: this.cooldown, occActive: !!o && g.tac.active, phase: o?.phase ?? 'done' });
    if (!chk.ok) { g.hud.toast(`REFORÇO INDISPONÍVEL<br><small>${chk.reason}</small>`, 2.0); return false; }
    this.occRef = o;
    this.cooldown = BACKUP.cooldown;
    this.stats.calls++;
    const p = g.player.pos;
    // alvo de parada na rua perto do jogador/ocorrência, longe do ponto de ameaça principal
    const threat = selectBackupTarget(p, o.suspects, 120);
    const avoidX = threat ? threat.x : o.site.x, avoidZ = threat ? threat.z : o.site.z;
    const pts = this.routeFor(p.x, p.z, avoidX, avoidZ, o.site);
    this.car = new ReinforcementCar(pts, 'sedan', g.trafficView.material, g.district.collision, o.ground, 'ally');
    g.scene.add(this.car.mesh);
    g.sfx.radio();
    g.hud.toast('REFORÇO POLICIAL A CAMINHO!<br><small>Viatura UOE-02 vindo pelas ruas · giroflex azul/branco</small>', 2.6);
    o.note('Reforço policial aliado acionado via rádio.');
    return true;
  }

  private routeFor(tx: number, tz: number, avoidX: number, avoidZ: number, site: { x: number; z: number; nx: number; nz: number }): Pt[] {
    const segs = this.g.roadSegs();
    const n = nearestSeg(segs, tx, tz);
    if (n && n.d < 26) {
      const r = roadRoute(segs, tx, tz, avoidX, avoidZ);
      if (r) { this.stats.routed++; this.lastRoute = r; return r.pts; }
    }
    const a = arrivalFor(site, 1, 'sedan');
    this.lastRoute = null;
    return [[a.sx, a.sz], [a.ex, a.ez]];
  }

  private disembark(): void {
    const g = this.g, o = g.tac.occ, car = this.car;
    if (!car || !o) return;
    car.disembarked = true;
    this.stats.arrived++;
    const threat = selectBackupTarget(car, o.suspects, 120);
    const tx = threat ? threat.x : o.site.x, tz = threat ? threat.z : o.site.z;
    const pts = exitPoints(car.x, car.z, car.yaw, car.a.len, tx, tz, BACKUP.officers);
    this.officers = pts.map((q, i) => {
      const a = makeActor(580 + i, 'officer', NAMES[i % NAMES.length], q.x, q.z, { skin: i === 0 ? 0xc68642 : 0x8d5524, shirt: 0x162844, pants: 0x111722, hair: 0x151210 }, 110, 60);
      a.y = o.ground; a.armed = true; a.pose = 'aim';
      return Object.assign(a, { shotCd: 0.45 + i * 0.25, anchorX: q.x, anchorZ: q.z, targetId: -1 });
    });
    this.stats.disembarked += this.officers.length;
    g.sfx.door(); g.replay?.mark('backup', 'Reforço policial no local');
    g.hud.toast(`REFORÇO NO LOCAL!<br><small>${this.officers.length} policiais aliados desembarcaram em apoio</small>`, 2.3);
  }

  clear(): void {
    this.g.sfx.updateSiren('ally', 0);
    if (this.car) { this.car.dispose(this.g.scene); this.car = null; this.stats.cleaned++; }
    this.officers = [];
    this.occRef = null;
  }

  update(dt: number): void {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (!this.active) return;
    const g = this.g, o = g.tac.occ;
    if (!o || !g.tac.active || o !== this.occRef || o.phase === 'done' || o.phase === 'failed') { this.clear(); return; }
    if (this.car && this.car.state !== 'gone') {
      if (this.car.update(dt, { cars: g.allTrafficCars(), segs: g.roadSegs(), time: g.simTime }) && !this.car.disembarked) this.disembark();
      g.sfx.updateSiren('ally', this.car.siren, { x: this.car.x, z: this.car.z, vx: this.car.vx, vz: this.car.vz }, g.listener2D());
    }
    const world = g.district.collision;
    for (const b of this.officers) {
      if (!b.active) continue;
      if (!b.vitals.alive) { b.pose = 'down'; b.speed = 0; continue; }
      const tgt = selectBackupTarget(b, o.suspects);
      b.targetId = tgt ? tgt.id : -1;
      if (tgt) {
        const dx = tgt.x - b.x, dz = tgt.z - b.z, d = Math.hypot(dx, dz) || 1;
        b.yaw = Math.atan2(-dx, -dz);
        b.pose = d > 18 ? 'aim' : 'crouchAim';
        if (d > 17) moveActor(world, b, (dx / d) * 3.4, (dz / d) * 3.4, dt, 500);
        else { b.speed = 0; }
        b.shotCd -= dt;
        if (b.shotCd <= 0 && d < BACKUP.fireRange) {
          b.shotCd = BACKUP.fireCd + (b.id % 2) * 0.14;
          this.stats.shots++;
          this.v1.set(b.x, b.y + 1.45, b.z);
          this.v2.set(tgt.x, tgt.y + 1.15, tgt.z);
          g.fx.tracer(this.v1, this.v2, false);
          g.sfx.shot('cr5');
          // evita fogo amigo: só acerta o suspeito alvo se não houver civil na linha imediata
          const clear = !o.victims.some((v) => v.active && Math.hypot(v.x - tgt.x, v.z - tgt.z) < 1.2);
          if (clear && Math.random() < 0.72) {
            this.stats.hits++;
            tgt.vitals.damage(BACKUP.dmg);
            if (!tgt.vitals.alive) { tgt.state = 'down'; tgt.pose = 'down'; tgt.hasWeapon = false; tgt.armed = false; }
          }
        }
      } else {
        // sem ameaça ativa: mantém posição junto à viatura/âncora
        const dx = b.anchorX - b.x, dz = b.anchorZ - b.z, d = Math.hypot(dx, dz);
        b.pose = d > 1.2 ? 'walk' : 'aim';
        if (d > 1.2) moveActor(world, b, (dx / d) * 2.6, (dz / d) * 2.6, dt, 500);
        else b.speed = 0;
      }
    }
  }
}
