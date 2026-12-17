/** Suspeitos da ocorrência (GDD §06): podem reagir, fugir ou se render conforme a pressão.
 *  Ameaça é identificada por comportamento (arma, disparo, fuga) — nunca por características pessoais. Puro. */
import type { CollisionWorld } from '../world/collision';
import type { Rng } from '../util/rng';
import { type Actor, type Target, EYE, los, findCover, complianceChance, moveActor, faceTo, roll } from './tactical';

export type SuspectState = 'idle' | 'alert' | 'fight' | 'flee' | 'surrender' | 'kneel' | 'stunned' | 'cuffed' | 'down' | 'escaped' | 'released';
/** Resultado da revista (abordagem, CP04). */
export type Frisk = 'none' | 'clean' | 'contraband';
export interface Suspect extends Actor { /** CP09 */ flanks?: number; coverUses?: number; /** CP10: s mancando (tiro na perna) e tiros na perna recebidos */ limpT?: number; legHits?: number;
  state: SuspectState; aggression: number; hasWeapon: boolean; anchorX: number; anchorZ: number;
  timer: number; reaction: number; shotCd: number; yells: number; cover: { x: number; z: number } | null; coverT: number;
  /** A equipe não atira por conta própria (ex.: dono do morro acuado — a decisão captura × neutralização é do jogador). */
  noBotFire?: boolean;
  stunT: number; prevState: SuspectState; claimed: number; lastSeen: { x: number; z: number } | null; burst: number; aimedAt: number;
  /** CP04: tempo correndo (cansa), raio de fuga, item escondido (só aparece na revista) e resultado da revista. */
  fleeT: number; escapeR: number; hidden: boolean; frisk: Frisk;
  /** Abordagem: a equipe não algema por conta própria antes da revista (só com a ordem "Prender"). */
  holdCuff: boolean;
}
export type SuspectEvent =
  | { type: 'shot'; s: Suspect; target: Target; hit: boolean; dmg: number }
  | { type: 'drop'; s: Suspect; x: number; z: number }
  | { type: 'surrender'; s: Suspect } | { type: 'refuse'; s: Suspect } | { type: 'escaped'; s: Suspect } | { type: 'alert'; s: Suspect };
export interface SuspectCtx { world: CollisionWorld; rng: Rng; targets: Target[]; bounds: number; noise?: { x: number; z: number; r: number } | null;
  /** CP09: intensidade de ação (ausente = comportamento original) */ act?: { aggr: number; fireRate: number; accuracy: number; flank: number }; }

export const SUSPECT_DMG = 13;
export function isThreat(s: Suspect): boolean { return s.active && (s.state === 'fight' || (s.state === 'alert' && s.hasWeapon)); }
export function isSubdued(s: Suspect): boolean { return s.state === 'kneel' || s.state === 'cuffed' || s.state === 'surrender' || s.state === 'stunned' || s.state === 'down'; }
export function isResolved(s: Suspect): boolean { return s.state === 'cuffed' || s.state === 'down' || s.state === 'escaped' || s.state === 'released'; }
export function canCuff(s: Suspect): boolean { return s.active && (s.state === 'kneel' || s.state === 'stunned'); }

export function makeSuspect(a: Actor, aggression: number, armed: boolean): Suspect {
  return Object.assign(a, { state: 'idle' as SuspectState, aggression, hasWeapon: armed, anchorX: a.x, anchorZ: a.z, timer: 0, reaction: 0, shotCd: 1, yells: 0, cover: null, coverT: 0,
    stunT: 0, prevState: 'idle' as SuspectState, claimed: -1, lastSeen: null, burst: 0, aimedAt: 0, fleeT: 0, escapeR: 75, hidden: false, frisk: 'none' as Frisk, holdCuff: false }, { armed });
}

