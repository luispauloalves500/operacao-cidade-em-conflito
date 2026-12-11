import { describe, it, expect } from 'vitest';
import { newCareer, applyResult, computeReward, rankForXp, eligibleRank, evaluation, buy, canBuy, fitLoadout, allowedPrimary, endShift, migrate, importCareer, exportCareer, SaveError, RANKS, CAREER_VERSION, onDuty, spreadMul, type Result } from '../../src/career/career';
import { SaveManager, MemoryKV, KEY, BACKUP } from '../../src/career/save';
import { SHOP } from '../../src/career/shop';
import { DEFAULT_LOADOUT } from '../../src/combat/loadout';
import { generateLayout } from '../../src/world/layout';

const clean = { unjustified: 0, civiliansHurt: 0, friendlyFire: 0, botsDown: 0 };
const res = (o: Partial<Result> = {}): Result => ({ kind: 'assalto', grade: 'A', total: 88, failed: false, conduct: { ...clean }, ...o });
const legacy = (v: Record<string, string>) => ({ getItem: (k: string) => v[k] ?? null });

describe('CP06 · carreira: XP, patentes e economias', () => {
  it('carreira nova segue o GDD (R$ 1.000, 100 PR, recruta)', () => {
    const c = newCareer(1); expect(c.money).toBe(1000); expect(c.pr).toBe(100); expect(c.rank).toBe(0); expect(c.xp).toBe(0); expect(c.schemaVersion).toBe(CAREER_VERSION);
    expect(RANKS.map((r) => r.xp)).toEqual([0, 500, 1500, 3500, 7000, 12000]);
  });
  it('recompensas por nota e complexidade dentro das faixas do GDD', () => {
    const s = computeReward(res({ grade: 'S' })), d = computeReward(res({ grade: 'D' }));
    expect(s.money).toBe(200); expect(d.money).toBe(100); expect(s.pr).toBe(30); expect(d.pr).toBe(10);
    const cx = computeReward(res({ kind: 'perseguicao', grade: 'S' })); expect(cx.money).toBe(600); expect(computeReward(res({ kind: 'resistencia', grade: 'D' })).money).toBe(300);
    expect(cx.xp).toBeGreaterThan(s.xp); expect(computeReward(res({ kind: 'morro', grade: 'S' })).xp).toBeGreaterThan(cx.xp);
  });
  it('captura do dono do morro rende mais XP que neutralização', () => {
    expect(computeReward(res({ kind: 'morro', grade: 'A', outcome: 'capture' })).xp).toBe(computeReward(res({ kind: 'morro', grade: 'A', outcome: 'kill' })).xp + 100);
  });
  it('sanções de conduta reduzem XP e reputação; falha não paga', () => {
    const ok = computeReward(res()), bad = computeReward(res({ conduct: { ...clean, unjustified: 2, civiliansHurt: 1 } }));
    expect(ok.xp - bad.xp).toBe(2 * 50 + 75); expect(bad.rep).toBeLessThan(ok.rep);
    const f = computeReward(res({ grade: 'F', failed: true, conduct: { ...clean, unjustified: 3 } })); expect(f.money).toBe(0); expect(f.pr).toBe(0); expect(f.xp).toBeLessThan(0);
    const c = newCareer(); applyResult(c, res({ grade: 'F', failed: true, conduct: { ...clean, unjustified: 3 } })); expect(c.xp).toBe(0); expect(c.stats.failed).toBe(1);
  });
  it('promoção por XP + avaliação mínima; nunca rebaixa', () => {
    expect(rankForXp(499)).toBe(0); expect(rankForXp(500)).toBe(1); expect(rankForXp(12000)).toBe(5);
    const c = newCareer(); const r1 = applyResult(c, res({ kind: 'morro', grade: 'S', total: 101, outcome: 'capture' })); // 880 XP
    expect(c.xp).toBe(880); expect(r1.rankUp).toBe(1); expect(c.rank).toBe(1);
    const p = newCareer(); p.xp = 1490; p.rank = 1; for (let i = 0; i < 5; i++) p.history.push({ kind: 'assalto', grade: 'D', total: 30, failed: false, outcome: '', xp: 0, money: 0, pr: 0, rep: 0, t: 0 });
    const r2 = applyResult(p, res({ grade: 'D', total: 30 })); expect(p.xp).toBeGreaterThanOrEqual(1500); expect(evaluation(p)).toBeLessThan(50); expect(p.rank).toBe(1); expect(r2.pending).toBe(true);
    p.history = []; expect(eligibleRank(p)).toBe(1); /* CP08: Especialista exige o Ato I */ for (const id of ['m01', 'm02', 'm03', 'm04'] as const) p.campaign.done[id] = { grade: 'B', total: 75, plays: 1, best: 75 }; expect(eligibleRank(p)).toBe(2);
    applyResult(p, res({ grade: 'F', failed: true, conduct: { ...clean, unjustified: 3 } })); expect(p.rank).toBeGreaterThanOrEqual(1);
  });
  it('progresso por ocorrência guarda a melhor nota e o turno paga R$ 250', () => {
    const c = newCareer(); applyResult(c, res({ grade: 'B', total: 75 })); applyResult(c, res({ grade: 'A', total: 88 })); applyResult(c, res({ grade: 'C', total: 60 }));
    expect(c.progress.assalto).toMatchObject({ done: 3, best: 'A', bestTotal: 88 }); expect(c.history).toHaveLength(3);
    const m = c.money; expect(endShift(c)).toBe(250); expect(c.money).toBe(m + 250); expect(endShift(c)).toBe(0);
  });
});

