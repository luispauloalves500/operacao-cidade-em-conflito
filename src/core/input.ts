/** Entrada unificada: teclado/mouse (pointer lock) + gamepad (mapeamento padrão), com zona morta. */
export type Action = 'forward' | 'back' | 'left' | 'right' | 'jump' | 'crouch' | 'sprint' | 'fire' | 'aim' | 'reload' | 'switch' | 'interact' | 'pause' | 'perf'
  | 'menuUp' | 'menuDown' | 'menuLeft' | 'menuRight' | 'confirm' | 'cancel' | 'siren' | 'horn' | 'camera' | 'recover' | 'handbrake'
  | 'yell' | 'orderFollow' | 'orderHold' | 'orderStack' | 'grenade' | 'medkit' | 'wheel' | 'seat' | 'backup' | 'photo';
const KEYS: Record<Action, string[]> = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  jump: ['Space'], crouch: ['KeyC', 'ControlLeft'], sprint: ['ShiftLeft', 'ShiftRight'], fire: [], aim: [], reload: ['KeyR'],
  switch: ['KeyQ', 'Digit1', 'Digit2', 'Digit3'], interact: ['KeyE'], pause: ['Escape'], perf: ['F3'],
  menuUp: ['ArrowUp', 'KeyW'], menuDown: ['ArrowDown', 'KeyS'], menuLeft: ['ArrowLeft', 'KeyA'], menuRight: ['ArrowRight', 'KeyD'],
  confirm: ['Enter', 'Space'], cancel: ['Escape', 'Backspace'],
  // viatura
  siren: ['KeyF'], horn: ['KeyH'], camera: ['KeyV', 'KeyC'], recover: ['KeyR'], handbrake: ['Space'],
  // CP03: equipe e ocorrência (a pé)
  yell: ['KeyF'], orderFollow: ['KeyZ'], orderHold: ['KeyX'], orderStack: ['KeyB'], grenade: ['KeyG'], medkit: ['KeyH'], wheel: ['Tab'],
  // CP05: blindado — trocar entre motorista e atirador da escotilha
  seat: ['KeyT'],
  // v1.1.0: reforço policial aliado e Modo Foto
  backup: ['KeyK'], photo: ['KeyP'],
};
// Gamepad padrão: 0=A 1=B 2=X 3=Y 4=LB 5=RB 6=LT 7=RT 9=Start 10=L3 11=R3 12-15=D-pad
const PAD: Record<Action, number[]> = {
  forward: [], back: [], left: [], right: [], jump: [0], crouch: [1], sprint: [10], fire: [7], aim: [6], reload: [2], switch: [3],
  interact: [2], pause: [9], perf: [8], menuUp: [12], menuDown: [13], menuLeft: [14], menuRight: [15], confirm: [0], cancel: [1, 9],
  siren: [3], horn: [10], camera: [1], recover: [13], handbrake: [0],
  yell: [12], orderFollow: [14], orderHold: [15], orderStack: [13], grenade: [5], medkit: [11], wheel: [4], seat: [12], backup: [], photo: [],
};
const MOUSE: Partial<Record<Action, number>> = { fire: 0, aim: 2 };

/** Zona morta radial com reescala (sem "degrau" na borda). */
export function radialDeadzone(x: number, y: number, dz = 0.15): [number, number] {
  const m = Math.hypot(x, y);
  if (m < dz) return [0, 0];
  const s = Math.min(1, (m - dz) / (1 - dz)) / m;
  return [x * s, y * s];
}

