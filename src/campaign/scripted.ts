/** CP08 · Ocorrência roteirizada da campanha: os mesmos sistemas das ocorrências (suspeitos, rendição, revista,
 *  algemas, vítimas, provas, pontuação), mas com elenco, provas e condição de conclusão definidos pela missão.
 *  Posições relativas à fachada do local (o = metros para fora, t = ao longo) ou absolutas (x,z). Puro. */
import { Occurrence, type EncKind } from '../missions/occurrence';
import type { Incident } from '../world/layout';
import { makeActor } from '../ai/tactical';
import { makeSuspect, type Suspect } from '../ai/suspects';
import type { Victim } from '../ai/squad';
import { Rng } from '../util/rng';

export type Pos = { o: number; t: number } | { x: number; z: number };
export interface SuspectSpec { name: string; at: Pos; armed?: boolean; aggr?: number; hidden?: boolean; escapeR?: number; holdCuff?: boolean; yaw?: number; ground?: number; }
export interface VictimSpec { name: string; at: Pos; tag?: string; sit?: boolean; attended?: boolean; ground?: number; hurt?: number; }
export interface EvidenceSpec { label: string; at: Pos; ground?: number; }
export interface ScriptSpec {
  name: string; site: Incident; base?: Extract<EncKind, 'assalto' | 'abordagem'>; seed?: number;
  suspects: SuspectSpec[]; victims?: VictimSpec[]; evidence?: EvidenceSpec[];
  failOnEscape?: boolean; arriveR?: number; goText?: string;
  /** conclusão própria (padrão: todos resolvidos, provas apreendidas, vítimas atendidas) */ secured?: (o: ScriptedOcc) => boolean;
}
const SKIN = [0x8d5524, 0xc68642, 0xe0ac69, 0x5c3a1e, 0xf1c27d, 0x3b2414];
const CLOTH = [0x7a1f1f, 0x2c3e50, 0x5d6d3a, 0x1c1c1c, 0x8a6d3b, 0x4a235a, 0x9c640c, 0x355c7d];
export type CampVictim = Victim & { tag?: string };

export class ScriptedOcc extends Occurrence {
  spec!: ScriptSpec;
  constructor(spec: ScriptSpec, ground = 0.15) {
    super(spec.site, spec.seed ?? 4242, ground, spec.base ?? 'assalto');
    this.spec = spec; (this as { name: string }).name = spec.name; this.reset();
  }
  pos(p: Pos): { x: number; z: number } { return 'o' in p ? this.at(p.o, p.t) : { x: p.x, z: p.z }; }
  override reset(): void {
    super.reset(); const sp = this.spec; if (!sp) return; // chamado pelo construtor da base antes do roteiro existir
    const r = new Rng((sp.seed ?? 4242) * 7 + 1); const look = () => ({ skin: r.pick(SKIN), shirt: r.pick(CLOTH), pants: r.pick(CLOTH), hair: 0x1a1410, height: r.range(0.95, 1.05) });
    const face = Math.atan2(this.site.nx, this.site.nz); const vr = new Rng((sp.seed ?? 4242) * 31 + this.attempt * 7 + 3);
    this.suspects = sp.suspects.map((d, i) => {
      const p = this.pos(d.at); const a = makeActor(400 + i, 'suspect', d.name, p.x, p.z, look(), 100, 0); a.y = d.ground ?? this.ground; a.yaw = d.yaw ?? face + Math.PI * (0.3 + i * 0.7); a.armed = !!d.armed;
      const s: Suspect = makeSuspect(a, d.aggr ?? (d.armed ? 0.6 : 0.2), !!d.armed); s.escapeR = d.escapeR ?? 70; s.holdCuff = d.holdCuff ?? !d.armed;
      s.hidden = d.hidden ?? (!d.armed && sp.base === 'abordagem' ? vr.next() < 0.5 : false); return s;
    });
    this.victims = (sp.victims ?? []).map((d, i) => {
      const p = this.pos(d.at); const a = makeActor(500 + i, 'victim', d.name, p.x, p.z, look(), 100, 0); a.y = d.ground ?? this.ground; a.pose = d.sit === false ? 'walk' : 'sit'; a.yaw = face + Math.PI;
      if (d.hurt) a.vitals.hp = d.hurt; return Object.assign(a, { attended: !!d.attended, claimed: -1, tag: d.tag }) as CampVictim;
    });
    for (const e of sp.evidence ?? []) { const p = this.pos(e.at); this.addEvidence(p.x, e.ground ?? this.ground, p.z, e.label); }
  }
  override get failOnEscape(): boolean { return this.spec?.failOnEscape ?? false; }
  override get secured(): boolean { const sp = this.spec; if (sp?.secured) return sp.secured(this); if (!this.suspects.length) return this.evidencePending === 0 && this.victimsPending === 0; return super.secured; }
  override update(dt: number, px: number, pz: number, playerAlive: boolean): void {
    const r = this.spec?.arriveR; if (r && this.phase === 'dispatch' && Math.hypot(px - this.sx, pz - this.sz) < r) { this.phase = 'onsite'; this.note('Equipe chegou ao local.'); }
    super.update(dt, px, pz, playerAlive);
  }
  override objective(): { title: string; sub: string } {
    if (this.phase === 'dispatch') return { title: this.name, sub: this.spec?.goText ?? 'Siga o GPS até o local' };
    const o = super.objective(); return { title: this.phase === 'onsite' ? this.name : o.title, sub: o.sub };
  }
}
