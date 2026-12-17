/** Armas fictícias (GDD §04: categorias fictícias, balanceamento arcade-tático) e máquina de estados pura. */
export interface WeaponDef {
  id: string; name: string; category: 'pistola' | 'carabina' | 'submetralhadora' | 'menos-letal' | 'espingarda';
  /** CP09: chumbos por disparo (espingarda) — dano = por chumbo */ pellets?: number;
  stun?: number; // s de atordoamento (menos letal: dano 0)
  auto: boolean; rpm: number; magSize: number; reserve: number; damage: number; range: number;
  reloadMs: number; reloadEmptyMs: number;
  /** CP10: recarga cartucho a cartucho (ms por cartucho; espingarda) — interrompível pelo gatilho */ shellMs?: number;
  spreadHip: number; spreadAds: number; spreadMove: number; bloomPerShot: number; bloomRecover: number; // rad, rad/s
  recoilPitch: number; recoilYaw: number; recoilRecover: number; // rad por tiro, rad/s
  adsFov: number; weight: number;
}
export const WEAPONS: WeaponDef[] = [
  { id: 'pt9', name: 'PT-9 Guará', category: 'pistola', auto: false, rpm: 420, magSize: 15, reserve: 60, damage: 34, range: 60, reloadMs: 1350, reloadEmptyMs: 1650,
    spreadHip: 0.022, spreadAds: 0.004, spreadMove: 0.02, bloomPerShot: 0.012, bloomRecover: 0.09, recoilPitch: 0.032, recoilYaw: 0.008, recoilRecover: 0.55, adsFov: 0.82, weight: 1 },
  { id: 'cr5', name: 'CR-5 Tuiuiú', category: 'carabina', auto: true, rpm: 720, magSize: 30, reserve: 120, damage: 29, range: 140, reloadMs: 2100, reloadEmptyMs: 2600,
    spreadHip: 0.03, spreadAds: 0.0025, spreadMove: 0.03, bloomPerShot: 0.006, bloomRecover: 0.12, recoilPitch: 0.018, recoilYaw: 0.009, recoilRecover: 0.7, adsFov: 0.6, weight: 1.15 },
  { id: 'sm7', name: 'SM-7 Carcará', category: 'submetralhadora', auto: true, rpm: 850, magSize: 32, reserve: 128, damage: 21, range: 70, reloadMs: 1800, reloadEmptyMs: 2200,
    spreadHip: 0.024, spreadAds: 0.005, spreadMove: 0.018, bloomPerShot: 0.005, bloomRecover: 0.14, recoilPitch: 0.012, recoilYaw: 0.008, recoilRecover: 0.8, adsFov: 0.75, weight: 0.95 },
  { id: 'et1', name: 'ET-1 Sabiá', category: 'menos-letal', auto: false, rpm: 90, magSize: 2, reserve: 8, damage: 0, stun: 5, range: 11, reloadMs: 1600, reloadEmptyMs: 1600,
    spreadHip: 0.02, spreadAds: 0.008, spreadMove: 0.015, bloomPerShot: 0.0, bloomRecover: 0.1, recoilPitch: 0.012, recoilYaw: 0.003, recoilRecover: 0.6, adsFov: 0.85, weight: 0.9 },
  // CP09: espingarda cal. 12 de bombeamento — 8 chumbos, devastadora de perto (CQB), fraca longe
  { id: 'm12', name: 'TQ-1 M12 Tática cal. 12', category: 'espingarda', pellets: 8, auto: false, rpm: 80, magSize: 6, reserve: 30, damage: 15, range: 40, reloadMs: 2400, reloadEmptyMs: 2900, shellMs: 520,
    spreadHip: 0.075, spreadAds: 0.05, spreadMove: 0.02, bloomPerShot: 0.0, bloomRecover: 0.2, recoilPitch: 0.075, recoilYaw: 0.02, recoilRecover: 0.5, adsFov: 0.8, weight: 1.1 },
];
export const weaponById = (id: string): WeaponDef => WEAPONS.find((w) => w.id === id) ?? WEAPONS[0];

