/** CP09 — Confrontos armados: "Confronto aberto" (ação rápida em 1 clique, ondas de reforços) e confrontos
 *  na rotação de patrulha — Orla do Porto (cais), Setor Industrial (Depósito/Oficina, CQB) e Jardim Aurora (praça/quadra). */
import type { Game } from './Game';
import type { Row } from '../ui/menu';
import { ScriptedOcc, type SuspectSpec } from '../campaign/scripted';
import { facadeOf, SIDEWALK_H, type Incident } from '../world/layout';
import { makeActor } from '../ai/tactical';
import { makeSuspect, type Suspect } from '../ai/suspects';
import { intensityParams } from '../combat/gunplay';
import { Rng } from '../util/rng';
import { ReinforcementCar, arrivalFor, exitPoints, roadRoute, nearestSeg, type Pt } from './reinforce';
import type { CarType } from '../vehicles/carModels';

export type FFSite = 'orla' | 'industrial' | 'aurora';
export const FF_SITES: FFSite[] = ['orla', 'industrial', 'aurora'];
export const FF_NAME: Record<FFSite, string> = { orla: 'Confronto na Orla do Porto', industrial: 'Invasão no Setor Industrial', aurora: 'Cerco no Jardim Aurora' };
/** Onda n (1..): quantos atiradores e de onde vêm (o = metros para fora da fachada, t = ao longo). Puro. */
export function waveSpec(site: FFSite, n: number, mul = 1): SuspectSpec[] {
  const r = new Rng(97 + n * 13 + site.length * 7); const count = Math.min(7, Math.round((site === 'industrial' ? 3 : 4) + (n - 1) * mul));
  const out: SuspectSpec[] = [];
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1; const o = site === 'industrial' && i < 2 && n === 1 ? -3 - i * 2 : 3 + r.range(0, 8) + (n - 1) * 3; const t = side * (2 + r.range(0, 9));
    out.push({ name: `${n === 1 ? 'Atirador' : 'Reforço'} ${n}.${i + 1}`, at: { o, t }, armed: true, aggr: Math.min(0.97, 0.78 + r.range(0, 0.18)), escapeR: 120, holdCuff: false });
  }
  return out;
}

