/** Equipe de três bots (GDD §06): seguir, aguardar, empilhar/entrar; cobertura; prevenção de fogo amigo;
 *  nunca ficam presos permanentemente (rota de migalhas do jogador → teleporte fora de vista). Puro. */
import type { CollisionWorld } from '../world/collision';
import type { Rng } from '../util/rng';
import { type Actor, EYE, los, findCover, lineBlockedByFriends, moveActor, faceTo, freeSpot, roll } from './tactical';
import { type Suspect, type SuspectCtx, isThreat, isSubdued, canCuff, cuff, yellAt } from './suspects';
import type { NavGrid, P2 } from './navgrid';

export type Order = 'follow' | 'hold' | 'stack' | 'breach' | 'cover' | 'regroup';
export type BotState = 'move' | 'idle' | 'combat' | 'cuff' | 'attend' | 'revive' | 'down' | 'riding';
export interface Victim extends Actor { attended: boolean; claimed: number; hurtByPolice?: boolean; }
export interface Bot extends Actor {
  /** v0.7.3: tempo usando a ligação de escada (diagnóstico) */ stairs?: number;
  slot: number; order: Order; state: BotState; goal: { x: number; z: number } | null; face: number | null;
  stuckT: number; progT: number; progX: number; progZ: number; useTrail: boolean; teleports: number;
  shotCd: number; cover: { x: number; z: number } | null; coverT: number; taskT: number; taskRef: Actor | null; yellCd: number; holdFire: number;
  path: P2[] | null; pathGoal: P2 | null; pathT: number; unreach: number; flashes: number;
}
export interface SquadCtx {
  world: CollisionWorld; rng: Rng; bounds: number; dt?: number;
  player: { x: number; y: number; z: number; yaw: number; alive: boolean; inCar: boolean };
  suspects: Suspect[]; victims: Victim[]; civilians: { x: number; z: number }[];
  suspectCtx: SuspectCtx; profile: 'apoio' | 'atendimento';
  /** true se o ponto está à vista do jogador (para teleportar só fora de vista). */
  inView?: (x: number, z: number) => boolean;
  /** Grade de navegação (CP04). Sem ela, usa linha reta + trilha (modo CP03). */
  nav?: NavGrid | null;
  /** v0.7.3: ligação entre andares (escada do prédio) — próximo ponto, direto ou pela grade */
  levels?: (bx: number, by: number, bz: number, tx: number, ty: number, tz: number) => { x: number; z: number; direct: boolean } | null;
}
export type SquadEvent =
  | { type: 'shot'; bot: Bot; s: Suspect; hit: boolean; dmg: number }
  | { type: 'cuffed'; bot: Bot; s: Suspect } | { type: 'attended'; bot: Bot; v: Victim } | { type: 'revived'; bot: Bot; other: Bot }
  | { type: 'teleport'; bot: Bot } | { type: 'yell'; bot: Bot } | { type: 'holdFire'; bot: Bot } | { type: 'down'; bot: Bot };

export const BOT_DMG = 24;
export const ORDER_LABEL: Record<Order, string> = { follow: 'Seguir', hold: 'Aguardar', stack: 'Empilhar', breach: 'Entrar', cover: 'Me cubram', regroup: 'Reagrupar' };
export const STATE_LABEL: Record<BotState, string> = { move: 'deslocando', idle: 'pronto', combat: 'em combate', cuff: 'algemando', attend: 'atendendo', revive: 'socorrendo', down: 'FERIDO', riding: 'na viatura' };