/** Pressão que um suspeito sente agora (oficiais vendo-o de perto). */
export function officersInSight(s: Suspect, ctx: SuspectCtx, r = 16): number {
  let n = 0; for (const t of ctx.targets) if (t.alive && Math.hypot(t.x - s.x, t.z - s.z) < r && los(ctx.world, s.x, s.y + EYE, s.z, t.x, t.y + 1.4, t.z)) n++; return n;
}
/** Ordem verbal ("Polícia! Mãos na cabeça!"). weight < 1 para comandos da equipe. */
export function yellAt(s: Suspect, ctx: SuspectCtx, aimed: boolean, weight = 1): 'comply' | 'refuse' | 'none' {
  if (!s.active || isResolved(s) || s.state === 'kneel' || s.state === 'surrender') return 'none';
  if (s.state === 'idle') { s.state = 'alert'; s.reaction = 0.6; }
  s.yells++;
  const tired = s.state === 'flee' && s.fleeT > 6 ? 1.7 : 1;
  const p = tired * complianceChance({ officersInSight: officersInSight(s, ctx), hpRatio: s.vitals.hp / s.vitals.maxHp, stunned: s.state === 'stunned', aimedAt: aimed, fighting: s.state === 'fight' && s.vitals.hp >= s.vitals.maxHp, yells: s.yells - 1, weight });
  if (roll(ctx.rng, p)) { surrender(s); return 'comply'; }
  if (s.state === 'alert' && s.hasWeapon && roll(ctx.rng, s.aggression * 0.5)) s.state = 'fight';
  return 'refuse';
}
/** Revista (abordagem): só em quem está rendido/ajoelhado. Revela item escondido. */
export function frisk(s: Suspect): Frisk { if (!s.active || (s.state !== 'kneel' && s.state !== 'surrender' && s.state !== 'cuffed') || s.frisk !== 'none') return s.frisk; s.frisk = s.hidden ? 'contraband' : 'clean'; if (s.frisk === 'contraband') s.holdCuff = false; return s.frisk; }
/** Liberar após revista limpa: vai embora andando. */
export function release(s: Suspect): boolean { if (s.frisk !== 'clean' || s.state !== 'kneel') return false; s.state = 'released'; s.fleeT = 0; return true; }
/** Imobilizar quem corre (alcançado a ~2 m): vai ao chão rendido. */
export function tackle(s: Suspect): boolean { if (!s.active || s.state !== 'flee') return false; s.state = 'kneel'; s.pose = 'kneel'; s.speed = 0; s.fleeT = 0; return true; }
export function surrender(s: Suspect): void { s.state = 'surrender'; s.timer = 1.1; s.cover = null; }
export function stun(s: Suspect, secs: number): void {
  if (!s.active || s.state === 'cuffed' || s.state === 'down' || s.state === 'escaped') return;
  if (s.state !== 'stunned') s.prevState = s.state === 'idle' || s.state === 'surrender' ? 'alert' : s.state;
  s.state = 'stunned'; s.stunT = Math.max(s.stunT, secs);
}
export function cuff(s: Suspect): boolean { if (!canCuff(s)) return false; s.state = 'cuffed'; s.pose = 'kneelCuffed'; s.armed = false; return true; }
export function hitSuspect(s: Suspect, dmg: number): 'down' | 'hurt' {
  s.vitals.damage(dmg); if (!s.vitals.alive) { s.state = 'down'; s.pose = 'down'; s.armed = false; return 'down'; }
  if (s.state === 'idle') s.state = 'alert'; return 'hurt';
}

function nearestTarget(s: Suspect, ctx: SuspectCtx, needLos: boolean): { t: Target; d: number } | null {
  let best: { t: Target; d: number } | null = null;
  for (const t of ctx.targets) {
    if (!t.alive) continue; const d = Math.hypot(t.x - s.x, t.z - s.z);
    if (best && d >= best.d) continue;
    if (needLos && !los(ctx.world, s.x, s.y + (s.pose === 'crouchAim' ? 1.1 : EYE), s.z, t.x, t.y + (t.crouch ? 1.0 : 1.4), t.z)) continue;
    best = { t, d };
  }
  return best;
}
/** CP09: ponto de flanqueio — 6 m para o lado (perpendicular à linha alvo→suspeito) e 2 m mais perto. */
export function flankPoint(s: { x: number; z: number }, t: { x: number; z: number }, side: number): { x: number; z: number } {
  const dx = s.x - t.x, dz = s.z - t.z; const d = Math.hypot(dx, dz) || 1; const ux = dx / d, uz = dz / d;
  return { x: s.x - uz * 6 * side - ux * 2, z: s.z + ux * 6 * side - uz * 2 };
}
export function hitChance(d: number, target: Target, crouched: boolean): number {
  let p = 0.5 - d * 0.011; if (target.crouch) p -= 0.1; if (target.moving) p -= 0.1; if (crouched) p -= 0.04; return Math.max(0.07, Math.min(0.55, p));
}

