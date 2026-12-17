/** CP10 — Missões secundárias regionais: uma por área (Orla do Porto, Setor Industrial, Jardim Aurora, Centro Velho).
 *  Abertas pelo Mapa regional (Carreira) ou pela pausa. Concluir dá impulso forte aos índices da área
 *  (confiança e presença sobem, crime cai), XP/R$/PR na carreira e fica registrado no save (campo `side`, schema v4 compatível). */
import type { Game } from './Game';
import type { Row } from '../ui/menu';
import { ScriptedOcc, type ScriptSpec, type SuspectSpec, type VictimSpec, type EvidenceSpec } from '../campaign/scripted';
import { SIDEWALK_H, type Incident } from '../world/layout';
import { clamp100, REGION_LABEL, type RegionId, type Regions, type RegionIdx } from '../career/regions';
import { rankForXp, type Career } from '../career/career';
import type { FFSite } from './firefight';
import { SIDE_IDS, type SideId, type SideProgress } from '../career/side';
export { SIDE_IDS, type SideId, type SideProgress };

export interface SideDef { id: SideId; name: string; region: RegionId; site: FFSite | 'centro'; brief: string; suspects: SuspectSpec[]; victims?: VictimSpec[]; evidence: EvidenceSpec[]; reward: { xp: number; money: number; pr: number }; }
export const SIDE_MISSIONS: SideDef[] = [
  { id: 'cais', name: 'Desarticulação no Cais', region: 'porto', site: 'orla', brief: 'Carga ilegal sendo descarregada no cais da Orla do Porto. Prenda o grupo e apreenda a carga e o rádio.',
    suspects: [{ name: 'Estivador armado', at: { o: 4, t: -3 }, armed: true, aggr: 0.7 }, { name: 'Gerente da carga', at: { o: 3, t: 2 }, armed: false, aggr: 0.3 }, { name: 'Olheiro do cais', at: { o: 7, t: 5 }, armed: true, aggr: 0.55 }, { name: 'Carregador', at: { o: 2, t: 6 }, armed: false, aggr: 0.15 }],
    evidence: [{ label: 'Carga ilegal (fardos)', at: { o: 3, t: -1 } }, { label: 'Rádio comunicador', at: { o: 5, t: 3 } }], reward: { xp: 420, money: 650, pr: 25 } },
  { id: 'deposito', name: 'Varredura no Depósito', region: 'industrial', site: 'industrial', brief: 'Armas desviadas escondidas no Depósito do Setor Industrial. Varra o galpão cômodo a cômodo com a equipe.',
    suspects: [{ name: 'Vigia do depósito', at: { o: 3, t: 2 }, armed: true, aggr: 0.65 }, { name: 'Armeiro', at: { o: -3, t: -1 }, armed: true, aggr: 0.6 }, { name: 'Ajudante', at: { o: -5, t: 1 }, armed: false, aggr: 0.2 }],
    evidence: [{ label: 'Caixa de armas desviadas', at: { o: 2, t: -2 } }], reward: { xp: 400, money: 600, pr: 30 } },
  { id: 'aurora', name: 'Apoio Comunitário no Jardim Aurora', region: 'aurora', site: 'aurora', brief: 'A Cida do bar avisou: extorsão na Praça da Caixa d\'Água deixou moradores feridos. Atenda os civis e detenha o cobrador.',
    suspects: [{ name: 'Cobrador da milícia', at: { o: 5, t: 3 }, armed: false, aggr: 0.35 }, { name: 'Segurança do cobrador', at: { o: 7, t: -3 }, armed: true, aggr: 0.5 }],
    victims: [{ name: 'Seu Jorge (comerciante)', at: { o: 3, t: -2 }, hurt: 45 }, { name: 'Dona Lúcia (moradora)', at: { o: 2.5, t: 4 }, hurt: 55 }],
    evidence: [{ label: 'Caderno de extorsão', at: { o: 4, t: 1 } }], reward: { xp: 400, money: 550, pr: 22 } } /* v1.0.0: Aurora (longe, 1 prova) paga como as outras */,
  { id: 'centro', name: 'Batida no Centro Velho', region: 'centro', site: 'centro', brief: 'Ponto de jogo e receptação no Centro Velho. Faça a batida, revise os envolvidos e apreenda o material.',
    suspects: [{ name: 'Dono do ponto', at: { o: 3, t: 1 }, armed: true, aggr: 0.45 }, { name: 'Receptador', at: { o: 4, t: -3 }, armed: false, aggr: 0.25 }, { name: 'Apostador', at: { o: 6, t: 4 }, armed: false, aggr: 0.1 }],
    evidence: [{ label: 'Máquinas caça-níquel', at: { o: 2, t: -1 } }, { label: 'Celulares roubados', at: { o: 3, t: 3 } }], reward: { xp: 380, money: 550, pr: 22 } } /* v1.0.0: 2 provas */,
];
export const sideById = (id: string): SideDef | undefined => SIDE_MISSIONS.find((m) => m.id === id);
const GR = ['S', 'A', 'B', 'C', 'D', 'F'];
/** Impulso regional da missão (pela nota): bem maior que uma ocorrência comum. Puro. */
export function sideBoost(regs: Regions, region: RegionId, grade: string, first: boolean): RegionIdx {
  const g = ({ S: 1.3, A: 1.15, B: 1, C: 0.8, D: 0.6 } as Record<string, number>)[grade] ?? 0.5; const k = first ? 1 : 0.5; // repetir rende metade
  const d: RegionIdx = { crime: -12 * g * k, trust: 10 * g * k, presence: 12 * k }; const r = regs[region];
  r.crime = clamp100(r.crime + d.crime); r.trust = clamp100(r.trust + d.trust); r.presence = clamp100(r.presence + d.presence); return d;
}
/** Aplica a conclusão na carreira: índices, XP/R$/PR e registro no save. Puro. */
export function completeSide(c: Career & { side?: SideProgress }, id: SideId, grade: string): { xp: number; money: number; pr: number; delta: RegionIdx; first: boolean } {
  const m = sideById(id)!; c.side = c.side ?? {}; const e = c.side[id] ?? { done: 0, best: '' }; const first = e.done === 0;
  const k = (first ? 1 : 0.5) * (({ S: 1.25, A: 1.1, B: 1, C: 0.85, D: 0.7 } as Record<string, number>)[grade] ?? 0.5);
  const xp = Math.round(m.reward.xp * k), money = Math.round(m.reward.money * k), pr = Math.round(m.reward.pr * k);
  c.xp += xp; c.money += money; c.pr += pr; c.pendingRank = rankForXp(c.xp) > c.rank || c.pendingRank;
  e.done++; if (!e.best || GR.indexOf(grade) < GR.indexOf(e.best)) e.best = grade; c.side[id] = e;
  return { xp, money, pr, delta: sideBoost(c.regions, m.region, grade, first), first };
}

