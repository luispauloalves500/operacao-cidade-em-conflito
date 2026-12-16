import { bits } from '../ai/pedView';
/** CP05 · Operação especial "Morro do Cruzeiro" (fictícia): capturar ou neutralizar o dono do morro.
 *  Etapas: briefing (embarque no blindado) → comboio pela estrada de acesso (emboscada, barricadas) → subida a pé
 *  com ondas de bandidos e checkpoints → casa fortificada (seguranças + dono) → relatório.
 *  Desfechos com nota própria: CAPTURA (rendição + algemas) ou NEUTRALIZAÇÃO. Falhas: policial abatido, morador morto,
 *  dono fugiu, uso excessivo da força. Puro (sem Three.js). */
import { Occurrence, FORCE_LIMIT, type Score, type Evidence, type Conduct, type Phase } from './occurrence';
import { makeActor } from '../ai/tactical';
import { type Gangster, makeGangster, guardsDown } from '../ai/gangster';
import { isResolved, isThreat, type SuspectState } from '../ai/suspects';
import type { Victim } from '../ai/squad';
import type { MorroLayout, SpawnDef } from '../world/morroGen';
import { Rng } from '../util/rng';
import { Vitals } from '../combat/status';

export type MorroStage = 'briefing' | 'convoy' | 'climb' | 'boss' | 'end';
export interface Civ extends Victim { civ: true; hide: { x: number; z: number; y: number }; hidden: boolean; home: { x: number; z: number; y: number } }
interface ActorSnap { state: SuspectState; x: number; y: number; z: number; hp: number; active: boolean; hasWeapon: boolean; armed: boolean; pose: string; retreated: boolean; flankDone: boolean; panicT: number }
export interface MorroSnap { cp: number; time: number; gang: ActorSnap[]; civs: { x: number; y: number; z: number; hp: number; hidden: boolean; hurt: boolean }[]; evidence: Evidence[]; conduct: Conduct; waves: boolean[]; ambush: boolean; stage: MorroStage; log: string[] }
const SKIN = [0x8d5524, 0xc68642, 0xe0ac69, 0x5c3a1e, 0xf1c27d, 0x3b2414];
const GANG_CLOTH = [0x1c1c1c, 0x2c2c34, 0x3a2a22, 0x4a4a4a, 0x7a1f1f, 0x1f3a5a, 0x5d6d3a];
const CIV_CLOTH = [0xd8b04a, 0x6a9ad0, 0xe07a5a, 0xf0f0f0, 0x9a6ad0, 0x5aa070];