describe('CP06 · loja e equipamento liberado', () => {
  it('compra com a moeda certa, respeita patente e saldo', () => {
    const c = newCareer(); expect(canBuy(c, 'sm7')).toBe('rank'); expect(allowedPrimary(c)).not.toContain('sm7');
    c.rank = 1; expect(buy(c, 'sm7')).toBe('ok'); expect(c.pr).toBe(60); expect(c.money).toBe(1000); expect(allowedPrimary(c)).toContain('sm7'); expect(buy(c, 'sm7')).toBe('owned');
    expect(buy(c, 'civil_casual')).toBe('ok'); expect(c.money).toBe(920); expect(c.pr).toBe(60);
    expect(buy(c, 'colete_pesado')).toBe('ok'); expect(buy(c, 'motor')).toBe('funds');
    expect(buy(c, 'manutencao')).toBe('ok'); expect(buy(c, 'manutencao')).toBe('funds'); expect(c.owned).not.toContain('manutencao');
    expect(SHOP.every((i) => i.price > 0)).toBe(true);
  });
  it('loadout é ajustado ao que a carreira libera (capacidade de granadas/kits)', () => {
    const c = newCareer(); const l = fitLoadout(c, { ...DEFAULT_LOADOUT, primary: 'sm7', armor: 'pesado', flashbangs: 3, medkits: 3, profile: 'atendimento' });
    expect(l).toMatchObject({ primary: 'cr5', armor: 'leve', flashbangs: 2, medkits: 2, profile: 'apoio' });
    c.owned.push('gl_extra', 'kit_extra'); expect(fitLoadout(c, { ...DEFAULT_LOADOUT, flashbangs: 3, medkits: 3 })).toMatchObject({ flashbangs: 3, medkits: 3 });
  });
  it('roupa civil = folga; treinamento reduz dispersão', () => {
    const c = newCareer(); expect(onDuty(c)).toBe(true); c.outfit = 'civil_casual'; expect(onDuty(c)).toBe(false);
    expect(spreadMul(c)).toBe(1); c.owned.push('treino_tiro'); expect(spreadMul(c)).toBe(0.85);
  });
});

