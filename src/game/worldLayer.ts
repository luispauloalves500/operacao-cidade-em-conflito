/** CP07 · Mundo dinâmico no jogo: relógio (dia/noite aplicado a céu, luzes, neblina, postes e faróis), índices regionais
 *  (efeitos de ocorrências, pedestres, efetivo do morro, mapa na tela de carreira) e eventos aleatórios de rua. */
import * as THREE from 'three';
import type { Game } from './Game';
import { lighting, advance, clock, restUntilMorning, wrapHour, type Lighting } from '../world/daynight';
import { LampLights } from '../world/nightLights';
import { regionAt, applyOutcome, drift, pedReaction, gangFraction, REGION_IDS, REGION_LABEL, type RegionId, type Outcome } from '../career/regions';
import { pickEvent, pickIndoorEvent, eventInterval, EVENT_LABEL, type EventSub } from '../missions/streetEvents';
import { facadeOf, SHOP_SIGNS, type Incident } from '../world/layout';
import { Rng } from '../util/rng';

const STREETS = ['Rua das Acácias', 'Rua Sete de Setembro', 'Travessa da Paz', 'Rua do Comércio', 'Rua Esperança', 'Rua dos Ipês', 'Avenida Central', 'Rua da Feira'];
const SRGB = THREE.SRGBColorSpace;
type Uni = Record<string, { value: THREE.Color | THREE.Vector3 }>;
export class WorldLayer {
  lamps: LampLights; readonly sunDir = new THREE.Vector3(-0.55, 0.42, 0.62).normalize(); L!: Lighting;
  /** minutos de jogo por segundo real (testes podem acelerar) */ rate = 1; paused = false;
  /** Eventos de rua ligados (o smoke desliga nas seções antigas para manter a rotação determinística). */ events = true;
  eventT = -1; eventsDone = 0; lastEvent: { sub: EventSub; region: RegionId } | null = null; lastDelta: { region: RegionId; crime: number; trust: number; presence: number } | null = null;
  private lastApplied = -99; private hourAcc = 0; private rng = new Rng(707); private backdropMats: { m: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial; base: THREE.Color }[] = [];
  private vmLights: { l: THREE.Light; base: number }[] = []; private fogC = new THREE.Color();
  constructor(private g: Game) {
    this.lamps = new LampLights(1200); this.lamps.add(g.layout.lamps); g.scene.add(this.lamps.group);
    (g.sky.material as THREE.ShaderMaterial).uniforms.sunDir.value = this.sunDir;
    g.backdrop.group.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial; if (m && !(o as THREE.InstancedMesh).isInstancedMesh && m.color) this.backdropMats.push({ m, base: m.color.clone() }); });
    g.vm.scene.traverse((o) => { const l = o as THREE.Light; if (l.isLight) this.vmLights.push({ l, base: l.intensity }); });
    this.apply(true);
  }
  get hour(): number { return this.g.career.c.world.hour; }
  get day(): number { return this.g.career.c.world.day; }
  get clockText(): string { return clock(this.hour); }
  /** Avança o relógio (só jogando). Deriva dos índices por hora de jogo. */
  tick(dt: number): void {
    if (this.paused) return; const w = this.g.career.c.world; const nh = advance(w.hour, dt, this.rate);
    const dh = wrapHour(nh - w.hour); if (nh < w.hour) w.day++; w.hour = nh; this.hourAcc += dh;
    if (this.hourAcc >= 1) { const n = Math.floor(this.hourAcc); this.hourAcc -= n; drift(this.g.career.c.regions, n); }
  }
  setHour(h: number): void { this.g.career.c.world.hour = wrapHour(h); this.apply(true); }
  /** Descanso em casa: dorme até as 7h. Retorna o texto para o aviso. */
  rest(): string { const w = this.g.career.c.world; const r = restUntilMorning(w.hour); const slept = wrapHour(r.hour - w.hour) || 8; w.hour = r.hour; w.day += r.days; drift(this.g.career.c.regions, slept); this.apply(true); return `Dormiu até ${clock(w.hour)} (dia ${w.day})`; }
  /** Aplica a iluminação (recalcula a cada ~15 s de jogo ou quando forçado). */
  apply(force = false): void {
    const g = this.g; const h = this.hour; if (!force && Math.abs(wrapHour(h - this.lastApplied + 12) - 12) < 0.25 / 60 * 15) return; this.lastApplied = h;
    const L = lighting(h); this.L = L;
    this.sunDir.set(...L.sunDir);
    const u = (g.sky.material as THREE.ShaderMaterial).uniforms as unknown as Uni;
    (u.top.value as THREE.Color).setRGB(...L.skyTop, SRGB); (u.mid.value as THREE.Color).setRGB(...L.skyMid, SRGB); (u.horizon.value as THREE.Color).setRGB(...L.skyHorizon, SRGB); (u.sunCol.value as THREE.Color).setRGB(...L.sunGlow, SRGB);
    g.hemi.color.setRGB(...L.hemiSky, SRGB); g.hemi.groundColor.setRGB(...L.hemiGround, SRGB); g.hemi.intensity = L.hemiIntensity;
    g.sun.color.setRGB(...L.sunColor, SRGB); g.sun.intensity = L.sunIntensity;
    const fog = g.scene.fog as THREE.Fog; if (fog) fog.color.copy(this.fogC.setRGB(...L.fog, SRGB));
    g.scene.environmentIntensity = L.env; g.vm.scene.environmentIntensity = L.env;
    for (const b of this.backdropMats) b.m.color.copy(b.base).multiplyScalar(L.backdrop);
    const vk = 0.35 + 0.65 * Math.min(1, L.hemiIntensity / 0.85); for (const v of this.vmLights) v.l.intensity = v.base * vk;
    g.district.setNight(L.lamps); g.interiors?.setNight(L.lamps); // v0.7.2: janelas acesas e luz dos interiores
    this.lamps.setLevel(L.lamps); g.trafficView.setHeadlights(L.headlights); g.viatura.beams.visible = L.headlights;
    g.forceShadowUpdate();
  }
  /** Área de um ponto e seus índices. */
  regionAt(x: number, z: number): RegionId { return regionAt(x, z, this.g.layout.bounds); }
  idx(x: number, z: number) { return this.g.career.c.regions[this.regionAt(x, z)]; }
  /** Raio de fuga dos pedestres ao ouvir tiros (confiança baixa = mais medo). */
  alarmRadius(x: number, z: number, r: number): number { return r * pedReaction(this.idx(x, z)).alarmMul; }
  /** Resultado de uma ocorrência/evento → índices da área. */
  onOutcome(x: number, z: number, o: Outcome): void {
    const id = this.regionAt(x, z); const d = applyOutcome(this.g.career.c.regions, id, o); this.lastDelta = { region: id, ...d };
  }
  /** Efetivo do morro (fração) pelo índice de crime de lá. */
  gangFrac(): number { return gangFraction(this.g.career.c.regions.morro); }
  // ---------- eventos de rua ----------
  /** Patrulha após um relatório: chance de presenciar um evento antes do próximo chamado do rádio. */
  onPatrol(delay: number): void {
    if (!this.events) { this.eventT = -1; return; } const p = this.g.player.pos; const r = this.idx(p.x, p.z);
    const chance = Math.min(0.85, 0.35 + r.crime / 250 + (this.L.night ? 0.12 : 0)); this.eventT = this.rng.next() < chance ? Math.max(1.5, delay * 0.45) : -1;
  }
  /** Patrulha longa sem chamado: intervalo base por área/hora. */
  nextInterval(): number { const p = this.g.player.pos; return eventInterval(this.hour, this.idx(p.x, p.z)); }
  /** Escolhe tipo (pesos por índices e hora) e local (fachada a 30–100 m do jogador). */
  planEvent(force?: EventSub): { sub: EventSub; site: Incident; region: RegionId } | null {
    const g = this.g, p = g.mode === 'car' ? { x: g.vehicle.x, z: g.vehicle.z } : g.player.pos; const B = g.layout.bounds;
    const busy = [g.layout.incident, g.layout.stop, g.layout.galpao, g.layout.residencia].filter(Boolean) as { x: number; z: number }[];
    const cands = this.siteBuildings().map((b) => facadeOf(b, b.shop >= 0 ? SHOP_SIGNS[b.shop] : STREETS[(Math.abs(Math.round(b.x0 * 7 + b.z0 * 13))) % STREETS.length]))
      .filter((f) => (f.w ?? 0) >= 5 && ((Math.abs(f.x) < B - 6 && Math.abs(f.z) < B - 6) || (g.porto?.inZone(f.x, f.z, -6) ?? false) || (g.aurora?.inZone(f.x, f.z, -6) ?? false)) && !busy.some((q) => Math.hypot(q.x - f.x, q.z - f.z) < 25))
      .map((f) => ({ f, d: Math.hypot(f.x - p.x, f.z - p.z) })).filter((q) => q.d > 30 && q.d < 100);
    // v0.7.2: às vezes o evento acontece DENTRO de um interior visitável (roubo na loja, briga no bar, perturbação no prédio)
    const indoor = (g.interiors?.plans ?? []).map((q, i) => ({ i, d: Math.hypot((q.door.x0 + q.door.x1) / 2 - p.x, (q.door.z0 + q.door.z1) / 2 - p.z) })).filter((q) => q.d > 30 && q.d < 110);
    if (indoor.length && (force === 'roubo' || (!force && this.rng.next() < 0.3))) {
      const q = indoor[this.rng.int(0, indoor.length - 1)]; const site = this.interiorSite(q.i); const region = this.regionAt(site.x, site.z);
      const k = g.interiors.plans[q.i].kind; const shop = k !== 'predio' && k !== 'deposito' && k !== 'oficina'; // v0.7.3: barbearia e lanchonete também têm roubo
      return { sub: force ?? pickIndoorEvent(this.rng, this.hour, g.career.c.regions[region], shop), site, region };
    }
    if (!cands.length) return null;
    const site = cands[this.rng.int(0, cands.length - 1)].f; const region = this.regionAt(site.x, site.z);
    const sub = force ?? pickEvent(this.rng, this.hour, g.career.c.regions[region]);
    return { sub, site, region };
  }
  /** v0.7.2: local de evento dentro do interior i (fachada + pontos livres lá dentro, no referencial da ocorrência). */
  interiorSite(i: number): Incident {
    const pl = this.g.interiors.plans[i]; const f = facadeOf(pl.b, pl.name);
    const loc = (q: { x: number; z: number }): [number, number] => { const dx = q.x - f.x, dz = q.z - f.z; return [dx * f.nx + dz * f.nz, -dx * f.nz + dz * f.nx]; };
    return { ...f, inside: [loc(pl.spots.robber), loc(pl.kind === 'predio' ? pl.spots.deep : pl.spots.clerk)] }; // v0.7.3: a vítima do roubo é o(a) atendente
  }
  /** Prédios que podem ter evento de rua (v0.7.3: inclui os da Orla do Porto). */
  private siteBuildings() { return [...this.g.layout.buildings.filter((b) => !b.special), ...(this.g.porto?.exp.sectors.flatMap((s) => s.buildings) ?? []), ...(this.g.aurora?.exp.sectors.flatMap((s) => s.buildings) ?? [])]; } // v0.7.5: + Jardim Aurora
  // ---------- tela: mapa regional ----------
  mapHtml(): string {
    const c = this.g.career.c, B = this.g.layout.bounds; const S = 150 / (B * 2 + 260); // viewBox em metros
    const rect = (id: RegionId): [number, number, number, number] => id === 'centro' ? [-B, -B, 0, 0] : id === 'vila_nova' ? [0, -B, B, 0] : id === 'jardim' ? [-B, 0, 0, B] : id === 'porto' ? [0, 0, B, B] : id === 'industrial' ? [-B, B, B, B + 256] : id === 'aurora' ? [this.g.aurora?.exp.rect?.x0 ?? -B - 240, this.g.aurora?.exp.z0 ?? -B, -B, this.g.aurora?.exp.z1 ?? 76] : [-60, -B - 130, 110, -B];
    const col = (cr: number) => `hsl(${Math.round(120 - cr * 1.2)},70%,${38 + (100 - cr) * 0.1}%)`;
    let cells = REGION_IDS.map((id) => { const [x0, z0, x1, z1] = rect(id); const r = c.regions[id]; return `<rect x="${x0}" y="${z0}" width="${x1 - x0}" height="${z1 - z0}" fill="${col(r.crime)}" fill-opacity="0.75" stroke="#0b0f14" stroke-width="3"/><text x="${(x0 + x1) / 2}" y="${(z0 + z1) / 2}" font-size="15" text-anchor="middle" fill="#fff" font-weight="700">${REGION_LABEL[id].split(' (')[0]}</text><text x="${(x0 + x1) / 2}" y="${(z0 + z1) / 2 + 17}" font-size="12" text-anchor="middle" fill="#fff">C${Math.round(r.crime)} · F${Math.round(r.trust)} · P${Math.round(r.presence)}</text>`; }).join('');
    const p = this.g.player.pos; void S;
    { const r = c.regions.porto; cells += (`<rect x="${B}" y="${-B}" width="160" height="${2 * B}" fill="${col(r.crime)}" fill-opacity="0.6" stroke="#0b0f14" stroke-width="3"/><rect x="${B + 160}" y="${-B}" width="40" height="${2 * B}" fill="#1d4a5e"/><text x="${B + 80}" y="0" font-size="15" text-anchor="middle" fill="#fff" font-weight="700">Orla</text>`); } // v0.7.3
    const rows = REGION_IDS.map((id) => { const r = c.regions[id]; const bar = (v: number, cl: string) => `<i class="rb" style="width:${Math.round(v)}%;background:${cl}"></i>`; return `<tr><td>${REGION_LABEL[id]}</td><td>${bar(r.crime, '#e0573a')}${Math.round(r.crime)}</td><td>${bar(r.trust, '#4fb36a')}${Math.round(r.trust)}</td><td>${bar(r.presence, '#4a8fe0')}${Math.round(r.presence)}</td></tr>`; }).join('');
    return `<div class="regions"><svg viewBox="${-B - 255} ${-B - 140} ${B * 2 + 465} ${B * 2 + 410}" width="300"><rect x="${-B - 255}" y="${-B - 140}" width="${B * 2 + 465}" height="${B * 2 + 410}" fill="#11161c"/>${cells}<circle cx="${p.x}" cy="${p.z}" r="7" fill="#ffd34a" stroke="#000" stroke-width="2"/></svg>
      <div><b>Índices regionais</b> · ${clock(this.hour)} · dia ${c.world.day}<table class="reg"><tr><th>Área</th><th>Crime</th><th>Confiança</th><th>Presença</th></tr>${rows}</table>
      <small>Boas notas e prisões reduzem o crime e aumentam a confiança; civis feridos e força injustificada derrubam a confiança. Crime alto = mais chamados e eventos de rua; confiança baixa = pedestres fogem antes; crime do morro define o efetivo de bandidos.${this.lastDelta ? `<br>Último efeito: ${REGION_LABEL[this.lastDelta.region]} crime ${this.lastDelta.crime >= 0 ? '+' : ''}${this.lastDelta.crime.toFixed(1)} · confiança ${this.lastDelta.trust >= 0 ? '+' : ''}${this.lastDelta.trust.toFixed(1)}` : ''}</small></div></div>`;
  }
  eventLabel(sub: EventSub): string { return EVENT_LABEL[sub]; }
}
