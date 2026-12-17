/** CP06 · Carreira (GDD §05): XP e patentes, saldo pessoal (R$), orçamento da UOE (PR), reputação pública e
 *  avaliação institucional, progresso por ocorrência e estatísticas. Puro (sem DOM/Three), testado em tests/unit/cp06. */
import { type Loadout, DEFAULT_LOADOUT, sanitizeLoadout } from '../combat/loadout';
import { ITEM, OUTFITS } from './shop';
import { type Regions, newRegions, sanitizeRegions } from './regions';
import { START_HOUR, wrapHour } from '../world/daynight';
import { type SideProgress, sanitizeSide } from './side';
import { type CampaignState, newCampaign, sanitizeCampaign, chaptersDone, RANK_CHAPTERS } from '../campaign/campaign';

export const CAREER_VERSION = 4; // v1 = só o loadout em localStorage (CP03–CP05) · v2 = carreira (CP06) · v3 = + mundo (hora/dia) e índices regionais (CP07) · v4 = + campanha (CP08)
export const RANKS = [
  { id: 'recruta', name: 'Recruta', xp: 0, minEval: 0 },
  { id: 'operador', name: 'Operador', xp: 500, minEval: 40 },
  { id: 'especialista', name: 'Especialista', xp: 1500, minEval: 50 },
  { id: 'veterano', name: 'Veterano', xp: 3500, minEval: 60 },
  { id: 'lider', name: 'Líder', xp: 7000, minEval: 65 },
  { id: 'comandante', name: 'Comandante', xp: 12000, minEval: 70 },
] as const;
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';
export type Kind = 'abordagem' | 'perseguicao' | 'resistencia' | 'assalto' | 'morro' | 'evento' | 'campanha';
export const KINDS: Kind[] = ['abordagem', 'perseguicao', 'resistencia', 'assalto', 'morro', 'evento', 'campanha'];
export const COMPLEX: Record<Kind, 'simples' | 'complexa' | 'especial' | 'rua'> = { abordagem: 'simples', assalto: 'simples', perseguicao: 'complexa', resistencia: 'complexa', morro: 'especial', evento: 'rua', campanha: 'complexa' };
export interface KindProgress { done: number; failed: number; best: Grade | ''; bestTotal: number; captures: number; kills: number; }
export interface HistoryEntry { kind: Kind; grade: Grade; total: number; failed: boolean; outcome: string; xp: number; money: number; pr: number; rep: number; t: number; }
export interface CareerStats { completed: number; failed: number; arrests: number; neutralized: number; civiliansHurt: number; unjustified: number; shotsFired: number; playSeconds: number; shifts: number; rests: number; }
export interface Career {
  game: 'occ'; schemaVersion: number; created: number; updated: number; saves: number;
  profile: { name: string; callsign: string };
  loadout: Loadout; outfit: string;
  xp: number; rank: number; pendingRank: boolean;
  money: number; pr: number; reputation: number;
  owned: string[];
  progress: Record<Kind, KindProgress>;
  history: HistoryEntry[];
  stats: CareerStats;
  shift: { completed: number };
  safe: { place: 'batalhao' | 'residencia' };
  migratedFrom: number;
  /** CP07: relógio do mundo (hora 0–24, dia corrido) e índices por área */
  world: { hour: number; day: number };
  regions: Regions;
  /** CP08: progresso da campanha (missões, escolhas, confiança institucional, provas, final) */
  campaign: CampaignState;
  /** CP10: missões secundárias regionais (opcional: saves v4 antigos carregam sem ele) */
  side?: SideProgress;
}
export interface Conduct { unjustified: number; civiliansHurt: number; friendlyFire: number; botsDown: number; }
export interface Result { kind: Kind; grade: Grade; total: number; failed: boolean; conduct: Conduct; outcome?: 'capture' | 'kill' | null; arrests?: number; neutralized?: number; shots?: number; }
export interface Reward { xp: number; money: number; pr: number; rep: number; lines: string[]; rankUp: number | null; pending: boolean; }

