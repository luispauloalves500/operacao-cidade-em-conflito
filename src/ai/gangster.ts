/** CP05 · Bandidos do Morro do Cruzeiro (fictícios): IA de tiroteio em terreno com níveis.
 *  Reaproveita o Suspect (rendição, algemas, atordoamento, etiquetas, tiros da equipe) e acrescenta papéis:
 *  sentinela/olheiro (fixo na laje), fuzileiro (procura cobertura pela grade de navegação), flanqueador (abre ângulo
 *  lateral), segurança e o dono do morro (rende-se sem os seguranças, foge pelos fundos se tiver chance). Puro. */
import type { NavGrid, P2 } from './navgrid';
import { type Suspect, type SuspectCtx, type SuspectEvent, makeSuspect, updateSuspect, surrender, hitChance, isResolved, isSubdued, yellAt } from './suspects';
import { type Actor, type Target, los, moveActor, faceTo, roll, EYE } from './tactical';
import type { GangRole } from '../world/morroGen';

export interface Gangster extends Suspect {
  role: GangRole; wave: number; post: { x: number; y: number; z: number };
  path: P2[] | null; pathGoal: { x: number; z: number } | null; pathT: number; goal: { x: number; z: number; y: number } | null;
  flankDone: boolean; retreated: boolean; panicT: number; dmg: number; boss: boolean;
}
export interface GangCtx extends SuspectCtx {
  nav: NavGrid; escape: { x: number; z: number; y: number };
  /** Seguranças fora de combate: o dono perde a coragem. */
  bossBroken: boolean;
  /** Cálculos de caminho permitidos neste quadro (compartilhado). */
  budget: { n: number };
}
export type GangEvent = SuspectEvent | { type: 'panic'; s: Gangster } | { type: 'intercepted'; s: Gangster };

export const GANG_DMG: Record<GangRole, number> = { sentry: 10, rifleman: 10, flanker: 10, ambusher: 9, guard: 12, boss: 14 };

export function makeGangster(a: Actor, role: GangRole, wave: number, hp?: number): Gangster {
  if (hp) { a.vitals.maxHp = hp; a.vitals.hp = hp; }
  a.armed = true;
  const s = makeSuspect(a, role === 'boss' ? 0.75 : 0.92, true);
  s.escapeR = 9999; s.active = false;
  return Object.assign(s, { role, wave, post: { x: a.x, y: a.y, z: a.z }, path: null, pathGoal: null, pathT: 0, goal: null, flankDone: false, retreated: false, panicT: 0, dmg: GANG_DMG[role], boss: role === 'boss' });
}
/** Acorda o bandido (onda disparada): alerta com reação escalonada. */
export function wake(g: Gangster, delay: number): void { if (!g.active && g.state === 'idle') { g.active = true; g.state = 'alert'; g.reaction = delay; } }

const holds = (g: Gangster) => g.role === 'sentry' || g.role === 'ambusher' || g.role === 'guard' || g.role === 'boss';