export class FirefightLayer {
  active = false; quick = false; site: FFSite = 'orla'; wave = 0; waves = 3; o: ScriptedOcc | null = null; private attempt = 0;
  stats = { started: 0, waves: 0, completed: 0, patrol: 0, cars: 0, disembarked: 0, cleaned: 0, routed: 0 }; lastRoute: { pts: Pt[]; stop: Pt; turned: boolean } | null = null;
  /** CP10: carro de reforço em cena (chegando ou estacionado como cobertura) e onda que ele traz */
  car: ReinforcementCar | null = null; carWave = 0;
  constructor(private g: Game) {}
  /** Fachada do confronto: cais da Orla (prédio mais perto da água), Depósito/Oficina do Setor Industrial, prédio da praça do Jardim Aurora. */
  siteFor(k: FFSite, alt = 0): Incident {
    const g = this.g;
    if (k === 'industrial') { const it = g.sectors?.exp.interiors ?? []; const q = it.find((x) => x.kind === (alt % 2 ? 'oficina' : 'deposito')) ?? it[0]; if (q) { const i = g.interiors.plans.findIndex((p) => p.b === q.b || p.name === q.name); return i >= 0 ? g.world.interiorSite(i) : facadeOf(q.b, q.name); } }
    if (k === 'orla') { const bs = g.porto?.exp.sectors.flatMap((s) => s.buildings) ?? []; let best = bs[0]; for (const b of bs) if (b.x1 > (best?.x1 ?? -1e9) && Math.abs((b.z0 + b.z1) / 2) < 60) best = b; if (best) return facadeOf(best, 'CAIS DO PORTO'); }
    if (k === 'aurora') { const bs = g.aurora?.exp.sectors.flatMap((s) => s.buildings) ?? []; let best = bs[0], bd = 1e9; for (const b of bs) { const d = Math.hypot((b.x0 + b.x1) / 2 + 328, (b.z0 + b.z1) / 2 - 11); if (d < bd && d > 8) { bd = d; best = b; } } if (best) return facadeOf(best, 'PRAÇA DA CAIXA D\'ÁGUA'); }
    return { ...g.layout.incident };
  }
  rows(): Row[] { return [{ id: 'confronto', label: 'Confronto aberto — tiroteio rápido (ondas de reforços)', confirm: () => this.openMenu() }]; }
  openMenu(): void {
    const g = this.g; const back = g.state === 'menu' ? () => { g.state = 'menu'; g.menu.show('main'); } : () => { g.state = 'paused'; g.menu.show('pause'); };
    const rows: Row[] = FF_SITES.map((k) => ({ id: `ff_${k}`, label: FF_NAME[k], confirm: () => this.start(k, true) }));
    rows.push({ id: 'back', label: 'Voltar', confirm: back });
    g.openScreen(() => g.menu.showCustom('campaign', '<h2>Confronto aberto</h2>', '<p class="hint">Tiroteio imediato com a equipe UOE: 3 ondas de atiradores com reforços, cobertura e flanqueio. Renda ou neutralize cada onda; a próxima chega pelo rádio. Intensidade nas Opções.</p>', rows, back));
  }
  /** Começa um confronto. quick = teleporta para o local (Confronto aberto); senão vira chamado de rádio da patrulha. */
  start(k: FFSite, quick: boolean): ScriptedOcc {
    const g = this.g, t = g.tac; if (g.campaign?.active) g.campaign.abort(false);
    this.clearCar(); this.site = k; this.quick = quick; this.wave = 1; this.stats.started++; if (!quick) this.stats.patrol++;
    const f = this.siteFor(k, this.stats.started); const mul = intensityParams(g.settings.intensity).reinforce; this.waves = quick ? 3 : 2;
    const o = new ScriptedOcc({ name: FF_NAME[k], site: f, seed: 9000 + this.stats.started, arriveR: quick ? 1e6 : 45, goText: `Confronto armado — ${f.name}. Ligue a sirene e vá com a equipe.`, suspects: waveSpec(k, 1, mul), failOnEscape: false,
      secured: (oc) => this.wave >= this.waves && !this.carWave && oc.suspects.every((s) => s.state === 'cuffed' || s.state === 'down' || s.state === 'escaped' || s.state === 'released') && oc.evidencePending === 0 }, SIDEWALK_H);
    // Depósito/Oficina: dois atiradores lá dentro (CQB), nos pontos do interior
    const ins = (f as Incident & { inside?: [number, number][] }).inside; if (k === 'industrial' && ins) { o.spec.suspects = o.spec.suspects.map((d, i) => (i < 2 && ins[i] ? { ...d, at: { o: ins[i][0], t: ins[i][1] } } : d)); o.reset(); }
    this.o = o; this.attempt = o.attempt; this.active = true;
    if (t.morroOp) t.sp.end();
    if (quick) {
      g.useVehicle('viatura'); if (g.mode === 'car') g.exitCar(true);
      const px = f.x + f.nx * 22, pz = f.z + f.nz * 22; Object.assign(g.player.pos, { x: px, y: g.district.collision.groundAt(px, pz, 0.35, 1) || SIDEWALK_H, z: pz }); g.lookAtPoint(f.x, 1.4, f.z);
      g.respawnAtBase(); t.reset(); t.startScripted(o); o.phase = 'onsite'; for (const s of o.suspects) { s.state = 'fight'; s.shotCd = 1.2 + Math.random(); }
      g.startCampaignPlay(); Object.assign(g.player.pos, { x: px, y: g.district.collision.groundAt(px, pz, 0.35, 1) || SIDEWALK_H, z: pz }); g.lookAtPoint(f.x, 1.4, f.z); this.squadHere(); g.hud.toast(`${FF_NAME[k].toUpperCase()}<br><small>Onda 1/${this.waves} · ${o.suspects.length} atiradores · cobertura!</small>`, 3);
    } else { t.startScripted(o); }
    g.sfx.radio(); return o;
  }
  /** Equipe ao lado do jogador (sem o respawnAtBase, que leva ao batalhão). */
  squadHere(): void { const g = this.g, p = g.player.pos; g.tac.vitals.revive(100); g.tac.squad.resetTrail(p.x, p.z); for (const b of g.tac.squad.bots) { b.vitals.revive(100); b.state = 'idle'; b.active = true; b.x = p.x + (b.slot - 1) * 1.6 - g.tac.occ.site.nz * 0; b.z = p.z + 2 + b.slot * 0.6; b.y = p.y; } }
  get alive(): number { return this.o ? this.o.suspects.filter((s) => s.active && !['cuffed', 'down', 'escaped', 'released', 'kneel', 'surrender'].includes(s.state)).length : 0; }
  /** CP10: remove o carro de reforço (fim do confronto / novo confronto): sem lixo nas ruas nem draw call sobrando. */
  clearCar(): void { this.g.sfx.reinSiren(0, 0); if (this.car) { this.car.dispose(this.g.scene); this.car = null; this.stats.cleaned++; } this.carWave = 0; }
  update(dt = 1 / 60): void {
    if (!this.active) { if (this.car) this.clearCar(); return; } const g = this.g, o = this.o!;
    if (g.tac.occ !== o || o.phase === 'done' || o.phase === 'failed') { if (o.phase === 'done') this.stats.completed++; this.active = false; this.clearCar(); return; }
    if (o.attempt !== this.attempt) { this.attempt = o.attempt; this.wave = 1; this.clearCar(); }
    // carro chegando: ao parar, desembarca a onda do lado protegido
    if (this.car && this.car.state !== 'gone') { if (this.car.update(dt, { cars: g.allTrafficCars(), segs: g.roadSegs(), time: g.simTime }) && this.carWave) this.disembark(); g.sfx.updateSiren('enemy', this.car.siren, { x: this.car.x, z: this.car.z, vx: this.car.vx, vz: this.car.vz }, g.listener2D()); }
    if (this.carWave) return; // onda a caminho
    if (o.phase !== 'onsite' || this.wave >= this.waves || this.alive > 0) return;
    // onda resolvida → reforços de carro pela rua (faróis acesos, freada com derrapagem)
    this.wave++; this.stats.waves++; this.carWave = this.wave;
    if (this.car) { this.car.dispose(g.scene); this.car = null; this.stats.cleaned++; }
    const types: CarType[] = ['pickup', 'sedan', 'van']; const side = (this.wave % 2 ? 1 : -1) as 1 | -1;
    const type = types[(this.wave + this.stats.started) % types.length]; const pts = this.routeFor(o.site, side, type);
    this.car = new ReinforcementCar(pts, type, g.trafficView.material, g.district.collision, o.ground); g.scene.add(this.car.mesh); this.stats.cars++;
    g.sfx.radio(); g.hud.toast(`REFORÇOS CHEGANDO DE CARRO!<br><small>Onda ${this.wave}/${this.waves} · veículo pela rua — prepare-se</small>`, 2.5); o.note(`Onda ${this.wave}: carro com reforços armados.`);
  }
  /** v1.0.0: rota do carro pelas ruas (vira no cruzamento e para no eixo da rua); sem rua perto → reta antiga pela frente do prédio. */
  routeFor(f: Incident, side: 1 | -1, type: CarType): Pt[] {
    const g = this.g, segs = g.roadSegs(), p = g.player.pos; const n = nearestSeg(segs, f.x, f.z);
    if (n && n.d < 26) { const r = roadRoute(segs, f.x, f.z, p.x, p.z); if (r) { this.stats.routed++; this.lastRoute = r; return r.pts; } }
    const a = arrivalFor(f, side, type); this.lastRoute = null; return [[a.sx, a.sz], [a.ex, a.ez]];
  }
  /** Desembarque da onda atual junto ao carro parado (o carro fica como cobertura). */
  disembark(): void {
    const g = this.g, o = this.o!, car = this.car!; car.disembarked = true; const n = this.carWave; this.carWave = 0; this.stats.disembarked++;
    const mul = intensityParams(g.settings.intensity).reinforce; const specs = waveSpec(this.site, n, mul); const r = new Rng(o.seed + n); const p = g.player.pos;
    const pts = exitPoints(car.x, car.z, car.yaw, car.a.len, p.x, p.z, specs.length);
    specs.forEach((d, i) => { const q = pts[i]; const a = makeActor(460 + n * 10 + i, 'suspect', d.name, q.x, q.z, { skin: r.pick([0x8d5524, 0xc68642, 0x5c3a1e]), shirt: r.pick([0x1c1c1c, 0x7a1f1f, 0x2c3e50]), pants: 0x1c1c1c, hair: 0x1a1410 }, 100, 0); a.y = o.ground; a.armed = true;
      const s: Suspect = makeSuspect(a, d.aggr ?? 0.85, true); s.escapeR = 120; s.state = 'fight'; s.shotCd = 1.2 + i * 0.3; s.anchorX = q.x; s.anchorZ = q.z; o.suspects.push(s); });
    g.sfx.door(); g.hud.toast(`DESEMBARQUE!<br><small>Onda ${n}/${this.waves} · ${specs.length} atiradores atrás do carro</small>`, 2.2);
  }
}
