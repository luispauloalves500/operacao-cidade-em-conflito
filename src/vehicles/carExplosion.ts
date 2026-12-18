/** v1.3.0 — Sistema de dano, incêndio e explosão de veículos na troca de tiro (puro, testável, zero alocação por quadro).
 *  Estados progressivos: intact -> smoking (<=60% HP) -> burning (<=25% HP, queima por ~2.6s) -> exploded (carcaça carbonizada). */

export type CarDamageState = 'intact' | 'smoking' | 'burning' | 'exploded';
export type CarSourceKind = 'traffic' | 'parked' | 'reinforce';

export interface CarDamageEntry {
  key: string;
  kind: CarSourceKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  state: CarDamageState;
  burnTimer: number;
  wreckTimer: number;
  smokeAcc: number;
  fireAcc: number;
  crackleAcc: number;
}

export interface DamageResult {
  entry: CarDamageEntry;
  prevState: CarDamageState;
  state: CarDamageState;
  hp: number;
  maxHp: number;
  justSmoked: boolean;
  justIgnited: boolean;
}

export interface ExplosionEvent {
  key: string;
  kind: CarSourceKind;
  x: number;
  y: number;
  z: number;
  radius: number;
  maxDamage: number;
  chainRadius: number;
  chainDamage: number;
}

export interface FireEmitter {
  x: number;
  y: number;
  z: number;
  state: 'smoking' | 'burning' | 'exploded';
  intensity: number;
}

export interface BurningWarning {
  key: string;
  dist: number;
  timeLeft: number;
  x: number;
  z: number;
}

export const CAR_MAX_HP = 100;
export const CAR_SMOKE_RATIO = 0.6;
export const CAR_BURN_RATIO = 0.25;
export const CAR_BURN_SECS = 2.6;
export const CAR_BLAST_RADIUS = 10.5;
export const CAR_BLAST_MAX_DMG = 95;
export const CAR_CHAIN_RADIUS = 9.0;
export const CAR_CHAIN_DMG = 85;
export const CAR_WRECK_SMOKE_SECS = 28;

/** Dano em área por distância (curva suave até o raio máximo). */
export function blastDamageAt(ex: number, ez: number, tx: number, tz: number, maxDmg = CAR_BLAST_MAX_DMG, radius = CAR_BLAST_RADIUS): number {
  const d = Math.hypot(tx - ex, tz - ez);
  if (d >= radius) return 0;
  const k = Math.max(0, 1 - d / radius);
  return maxDmg * Math.pow(k, 1.3);
}

/** Estado de dano correspondente à fração de HP restante. */
export function stateForHp(hp: number, maxHp = CAR_MAX_HP): CarDamageState {
  if (hp <= 0) return 'burning'; // vai explodir imediatamente ou pelo timer
  const r = hp / Math.max(1, maxHp);
  if (r <= CAR_BURN_RATIO) return 'burning';
  if (r <= CAR_SMOKE_RATIO) return 'smoking';
  return 'intact';
}

export class CarExplosionManager {
  readonly entries = new Map<string, CarDamageEntry>();
  readonly stats = {
    hits: 0,
    smoked: 0,
    ignited: 0,
    exploded: 0,
    chainExplosions: 0,
    blastHits: 0,
  };

  /** Aplica dano de disparo ou onda de choque a um veículo. */
  damage(
    key: string,
    info: { kind: CarSourceKind; x: number; y?: number; z: number; yaw?: number; maxHp?: number },
    amount: number,
    isChain = false,
  ): DamageResult {
    let e = this.entries.get(key);
    if (!e) {
      const maxHp = info.maxHp ?? CAR_MAX_HP;
      e = {
        key,
        kind: info.kind,
        x: info.x,
        y: info.y ?? 0,
        z: info.z,
        yaw: info.yaw ?? 0,
        hp: maxHp,
        maxHp,
        state: 'intact',
        burnTimer: CAR_BURN_SECS,
        wreckTimer: 0,
        smokeAcc: 0,
        fireAcc: 0,
        crackleAcc: 0,
      };
      this.entries.set(key, e);
    } else {
      e.x = info.x;
      e.y = info.y ?? e.y;
      e.z = info.z;
      if (info.yaw !== undefined) e.yaw = info.yaw;
    }

    const prevState = e.state;
    if (e.state === 'exploded') {
      return { entry: e, prevState, state: 'exploded', hp: 0, maxHp: e.maxHp, justSmoked: false, justIgnited: false };
    }

    this.stats.hits++;
    e.hp = Math.max(0, e.hp - Math.max(0, amount));

    // Se já estava queimando e levou mais tiros, acelera a detonação
    if (e.state === 'burning') {
      e.burnTimer = Math.max(0.05, e.burnTimer - Math.min(0.65, amount * 0.015));
      if (e.hp <= 0 && isChain) e.burnTimer = Math.min(e.burnTimer, 0.35);
      return { entry: e, prevState, state: e.state, hp: e.hp, maxHp: e.maxHp, justSmoked: false, justIgnited: false };
    }

    const next = stateForHp(e.hp, e.maxHp);
    const justSmoked = prevState === 'intact' && (next === 'smoking' || next === 'burning');
    const justIgnited = next === 'burning';

    if (justSmoked) this.stats.smoked++;
    if (justIgnited) {
      e.state = 'burning';
      // Reação em cadeia explode mais rápido para efeito cinematográfico
      e.burnTimer = isChain ? 0.55 : CAR_BURN_SECS;
      this.stats.ignited++;
      if (isChain) this.stats.chainExplosions++;
    } else {
      e.state = next;
    }

    return { entry: e, prevState, state: e.state, hp: e.hp, maxHp: e.maxHp, justSmoked, justIgnited };
  }

