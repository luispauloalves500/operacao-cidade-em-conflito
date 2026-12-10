/** HUD discreto (GDD §06): objetivo sup. esq., minimapa inf. esq., vida/proteção, munição, retícula dinâmica, painel de desempenho. */
import type { Layout } from '../world/layout';

const $ = <T extends HTMLElement>(root: HTMLElement, sel: string) => root.querySelector(sel) as T;
export class Hud {
  readonly root: HTMLDivElement; private cross: HTMLElement; private hitEl: HTMLElement; private objB: HTMLElement;
  private ammoN: HTMLElement; private ammoR: HTMLElement; private ammoW: HTMLElement; private ammoSt: HTMLElement;
  private perf: HTMLElement; private toastEl: HTMLElement; private click: HTMLElement; private scope: HTMLElement;
  private mini: HTMLCanvasElement; private mctx: CanvasRenderingContext2D; private map: HTMLCanvasElement; private mapScale = 1; private mapB = 1;
  private cache = new Map<HTMLElement, string>(); private hitT = 0; private toastT = 0; private miniT = 0;
  constructor() {
    const r = document.createElement('div'); r.id = 'hud'; r.className = 'hidden';
    r.innerHTML = `<div id="scope"></div><div id="cross"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="d"></i></div><div id="hit"></div>
      <div id="obj"><div class="h">OBJETIVO · CP01</div><div class="b"></div></div>
      <div id="vitals">VIDA<div class="vbar"><i style="width:100%;background:#d8d2c0"></i></div>PROTEÇÃO<div class="vbar"><i style="width:100%;background:#4a8fb0"></i></div></div>
      <canvas id="mini" width="180" height="180"></canvas>
      <div id="ammo"><div class="st"></div><div><span class="n">0</span> <span class="r">/ 0</span></div><div class="w"></div></div>
      <div id="perf" class="hidden"></div><div id="toast"></div><div id="clickToPlay" class="hidden">CLIQUE PARA CONTROLAR A CÂMERA</div>`;
    document.body.appendChild(r); this.root = r;
    this.cross = $(r, '#cross'); this.hitEl = $(r, '#hit'); this.objB = $(r, '#obj .b');
    this.ammoN = $(r, '#ammo .n'); this.ammoR = $(r, '#ammo .r'); this.ammoW = $(r, '#ammo .w'); this.ammoSt = $(r, '#ammo .st');
    this.perf = $(r, '#perf'); this.toastEl = $(r, '#toast'); this.click = $(r, '#clickToPlay'); this.scope = $(r, '#scope');
    this.mini = $(r, '#mini'); this.mctx = this.mini.getContext('2d')!;
    this.map = document.createElement('canvas');
  }
  private set(el: HTMLElement, text: string): void { if (this.cache.get(el) !== text) { this.cache.set(el, text); el.textContent = text; } }
  show(v: boolean): void { this.root.classList.toggle('hidden', !v); }
  /** Pré-renderiza o mapa do bairro uma vez (o minimapa só gira/recorta essa imagem). */
  bakeMap(L: Layout): void {
    const B = L.bounds, S = 512; this.mapB = B; this.mapScale = S / (2 * B);
    this.map.width = this.map.height = S; const c = this.map.getContext('2d')!; const k = this.mapScale;
    const X = (x: number) => (x + B) * k;
    c.fillStyle = '#2b3236'; c.fillRect(0, 0, S, S);
    c.fillStyle = '#56606a'; for (const b of L.blocks) c.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k);
    for (const b of L.buildings) { c.fillStyle = b.shop >= 0 ? '#a08a5a' : '#8c949a'; c.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k); }
    c.fillStyle = '#5d7d49'; for (const t of L.trees) { c.beginPath(); c.arc(X(t.x), X(t.z), 2.5, 0, 7); c.fill(); }
    c.fillStyle = '#e0a23a'; for (const t of L.targets) c.fillRect(X(t.x) - 1.5, X(t.z) - 1.5, 3, 3);
  }
  update(dt: number, s: { objective: string; mag: number; reserve: number; weapon: string; status: string; spreadPx: number; aim: number; x: number; z: number; yaw: number; perf: string | null; locked: boolean; playing: boolean }): void {
    this.set(this.objB, s.objective); this.set(this.ammoN, String(s.mag)); this.set(this.ammoR, `/ ${s.reserve}`); this.set(this.ammoW, s.weapon.toUpperCase()); this.set(this.ammoSt, s.status);
    this.ammoN.style.color = s.mag === 0 ? '#ff6a4a' : '';
    const g = Math.round(4 + s.spreadPx);
    const ch = this.cross.children as HTMLCollectionOf<HTMLElement>;
    ch[0].style.top = `${-g - 9}px`; ch[1].style.top = `${g}px`; ch[2].style.left = `${-g - 9}px`; ch[3].style.left = `${g}px`;
    this.cross.style.opacity = String(Math.max(0, 1 - s.aim * 1.6));
    this.scope.style.opacity = String(s.aim);
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) this.hitEl.classList.remove('on'); }
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toastEl.classList.remove('on'); }
    this.perf.classList.toggle('hidden', !s.perf); if (s.perf) this.set(this.perf, s.perf);
    this.click.classList.toggle('hidden', s.locked || !s.playing);
    this.miniT -= dt; if (this.miniT <= 0) { this.miniT = 1 / 15; this.drawMini(s.x, s.z, s.yaw); }
  }
  private drawMini(x: number, z: number, yaw: number): void {
    const c = this.mctx, R = 90;
    c.clearRect(0, 0, 180, 180); c.save(); c.beginPath(); c.arc(R, R, R - 2, 0, 7); c.clip();
    c.translate(R, R); c.rotate(yaw);
    c.drawImage(this.map, -(x + this.mapB) * this.mapScale, -(z + this.mapB) * this.mapScale);
    c.restore();
    c.fillStyle = '#e0a23a'; c.beginPath(); c.moveTo(R, R - 8); c.lineTo(R + 6, R + 6); c.lineTo(R, R + 3); c.lineTo(R - 6, R + 6); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.7)'; c.font = 'bold 11px sans-serif'; c.textAlign = 'center';
    c.fillText('N', R + Math.sin(yaw) * (R - 12), R - Math.cos(yaw) * (R - 12) + 4);
  }
  hitmarker(): void { this.hitEl.classList.add('on'); this.hitT = 0.12; }
  toast(text: string, secs = 2.5): void { this.toastEl.innerHTML = text; this.toastEl.classList.add('on'); this.toastT = secs; }
}
