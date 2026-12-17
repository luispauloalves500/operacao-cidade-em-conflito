/** CP07 — índices regionais (puro). Cada área tem criminalidade, confiança da população e presença policial (0–100).
 *  Mudam com o resultado das ocorrências e derivam com o tempo; afetam eventos, pedestres e o efetivo do morro. */
export type RegionId = 'centro' | 'vila_nova' | 'jardim' | 'porto' | 'industrial' | 'morro' | 'aurora';
export interface RegionIdx { crime: number; trust: number; presence: number; }
export type Regions = Record<RegionId, RegionIdx>;
export const REGION_IDS: RegionId[] = ['centro', 'vila_nova', 'jardim', 'porto', 'industrial', 'morro', 'aurora']; // v0.7.5: Jardim Aurora (saves antigos ganham o índice base ao carregar)
export const REGION_LABEL: Record<RegionId, string> = { centro: 'Centro Velho', vila_nova: 'Vila Nova', jardim: 'Jardim Esperança', porto: 'Beira-Porto', industrial: 'Setor Industrial (Sul)', morro: 'Morro do Cruzeiro', aurora: 'Jardim Aurora (Oeste)' };
const BASE: Regions = {
  centro: { crime: 45, trust: 55, presence: 40 }, vila_nova: { crime: 35, trust: 60, presence: 35 }, jardim: { crime: 50, trust: 50, presence: 30 },
  porto: { crime: 55, trust: 45, presence: 30 }, industrial: { crime: 60, trust: 40, presence: 20 }, morro: { crime: 85, trust: 20, presence: 10 },
  aurora: { crime: 65, trust: 35, presence: 15 },
};
export const clamp100 = (v: number): number => Math.max(0, Math.min(100, Math.round(v * 10) / 10));
export function newRegions(): Regions { const r = {} as Regions; for (const id of REGION_IDS) r[id] = { ...BASE[id] }; return r; }
export function sanitizeRegions(raw: unknown): Regions {
  const r = newRegions(); const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Partial<RegionIdx>>;
  for (const id of REGION_IDS) { const v = o[id]; if (!v || typeof v !== 'object') continue; for (const k of ['crime', 'trust', 'presence'] as const) if (typeof v[k] === 'number' && isFinite(v[k] as number)) r[id][k] = clamp100(v[k] as number); }
  return r;
}
/** Área de um ponto do mundo. B = metade do lado do bairro central. */
export function regionAt(x: number, z: number, B = 112): RegionId {
  if (z < -B - 2) return 'morro';
  if (x < -B) return 'aurora'; // v0.7.5: Estrada da Aurora e Jardim Aurora (oeste)
  if (z > B) return 'industrial';
  if (x > B) return 'porto'; // v0.7.3: a Orla do Porto (setor a leste) conta como Beira-Porto
  return z < 0 ? (x < 0 ? 'centro' : 'vila_nova') : (x < 0 ? 'jardim' : 'porto');
}
export interface Outcome { ok: boolean; grade: string; captured: number; killed: number; civHurt: number; unjustified: number; special?: boolean; }
/** Efeito de uma ocorrência/evento na área. Retorna o delta aplicado (para o relatório). */
export function applyOutcome(regs: Regions, id: RegionId, o: Outcome): RegionIdx {
  const g = { S: 1.4, A: 1.15, B: 0.9, C: 0.6, D: 0.3 }[o.grade] ?? 0.5; const sp = o.special ? 2.2 : 1;
  const d: RegionIdx = { crime: 0, trust: 0, presence: 4 * sp };
  if (o.ok) { d.crime -= (4 * g + o.captured * 1.5 + o.killed * 0.8) * sp; d.trust += (3 * g + o.captured * 0.5) * sp; }
  else { d.crime += 4; d.trust -= 3; }
  d.trust -= o.civHurt * 6 + o.unjustified * 4 + o.killed * 0.6;
  const r = regs[id]; r.crime = clamp100(r.crime + d.crime); r.trust = clamp100(r.trust + d.trust); r.presence = clamp100(r.presence + d.presence);
  // vizinhança sente um pouco (o crime migra para onde não há polícia)
  if (o.ok) for (const k of REGION_IDS) if (k !== id && k !== 'morro') regs[k].crime = clamp100(regs[k].crime + 0.4);
  return d;
}
/** Deriva por hora de jogo: presença cai; crime sobe onde a presença é baixa (e cai devagar onde é alta). */
export function drift(regs: Regions, hours: number): void {
  for (const id of REGION_IDS) {
    const r = regs[id]; const b = BASE[id];
    r.presence = clamp100(r.presence + (b.presence - r.presence) * Math.min(1, 0.08 * hours));
    r.crime = clamp100(r.crime + (r.presence < 25 ? 0.3 : r.presence > 60 ? -0.2 : 0.05) * hours);
    r.trust = clamp100(r.trust + (b.trust - r.trust) * Math.min(1, 0.01 * hours));
  }
}
/** Pedestres: raio de fuga ao ouvir tiros e chance de se afastar do policial (confiança baixa = mais medo). */
export function pedReaction(r: RegionIdx): { alarmMul: number; wary: number } { return { alarmMul: 0.75 + (100 - r.trust) / 160, wary: Math.max(0, (50 - r.trust) / 50) }; }
/** Morro: fração do efetivo de bandidos em campo (crime 100 → todos; crime 0 → 55%). */
export function gangFraction(r: RegionIdx): number { return 0.55 + 0.45 * (r.crime / 100); }
/** Intervalo entre chamados (s): mais crime = rádio mais movimentado. */
export function dispatchDelay(r: RegionIdx, base = 8): number { return Math.max(4, base * (1.3 - r.crime / 100)); }
export function tierLabel(v: number, inv = false): string { const x = inv ? 100 - v : v; return x >= 75 ? 'muito alta' : x >= 55 ? 'alta' : x >= 35 ? 'média' : x >= 15 ? 'baixa' : 'muito baixa'; }
