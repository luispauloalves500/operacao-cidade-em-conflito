/** Ocorrências (GDD §05/§08). CP03: "Assalto ao Mercadinho do Zé". CP04: três modelos — abordagem a atitude suspeita,
 *  perseguição a veículo e prisão com resistência (galpão) — mais o assalto na rotação. Gerados com seed.
 *  Fases: despacho → no local → relatório → concluída | falhou. Pontuação pelos pesos do GDD. Puro. */
import { Rng } from '../util/rng';
import type { Incident } from '../world/layout';
import { makeActor } from '../ai/tactical';
import { type Suspect, makeSuspect, isResolved } from '../ai/suspects';
import type { Victim } from '../ai/squad';
import { type EventSub, EVENT_LABEL, EVENT_HINT } from './streetEvents';

export type Phase = 'dispatch' | 'onsite' | 'report' | 'done' | 'failed';
export type EncKind = 'abordagem' | 'perseguicao' | 'resistencia' | 'assalto' | 'morro' | 'evento';
/** Rotação do rádio: patrulha → perseguição → prisão → assalto → (repete). */
export const ENC_ORDER: EncKind[] = ['abordagem', 'perseguicao', 'resistencia', 'assalto'];
export const ENC_LABEL: Record<EncKind, string> = { abordagem: 'Abordagem', perseguicao: 'Perseguição', resistencia: 'Prisão com resistência', assalto: 'Assalto em andamento', morro: 'Operação especial', evento: 'Evento de rua' };
export interface Evidence { id: number; x: number; y: number; z: number; secured: boolean; label: string; }
export interface Conduct { friendlyFire: number; unjustified: number; civiliansHurt: number; botsDown: number; playerShots: number; yells: number; }
export interface Score { objectives: number; civilians: number; evidence: number; team: number; conduct: number; bonus: number; total: number; grade: string; lines: string[]; }
export const OCC_NAME = 'Assalto ao Mercadinho do Zé';
/** Limite de uso excessivo da força: a partir daqui a ocorrência falha. */
export const FORCE_LIMIT = 3;
const SKIN = [0x8d5524, 0xc68642, 0xe0ac69, 0x5c3a1e, 0xf1c27d, 0x3b2414];
const CLOTH = [0x7a1f1f, 0x2c3e50, 0x5d6d3a, 0x1c1c1c, 0x8a6d3b, 0x4a235a, 0x9c640c, 0x355c7d];

