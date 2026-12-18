/** HUD discreto (GDD §06): GPS com rota (CP02), velocímetro da viatura, objetivo sup. esq., minimapa inf. esq., vida/proteção, munição, retícula dinâmica, painel de desempenho. */
import type { MorroLayout } from '../world/morroGen';
import type { Layout } from '../world/layout';

const $ = <T extends HTMLElement>(root: HTMLElement, sel: string) => root.querySelector(sel) as T;
export class Hud {
  readonly root: HTMLDivElement; private cross: HTMLElement; private hitEl: HTMLElement; private objB: HTMLElement;
  private ammoN: HTMLElement; private ammoR: HTMLElement; private ammoW: HTMLElement; private ammoSt: HTMLElement;
  private perf: HTMLElement; private toastEl: HTMLElement; private click: HTMLElement; private scope: HTMLElement;
  private mini: HTMLCanvasElement; private mctx: CanvasRenderingContext2D; private map: HTMLCanvasElement; private mapScale = 1; private mapX0 = -1; private mapZ0 = -1;
  private objS: HTMLElement; private gps: HTMLElement; private gpsArr: HTMLElement; private gpsN: HTMLElement; private gpsD: HTMLElement;
  private drive: HTMLElement; private kmh: HTMLElement; private gear: HTMLElement; private sir: HTMLElement; private dmg: HTMLElement; private prompt: HTMLElement; private ammo: HTMLElement; private rbar: HTMLElement; private rbarFill: HTMLElement; private carWarn: HTMLElement; private vitalsEl: HTMLElement; private lastHp = 100; private lastAr = 100; private pulseT = 0;
  private route: [number, number][] | null = null; private markers: { x: number; z: number; color: string; r: number }[] = [];
  private cache = new Map<HTMLElement, string>(); private hitT = 0; private toastT = 0; private miniT = 0;
  constructor() {
    const r = document.createElement('div'); r.id = 'hud'; r.className = 'hidden';
    r.innerHTML = `<div id="scope"></div><div id="cross"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="d"></i></div><div id="hit"></div>
      <div id="obj"><div class="h">OBJETIVO · v1.3.0</div><div class="b"></div><div class="s"></div><div id="career"></div></div>
      <div id="gps" class="hidden"><div class="arr">▲</div><div class="n"></div><div class="d"></div></div>
      <div id="drive" class="hidden"><div><span class="kmh">0</span> <span class="u">KM/H</span></div><div class="row"><span class="g">N</span> · <span class="sir">SIRENE OFF</span></div><div class="dmg"><i></i></div></div>
      <div id="prompt" class="hidden"></div>
      <div id="vitals">VIDA <span class="hpn"></span><div class="vbar"><i class="hp" style="width:100%;background:#d8d2c0"></i></div>PROTEÇÃO <span class="arn"></span><div class="vbar"><i class="ar" style="width:100%;background:#4a8fb0"></i></div><div class="util"></div></div>
      <div id="squad"></div><div id="tags"></div><div id="white"></div><div id="hurt"></div><div id="dmgdir"></div>
      <canvas id="mini" width="180" height="180"></canvas>
      <div id="ammo"><div class="st"></div><div><span class="n">0</span> <span class="r">/ 0</span></div><div class="rbar"><i></i></div><div class="w"></div></div><div id="carWarn" class="hidden"></div>
      <div id="perf" class="hidden"></div><div id="toast"></div><div id="clickToPlay" class="hidden">CLIQUE PARA CONTROLAR A CÂMERA</div>`;
    document.body.appendChild(r); this.root = r;
    this.cross = $(r, '#cross'); this.hitEl = $(r, '#hit'); this.objB = $(r, '#obj .b');
    this.ammoN = $(r, '#ammo .n'); this.ammoR = $(r, '#ammo .r'); this.ammoW = $(r, '#ammo .w'); this.ammoSt = $(r, '#ammo .st');
    this.perf = $(r, '#perf'); this.toastEl = $(r, '#toast'); this.click = $(r, '#clickToPlay'); this.scope = $(r, '#scope');
    this.objS = $(r, '#obj .s'); this.gps = $(r, '#gps'); this.gpsArr = $(r, '#gps .arr'); this.gpsN = $(r, '#gps .n'); this.gpsD = $(r, '#gps .d');
    this.drive = $(r, '#drive'); this.kmh = $(r, '#drive .kmh'); this.gear = $(r, '#drive .g'); this.sir = $(r, '#drive .sir'); this.dmg = $(r, '#drive .dmg i'); this.prompt = $(r, '#prompt'); this.ammo = $(r, '#ammo'); this.rbar = $(r, '#ammo .rbar'); this.rbarFill = $(r, '#ammo .rbar i'); this.carWarn = $(r, '#carWarn'); this.vitalsEl = $(r, '#vitals');
    this.mini = $(r, '#mini'); this.mctx = this.mini.getContext('2d')!;
    this.map = document.createElement('canvas');
  }
  private set(el: HTMLElement, text: string): void { if (this.cache.get(el) !== text) { this.cache.set(el, text); el.textContent = text; } }
  private careerEl: HTMLElement | null = null; private careerTxt = '';
  setCareer(t: string): void { if (t === this.careerTxt) return; this.careerTxt = t; (this.careerEl ??= document.getElementById('career'))!.textContent = t; }
  show(v: boolean): void { this.root.classList.toggle('hidden', !v); }
  /** Pré-renderiza o mapa do bairro uma vez (o minimapa só gira/recorta essa imagem). */
  bakeMap(L: Layout, morro: MorroLayout | null = null, ext: { z1: number; sectors: { blocks: { x0: number; z0: number; x1: number; z1: number }[]; buildings: { x0: number; z0: number; x1: number; z1: number }[] }[] } | null = null, east: { rect?: { x1: number }; water?: { x0: number }; sectors: { blocks: { x0: number; z0: number; x1: number; z1: number }[]; buildings: { x0: number; z0: number; x1: number; z1: number }[] }[] } | null = null, west: { rect?: { x0: number }; sectors: { blocks: { x0: number; z0: number; x1: number; z1: number }[]; buildings: { x0: number; z0: number; x1: number; z1: number }[]; fields?: { x0: number; z0: number; x1: number; z1: number; color: number }[]; roads: { x0: number; z0: number; x1: number; z1: number }[] }[] } | null = null): void {
    const B = L.bounds, WW = west?.rect ? -B - west.rect.x0 : 0, S = Math.round(512 * (2 * B + (east?.rect ? east.rect.x1 - B : 0) + WW) / (2 * B)); const z0 = morro ? Math.min(-B, morro.rect.z0 - 12) : -B; this.mapX0 = -B - WW; // v0.7.5: + Jardim Aurora a oeste
    this.mapZ0 = z0; this.mapScale = 512 / (2 * B); // v0.7.3: largura cresce com a Orla do Porto (mesma escala)
    const zEnd = ext ? ext.z1 + 4 : B; this.map.width = S; this.map.height = Math.round((zEnd - z0) * this.mapScale); const c = this.map.getContext('2d')!; const k = this.mapScale;
    const X = (x: number) => (x + B) * k; const Z = (z: number) => (z - z0) * k;
    c.fillStyle = '#2b3236'; c.fillRect(0, 0, S, this.map.height); c.translate(WW * k, 0);
    if (west) for (const sc of west.sectors) { const R = (b: { x0: number; z0: number; x1: number; z1: number }) => c.fillRect(X(b.x0), Z(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k); for (const f of sc.fields ?? []) { c.fillStyle = '#' + f.color.toString(16).padStart(6, '0'); R(f); } c.fillStyle = '#3a4248'; for (const r of sc.roads) R(r); c.fillStyle = '#56606a'; sc.blocks.forEach(R); c.fillStyle = '#8f8576'; sc.buildings.forEach(R); }
    c.save(); c.translate(0, Z(-B));
    c.fillStyle = '#56606a'; for (const b of L.blocks) c.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k);
    for (const b of L.buildings) { c.fillStyle = b.shop >= 0 ? '#a08a5a' : '#8c949a'; c.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k); }
    if (ext) for (const sc of ext.sectors) { c.fillStyle = '#56606a'; for (const b of sc.blocks) c.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k); c.fillStyle = '#868a84'; for (const b of sc.buildings) c.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k); }
    if (east) { if (east.water) { c.fillStyle = '#1d4a5e'; c.fillRect(X(east.water.x0), X(-B - 300), S, (2 * B + 600) * k); } for (const sc of east.sectors) { c.fillStyle = '#56606a'; for (const b of sc.blocks) c.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k); c.fillStyle = '#8a8478'; for (const b of sc.buildings) c.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k); } }
    c.fillStyle = '#5d7d49'; for (const t of L.trees) { c.beginPath(); c.arc(X(t.x), X(t.z), 2.5, 0, 7); c.fill(); }
    c.fillStyle = '#e0a23a'; for (const t of L.targets) c.fillRect(X(t.x) - 1.5, X(t.z) - 1.5, 3, 3);
    const bat = L.buildings.find((b) => b.special === 'batalhao'); if (bat) { c.fillStyle = '#2f6f80'; c.fillRect(X(bat.x0), X(bat.z0), (bat.x1 - bat.x0) * k, (bat.z1 - bat.z0) * k); }
    c.restore();
    if (morro) { // CP05: Morro do Cruzeiro (estrada, largo, becos, casas, casa do dono)
      const R = (r: { x0: number; z0: number; x1: number; z1: number }) => c.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * k, (r.z1 - r.z0) * k);
      c.fillStyle = '#3c4a3a'; R(morro.rect); c.fillStyle = '#6a6458'; for (const t of morro.terraces) R({ x0: morro.favela.x0, x1: morro.favela.x1, z0: t.becoZ0, z1: t.becoZ1 });
      for (const st of morro.stairs) R({ x0: st.x0, x1: st.x1, z0: st.zTop, z1: st.zBot });
      R(morro.largo); c.fillStyle = '#56606a'; const w = morro.roadW / 2; for (const sg of morro.road) R(sg.axis === 'z' ? { x0: sg.c - w, x1: sg.c + w, z0: Math.min(sg.a, sg.b), z1: Math.max(sg.a, sg.b) } : { x0: Math.min(sg.a, sg.b) - w, x1: Math.max(sg.a, sg.b) + w, z0: sg.c - w, z1: sg.c + w });
      for (const h of morro.houses) { c.fillStyle = h.style === 'tijolo' ? '#9a6a4e' : '#a49a88'; R(h); }
      c.fillStyle = '#7a2a2a'; R(morro.compound);
    }
  }
  private tagEls: HTMLElement[] = [];
  /** CP03: vida/proteção, utilitários, painel da equipe, etiquetas no mundo, clarão e dano. */
  tactical(s: { hp: number; armor: number; util: string; squad: string; tags: { x: number; y: number; text: string; cls: string }[]; white: number; hurt: number }): void {
    const r = this.root;
    ($<HTMLElement>(r, '#vitals .hp')).style.width = `${Math.max(0, s.hp)}%`; ($<HTMLElement>(r, '#vitals .ar')).style.width = `${Math.max(0, s.armor)}%`;
    this.set($<HTMLElement>(r, '#vitals .hpn'), String(Math.ceil(s.hp))); this.set($<HTMLElement>(r, '#vitals .arn'), String(Math.ceil(s.armor)));
    ($<HTMLElement>(r, '#vitals .hp')).style.background = s.hp < 30 ? '#ff5a3a' : s.hp < 60 ? '#e8b85a' : '#d8d2c0';
    if (s.hp < this.lastHp - 0.5 || s.armor < this.lastAr - 0.5) { this.pulseT = 0.35; this.vitalsEl.classList.add('pulse'); }
    this.lastHp = s.hp; this.lastAr = s.armor;
    const u = $<HTMLElement>(r, '#vitals .util'); if (this.cache.get(u) !== s.util) { this.cache.set(u, s.util); u.innerHTML = s.util; }
    const sq = $<HTMLElement>(r, '#squad'); if (this.cache.get(sq) !== s.squad) { this.cache.set(sq, s.squad); sq.innerHTML = s.squad; }
    const box = $<HTMLElement>(r, '#tags');
    while (this.tagEls.length < s.tags.length) { const e = document.createElement('div'); e.className = 'tag'; box.appendChild(e); this.tagEls.push(e); }
    this.tagEls.forEach((e, i) => {
      const t = s.tags[i]; if (!t) { e.style.display = 'none'; return; }
      e.style.display = ''; e.style.transform = `translate(${t.x.toFixed(0)}px, ${t.y.toFixed(0)}px) translate(-50%, -100%)`;
      if (e.textContent !== t.text) e.textContent = t.text; if (e.dataset.c !== t.cls) { e.dataset.c = t.cls; e.className = 'tag ' + t.cls; }
    });
    ($<HTMLElement>(r, '#white')).style.opacity = String(Math.min(1, s.white).toFixed(2));
    ($<HTMLElement>(r, '#hurt')).style.opacity = String(Math.min(0.85, s.hurt).toFixed(2));
  }
  /** Extras do CP02: linha secundária do objetivo, GPS, painel da viatura, prompt de interação, rota e marcadores do minimapa. */
  extra(s: { sub: string; gps: { name: string; dist: number; rel: number } | null; drive: { kmh: number; gear: string; siren: boolean; damage: number } | null; prompt: string; route: [number, number][] | null; markers: { x: number; z: number; color: string; r: number }[] }): void {
    this.set(this.objS, s.sub);
    this.gps.classList.toggle('hidden', !s.gps);
    if (s.gps) { this.set(this.gpsN, s.gps.name); this.set(this.gpsD, s.gps.dist >= 1000 ? `${(s.gps.dist / 1000).toFixed(1)} km` : `${Math.round(s.gps.dist)} m`); this.gpsArr.style.transform = `rotate(${(-s.gps.rel * 180 / Math.PI).toFixed(0)}deg)`; }
    this.drive.classList.toggle('hidden', !s.drive); this.ammo.classList.toggle('hidden', !!s.drive);
    if (s.drive) { this.set(this.kmh, String(Math.round(s.drive.kmh))); this.set(this.gear, s.drive.gear); this.set(this.sir, s.drive.siren ? 'SIRENE ON' : 'SIRENE OFF'); this.sir.classList.toggle('on', s.drive.siren); this.dmg.style.width = `${Math.max(0, 100 - s.drive.damage)}%`; }
    this.prompt.classList.toggle('hidden', !s.prompt); if (s.prompt) { if (this.cache.get(this.prompt) !== s.prompt) { this.cache.set(this.prompt, s.prompt); this.prompt.innerHTML = s.prompt; } }
    this.route = s.route; this.markers = s.markers;
  }
  get gpsText(): string { return this.gps.classList.contains('hidden') ? '' : `${this.gpsN.textContent} ${this.gpsD.textContent}`; }
  update(dt: number, s: { objective: string; mag: number; reserve: number; weapon: string; status: string; spreadPx: number; aim: number; x: number; z: number; yaw: number; perf: string | null; locked: boolean; playing: boolean; reload01?: number }): void {
    this.set(this.objB, s.objective); this.set(this.ammoN, String(s.mag)); this.set(this.ammoR, `/ ${s.reserve}`); this.set(this.ammoW, s.weapon.toUpperCase()); this.set(this.ammoSt, s.status);
    this.ammoN.style.color = s.mag === 0 ? '#ff6a4a' : '';
    const rl = s.reload01 ?? 0; this.rbar.classList.toggle('on', rl > 0.01 && rl < 0.999); if (rl > 0) this.rbarFill.style.width = `${Math.round(rl * 100)}%`;
    if (this.pulseT > 0) { this.pulseT -= dt; if (this.pulseT <= 0) this.vitalsEl.classList.remove('pulse'); }
    const g = Math.round(4 + s.spreadPx);
    const ch = this.cross.children as HTMLCollectionOf<HTMLElement>;
    ch[0].style.top = `${-g - 9}px`; ch[1].style.top = `${g}px`; ch[2].style.left = `${-g - 9}px`; ch[3].style.left = `${g}px`;
    this.cross.style.opacity = String(Math.max(0, 1 - s.aim * 1.6));
    this.scope.style.opacity = String(s.aim);
    for (const d of this.dmgArcs) if (d.t > 0) { d.t -= dt; d.el.style.opacity = String(Math.max(0, Math.min(1, d.t)).toFixed(2)); }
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
    c.drawImage(this.map, -(x - this.mapX0) * this.mapScale, -(z - this.mapZ0) * this.mapScale);
    const k = this.mapScale; const P = (wx: number, wz: number): [number, number] => [(wx - x) * k, (wz - z) * k];
    if (this.route && this.route.length > 1) {
      c.lineJoin = 'round'; c.lineCap = 'round';
      for (const [w, col] of [[6, 'rgba(0,0,0,0.55)'], [3.2, '#f0b040']] as const) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); this.route.forEach(([rx, rz], i) => { const [px, py] = P(rx, rz); if (i) c.lineTo(px, py); else c.moveTo(px, py); }); c.stroke(); }
    }
    for (const m of this.markers) { const [px, py] = P(m.x, m.z); c.fillStyle = m.color; c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 1.5; c.beginPath(); c.arc(px, py, m.r, 0, 7); c.fill(); c.stroke(); }
    c.restore();
    c.fillStyle = '#e0a23a'; c.beginPath(); c.moveTo(R, R - 8); c.lineTo(R + 6, R + 6); c.lineTo(R, R + 3); c.lineTo(R - 6, R + 6); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.7)'; c.font = 'bold 11px sans-serif'; c.textAlign = 'center';
    c.fillText('N', R + Math.sin(yaw) * (R - 12), R - Math.cos(yaw) * (R - 12) + 4);
  }
  /** CP09: hitmarker branco (corpo), vermelho/dourado (cabeça) e grande vermelho (neutralização). */
  hitKind = ''; hitCount = { body: 0, head: 0, kill: 0, vehicle: 0 };
  hitmarker(kind: 'body' | 'head' | 'kill' | 'vehicle' = 'body'): void { this.hitEl.classList.remove('head', 'kill', 'vehicle'); if (kind !== 'body') this.hitEl.classList.add(kind); this.hitEl.classList.add('on'); this.hitT = kind === 'body' ? 0.12 : kind === 'vehicle' ? 0.16 : 0.25; this.hitKind = kind; this.hitCount[kind]++; }
  /** v1.3.0: aviso de proximidade de veículo em chamas prestes a explodir. */
  carWarnActive = false;
  setCarWarning(w: { dist: number; timeLeft: number } | null): void {
    this.carWarnActive = !!w; this.carWarn.classList.toggle('hidden', !w);
    if (w) this.set(this.carWarn, `⚠ VEÍCULO EM CHAMAS (${Math.round(w.dist)} m) · AFASTE-SE! ${w.timeLeft.toFixed(1)}s`);
  }
  /** CP09: arco vermelho apontando para quem atirou (ângulo relativo à visão; 0 = à frente). */
  dmgArcs: { el: HTMLElement; t: number; a: number }[] = []; dmgCount = 0; lastDmg = 0;
  damageFrom(angle: number): void {
    const root = document.getElementById('dmgdir'); if (!root) return; let d = this.dmgArcs.find((x) => x.t <= 0);
    if (!d) { if (this.dmgArcs.length >= 4) d = this.dmgArcs[0]; else { const el = document.createElement('i'); root.appendChild(el); d = { el, t: 0, a: 0 }; this.dmgArcs.push(d); } }
    d.t = 1.1; d.a = angle; this.lastDmg = angle; d.el.style.transform = `rotate(${(angle * 180) / Math.PI}deg)`; d.el.style.opacity = '1'; this.dmgCount++;
  }
  get dmgActive(): number { return this.dmgArcs.filter((d) => d.t > 0).length; }
  toast(text: string, secs = 2.5): void { this.toastEl.innerHTML = text; this.toastEl.classList.add('on'); this.toastT = secs; }
}
