/** Modelo de saúde simplificado (GDD §04): 100 HP, proteção 0–100 que absorve parte do dano, capacete reduz dano na cabeça. Puro. */
export class Vitals {
  hp: number; armor: number;
  constructor(public maxHp = 100, armor = 0, public helmet = false) { this.hp = maxHp; this.armor = armor; }
  get alive(): boolean { return this.hp > 0; }
  /** Aplica dano; a proteção absorve 60% enquanto durar (e se desgasta). Retorna o dano efetivo em HP. */
  damage(amount: number, head = false): number {
    if (!this.alive || amount <= 0) return 0;
    let a = amount * (head ? (this.helmet ? 1.2 : 2) : 1);
    if (!head && this.armor > 0) { const absorb = Math.min(this.armor, a * 0.6); this.armor -= absorb * 0.8; a -= absorb; }
    const before = this.hp; this.hp = Math.max(0, this.hp - a); return before - this.hp;
  }
  heal(n: number): number { if (!this.alive) return 0; const b = this.hp; this.hp = Math.min(this.maxHp, this.hp + n); return this.hp - b; }
  revive(hp = 40): void { this.hp = Math.max(1, Math.min(this.maxHp, hp)); }
}
