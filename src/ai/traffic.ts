/** Trânsito básico (GDD §04/§06): carros em ruas de mão única, semáforos por cruzamento, distância do carro da frente,
 *  freiam para obstáculos (pedestres, jogador, viatura), abrem passagem para a sirene, LOD de simulação e reposição
 *  fora da vista do jogador (não "somem" na frente dele). Puro, testável. */
import { Rng } from '../util/rng';
import { type RoadNet, type Axis, laneOffset, roadDirs } from '../world/roadnet';

export function roadYaw(axis: Axis, dir: number): number { return axis === 'v' ? (dir > 0 ? Math.PI : 0) : (dir > 0 ? -Math.PI / 2 : Math.PI / 2); }
export type Light = 'green' | 'yellow' | 'red';
export const LIGHT_CYCLE = 18; // s: V verde 0–7, amarelo 7–9, H verde 9–16, amarelo 16–18
/** Fase do semáforo para um eixo. */
export function lightFor(axis: Axis, t: number): Light {
  const p = ((t % LIGHT_CYCLE) + LIGHT_CYCLE) % LIGHT_CYCLE;
  const vPhase: Light = p < 7 ? 'green' : p < 9 ? 'yellow' : 'red';
  const hPhase: Light = p < 9 ? 'red' : p < 16 ? 'green' : 'yellow';
  return axis === 'v' ? vPhase : hPhase;
}
export interface Agent {
  id: number; axis: Axis; idx: number; s: number; dir: 1 | -1; speed: number; maxSpeed: number;
  x: number; z: number; yaw: number; visYaw: number; lateral: number; color: number;
  state: 'drive' | 'hit'; timer: number; /** v0.7.3: faixa (0 = junto ao eixo, 1 = junto ao meio-fio) nas avenidas de mão dupla */ lane: number; laneCd: number; laneChanges: number; honk: number; honkEvent: boolean; lastCross: number; active: boolean; yielding?: boolean; acc: number;
  /** v0.7.4: conversão decidida antes do cruzamento (para dar seta) e seta acesa (−1 esquerda, 1 direita, 0 nenhuma) */ plan?: { c: number; turn: boolean; nd: 1 | -1 }; signal?: number; /** v0.7.4: id que define a carroceria (passa junto na troca de trânsito) */ body?: number;
  /** v1.3.0: estado de dano/incêndio/carcaça na troca de tiro */ burning?: boolean; wreck?: boolean; wreckAge?: number;
}
export interface Obstacle { x: number; z: number; r: number; }
export interface SirenBeacon { x: number; z: number; fx: number; fz: number; }
export interface TrafficCtx { recycle?: number; time: number; obstacles: Obstacle[]; siren: SirenBeacon | null; /** v1.2.0: múltiplas sirenes (viatura + reforço aliado/inimigo) */ sirens?: SirenBeacon[]; viewer: { x: number; z: number; fx: number; fz: number }; nearDist: number; }

const COLORS = [0xd9d9d9, 0x1d1f22, 0x8a1c1c, 0x2c4a7a, 0xe2e2e2, 0x6b6f72, 0x35553a, 0xb8a46a, 0xf2f2f2, 0x3a3a46, 0x7a2e24, 0x2e6a6a, 0xe0b62a, 0xc8642a, 0x9aa3a8, 0x4a2d5a];
const ACCEL = 3, DECEL = 7, GAP = 7;