export class MorroOp extends Occurrence {
  L!: MorroLayout;
  gang: Gangster[] = []; civs: Civ[] = []; waves: boolean[] = []; ambush = false; cp = -1; stage: MorroStage = 'briefing';
  outcome: 'capture' | 'kill' | null = null; bossBroken = false; ledger!: Evidence; snap: MorroSnap | null = null;
  /** Avisos para a camada de jogo (ondas, checkpoints, etapas). Esvaziado por quem consome. */
  events: { type: 'wave' | 'checkpoint' | 'ambush' | 'stage' | 'broken'; id: number; name: string }[] = [];
  constructor(L: MorroLayout, seed = 505) {
    super({ name: 'Morro do Cruzeiro', x: L.entrance.x, z: L.entrance.z, nx: 0, nz: 1 }, seed, L.largo.y, 'morro');
    this.L = L; this.reset();
  }
  /** CP07: fração do efetivo em campo (definida pelo índice de crime do morro antes do reset). */
  declare gangFrac?: number;
  get boss(): Gangster { return this.gang.find((g) => g.boss)!; }
  get failOnEscape(): boolean { return false; }
  reset(): void {
    super.reset(); if (!this.L) return;
    const L = this.L; const r = new Rng(this.seed * 7 + 1);
    const look = (cloth: number[]) => ({ skin: r.pick(SKIN), shirt: r.pick(cloth), pants: r.pick(cloth), hair: 0x1a1410, height: r.range(0.95, 1.05) });
    this.gang = []; let id = 0;
    const mk = (d: SpawnDef, wave: number) => {
      const a = makeActor(400 + id++, 'suspect', d.name, d.x, d.z, d.role === 'boss' ? { skin: 0x8d5524, shirt: 0xf0f0f0, pants: 0x1c1c1c, hair: 0x111111, height: 1.04 } : look(GANG_CLOTH), d.hp ?? 80, 0);
      a.y = d.y; a.yaw = 0; a.look = d.role === 'boss' ? bits('hairShort', 'shortSleeve') : [bits('bandana', 'cap', 'shortSleeve'), bits('hairShort', 'shorts', 'shortSleeve'), bits('cap', 'hairShort'), bits('bandana', 'hairShort', 'stripes')][id % 4]; a.gear = [0x1c1c1c, 0x8a1c1c, 0x2c4a7a][id % 3]; // v0.7.4: visual de bandido (bandana, boné)
      const g = makeGangster(a, d.role, wave, d.hp ?? 80); this.gang.push(g); return g;
    };
    for (const d of L.ambush) mk(d, -1);
    for (const w of L.waves) for (const d of w.spawns) mk(d, w.id);
    // CP07: crime do morro define o efetivo (fração de cada onda; chefe e ao menos 1 por onda sempre ficam)
    const f = this.gangFrac ?? 1;
    if (f < 1) { const byWave = new Map<number, Gangster[]>(); for (const g of this.gang) if (!g.boss) byWave.set(g.wave, [...(byWave.get(g.wave) ?? []), g]);
      const drop = new Set<Gangster>(); for (const list of byWave.values()) { const keep = Math.max(1, Math.ceil(list.length * f)); list.slice(keep).forEach((g) => drop.add(g)); }
      this.gang = this.gang.filter((g) => !drop.has(g)); }
    this.suspects = this.gang;
    this.civs = L.civilians.map((c, i) => {
      const a = makeActor(500 + i, 'victim', c.name, c.x, c.z, look(CIV_CLOTH), 100, 0); a.y = c.y; a.pose = 'walk';
      return Object.assign(a, { attended: true, claimed: -1, civ: true as const, hide: { ...c.hide }, hidden: false, home: { x: c.x, z: c.z, y: c.y } });
    });
    this.victims = this.civs;
    this.ledger = this.addEvidence(L.compound.ledger.x, L.compound.ledger.y, L.compound.ledger.z, 'Contabilidade do tráfico');
    this.waves = L.waves.map(() => false); this.ambush = false; this.cp = -1; this.stage = 'briefing'; this.outcome = null; this.bossBroken = false; this.events = [];
    this.snap = null;
  }
  /** Gatilhos por posição (do jogador ou do blindado). inCar: está no blindado. */
  trigger(px: number, pz: number, inCar: boolean): void {
    const L = this.L; if (this.phase === 'done' || this.phase === 'failed') return;
    if (this.stage === 'briefing' && inCar) this.setStage('convoy');
    const inX = px > L.rect.x0 && px < L.rect.x1;
    if (!this.ambush && inX && pz < -116) { this.ambush = true; this.gang.filter((g) => g.wave === -1).forEach((g, i) => wakeG(g, 0.6 + i * 0.35)); this.events.push({ type: 'ambush', id: -1, name: 'Emboscada na estrada' }); }
    if (this.phase === 'dispatch' && pz < L.largo.z1 + 1 && inX) { this.phase = 'onsite'; this.note('Equipe na entrada da favela.'); this.setStage('climb'); }
    for (const w of L.waves) if (!this.waves[w.id] && pz < w.triggerZ && inX && this.phase === 'onsite') {
      this.waves[w.id] = true; this.gang.filter((g) => g.wave === w.id).forEach((g, i) => wakeG(g, 0.4 + i * 0.3)); this.events.push({ type: 'wave', id: w.id, name: w.name });
      if (w.id === L.waves.length - 1) this.setStage('boss');
    }
    for (const c of L.checkpoints) if (c.id > this.cp && pz < c.triggerZ && inX && this.phase === 'onsite' && !inCar) { this.cp = c.id; this.events.push({ type: 'checkpoint', id: c.id, name: c.name }); }
  }
  private setStage(s: MorroStage): void { if (this.stage === s) return; this.stage = s; this.events.push({ type: 'stage', id: 0, name: s }); }
  update(dt: number, px: number, pz: number, playerAlive: boolean): void {
    if (this.phase === 'done' || this.phase === 'failed') return;
    this.time += dt; void px; void pz;
    if (!playerAlive) { this.fail('Policial abatido: você foi incapacitado.'); return; }
    if (this.civs.some((v) => !v.vitals.alive)) { this.fail('Um morador foi morto.'); return; }
    if (this.conduct.unjustified >= FORCE_LIMIT) { this.fail('Uso excessivo da força.'); return; }
    const b = this.boss;
    if (b.state === 'escaped') { this.fail('O dono do morro fugiu.'); return; }
    if (!this.bossBroken && guardsDown(this.gang)) { this.bossBroken = true; this.events.push({ type: 'broken', id: 0, name: 'Seguranças fora de combate' }); this.note('Seguranças do dono fora de combate.'); }
    if (b.state === 'cuffed') this.outcome = 'capture'; else if (b.state === 'down') this.outcome = this.outcome === 'capture' ? 'capture' : 'kill';
    if (this.phase === 'onsite' && this.secured) { this.phase = 'report'; this.setStage('end'); this.note(this.outcome === 'capture' ? 'Dono do morro capturado.' : 'Dono do morro neutralizado.'); }
  }
  get secured(): boolean {
    const b = this.boss; if (!b || !(b.state === 'cuffed' || b.state === 'down')) return false;
    if (this.gang.some((g) => g.wave === this.L.waves.length - 1 && isThreat(g))) return false;
    return this.ledger.secured;
  }
  get gangLeft(): number { return this.gang.filter((g) => g.active && !isResolved(g) && g.state !== 'kneel' && g.state !== 'surrender').length; }
  objective(): { title: string; sub: string } {
    const b = this.boss;
    switch (this.phase) {
      case 'dispatch':
        if (this.stage === 'briefing') return { title: 'Operação: Morro do Cruzeiro', sub: 'Embarque no blindado da UOE (E) — a equipe sobe com você · T: posto de atirador' };
        return { title: 'Comboio até a entrada da favela', sub: 'Suba a estrada de acesso · barricadas: empurre com o blindado · atiradores nas lajes' };
      case 'onsite': {
        if (b.state === 'flee') return { title: 'O DONO ESTÁ FUGINDO!', sub: 'Intercepte-o nos fundos da casa (chegue a 3 m) ou dê voz de prisão (F)' };
        if (this.stage === 'boss') {
          if (b.state === 'kneel' || b.state === 'surrender' || b.state === 'stunned') return { title: 'Dono do morro rendido', sub: 'Algeme-o (segure E) · depois apreenda a contabilidade' };
          if ((b.state === 'cuffed' || b.state === 'down') && !this.ledger.secured) return { title: 'Casa do dono', sub: 'Apreenda a contabilidade do tráfico (E) na mesa' };
          return { title: 'Capturar ou neutralizar o dono do morro', sub: this.bossBroken ? 'Seguranças caíram: dê voz de prisão (F) ou use a granada de luz — ele pode fugir pelos fundos' : 'Arrombe o portão (E ou Tab → Empilhar) e neutralize os seguranças' };
        }
        const next = this.L.checkpoints.find((c) => c.id > this.cp);
        return { title: 'Subir o morro', sub: `${this.gangLeft} bandido(s) ativo(s) · moradores nas vielas: cuidado com a linha de tiro${next ? ` · próximo ponto: ${next.name}` : ''}` };
      }
      case 'report': return { title: this.outcome === 'capture' ? 'Dono do morro CAPTURADO' : 'Dono do morro NEUTRALIZADO', sub: 'Área segura · relatório pelo rádio em instantes' };
      case 'done': return { title: 'Operação concluída', sub: 'Volte à patrulha (menu) ou repita a operação' };
      case 'failed': return { title: 'Operação falhou', sub: this.failReason };
    }
  }
  score(): Score {
    const c = this.conduct, lines: string[] = []; const b = this.boss;
    const capture = b.state === 'cuffed', kill = b.state === 'down';
    lines.push(capture ? 'Desfecho: CAPTURA — dono do morro preso vivo' : kill ? 'Desfecho: NEUTRALIZAÇÃO — dono do morro abatido' : b.state === 'escaped' ? 'Desfecho: o dono do morro fugiu' : 'Desfecho: alvo não resolvido');
    const res = this.gang.filter((g) => !g.boss && (g.state === 'cuffed' || g.state === 'down')).length, arrested = this.gang.filter((g) => g.state === 'cuffed').length;
    const total = this.gang.length - 1; const objectives = Math.round((capture ? 22 : kill ? 14 : 0) + 8 * (res / Math.max(1, total)));
    lines.push(`Bandidos: ${arrested} preso(s), ${this.gang.filter((g) => g.state === 'down').length} neutralizado(s), ${this.gangLeft} ainda ativo(s)`);
    const civOk = this.civs.filter((v) => v.vitals.alive).length;
    const civilians = Math.max(0, Math.round((civOk / Math.max(1, this.civs.length)) * 30) - c.civiliansHurt * 15);
    lines.push(`Moradores: ${civOk}/${this.civs.length} ilesos${c.civiliansHurt ? ` · atingidos pela polícia: ${c.civiliansHurt}` : ''}`);
    const guns = this.evidence.filter((e) => e !== this.ledger); const evidence = (this.ledger.secured ? 10 : 0) + (guns.length ? Math.round((guns.filter((e) => e.secured).length / guns.length) * 10) : 10);
    lines.push(`Provas: contabilidade ${this.ledger.secured ? 'apreendida' : 'não apreendida'} · armas ${guns.filter((e) => e.secured).length}/${guns.length}`);
    const team = Math.max(0, 10 - c.botsDown * 3 - c.friendlyFire * 3); lines.push(`Equipe: ${c.botsDown} ferido(s), fogo amigo ${c.friendlyFire}`);
    const conduct = Math.max(0, 10 - c.unjustified * 4); lines.push(`Conduta: ${c.unjustified} uso(s) de força injustificado(s) (limite ${FORCE_LIMIT}), ${c.yells} comando(s) verbal(is)`);
    const bonus = this.phase !== 'failed' && capture && c.unjustified === 0 && c.civiliansHurt === 0 ? 10 : 0; if (bonus) lines.push('Bônus: captura sem abusos nem moradores feridos (+10)');
    const sum = objectives + civilians + evidence + team + conduct + bonus;
    const grade = this.phase === 'failed' ? 'F' : sum >= 100 ? 'S' : sum >= 85 ? 'A' : sum >= 70 ? 'B' : sum >= 50 ? 'C' : 'D';
    if (this.cp >= 0) lines.push(`Checkpoint alcançado: ${this.L.checkpoints[this.cp].name}`);
    return { objectives, civilians, evidence, team, conduct, bonus, total: sum, grade, lines };
  }
  /** Foto do estado ao chegar num checkpoint (restaurada em "Voltar ao checkpoint"). */
  snapshot(): MorroSnap {
    this.snap = { cp: this.cp, time: this.time, stage: this.stage, waves: [...this.waves], ambush: this.ambush, conduct: { ...this.conduct }, log: [...this.log],
      gang: this.gang.map((g) => ({ state: g.state, x: g.x, y: g.y, z: g.z, hp: g.vitals.hp, active: g.active, hasWeapon: g.hasWeapon, armed: g.armed, pose: g.pose, retreated: g.retreated, flankDone: g.flankDone, panicT: g.panicT })),
      civs: this.civs.map((v) => ({ x: v.x, y: v.y, z: v.z, hp: v.vitals.hp, hidden: v.hidden, hurt: !!v.hurtByPolice })), evidence: this.evidence.map((e) => ({ ...e })) };
    return this.snap;
  }
  restore(s: MorroSnap): void {
    this.attempt++; this.phase = 'onsite' as Phase; this.failReason = ''; this.reported = false; this.time = s.time; this.cp = s.cp; this.stage = s.stage; this.waves = [...s.waves]; this.ambush = s.ambush;
    this.conduct = { ...s.conduct }; this.log = [...s.log]; this.events = []; this.outcome = null; this.bossBroken = false;
    s.gang.forEach((a, i) => {
      const g = this.gang[i]; Object.assign(g, { state: a.state, x: a.x, y: a.y, z: a.z, active: a.active, hasWeapon: a.hasWeapon, armed: a.armed, pose: a.pose, retreated: a.retreated, flankDone: a.flankDone, panicT: a.panicT, path: null, pathGoal: null, goal: null, cover: null, coverT: 0, claimed: -1, stunT: 0, vy: 0, burst: 0, shotCd: 1.2, timer: 0 });
      g.vitals = new Vitals(g.vitals.maxHp, 0); g.vitals.hp = a.hp; if (a.state === 'fight' || a.state === 'flee') { g.state = 'alert'; g.reaction = 1.2 + i * 0.05; }
    });
    s.civs.forEach((c, i) => { const v = this.civs[i]; Object.assign(v, { x: c.x, y: c.y, z: c.z, hidden: c.hidden, hurtByPolice: c.hurt }); v.vitals = new Vitals(100, 0); v.vitals.hp = Math.max(1, c.hp); v.pose = c.hidden ? 'sit' : 'walk'; v.active = true; });
    this.evidence = s.evidence.map((e) => ({ ...e })); this.ledger = this.evidence.find((e) => e.label.startsWith('Contabilidade'))!;
    this.snap = s;
  }
}
function wakeG(g: Gangster, delay: number): void { if (!g.active && g.state === 'idle') { g.active = true; g.state = 'alert'; g.reaction = delay; } }
