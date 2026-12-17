/** CP08 · Campanha "Linha de Ruptura" (GDD §03): 3 atos × 4 missões, briefing, objetivos encadeados, escolhas,
 *  bloqueio/desbloqueio por índices regionais e finais ramificados. Puro (sem DOM/Three), testado em tests/unit/cp08.
 *  O roteiro jogável de cada missão (etapas) fica em src/game/campaignLayer.ts; aqui ficam os dados e as regras. */
import type { RegionId, Regions } from '../career/regions';

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';
export type MissionId = 'm01' | 'm02' | 'm03' | 'm04' | 'm05' | 'm06' | 'm07' | 'm08' | 'm09' | 'm10' | 'm11' | 'm12';
export interface Speaker { id: string; name: string; role: string; color: string; }
export const CAST: Record<string, Speaker> = {
  duarte: { id: 'duarte', name: 'Capitã Helena Duarte', role: 'comandante da UOE', color: '#f0b040' },
  vidal: { id: 'vidal', name: 'Sgt. Marcos Vidal', role: 'veterano e mentor', color: '#8fd18f' },
  livia: { id: 'livia', name: 'Investigadora Lívia Rocha', role: 'inteligência e provas', color: '#7fc4ff' },
  caio: { id: 'caio', name: 'Agente Caio Nunes', role: 'parceiro de campo', color: '#e8e8e8' },
  meireles: { id: 'meireles', name: 'Dr. André Meireles', role: 'promotor', color: '#d6a8ff' },
  central: { id: 'central', name: 'Central', role: 'rádio', color: '#ffd27a' },
  torres: { id: 'torres', name: 'Rafael Torres', role: 'você', color: '#ffffff' },
  ferraz: { id: 'ferraz', name: 'Augusto Ferraz', role: 'empresário', color: '#ff7a5a' },
  moura: { id: 'moura', name: 'Dênis Moura', role: 'organização rival', color: '#ff7a5a' },
  brandao: { id: 'brandao', name: 'Cabo Ítalo Brandão', role: 'policial investigado', color: '#ffb38a' },
  testemunha: { id: 'testemunha', name: 'Neide Alves', role: 'testemunha · moradora do Conjunto Aurora', color: '#c8e6c9' },
  cida: { id: 'cida', name: 'Dona Cida', role: 'dona do Bar da Cida · Jardim Aurora', color: '#ffcf8a' },
};
export interface Chapter { n: 1 | 2 | 3; title: string; tag: string; }
export const CHAPTERS: Chapter[] = [
  { n: 1, title: 'Ato I — A cidade ferve', tag: 'Primeiros turnos de Rafael Torres na UOE de Vila Esperança.' },
  { n: 2, title: 'Ato II — A rede invisível', tag: 'Cargas desaparecidas, testemunhas ameaçadas e um policial que sabe demais.' },
  { n: 3, title: 'Ato III — Linha de ruptura', tag: 'O dinheiro de Augusto Ferraz, o morro de Dênis Moura e o nome do oficial corrupto.' },
];
/** Requisito regional: a missão (ou uma abordagem dela) depende de um índice da área. */
export interface RegionReq { region: RegionId; idx: 'crime' | 'trust' | 'presence'; op: '>=' | '<='; v: number; text: string; }
export interface MissionDef {
  id: MissionId; n: number; chapter: 1 | 2 | 3; title: string; place: string; region: RegionId;
  /** hora do jogo no início (noite = 19h–5h) */ hour: number;
  brief: { who: string; text: string }[]; objectives: string[];
  /** bloqueio por índice regional (missões opcionais nunca travam a história: ver `optional`) */ lock?: RegionReq;
  /** abordagem alternativa liberada pelo índice (muda o roteiro) */ alt?: RegionReq & { label: string };
  optional?: boolean;
}
export const isNight = (h: number): boolean => h >= 19 || h < 5;
export const MISSIONS: MissionDef[] = [
  { id: 'm01', n: 1, chapter: 1, title: 'Primeiro turno', place: 'Batalhão da UOE · Centro', region: 'centro', hour: 9,
    brief: [{ who: 'duarte', text: 'Torres, bem-vindo à UOE. Aqui ninguém trabalha sozinho e ninguém atira sem motivo.' }, { who: 'vidal', text: 'Pega o equipamento, mostra no estande que sabe acertar e vamos pra rua. Primeira abordagem é comigo do lado.' }],
    objectives: ['Equipar-se no armário do batalhão', 'Acertar 6 alvos no estande', 'Embarcar na viatura UOE-01', 'Patrulhar até o ponto indicado', 'Abordar o indivíduo em atitude suspeita'] },
  { id: 'm02', n: 2, chapter: 1, title: 'Chamado de emergência', place: 'Jardim Aurora · Mercadinho do Zé', region: 'aurora', hour: 21,
    brief: [{ who: 'central', text: 'UOE-01, assalto com reféns no Mercadinho do Zé, no Jardim Aurora. Moradores presos lá dentro — é longe, pega a Estrada da Aurora.' }, { who: 'duarte', text: 'Prioridade é a vida dos moradores. Chegue rápido — cada minuto conta no relatório.' }],
    objectives: ['Chegar ao Jardim Aurora em até 2 min 30 s', 'Conter os assaltantes', 'Atender os moradores feridos', 'Apreender as armas'] },
  { id: 'm03', n: 3, chapter: 1, title: 'Rastro de cargas', place: 'Beira-Porto', region: 'porto', hour: 17,
    brief: [{ who: 'livia', text: 'Três contêineres sumiram do porto esta semana. Tem um conferente disposto a falar — com discrição.' }, { who: 'vidal', text: 'Ouve o homem, recolhe o que ele indicar e fica de olho em quem estiver vigiando.' }],
    objectives: ['Encontrar o informante', 'Recolher as 3 provas indicadas', 'Abordar o vigia da quadrilha', 'Decidir o destino das provas'] },
  { id: 'm04', n: 4, chapter: 1, title: 'Ruas em alerta', place: 'Vila Nova', region: 'vila_nova', hour: 15,
    brief: [{ who: 'central', text: 'Veículo da quadrilha do porto avistado na Vila Nova. Motorista armado, fugindo.' }, { who: 'caio', text: 'Eu fico no rádio. Para o carro e pega o motorista — ele sabe pra onde as cargas vão.' }],
    objectives: ['Interceptar o veículo em fuga', 'Prender o motorista', 'Prender o receptador no ponto de entrega'] },
  { id: 'm05', n: 5, chapter: 2, title: 'Testemunha-chave', place: 'Conjunto Aurora (Bloco 4) → Batalhão', region: 'aurora', hour: 19,
    brief: [{ who: 'meireles', text: 'Dona Neide, do Bloco 4 do Conjunto Aurora, viu os caminhões entrando no galpão. Sem ela, não tenho processo.' }, { who: 'duarte', text: 'Escolta até o batalhão. Se alguém souber dessa rota, é porque tem gente nossa falando.' }],
    objectives: ['Buscar a testemunha no Bloco 4 do Conjunto Aurora', 'Escoltá-la até a viatura (ela segue você)', 'Repelir a emboscada', 'Levar a testemunha ao batalhão'],
    alt: { region: 'aurora', idx: 'trust', op: '>=', v: 40, text: 'Confiança no Jardim Aurora ≥ 40', label: 'Dona Cida avisa pelo rádio onde a emboscada está montada: um atirador a menos' } },
  { id: 'm06', n: 6, chapter: 2, title: 'Armazém fantasma', place: 'Setor Industrial', region: 'industrial', hour: 23,
    brief: [{ who: 'livia', text: 'O depoimento aponta um armazém no Setor Industrial. Pode ter gente presa lá — trabalhadores sumidos.' }, { who: 'vidal', text: 'De noite, com pouca luz. Entra devagar, conta os vigias e tira as pessoas primeiro.' }],
    objectives: ['Chegar ao Setor Industrial', 'Localizar e atender 3 desaparecidos', 'Conter os vigias armados', 'Apreender a contabilidade da carga'],
    alt: { region: 'industrial', idx: 'trust', op: '>=', v: 45, text: 'Confiança no Setor Industrial ≥ 45', label: 'Moradores avisam a posição dos vigias: um a menos e a entrada lateral fica livre' } },
  { id: 'm07', n: 7, chapter: 2, title: 'O preço do silêncio', place: 'Centro (madrugada)', region: 'centro', hour: 1,
    brief: [{ who: 'livia', text: 'A rota da testemunha vazou de dentro da UOE. O Cabo Brandão foi visto com o pessoal do porto.' }, { who: 'duarte', text: 'Quero provas, não boatos. E quero saber para quem ele trabalha.' }],
    objectives: ['Ir ao ponto de encontro de madrugada', 'Recolher o envelope deixado para Brandão', 'Abordar o Cabo Brandão', 'Decidir: prender ou trocar a liberdade pelo nome do chefe'] },
  { id: 'm08', n: 8, chapter: 2, title: 'Cidade dividida', place: 'Vila Nova e Beira-Porto', region: 'vila_nova', hour: 18,
    brief: [{ who: 'central', text: 'Conflito entre os grupos de Ferraz e de Moura em dois pontos ao mesmo tempo. Civis no meio.' }, { who: 'vidal', text: 'Não dá pra estar em dois lugares. Escolhe a ordem, mas não deixa ninguém sangrando na rua.' }],
    objectives: ['Conter o confronto na Vila Nova', 'Conter o confronto na Beira-Porto', 'Atender os civis feridos antes que piorem'],
    lock: { region: 'vila_nova', idx: 'crime', op: '<=', v: 80, text: 'Criminalidade da Vila Nova ≤ 80 (patrulhe e atenda ocorrências na área)' }, optional: false },
  { id: 'm09', n: 9, chapter: 3, title: 'Contas ocultas', place: 'Centro, Vila Nova, Beira-Porto e Bar da Cida (Jardim Aurora)', region: 'porto', hour: 11,
    brief: [{ who: 'meireles', text: 'O dinheiro de Ferraz passa por três empresas de fachada. Preciso dos papéis originais.' }, { who: 'livia', text: 'Cada documento leva ao próximo. Siga a trilha antes que queimem tudo.' }],
    objectives: ['Seguir a trilha de 4 documentos', 'Prender o contador de Ferraz'] },
  { id: 'm10', n: 10, chapter: 3, title: 'Último depoimento', place: 'Galpão da Vila Esperança', region: 'centro', hour: 22,
    brief: [{ who: 'meireles', text: 'Sequestraram a Dona Neide na véspera do depoimento. Ela está num galpão aqui no bairro.' }, { who: 'duarte', text: 'Entrada tática, granada de luz, equipe empilhada. Ela sai viva.' }],
    objectives: ['Chegar ao galpão', 'Entrar com a equipe', 'Resgatar a testemunha'] },
  { id: 'm11', n: 11, chapter: 3, title: 'Operação Cidade em Conflito', place: 'Setor Industrial → Morro do Cruzeiro', region: 'morro', hour: 5,
    brief: [{ who: 'duarte', text: 'Mandados para Ferraz e Moura ao mesmo tempo. Primeiro o depósito de armas no Industrial, depois o morro.' }, { who: 'vidal', text: 'Blindado até o largo, a pé pelos becos. Moura vivo vale mais que Moura morto.' }],
    objectives: ['Fechar o depósito de armas no Setor Industrial', 'Subir o Morro do Cruzeiro no blindado', 'Capturar ou neutralizar Dênis Moura'] },
  { id: 'm12', n: 12, chapter: 3, title: 'Depois da sirene', place: 'Fórum e batalhão', region: 'centro', hour: 16,
    brief: [{ who: 'meireles', text: 'Hoje o júri ouve o que vocês trouxeram. Provas, testemunhas, conduta — tudo conta.' }, { who: 'duarte', text: 'Leve o processo até o fórum, Torres. O resto é a cidade que decide.' }],
    objectives: ['Levar o processo ao fórum com escolta', 'Assistir ao julgamento e ao balanço da cidade'] },
];
export const MISSION: Record<MissionId, MissionDef> = Object.fromEntries(MISSIONS.map((m) => [m.id, m])) as Record<MissionId, MissionDef>;