export class Occurrence {
  phase: Phase = 'dispatch';
  protected look!: () => { skin: number; shirt: number; pants: number; hair: number; height: number }; suspects: Suspect[] = []; victims: Victim[] = []; evidence: Evidence[] = [];
  conduct: Conduct = { friendlyFire: 0, unjustified: 0, civiliansHurt: 0, botsDown: 0, playerShots: 0, yells: 0 };
  time = 0; failReason = ''; reported = false; log: string[] = []; attempt = 0;
  /** Perseguição: veículo parado (PIT/batida/cercado) — o motorista desce. */
  carStopped = false; chaseStarted = false; doorOpen = false;
  readonly name: string; readonly sx: number; readonly sz: number; private rng: Rng;
  constructor(readonly site: Incident, readonly seed = 77, readonly ground = 0.15, readonly kind: EncKind = 'assalto', readonly sub: EventSub = 'briga') {
    this.rng = new Rng(seed);
    const nm = titleCase(site.name || 'Mercadinho do Zé');
    this.name = kind === 'assalto' ? (site.name ? `Assalto ao ${nm}` : OCC_NAME) : kind === 'abordagem' ? `Atitude suspeita — ${nm}` : kind === 'perseguicao' ? 'Veículo roubado em fuga' : kind === 'morro' ? 'Operação Morro do Cruzeiro' : kind === 'evento' ? `${EVENT_LABEL[sub]} — ${nm}` : 'Resistência armada no galpão';
    const out = kind === 'perseguicao' ? 0 : 2; this.sx = site.x + site.nx * out; this.sz = site.z + site.nz * out; this.reset();
  }
  /** Fugas fazem a ocorrência falhar (abordagem e perseguição: o alvo é um só). */
  get failOnEscape(): boolean { return this.kind === 'abordagem' || this.kind === 'perseguicao' || (this.kind === 'evento' && this.sub === 'veiculo'); }
  /** Abordagem-like: revista obrigatória antes de concluir e liberação permitida. */
  get friskFlow(): boolean { return this.kind === 'abordagem' || (this.kind === 'evento' && this.sub !== 'ferido'); }
  /** Ponto local: o = metros para fora da fachada (negativo = dentro), t = ao longo da fachada. */
  at(o: number, t: number): { x: number; z: number } { const s = this.site; return { x: s.x + s.nx * o - s.nz * t, z: s.z + s.nz * o + s.nx * t }; }
  private actor(i: number, kind: 'suspect' | 'victim', name: string, o: number, t: number) {
    const p = this.at(o, t); const a = makeActor((kind === 'suspect' ? 200 : 300) + i, kind, name, p.x, p.z, this.look(), 100, 0); a.y = this.ground; return a;
  }
  reset(): void {
    this.phase = 'dispatch'; this.time = 0; this.failReason = ''; this.reported = false; this.log = []; this.evidence = []; this.carStopped = false; this.chaseStarted = false; this.doorOpen = false;
    this.conduct = { friendlyFire: 0, unjustified: 0, civiliansHurt: 0, botsDown: 0, playerShots: 0, yells: 0 };
    const r = new Rng(9001 + (this.kind === 'assalto' ? 0 : this.seed)); this.look = () => ({ skin: r.pick(SKIN), shirt: r.pick(CLOTH), pants: r.pick(CLOTH), hair: 0x1a1410, height: r.range(0.96, 1.05) });
    const face = Math.atan2(this.site.nx, this.site.nz); // de costas para a rua (olhando a fachada)
    this.suspects = []; this.victims = [];
    // variação com seed: a cada tentativa o resultado (fuga, arma escondida...) pode mudar
    const vr = new Rng(this.seed * 31 + this.attempt * 7 + 3);
    if (this.kind === 'assalto') {
      const defs: [number, number, number, boolean, string][] = [[1.6, 3.0, 0.75, true, 'Suspeito 1'], [2.1, -2.2, 0.35, true, 'Suspeito 2'], [1.2, -4.8, 0.1, false, 'Suspeito 3']];
      this.suspects = defs.map(([o, t, ag, armed, name], i) => { const a = this.actor(i, 'suspect', name, o, t); a.yaw = face; a.armed = armed; return makeSuspect(a, ag, armed); });
      this.victims = ([[0.7, 0.9, 'Vítima (caixa)'], [0.7, -0.6, 'Vítima (cliente)']] as [number, number, string][]).map(([o, t, name], i) => {
        const a = this.actor(i, 'victim', name, o, t); a.pose = 'sit'; a.yaw = face + Math.PI; return Object.assign(a, { attended: false, claimed: -1 });
      });
    } else if (this.kind === 'abordagem') {
      const a = this.actor(0, 'suspect', 'Abordado', 1.5, 0.6); a.yaw = face + Math.PI * 0.6;
      const s = makeSuspect(a, 0.12 + vr.next() * 0.3, false); s.hidden = vr.next() < 0.55; s.escapeR = 90; s.holdCuff = true; this.suspects = [s];
    } else if (this.kind === 'resistencia') {
      const W = this.site.w ?? 10, D = this.site.d ?? 9;
      const defs: [number, number, number, boolean, string][] = [[-D * 0.55, W * 0.22, 0.85, true, 'Armado 1'], [-D * 0.7, -W * 0.25, 0.6, true, 'Armado 2'], [-D + 2.2, W * 0.05, 0.2, false, 'Comparsa']];
      this.suspects = defs.map(([o, t, ag, armed, name], i) => { const a = this.actor(i, 'suspect', name, o, t); a.yaw = face + Math.PI; a.armed = armed; const s = makeSuspect(a, ag, armed); s.escapeR = 60; return s; });
      const h = this.actor(0, 'victim', 'Refém', -D + 1.2, W / 2 - 1.3); h.pose = 'sit'; h.yaw = face; this.victims = [Object.assign(h, { attended: false, claimed: -1 })];
    } else if (this.kind === 'evento') {
      const ins = this.site.inside; const P = (k: number, o: number, t: number): [number, number] => (ins && ins[k] ? ins[k] : [o, t]); // v0.7.2: evento dentro do interior
      const sus = (i: number, name: string, o: number, t: number, ag: number, hideP: number) => { const a = this.actor(i, 'suspect', name, o, t); a.yaw = face + Math.PI * (0.4 + i); const s = makeSuspect(a, ag, false); s.hidden = vr.next() < hideP; s.escapeR = 70; s.holdCuff = true; return s; };
      if (this.sub === 'briga') { const a = sus(0, 'Briguento 1', ...P(0, 1.6, 0.8), 0.3, 0.15), b = sus(1, 'Briguento 2', ...P(1, 1.9, -0.6), 0.3, 0.15); a.yaw = Math.atan2(b.x - a.x, b.z - a.z); b.yaw = a.yaw + Math.PI; this.suspects = [a, b]; }
      else if (this.sub === 'veiculo') this.suspects = [sus(0, 'Ocupante do veículo', 3.2, 0.5, 0.2 + vr.next() * 0.3, 0.6)];
      else if (this.sub === 'perturbacao') this.suspects = [sus(0, 'Perturbador', ...P(0, 1.5, 0.2), 0.15, 0.1)];
      else if (this.sub === 'roubo') { // assaltante dentro da loja (às vezes armado à vista) + caixa rendido no balcão
        const s = sus(0, 'Assaltante', ...P(0, 1.5, 0.2), 0.35 + vr.next() * 0.25, 0.5); s.escapeR = 60; if (vr.next() < 0.45) { s.armed = true; s.hasWeapon = true; s.hidden = false; }
        const v = this.actor(0, 'victim', 'Vítima (caixa)', ...P(1, 1.2, -0.8)); v.pose = 'sit'; v.yaw = face + Math.PI; this.suspects = [s]; this.victims = [Object.assign(v, { attended: false, claimed: -1 })];
      }
      else { const v = this.actor(0, 'victim', 'Pessoa ferida', ...P(1, 1.4, 0.3)); v.pose = 'sit'; v.yaw = face + Math.PI; this.victims = [Object.assign(v, { attended: false, claimed: -1 })]; }
    }
    // perseguição: o motorista só existe quando o carro para (spawnDriver)
  }
  /** Caixotes/coberturas do local (somente assalto e galpão). */
  props(): { x: number; z: number; w: number; d: number; h: number }[] {
    if (this.kind === 'assalto') return [{ ...this.at(1.85, 1.3), w: 0.9, d: 0.9, h: 1.05 }, { ...this.at(1.9, -3.7), w: 0.8, d: 1.5, h: 1.15 }];
    if (this.kind === 'resistencia') { const W = this.site.w ?? 10, D = this.site.d ?? 9; return [{ ...this.at(-D * 0.35, W * 0.2), w: 1.0, d: 1.0, h: 1.1 }, { ...this.at(-D * 0.42, -W * 0.22), w: 1.4, d: 0.9, h: 1.0 }, { ...this.at(-D * 0.78, W * 0.3), w: 0.9, d: 0.9, h: 1.2 }]; }
    return [];
  }
  /** Perseguição: o motorista desce do carro parado. Pode correr (seed) ou se render. */
  spawnDriver(x: number, z: number, yaw: number, ground = 0): Suspect {
    const vr = new Rng(this.seed * 13 + this.attempt * 5 + 1);
    const p = { x, z }; const a = makeActor(210, 'suspect', 'Motorista', p.x, p.z, this.look(), 100, 0); a.y = ground; a.yaw = yaw;
    const s = makeSuspect(a, 0.25 + vr.next() * 0.4, false); s.state = 'alert'; s.reaction = 0.8; s.escapeR = 85; s.hidden = true; this.suspects.push(s);
    this.carStopped = true; this.note('Veículo parado. Motorista desembarcou.'); return s;
  }
  addEvidence(x: number, y: number, z: number, label = 'Arma do suspeito', secured = false): Evidence { const e = { id: this.evidence.length, x, y, z, secured, label }; this.evidence.push(e); return e; }
  note(t: string): void { this.log.push(t); if (this.log.length > 30) this.log.shift(); }
  get suspectsResolved(): number { return this.suspects.filter(isResolved).length; }
  get evidencePending(): number { return this.evidence.filter((e) => !e.secured).length; }
  get victimsPending(): number { return this.victims.filter((v) => v.active && !v.attended && v.vitals.alive).length; }
  /** Concluída a contenção quando todos os suspeitos estão resolvidos, provas apreendidas e vítimas atendidas. */
  get secured(): boolean {
    if (this.kind === 'perseguicao' && !this.carStopped) return false;
    if (this.friskFlow && this.suspects.some((s) => s.state === 'cuffed' && s.frisk === 'none')) return false; // revistar antes de concluir
    if (this.kind === 'evento' && this.sub === 'ferido') return this.victims.length > 0 && this.victimsPending === 0;
    return this.suspects.length > 0 && this.suspects.every(isResolved) && this.evidencePending === 0 && this.victimsPending === 0;
  }
  update(dt: number, px: number, pz: number, playerAlive: boolean): void {
    if (this.phase === 'done' || this.phase === 'failed') return;
    this.time += dt;
    if (!playerAlive) { this.fail('Policial abatido: você foi incapacitado.'); return; }
    if (this.victims.some((v) => !v.vitals.alive)) { this.fail(this.kind === 'resistencia' ? 'O refém foi morto.' : 'Uma vítima foi morta.'); return; }
    const esc = this.suspects.filter((s) => s.state === 'escaped').length;
    if (esc && (this.failOnEscape || esc === this.suspects.length)) { this.fail('Suspeito fugiu.'); return; }
    if (this.conduct.unjustified >= FORCE_LIMIT) { this.fail('Uso excessivo da força.'); return; }
    const r = this.kind === 'perseguicao' ? 60 : this.kind === 'abordagem' || this.kind === 'evento' ? 32 : 40;
    if (this.phase === 'dispatch' && Math.hypot(px - this.sx, pz - this.sz) < r) { this.phase = 'onsite'; this.note('Equipe chegou ao local.'); }
    if (this.phase === 'onsite' && this.secured) { this.phase = 'report'; this.note('Local seguro. Volte à viatura e envie o relatório.'); }
  }
  submitReport(): boolean { if (this.phase !== 'report') return false; this.reported = true; this.phase = 'done'; return true; }
  fail(reason: string): void { if (this.phase === 'done' || this.phase === 'failed') return; this.failReason = reason; this.phase = 'failed'; this.note('Falha: ' + reason); }
  objective(): { title: string; sub: string } {
    switch (this.phase) {
      case 'dispatch': {
        if (this.kind === 'evento') return { title: `Evento de rua: ${this.name}`, sub: EVENT_HINT[this.sub] };
        const sub = this.kind === 'perseguicao' ? 'Localize o veículo suspeito com a viatura (sirene ajuda a abrir caminho)' : this.kind === 'abordagem' ? 'Vá até o local e aborde o indivíduo (comando verbal F, revista E)' : this.kind === 'resistencia' ? 'Suspeitos armados entrincheirados: siga até o galpão e prepare a entrada' : 'Equipe-se no armário (opcional) e siga com a viatura até o local';
        return { title: `Ocorrência: ${this.name}`, sub };
      }
      case 'onsite': {
        if (this.kind === 'perseguicao' && !this.carStopped) return { title: 'Perseguição em andamento', sub: this.chaseStarted ? 'Encoste com a viatura (PIT na lateral traseira) até o carro parar' : 'Aproxime-se do veículo suspeito' };
        if (this.kind === 'evento' && this.sub === 'ferido') return { title: EVENT_LABEL.ferido, sub: this.victimsPending ? EVENT_HINT.ferido : 'Vítima estabilizada' };
        if (this.kind === 'abordagem' || (this.kind === 'evento' && this.suspects.length === 1)) {
          const s = this.suspects[0];
          const sub = !s ? '' : s.state === 'flee' ? 'Suspeito correndo: alcance e imobilize (E) ou ordene parar (F)' : s.state === 'kneel' && s.frisk === 'none' ? 'Revistar (segure E)' : s.state === 'kneel' && s.frisk === 'clean' ? 'Nada encontrado: liberar (E) — prender sem motivo é abuso' : s.state === 'kneel' && s.frisk === 'contraband' ? 'Arma escondida encontrada: algeme (segure E)' : 'Dê o comando verbal (F) e mantenha distância segura';
          return { title: 'Abordagem', sub };
        }
        if (this.kind === 'resistencia' && !this.doorOpen) return { title: 'Prisão com resistência', sub: 'Empilhe a equipe na porta (roda de ordens) e entre — ou arrombe (E)' };
        const s = this.suspects.length - this.suspectsResolved; const parts: string[] = [];
        if (s > 0) parts.push(`${s} suspeito(s) a conter`); if (this.evidencePending) parts.push(`${this.evidencePending} prova(s) a apreender`); if (this.victimsPending) parts.push(`${this.victimsPending} ${this.kind === 'resistencia' ? 'refém' : 'vítima(s)'} a atender`);
        return { title: 'Conter a ocorrência', sub: parts.join(' · ') || 'Verifique o local' };
      }
      case 'report': return { title: 'Local seguro', sub: 'Volte à viatura e envie o relatório (E)' };
      case 'done': return { title: 'Ocorrência concluída', sub: 'Aguarde o próximo chamado do rádio ou patrulhe o bairro' };
      case 'failed': return { title: 'Ocorrência falhou', sub: this.failReason };
    }
  }
  score(): Score {
    const c = this.conduct; const lines: string[] = [];
    const val = (s: Suspect) => s.state === 'cuffed' ? (s.frisk === 'clean' ? 0.5 : 1) : s.state === 'released' ? (s.frisk === 'clean' ? 1 : 0) : s.state === 'down' ? 0.5 : 0;
    const sv = this.suspects.map(val); const objectives = sv.length ? Math.round((sv.reduce((a: number, b: number) => a + b, 0) / sv.length) * 30) : this.kind === 'evento' && this.victims.length && this.victimsPending === 0 && this.phase !== 'failed' ? 30 : 0;
    const cuffed = this.suspects.filter((s) => s.state === 'cuffed').length, down = this.suspects.filter((s) => s.state === 'down').length, esc = this.suspects.filter((s) => s.state === 'escaped').length, rel = this.suspects.filter((s) => s.state === 'released').length;
    lines.push(`Suspeitos: ${cuffed} presos, ${down} neutralizados, ${esc} fugiram${rel ? `, ${rel} liberado(s) após revista` : ''}`);
    if (this.friskFlow) { const s = this.suspects[0]; if (s) lines.push(`Revista: ${s.frisk === 'none' ? 'não realizada' : s.frisk === 'clean' ? 'nada encontrado' : 'arma escondida apreendida'}`); }
    if (this.kind === 'perseguicao') lines.push(`Veículo: ${this.carStopped ? 'parado e recuperado' : 'não interceptado'}`);
    const vOk = this.victims.filter((v) => v.vitals.alive && v.attended).length;
    const civilians = Math.max(0, (this.victims.length ? Math.round((vOk / this.victims.length) * 30) : 30) - c.civiliansHurt * 15);
    lines.push(`${this.victims.length ? `${this.kind === 'resistencia' ? 'Refém resgatado' : 'Vítimas atendidas'}: ${vOk}/${this.victims.length}` : 'Sem vítimas no local'}${c.civiliansHurt ? ` · civis feridos: ${c.civiliansHurt}` : ''}`);
    const evidence = this.evidence.length ? Math.round((this.evidence.filter((e) => e.secured).length / this.evidence.length) * 20) : 20;
    lines.push(`Provas apreendidas: ${this.evidence.filter((e) => e.secured).length}/${this.evidence.length}`);
    const team = Math.max(0, 10 - c.botsDown * 3 - c.friendlyFire * 3); lines.push(`Equipe: ${c.botsDown} ferido(s), fogo amigo ${c.friendlyFire}`);
    const conduct = Math.max(0, 10 - c.unjustified * 4); lines.push(`Conduta: ${c.unjustified} uso(s) de força injustificado(s) (limite ${FORCE_LIMIT}), ${c.yells} comando(s) verbal(is)`);
    const bonus = this.phase !== 'failed' && down === 0 && esc === 0 && c.unjustified === 0 && c.civiliansHurt === 0 ? 10 : 0; if (bonus) lines.push('Bônus: resolução pacífica (+10)');
    const total = objectives + civilians + evidence + team + conduct + bonus;
    const grade = this.phase === 'failed' ? 'F' : total >= 100 ? 'S' : total >= 85 ? 'A' : total >= 70 ? 'B' : total >= 50 ? 'C' : 'D';
    return { objectives, civilians, evidence, team, conduct, bonus, total, grade, lines };
  }
}
export function titleCase(s: string): string { return s.toLowerCase().replace(/(^|\s)(\S)/g, (_m, a, b) => a + b.toUpperCase()).replace(/ Do /g, ' do ').replace(/ Da /g, ' da '); }
