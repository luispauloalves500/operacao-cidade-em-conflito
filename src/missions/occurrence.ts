/** Ocorrência de teste do CP03: "Assalto ao Mercadinho do Zé" (GDD §05/§08).
 *  Fases: despacho → no local → relatório → concluída | falhou. Pontuação pelos pesos do GDD. Puro. */
import { Rng } from '../util/rng';
import type { Incident } from '../world/layout';
import { makeActor } from '../ai/tactical';
import { type Suspect, makeSuspect, isResolved } from '../ai/suspects';
import type { Victim } from '../ai/squad';

export type Phase = 'dispatch' | 'onsite' | 'report' | 'done' | 'failed';
export interface Evidence { id: number; x: number; y: number; z: number; secured: boolean; label: string; }
export interface Conduct { friendlyFire: number; unjustified: number; civiliansHurt: number; botsDown: number; playerShots: number; yells: number; }
export interface Score { objectives: number; civilians: number; evidence: number; team: number; conduct: number; bonus: number; total: number; grade: string; lines: string[]; }
export const OCC_NAME = 'Assalto ao Mercadinho do Zé';
const SKIN = [0x8d5524, 0xc68642, 0xe0ac69, 0x5c3a1e, 0xf1c27d, 0x3b2414];
const CLOTH = [0x7a1f1f, 0x2c3e50, 0x5d6d3a, 0x1c1c1c, 0x8a6d3b, 0x4a235a, 0x9c640c, 0x355c7d];