const emptyProgress = (): KindProgress => ({ done: 0, failed: 0, best: '', bestTotal: 0, captures: 0, kills: 0 });
export function newCareer(now = Date.now(), loadout: Loadout = DEFAULT_LOADOUT): Career {
  return {
    game: 'occ', schemaVersion: CAREER_VERSION, created: now, updated: now, saves: 0,
    profile: { name: 'Operador', callsign: 'UOE-01' }, loadout: { ...loadout }, outfit: 'farda',
    xp: 0, rank: 0, pendingRank: false, money: 1000, pr: 100, reputation: 50, owned: [],
    progress: Object.fromEntries(KINDS.map((k) => [k, emptyProgress()])) as Record<Kind, KindProgress>,
    history: [], stats: { completed: 0, failed: 0, arrests: 0, neutralized: 0, civiliansHurt: 0, unjustified: 0, shotsFired: 0, playSeconds: 0, shifts: 0, rests: 0 },
    shift: { completed: 0 }, safe: { place: 'batalhao' }, migratedFrom: 0,
    world: { hour: START_HOUR, day: 1 }, regions: newRegions(), campaign: newCampaign(),
  };
}

// ---------- recompensas (GDD §05: R$ 100–200 simples, 300–600 complexa; 10–30 PR; XP não vem de mortes) ----------
const GR: Grade[] = ['S', 'A', 'B', 'C', 'D', 'F'];
const XP_BASE: Record<Grade, number> = { S: 260, A: 200, B: 150, C: 100, D: 60, F: 0 };
const XP_MUL = { simples: 1, complexa: 1.5, especial: 3, rua: 0.5 };
const PAY: Record<'simples' | 'complexa' | 'especial' | 'rua', Record<Grade, number>> = {
  rua: { S: 120, A: 100, B: 80, C: 60, D: 40, F: 0 },
  simples: { S: 200, A: 180, B: 150, C: 120, D: 100, F: 0 },
  complexa: { S: 600, A: 520, B: 420, C: 340, D: 300, F: 0 },
  especial: { S: 600, A: 560, B: 480, C: 400, D: 300, F: 0 },
};
const PR_BY: Record<Grade, number> = { S: 30, A: 25, B: 20, C: 15, D: 10, F: 0 };
const REP_BY: Record<Grade, number> = { S: 4, A: 3, B: 2, C: 1, D: 0, F: -2 };
export const PENALTY = { unjustified: 50, civiliansHurt: 75, friendlyFire: 40, botsDown: 20 };