export class SideMissionLayer {
  active: SideId | null = null; o: ScriptedOcc | null = null; stats = { started: 0, completed: 0 }; private paid = new WeakSet<object>(); lastHtml = '';
  constructor(private g: Game) {}
  get progress(): SideProgress { const c = this.g.career.c as Career & { side?: SideProgress }; return (c.side = c.side ?? {}); }
  siteFor(m: SideDef): Incident { const g = this.g; if (m.site === 'centro') return { ...g.layout.incident, name: 'CENTRO VELHO' }; return g.firefight!.siteFor(m.site, m.id === 'deposito' ? 0 : 1); }
  label(m: SideDef): string { const p = this.progress[m.id]; const r = this.g.career.c.regions[m.region]; return `${p?.done ? '✔ ' : ''}${m.name} · crime ${Math.round(r.crime)} · conf. ${Math.round(r.trust)}${p?.best ? ` · ${p.best}` : ''}`; }
  rows(): Row[] { return SIDE_MISSIONS.map((m) => ({ id: `side_${m.id}`, label: this.label(m), confirm: () => this.start(m.id) })); }
  html(): string { return `<p class="hint"><b>Missões secundárias</b> — concluir derruba o crime e sobe confiança/presença da área, rende XP, R$ e PR. ${SIDE_MISSIONS.filter((m) => this.progress[m.id]?.done).length}/${SIDE_MISSIONS.length} concluídas.</p>`; }
  openMenu(): void {
    const g = this.g; const back = g.state === 'menu' ? () => { g.state = 'menu'; g.menu.show('main'); } : () => { g.state = 'paused'; g.menu.show('pause'); };
    g.openScreen(() => g.menu.showCustom('regions', '<h2>Missões secundárias</h2>', this.html() + g.world.mapHtml(), [...this.rows(), { id: 'back', label: 'Voltar', confirm: back }], back));
  }
  start(id: SideId): ScriptedOcc {
    const g = this.g, t = g.tac, m = sideById(id)!; if (g.campaign?.active) g.campaign.abort(false); const ff = g.firefight; if (ff?.active) { ff.active = false; ff.clearCar(); }
    const f = this.siteFor(m); this.stats.started++;
    let sus = m.suspects; const ins = f.inside; if (m.site === 'industrial' && ins) sus = sus.map((d) => (d.at && 'o' in d.at && d.at.o < 0 && ins.length ? { ...d, at: { o: ins[0][0] - 0.5 + Math.random(), t: ins[0][1] } } : d));
    const spec: ScriptSpec = { name: m.name, site: f, seed: 7100 + SIDE_IDS.indexOf(id) * 13 + this.stats.started, arriveR: 1e6, base: 'assalto', goText: m.brief, suspects: sus, victims: m.victims, evidence: m.evidence, failOnEscape: false };
    const o = new ScriptedOcc(spec, SIDEWALK_H); this.o = o; this.active = id;
    if (t.morroOp) t.sp.end(); g.useVehicle('viatura'); if (g.mode === 'car') g.exitCar(true);
    const px = f.x + f.nx * 16, pz = f.z + f.nz * 16; const put = () => { Object.assign(g.player.pos, { x: px, y: g.district.collision.groundAt(px, pz, 0.35, 1) || SIDEWALK_H, z: pz }); g.lookAtPoint(f.x, 1.4, f.z); };
    put(); t.reset(); t.startScripted(o); o.phase = 'onsite'; g.startCampaignPlay(); put(); ff?.squadHere();
    g.hud.toast(`MISSÃO SECUNDÁRIA<br><small>${m.name} · ${REGION_LABEL[m.region]}</small>`, 3); g.sfx.radio(); return o;
  }
  /** Chamado pelo relatório: paga uma vez por tentativa concluída e devolve o bloco HTML. */
  onReport(occ: object, failed: boolean, grade: string): string {
    if (!this.active || occ !== this.o) return ''; const m = sideById(this.active)!; const key = this.o!;
    if (failed) return `<div class="career-rep"><b>Missão secundária</b> · ${m.name}: falhou — a área não muda.</div>`;
    if (!this.paid.has(key)) { this.paid.add(key); const r = completeSide(this.g.career.c, m.id, grade); this.stats.completed++;
      this.lastHtml = `<div class="career-rep side-rep"><b>Missão secundária concluída</b> · ${m.name}${r.first ? '' : ' (repetição: metade do impulso)'}<br><small>${REGION_LABEL[m.region]}: crime ${r.delta.crime.toFixed(1)} · confiança +${r.delta.trust.toFixed(1)} · presença +${r.delta.presence.toFixed(1)} · +${r.xp} XP · +R$ ${r.money} · +${r.pr} PR</small></div>`;
      void this.g.career.save('Missão secundária concluída', false); }
    return this.lastHtml;
  }
  /** Sai do modo missão quando a ocorrência ativa muda. */
  update(): void { if (this.active && this.g.tac.occ !== this.o) { this.active = null; this.o = null; } }
}