describe('CP06 · save versionado, migração e exportar/importar', () => {
  it('migra o loadout antigo (v1) mantendo o que estava equipado', () => {
    const c = migrate({ schemaVersion: 1, primary: 'sm7', armor: 'pesado', flashbangs: 1, medkits: 2, profile: 'atendimento' });
    expect(c.migratedFrom).toBe(1); expect(c.loadout.primary).toBe('sm7'); expect(c.owned).toEqual(expect.arrayContaining(['sm7', 'colete_pesado', 'atendimento'])); expect(c.money).toBe(1000);
  });
  it('rejeita arquivos inválidos e versões futuras', () => {
    expect(() => importCareer('{nope')).toThrow(SaveError); expect(() => importCareer('{"game":"outro","schemaVersion":2}')).toThrow(SaveError);
    expect(() => importCareer(JSON.stringify({ game: 'occ', schemaVersion: 99 }))).toThrow(/mais nova/);
  });
  it('exportar → importar preserva a carreira e saneia valores', () => {
    const c = newCareer(5); c.rank = 1; buy(c, 'sm7'); applyResult(c, res({ kind: 'perseguicao', grade: 'S', total: 95 })); c.loadout.primary = 'sm7'; c.outfit = 'farda';
    const back = importCareer(exportCareer(c)); expect(back.xp).toBe(c.xp); expect(back.money).toBe(c.money); expect(back.pr).toBe(c.pr); expect(back.owned).toEqual(c.owned); expect(back.loadout.primary).toBe('sm7'); expect(back.progress.perseguicao.best).toBe('S');
    const hacked = importCareer(JSON.stringify({ ...JSON.parse(exportCareer(c)), owned: ['sm7', 'lança-chamas'], rank: 5, reputation: 999, outfit: 'civil_social' }));
    expect(hacked.owned).toEqual(['sm7']); expect(hacked.rank).toBe(rankForXp(hacked.xp)); expect(hacked.reputation).toBe(100); expect(hacked.outfit).toBe('farda');
  });
  it('SaveManager: sem save → migra legado; grava com backup; falha mantém o anterior; save corrompido usa o backup', async () => {
    const kv = new MemoryKV(); const sm = new SaveManager(kv, legacy({ occ_loadout: JSON.stringify({ schemaVersion: 1, primary: 'sm7' }) }));
    const r0 = await sm.load(); expect(r0.source).toBe('migrado'); expect(r0.career!.loadout.primary).toBe('sm7');
    const c = r0.career!; expect(await sm.save(c)).toBe(true); expect(kv.data.has(KEY)).toBe(true); expect(kv.data.has(BACKUP)).toBe(false);
    c.money = 4321; expect(await sm.save(c)).toBe(true); expect(JSON.parse(kv.data.get(BACKUP)!).money).toBe(1000);
    kv.failWrites = true; c.money = 1; expect(await sm.save(c)).toBe(false); expect(sm.lastError).toMatch(/mantido/); expect(JSON.parse(kv.data.get(KEY)!).money).toBe(4321); kv.failWrites = false;
    kv.data.set(KEY, '{corrompido'); const r1 = await sm.load(); expect(r1.source).toBe('backup'); expect(r1.career!.money).toBe(1000); expect(r1.error).toMatch(/principal/);
    const empty = new SaveManager(new MemoryKV(), legacy({})); expect((await empty.load()).source).toBe('nenhum');
  });
  it('importar arquivo inválido não toca o save atual', async () => {
    const kv = new MemoryKV(); const sm = new SaveManager(kv, null); const c = newCareer(); c.money = 777; await sm.save(c);
    await expect(sm.importJSON('{"x":1}')).rejects.toThrow(SaveError); expect(JSON.parse(kv.data.get(KEY)!).money).toBe(777);
    const imp = await sm.importJSON(exportCareer({ ...c, money: 5000 })); expect(imp.money).toBe(5000); expect(JSON.parse(kv.data.get(KEY)!).money).toBe(5000);
  });
});

describe('CP06 · residência no bairro', () => {
  it('casa térrea reservada, determinística, longe das ocorrências', () => {
    const L = generateLayout(1408), L2 = generateLayout(1408); const b = L.buildings.filter((q) => q.special === 'residencia');
    expect(b).toHaveLength(1); expect(b[0].floors).toBe(1); expect(L.residencia).toEqual(L2.residencia); expect(L.residencia.name).toBe('Residência');
    for (const q of [L.incident, L.stop, L.galpao]) expect(Math.hypot(q.x - L.residencia.x, q.z - L.residencia.z)).toBeGreaterThan(12);
    expect(Math.abs(L.residencia.nx) + Math.abs(L.residencia.nz)).toBe(1);
  });
});