export function computeReward(r: Result): Omit<Reward, 'rankUp' | 'pending'> {
  const cx = COMPLEX[r.kind]; const lines: string[] = []; const c = r.conduct;
  let xp = Math.round(XP_BASE[r.grade] * XP_MUL[cx]);
  if (xp) lines.push(`Avaliação ${r.grade} (${cx}): +${xp} XP`);
  if (r.kind === 'morro' && !r.failed && r.outcome === 'capture') { xp += 100; lines.push('Captura do alvo (sem matar): +100 XP'); }
  const pen = c.unjustified * PENALTY.unjustified + c.civiliansHurt * PENALTY.civiliansHurt + c.friendlyFire * PENALTY.friendlyFire + c.botsDown * PENALTY.botsDown;
  if (pen) { xp -= pen; lines.push(`Sanções de conduta: −${pen} XP (${c.unjustified} força injustificada · ${c.civiliansHurt} civil ferido · ${c.friendlyFire} fogo amigo · ${c.botsDown} colega ferido)`); }
  const money = r.failed ? 0 : PAY[cx][r.grade]; const pr = r.failed ? 0 : Math.round(PR_BY[r.grade] * (cx === 'rua' ? 0.5 : 1));
  if (money) lines.push(`Gratificação: +R$ ${money}`); if (pr) lines.push(`Orçamento da UOE: +${pr} PR`);
  const rep = REP_BY[r.failed ? 'F' : r.grade] - c.unjustified * 3 - c.civiliansHurt * 4;
  if (rep) lines.push(`Reputação pública: ${rep > 0 ? '+' : ''}${rep}`);
  return { xp, money, pr, rep, lines };
}
/** Avaliação institucional: média das últimas 10 notas (0–100); sem histórico = 50. */
export function evaluation(c: Career): number {
  const h = c.history.slice(-10); if (!h.length) return 50;
  return Math.round(h.reduce((s, e) => s + (e.failed ? 0 : Math.min(100, e.total)), 0) / h.length);
}
export function rankForXp(xp: number): number { let r = 0; RANKS.forEach((k, i) => { if (xp >= k.xp) r = i; }); return r; }
/** Patente efetiva: XP + avaliação mínima (GDD: "depende também de avaliações mínimas"). Nunca rebaixa. */
export function eligibleRank(c: Career): number { const ev = evaluation(c); const ch = chaptersDone(c.campaign); let r = c.rank; for (let i = c.rank + 1; i < RANKS.length; i++) { if (c.xp >= RANKS[i].xp && ev >= RANKS[i].minEval && ch >= RANK_CHAPTERS[i]) r = i; else break; } return r; }
/** CP08: patente máxima pelos atos concluídos da campanha. */
export function rankCapByChapters(c: Career): number { const ch = chaptersDone(c.campaign); let r = 0; RANK_CHAPTERS.forEach((need, i) => { if (ch >= need) r = i; }); return r; }
export function applyResult(c: Career, r: Result, now = Date.now()): Reward {
  const w = computeReward(r);
  c.xp = Math.max(0, c.xp + w.xp); c.money += w.money; c.pr += w.pr; c.reputation = Math.max(0, Math.min(100, c.reputation + w.rep));
  const p = c.progress[r.kind];
  if (r.failed) { p.failed++; c.stats.failed++; } else {
    p.done++; c.stats.completed++; c.shift.completed++;
    if (!p.best || GR.indexOf(r.grade) < GR.indexOf(p.best as Grade) || (r.grade === p.best && r.total > p.bestTotal)) { p.best = r.grade; p.bestTotal = Math.max(p.bestTotal, r.total); }
    if (r.outcome === 'capture') p.captures++; if (r.outcome === 'kill') p.kills++;
  }
  c.stats.arrests += r.arrests ?? 0; c.stats.neutralized += r.neutralized ?? 0; c.stats.civiliansHurt += r.conduct.civiliansHurt; c.stats.unjustified += r.conduct.unjustified; c.stats.shotsFired += r.shots ?? 0;
  c.history.push({ kind: r.kind, grade: r.grade, total: r.total, failed: r.failed, outcome: r.outcome ?? '', xp: w.xp, money: w.money, pr: w.pr, rep: w.rep, t: now });
  if (c.history.length > 30) c.history.splice(0, c.history.length - 30);
  const before = c.rank; const er = eligibleRank(c); c.rank = er;
  c.pendingRank = rankForXp(c.xp) > c.rank;
  return { ...w, rankUp: er > before ? er : null, pending: c.pendingRank };
}
export function nextRankInfo(c: Career): { name: string; xp: number; need: number; minEval: number; chapters: number } | null {
  const n = RANKS[c.rank + 1]; return n ? { name: n.name, xp: n.xp, need: Math.max(0, n.xp - c.xp), minEval: n.minEval, chapters: RANK_CHAPTERS[c.rank + 1] } : null;
}
/** Fim de turno (descanso na residência): R$ 250 se concluiu ao menos uma ocorrência no turno. */
export function endShift(c: Career): number { if (c.shift.completed < 1) return 0; c.shift.completed = 0; c.money += 250; c.stats.shifts++; return 250; }