// ---------- estado salvo (save schema 4) ----------
export interface MissionRecord { grade: Grade; total: number; plays: number; best: number; }
export interface CampaignState {
  done: Partial<Record<MissionId, MissionRecord>>;
  /** escolhas: evidence = 'livia' | 'capita'; brandao = 'preso' | 'liberado'; m08 = 'contido' | 'parcial' */
  flags: Record<string, string>;
  /** confiança institucional (0–100) e força do processo (provas válidas) — mexem nos finais */
  trust: number; evidence: number;
  ending: '' | EndingId;
}
export function newCampaign(): CampaignState { return { done: {}, flags: {}, trust: 50, evidence: 0, ending: '' }; }
const GR: Grade[] = ['S', 'A', 'B', 'C', 'D', 'F'];
const num = (v: unknown, d: number, lo = -Infinity, hi = Infinity) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const FLAG_VALUES: Record<string, string[]> = { m05: ['avisado', 'surpresa'], evidence: ['livia', 'capita'], brandao: ['preso', 'liberado'], m08: ['contido', 'parcial'], m06: ['furtivo', 'assalto'], moura: ['capture', 'kill'] };
export function sanitizeCampaign(raw: unknown): CampaignState {
  const c = newCampaign(); if (!raw || typeof raw !== 'object') return c; const r = raw as Record<string, unknown>;
  const d = (r.done ?? {}) as Record<string, Partial<MissionRecord>>;
  for (const m of MISSIONS) { const x = d[m.id]; if (!x || typeof x !== 'object') continue; c.done[m.id] = { grade: GR.includes(x.grade as Grade) && x.grade !== 'F' ? x.grade as Grade : 'D', total: num(x.total, 0, 0, 110), plays: Math.round(num(x.plays, 1, 1, 9999)), best: num(x.best, num(x.total, 0, 0, 110), 0, 110) }; }
  const f = (r.flags ?? {}) as Record<string, unknown>; for (const k of Object.keys(FLAG_VALUES)) if (typeof f[k] === 'string' && FLAG_VALUES[k].includes(f[k] as string)) c.flags[k] = f[k] as string;
  c.trust = num(r.trust, 50, 0, 100); c.evidence = num(r.evidence, 0, 0, 100);
  c.ending = (ENDINGS.map((e) => e.id) as string[]).includes(r.ending as string) ? r.ending as EndingId : '';
  // consistência: não pode haver missão concluída sem as anteriores do mesmo ato (save editado)
  for (const m of MISSIONS) if (c.done[m.id] && m.n > 1 && !c.done[MISSIONS[m.n - 2].id]) delete c.done[m.id];
  return c;
}