export type WeaponPhase = 'ready' | 'reloading' | 'switching';
export class WeaponState {
  mag: number; reserve: number; phase: WeaponPhase = 'ready';
  private nextShotAt = 0; private reloadEndsAt = 0; private reloadWasEmpty = false;
  bloom = 0; shotsFired = 0; private triggerHeld = false;
  /** CP10: cartuchos carregados (total), contador para som/animação, início do cartucho atual, bombeamento até, recargas interrompidas */
  shellsLoaded = 0; shellTick = 0; shellHeard = 0; shellStart = 0; pumpUntil = 0; pumpDur = 380; interrupted = 0;
  constructor(readonly def: WeaponDef) { this.mag = def.magSize; this.reserve = def.reserve; }
  get interval(): number { return 60000 / this.def.rpm; }
  /** Avança o tempo; completa recargas. Retorna true se uma recarga terminou neste passo. */
  update(now: number, dt: number): boolean {
    this.bloom = Math.max(0, this.bloom - this.def.bloomRecover * dt);
    if (this.phase === 'reloading' && this.def.shellMs) {
      // CP10: cartucho a cartucho — um por vez até encher ou acabar a reserva
      while (this.phase === 'reloading' && now >= this.reloadEndsAt) {
        if (this.mag < this.def.magSize && this.reserve > 0) { this.mag++; this.reserve--; this.shellsLoaded++; this.shellTick++; }
        if (this.mag >= this.def.magSize || this.reserve <= 0) { this.phase = 'ready'; this.pumpDur = 380; this.pumpUntil = now + 380; return true; }
        this.shellStart = this.reloadEndsAt; this.reloadEndsAt += this.def.shellMs;
      }
      return false;
    }
    if (this.phase === 'reloading' && now >= this.reloadEndsAt) {
      const need = this.def.magSize - this.mag + (this.reloadWasEmpty ? 0 : 0);
      const take = Math.min(need, this.reserve); this.mag += take; this.reserve -= take; this.phase = 'ready';
      return true;
    }
    return false;
  }
  /** Tenta disparar. `held` = gatilho segurado; semi-auto exige soltar entre tiros. */
  trigger(now: number, held: boolean): 'fired' | 'empty' | 'blocked' | 'idle' {
    if (!held) { this.triggerHeld = false; return 'idle'; }
    const fresh = !this.triggerHeld; this.triggerHeld = true;
    // CP10: espingarda — o gatilho interrompe a recarga cartucho a cartucho (se já houver cartucho na arma)
    if (this.phase === 'reloading' && this.def.shellMs && fresh && this.mag > 0) { this.phase = 'ready'; this.interrupted++; this.nextShotAt = Math.min(this.nextShotAt, now); }
    if (this.phase !== 'ready') return 'blocked';
    if (!this.def.auto && !fresh) return 'idle';
    if (now < this.nextShotAt) return 'blocked';
    if (this.mag <= 0) { this.nextShotAt = now + 250; return fresh ? 'empty' : 'blocked'; }
    this.mag--; this.shotsFired++; this.nextShotAt = now + this.interval; if (this.def.shellMs) { this.pumpDur = Math.min(520, this.interval * 0.75); this.pumpUntil = now + this.pumpDur; }
    this.bloom = Math.min(0.08, this.bloom + this.def.bloomPerShot);
    return 'fired';
  }
  canReload(): boolean { return this.phase === 'ready' && this.mag < this.def.magSize && this.reserve > 0; }
  startReload(now: number): boolean {
    if (!this.canReload()) return false;
    this.reloadWasEmpty = this.mag === 0; this.phase = 'reloading';
    this.reloadEndsAt = now + (this.reloadWasEmpty ? this.def.reloadEmptyMs : this.def.reloadMs);
    if (this.def.shellMs) { this.shellStart = now; this.reloadEndsAt = now + this.def.shellMs + (this.reloadWasEmpty ? 260 : 120); }
    return true;
  }
  /** 0..1 progresso da recarga (para animação/HUD). */
  reloadProgress(now: number): number {
    if (this.phase !== 'reloading') return 0;
    if (this.def.shellMs) return Math.max(0.01, Math.min(1, (now - this.shellStart) / Math.max(1, this.reloadEndsAt - this.shellStart)));
    const total = this.reloadWasEmpty ? this.def.reloadEmptyMs : this.def.reloadMs;
    return Math.min(1, 1 - (this.reloadEndsAt - now) / total);
  }
  /** CP10: 0..1 do bombeamento (telha para trás e volta), 0 = parado. */
  pumpProgress(now: number): number { if (!this.def.shellMs || now >= this.pumpUntil) return 0; return Math.max(0.001, Math.min(1, 1 - (this.pumpUntil - now) / this.pumpDur)); }
  get shellReload(): boolean { return !!this.def.shellMs; }
  cancelReload(): void { if (this.phase === 'reloading') this.phase = 'ready'; }
  /** Dispersão atual (rad) — mira, movimento e bloom. */
  spread(aim: number, moving: number): number {
    const base = this.def.spreadHip + (this.def.spreadAds - this.def.spreadHip) * aim;
    return base + this.def.spreadMove * moving * (1 - aim * 0.7) + this.bloom;
  }
}

/** Padrão de recuo legível: sobe com leve deriva lateral determinística. */
export function recoilKick(def: WeaponDef, shotIndex: number, aim: number): { pitch: number; yaw: number } {
  const k = 1 - aim * 0.35;
  const drift = Math.sin(shotIndex * 1.7) * 0.6 + (shotIndex > 6 ? 0.4 : 0);
  return { pitch: def.recoilPitch * k, yaw: def.recoilYaw * drift * k };
}