/** CP10: tiro na perna — manca (velocidade × LIMP.mul) por LIMP.time s; acumula (2+ tiros = mais tempo). */
export const LIMP = { time: 8, mul: 0.42 };
export function limp(s: Suspect): void { s.legHits = (s.legHits ?? 0) + 1; s.limpT = Math.min(LIMP.time * 2, (s.limpT ?? 0) + LIMP.time); if (s.cover) s.coverT = Math.max(s.coverT, 2.5); }
export function limpFactor(s: Suspect): number { return s.limpT && s.limpT > 0 ? LIMP.mul : 1; }
export function updateSuspect(s: Suspect, dt: number, ctx: SuspectCtx, out: SuspectEvent[]): void {
  if (!s.active) return;
  s.timer -= dt; s.shotCd -= dt; s.coverT -= dt; if (s.limpT && s.limpT > 0) s.limpT = Math.max(0, s.limpT - dt); const lm = limpFactor(s);
  const drop = () => { if (s.hasWeapon) { s.hasWeapon = false; s.armed = false; out.push({ type: 'drop', s, x: s.x + Math.sin(s.yaw) * -0.7, z: s.z + Math.cos(s.yaw) * -0.7 }); } };
  switch (s.state) {
    case 'idle': {
      s.pose = 'walk'; s.speed = 0;
      const n = nearestTarget(s, ctx, true);
      const heard = ctx.noise && Math.hypot(ctx.noise.x - s.x, ctx.noise.z - s.z) < ctx.noise.r;
      if ((n && n.d < 26) || heard) { s.state = 'alert'; s.reaction = 0.9 + ctx.rng.next() * 0.7; out.push({ type: 'alert', s }); }
      break;
    }
    case 'alert': {
      const n = nearestTarget(s, ctx, false); if (n) faceTo(s, n.t.x, n.t.z);
      s.pose = s.hasWeapon ? 'aim' : 'walk'; s.speed = 0; s.reaction -= dt;
      if (s.reaction <= 0) {
        s.reaction = 2.2 + ctx.rng.next();
        if (s.hasWeapon && roll(ctx.rng, Math.min(0.97, s.aggression * (ctx.act?.aggr ?? 1)))) { s.state = 'fight'; s.shotCd = 0.5; }
        else if (roll(ctx.rng, 0.35 + s.aggression * 0.3)) { s.state = 'flee'; drop(); }
      }
      break;
    }
    case 'fight': {
      if (!s.hasWeapon) { s.state = 'flee'; break; }
      const vis = nearestTarget(s, ctx, true); const any = vis ?? nearestTarget(s, ctx, false);
      if (!any) { s.state = 'alert'; break; }
      if (s.vitals.hp < s.vitals.maxHp * 0.45 && s.timer <= 0) { s.timer = 3; if (roll(ctx.rng, 0.45 / (ctx.act?.aggr ?? 1))) { surrender(s); drop(); out.push({ type: 'surrender', s }); break; } }
      if ((!s.cover || s.coverT <= 0)) {
        // CP09: flanqueio — às vezes troca de cobertura para um ponto lateral em relação ao alvo (ângulo novo de tiro)
        const fl = ctx.act && s.cover && roll(ctx.rng, ctx.act.flank) ? flankPoint(s, any.t, ctx.rng.next() < 0.5 ? -1 : 1) : null;
        s.cover = (fl && findCover(ctx.world, fl.x, fl.z, any.t.x, any.t.z, 5, s.y, any.t.y)) || findCover(ctx.world, s.x, s.z, any.t.x, any.t.z, 7, s.y, any.t.y); s.coverT = (4 + ctx.rng.next() * 2) / (ctx.act?.aggr ?? 1); if (fl) s.flanks = (s.flanks ?? 0) + 1; if (s.cover) s.coverUses = (s.coverUses ?? 0) + 1;
      }
      const c = s.cover; const dc = c ? Math.hypot(c.x - s.x, c.z - s.z) : 0;
      if (c && dc > 0.35) {
        const sp = 3.6; moveActor(ctx.world, s, ((c.x - s.x) / dc) * sp * lm, ((c.z - s.z) / dc) * sp * lm, dt, ctx.bounds); s.pose = 'aim';
      } else { s.speed = 0; s.pose = c ? 'crouchAim' : 'aim'; }
      faceTo(s, any.t.x, any.t.z);
      if (vis && s.shotCd <= 0) {
        // espia (fica em pé) e dispara uma rajada curta
        s.pose = 'aim';
        const p = Math.min(0.7, hitChance(vis.d, vis.t, !!c) * (ctx.act?.accuracy ?? 1)); const hit = roll(ctx.rng, p);
        out.push({ type: 'shot', s, target: vis.t, hit, dmg: SUSPECT_DMG });
        const fr = ctx.act?.fireRate ?? 1; s.burst++; if (s.burst >= (fr > 1 ? 4 : 3)) { s.burst = 0; s.shotCd = (1.3 + ctx.rng.next() * 1.0) / fr; } else s.shotCd = 0.28 / Math.sqrt(fr);
      }
      break;
    }
    case 'flee': {
      s.pose = 'walk'; const n = nearestTarget(s, ctx, false); s.fleeT += dt; const sp = s.fleeT > 9 ? 3.4 : 5.2; // cansa
      let dx = s.x - (n ? n.t.x : s.anchorX), dz = s.z - (n ? n.t.z : s.anchorZ); const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      // contorna obstáculos girando a direção quando trava
      const moved = moveActor(ctx.world, s, (dx * sp + Math.cos(s.timer) * 0.6) * lm, (dz * sp + Math.sin(s.timer) * 0.6) * lm, dt, ctx.bounds);
      if (moved < 0.02) s.timer = ctx.rng.next() * 6.28;
      if (Math.hypot(s.x - s.anchorX, s.z - s.anchorZ) > s.escapeR || (n && n.d > Math.min(60, s.escapeR))) { s.state = 'escaped'; s.active = false; out.push({ type: 'escaped', s }); }
      break;
    }
    case 'surrender': { drop(); s.pose = 'handsUp'; s.speed = 0; if (s.timer <= 0) s.state = 'kneel'; break; }
    case 'kneel': { s.pose = 'kneel'; s.speed = 0; break; }
    case 'stunned': {
      drop(); s.pose = 'kneel'; s.speed = 0; s.stunT -= dt;
      if (s.stunT <= 0) {
        const p = complianceChance({ officersInSight: officersInSight(s, ctx), hpRatio: s.vitals.hp / s.vitals.maxHp, stunned: true, aimedAt: false, fighting: false, yells: s.yells, weight: 1 });
        if (roll(ctx.rng, p)) { surrender(s); out.push({ type: 'surrender', s }); } else { s.state = 'flee'; }
      }
      break;
    }
    case 'cuffed': s.pose = 'kneelCuffed'; s.speed = 0; break;
    case 'down': s.pose = 'down'; s.speed = 0; break;
    case 'escaped': break;
    case 'released': {
      s.pose = 'walk'; s.fleeT += dt; const dx = s.x - s.anchorX, dz = s.z - s.anchorZ; const d = Math.hypot(dx, dz) || 1;
      const ux = d > 0.5 ? dx / d : Math.sin(s.yaw), uz = d > 0.5 ? dz / d : Math.cos(s.yaw);
      if (moveActor(ctx.world, s, ux * 1.5 * lm, uz * 1.5 * lm, dt, ctx.bounds) < 0.005) s.yaw += 0.8;
      if (s.fleeT > 25 || d > 30) s.active = false;
      break;
    }
  }
}
