/** CP05 · Operação especial "Morro do Cruzeiro": liga a MorroOp (pura) ao jogo — blindado, gatilhos de ondas,
 *  IA dos bandidos com a grade do morro, moradores se abrigando, barricadas, checkpoints, piloto automático
 *  (posto de atirador) e rota de GPS pela estrada do morro. */
import type { Game } from './Game';
import type { Tactical } from './tactical';
import { MorroOp, type Civ, type MorroSnap } from '../missions/morroOp';
import { type GangCtx, type GangEvent, updateGangster } from '../ai/gangster';
import { moveActor, faceTo } from '../ai/tactical';
import { isThreat } from '../ai/suspects';
import type { DriveInput } from '../vehicles/vehicle';
import { route } from '../world/roadnet';
import { followPath, newAutoState, closestOnPath, type AutoState } from '../vehicles/autopilot';

interface PlayerSnap { x: number; y: number; z: number; yaw: number; hp: number; armor: number; flash: number; med: number; cuffs: number; gate: boolean; ammo: { mag: number; reserve: number }[]; bots: { hp: number }[] }

export class SpecialOp {
  private gevents: GangEvent[] = []; private reportT = -1; private psnap: PlayerSnap | null = null; private ap: AutoState = newAutoState(); arrived = false;
  bossBroken = false; budget = { n: 3 }; stats = { barricades: 0, vehicleHits: 0, checkpoints: 0, restores: 0, autopilot: 0 };
  constructor(private g: Game, private t: Tactical) {}
  get op(): MorroOp | null { return this.t.occ instanceof MorroOp ? this.t.occ : null; }
  /** Ponto de embarque: rua norte do bairro, antes da subida (de frente para o morro). */
  staging(): { x: number; z: number; yaw: number } { const L = this.g.morroL; return { x: L.rx, z: L.start.z + 16, yaw: 0 }; }
  /** Rota da estrada do morro (eixo das pistas) do embarque até o largo. */
  roadPath(): [number, number][] {
    const L = this.g.morroL; const [A, B, C] = L.road; const s = this.staging();
    return [[s.x, s.z], [A.c, B.c + 4], [A.c - 4, B.c], [C.c + 4, B.c], [C.c, B.c - 4], [C.c, L.entrance.z + 4]];
  }
  start(): void {
    const g = this.g, t = this.t, op = this.op; if (!op) return;
    g.useVehicle('blindado'); const s = this.staging(); g.blindado.recover({ x: s.x, z: s.z, yaw: s.yaw, y: 0 }); g.blindado.damage = 0;
    g.morro.closeGate(); g.morro.resetBarricades(); this.reportT = -1; this.psnap = null; this.arrived = false; this.ap = newAutoState(); this.bossBroken = false;
    const px = s.x - 3.2, pz = s.z + 1.5; Object.assign(g.player.pos, { x: px, y: g.district.collision.groundAt(px, pz, 0.35, 1), z: pz }); g.player.yaw = 0; g.player.pitch = 0; g.player.vel = { x: 0, y: 0, z: 0 };
    t.squad.resetTrail(px, pz); for (const b of t.squad.bots) { b.x = px - 1.2 + b.slot * 1.2; b.z = pz + 2.2; b.y = g.player.pos.y; b.state = 'idle'; b.active = true; b.goal = null; b.path = null; }
    g.stage = Math.max(1, g.stage); this.clearAccess(40);
    g.sfx.radio(); g.hud.toast('CENTRAL → UOE · OPERAÇÃO ESPECIAL<br><small>Morro do Cruzeiro: capturar (ou neutralizar) o dono do morro · embarque no blindado (E)</small>', 5);
  }
  end(): void { const g = this.g; if (g.mode === 'car') g.exitCar(true); g.useVehicle('viatura'); g.morro.closeGate(); g.morro.resetBarricades(); this.psnap = null; this.reportT = -1; }
  gctx(): GangCtx {
    const op = this.op!; const sc = this.t.sctx();
    return { ...sc, bounds: 400, nav: this.g.morro.nav, escape: op.L.compound.escape, bossBroken: op.bossBroken, budget: this.budget };
  }
  update(dt: number): void {
    const g = this.g, t = this.t, op = this.op; if (!op) return;
    const inCar = g.mode === 'car'; const px = inCar ? g.vehicle.x : g.player.pos.x, pz = inCar ? g.vehicle.z : g.player.pos.z;
    op.trigger(px, pz, inCar && g.vehicle === g.blindado);
    for (const e of op.events) {
      if (e.type === 'wave') { g.sfx.radio(); g.hud.toast(`CONTATO!<br><small>${e.name} · bandidos nas lajes e becos</small>`, 2.6); }
      else if (e.type === 'ambush') { g.sfx.radio(); g.hud.toast('EMBOSCADA NA ESTRADA!<br><small>Tiros contra o blindado · siga em frente ou assuma o posto de atirador (T)</small>', 3.2); }
      else if (e.type === 'checkpoint') { this.saveCheckpoint(); this.stats.checkpoints++; g.career.autosave(`Checkpoint: ${e.name}`); g.sfx.ding(); g.hud.toast(`CHECKPOINT<br><small>${e.name}</small>`, 2.2); }
      else if (e.type === 'broken') { g.sfx.radio(); g.hud.toast('SEGURANÇAS FORA DE COMBATE<br><small>O dono do morro está acuado: voz de prisão (F) ou granada de luz</small>', 3.2); }
      else if (e.type === 'stage' && e.name === 'boss') { g.sfx.radio(); g.hud.toast('CASA DO DONO À VISTA<br><small>Portão fechado: arrombe (E) ou mande empilhar (Tab)</small>', 3); }
    }
    op.events.length = 0;
    if (op.boss) op.boss.noBotFire = op.bossBroken;
    // bandidos (só os próximos gastam CPU; orçamento de caminhos compartilhado)
    this.budget.n = 3; const ctx = this.gctx(); this.gevents.length = 0;
    const live = op.phase === 'dispatch' || op.phase === 'onsite' || op.phase === 'report';
    if (live) for (const s of op.gang) { if (!s.active && s.state === 'idle') continue; if (Math.hypot(s.x - px, s.z - pz) > 140 && s.state !== 'flee') continue; updateGangster(s, dt, ctx, this.gevents); }
    for (const e of this.gevents) {
      if (e.type === 'panic') { g.sfx.radio(); g.hud.toast('O DONO DO MORRO ESTÁ FUGINDO!<br><small>Pelos fundos da casa · intercepte-o</small>', 3); op.note('Dono do morro tentou fugir.'); }
      else if (e.type === 'intercepted') { g.sfx.yell(); g.hud.toast('DONO DO MORRO INTERCEPTADO<br><small>Rendido · algeme (segure E)</small>', 3); op.note('Dono do morro interceptado na fuga.'); }
      else t.handleSuspectEvent(e);
    }
    this.updateCivs(dt, op.civs, op);
    // barricadas: o blindado empurrando derruba (o carro comum não)
    const v = g.vehicle;
    if (inCar && v.touched.has('barricada')) {
      const pushing = Math.max(g.drive.throttle, g.drive.brake) > 0.2; const imp = v.lastImpact && v.lastImpact.tag === 'barricada' ? v.lastImpact.speed : 0;
      let bi = -1, bd = 1e9; for (const b of g.morro.barricades) { if (!b.alive) continue; const d = Math.hypot(b.x - v.x, b.z - v.z); if (d < bd) { bd = d; bi = b.i; } }
      if (bi >= 0 && bd < 7) {
        const mul = v === g.blindado ? 1 : 0.08; const dmg = ((pushing ? 45 * dt : 0) + imp * 6) * mul;
        if (dmg > 0 && g.morro.damageBarricade(bi, dmg)) { this.stats.barricades++; g.sfx.crash(9); g.hud.toast(`BARRICADA DERRUBADA<br><small>${g.morro.barricades[bi].kind === 'entulho' ? 'Entulho' : 'Pneus em chamas'} · siga subindo</small>`, 2.2); op.note('Barricada removida pelo blindado.'); }
        else if (v !== g.blindado && pushing && v.stuckTime > 1.5) g.hud.toast('A viatura comum não remove barricadas — use o blindado', 1.5);
      }
    }
    // relatório automático (comunicado pelo rádio)
    if (op.phase === 'report') { if (this.reportT < 0) this.reportT = 4; this.reportT -= dt; if (this.reportT <= 0) { this.reportT = -1; t.submitReport(); } }
  }
  /** Moradores: andam devagar e correm para o abrigo quando há tiroteio por perto. */
  private updateCivs(dt: number, civs: Civ[], op: MorroOp): void {
    const w = this.g.district.collision;
    for (const c of civs) {
      if (!c.vitals.alive) { c.pose = 'down'; continue; }
      if (!c.hidden) {
        const danger = op.gang.some((s) => (isThreat(s) || s.state === 'fight') && Math.hypot(s.x - c.x, s.z - c.z) < 30);
        if (danger) {
          const d = Math.hypot(c.hide.x - c.x, c.hide.z - c.z);
          if (d < 0.6) { c.hidden = true; c.pose = 'sit'; c.speed = 0; continue; }
          faceTo(c, c.hide.x, c.hide.z); c.pose = 'walk'; const sp = 3.6; moveActor(w, c, ((c.hide.x - c.x) / d) * sp, ((c.hide.z - c.z) / d) * sp, dt, 400); c.speed = sp; c.phase += dt * sp * 2.2;
        } else { c.speed = 0; c.pose = 'walk'; }
      }
    }
  }
  // ---------- checkpoints ----------
  private saveCheckpoint(): void {
    const g = this.g, t = this.t, op = this.op!; op.snapshot(); const cp = op.L.checkpoints[op.cp]; const p = g.player.pos;
    this.psnap = { x: cp ? cp.x : p.x, y: cp ? cp.y : p.y, z: cp ? cp.z : p.z, yaw: g.player.yaw, hp: Math.max(60, t.vitals.hp), armor: t.vitals.armor, flash: Math.max(1, t.flashbangs), med: Math.max(1, t.medkits), cuffs: Math.max(3, t.cuffs), gate: g.morro.gateOpen,
      ammo: g.weapons.map((w) => ({ mag: w.def.magSize, reserve: Math.max(w.reserve, w.def.magSize * 2) })), bots: t.squad.bots.map((b) => ({ hp: Math.max(60, b.vitals.hp) })) };
  }
  get hasCheckpoint(): boolean { return !!this.psnap && !!this.op?.snap; }
  restoreCheckpoint(): boolean {
    const g = this.g, t = this.t, op = this.op; const ps = this.psnap; if (!op || !ps || !op.snap) return false;
    this.stats.restores++; if (g.mode === 'car') g.exitCar(true);
    op.restore(op.snap as MorroSnap); this.reportT = -1;
    if (ps.gate) g.morro.openGate(); else g.morro.closeGate();
    for (const b of g.morro.barricades) if (b.alive) g.morro.damageBarricade(b.i, 1e4); // as barricadas ficam antes dos checkpoints
    Object.assign(g.player.pos, { x: ps.x, y: ps.y, z: ps.z }); g.player.vel = { x: 0, y: 0, z: 0 }; g.player.yaw = this.faceStairs(ps.x, ps.z, ps.y); g.player.pitch = 0;
    t.restoreVitals(ps.hp, ps.armor, ps.flash, ps.med, ps.cuffs); g.weapons.forEach((w, i) => { const a = ps.ammo[i]; if (a) { w.mag = a.mag; w.reserve = a.reserve; w.phase = 'ready'; } });
    t.squad.resetTrail(ps.x, ps.z);
    t.squad.bots.forEach((b, i) => { b.vitals.revive(ps.bots[i]?.hp ?? 100); b.state = 'idle'; b.order = 'follow'; b.goal = null; b.path = null; b.taskRef = null; b.active = true; b.x = ps.x - 1.2 + i * 1.2; b.z = ps.z + 1.8; b.y = ps.y; });
    t.afterRestore(); g.sfx.radio(); g.hud.toast(`DE VOLTA AO CHECKPOINT<br><small>${op.L.checkpoints[op.cp]?.name ?? ''}</small>`, 2.5);
    return true;
  }
  /** Direção (yaw) para a escada mais próxima que sobe a partir do ponto (útil ao voltar ao checkpoint). */
  faceStairs(x: number, z: number, y: number): number {
    let best: { x: number; z: number } | null = null, bd = 1e9;
    for (const st of this.g.morroL.stairs) { if (Math.abs(st.yBot - y) > 1.2) continue; const sx = (st.x0 + st.x1) / 2, sz = st.zBot; const d = Math.hypot(sx - x, sz - z); if (d < bd) { bd = d; best = { x: sx, z: sz }; } }
    return best ? Math.atan2(-(best.x - x), -(best.z - z)) : 0;
  }
  // ---------- portão da casa do dono ----------
  get gateClosed(): boolean { return !this.g.morro.gateOpen; }
  gateCenter(): { x: number; z: number; y: number } { const c = this.g.morroL.compound; return { x: (c.gate.x0 + c.gate.x1) / 2, z: (c.gate.z0 + c.gate.z1) / 2, y: c.y }; }
  breachGate(why = 'Portão arrombado'): void {
    const g = this.g, op = this.op; if (!op || g.morro.gateOpen) return; g.morro.openGate(); const c = this.gateCenter();
    this.t.makeNoise(c.x, c.z, 30); g.sfx.bang(); g.sfx.crash(7); g.hud.toast(`${why.toUpperCase()}<br><small>Seguranças no quintal · use a granada de luz</small>`, 2.6); op.note(why + '.');
  }
  // ---------- GPS ----------
  gpsTarget(): { name: string; x: number; z: number; y?: number } | null {
    const op = this.op, g = this.g; if (!op) return null; const L = op.L;
    if (op.phase === 'dispatch') { if (g.mode !== 'car' || g.vehicle !== g.blindado) return { name: 'Blindado UOE', x: g.blindado.x, z: g.blindado.z, y: g.blindado.y }; return { name: 'Entrada da favela', x: L.entrance.x, z: L.entrance.z, y: L.entrance.y }; }
    if (op.phase === 'onsite') {
      const b = op.boss;
      if (op.stage === 'boss' || op.cp >= L.checkpoints.length - 1) {
        if (b.state === 'cuffed' || b.state === 'down') return { name: 'Contabilidade (prova)', x: op.ledger.x, z: op.ledger.z, y: op.ledger.y };
        if (this.gateClosed) { const c = this.gateCenter(); return { name: 'Portão da casa do dono', x: c.x, z: c.z + 1.2, y: c.y }; }
        return { name: 'Dono do morro', x: b.x, z: b.z, y: b.y };
      }
      const next = L.checkpoints.find((c) => c.id > op.cp) ?? L.checkpoints[L.checkpoints.length - 1];
      return { name: next.name, x: next.x, z: next.z, y: next.y };
    }
    return null;
  }
  /** Rota de GPS: ruas do bairro até a estrada do morro + estrada + linha até o alvo. */
  gpsRoute(px: number, pz: number, tx: number, tz: number, car: boolean): [number, number][] {
    const g = this.g; const inZone = g.morro.inZone(px, pz, 1); const road = this.roadPath();
    if (!inZone) {
      const s = road[0]; const r = route(g.net, px, pz, s[0], s[1], car).points;
      return [...r, ...road.slice(1), [tx, tz]];
    }
    // dentro do morro: na estrada segue os pontos que faltam; a pé usa a grade de navegação
    if (pz > g.morroL.largo.z1) { let k = 0, bd = 1e9; road.forEach((p, j) => { const d = Math.hypot(p[0] - px, p[1] - pz); if (d < bd) { bd = d; k = j; } }); return [[px, pz], ...road.slice(Math.min(road.length - 1, k + 1)), [tx, tz]]; }
    const path = g.morro.nav.findPath(px, pz, tx, tz, 30000, g.player.pos.y); if (path && path.length) return [[px, pz], ...path.filter((_, i) => i % 3 === 2 || i === path.length - 1).map((p) => [p.x, p.z] as [number, number])];
    return [[px, pz], [tx, tz]];
  }
  // ---------- piloto automático (jogador no posto de atirador) ----------
  /** Interdita o acesso ao morro: carros do trânsito perto do blindado são remanejados para longe
   *  (sem isso um carro parado no fim da avenida travava o comboio e o piloto dava ré). */
  clearAccess(r: number): void {
    const g = this.g, v = g.blindado; if (v.z < -112) return; const p = g.player.pos;
    for (const a of g.traffic.agents) if (a.active && Math.hypot(a.x - v.x, a.z - v.z) < r) g.traffic.spawn(a, { x: p.x, z: p.z });
  }
  autopilot(dt: number): DriveInput {
    const v = this.g.blindado; this.stats.autopilot += dt; const was = this.ap.arrived; this.clearAccess(24);
    const nearBar = v.touched.has('barricada') || this.g.morro.barricades.some((b) => b.alive && Math.hypot(b.x - v.x, b.z - v.z) < 6);
    const d = followPath(v, this.roadPath(), this.ap, dt, nearBar);
    if (this.ap.arrived && !was) { this.arrived = true; this.g.sfx.radio(); this.g.hud.toast('MOTORISTA: CHEGAMOS NO LARGO<br><small>Desembarque (E) e suba com a equipe</small>', 3); }
    return d;
  }
  /** Recuperar o blindado dentro do morro: volta para o eixo da estrada mais próximo. */
  recoverInZone(): boolean {
    const g = this.g, v = g.vehicle; const pts = this.roadPath(); if (!g.morro.inZone(v.x, v.z, 2)) return false;
    let best = closestOnPath(pts, v.x, v.z) as { x: number; z: number; yaw: number; d: number };
    if (v.z < g.morroL.largo.z1 + 2) { const e = g.morroL.entrance; best = { x: e.x, z: e.z + 3, yaw: 0, d: 0 }; }
    v.recover({ x: best.x, z: best.z, yaw: best.yaw, y: g.district.collision.groundAt(best.x, best.z, 1, 40) }); return true;
  }
  debug(): Record<string, unknown> {
    const op = this.op; if (!op) return { active: false };
    const v = this.g.blindado;
    return { active: true, stage: op.stage, cp: op.cp, waves: [...op.waves], ambush: op.ambush, outcome: op.outcome, broken: op.bossBroken, gangLeft: op.gangLeft, gate: this.g.morro.gateOpen, ledger: op.ledger.secured,
      boss: { state: op.boss.state, x: +op.boss.x.toFixed(2), y: +op.boss.y.toFixed(2), z: +op.boss.z.toFixed(2), hp: op.boss.vitals.hp, armed: op.boss.hasWeapon },
      gang: op.gang.map((s) => ({ name: s.name, role: s.role, wave: s.wave, state: s.state, active: s.active, x: +s.x.toFixed(1), y: +s.y.toFixed(1), z: +s.z.toFixed(1), hp: Math.round(s.vitals.hp) })),
      civs: op.civs.map((c) => ({ hidden: c.hidden, alive: c.vitals.alive, x: +c.x.toFixed(1), z: +c.z.toFixed(1) })), barricades: this.g.morro.barricades.map((b) => ({ alive: b.alive, hp: Math.round(b.hp), x: b.x, z: b.z })),
      blindado: { x: +v.x.toFixed(2), y: +v.y.toFixed(2), z: +v.z.toFixed(2), yaw: +v.yaw.toFixed(3), damage: +v.damage.toFixed(1), speed: +v.speed.toFixed(2), disabled: v.disabled }, seat: this.g.seat, arrived: this.arrived, hasCheckpoint: this.hasCheckpoint, stats: { ...this.stats } };
  }
}