function nearest(g: Gangster, ctx: GangCtx, needLos: boolean, maxD = 70): { t: Target; d: number } | null {
  let best: { t: Target; d: number } | null = null;
  for (const t of ctx.targets) {
    if (!t.alive) continue; const d = Math.hypot(t.x - g.x, t.z - g.z, (t.y - g.y) * 0.5); if (d > maxD || (best && d >= best.d)) continue;
    if (needLos && !los(ctx.world, g.x, g.y + (g.pose === 'crouchAim' ? 1.1 : EYE), g.z, t.x, t.y + (t.crouch ? 1.0 : 1.4), t.z)) continue;
    best = { t, d };
  }
  return best;
}
/** Anda até (x,z) pela grade (caminho recalculado com orçamento por quadro). Retorna true ao chegar. */
export function walkTo(g: Gangster, x: number, z: number, y: number, sp: number, dt: number, ctx: GangCtx, arrive = 0.5): boolean {
  const d = Math.hypot(x - g.x, z - g.z); if (d < arrive) { g.speed = 0; return true; }
  g.pathT -= dt;
  const moved = !g.pathGoal || Math.hypot(g.pathGoal.x - x, g.pathGoal.z - z) > 1.2;
  if ((moved || g.pathT <= 0) && ctx.budget.n > 0) {
    ctx.budget.n--; g.pathGoal = { x, z }; g.pathT = 2.2;
    g.path = ctx.nav.lineFree({ x: g.x, z: g.z }, { x, z }) ? [{ x, z }] : ctx.nav.findPath(g.x, g.z, x, z, 4000, g.y, y);
  }
  let wx = x, wz = z;
  if (g.path && g.path.length) { while (g.path.length > 1 && Math.hypot(g.path[0].x - g.x, g.path[0].z - g.z) < 0.6) g.path.shift(); wx = g.path[0].x; wz = g.path[0].z; }
  const dw = Math.hypot(wx - g.x, wz - g.z) || 1; const v = Math.min(sp, d / Math.max(dt, 1e-3));
  moveActor(ctx.world, g, ((wx - g.x) / dw) * v, ((wz - g.z) / dw) * v, dt, ctx.bounds);
  return false;
}
/** Cobertura pela grade: mesmo nível, agachado protegido do alvo, em pé com linha de tiro. */
export function findCoverNav(g: Gangster, t: Target, ctx: GangCtx, maxR = 8): { x: number; z: number; y: number } | null {
  const nav = ctx.nav; let best: { x: number; z: number; y: number; s: number } | null = null;
  for (const r of [1.5, 3, 4.5, 6, maxR]) for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + r; const x = g.x + Math.cos(a) * r, z = g.z + Math.sin(a) * r;
    if (!nav.walkable(x, z)) continue; const y = nav.heightAt(x, z); if (Math.abs(y - g.y) > 0.7) continue;
    if (los(ctx.world, x, y + 0.95, z, t.x, t.y + 1.2, t.z)) continue;
    if (!los(ctx.world, x, y + EYE + 0.1, z, t.x, t.y + 1.3, t.z)) continue;
    const dt = Math.hypot(x - t.x, z - t.z); const s = r * 0.6 + Math.abs(dt - 16) * 0.15; if (!best || s < best.s) best = { x, z, y, s };
  }
  return best ? { x: best.x, z: best.z, y: best.y } : null;
}
/** Ponto de flanco: perpendicular à linha alvo→bandido, 9–14 m do alvo, andável. */
export function flankPoint(g: Gangster, t: Target, ctx: GangCtx): { x: number; z: number; y: number } | null {
  const dx = g.x - t.x, dz = g.z - t.z; const d = Math.hypot(dx, dz) || 1; const px = -dz / d, pz = dx / d;
  for (const side of ctx.rng.next() < 0.5 ? [1, -1] : [-1, 1]) for (const r of [12, 10, 14, 9]) {
    const x = t.x + px * side * r + (dx / d) * 4, z = t.z + pz * side * r + (dz / d) * 4;
    if (!ctx.nav.walkable(x, z)) continue; const y = ctx.nav.heightAt(x, z); if (Math.abs(y - g.y) > 3.6) continue;
    if (!los(ctx.world, x, y + EYE, z, t.x, t.y + 1.3, t.z)) continue;
    return { x, z, y };
  }
  return null;
}
/** Comando verbal a um bandido: o dono só se rende quando os seguranças caíram. */
export function yellGangster(g: Gangster, ctx: GangCtx, aimed: boolean): 'comply' | 'refuse' | 'none' {
  if (!g.active || isResolved(g) || g.state === 'kneel' || g.state === 'surrender') return 'none';
  if (g.boss) {
    g.yells++;
    const p = ctx.bossBroken ? (g.state === 'stunned' ? 0.95 : 0.8) : 0.04;
    if (roll(ctx.rng, p)) { surrender(g); return 'comply'; }
    return 'refuse';
  }
  return yellAt(g, ctx, aimed, 0.8);
}

export function updateGangster(g: Gangster, dt: number, ctx: GangCtx, out: GangEvent[]): void {
  if (!g.active) return;
  switch (g.state) {
    case 'idle': {
      g.pose = 'walk'; g.speed = 0; const n = nearest(g, ctx, true, 40);
      const heard = ctx.noise && Math.hypot(ctx.noise.x - g.x, ctx.noise.z - g.z) < ctx.noise.r;
      if (n || heard) { g.state = 'alert'; g.reaction = 0.5 + ctx.rng.next() * 0.6; out.push({ type: 'alert', s: g }); }
      return;
    }
    case 'alert': {
      g.timer -= dt; g.shotCd -= dt; g.reaction -= dt; g.pose = 'aim'; g.speed = 0;
      const n = nearest(g, ctx, false); if (n) faceTo(g, n.t.x, n.t.z);
      if (!g.hasWeapon) { surrender(g); out.push({ type: 'surrender', s: g }); return; }
      if (g.reaction <= 0) { g.state = 'fight'; g.shotCd = 0.3 + ctx.rng.next() * 0.6; }
      return;
    }
    case 'fight': fight(g, dt, ctx, out); return;
    case 'flee': flee(g, dt, ctx, out); return;
    case 'stunned': {
      if (!g.boss) break;
      g.pose = 'kneel'; g.speed = 0; g.stunT -= dt;
      if (g.hasWeapon) { g.hasWeapon = false; g.armed = false; out.push({ type: 'drop', s: g, x: g.x + Math.sin(g.yaw) * -0.7, z: g.z + Math.cos(g.yaw) * -0.7 }); }
      if (g.stunT <= 0) { if (roll(ctx.rng, ctx.bossBroken ? 0.9 : 0.35)) { surrender(g); out.push({ type: 'surrender', s: g }); } else { g.state = 'flee'; g.panicT = 99; out.push({ type: 'panic', s: g }); } }
      return;
    }
  }
  updateSuspect(g, dt, ctx, out as SuspectEvent[]);
}

