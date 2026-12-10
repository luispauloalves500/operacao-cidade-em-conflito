/** Navegação de menus por teclado/gamepad (puro: recebe ações, devolve efeitos). */
export interface NavItem { id: string; disabled?: boolean; confirm?: () => void; left?: () => void; right?: () => void; }
export interface NavInput { pressed(a: 'menuUp' | 'menuDown' | 'menuLeft' | 'menuRight' | 'confirm' | 'cancel'): boolean; }
export class MenuNav {
  items: NavItem[] = []; index = 0; onBack: (() => void) | null = null;
  onFocus: ((item: NavItem, index: number) => void) | null = null;
  set(items: NavItem[], onBack: (() => void) | null = null, start = 0): void {
    this.items = items; this.onBack = onBack; this.index = 0;
    this.focus(Math.max(0, Math.min(items.length - 1, start)), 1);
  }
  get current(): NavItem | undefined { return this.items[this.index]; }
  move(dir: 1 | -1): void { this.focus(this.index + dir, dir); }
  private focus(i: number, dir: number): void {
    const n = this.items.length; if (!n) return;
    for (let k = 0; k < n; k++) {
      const j = (((i + k * dir) % n) + n) % n;
      if (!this.items[j].disabled) { this.index = j; this.onFocus?.(this.items[j], j); return; }
    }
  }
  focusId(id: string): void { const i = this.items.findIndex((it) => it.id === id); if (i >= 0) this.focus(i, 1); }
  /** Processa um frame de entrada. Retorna true se algo aconteceu. */
  handle(inp: NavInput): boolean {
    if (!this.items.length) return false;
    if (inp.pressed('menuUp')) { this.move(-1); return true; }
    if (inp.pressed('menuDown')) { this.move(1); return true; }
    const it = this.current!;
    if (inp.pressed('menuLeft') && it.left) { it.left(); return true; }
    if (inp.pressed('menuRight') && it.right) { it.right(); return true; }
    if (inp.pressed('confirm')) { (it.confirm ?? it.right)?.(); return true; }
    if (inp.pressed('cancel') && this.onBack) { this.onBack(); return true; }
    return false;
  }
}
