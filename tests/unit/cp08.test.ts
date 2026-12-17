// CP08 — campanha "Linha de Ruptura": módulo puro (acesso, conclusão, ramificações, finais) e save v4.
import { describe, it, expect } from 'vitest';
import { CHAPTERS, MISSIONS, MISSION, CAST, isNight, newCampaign, sanitizeCampaign, missionAccess, nextMission, completeMission, chaptersDone, chapterUnlocked, reqMet, endingFor, gradeFor, missionScore, RANK_CHAPTERS, type MissionId } from '../../src/campaign/campaign';
import { newRegions } from '../../src/career/regions';
import { newCareer, migrate, exportCareer, importCareer, CAREER_VERSION, eligibleRank, rankCapByChapters, KINDS } from '../../src/career/career';

const ids = MISSIONS.map((m) => m.id);
const doneUpTo = (n: number) => { const s = newCampaign(); for (const m of MISSIONS.slice(0, n)) completeMission(s, m.id, 90); return s; };

describe('CP08 · estrutura da campanha', () => {
  it('3 atos × 4 missões, numeradas 1–12, elenco recorrente válido', () => {
    expect(CHAPTERS).toHaveLength(3); expect(MISSIONS).toHaveLength(12);
    for (const ch of CHAPTERS) expect(MISSIONS.filter((m) => m.chapter === ch.n)).toHaveLength(4);
    MISSIONS.forEach((m, i) => { expect(m.n).toBe(i + 1); expect(m.objectives.length).toBeGreaterThanOrEqual(2); for (const b of m.brief) expect(CAST[b.who]).toBeTruthy(); });
    const speakers = new Set(MISSIONS.flatMap((m) => m.brief.map((b) => b.who))); expect(speakers.size).toBeGreaterThanOrEqual(5);
  });
  it('há missões noturnas e missões no Jardim Aurora (2, 5, 9 usam o bairro)', () => {
    const night = MISSIONS.filter((m) => isNight(m.hour)); expect(night.length).toBeGreaterThanOrEqual(4);
    expect(MISSION.m02.region).toBe('aurora'); expect(isNight(MISSION.m02.hour)).toBe(true); expect(MISSION.m05.region).toBe('aurora');
    expect(new Set(MISSIONS.map((m) => m.region)).size).toBeGreaterThanOrEqual(5);
  });
});

describe('CP08 · acesso e progressão', () => {
  it('campanha nova: só a missão 1 está liberada', () => {
    const s = newCampaign(), r = newRegions();
    expect(missionAccess(s, r, 'm01').ok).toBe(true); expect(missionAccess(s, r, 'm02').ok).toBe(false); expect(missionAccess(s, r, 'm05').ok).toBe(false);
    expect(nextMission(s, r)?.id).toBe('m01'); expect(chapterUnlocked(s, 2)).toBe(false);
  });
  it('concluir as 4 missões do ato I libera o ato II e informa o ato concluído', () => {
    const s = newCampaign(); let last = null as ReturnType<typeof completeMission> | null;
    for (const id of ['m01', 'm02', 'm03', 'm04'] as MissionId[]) last = completeMission(s, id, 95);
    expect(last!.chapterDone).toBe(1); expect(chaptersDone(s)).toBe(1); expect(chapterUnlocked(s, 2)).toBe(true); expect(nextMission(s, newRegions())?.id).toBe('m05');
  });
  it('repetir melhora a nota mas não reescreve escolhas nem efeitos', () => {
    const s = newCampaign(); completeMission(s, 'm01', 60, {}, { trust: 5 }); completeMission(s, 'm03', 70, { evidence: 'livia' });
    const again = completeMission(s, 'm03', 105, { evidence: 'capita' }, { trust: 40 });
    expect(again.first).toBe(false); expect(again.improved).toBe(true); expect(s.done.m03!.best).toBe(105); expect(s.done.m03!.plays).toBe(2); expect(s.done.m03!.grade).toBe('S');
    expect(s.flags.evidence).toBe('livia'); expect(s.trust).toBe(55);
  });
  it('flags inválidas são descartadas; nota e pontuação limitadas', () => {
    const s = newCampaign(); completeMission(s, 'm01', 80, { evidence: 'hack' } as Record<string, string>); expect(s.flags.evidence).toBeUndefined();
    expect(gradeFor(100, false)).toBe('S'); expect(gradeFor(84, false)).toBe('B'); expect(gradeFor(99, true)).toBe('F');
    expect(missionScore([], 0)).toBe(70); expect(missionScore([120, 120], 30)).toBe(110); expect(missionScore([10], -50)).toBe(0);
  });
});

