/** Armas fictícias (GDD §04: categorias fictícias, balanceamento arcade-tático) e máquina de estados pura. */
export interface WeaponDef {
  id: string; name: string; category: 'pistola' | 'carabina';
  auto: boolean; rpm: number; magSize: number; reserve: number; damage: number; range: number;
  reloadMs: number; reloadEmptyMs: number;
  spreadHip: number; spreadAds: number; spreadMove: number; bloomPerShot: number; bloomRecover: number; // rad, rad/s
  recoilPitch: number; recoilYaw: number; recoilRecover: number; // rad por tiro, rad/s
  adsFov: number; weight: number;
}
export const WEAPONS: WeaponDef[] = [
  { id: 'pt9', name: 'PT-9 Guará', category: 'pistola', auto: false, rpm: 420, magSize: 15, reserve: 60, damage: 34, range: 60, reloadMs: 1350, reloadEmptyMs: 1650,
    spreadHip: 0.022, spreadAds: 0.004, spreadMove: 0.02, bloomPerShot: 0.012, bloomRecover: 0.09, recoilPitch: 0.032, recoilYaw: 0.008, recoilRecover: 0.55, adsFov: 0.82, weight: 1 },
  { id: 'cr5', name: 'CR-5 Tuiuiú', category: 'carabina', auto: true, rpm: 720, magSize: 30, reserve: 120, damage: 29, range: 140, reloadMs: 2100, reloadEmptyMs: 2600,
    spreadHip: 0.03, spreadAds: 0.0025, spreadMove: 0.03, bloomPerShot: 0.006, bloomRecover: 0.12, recoilPitch: 0.018, recoilYaw: 0.009, recoilRecover: 0.7, adsFov: 0.6, weight: 1.15 },
];

export type WeaponPhase = 'ready' | 'reloading' | 'switching';
export class WeaponState {
  mag: number; reserve: number; phase: WeaponPhase = 'ready';
  private nextShotAt = 0; private reloadEndsAt = 0; private reloadWasEmpty = false;
  bloom = 0; shotsFired = 0; private triggerHeld = false;
  constructor(readonly def: WeaponDef) { this.mag = def.magSize; this.reserve = def.reserve; }
  get interval(): number { return 60000 / this.def.rpm; }
  /** Avança o tempo; completa recargas. Retorna true se uma recarga terminou neste passo. */
  update(now: number, dt: number): boolean {
    this.bloom = Math.max(0, this.bloom - this.def.bloomRecover * dt);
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
    if (this.phase !== 'ready') return 'blocked';
    if (!this.def.auto && !fresh) return 'idle';
    if (now < this.nextShotAt) return 'blocked';
    if (this.mag <= 0) { this.nextShotAt = now + 250; return fresh ? 'empty' : 'blocked'; }
    this.mag--; this.shotsFired++; this.nextShotAt = now + this.interval;
    this.bloom = Math.min(0.08, this.bloom + this.def.bloomPerShot);
    return 'fired';
  }
  canReload(): boolean { return this.phase === 'ready' && this.mag < this.def.magSize && this.reserve > 0; }
  startReload(now: number): boolean {
    if (!this.canReload()) return false;
    this.reloadWasEmpty = this.mag === 0; this.phase = 'reloading';
    this.reloadEndsAt = now + (this.reloadWasEmpty ? this.def.reloadEmptyMs : this.def.reloadMs);
    return true;
  }
  /** 0..1 progresso da recarga (para animação/HUD). */
  reloadProgress(now: number): number {
    if (this.phase !== 'reloading') return 0;
    const total = this.reloadWasEmpty ? this.def.reloadEmptyMs : this.def.reloadMs;
    return Math.min(1, 1 - (this.reloadEndsAt - now) / total);
  }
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