// ---------- loja ----------
export function owns(c: Career, id: string): boolean { return c.owned.includes(id); }
export type BuyCheck = 'ok' | 'owned' | 'rank' | 'funds' | 'unknown';
export function canBuy(c: Career, id: string): BuyCheck {
  const it = ITEM[id]; if (!it) return 'unknown'; if (!it.consumable && owns(c, id)) return 'owned';
  if (c.rank < it.rank) return 'rank'; if ((it.currency === 'PR' ? c.pr : c.money) < it.price) return 'funds'; return 'ok';
}
export function buy(c: Career, id: string): BuyCheck {
  const k = canBuy(c, id); if (k !== 'ok') return k; const it = ITEM[id];
  if (it.currency === 'PR') c.pr -= it.price; else c.money -= it.price; if (!it.consumable) c.owned.push(id); return 'ok';
}
// ---------- equipamento permitido pela carreira ----------
export function caps(c: Career): { flash: number; med: number } { return { flash: owns(c, 'gl_extra') ? 3 : 2, med: owns(c, 'kit_extra') ? 3 : 2 }; }
export function allowedPrimary(c: Career): Loadout['primary'][] { const r: Loadout['primary'][] = ['cr5']; if (owns(c, 'sm7')) r.push('sm7'); if (owns(c, 'm12')) r.push('m12'); r.push('nenhuma'); return r; }
export function allowedArmor(c: Career): Loadout['armor'][] { return owns(c, 'colete_pesado') ? ['leve', 'pesado', 'nenhum'] : ['leve', 'nenhum']; }
export function allowedProfiles(c: Career): Loadout['profile'][] { return owns(c, 'atendimento') ? ['apoio', 'atendimento'] : ['apoio']; }
export function allowedOutfits(c: Career): string[] { return OUTFITS.filter((o) => o.id === 'farda' || owns(c, o.id)).map((o) => o.id); }
/** Ajusta o loadout ao que a carreira libera (itens não comprados voltam ao padrão). */
export function fitLoadout(c: Career, l: Loadout): Loadout {
  const o = { ...l }; const cp = caps(c);
  if (!allowedPrimary(c).includes(o.primary)) o.primary = 'cr5';
  if (!allowedArmor(c).includes(o.armor)) o.armor = 'leve';
  if (!allowedProfiles(c).includes(o.profile)) o.profile = 'apoio';
  o.flashbangs = Math.max(0, Math.min(cp.flash, o.flashbangs)); o.medkits = Math.max(0, Math.min(cp.med, o.medkits)); return o;
}
export const onDuty = (c: Career): boolean => !OUTFITS.find((o) => o.id === c.outfit)?.civil;
export const spreadMul = (c: Career): number => (owns(c, 'treino_tiro') ? 0.85 : 1);