// ---------- progressão ----------
export const missionsOf = (ch: number): MissionDef[] => MISSIONS.filter((m) => m.chapter === ch);
export function chapterComplete(s: CampaignState, ch: number): boolean { return missionsOf(ch).every((m) => !!s.done[m.id]); }
export function chaptersDone(s: CampaignState | undefined): number { if (!s) return 0; let n = 0; for (const c of CHAPTERS) { if (chapterComplete(s, c.n)) n = c.n; else break; } return n; }
export function chapterUnlocked(s: CampaignState, ch: number): boolean { return ch === 1 || chapterComplete(s, ch - 1); }
export function reqMet(req: RegionReq, regs: Regions): boolean { const v = regs[req.region][req.idx]; return req.op === '>=' ? v >= req.v : v <= req.v; }
export interface Access { ok: boolean; reason: string; }
/** Missão liberada: ato liberado, anterior concluída e requisito regional (se houver) atendido. Repetir é sempre permitido. */
export function missionAccess(s: CampaignState, regs: Regions, id: MissionId): Access {
  const m = MISSION[id]; if (s.done[id]) return { ok: true, reason: 'Concluída (repetir não altera a história)' };
  if (!chapterUnlocked(s, m.chapter)) return { ok: false, reason: `Conclua o ${CHAPTERS[m.chapter - 2].title.split(' — ')[0]}` };
  const prev = MISSIONS[m.n - 2]; if (prev && prev.chapter === m.chapter && !s.done[prev.id]) return { ok: false, reason: `Conclua "${prev.title}"` };
  if (m.lock && !reqMet(m.lock, regs)) return { ok: false, reason: `Bloqueada: ${m.lock.text}` };
  return { ok: true, reason: '' };
}
export function nextMission(s: CampaignState, regs: Regions): MissionDef | null { return MISSIONS.find((m) => !s.done[m.id] && missionAccess(s, regs, m.id).ok) ?? null; }
export function gradeFor(total: number, failed: boolean): Grade { return failed ? 'F' : total >= 100 ? 'S' : total >= 85 ? 'A' : total >= 70 ? 'B' : total >= 50 ? 'C' : 'D'; }
/** Média das etapas pontuadas + ajustes da missão (tempo, escolhas). */
export function missionScore(stageTotals: number[], adj: number): number { const base = stageTotals.length ? stageTotals.reduce((a, b) => a + b, 0) / stageTotals.length : 70; return Math.max(0, Math.min(110, Math.round(base + adj))); }
export interface Completion { first: boolean; improved: boolean; chapterDone: number | null; }
/** Registra a conclusão. A 1ª vez aplica as escolhas/efeitos; repetir só melhora a nota (GDD: repetir sem sobrescrever a carreira). */
export function completeMission(s: CampaignState, id: MissionId, total: number, flags: Record<string, string> = {}, effects: { trust?: number; evidence?: number } = {}): Completion {
  const prev = s.done[id]; const g = gradeFor(total, false); const before = chaptersDone(s); const oldBest = prev ? prev.best : -1;
  if (!prev) {
    s.done[id] = { grade: g, total, plays: 1, best: total };
    for (const [k, v] of Object.entries(flags)) if (FLAG_VALUES[k]?.includes(v)) s.flags[k] = v;
    s.trust = Math.max(0, Math.min(100, s.trust + (effects.trust ?? 0))); s.evidence = Math.max(0, Math.min(100, s.evidence + (effects.evidence ?? 0)));
  } else { prev.plays++; if (total > prev.best) { prev.best = total; prev.grade = g; prev.total = total; } }
  const after = chaptersDone(s);
  return { first: !prev, improved: !!prev && total > oldBest, chapterDone: after > before ? after : null };
}