export class Squad {
  trail: { x: number; z: number }[] = [];
  /** Janela (s) em que a equipe vai mais longe para algemar rendidos (ordem "Prender"). */
  arrestT = 0; private pathBudget = 2;
  constructor(public bots: Bot[]) { bots.forEach((b, i) => Object.assign(b, { slot: i })); }
  static makeBot(a: Actor, slot: number): Bot {
    return Object.assign(a, { slot, order: 'follow' as Order, state: 'idle' as BotState, goal: null, face: null, stuckT: 0, progT: 0, progX: a.x, progZ: a.z, useTrail: false, teleports: 0,
      shotCd: 0, cover: null, coverT: 0, taskT: 0, taskRef: null, yellCd: 0, holdFire: 0, path: null, pathGoal: null, pathT: 0, unreach: 0, flashes: 1 });
  }
  /** Migalhas: caminho garantidamente andável por onde o jogador passou. */
  pushTrail(x: number, z: number): void {
    const l = this.trail[this.trail.length - 1];
    if (!l || Math.hypot(l.x - x, l.z - z) > 0.8) { this.trail.push({ x, z }); if (this.trail.length > 90) this.trail.shift(); }
  }
  resetTrail(x: number, z: number): void { this.trail = [{ x, z }]; }
  /** Ponto da trilha a `dist` metros (ao longo do caminho) atrás do jogador. */
  trailPoint(px: number, pz: number, dist: number): { x: number; z: number } {
    let acc = 0, prev = { x: px, z: pz };
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const p = this.trail[i]; const seg = Math.hypot(p.x - prev.x, p.z - prev.z);
      if (acc + seg >= dist) { const t = (dist - acc) / (seg || 1); return { x: prev.x + (p.x - prev.x) * t, z: prev.z + (p.z - prev.z) * t }; }
      acc += seg; prev = p;
    }
    return prev;
  }
  order(o: Order, point?: { x: number; z: number }, dirYaw = 0): Order {
    // segundo comando de empilhar no mesmo ponto = entrar
    if (o === 'stack' && point && this.bots.some((b) => b.order === 'stack' && b.goal && Math.hypot(b.goal.x - point.x, b.goal.z - point.z) < 5)) o = 'breach';
    const fx = -Math.sin(dirYaw), fz = -Math.cos(dirYaw), rx = Math.cos(dirYaw), rz = -Math.sin(dirYaw);
    for (const b of this.bots) {
      if (b.state === 'down') continue;
      b.order = o; b.stuckT = 0; b.useTrail = false; b.cover = null; b.face = null; b.path = null; b.pathGoal = null; b.pathT = 0;
      if (o === 'follow' || o === 'cover' || o === 'regroup') { b.goal = null; if (o === 'regroup' && b.taskRef) { (b.taskRef as Actor & { claimed?: number }).claimed = -1; b.taskRef = null; } }
      else if (o === 'hold') { b.goal = { x: b.x, z: b.z }; b.face = b.yaw; }
      else if (o === 'stack' && point) { const k = 0.9 + b.slot * 1.0; b.goal = { x: point.x - fx * k + rx * 0.35 * (b.slot % 2 ? 1 : -1), z: point.z - fz * k + rz * 0.35 * (b.slot % 2 ? 1 : -1) }; b.face = dirYaw; }
      else if (o === 'breach') { const p = point ?? { x: b.x, z: b.z }; const k = 3 + b.slot * 1.6; const side = (b.slot - 1) * 2.2; b.goal = { x: p.x + fx * k + rx * side, z: p.z + fz * k + rz * side }; b.face = dirYaw; }
    }
    return o;
  }
  private steer(b: Bot, tx: number, tz: number, run: boolean, ctx: SquadCtx, dFinal = -1): void {
    const d = Math.hypot(tx - b.x, tz - b.z); const df = dFinal < 0 ? d : dFinal; const sp = Math.min(run || df > 7 ? 6.2 : 4.2, Math.max(d, df) / Math.max(ctx.dt ?? 0.016, 1e-3));
    moveActor(ctx.world, b, ((tx - b.x) / (d || 1)) * sp, ((tz - b.z) / (d || 1)) * sp, ctx.dt ?? 0.016, ctx.bounds);
  }
  /** Teleporte de recuperação: ponto livre da trilha 5–12 m atrás do jogador, de preferência fora de vista. */
  rejoin(b: Bot, ctx: SquadCtx): boolean {
    const p = ctx.player; let fallback: { x: number; z: number } | null = null;
    for (let d = 5; d <= 14; d += 1.5) {
      const q = this.trailPoint(p.x, p.z, d + b.slot * 0.7); if (!freeSpot(ctx.world, q.x, q.z, 0.35, p.y > 1 ? ctx.world.groundAt(q.x, q.z, 0.3, p.y + 0.6) : undefined)) continue;
      if (!fallback) fallback = q;
      if (!ctx.inView || !ctx.inView(q.x, q.z)) { fallback = q; break; }
    }
    const q = fallback ?? { x: p.x + Math.sin(p.yaw) * 1.5, z: p.z + Math.cos(p.yaw) * 1.5 };
    b.x = q.x; b.z = q.z; b.y = ctx.world.groundAt(q.x, q.z, 0.3, p.y + 0.6); b.vy = 0;
    b.stuckT = 0; b.useTrail = false; b.progX = b.x; b.progZ = b.z; b.teleports++; return true;
  }
  private goTo(b: Bot, tx: number, tz: number, ctx: SquadCtx, out: SquadEvent[], arrive = 0.6): boolean {
    const d = Math.hypot(tx - b.x, tz - b.z); const dt = ctx.dt ?? 0.016;
    const otherFloor = b.order === 'follow' && Math.abs(ctx.player.y - b.y) > 0.3 && !!ctx.levels?.(b.x, b.y, b.z, ctx.player.x, ctx.player.y, ctx.player.z); // v0.7.3
    if (d < arrive && !otherFloor) { b.speed = 0; b.stuckT = 0; b.useTrail = false; return true; }
    // progresso medido a cada 1 s
    b.progT += dt;
    if (b.progT >= 1) { const m = Math.hypot(b.x - b.progX, b.z - b.progZ); b.stuckT = m < 0.35 ? b.stuckT + b.progT : Math.max(0, b.stuckT - 1); b.progT = 0; b.progX = b.x; b.progZ = b.z; }
    const farFromPlayer = Math.hypot(b.x - ctx.player.x, b.z - ctx.player.z);
    const lk = ctx.levels?.(b.x, b.y, b.z, tx, b.order === 'follow' ? ctx.player.y : b.y, tz);
    if (lk) { b.stairs = (b.stairs ?? 0) + dt; if (lk.direct) { this.steer(b, lk.x, lk.z, false, ctx); return false; } tx = lk.x; tz = lk.z; }
    if (ctx.nav) return this.goNav(b, tx, tz, d, farFromPlayer, ctx, out);
    if (b.stuckT >= 5 || (b.order === 'follow' && farFromPlayer > 38)) {
      if (b.order === 'follow' || !ctx.inView || !ctx.inView(tx, tz) || b.stuckT >= 9) {
        if (b.order === 'follow') this.rejoin(b, ctx); else { b.x = tx; b.z = tz; b.stuckT = 0; b.teleports++; }
        out.push({ type: 'teleport', bot: b }); return false;
      }
    }
    if (b.stuckT >= 2) b.useTrail = true;
    if (b.useTrail && this.trail.length > 1) {
      // segue a trilha (caminho válido) a partir do ponto mais próximo, em direção ao jogador
      let bi = 0, bd = Infinity; this.trail.forEach((p, i) => { const q = (p.x - b.x) ** 2 + (p.z - b.z) ** 2; if (q < bd) { bd = q; bi = i; } });
      const nx = this.trail[Math.min(this.trail.length - 1, bi + (bd < 0.8 ? 1 : 0))];
      this.steer(b, nx.x, nx.z, true, ctx);
      if ((d < 3 || los(ctx.world, b.x, b.y + 1, b.z, tx, b.y + 1, tz)) && b.stuckT < 2) b.useTrail = false;
      return false;
    }
    this.steer(b, tx, tz, d > 6, ctx); return false;
  }
  /** Segue caminho da grade; recalcula se o alvo andou, a cada 2,5 s ou ao travar. Teleporte só como último recurso, longe e fora de vista. */
  private goNav(b: Bot, tx: number, tz: number, d: number, far: number, ctx: SquadCtx, out: SquadEvent[]): boolean {
    const nav = ctx.nav!; const dt = ctx.dt ?? 0.016; b.pathT -= dt;
    const moved = !b.pathGoal || Math.hypot(b.pathGoal.x - tx, b.pathGoal.z - tz) > 1.5;
    if ((moved || b.pathT <= 0 || (b.stuckT >= 2 && b.pathT < 1.5)) && this.pathBudget > 0) {
      this.pathBudget--; b.pathGoal = { x: tx, z: tz }; b.pathT = 2.5;
      b.path = nav.lineFree({ x: b.x, z: b.z }, { x: tx, z: tz }) ? [{ x: tx, z: tz }] : nav.findPath(b.x, b.z, tx, tz);
      if (b.path && b.path.length > 1 && Math.hypot(b.path[0].x - b.x, b.path[0].z - b.z) < 0.7) b.path.shift();
    }
    if (b.path === null) b.unreach += dt; else b.unreach = 0;
    let wx = tx, wz = tz;
    if (b.path && b.path.length) {
      while (b.path.length > 1 && Math.hypot(b.path[0].x - b.x, b.path[0].z - b.z) < 0.7) b.path.shift();
      wx = b.path[0].x; wz = b.path[0].z;
    }
    this.steer(b, wx, wz, d > 6 || b.order === 'regroup', ctx, d);
    const off = !ctx.inView || !ctx.inView(b.x, b.z);
    if (off && far > 15 && (b.stuckT >= 8 || b.unreach > 4 || (b.order === 'follow' && far > 80))) {
      this.rejoin(b, ctx); b.path = null; b.pathGoal = null; b.pathT = 0; b.unreach = 0; out.push({ type: 'teleport', bot: b });
    }
    return false;
  }
  update(dt: number, ctx: SquadCtx, out: SquadEvent[]): void {
    ctx.dt = dt; const p = ctx.player; this.pathBudget = 2; this.arrestT = Math.max(0, this.arrestT - dt);
    for (const b of this.bots) {
      b.shotCd -= dt; b.coverT -= dt; b.yellCd -= dt; b.holdFire = Math.max(0, b.holdFire - dt);
      // embarque na viatura (feridos são levados junto e recebem atendimento)
      if (p.inCar) { if (!b.vitals.alive) b.vitals.revive(40); b.state = 'riding'; b.active = false; b.x = p.x; b.z = p.z; b.y = p.y; continue; }
      if (b.state === 'down') { b.pose = 'down'; b.speed = 0; continue; }
      if (!b.vitals.alive) { b.state = 'down'; b.pose = 'down'; out.push({ type: 'down', bot: b }); continue; }
      if (b.state === 'riding') { b.active = true; this.rejoin(b, ctx); b.state = 'idle'; b.order = 'follow'; b.goal = null; }
      // ameaça visível?
      let threat: Suspect | null = null, td = 38;
      for (const s of ctx.suspects) {
        if (!isThreat(s) || s.noBotFire) continue; const d = Math.hypot(s.x - b.x, s.z - b.z); if (d >= td) continue;
        if (!los(ctx.world, b.x, b.y + EYE, b.z, s.x, s.y + 1.3, s.z)) continue; threat = s; td = d;
      }
      // comandos verbais da equipe
      if (b.yellCd <= 0) for (const s of ctx.suspects) {
        if (!s.active || isSubdued(s) || s.state === 'flee' || s.state === 'escaped') continue;
        const d = Math.hypot(s.x - b.x, s.z - b.z); if (d > 20 || !los(ctx.world, b.x, b.y + EYE, b.z, s.x, s.y + 1.4, s.z)) continue;
        if (s.state === 'idle') continue;
        yellAt(s, ctx.suspectCtx, true, 0.55); b.yellCd = 3 + ctx.rng.next() * 1.5; out.push({ type: 'yell', bot: b }); break;
      }
      if (threat) { this.combat(b, threat, td, ctx, out); continue; }
      b.cover = null;
      // tarefas sem ameaça: socorrer colega, algemar rendido, atender vítima
      if (this.tasks(b, ctx, out)) continue;
      // ordens
      let goal: { x: number; z: number } | null;
      const prx = Math.cos(p.yaw), prz = -Math.sin(p.yaw), pbx = Math.sin(p.yaw), pbz = Math.cos(p.yaw); // direita / trás do jogador
      if (b.order === 'cover' || b.order === 'regroup') {
        const off = b.order === 'cover' ? [[-1.3, 1.1], [1.3, 1.1], [0, 2.1]][b.slot % 3] : [[-1.6, 0.8], [1.6, 0.8], [0, 2.2]][b.slot % 3];
        goal = { x: p.x + prx * off[0] + pbx * off[1], z: p.z + prz * off[0] + pbz * off[1] };
        if (b.order === 'cover') b.face = p.yaw;
        if (b.order === 'regroup' && Math.hypot(goal.x - b.x, goal.z - b.z) < 1.2) { b.order = 'follow'; goal = null; }
      } else if (b.order === 'follow') {
        const dp = Math.hypot(p.x - b.x, p.z - b.z);
        const q = this.trailPoint(p.x, p.z, 2.2 + b.slot * 1.5);
        goal = dp < 2.6 + b.slot * 1.5 && !b.useTrail ? null : q;
        if (goal && dp < 1.2) goal = null;
        // v0.7.3: jogador em outro andar do prédio — segue até ele pela escada (não para só por estar perto na planta)
        if (Math.abs(p.y - b.y) > 0.3 && ctx.levels?.(b.x, b.y, b.z, p.x, p.y, p.z)) goal = { x: p.x, z: p.z };
      } else goal = b.goal;
      if (goal) {
        const arrived = this.goTo(b, goal.x, goal.z, ctx, out, b.order === 'follow' ? 0.9 : 0.5);
        b.state = arrived ? 'idle' : 'move';
      } else { b.state = 'idle'; b.speed = 0; b.stuckT = 0; }
      if (b.state === 'idle') {
        if (b.face !== null) b.yaw = b.face; else if (b.order === 'follow') faceTo(b, p.x - Math.sin(p.yaw) * 10, p.z - Math.cos(p.yaw) * 10);
        b.pose = b.order === 'stack' || b.order === 'cover' ? 'crouchAim' : b.order === 'follow' ? 'walk' : 'aim';
      } else b.pose = b.order === 'follow' ? 'walk' : 'aim';
    }
  }
  private combat(b: Bot, s: Suspect, d: number, ctx: SquadCtx, out: SquadEvent[]): void {
    b.state = 'combat';
    if (b.order !== 'hold' && b.order !== 'stack' && b.order !== 'cover' && (!b.cover || b.coverT <= 0)) { b.cover = findCover(ctx.world, b.x, b.z, s.x, s.z, 5, b.y, s.y); b.coverT = 5; }
    const c = b.cover; let atCover = false;
    if (c) atCover = this.goTo(b, c.x, c.z, ctx, out, 0.35); else b.speed = 0;
    faceTo(b, s.x, s.z); b.pose = atCover || b.order === 'stack' ? 'crouchAim' : 'aim';
    if (b.shotCd > 0) return;
    // linha de tiro: nunca atravessa jogador, colegas, vítimas, civis ou suspeitos rendidos
    const friends: { x: number; z: number }[] = [{ x: ctx.player.x, z: ctx.player.z }];
    for (const o of this.bots) if (o !== b && o.active) friends.push(o);
    for (const v of ctx.victims) if (v.active) friends.push(v);
    for (const q of ctx.suspects) if (q !== s && q.active && isSubdued(q)) friends.push(q);
    for (const c2 of ctx.civilians) friends.push(c2);
    if (lineBlockedByFriends(b.x, b.z, s.x, s.z, friends)) {
      b.holdFire = 1; b.shotCd = 0.5; out.push({ type: 'holdFire', bot: b });
      // passo lateral para abrir ângulo
      const rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw); const side = b.slot % 2 ? 1 : -1;
      b.cover = { x: b.x + rx * 1.6 * side, z: b.z + rz * 1.6 * side }; b.coverT = 1.5; return;
    }
    b.pose = 'aim';
    const acc = Math.max(0.12, (ctx.profile === 'apoio' ? 0.62 : 0.5) - d * 0.009 - (s.pose === 'crouchAim' ? 0.12 : 0));
    out.push({ type: 'shot', bot: b, s, hit: roll(ctx.rng, acc), dmg: BOT_DMG });
    b.shotCd = 0.5 + ctx.rng.next() * 0.35;
  }
  private tasks(b: Bot, ctx: SquadCtx, out: SquadEvent[]): boolean {
    const dt = ctx.dt ?? 0.016;
    const work = (ref: Actor, secs: number, done: () => void, st: BotState): boolean => {
      const claim = ref as Actor & { claimed?: number };
      if (claim.claimed !== undefined && claim.claimed !== -1 && claim.claimed !== b.id) return false;
      claim.claimed = b.id; b.state = st; b.taskRef = ref;
      if (this.goTo(b, ref.x, ref.z, ctx, out, 1.35)) { faceTo(b, ref.x, ref.z); b.pose = 'crouchAim'; b.taskT += dt; if (b.taskT >= secs) { b.taskT = 0; claim.claimed = -1; b.taskRef = null; done(); } }
      else b.pose = 'walk';
      return true;
    };
    if (b.taskRef) { // continua a tarefa atual se ainda válida
      const r = b.taskRef as Actor & { claimed?: number };
      const valid = (b.state === 'cuff' && canCuff(r as Suspect)) || (b.state === 'attend' && !(r as Victim).attended && r.active) || (b.state === 'revive' && (r as Bot).state === 'down');
      if (!valid) { if (r.claimed === b.id) r.claimed = -1; b.taskRef = null; b.taskT = 0; }
    }
    if (b.order === 'regroup') return false;
    const range = this.arrestT > 0 ? 32 : 16;
    for (const o of this.bots) if (o !== b && o.state === 'down' && Math.hypot(o.x - b.x, o.z - b.z) < 25 && (!b.taskRef || b.taskRef === o))
      if (work(o, ctx.profile === 'atendimento' ? 2 : 3.5, () => { o.vitals.revive(45); o.state = 'idle'; o.pose = 'walk'; out.push({ type: 'revived', bot: b, other: o }); }, 'revive')) return true;
    for (const s of ctx.suspects) if (canCuff(s) && (!s.holdCuff || this.arrestT > 0) && Math.hypot(s.x - b.x, s.z - b.z) < range && (!b.taskRef || b.taskRef === s))
      if (work(s, 1.6, () => { if (cuff(s)) out.push({ type: 'cuffed', bot: b, s }); }, 'cuff')) return true;
    if (ctx.profile === 'atendimento') for (const v of ctx.victims) if (v.active && !v.attended && Math.hypot(v.x - b.x, v.z - b.z) < range && (!b.taskRef || b.taskRef === v))
      if (work(v, 2.2, () => { v.attended = true; out.push({ type: 'attended', bot: b, v }); }, 'attend')) return true;
    b.taskT = 0; return false;
  }
}
export function isWithinReach(b: { x: number; z: number }, x: number, z: number, r: number): boolean { return Math.hypot(b.x - x, b.z - z) < r; }
export { roll };