function fight(g: Gangster, dt: number, ctx: GangCtx, out: GangEvent[]): void {
  g.timer -= dt; g.shotCd -= dt; g.coverT -= dt;
  if (!g.hasWeapon) { surrender(g); out.push({ type: 'surrender', s: g }); return; }
  const vis = nearest(g, ctx, true, 60); const any = vis ?? nearest(g, ctx, false, 90);
  if (!any) { g.state = 'alert'; g.reaction = 1.5; return; }
  // ferido: rende-se ou recua morro acima
  if (!g.boss && g.vitals.hp < g.vitals.maxHp * 0.4 && g.timer <= 0) {
    g.timer = 3;
    if (roll(ctx.rng, 0.35)) { surrender(g); g.hasWeapon = false; g.armed = false; out.push({ type: 'drop', s: g, x: g.x + Math.sin(g.yaw) * -0.7, z: g.z + Math.cos(g.yaw) * -0.7 }); out.push({ type: 'surrender', s: g }); return; }
    if (!g.retreated && g.role !== 'guard') {
      const q = ctx.nav.nearestFree(g.x, g.z - 12, 6, g.y + 3); if (q >= 0) { const c = ctx.nav.center(q); g.goal = { x: c.x, z: c.z, y: ctx.nav.heightAt(c.x, c.z) }; g.retreated = true; g.state = 'flee'; return; }
    }
  }
  // dono: sem seguranças, entra em pânico e tenta fugir pelos fundos
  if (g.boss && ctx.bossBroken) { g.panicT += dt; if (g.panicT > 6) { g.state = 'flee'; out.push({ type: 'panic', s: g }); return; } }
  // posição
  let moving = false;
  if (holds(g)) {
    if (Math.hypot(g.post.x - g.x, g.post.z - g.z) > 0.6) moving = !walkTo(g, g.post.x, g.post.z, g.post.y, 3.4, dt, ctx);
    else g.speed = 0;
  } else {
    if (g.role === 'flanker' && !g.flankDone) { const f = flankPoint(g, any.t, ctx); g.flankDone = true; if (f) { g.goal = f; g.coverT = 9; } }
    if (!g.goal || g.coverT <= 0) { g.goal = findCoverNav(g, any.t, ctx) ?? g.goal; g.coverT = 5 + ctx.rng.next() * 3; }
    if (g.goal) moving = !walkTo(g, g.goal.x, g.goal.z, g.goal.y, g.role === 'flanker' ? 4.6 : 3.8, dt, ctx, 0.4); else g.speed = 0;
  }
  faceTo(g, any.t.x, any.t.z);
  g.pose = moving ? 'aim' : 'crouchAim';
  if (vis && g.shotCd <= 0) {
    g.pose = 'aim';
    let p = hitChance(vis.d, vis.t, !moving); if (g.role === 'ambusher') p *= 0.85; if (moving) p *= 0.7;
    out.push({ type: 'shot', s: g, target: vis.t, hit: roll(ctx.rng, p), dmg: g.dmg });
    g.burst++; if (g.burst >= 3) { g.burst = 0; g.shotCd = 1.4 + ctx.rng.next() * 1.1; } else g.shotCd = 0.3;
  }
}

function flee(g: Gangster, dt: number, ctx: GangCtx, out: GangEvent[]): void {
  g.pose = 'walk';
  if (g.boss) {
    // interceptado: policial a menos de 3,5 m
    for (const t of ctx.targets) if (t.alive && Math.hypot(t.x - g.x, t.z - g.z) < 3.5 && Math.abs(t.y - g.y) < 1.5) { surrender(g); out.push({ type: 'intercepted', s: g }); return; }
    const e = ctx.escape;
    if (walkTo(g, e.x, e.z, e.y, 4.3, dt, ctx, 1.4)) { g.state = 'escaped'; g.active = false; out.push({ type: 'escaped', s: g }); }
    return;
  }
  const q = g.goal; if (!q) { g.state = 'fight'; return; }
  if (walkTo(g, q.x, q.z, q.y, 5, dt, ctx, 0.6)) { g.state = 'fight'; g.post = { x: g.x, y: g.y, z: g.z }; g.goal = null; g.coverT = 0; }
}
/** Seguranças fora de combate (rendidos, presos ou abatidos). */
export function guardsDown(list: Gangster[]): boolean { const gs = list.filter((g) => g.role === 'guard'); return gs.length > 0 && gs.every((g) => isSubdued(g) || isResolved(g)); }
export { isResolved, isSubdued };