// ---------- finais ----------
export type EndingId = 'reconstrucao' | 'incompleta' | 'credibilidade';
export const ENDINGS: { id: EndingId; title: string; text: string }[] = [
  { id: 'reconstrucao', title: 'Reconstrução institucional', text: 'O processo se sustenta: Ferraz é condenado, o oficial corrupto é exposto e a população volta a chamar a UOE. Vila Esperança respira.' },
  { id: 'incompleta', title: 'Vitória incompleta', text: 'Moura cai, mas o dinheiro de Ferraz some em recursos e apelações. A UOE ganha tempo — não a guerra.' },
  { id: 'credibilidade', title: 'Perda de credibilidade', text: 'As provas são contestadas e a conduta da equipe vira manchete. O júri absolve; a cidade desconfia de quem deveria protegê-la.' },
];
/** Final pelo conjunto: confiança institucional, provas, escolhas (Brandão, cadeia de custódia) e a média de confiança das áreas. */
export function endingFor(s: CampaignState, regs: Regions): EndingId {
  const ids = Object.keys(regs) as RegionId[]; const avgTrust = ids.reduce((a, k) => a + regs[k].trust, 0) / ids.length;
  let p = s.trust * 0.4 + s.evidence * 0.4 + avgTrust * 0.2;
  if (s.flags.brandao === 'preso') p += 8; if (s.flags.brandao === 'liberado') p -= 6;
  if (s.flags.evidence === 'livia') p += 4; if (s.flags.moura === 'capture') p += 4;
  return p >= 62 ? 'reconstrucao' : p >= 42 ? 'incompleta' : 'credibilidade';
}
/** Patentes também dependem de atos concluídos (GDD §05). Índice = patente; valor = atos necessários. */
export const RANK_CHAPTERS = [0, 0, 1, 1, 2, 3];