  /** Atualiza posição de um veículo em movimento que já tenha registro de dano. */
  syncPosition(key: string, x: number, y: number, z: number, yaw: number): void {
    const e = this.entries.get(key);
    if (!e || e.state === 'exploded') return;
    e.x = x; e.y = y; e.z = z; e.yaw = yaw;
  }

  /** Remove um registro (ex: carro reciclado longe do jogador). */
  remove(key: string): void {
    this.entries.delete(key);
  }

  /** Avança temporizadores de fogo/explosão e coleta emissores de fumaça/chama para o passo dt. */
  update(dt: number): { explosions: ExplosionEvent[]; emitters: FireEmitter[]; crackles: { x: number; z: number }[] } {
    const explosions: ExplosionEvent[] = [];
    const emitters: FireEmitter[] = [];
    const crackles: { x: number; z: number }[] = [];

    for (const e of this.entries.values()) {
      if (e.state === 'intact') continue;

      if (e.state === 'smoking') {
        e.smokeAcc += dt;
        if (e.smokeAcc >= 0.14) {
          e.smokeAcc = 0;
          emitters.push({ x: e.x, y: e.y + 1.1, z: e.z, state: 'smoking', intensity: 0.7 });
        }
      } else if (e.state === 'burning') {
        e.burnTimer -= dt;
        e.fireAcc += dt;
        e.smokeAcc += dt;
        e.crackleAcc += dt;
        if (e.fireAcc >= 0.06) {
          e.fireAcc = 0;
          emitters.push({ x: e.x, y: e.y + 1.15, z: e.z, state: 'burning', intensity: 1.0 + Math.max(0, 1 - e.burnTimer / CAR_BURN_SECS) * 0.6 });
        }
        if (e.smokeAcc >= 0.11) {
          e.smokeAcc = 0;
          emitters.push({ x: e.x, y: e.y + 1.35, z: e.z, state: 'smoking', intensity: 1.1 });
        }
        if (e.crackleAcc >= 0.35) {
          e.crackleAcc = 0;
          crackles.push({ x: e.x, z: e.z });
        }
        if (e.burnTimer <= 0) {
          e.state = 'exploded';
          e.hp = 0;
          e.wreckTimer = CAR_WRECK_SMOKE_SECS;
          this.stats.exploded++;
          explosions.push({
            key: e.key,
            kind: e.kind,
            x: e.x,
            y: e.y + 0.9,
            z: e.z,
            radius: CAR_BLAST_RADIUS,
            maxDamage: CAR_BLAST_MAX_DMG,
            chainRadius: CAR_CHAIN_RADIUS,
            chainDamage: CAR_CHAIN_DMG,
          });
        }
      } else if (e.state === 'exploded') {
        if (e.wreckTimer > 0) {
          e.wreckTimer -= dt;
          e.smokeAcc += dt;
          if (e.smokeAcc >= 0.24) {
            e.smokeAcc = 0;
            emitters.push({ x: e.x, y: e.y + 1.05, z: e.z, state: 'exploded', intensity: Math.min(1, e.wreckTimer / 10) });
          }
        }
      }
    }

    return { explosions, emitters, crackles };
  }

  /** Retorna o carro em chamas mais próximo dentro de maxDist (para aviso no HUD e fuga de pedestres). */
  nearestBurning(px: number, pz: number, maxDist = 13): BurningWarning | null {
    let best: BurningWarning | null = null;
    for (const e of this.entries.values()) {
      if (e.state !== 'burning') continue;
      const dist = Math.hypot(e.x - px, e.z - pz);
      if (dist <= maxDist && (!best || dist < best.dist)) {
        best = { key: e.key, dist, timeLeft: Math.max(0, e.burnTimer), x: e.x, z: e.z };
      }
    }
    return best;
  }

  get activeBurningCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.state === 'burning') n++;
    return n;
  }

  get wreckCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.state === 'exploded') n++;
    return n;
  }

  getState(key: string): CarDamageState {
    return this.entries.get(key)?.state ?? 'intact';
  }

  clear(): void {
    this.entries.clear();
  }
}