// ---------- validação e migração ----------
const num = (v: unknown, d: number, lo = -Infinity, hi = Infinity) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const str = (v: unknown, d: string, max = 32) => (typeof v === 'string' ? v.slice(0, max) : d);
export class SaveError extends Error {}
/** Converte qualquer versão conhecida para a atual (v1: só loadout; v2: carreira). Lança SaveError se não for um save válido. */
export function migrate(raw: unknown, now = Date.now()): Career {
  if (!raw || typeof raw !== 'object') throw new SaveError('Arquivo vazio ou inválido');
  const r = raw as Record<string, unknown>; const v = num(r.schemaVersion, 0);
  if (v > CAREER_VERSION) throw new SaveError(`Save de versão mais nova (${v}); atualize o jogo`);
  if (v === 1 && !('game' in r)) { // CP03–CP05: só o loadout
    const l = sanitizeLoadout(r); const c = newCareer(now, l); c.migratedFrom = 1;
    // direitos adquiridos: o que já estava equipado continua liberado
    if (l.primary === 'sm7') c.owned.push('sm7'); if (l.armor === 'pesado') c.owned.push('colete_pesado'); if (l.profile === 'atendimento') c.owned.push('atendimento');
    return c;
  }
  if (r.game !== 'occ' || (v !== 2 && v !== 3 && v !== 4)) throw new SaveError('Não é um save de Operação: Cidade em Conflito');
  const c = sanitizeCareer(r, now); if (v === 2) c.migratedFrom = Math.max(c.migratedFrom, 2); // v2 → v3: mundo e regiões com valores iniciais
  if (v === 3) c.migratedFrom = Math.max(c.migratedFrom, 3); // v3 → v4: campanha começa do Ato I (carreira preservada)
  return c;
}
export function sanitizeCareer(r: Record<string, unknown>, now = Date.now()): Career {
  const c = newCareer(num(r.created, now)); c.updated = num(r.updated, now); c.saves = num(r.saves, 0, 0);
  const pf = (r.profile ?? {}) as Record<string, unknown>; c.profile = { name: str(pf.name, 'Operador'), callsign: str(pf.callsign, 'UOE-01', 12) };
  c.owned = Array.isArray(r.owned) ? [...new Set(r.owned.filter((x): x is string => typeof x === 'string' && x in ITEM && !ITEM[x].consumable))] : [];
  c.xp = Math.round(num(r.xp, 0, 0, 1e7)); c.money = Math.round(num(r.money, 1000, -1e7, 1e8)); c.pr = Math.round(num(r.pr, 100, 0, 1e6)); c.reputation = num(r.reputation, 50, 0, 100);
  const hs = Array.isArray(r.history) ? r.history : [];
  c.history = hs.slice(-30).filter((e) => e && typeof e === 'object' && KINDS.includes((e as HistoryEntry).kind)).map((e) => { const h = e as HistoryEntry; return { kind: h.kind, grade: GR.includes(h.grade) ? h.grade : 'F', total: num(h.total, 0, 0, 200), failed: !!h.failed, outcome: str(h.outcome, ''), xp: num(h.xp, 0), money: num(h.money, 0), pr: num(h.pr, 0), rep: num(h.rep, 0), t: num(h.t, now) }; });
  const pr = (r.progress ?? {}) as Record<string, Partial<KindProgress>>;
  for (const k of KINDS) { const p = pr[k] ?? {}; c.progress[k] = { done: num(p.done, 0, 0), failed: num(p.failed, 0, 0), best: GR.includes(p.best as Grade) ? p.best as Grade : '', bestTotal: num(p.bestTotal, 0, 0, 200), captures: num(p.captures, 0, 0), kills: num(p.kills, 0, 0) }; }
  const st = (r.stats ?? {}) as Partial<CareerStats>; for (const k of Object.keys(c.stats) as (keyof CareerStats)[]) c.stats[k] = num(st[k], 0, 0);
  c.shift = { completed: num((r.shift as { completed?: number })?.completed, 0, 0, 99) };
  c.safe = { place: (r.safe as { place?: string })?.place === 'residencia' ? 'residencia' : 'batalhao' };
  c.migratedFrom = num(r.migratedFrom, 0);
  const w = (r.world ?? {}) as { hour?: number; day?: number }; c.world = { hour: wrapHour(num(w.hour, START_HOUR)), day: Math.round(num(w.day, 1, 1, 1e6)) };
  c.regions = sanitizeRegions(r.regions);
  c.campaign = sanitizeCampaign(r.campaign);
  c.side = sanitizeSide(r.side);
  const rk = Math.round(num(r.rank, 0, 0, RANKS.length - 1)); c.rank = Math.min(rk, rankForXp(c.xp)); /* patente já conquistada antes da campanha é preservada (só promoções novas exigem atos) */ c.pendingRank = rankForXp(c.xp) > c.rank;
  c.loadout = fitLoadout(c, sanitizeLoadout(r.loadout));
  c.outfit = allowedOutfits(c).includes(r.outfit as string) ? r.outfit as string : 'farda';
  return c;
}
export function exportCareer(c: Career): string { return JSON.stringify({ ...c, exportedAt: new Date().toISOString() }, null, 1); }
export function importCareer(json: string, now = Date.now()): Career { let raw: unknown; try { raw = JSON.parse(json); } catch { throw new SaveError('JSON inválido'); } return migrate(raw, now); }