export class Occurrence {
  phase: Phase = 'dispatch'; suspects: Suspect[] = []; victims: Victim[] = []; evidence: Evidence[] = [];
  conduct: Conduct = { friendlyFire: 0, unjustified: 0, civiliansHurt: 0, botsDown: 0, playerShots: 0, yells: 0 };
  time = 0; failReason = ''; reported = false; log: string[] = [];
  readonly name: string; readonly sx: number; readonly sz: number; private rng: Rng;
  constructor(readonly site: Incident, seed = 77, readonly ground = 0.15) {
    this.rng = new Rng(seed); this.name = site.name ? `Assalto ao ${titleCase(site.name)}` : OCC_NAME;
    this.sx = site.x + site.nx * 2; this.sz = site.z + site.nz * 2; this.reset();
  }
  /** Ponto local: o = metros para fora da fachada, t = ao longo da fachada. */
  at(o: number, t: number): { x: number; z: number } { const s = this.site; return { x: s.x + s.nx * o - s.nz * t, z: s.z + s.nz * o + s.nx * t }; }
  reset(): void {
    this.phase = 'dispatch'; this.time = 0; this.failReason = ''; this.reported = false; this.log = []; this.evidence = [];
    this.conduct = { friendlyFire: 0, unjustified: 0, civiliansHurt: 0, botsDown: 0, playerShots: 0, yells: 0 };
    const r = new Rng(9001); const look = () => ({ skin: r.pick(SKIN), shirt: r.pick(CLOTH), pants: r.pick(CLOTH), hair: 0x1a1410, height: r.range(0.96, 1.05) });
    const defs: [number, number, number, boolean, string][] = [[1.6, 3.0, 0.75, true, 'Suspeito 1'], [2.1, -2.2, 0.35, true, 'Suspeito 2'], [1.2, -4.8, 0.1, false, 'Suspeito 3']];
    const face = Math.atan2(this.site.nx, this.site.nz); // de costas para a rua (olhando a loja)
    this.suspects = defs.map(([o, t, ag, armed, name], i) => {
      const p = this.at(o, t); const a = makeActor(200 + i, 'suspect', name, p.x, p.z, look(), 100, 0); a.y = this.ground; a.yaw = face; a.armed = armed;
      return makeSuspect(a, ag, armed);
    });
    this.victims = [[0.7, 0.9, 'Vítima (caixa)'], [0.7, -0.6, 'Vítima (cliente)']].map(([o, t, name], i) => {
      const p = this.at(o as number, t as number); const a = makeActor(300 + i, 'victim', name as string, p.x, p.z, look(), 100, 0); a.y = this.ground; a.pose = 'sit'; a.yaw = face + Math.PI;
      return Object.assign(a, { attended: false, claimed: -1 });
    });
  }
  /** Caixotes/carrinho de entrega na calçada: cobertura para os dois lados. */
  props(): { x: number; z: number; w: number; d: number; h: number }[] { return [{ ...this.at(1.85, 1.3), w: 0.9, d: 0.9, h: 1.05 }, { ...this.at(1.9, -3.7), w: 0.8, d: 1.5, h: 1.15 }]; }
  addEvidence(x: number, y: number, z: number, label = 'Arma do suspeito'): Evidence { const e = { id: this.evidence.length, x, y, z, secured: false, label }; this.evidence.push(e); return e; }
  note(t: string): void { this.log.push(t); if (this.log.length > 30) this.log.shift(); }
  get suspectsResolved(): number { return this.suspects.filter(isResolved).length; }
  get evidencePending(): number { return this.evidence.filter((e) => !e.secured).length; }
  get victimsPending(): number { return this.victims.filter((v) => v.active && !v.attended && v.vitals.alive).length; }
  /** Concluída a contenção quando todos os suspeitos estão resolvidos, provas apreendidas e vítimas atendidas. */
  get secured(): boolean { return this.suspects.every(isResolved) && this.evidencePending === 0 && this.victimsPending === 0; }
  update(dt: number, px: number, pz: number, playerAlive: boolean): void {
    if (this.phase === 'done' || this.phase === 'failed') return;
    this.time += dt;
    if (!playerAlive) { this.fail('Você foi incapacitado.'); return; }
    if (this.victims.some((v) => !v.vitals.alive && v.kind === 'victim' && v.hurtByPolice)) { this.fail('Uma vítima foi ferida por disparo policial.'); return; }
    if (this.phase === 'dispatch' && Math.hypot(px - this.sx, pz - this.sz) < 40) { this.phase = 'onsite'; this.note('Equipe chegou ao local.'); }
    if (this.phase === 'onsite' && this.secured) { this.phase = 'report'; this.note('Local seguro. Volte à viatura e envie o relatório.'); }
  }
  submitReport(): boolean { if (this.phase !== 'report') return false; this.reported = true; this.phase = 'done'; return true; }
  fail(reason: string): void { if (this.phase === 'done' || this.phase === 'failed') return; this.failReason = reason; this.phase = 'failed'; this.note('Falha: ' + reason); }
  objective(): { title: string; sub: string } {
    switch (this.phase) {
      case 'dispatch': return { title: `Ocorrência: ${this.name}`, sub: 'Equipe-se no armário (opcional) e siga com a viatura até o local' };
      case 'onsite': {
        const s = this.suspects.length - this.suspectsResolved; const parts: string[] = [];
        if (s > 0) parts.push(`${s} suspeito(s) a conter`); if (this.evidencePending) parts.push(`${this.evidencePending} arma(s) a apreender`); if (this.victimsPending) parts.push(`${this.victimsPending} vítima(s) a atender`);
        return { title: 'Conter a ocorrência', sub: parts.join(' · ') || 'Verifique o local' };
      }
      case 'report': return { title: 'Local seguro', sub: 'Volte à viatura e envie o relatório (E)' };
      case 'done': return { title: 'Ocorrência concluída', sub: 'Patrulhe o bairro (GPS) ou repita pelo menu de pausa' };
      case 'failed': return { title: 'Ocorrência falhou', sub: this.failReason };
    }
  }
  score(): Score {
    const c = this.conduct; const lines: string[] = [];
    const sv = this.suspects.map((s) => (s.state === 'cuffed' ? 1 : s.state === 'down' ? 0.5 : 0)); const objectives = Math.round((sv.reduce((a: number, b: number) => a + b, 0) / sv.length) * 30);
    const cuffed = this.suspects.filter((s) => s.state === 'cuffed').length, down = this.suspects.filter((s) => s.state === 'down').length, esc = this.suspects.filter((s) => s.state === 'escaped').length;
    lines.push(`Suspeitos: ${cuffed} presos, ${down} neutralizados, ${esc} fugiram`);
    const vOk = this.victims.filter((v) => v.vitals.alive && v.attended).length; const civilians = Math.max(0, Math.round((vOk / this.victims.length) * 30) - c.civiliansHurt * 15);
    lines.push(`Vítimas atendidas: ${vOk}/${this.victims.length}${c.civiliansHurt ? ` · civis feridos: ${c.civiliansHurt}` : ''}`);
    const evidence = this.evidence.length ? Math.round((this.evidence.filter((e) => e.secured).length / this.evidence.length) * 20) : 20;
    lines.push(`Armas apreendidas: ${this.evidence.filter((e) => e.secured).length}/${this.evidence.length}`);
    const team = Math.max(0, 10 - c.botsDown * 3 - c.friendlyFire * 3); lines.push(`Equipe: ${c.botsDown} ferido(s), fogo amigo ${c.friendlyFire}`);
    const conduct = Math.max(0, 10 - c.unjustified * 4); lines.push(`Conduta: ${c.unjustified} uso(s) de força injustificado(s), ${c.yells} comando(s) verbal(is)`);
    const bonus = down === 0 && esc === 0 && c.unjustified === 0 && c.civiliansHurt === 0 ? 10 : 0; if (bonus) lines.push('Bônus: resolução pacífica (+10)');
    const total = objectives + civilians + evidence + team + conduct + bonus;
    const grade = this.phase === 'failed' ? 'F' : total >= 100 ? 'S' : total >= 85 ? 'A' : total >= 70 ? 'B' : total >= 50 ? 'C' : 'D';
    return { objectives, civilians, evidence, team, conduct, bonus, total, grade, lines };
  }
}
function titleCase(s: string): string { return s.toLowerCase().replace(/(^|\s)(\S)/g, (_m, a, b) => a + b.toUpperCase()).replace(/ Do /g, ' do ').replace(/ Da /g, ' da '); }