export class Traffic {
  agents: Agent[] = []; private rng: Rng; private frame = 0;
  /** v0.7.4: trânsitos vizinhos (bairro ↔ Setor Industrial ↔ Orla): o carro que chega à emenda passa para o outro trânsito */
  links: Traffic[] = []; handoffs = 0; /** v1.2.0: vezes que carros civis cederam passagem a sirenes */ yields = 0;
  /** oz: deslocamento em z da malha (v0.7.3: Setor Industrial usa uma malha local centrada, posta em z + oz) */
  constructor(readonly net: RoadNet, count: number, seed = 99, readonly oz = 0) {
    this.rng = new Rng(seed);
    for (let i = 0; i < count; i++) { const a = this.blank(i); this.agents.push(a); this.spawn(a, null); }
  }
  private blank(id: number): Agent {
    return { id, axis: 'v', idx: 0, s: 0, dir: 1, speed: 0, maxSpeed: this.rng.range(7.5, 10.5), x: 0, z: 0, yaw: 0, visYaw: 0, lateral: 0, color: this.rng.pick(COLORS), state: 'drive', timer: 0, lane: 0, laneCd: 0, laneChanges: 0, honk: 0, honkEvent: false, lastCross: NaN, active: true, acc: 0 };
  }
  /** Ajusta a quantidade ativa (perfil gráfico). */
  setCount(n: number): void {
    while (this.agents.length < n) { const a = this.blank(this.agents.length); this.agents.push(a); this.spawn(a, null); }
    this.agents.forEach((a, i) => (a.active = i < n));
  }
  get active(): Agent[] { return this.agents.filter((a) => a.active); }
  /** Trecho útil de uma rua do eixo (z para 'v', x para 'h'). */
  span(axis: Axis): [number, number] { const e = this.net.ext; if (!e) return [-this.net.bounds, this.net.bounds]; return axis === 'v' ? [e.z0, e.z1] : [e.x0, e.x1]; }
  road(axis: Axis, idx: number) { return (axis === 'v' ? this.net.v : this.net.h)[idx]; }
  private place(a: Agent): void {
    const r = this.road(a.axis, a.idx);
    const rx = a.axis === 'v' ? Math.cos(a.yaw) : Math.cos(a.yaw), rz = -Math.sin(a.yaw);
    const cx = a.axis === 'v' ? r.c : a.s, cz = a.axis === 'v' ? a.s : r.c;
    a.x = cx + rx * a.lateral; a.z = cz + this.oz + rz * a.lateral;
  }
  /** Reposiciona longe do observador (ou em qualquer lugar livre na inicialização). */
  spawn(a: Agent, viewer: { x: number; z: number; fx?: number; fz?: number } | null, maxDist = Infinity): boolean {
    for (let tries = 0; tries < 40; tries++) {
      const axis: Axis = this.rng.chance(0.5) ? 'v' : 'h'; const list = axis === 'v' ? this.net.v : this.net.h; const idx = this.rng.int(0, list.length - 1);
      const [lo, hi] = this.span(axis); const s = this.rng.range(lo + 14, hi - 14); const cs = (axis === 'v' ? this.net.h : this.net.v).map((r) => r.c);
      if (cs.some((c) => Math.abs(c - s) < 9)) continue;
      const x = axis === 'v' ? list[idx].c : s, z = (axis === 'v' ? s : list[idx].c) + this.oz;
      if (viewer) {
        const dx = x - viewer.x, dz = z - viewer.z, d = Math.hypot(dx, dz);
        if (d < 45 || d > maxDist) continue;
        if (viewer.fx !== undefined && d < 110 && (dx * viewer.fx + dz * (viewer.fz ?? 0)) / d > 0.25) continue; // nunca surge à vista
      }
      if (this.agents.some((o) => o !== a && o.active && Math.hypot(o.x - x, o.z - z) < 12)) continue;
      if (list[idx].two && cs.some((c) => Math.abs(c - s) < 14)) continue;
      const dirs = roadDirs(list[idx]); a.axis = axis; a.idx = idx; a.s = s; a.dir = this.rng.pick(dirs); a.lane = list[idx].two ? this.rng.int(0, 1) : 0; a.speed = 0; a.lateral = laneOffset(list[idx], a.lane); a.state = 'drive'; a.timer = 0; a.lastCross = NaN; a.plan = undefined; a.signal = 0; a.burning = false; a.wreck = false; a.wreckAge = 0;
      a.yaw = a.visYaw = roadYaw(axis, a.dir); this.place(a); return true;
    }
    return false;
  }
  update(dt: number, ctx: TrafficCtx): void {
    this.frame++;
    for (const a of this.agents) {
      if (!a.active) continue;
      // LOD de simulação: agentes distantes atualizam a cada 4 frames com dt acumulado
      a.acc += dt;
      const dist = Math.hypot(a.x - ctx.viewer.x, a.z - ctx.viewer.z); const far = dist > ctx.nearDist;
      if (ctx.recycle && dist > ctx.recycle && !a.burning && (!a.wreck || (a.wreckAge ?? 0) > 35) && a.state === 'drive' && (this.frame + a.id) % 20 === 0 && this.spawn(a, ctx.viewer, ctx.recycle * 0.85)) continue;
      if (far && (this.frame + a.id) % 4 !== 0) continue;
      const step = Math.min(0.25, a.acc); a.acc = 0;
      this.step(a, step, ctx, far);
    }
  }
  private step(a: Agent, dt: number, ctx: TrafficCtx, far: boolean): void {
    a.honk = Math.max(0, a.honk - dt);
    if (a.wreck) { a.wreckAge = (a.wreckAge ?? 0) + dt; a.speed = Math.max(0, a.speed - DECEL * 2.5 * dt); a.s += a.speed * a.dir * dt; this.place(a); return; }
    if (a.burning) { a.speed = Math.max(0, a.speed - DECEL * 2.2 * dt); a.s += a.speed * a.dir * dt; this.place(a); return; }
    if (a.state === 'hit') { a.timer -= dt; a.speed = Math.max(0, a.speed - DECEL * 2 * dt); if (a.timer <= 0) a.state = 'drive'; this.place(a); return; }
    const [lo, hi] = this.span(a.axis); const cross = (a.axis === 'v' ? this.net.h : this.net.v);
    let target = a.maxSpeed;
    // semáforo: próximo cruzamento à frente
    let next: { c: number; half: number; idx: number } | null = null;
    cross.forEach((r, i) => { const d = (r.c - a.s) * a.dir; if (d > 0.01 && (!next || d < (next.c - a.s) * a.dir)) next = { c: r.c, half: r.half, idx: i }; });
    if (next) {
      const n = next as { c: number; half: number; idx: number };
      if ((n.c - a.s) * a.dir < 30 && (!a.plan || a.plan.c !== n.c)) { a.plan = this.decide(a, n.idx, n.c); a.signal = this.signalFor(a, a.plan); }
      const dStop = (n.c - a.s) * a.dir - n.half - 4.2;
      const light = lightFor(a.axis, ctx.time);
      const mustStop = light === 'red' || (light === 'yellow' && dStop > a.speed * a.speed / (2 * DECEL) * 0.8);
      if (mustStop && dStop > -0.5) target = Math.min(target, Math.sqrt(2 * DECEL * Math.max(0, dStop - 0.3)));
    } else if (this.exitLink(a)) {
      // v0.7.4: a rua continua no setor vizinho — segue até a emenda e passa para o outro trânsito
      const [lo2, hi2] = this.span(a.axis); const end = a.dir > 0 ? hi2 : lo2;
      if ((a.s - end) * a.dir > -0.5 && this.handoff(a, ctx.viewer)) return;
    } else {
      // fim da rua (barreira): para antes
      const dEnd = a.dir > 0 ? (hi - 6) - a.s : a.s - (lo + 6); target = Math.min(target, Math.sqrt(2 * DECEL * Math.max(0, dEnd)));
      if (dEnd < 2 && a.speed < 0.5) {
        const v = ctx.viewer; const dx = a.x - v.x, dz = a.z - v.z; const dist = Math.hypot(dx, dz);
        const inView = (dx * v.fx + dz * v.fz) / Math.max(1, dist) > 0.3;
        if (dist > 60 || (!inView && dist > 25)) { this.spawn(a, v); return; }
      }
    }
    // carro da frente (mesma rua e sentido)
    const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw); const free = target; let leadV = Infinity, leadD = Infinity;
    for (const o of this.agents) {
      if (o === a || !o.active) continue;
      const dx = o.x - a.x, dz = o.z - a.z; const ahead = dx * fx + dz * fz; if (ahead <= 0 || ahead > 30) continue;
      const side = Math.abs(dx * -fz + dz * fx); if (side > 2.2) continue;
      if (ahead < leadD) { leadD = ahead; leadV = o.speed; }
      target = Math.min(target, Math.sqrt(2 * DECEL * Math.max(0, ahead - GAP)));
    }
    // v0.7.3: troca de faixa na avenida (ultrapassa o lento da frente ou volta para a direita), se a outra faixa estiver livre
    const myRoad = this.road(a.axis, a.idx); a.laneCd = Math.max(0, a.laneCd - dt);
    if (myRoad.two && a.laneCd <= 0 && !far) {
      const other = 1 - a.lane; const blocked = leadD < 22 && leadV < free * 0.6 && target < free * 0.8; const drift = this.rng.chance(dt * 0.04);
      const near = cross.some((r) => Math.abs(r.c - a.s) < r.half + 9);
      if ((blocked || drift) && !near) {
        const want = laneOffset(myRoad, other); let clear = true;
        for (const o of this.agents) {
          if (o === a || !o.active || o.axis !== a.axis || o.idx !== a.idx || o.dir !== a.dir) continue;
          const d = (o.s - a.s) * a.dir; if (d > -9 && d < 14 && Math.abs(o.lateral - want) < 1.6) { clear = false; break; }
        }
        if (clear) { a.lane = other; a.laneCd = 5; a.laneChanges++; } else a.laneCd = 1;
      }
    }
    // obstáculos na faixa (pedestres, jogador a pé, viatura)
    if (!far) for (const o of ctx.obstacles) {
      const dx = o.x - a.x, dz = o.z - a.z; const ahead = dx * fx + dz * fz; if (ahead <= 0 || ahead > 22) continue;
      const side = Math.abs(dx * -fz + dz * fx); if (side > 1.3 + o.r) continue;
      const lim = Math.sqrt(2 * DECEL * Math.max(0, ahead - 3.5 - o.r)); if (lim < target) { target = lim; if (lim < 1 && ahead < 8 && a.speed < 1 && a.honk <= 0) { a.honk = 5; a.honkEvent = true; } }
    }
    // v1.2.0: sirene se aproximando (viatura do jogador ou reforço aliado/inimigo): encosta à direita e reduz
    let latT = 0; let nowYield = false;
    const allSirens = ctx.sirens && ctx.sirens.length ? ctx.sirens : (ctx.siren ? [ctx.siren] : []);
    for (const sr of allSirens) {
      const dx = a.x - sr.x, dz = a.z - sr.z; const dist = Math.hypot(dx, dz); if (dist > 34) continue;
      const ahead = dx * sr.fx + dz * sr.fz;
      const sameWay = fx * sr.fx + fz * sr.fz > 0.45;
      const lat = Math.abs(dx * -sr.fz + dz * sr.fx);
      if (ahead > -2 && ahead < 34 && lat < 4.5 && (sameWay || dist < 20)) {
        latT = Math.max(latT, 0.9); target = Math.min(target, 2.2); nowYield = true; break;
      }
    }
    if (nowYield && !a.yielding) this.yields++;
    a.yielding = nowYield;
    a.lateral += (laneOffset(myRoad, a.lane) + latT - a.lateral) * Math.min(1, dt * 1.5);
    a.speed = a.speed < target ? Math.min(target, a.speed + ACCEL * dt) : Math.max(target, a.speed - DECEL * dt);
    const prevS = a.s; a.s += a.speed * a.dir * dt;
    // cruzou o centro de um cruzamento: segue ou vira para a via transversal (no sentido dela)
    for (let i = 0; i < cross.length; i++) {
      const c = cross[i].c;
      if ((prevS - c) * (a.s - c) <= 0 && prevS !== a.s && a.lastCross !== c) {
        a.lastCross = c;
        const tr = cross[i]; const mine = this.road(a.axis, a.idx);
        const plan = a.plan && a.plan.c === c ? a.plan : this.decide(a, i, c); a.plan = undefined; a.signal = 0;
        if (plan.turn) {
          const over = Math.abs(a.s - c); const nd = plan.nd;
          // conversão à direita entra na faixa do meio-fio; à esquerda, na faixa do eixo
          const fyaw = roadYaw(a.axis, a.dir), tyaw = roadYaw(a.axis === 'v' ? 'h' : 'v', nd); let dyaw = tyaw - fyaw; while (dyaw > Math.PI) dyaw -= Math.PI * 2; while (dyaw < -Math.PI) dyaw += Math.PI * 2;
          a.axis = a.axis === 'v' ? 'h' : 'v'; a.idx = i; a.dir = nd; a.s = mine.c + nd * over; a.lastCross = mine.c;
          a.lane = tr.two ? (dyaw < 0 ? 1 : 0) : 0; a.laneCd = 3;
          a.speed *= 0.7;
        }
        break;
      }
    }
    a.yaw = roadYaw(a.axis, a.dir);
    let dy = a.yaw - a.visYaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    a.visYaw += dy * Math.min(1, dt * 6);
    this.place(a);
  }
  /** v0.7.4: decide antes do cruzamento c (índice i na transversal) se vira e para que sentido */
  private decide(a: Agent, i: number, c: number): { c: number; turn: boolean; nd: 1 | -1 } {
    const cross = a.axis === 'v' ? this.net.h : this.net.v; const tr = cross[i]; const mine = this.road(a.axis, a.idx);
    const aheadLeft = cross.some((r) => (r.c - c) * a.dir > 1) || !!this.exitLink(a);
    const par = a.axis === 'v' ? this.net.v : this.net.h;
    const dirs = roadDirs(tr).filter((d) => par.some((r) => (r.c - mine.c) * d > 1));
    const turn = dirs.length > 0 && (!aheadLeft || this.rng.chance(0.35));
    return { c, turn, nd: turn ? this.rng.pick(dirs) : 1 };
  }
  /** seta: −1 esquerda, 1 direita */
  private signalFor(a: Agent, p: { turn: boolean; nd: 1 | -1 }): number {
    if (!p.turn) return 0; const fyaw = roadYaw(a.axis, a.dir), tyaw = roadYaw(a.axis === 'v' ? 'h' : 'v', p.nd); let d = tyaw - fyaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    return d < 0 ? 1 : -1;
  }
  /** posição no mundo de um ponto s da rua (axis, idx) */
  private world(axis: Axis, idx: number, s: number): [number, number] { const r = this.road(axis, idx); return axis === 'v' ? [r.c, s + this.oz] : [s, r.c + this.oz]; }
  /** v0.7.4: trânsito vizinho onde a rua do agente continua (mesmo eixo e alinhamento, sentido permitido, ponto além da emenda dentro do trecho dele) */
  exitLink(a: Agent): { t: Traffic; idx: number; s: number } | null {
    if (!this.links.length) return null;
    const [lo, hi] = this.span(a.axis); const end = a.dir > 0 ? hi : lo; const [wx, wz] = this.world(a.axis, a.idx, end + a.dir * 3);
    for (const t of this.links) {
      const list = a.axis === 'v' ? t.net.v : t.net.h; const [tlo, thi] = t.span(a.axis);
      for (let i = 0; i < list.length; i++) {
        const r = list[i]; const along = a.axis === 'v' ? Math.abs(r.c - wx) : Math.abs(r.c + t.oz - wz); if (along > 0.6) continue;
        if (!roadDirs(r).includes(a.dir)) continue;
        const ts = a.axis === 'v' ? wz - t.oz : wx; if (ts < tlo - 0.5 || ts > thi + 0.5) continue;
        return { t, idx: i, s: Math.min(thi - 0.5, Math.max(tlo + 0.5, ts - a.dir * 2.5)) };
      }
    }
    return null;
  }
  /** v0.7.4: passa o carro para o trânsito vizinho — um carro de lá, longe do jogador e fora da vista, assume a posição/cor/velocidade
   *  deste, e este é reposto longe (as frotas mantêm o tamanho). */
  private handoff(a: Agent, viewer: { x: number; z: number; fx: number; fz: number }): boolean {
    const L = this.exitLink(a); if (!L) return false; const t = L.t;
    let best: Agent | null = null, bd = -1;
    for (const o of t.agents) {
      if (!o.active || o.state !== 'drive' || o.burning || o.wreck) continue; const dx = o.x - viewer.x, dz = o.z - viewer.z, d = Math.hypot(dx, dz);
      if (d < 50 || ((dx * viewer.fx + dz * viewer.fz) / Math.max(1, d) > 0.3 && d < 120)) continue;
      if (d > bd) { bd = d; best = o; }
    }
    if (!best) return false;
    const r = (a.axis === 'v' ? t.net.v : t.net.h)[L.idx]; const mine = this.road(a.axis, a.idx);
    Object.assign(best, { axis: a.axis, idx: L.idx, s: L.s, dir: a.dir, speed: a.speed, maxSpeed: a.maxSpeed, color: a.color, lane: r.two && mine.two ? a.lane : 0, laneCd: 2, state: 'drive', timer: 0, lastCross: NaN, plan: undefined, signal: 0, body: a.body ?? a.id, yaw: a.yaw, visYaw: a.visYaw, acc: 0 });
    best.lateral = laneOffset(r, best.lane); (t as unknown as { place(o: Agent): void }).place(best);
    t.handoffs++; this.handoffs++;
    if (!this.spawn(a, viewer)) this.spawn(a, null);
    return true;
  }
  /** Colisão com a viatura: o carro para e buzina. */
  bump(a: Agent): void { if (a.state !== 'hit') { a.state = 'hit'; a.timer = 2.5; a.honk = 4; a.honkEvent = true; } }
}