describe('CP08 · ramificações por índices regionais e escolhas', () => {
  it('m05: confiança do Jardim Aurora ≥ 40 libera o aviso da Dona Cida', () => {
    const alt = MISSION.m05.alt!; expect(alt.region).toBe('aurora'); const r = newRegions();
    r.aurora.trust = 39; expect(reqMet(alt, r)).toBe(false); r.aurora.trust = 40; expect(reqMet(alt, r)).toBe(true);
  });
  it('m06 tem abordagem alternativa pela confiança do Setor Industrial', () => { const alt = MISSION.m06.alt!; expect(alt.region).toBe('industrial'); const r = newRegions(); r.industrial.trust = 100; expect(reqMet(alt, r)).toBe(true); r.industrial.trust = 0; expect(reqMet(alt, r)).toBe(false); });
  it('m08 fica bloqueada com a criminalidade da Vila Nova acima do limite', () => {
    const s = doneUpTo(7), r = newRegions(); const lock = MISSION.m08.lock!;
    r[lock.region].crime = lock.v + 5; const a = missionAccess(s, r, 'm08'); expect(a.ok).toBe(false); expect(a.reason).toMatch(/Bloqueada/);
    r[lock.region].crime = lock.v - 5; expect(missionAccess(s, r, 'm08').ok).toBe(true);
  });
  it('três finais conforme confiança, provas e escolhas', () => {
    const r = newRegions(); const s = doneUpTo(12);
    s.trust = 90; s.evidence = 90; s.flags = { brandao: 'preso', evidence: 'livia', moura: 'capture' }; expect(endingFor(s, r)).toBe('reconstrucao');
    s.trust = 50; s.evidence = 45; s.flags = {}; expect(endingFor(s, r)).toBe('incompleta');
    s.trust = 10; s.evidence = 5; s.flags = { brandao: 'liberado' }; expect(endingFor(s, r)).toBe('credibilidade');
  });
  it('a mesma campanha muda de final só pela escolha sobre o Brandão', () => {
    const r = newRegions(); const s = doneUpTo(12); s.trust = 62; s.evidence = 60;
    s.flags = { brandao: 'preso' }; const a = endingFor(s, r); s.flags = { brandao: 'liberado' }; const b = endingFor(s, r); expect(a).not.toBe(b);
  });
});

describe('CP08 · save v4 e patentes', () => {
  it('sanitizeCampaign: lixo vira campanha nova; valores fora da faixa são limitados', () => {
    expect(sanitizeCampaign(null)).toEqual(newCampaign());
    const s = sanitizeCampaign({ done: { m01: { grade: 'S', total: 999, plays: -3, best: 999 }, zz: { grade: 'A' } }, flags: { evidence: 'livia', x: 'y' }, trust: 400, evidence: -9, ending: 'nope' });
    expect(Object.keys(s.done)).toEqual(['m01']); expect(s.done.m01!.best).toBeLessThanOrEqual(110); expect(s.flags).toEqual({ evidence: 'livia' }); expect(s.trust).toBe(100); expect(s.evidence).toBe(0); expect(s.ending).toBe('');
  });
  it('migração v3 → v4 preserva as 7 regiões, patente, itens, dinheiro e hora; campanha começa do zero', () => {
    const base = JSON.parse(exportCareer(newCareer(1))); delete base.campaign; base.schemaVersion = 3;
    base.xp = 99999; base.rank = 3; base.money = 7777; base.owned = ['sm7', 'colete_pesado']; base.world = { hour: 22.5, day: 4 };
    base.regions.aurora.trust = 61; base.regions.porto.crime = 77;
    const c = migrate(base, 10);
    expect(CAREER_VERSION).toBe(4); expect(c.schemaVersion).toBe(4); expect(c.rank).toBe(3); expect(c.money).toBe(7777); expect(c.owned).toEqual(['sm7', 'colete_pesado']);
    expect(c.world.hour).toBeCloseTo(22.5); expect(c.world.day).toBe(4); expect(Object.keys(c.regions)).toHaveLength(7); expect(c.regions.aurora.trust).toBe(61); expect(c.regions.porto.crime).toBe(77);
    expect(c.campaign).toEqual(newCampaign()); expect(c.migratedFrom).toBeGreaterThanOrEqual(3);
  });
  it('save v4 com campanha faz ida e volta pelo export/import', () => {
    const c = newCareer(1); completeMission(c.campaign, 'm01', 100); completeMission(c.campaign, 'm02', 88); c.campaign.flags.evidence = 'capita';
    const back = importCareer(exportCareer(c), 2); expect(back.campaign.done.m01!.grade).toBe('S'); expect(back.campaign.done.m02!.best).toBe(88); expect(back.campaign.flags.evidence).toBe('capita');
  });
  it('novas promoções exigem atos concluídos (RANK_CHAPTERS); patente antiga fica', () => {
    expect(RANK_CHAPTERS).toEqual([0, 0, 1, 1, 2, 3]); expect(KINDS).toContain('campanha');
    const c = newCareer(1); c.xp = 1e6; c.history = Array.from({ length: 10 }, () => ({ failed: false, total: 100 })) as unknown as typeof c.history;
    const noAct = eligibleRank(c); expect(noAct).toBeLessThanOrEqual(1); expect(rankCapByChapters(c)).toBe(1);
    c.campaign = doneUpTo(4); expect(eligibleRank(c)).toBeGreaterThan(noAct); expect(eligibleRank(c)).toBeLessThanOrEqual(3);
    c.campaign = doneUpTo(12); expect(rankCapByChapters(c)).toBe(5);
    const old = JSON.parse(exportCareer(newCareer(1))); delete old.campaign; old.schemaVersion = 3; old.xp = 1e6; old.rank = 4; expect(migrate(old, 5).rank).toBe(4);
  });
  it('todas as missões têm ids únicos e o fluxo completo chega ao fim', () => {
    expect(new Set(ids).size).toBe(12); const s = newCampaign(), r = newRegions(); let n = 0;
    for (let m = nextMission(s, r); m && n < 20; m = nextMission(s, r), n++) completeMission(s, m.id, 90);
    expect(chaptersDone(s)).toBe(3); expect(nextMission(s, r)).toBeNull();
  });
});
