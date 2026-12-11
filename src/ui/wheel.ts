/** Roda de ordens da equipe (CP04): segure Tab (teclado) ou LB (controle), escolha com o mouse ou o analógico direito
 *  e solte para dar a ordem. Os atalhos diretos (Z/X/B) continuam valendo. */
export type WheelId = 'follow' | 'hold' | 'stack' | 'cover' | 'arrest' | 'flash' | 'regroup';
export const WHEEL_ITEMS: { id: WheelId; label: string; icon: string }[] = [
  { id: 'follow', label: 'Seguir', icon: '➜' }, { id: 'hold', label: 'Aguardar', icon: '■' }, { id: 'stack', label: 'Empilhar / Entrar', icon: '⇶' },
  { id: 'cover', label: 'Me cubram', icon: '⛨' }, { id: 'arrest', label: 'Prender rendidos', icon: '⛓' }, { id: 'flash', label: 'Granada de luz', icon: '✷' },
  { id: 'regroup', label: 'Reagrupar', icon: '◎' },
];
/** Setor para um vetor (x à direita, y para cima). Setor 0 no topo, sentido horário. -1 dentro da zona morta. */
export function wheelSector(x: number, y: number, n: number, dead = 0.35): number {
  if (Math.hypot(x, y) < dead) return -1;
  let a = Math.atan2(x, y); if (a < 0) a += Math.PI * 2; const w = (Math.PI * 2) / n;
  return Math.floor((a + w / 2) / w) % n;
}
export class OrderWheel {
  readonly el: HTMLDivElement; open = false; vx = 0; vy = 0; sel = -1; private items: HTMLDivElement[] = [];
  constructor(parent: HTMLElement) {
    this.el = document.createElement('div'); this.el.id = 'wheel';
    const n = WHEEL_ITEMS.length;
    WHEEL_ITEMS.forEach((it, i) => {
      const d = document.createElement('div'); d.className = 'wi'; const a = (i / n) * Math.PI * 2;
      d.style.left = `${Math.sin(a) * 125}px`; d.style.top = `${-Math.cos(a) * 125}px`; d.innerHTML = `<b>${it.icon}</b><span>${it.label}</span>`;
      this.el.appendChild(d); this.items.push(d);
    });
    const c = document.createElement('div'); c.className = 'wc'; c.innerHTML = 'ORDENS<br><small>solte para confirmar</small>'; this.el.appendChild(c);
    parent.appendChild(this.el);
  }
  show(): void { this.open = true; this.vx = this.vy = 0; this.sel = -1; this.el.classList.add('on'); this.paint(); }
  /** Fecha e devolve a ordem escolhida (ou null). */
  hide(): WheelId | null { const id = this.open && this.sel >= 0 ? WHEEL_ITEMS[this.sel].id : null; this.open = false; this.el.classList.remove('on'); return id; }
  cancel(): void { this.open = false; this.el.classList.remove('on'); }
  feedMouse(dx: number, dy: number): void {
    if (!dx && !dy) return; this.vx += dx / 90; this.vy -= dy / 90; const m = Math.hypot(this.vx, this.vy); if (m > 1) { this.vx /= m; this.vy /= m; }
    this.sel = wheelSector(this.vx, this.vy, WHEEL_ITEMS.length); this.paint();
  }
  feedStick(x: number, y: number): void { if (Math.hypot(x, y) < 0.45) return; this.vx = x; this.vy = -y; this.sel = wheelSector(this.vx, this.vy, WHEEL_ITEMS.length); this.paint(); }
  private paint(): void { this.items.forEach((d, i) => d.classList.toggle('sel', i === this.sel)); }
}