export class Input {
  readonly down = new Set<string>(); private pressedKeys = new Set<string>();
  private mouseDown = new Set<number>(); private mousePressed = new Set<number>();
  private padDown = new Set<number>(); private padPrev = new Set<number>();
  private stickNav = { y: 0, x: 0 }; private stickPrevNav = { y: 0, x: 0 };
  mouseDX = 0; mouseDY = 0; wheel = 0;
  padMove: [number, number] = [0, 0]; padLook: [number, number] = [0, 0];
  padConnected = false; lastDevice: 'kb' | 'pad' = 'kb'; private padVals: number[] = [];
  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'F3' || e.code === 'Space') e.preventDefault();
      if (!this.down.has(e.code)) this.pressedKeys.add(e.code); this.down.add(e.code); this.lastDevice = 'kb';
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    target.addEventListener('blur', () => { this.down.clear(); this.mouseDown.clear(); });
    target.addEventListener('mousedown', (e) => { this.mouseDown.add(e.button); this.mousePressed.add(e.button); this.lastDevice = 'kb'; });
    target.addEventListener('mouseup', (e) => this.mouseDown.delete(e.button));
    target.addEventListener('mousemove', (e) => { if (document.pointerLockElement) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; } });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    target.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
  }
  /** Chamar no início do frame. */
  poll(): void {
    this.padPrev = new Set(this.padDown); this.padDown.clear();
    this.stickPrevNav = { ...this.stickNav };
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = Array.from(pads).find((g) => g && g.connected) || null;
    this.padConnected = !!p;
    if (!p) { this.padVals = []; this.padMove = [0, 0]; this.padLook = [0, 0]; this.stickNav = { x: 0, y: 0 }; return; }
    this.padVals = p.buttons.map((b) => b.value || (b.pressed ? 1 : 0));
    p.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) this.padDown.add(i); });
    this.padMove = radialDeadzone(p.axes[0] || 0, p.axes[1] || 0, 0.18);
    this.padLook = radialDeadzone(p.axes[2] || 0, p.axes[3] || 0, 0.15);
    this.stickNav = { x: Math.abs(this.padMove[0]) > 0.6 ? Math.sign(this.padMove[0]) : 0, y: Math.abs(this.padMove[1]) > 0.6 ? Math.sign(this.padMove[1]) : 0 };
    if (this.padDown.size || this.padMove[0] || this.padMove[1] || this.padLook[0] || this.padLook[1]) this.lastDevice = 'pad';
  }
  /** Chamar no fim do frame. */
  endFrame(): void { this.pressedKeys.clear(); this.mousePressed.clear(); this.mouseDX = 0; this.mouseDY = 0; this.wheel = 0; }
  held(a: Action): boolean {
    if (KEYS[a].some((k) => this.down.has(k))) return true;
    const m = MOUSE[a]; if (m !== undefined && this.mouseDown.has(m)) return true;
    return PAD[a].some((b) => this.padDown.has(b));
  }
  pressed(a: Action): boolean {
    if (KEYS[a].some((k) => this.pressedKeys.has(k))) return true;
    const m = MOUSE[a]; if (m !== undefined && this.mousePressed.has(m)) return true;
    if (PAD[a].some((b) => this.padDown.has(b) && !this.padPrev.has(b))) return true;
    if (a === 'menuUp') return this.stickNav.y < 0 && this.stickPrevNav.y >= 0;
    if (a === 'menuDown') return this.stickNav.y > 0 && this.stickPrevNav.y <= 0;
    if (a === 'menuLeft') return this.stickNav.x < 0 && this.stickPrevNav.x >= 0;
    if (a === 'menuRight') return this.stickNav.x > 0 && this.stickPrevNav.x <= 0;
    return false;
  }
  keyPressed(code: string): boolean { return this.pressedKeys.has(code); }
  /** Valor analógico de um botão do gamepad (gatilhos 6/7). */
  padValue(i: number): number { return this.padVals[i] ?? 0; }
  /** Eixo de movimento combinado (x = direita, y = frente). */
  move(): [number, number] {
    let x = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    let y = (this.held('forward') ? 1 : 0) - (this.held('back') ? 1 : 0);
    if (x && y) { x *= Math.SQRT1_2; y *= Math.SQRT1_2; }
    if (!x && !y) { x = this.padMove[0]; y = -this.padMove[1]; }
    return [x, y];
  }
  /** Simulação para testes automatizados. */
  simKey(code: string, isDown: boolean): void { if (isDown) { if (!this.down.has(code)) this.pressedKeys.add(code); this.down.add(code); } else this.down.delete(code); }
  simMouse(button: number, isDown: boolean): void { if (isDown) { this.mouseDown.add(button); this.mousePressed.add(button); } else this.mouseDown.delete(button); }
}
