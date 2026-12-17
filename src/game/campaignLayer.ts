/** CP08 · Campanha no jogo: seleção de capítulos, briefing, roteiro de etapas encadeadas (objetivos), cenas leves
 *  no motor (câmera + diálogo de rádio, sem recursos externos), escolhas, relatório da missão e efeitos na carreira.
 *  Reaproveita os sistemas existentes: ocorrências (ScriptedOcc), perseguição, galpão, operação do morro, estande,
 *  armário, viatura, eventos/índices regionais, Setor Industrial e o ciclo dia/noite. */
import type { Game } from './Game';
import type { Row } from '../ui/menu';
import { type MissionDef, type MissionId, type Grade, MISSIONS, MISSION, CHAPTERS, CAST, missionsOf, missionAccess, chapterUnlocked, chapterComplete, chaptersDone, completeMission, missionScore, gradeFor, isNight, reqMet, endingFor, ENDINGS, nextMission } from '../campaign/campaign';
import { ScriptedOcc, type ScriptSpec, type CampVictim } from '../campaign/scripted';
import { facadeOf, SHOP_SIGNS, SIDEWALK_H, type Incident, type Building } from '../world/layout';
import type { RegionId } from '../career/regions';
import { moveActor } from '../ai/tactical';
import { clock } from '../world/daynight';

type Res = 'run' | 'done' | 'fail';
interface P { name: string; x: number; z: number; y?: number }
interface Stage { label: string; sub?: () => string; start?: () => void; update: (dt: number) => Res; target?: () => P | null; scene?: boolean; }
interface Line { who: string; text: string; dur?: number }
interface Shot { at: () => { x: number; y: number; z: number }; from: () => { x: number; y: number; z: number }; orbit?: number; }
const STREETS = ['Rua das Acácias', 'Rua Sete de Setembro', 'Travessa da Paz', 'Rua do Comércio', 'Rua Esperança', 'Rua dos Ipês', 'Avenida Central', 'Rua da Feira'];
const hash = (x: number, z: number) => Math.abs(Math.round(x * 7.31 + z * 13.17)) % 9973;

export class CampaignLayer {
  m: MissionDef | null = null; private stages: Stage[] = []; i = 0; private t = 0; private stageT = 0;
  scores: number[] = []; lines: string[] = []; adj = 0; flags: Record<string, string> = {}; effects = { trust: 0, evidence: 0 }; failReason = '';
  private scene: { lines: Line[]; k: number; t: number; shot: Shot | null; ang: number } | null = null;
  private dlg: HTMLDivElement; private used: { x: number; z: number }[] = []; private result: { total: number; grade: Grade } | null = null;
  /** estatísticas para testes */ stats = { started: 0, completed: 0, failed: 0, scenes: 0, choices: 0 };
  constructor(private g: Game) {
    this.dlg = document.createElement('div'); this.dlg.id = 'cutscene'; this.dlg.className = 'hidden';
    this.dlg.innerHTML = '<div class="bar top"></div><div class="bar bot"><div class="who"></div><div class="txt"></div><div class="skip">E / Enter: avançar · Esc: pular cena</div></div>';
    document.body.appendChild(this.dlg);
  }
  get active(): boolean { return !!this.m; }
  get sceneActive(): boolean { return !!this.scene; }
  get stage(): Stage | null { return this.stages[this.i] ?? null; }
  private get c() { return this.g.career.c.campaign; }
  private get regs() { return this.g.career.c.regions; }

  // ---------- menus ----------
  /** Seleção de capítulos (menu principal e pausa). */
  openSelect(back: () => void): void {
    const g = this.g, s = this.c; const rows: Row[] = [];
    for (const ch of CHAPTERS) {
      const un = chapterUnlocked(s, ch.n); const done = chapterComplete(s, ch.n);
      rows.push({ id: `ch${ch.n}`, label: `<b>${ch.title}</b>`, value: () => (done ? 'Concluído' : un ? `${missionsOf(ch.n).filter((m) => s.done[m.id]).length}/4` : 'Bloqueado'), disabled: () => true });
      if (!un) continue;
      for (const m of missionsOf(ch.n)) {
        const a = missionAccess(s, this.regs, m.id); const rec = s.done[m.id];
        rows.push({ id: m.id, label: `${String(m.n).padStart(2, '0')} · ${m.title}${isNight(m.hour) ? ' <small>☾ noite</small>' : ''}`, value: () => (rec ? `Nota ${rec.grade}` : a.ok ? 'Disponível' : 'Bloqueada'), disabled: () => !a.ok, confirm: () => this.openBriefing(m.id, () => this.openSelect(back)) });
      }
    }
    rows.push({ id: 'back', label: 'Voltar', confirm: back });
    const nx = nextMission(s, this.regs); const end = s.ending ? ENDINGS.find((e) => e.id === s.ending) : null;
    const body = `<p class="hint">Campanha "Linha de Ruptura" · atos concluídos: ${chaptersDone(s)}/3 · confiança institucional ${Math.round(s.trust)} · força do processo ${Math.round(s.evidence)}${nx ? ` · próxima: <b>${nx.title}</b>` : ''}${end ? ` · final: <b>${end.title}</b>` : ''}<br>Repetir uma missão melhora a nota sem mudar as escolhas já feitas. Missões bloqueadas mostram o motivo no briefing.</p>`;
    const locked = MISSIONS.filter((m) => !missionAccess(s, this.regs, m.id).ok && chapterUnlocked(s, m.chapter)).map((m) => `${m.title}: ${missionAccess(s, this.regs, m.id).reason}`);
    g.openScreen(() => g.menu.showCustom('campaign', '<h2>Campanha · seleção de capítulos</h2>', body + (locked.length ? `<p class="hint">${locked.join('<br>')}</p>` : ''), rows, back));
  }
  briefingHtml(m: MissionDef): string {
    const a = missionAccess(this.c, this.regs, m.id); const rec = this.c.done[m.id];
    const alt = m.alt ? `<p class="alt ${reqMet(m.alt, this.regs) ? 'ok' : ''}">Abordagem alternativa — ${m.alt.label}<br><small>${m.alt.text} · agora: ${Math.round(this.regs[m.alt.region][m.alt.idx])} · ${reqMet(m.alt, this.regs) ? 'LIBERADA' : 'não liberada'}</small></p>` : '';
    const lock = m.lock ? `<p class="alt ${reqMet(m.lock, this.regs) ? 'ok' : ''}">Requisito regional: ${m.lock.text} · agora: ${Math.round(this.regs[m.lock.region][m.lock.idx])}</p>` : '';
    return `<div class="briefing"><div class="meta">${CHAPTERS[m.chapter - 1].title} · Missão ${m.n}/12 · ${m.place} · ${clock(m.hour)}${isNight(m.hour) ? ' ☾ noite' : ''}${rec ? ` · melhor nota ${rec.grade} (${rec.best})` : ''}</div>
      ${m.brief.map((b) => `<p class="say"><b style="color:${CAST[b.who].color}">${CAST[b.who].name}</b> <small>${CAST[b.who].role}</small><br>“${b.text}”</p>`).join('')}
      <ol class="objs">${m.objectives.map((o) => `<li>${o}</li>`).join('')}</ol>${alt}${lock}${a.ok ? '' : `<p class="alt bad">${a.reason}</p>`}</div>`;
  }
  openBriefing(id: MissionId, back: () => void): void {
    const g = this.g, m = MISSION[id]; const a = missionAccess(this.c, this.regs, id);
    const rows: Row[] = [
      { id: 'startMission', label: this.c.done[id] ? 'Repetir missão' : 'Iniciar missão', disabled: () => !a.ok, confirm: () => this.start(id) },
      { id: 'back', label: 'Voltar', confirm: back },
    ];
    g.openScreen(() => g.menu.showCustom('campaign', `<h2>Briefing · ${m.title}</h2>`, this.briefingHtml(m), rows, back));
  }

  // ---------- execução ----------
  start(id: MissionId): void {
    const g = this.g, m = MISSION[id]; const w = g.world; const t = g.tac;
    if (this.m) this.abort(false);
    this.m = m; this.i = -1; this.t = 0; this.scores = []; this.lines = []; this.adj = 0; this.flags = {}; this.effects = { trust: 0, evidence: 0 }; this.failReason = ''; this.used = []; this.result = null; this.stats.started++;
    if (t.morroOp) t.sp.end(); g.useVehicle('viatura'); g.resetRange(); g.respawnAtBase(); t.reset(); t.clearOcc(); t.nextDispatchT = -1; w.eventT = -1;
    w.setHour(m.hour); g.stage = Math.max(1, g.stage);
    this.stages = this.build(m); g.startCampaignPlay(); this.next();
  }
  /** Sai da missão (pausa → abandonar). */
  abort(toPatrol = true): void {
    const g = this.g; if (!this.m) return; this.endScene(); this.m = null; this.stages = []; const t = g.tac;
    if (t.morroOp) t.sp.end(); t.clearOcc(); g.useVehicle('viatura');
    if (toPatrol) { g.respawnAtBase(); t.backToPatrol(); }
  }
  private next(): void {
    this.i++; this.stageT = 0; const st = this.stage;
    if (!st) { this.finish(); return; }
    st.start?.();
    if (!st.scene) { this.g.sfx.ding(); this.g.hud.toast(`OBJETIVO ${this.i + 1}/${this.stages.length}<br><small>${st.label}</small>`, 2.6); }
  }
  update(dt: number): void {
    if (!this.m) return; const g = this.g; this.t += dt; this.stageT += dt;
    g.tac.nextDispatchT = -1; g.world.eventT = -1;
    const st = this.stage; if (!st) return;
    const r = st.update(dt);
    if (r === 'done') this.next(); else if (r === 'fail') this.fail(this.failReason || 'Objetivo perdido');
  }
  objective(): { title: string; sub: string } {
    const st = this.stage; if (!this.m || !st) return { title: '', sub: '' };
    return { title: `${this.m.n}. ${this.m.title} · ${st.label}`, sub: st.sub?.() ?? '' };
  }
  gpsTarget(): P | null { const st = this.stage; if (!st || st.scene) return null; return st.target ? st.target() : this.g.tac.gpsTarget(); }
  private fail(reason: string): void {
    const g = this.g; if (!this.m) return; this.failReason = reason; this.stats.failed++; const m = this.m;
    g.sfx.radio(); this.endScene();
    const rows: Row[] = [
      { id: 'retry', label: 'Repetir missão (do início)', confirm: () => this.start(m.id) },
      { id: 'select', label: 'Seleção de capítulos', confirm: () => { this.abort(); this.openSelect(() => g.resumeGame()); } },
      { id: 'cont', label: 'Abandonar e voltar à patrulha', confirm: () => { this.abort(); g.resumeGame(); } },
    ];
    g.openScreen(() => g.menu.showCustom('report', `<h2>Missão falhou · ${m.title}</h2>`, `<div class="report"><span class="grade">F</span><b>${m.title}</b><br><span style="color:#ff7a5a">Falhou: ${reason}</span><br><small>Etapa ${this.i + 1}/${this.stages.length}: ${this.stage?.label ?? ''}</small></div>`, rows, null));
  }
  private finish(): void {
    const g = this.g, m = this.m!; const c = this.c; const total = missionScore(this.scores, this.adj); const grade = gradeFor(total, false);
    const prev = c.done[m.id]; const comp = completeMission(c, m.id, total, this.flags, this.effects); this.result = { total, grade }; this.stats.completed++;
    let endingHtml = '';
    if (m.id === 'm12') { const e = endingFor(c, this.regs); if (comp.first || !c.ending) c.ending = e; const E = ENDINGS.find((q) => q.id === c.ending)!; endingHtml = `<p class="ending"><b>FINAL: ${E.title}</b><br>${E.text}</p>`; }
    const ctr = this.regionCenter(m.region); g.world.onOutcome(ctr.x, ctr.z, { ok: true, grade, captured: 2, killed: 0, civHurt: 0, unjustified: 0, special: true });
    const rw = g.career.onReport('campanha', { grade, total }, false, { unjustified: 0, civiliansHurt: 0, friendlyFire: 0, botsDown: 0 }, `camp:${m.id}:${this.stats.started}`, null, 0, 0, 0);
    const nx = nextMission(c, this.regs); const dl = g.world.lastDelta;
    const body = `<div class="report mission"><span class="grade">${grade}</span><b>${m.n}. ${m.title}</b><br>Missão concluída · ${Math.floor(this.t / 60)}:${String(Math.floor(this.t % 60)).padStart(2, '0')} · nota ${total}
      ${prev ? `<br><small>Repetição: ${comp.improved ? 'nova melhor nota' : `melhor nota mantida (${prev.best})`} · escolhas da 1ª vez preservadas</small>` : ''}
      <small><br>${this.lines.join('<br>')}${this.adj ? `<br>Ajustes da missão: ${this.adj > 0 ? '+' : ''}${this.adj}` : ''}${dl ? `<br>${dl.region}: crime ${dl.crime > 0 ? '+' : ''}${dl.crime.toFixed(1)} · confiança ${dl.trust > 0 ? '+' : ''}${dl.trust.toFixed(1)}` : ''}</small>
      ${comp.chapterDone ? `<p class="ending"><b>${CHAPTERS[comp.chapterDone - 1].title} concluído</b>${comp.chapterDone < 3 ? ` · ${CHAPTERS[comp.chapterDone].title} liberado` : ''}</p>` : ''}${endingHtml}
      ${g.career.reportHtml(rw)}</div>`;
    this.m = null; this.stages = []; const t = g.tac; const wasMorro = !!t.morroOp;
    const out = () => { if (wasMorro || t.morroOp) t.sp.end(); t.clearOcc(); g.useVehicle('viatura'); g.respawnAtBase(); };
    const rows: Row[] = [
      ...(nx ? [{ id: 'nextMission', label: `Próxima missão: ${nx.n}. ${nx.title}`, confirm: () => { out(); this.openBriefing(nx.id, () => this.openSelect(() => { t.backToPatrol(); g.resumeGame(); })); } }] : []),
      { id: 'select', label: 'Seleção de capítulos', confirm: () => { out(); this.openSelect(() => { t.backToPatrol(); g.resumeGame(); }); } },
      { id: 'cont', label: 'Voltar à patrulha', confirm: () => { out(); t.backToPatrol(); g.resumeGame(); } },
    ];
    void g.career.save('Campanha', false);
    g.openScreen(() => g.menu.showCustom('report', `<h2>Relatório da missão</h2>`, body, rows, null));
  }
  regionCenter(r: RegionId): { x: number; z: number } {
    const B = this.g.layout.bounds; const q = B * 0.5;
    return r === 'centro' ? { x: -q, z: -q } : r === 'vila_nova' ? { x: q, z: -q } : r === 'jardim' ? { x: -q, z: q } : r === 'porto' ? { x: q, z: q } : r === 'industrial' ? { x: 0, z: B + 120 } : r === 'aurora' ? { x: -B - 150, z: -20 } : { x: this.g.morroL.rx, z: this.g.morroL.start.z - 30 };
  }

  /** Testes/smoke: resolve a etapa atual do jeito que o jogador faria (fim da cena, ir ao alvo a pé ou de viatura,
   *  render/algemar suspeitos, atender vítimas, apreender provas). Etapas de ação específica (armário, estande)
   *  ficam para o teste executar. Retorna o tipo de etapa tratada. */
  debugAdvance(): string {
    const g = this.g, st = this.stage; if (!this.m || !st) return 'none';
    if (this.scene) { this.endScene(); return 'scene'; }
    const o = g.tac.occ; const live = o.phase === 'dispatch' || o.phase === 'onsite';
    if (live && o.kind === 'perseguicao' && !o.carStopped) { g.tac.debugStopChase(); if (!o.carStopped) return 'chase'; }
    const pending = o.suspects.some((q) => !['cuffed', 'down', 'escaped', 'released'].includes(q.state)) || o.victimsPending > 0 || o.evidencePending > 0;
    if (live && pending) {
      const c = g.tac.center(); if (g.mode === 'car') g.exitCar(true); Object.assign(g.player.pos, { x: c.x + o.site.nx * 3, y: g.district.collision.groundAt(c.x, c.z, 0.35, 1), z: c.z + o.site.nz * 3 });
      o.phase = 'onsite'; for (const q of o.suspects) { if (!['cuffed', 'down', 'escaped', 'released'].includes(q.state)) { q.state = 'cuffed'; (q as { frisk?: string }).frisk = 'done'; } }
      for (const v of o.victims) v.attended = true; for (const e of o.evidence) e.secured = true; return 'occ';
    }
    const tg = st.target?.(); if (!tg) return 'custom';
    const veh = /viatura/i.test(tg.name) && Math.hypot(tg.x - g.vehicle.x, tg.z - g.vehicle.z) < 1;
    if (veh) { if (g.mode !== 'car') { const v = g.vehicle; Object.assign(g.player.pos, { x: v.x + 1.6, y: 0.15, z: v.z }); g.enterCar(); } return 'embark'; }
    if (/viatura/i.test(st.sub?.() ?? '')) { if (g.mode !== 'car') { const v = g.vehicle; Object.assign(g.player.pos, { x: v.x + 1.6, y: 0.15, z: v.z }); g.enterCar(); } const v = g.vehicle; v.x = tg.x; v.z = tg.z; v.vx = 0; v.vz = 0; return 'drive'; }
    if (g.mode === 'car') g.exitCar(true); Object.assign(g.player.pos, { x: tg.x, y: g.district.collision.groundAt(tg.x, tg.z, 0.35, 1), z: tg.z }); return 'walk';
  }
  // ---------- cenas ----------
  private sceneStage(lines: Line[] | (() => Line[]), shot: Shot | null): Stage {
    return { label: 'Cena', scene: true, start: () => { const l = typeof lines === 'function' ? lines() : lines; if (l.length) this.startScene(l, shot); }, update: () => (this.scene ? 'run' : 'done') };
  }
  private startScene(lines: Line[], shot: Shot | null): void {
    const g = this.g; if (g.mode === 'car' && shot) g.exitCar(true);
    this.scene = { lines, k: 0, t: 0, shot, ang: 0 }; this.stats.scenes++; this.dlg.classList.remove('hidden'); g.hud.show(false); this.showLine(); g.sfx.radio();
  }
  private showLine(): void {
    const s = this.scene; if (!s) return; const l = s.lines[s.k]; const sp = CAST[l.who];
    (this.dlg.querySelector('.who') as HTMLElement).innerHTML = `<span style="color:${sp.color}">${sp.name}</span> <small>${sp.role}</small>`;
    (this.dlg.querySelector('.txt') as HTMLElement).textContent = l.text;
  }
  /** Chamado pelo Game no lugar do controle do jogador enquanto a cena roda. */
  updateScene(dt: number): void {
    const s = this.scene; if (!s) return; const g = this.g, inp = g.input; s.t += dt;
    if (inp.pressed('pause')) { this.endScene(); return; }
    const l = s.lines[s.k]; const dur = l.dur ?? Math.max(2.6, l.text.length * 0.06);
    if (s.t >= dur || (s.t > 0.25 && (inp.pressed('interact') || inp.keyPressed('Enter') || inp.keyPressed('Space')))) { s.k++; s.t = 0; if (s.k >= s.lines.length) { this.endScene(); return; } this.showLine(); g.sfx.ui(); }
    const cam = g.camera; if (s.shot) {
      s.ang += dt * (s.shot.orbit ?? 0.06); const a = s.shot.at(), f = s.shot.from(); const dx = f.x - a.x, dz = f.z - a.z; const c = Math.cos(s.ang), sn = Math.sin(s.ang);
      cam.position.set(a.x + dx * c - dz * sn, f.y, a.z + dx * sn + dz * c); cam.lookAt(a.x, a.y, a.z);
    }
  }
  endScene(): void { if (!this.scene) return; this.scene = null; this.dlg.classList.add('hidden'); this.g.hud.show(true); }
  /** Rádio sem cortar o controle (diálogo curto no aviso). */
  private radio(who: string, text: string, secs = 4): void { const sp = CAST[who]; this.g.sfx.radio(); this.g.hud.toast(`${sp.name.toUpperCase()}<br><small>${text}</small>`, secs); }

  // ---------- etapas genéricas ----------
  private P(name: string, x: number, z: number): P { return { name, x, z }; }
  private gotoStage(label: string, p: () => P, r: number, how: 'car' | 'foot' | 'any' = 'any', onArrive?: () => void): Stage {
    const g = this.g; let tgt: P | null = null;
    return { label, start: () => { tgt = p(); }, target: () => tgt,
      sub: () => (how === 'car' ? 'Com a viatura' : how === 'foot' ? 'A pé' : 'Siga o GPS'),
      update: () => { const q = g.mode === 'car' ? g.vehicle : g.player.pos; if (!tgt) return 'run'; const ok = Math.hypot(q.x - tgt.x, q.z - tgt.z) < r && (how === 'any' || (how === 'car') === (g.mode === 'car')); if (ok) { onArrive?.(); return 'done'; } return 'run'; } };
  }
  private occStage(label: string, make: () => ScriptSpec, opts: { limit?: number; onLimit?: () => void; sub?: (o: ScriptedOcc) => string; tick?: (o: ScriptedOcc, dt: number) => void; scoreTag?: string } = {}): Stage {
    const g = this.g; let o: ScriptedOcc | null = null; let late = false;
    return { label, start: () => { o = new ScriptedOcc(make(), SIDEWALK_H); g.tac.startScripted(o); late = false; },
      sub: () => (o ? (opts.sub ? opts.sub(o) : o.objective().sub) + (opts.limit && o.phase === 'dispatch' ? ` · ${Math.max(0, Math.ceil(opts.limit - o.time))} s` : '') : ''),
      update: (dt) => {
        if (!o) return 'run'; opts.tick?.(o, dt);
        if (opts.limit && !late && o.phase === 'dispatch' && o.time > opts.limit) { late = true; opts.onLimit?.(); }
        if (o.phase === 'failed') { this.failReason = o.failReason; return 'fail'; }
        if (o.phase === 'report') { o.submitReport(); const sc = o.score(); this.scores.push(sc.total); this.lines.push(`${opts.scoreTag ?? label}: ${sc.grade} (${sc.total}) — ${sc.lines[0]}`); g.sfx.radio(); return 'done'; }
        return 'run';
      } };
  }
  private encStage(label: string, kind: 'perseguicao' | 'resistencia' | 'morro', after?: () => void): Stage {
    const g = this.g;
    return { label, start: () => { g.tac.startEncounter(kind); },
      sub: () => g.tac.occ.objective().sub,
      update: () => {
        const o = g.tac.occ; if (o.phase === 'failed') { this.failReason = o.failReason; return 'fail'; }
        if (o.phase === 'report') { o.submitReport(); const sc = o.score(); this.scores.push(sc.total); this.lines.push(`${label}: ${sc.grade} (${sc.total}) — ${sc.lines[0]}`); after?.(); g.sfx.radio(); return 'done'; }
        return 'run';
      } };
  }
  private choiceStage(title: string, text: string, opts: { id: string; label: string; flag?: [string, string]; trust?: number; evidence?: number; then?: () => void }[]): Stage {
    const g = this.g; let chosen = false;
    return { label: 'Decisão', start: () => {
      chosen = false; this.stats.choices++;
      const rows: Row[] = opts.map((o) => ({ id: o.id, label: o.label, confirm: () => { if (o.flag) this.flags[o.flag[0]] = o.flag[1]; this.effects.trust += o.trust ?? 0; this.effects.evidence += o.evidence ?? 0; this.lines.push(`Decisão: ${o.label.replace(/<[^>]+>/g, '')}`); chosen = true; o.then?.(); g.resumeGame(); } }));
      g.openScreen(() => g.menu.showCustom('campaign', `<h2>${title}</h2>`, `<p class="text">${text}</p>`, rows, null));
    }, update: () => (chosen ? 'done' : 'run') };
  }
  private customStage(st: Stage): Stage { return st; }

  // ---------- locais ----------
  /** Fachada de um prédio comum da área (determinística), longe dos locais já usados. */
  site(region: RegionId, k: number, near?: { x: number; z: number; max: number }): Incident {
    const g = this.g, L = g.layout, B = L.bounds; const busy = [L.incident, L.stop, L.galpao, L.residencia, L.spawn, ...this.used].filter(Boolean) as { x: number; z: number }[];
    let pool: Building[] = region === 'industrial' ? (g.sectors?.exp.sectors.flatMap((s) => s.buildings) ?? []) : region === 'aurora' ? (g.aurora?.exp.sectors.flatMap((s) => s.buildings) ?? []) : L.buildings.filter((b) => !b.special);
    const name = (b: Building) => (b.shop >= 0 ? SHOP_SIGNS[b.shop] : region === 'industrial' ? 'Armazém ' + (100 + (hash(b.x0, b.z0) % 800)) : STREETS[hash(b.x0, b.z0) % STREETS.length]);
    let c = pool.map((b) => facadeOf(b, name(b))).filter((f) => (f.w ?? 0) >= 5 && g.world.regionAt(f.x + f.nx * 3, f.z + f.nz * 3) === region && (region === 'industrial' ? f.z > B + 30 && f.z < B + 200 && Math.abs(f.x) < B - 8 : region === 'aurora' ? g.aurora.inZone(f.x, f.z, -6) : Math.abs(f.x) < B - 8 && Math.abs(f.z) < B - 8) && !busy.some((q) => Math.hypot(q.x - f.x, q.z - f.z) < 28));
    if (near) { const n2 = c.filter((f) => Math.hypot(f.x - near.x, f.z - near.z) < near.max); if (n2.length) c = n2; }
    c.sort((a, b) => hash(a.x, a.z) - hash(b.x, b.z)); void pool; pool = [];
    const f = c[k % Math.max(1, c.length)] ?? { ...L.incident }; this.used.push({ x: f.x, z: f.z }); return f;
  }
  /** CP08: fachada de um interior do Jardim Aurora (bar, mercadinho, predio = Bloco 4). */
  aurora(kind: 'bar' | 'mercadinho' | 'predio'): Incident {
    const it = this.g.aurora?.exp.interiors.find((q) => q.kind === kind); if (!it) return this.site('aurora', 1);
    const f = facadeOf(it.b, it.name); this.used.push({ x: f.x, z: f.z }); return f;
  }
  private bat(): P { const s = this.g.layout.spawn; return this.P('Batalhão da UOE', s.x, s.z); }
  private shotAt(x: number, z: number, h = 1.5, dist = 7, hy = 3.2): Shot { return { at: () => ({ x, y: h, z }), from: () => ({ x: x + dist * 0.7, y: hy, z: z + dist * 0.7 }), orbit: 0.08 }; }
  private shotSquad(): Shot { const t = this.g.tac; return { at: () => { const b = t.squad.bots[0]; return { x: b.x, y: b.y + 1.5, z: b.z }; }, from: () => { const b = t.squad.bots[0]; return { x: b.x + 4, y: b.y + 2.6, z: b.z + 4 }; }, orbit: 0.1 }; }
  private shotSite(f: Incident, out = 8): Shot { return this.shotAt(f.x + f.nx * 2, f.z + f.nz * 2, 1.4, out, 4); }

  // ---------- roteiros ----------
  private build(m: MissionDef): Stage[] {
    switch (m.id) {
      case 'm01': return this.m01(); case 'm02': return this.m02(); case 'm03': return this.m03(); case 'm04': return this.m04();
      case 'm05': return this.m05(); case 'm06': return this.m06(); case 'm07': return this.m07(); case 'm08': return this.m08();
      case 'm09': return this.m09(); case 'm10': return this.m10(); case 'm11': return this.m11(); case 'm12': return this.m12();
    }
  }
  private m01(): Stage[] {
    const g = this.g, t = g.tac; let arm0 = 0; const f = this.site('centro', 3, { ...this.bat(), max: 120 });
    return [
      this.sceneStage([{ who: 'duarte', text: 'Rafael Torres, transferido do 9º. Aqui na UOE a gente responde por cada disparo.' }, { who: 'vidal', text: 'Armário primeiro, estande depois. Quero ver essa mão firme antes de te levar pra rua.' }, { who: 'caio', text: 'Bem-vindo, Torres. Eu cuido do rádio, você cuida de não me envergonhar.' }], this.shotSquad()),
      this.customStage({ label: 'Equipe-se no armário do batalhão', start: () => { arm0 = t.armoryUses; }, target: () => ({ name: 'Armário do batalhão', ...t.armoryPos }), sub: () => 'E no armário · "Confirmar e equipar"', update: () => (t.armoryUses > arm0 ? 'done' : 'run') }),
      this.customStage({ label: 'Acerte 6 alvos no estande', start: () => { g.resetRange(); }, target: () => { const r = g.layout.targets[0]; return r ? { name: 'Estande', x: r.x, z: r.z } : null; }, sub: () => `Alvos: ${g.rangeHits}/6`, update: () => (g.rangeHits >= 6 ? 'done' : 'run') }),
      this.customStage({ label: 'Embarque na viatura UOE-01', target: () => ({ name: 'Viatura UOE-01', x: g.vehicle.x, z: g.vehicle.z }), sub: () => 'E perto da viatura', update: () => (g.mode === 'car' ? 'done' : 'run') }),
      this.gotoStage('Patrulhe até a Rua indicada', () => this.P(f.name, f.x + f.nx * 12, f.z + f.nz * 12), 26, 'car', () => this.radio('vidal', 'Tá vendo aquele sujeito? Desce comigo. Comando verbal antes de tudo.')),
      this.occStage('Aborde o indivíduo em atitude suspeita', () => ({ name: `Atitude suspeita — ${f.name}`, site: f, base: 'abordagem', seed: 811, arriveR: 40, failOnEscape: true, suspects: [{ name: 'Abordado', at: { o: 1.6, t: 0.5 }, aggr: 0.15, escapeR: 90 }] }), { scoreTag: 'Abordagem' }),
      this.sceneStage([{ who: 'vidal', text: 'Revista feita, decisão certa. É isso que a Capitã quer: a lei do lado da gente.' }, { who: 'duarte', text: 'Bom primeiro turno, Torres. Amanhã tem trabalho de verdade.' }], this.shotSquad()),
    ];
  }
  private m02(): Stage[] {
    const g = this.g; const f = this.aurora('mercadinho'); let lateHurt = false;
    return [
      this.sceneStage([{ who: 'central', text: 'UOE-01, assalto em andamento no Mercadinho do Zé, Jardim Aurora. Três moradores rendidos, dois armados.' }, { who: 'duarte', text: 'Sirene ligada e pé na Estrada da Aurora, Torres. Dois minutos e meio ou alguém sai ferido.' }], this.shotAt(g.vehicle.x, g.vehicle.z, 1.2, 7, 2.6)),
      this.customStage({ label: 'Embarque na viatura', target: () => ({ name: 'Viatura UOE-01', x: g.vehicle.x, z: g.vehicle.z }), update: () => (g.mode === 'car' ? 'done' : 'run') }),
      this.occStage('Chegue ao Jardim Aurora e contenha o assalto', () => ({ name: `Assalto com reféns — ${f.name}`, site: f, seed: 1202, arriveR: 38, goText: 'Chegue em até 2 min 30 s pela Estrada da Aurora (sirene: F)',
        suspects: [{ name: 'Assaltante 1', at: { o: 1.8, t: 2.6 }, armed: true, aggr: 0.7 }, { name: 'Assaltante 2', at: { o: 2.2, t: -2.4 }, armed: true, aggr: 0.45 }, { name: 'Olheiro', at: { o: 4.5, t: 4.5 }, aggr: 0.25 }],
        victims: [{ name: 'Moradora', at: { o: 0.8, t: 0.9 }, tag: 'MORADORA · ATENDER' }, { name: 'Morador', at: { o: 0.8, t: -0.7 }, tag: 'MORADOR · ATENDER' }, { name: 'Comerciante', at: { o: 0.9, t: -2.0 }, tag: 'COMERCIANTE · ATENDER' }] }),
        { limit: 150, onLimit: () => { lateHurt = true; this.adj -= 10; this.lines.push('Chegada após 2 min 30 s: um morador foi agredido (−10)'); this.radio('central', 'UOE-01, os assaltantes agrediram um morador. Acelera!'); }, scoreTag: 'Assalto com reféns' }),
      this.sceneStage([{ who: 'duarte', text: lateHurt ? 'Contido, mas chegamos tarde. O relatório vai registrar isso.' : 'Rápido e limpo. Os moradores vão lembrar quem chegou primeiro.' }, { who: 'caio', text: 'Uma das armas tem a numeração raspada igual às do porto. Isso não é assalto comum.' }], this.shotSite(f)),
    ];
  }
  private m03(): Stage[] {
    const g = this.g; const fi = this.site('porto', 0); const ev = [this.site('porto', 2, { x: fi.x, z: fi.z, max: 90 }), this.site('porto', 4, { x: fi.x, z: fi.z, max: 90 }), this.site('porto', 6, { x: fi.x, z: fi.z, max: 90 })]; const fv = this.site('porto', 8);
    let o: ScriptedOcc | null = null;
    return [
      this.sceneStage([{ who: 'livia', text: 'O conferente se chama Josué. Ele vai estar perto do armazém, fingindo que espera ônibus.' }, { who: 'vidal', text: 'Sem farda chamando atenção. Para a viatura longe e vai a pé.' }], this.shotSquad()),
      this.gotoStage('Encontre o informante no porto', () => this.P('Informante (Josué)', fi.x + fi.nx * 2, fi.z + fi.nz * 2), 4, 'foot'),
      this.sceneStage([{ who: 'livia', text: '(rádio) É ele. Escuta o que ele tem a dizer.' }, { who: 'torres', text: 'Josué? UOE. Fala baixo e me diz onde olhar.' }, { who: 'livia', text: 'Ele marcou três pontos: notas de carga rasgadas, um lacre rompido e um celular descartado. Cuidado: tem vigia.' }], this.shotSite(fi, 6)),
      this.customStage({ label: 'Recolha as 3 provas indicadas', start: () => {
        o = new ScriptedOcc({ name: 'Rastro de cargas', site: fi, seed: 303, arriveR: 1e6, suspects: [], evidence: [{ label: 'Notas de carga rasgadas', at: { x: ev[0].x + ev[0].nx * 1.5, z: ev[0].z + ev[0].nz * 1.5 } }, { label: 'Lacre de contêiner rompido', at: { x: ev[1].x + ev[1].nx * 1.5, z: ev[1].z + ev[1].nz * 1.5 } }, { label: 'Celular descartado', at: { x: ev[2].x + ev[2].nx * 1.5, z: ev[2].z + ev[2].nz * 1.5 } }] }, SIDEWALK_H);
        g.tac.startScripted(o); },
        target: () => { const p = g.player.pos; const e = o?.evidence.filter((q) => !q.secured).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]; return e ? { name: e.label, x: e.x, z: e.z } : null; },
        sub: () => `Provas: ${o ? o.evidence.filter((e) => e.secured).length : 0}/3 · E para apreender`,
        update: () => { if (!o) return 'run'; if (o.evidencePending === 0) { o.phase = 'done'; this.effects.evidence += 10; this.lines.push('Provas do porto: 3/3'); return 'done'; } return 'run'; } }),
      this.occStage('Aborde o vigia da quadrilha', () => ({ name: 'Vigia da quadrilha', site: fv, base: 'abordagem', seed: 3031, arriveR: 35, failOnEscape: true, goText: 'O vigia viu você recolher as provas — alcance-o', suspects: [{ name: 'Vigia', at: { o: 2, t: 0 }, aggr: 0.35, hidden: true, escapeR: 95 }] }), { scoreTag: 'Vigia abordado' }),
      this.choiceStage('Cadeia de custódia', 'As provas e o celular do vigia podem ir direto para a Investigadora Lívia (inteligência, sigilo) ou ser registradas no batalhão pela Capitã Duarte (rápido, mas mais gente vê).', [
        { id: 'livia', label: 'Entregar à Investigadora Lívia Rocha (sigilo)', flag: ['evidence', 'livia'], evidence: 10, trust: 2 },
        { id: 'capita', label: 'Registrar no batalhão com a Capitã Duarte (rapidez)', flag: ['evidence', 'capita'], evidence: 4, trust: 5 },
      ]),
      this.sceneStage([{ who: 'livia', text: 'O celular tem uma conversa: "carga sai pela Vila Nova amanhã, motorista é o Biel".' }, { who: 'duarte', text: 'Então amanhã a Vila Nova é nossa.' }], this.shotSquad()),
    ];
  }
  private m04(): Stage[] {
    const g = this.g; const fr = this.site('vila_nova', 2);
    return [
      this.sceneStage([{ who: 'central', text: 'Atenção UOE-01: sedã cinza da quadrilha do porto em alta velocidade, saindo da Vila Nova.' }, { who: 'caio', text: 'É o Biel. Para o carro com PIT — sem tiro em via pública.' }], this.shotAt(g.vehicle.x, g.vehicle.z, 1.2, 7, 2.6)),
      this.customStage({ label: 'Embarque na viatura', target: () => ({ name: 'Viatura UOE-01', x: g.vehicle.x, z: g.vehicle.z }), update: () => (g.mode === 'car' ? 'done' : 'run') }),
      this.encStage('Intercepte o veículo e prenda o motorista', 'perseguicao', () => this.radio('caio', 'Biel abriu o bico: a carga vai pra um receptador numa loja da Vila Nova.')),
      this.occStage('Prenda o receptador no ponto de entrega', () => ({ name: `Receptador — ${fr.name}`, site: fr, seed: 404, arriveR: 36, goText: 'Ponto de entrega indicado pelo motorista',
        suspects: [{ name: 'Receptador', at: { o: 1.5, t: 0.4 }, aggr: 0.3 }, { name: 'Segurança do receptador', at: { o: 2.4, t: -2.2 }, armed: true, aggr: 0.5 }], evidence: [{ label: 'Caixas da carga roubada', at: { o: 1.0, t: 2.2 } }] }), { scoreTag: 'Receptador' }),
      this.sceneStage([{ who: 'livia', text: 'As caixas têm o selo da Ferraz Logística. Augusto Ferraz… empresário respeitado.' }, { who: 'duarte', text: 'Respeitado até hoje. Ato encerrado, Torres: a cidade ferveu e vocês seguraram.' }], this.shotSite(fr)),
    ];
  }
  // ----- Ato II -----
  private m05(): Stage[] {
    const g = this.g, t = g.tac; const fh = this.aurora('predio'); const warned = !!this.m?.alt && reqMet(this.m.alt, this.regs); this.flags.m05 = warned ? 'avisado' : 'surpresa'; let o: ScriptedOcc | null = null; let wit: CampVictim | null = null; let embarked = false; let amb: Incident | null = null;
    const follow = (dt: number) => { if (!wit || !wit.active) return; const p = g.player.pos; const d = Math.hypot(p.x - wit.x, p.z - wit.z);
      if (d > 30) { wit.x = p.x + 1.5; wit.z = p.z + 1.5; } else if (d > 2.4) { const sp = Math.min(4.2, d * 1.2); wit.pose = 'walk'; wit.yaw = Math.atan2(-(p.x - wit.x), -(p.z - wit.z)); moveActor(g.district.collision, wit, ((p.x - wit.x) / d) * sp, ((p.z - wit.z) / d) * sp, dt, t.bounds); wit.phase += dt * sp * 2.2; } else { wit.pose = 'walk'; wit.speed = 0; } };
    return [
      this.sceneStage([{ who: 'meireles', text: 'A Dona Neide aceitou depor. Ela está no Bloco 4 do Conjunto Aurora, com as malas prontas.' }, { who: 'duarte', text: 'Rota curta, sem rádio aberto. Se der emboscada, é porque vazou de dentro.' }], this.shotSquad()),
      this.gotoStage('Busque a testemunha no Bloco 4 (Conjunto Aurora)', () => this.P('Casa da testemunha', fh.x + fh.nx * 2.5, fh.z + fh.nz * 2.5), 5, 'foot'),
      this.customStage({ label: 'Escolte a testemunha até a viatura', start: () => {
        embarked = false; o = new ScriptedOcc({ name: 'Escolta da testemunha', site: fh, seed: 505, arriveR: 1e6, suspects: [], victims: [{ name: 'Neide Alves (testemunha)', at: { o: 1.6, t: 0 }, sit: false, attended: true, tag: 'TESTEMUNHA' }], secured: () => false }, SIDEWALK_H);
        t.startScripted(o); wit = o.victims[0] as CampVictim; this.radio('testemunha', 'Estou pronta, policial. Vou atrás de você.'); },
        target: () => ({ name: 'Viatura UOE-01', x: g.vehicle.x, z: g.vehicle.z }), sub: () => (wit ? `Testemunha a ${Math.round(Math.hypot(wit.x - g.player.pos.x, wit.z - g.player.pos.z))} m · entre na viatura com ela por perto` : ''),
        update: (dt) => { if (!wit) return 'run'; if (!wit.vitals.alive) { this.failReason = 'A testemunha foi morta.'; return 'fail'; } follow(dt);
          if (g.mode === 'car' && Math.hypot(wit.x - g.vehicle.x, wit.z - g.vehicle.z) < 9) { wit.active = false; embarked = true; return 'done'; } return 'run'; } }),
      this.customStage({ label: 'Leve a testemunha ao batalhão', start: () => { amb = null; }, target: () => this.bat(), sub: () => 'Com a viatura · atenção à rota',
        update: () => { if (!embarked) return 'run'; const v = g.vehicle; const b = this.bat(); const d0 = Math.hypot(fh.x - b.x, fh.z - b.z), d = Math.hypot(v.x - b.x, v.z - b.z);
          if (d < d0 * 0.6 || d < 70) { const fx = v.x + v.fwdX * 32, fz = v.z + v.fwdZ * 32; amb = this.nearestFacade(fx, fz); return 'done'; } return 'run'; } }),
      this.occStage('Emboscada! Proteja a testemunha', () => ({ name: 'Emboscada contra a escolta', site: amb!, seed: 5051, arriveR: 1e6, suspects: [{ name: 'Atirador 1', at: { o: 2.5, t: 2.5 }, armed: true, aggr: 0.85 }, { name: 'Atirador 2', at: { o: 3.0, t: -2.5 }, armed: true, aggr: 0.75 }, ...(warned ? [] : [{ name: 'Atirador 3', at: { o: 1.5, t: 5.0 }, armed: true, aggr: 0.6 }])] }),
        { scoreTag: 'Emboscada', tick: (oo) => { if (oo.time < 0.1 && warned) this.radio('cida', 'Policial, é a Cida do bar. Tem dois esperando vocês na esquina — o terceiro desistiu quando viu a gente olhando.', 5); else if (oo.time < 0.1) this.radio('vidal', 'Emboscada! Desce e protege o carro — a testemunha fica abaixada lá dentro.'); } }),
      this.gotoStage('Leve a testemunha ao batalhão', () => this.bat(), 16, 'car'),
      this.sceneStage([{ who: 'testemunha', text: 'Eles sabiam o caminho… Quem contou pra eles?' }, { who: 'duarte', text: 'É o que eu vou descobrir. Obrigada, Torres. Ela está viva por sua causa.' }], this.shotSquad()),
    ];
  }
  nearestFacade(x: number, z: number): Incident {
    const L = this.g.layout; let best: Incident | null = null, bd = 1e9;
    for (const b of L.buildings) { if (b.special) continue; const f = facadeOf(b, STREETS[hash(b.x0, b.z0) % STREETS.length]); if ((f.w ?? 0) < 5) continue; const d = Math.hypot(f.x - x, f.z - z); if (d < bd) { bd = d; best = f; } }
    return best ?? { ...L.incident };
  }
  private m06(): Stage[] {
    const g = this.g; const alt = !!this.m?.alt && reqMet(this.m.alt, this.regs); const f = this.site('industrial', 1);
    const guards = [{ name: 'Vigia armado 1', at: { o: 3, t: 4 }, armed: true, aggr: 0.7 }, { name: 'Vigia armado 2', at: { o: 2.5, t: -4 }, armed: true, aggr: 0.6 }, { name: 'Vigia armado 3', at: { o: 6, t: 0.5 }, armed: true, aggr: 0.5 }, { name: 'Capataz', at: { o: 1.5, t: 1 }, aggr: 0.3 }];
    if (alt) guards.splice(2, 1);
    return [
      this.sceneStage([{ who: 'livia', text: 'Armazém no Setor Industrial, galpão de fachada da Ferraz Logística. Trabalhadores sumidos há uma semana.' }, alt ? { who: 'vidal', text: 'Os moradores de lá confiam na gente agora: avisaram onde fica cada vigia. Um a menos pra gente.' } : { who: 'vidal', text: 'Ninguém lá fala com polícia. Vamos no escuro — conta os vigias antes de agir.' }], this.shotSquad()),
      this.gotoStage('Siga até o Setor Industrial', () => this.P('Setor Industrial', f.x + f.nx * 30, f.z + f.nz * 30), 30, 'any'),
      this.occStage('Liberte os desaparecidos e contenha os vigias', () => ({ name: `Armazém fantasma — ${f.name}`, site: f, seed: 606, arriveR: 45, suspects: guards,
        victims: [{ name: 'Trabalhador 1', at: { o: 0.8, t: 2.5 }, tag: 'DESAPARECIDO · ATENDER' }, { name: 'Trabalhadora', at: { o: 0.8, t: -2.5 }, tag: 'DESAPARECIDA · ATENDER' }, { name: 'Trabalhador 2', at: { o: 0.8, t: 0 }, tag: 'DESAPARECIDO · ATENDER' }],
        evidence: [{ label: 'Contabilidade da carga', at: { o: 1.2, t: 5.5 } }] }), { scoreTag: alt ? 'Armazém (entrada lateral)' : 'Armazém (assalto)' }),
      this.customStage({ label: 'Registro', update: () => { this.flags.m06 = alt ? 'furtivo' : 'assalto'; this.effects.evidence += 12; return 'done'; } }),
      this.sceneStage([{ who: 'livia', text: 'A contabilidade tem pagamentos mensais a um tal "B." — com as datas das nossas operações.' }, { who: 'duarte', text: '"B." Alguém da casa. Quero esse nome.' }], this.shotSite(f)),
    ];
  }
  private m07(): Stage[] {
    const g = this.g; const f = this.site('centro', 6); let o: ScriptedOcc | null = null; let choice = '';
    return [
      this.sceneStage([{ who: 'livia', text: 'Duas da manhã. Brandão vai buscar um envelope atrás de uma loja no Centro.' }, { who: 'duarte', text: 'Pega o envelope antes dele. Depois decide como abordar — mas lembra que ele é um de nós… ou era.' }], this.shotSquad()),
      this.gotoStage('Vá ao ponto de encontro (madrugada)', () => this.P('Ponto de encontro', f.x + f.nx * 3, f.z + f.nz * 3), 6, 'any'),
      this.customStage({ label: 'Recolha o envelope deixado para Brandão', start: () => { o = new ScriptedOcc({ name: 'O preço do silêncio', site: f, seed: 707, arriveR: 1e6, base: 'abordagem', suspects: [], evidence: [{ label: 'Envelope com dinheiro e anotações', at: { o: 0.8, t: 1.2 } }] }, SIDEWALK_H); g.tac.startScripted(o); },
        target: () => { const e = o?.evidence[0]; return e && !e.secured ? { name: 'Envelope', x: e.x, z: e.z } : null; }, sub: () => 'E para apreender',
        update: () => (o && o.evidencePending === 0 ? 'done' : 'run') }),
      this.sceneStage([{ who: 'livia', text: '(rádio) Carro chegando. É ele. Brandão desceu sozinho.' }, { who: 'brandao', text: 'Torres? O que você tá fazendo aqui a essa hora?' }], this.shotSite(f, 7)),
      this.occStage('Aborde o Cabo Brandão', () => ({ name: 'Abordagem: Cabo Ítalo Brandão', site: f, base: 'abordagem', seed: 7071, arriveR: 1e6, failOnEscape: true, suspects: [{ name: 'Cabo Brandão', at: { o: 3.2, t: -1.5 }, aggr: 0.3, hidden: true, escapeR: 80 }],
        secured: (oo) => oo.suspects[0]?.frisk !== 'none' && (oo.suspects[0]?.state === 'kneel' || oo.suspects[0]?.state === 'cuffed' || oo.suspects[0]?.state === 'surrender') }), { scoreTag: 'Abordagem de Brandão' }),
      this.choiceStage('O preço do silêncio', 'Brandão está rendido, com uma pistola sem registro. Ele oferece o nome de quem paga a propina em troca de ir embora.<br><small>Prender = processo mais forte e confiança institucional. Liberar = informação agora, mas ele pode avisar os grupos.</small>', [
        { id: 'prender', label: 'Prender Brandão (mandado e provas)', flag: ['brandao', 'preso'], trust: 10, evidence: 10, then: () => { choice = 'preso'; } },
        { id: 'liberar', label: 'Liberar em troca do nome do chefe', flag: ['brandao', 'liberado'], trust: -8, evidence: 6, then: () => { choice = 'liberado'; } },
      ]),
      this.customStage({ label: 'Conclua a decisão', start: () => { const s = g.tac.occ.suspects[0]; if (choice === 'liberado' && s) { s.state = 'released'; s.active = false; } },
        target: () => { const s = g.tac.occ.suspects[0]; return s && choice === 'preso' ? { name: 'Cabo Brandão', x: s.x, z: s.z } : null; },
        sub: () => (choice === 'preso' ? 'Algeme Brandão (segure E)' : 'Brandão foi liberado'),
        update: () => { const s = g.tac.occ.suspects[0]; if (choice !== 'preso') return 'done'; if (!s) return 'done'; if (s.state === 'cuffed') { this.scores.push(95); this.lines.push('Brandão preso com a arma sem registro'); return 'done'; } if (s.state === 'escaped') { this.failReason = 'Brandão fugiu.'; return 'fail'; } return 'run'; } }),
      this.sceneStage(() => choice === 'liberado' ? [{ who: 'brandao', text: 'O dinheiro vem da Ferraz Logística… mas quem manda na gente é alguém acima da Capitã. Agora me deixa ir.' }, { who: 'livia', text: 'Ele vai avisar alguém. Mas agora sabemos: o oficial corrupto está acima da Capitã.' }] : [{ who: 'brandao', text: 'Vocês não sabem com quem estão mexendo. Tem gente acima da Capitã nisso.' }, { who: 'duarte', text: 'Então ele vai ter tempo de pensar numa cela. O processo agradece.' }], this.shotSite(f, 7)),
    ];
  }
  private m08(): Stage[] {
    const g = this.g; const a = this.site('vila_nova', 1, { x: 40, z: -30, max: 60 }); const b = this.site('porto', 1, { x: a.x, z: 30, max: 100 });
    const warned = this.c.flags.brandao === 'liberado'; let o: ScriptedOcc | null = null; const lost = new Set<number>(); const bleed = 150;
    const sus = [{ name: 'Grupo Ferraz 1', at: { x: a.x + a.nx * 2.5, z: a.z + a.nz * 2.5 }, aggr: 0.35 }, { name: 'Grupo Moura 1', at: { x: a.x + a.nx * 3 + a.nz * 2, z: a.z + a.nz * 3 - a.nx * 2 }, aggr: 0.35 }, { name: 'Atirador (Moura)', at: { x: a.x + a.nx * 6, z: a.z + a.nz * 6 }, armed: true, aggr: 0.6 },
      { name: 'Grupo Ferraz 2', at: { x: b.x + b.nx * 2.5, z: b.z + b.nz * 2.5 }, aggr: 0.35 }, { name: 'Grupo Moura 2', at: { x: b.x + b.nx * 3 - b.nz * 2, z: b.z + b.nz * 3 + b.nx * 2 }, aggr: 0.35 }];
    if (warned) sus.push({ name: 'Atirador avisado por Brandão', at: { x: b.x + b.nx * 6, z: b.z + b.nz * 6 }, armed: true, aggr: 0.8 });
    const nearSite = (): P => { const p = g.player.pos; const open = (f: Incident) => !!o && (o.suspects.some((s) => s.active && Math.hypot(s.anchorX - f.x, s.anchorZ - f.z) < 12 && !['cuffed', 'down', 'released', 'escaped'].includes(s.state)) || o.victims.some((v) => !v.attended && Math.hypot(v.x - f.x, v.z - f.z) < 12));
      const list = [a, b].filter(open); const f = list.sort((x, y) => Math.hypot(x.x - p.x, x.z - p.z) - Math.hypot(y.x - p.x, y.z - p.z))[0] ?? a; return { name: f === a ? 'Confronto na Vila Nova' : 'Confronto na Beira-Porto', x: f.x + f.nx * 2, z: f.z + f.nz * 2 }; };
    return [
      this.sceneStage([{ who: 'central', text: 'Todas as unidades: confronto entre grupos rivais em dois pontos. Civis feridos nos dois.' }, warned ? { who: 'vidal', text: 'Brandão avisou eles. Tem mais arma na Beira-Porto do que devia.' } : { who: 'vidal', text: 'Brandão está preso, os grupos não sabiam que a gente vinha. Vantagem nossa.' }], this.shotSquad()),
      this.occStage('Contenha os dois confrontos e atenda os civis', () => ({ name: 'Cidade dividida', site: a, seed: 808, arriveR: 1e6, suspects: sus,
        victims: [{ name: 'Civil ferido (Vila Nova)', at: { x: a.x + a.nx * 1.2 - a.nz * 3, z: a.z + a.nz * 1.2 + a.nx * 3 }, tag: 'CIVIL FERIDO · ATENDER' }, { name: 'Civil ferida (Beira-Porto)', at: { x: b.x + b.nx * 1.2 + b.nz * 3, z: b.z + b.nz * 1.2 - b.nx * 3 }, tag: 'CIVIL FERIDA · ATENDER' }] }),
        { scoreTag: 'Cidade dividida', sub: (oo) => { const left = oo.victims.filter((v) => !v.attended).length; return `${oo.suspects.filter((s) => !['cuffed', 'down', 'released', 'escaped'].includes(s.state)).length} envolvido(s) · ${left} civil(is) sangrando${left ? ` · ${Math.max(0, Math.ceil(bleed - oo.time))} s` : ''}`; },
          tick: (oo) => { o = oo; if (oo.time > bleed) oo.victims.forEach((v, i) => { if (!v.attended && !lost.has(i)) { lost.add(i); v.attended = true; (v as CampVictim).tag = 'REMOVIDO EM ESTADO GRAVE'; this.adj -= 12; this.lines.push(`${v.name}: removido em estado grave pelo SAMU (−12)`); this.radio('central', `${v.name} removido pelo SAMU em estado grave.`); } }); } }),
      this.customStage({ label: 'Balanço', update: () => { this.flags.m08 = lost.size ? 'parcial' : 'contido'; this.effects.trust += lost.size ? -4 : 6; return 'done'; } }),
      this.sceneStage(() => (lost.size ? [{ who: 'duarte', text: 'Contivemos, mas teve civil saindo em estado grave. A cidade viu isso.' }] : [{ who: 'duarte', text: 'Ninguém saiu sangrando do fogo cruzado. Hoje a UOE foi a linha entre os dois lados.' }]), this.shotSquad()),
    ].map((s) => { if (s.label === 'Contenha os dois confrontos e atenda os civis') s.target = nearSite; return s; });
  }
  // ----- Ato III -----
  private m09(): Stage[] {
    const g = this.g; const sites = [this.site('centro', 9), this.site('porto', 10), this.site('vila_nova', 7), this.aurora('bar')]; /* CP08: o último papel está escondido no Bar da Cida (Jardim Aurora) */ const fc = this.site('centro', 11);
    const labels = ['Contrato da Fachada Um', 'Extrato da Transportes Lírio', 'Procuração em nome de laranja', 'Planilha "contas B." (fundos do Bar da Cida)']; const lead = this.c.flags.evidence === 'livia';
    const doc = (k: number): Stage => { let o: ScriptedOcc | null = null; const f = sites[k];
      return { label: `Documento ${k + 1}/4: ${labels[k]}`, start: () => { o = new ScriptedOcc({ name: 'Contas ocultas', site: f, seed: 900 + k, arriveR: 1e6, suspects: [], evidence: [{ label: labels[k], at: { o: 1.2, t: 0.6 } }] }, SIDEWALK_H); g.tac.startScripted(o); if (k === 0 && lead) this.radio('livia', 'O celular do porto já me deu o primeiro endereço. Vai direto.'); },
        target: () => ({ name: labels[k], x: f.x + f.nx * 1.2, z: f.z + f.nz * 1.2 }), sub: () => 'E para apreender · cada documento indica o próximo',
        update: () => { if (o && o.evidencePending === 0) { this.effects.evidence += 5; return 'done'; } return 'run'; } }; };
    return [
      this.sceneStage([{ who: 'meireles', text: 'Quatro documentos, quatro endereços. Se a Ferraz souber, queima tudo em uma hora.' }, { who: 'livia', text: 'Comece pelo Centro. Eu vou cruzando os dados enquanto você anda.' }], this.shotSquad()),
      doc(0), doc(1), doc(2), doc(3),
      this.customStage({ label: 'Tempo da trilha', update: () => { const mins = this.t / 60; const a = mins < (lead ? 9 : 8) ? 8 : mins < 12 ? 0 : -8; this.adj += a; this.lines.push(`Trilha em ${mins.toFixed(1)} min (${a >= 0 ? '+' : ''}${a})`); return 'done'; } }),
      this.occStage('Prenda o contador de Ferraz', () => ({ name: `Contador de Ferraz — ${fc.name}`, site: fc, base: 'abordagem', seed: 909, arriveR: 32, failOnEscape: true, suspects: [{ name: 'Contador', at: { o: 1.6, t: 0.4 }, aggr: 0.45, hidden: true, escapeR: 90 }] }), { scoreTag: 'Contador' }),
      this.sceneStage([{ who: 'meireles', text: 'Com isso eu peço a prisão do Ferraz. E a planilha tem um pagamento para "Maj. B. Teles"… Major Bruno Teles, da corregedoria.' }, { who: 'duarte', text: 'O oficial corrupto é da corregedoria. Por isso nada andava.' }], this.shotSquad()),
    ];
  }
  private m10(): Stage[] {
    const g = this.g; const L = g.layout;
    return [
      this.sceneStage([{ who: 'meireles', text: 'Levaram a Dona Neide do abrigo. Sem ela, o Teles e o Ferraz saem livres.' }, { who: 'duarte', text: 'Galpão da Vila Esperança. Entrada tática, Torres. Ela sai viva.' }], this.shotAt(L.galpao.x + L.galpao.nx * 6, L.galpao.z + L.galpao.nz * 6, 1.6, 10, 5)),
      this.encStage('Entre no galpão e resgate a testemunha', 'resistencia'),
      this.sceneStage([{ who: 'testemunha', text: 'Eu sabia que vocês vinham. Amanhã eu falo tudo.' }, { who: 'vidal', text: 'Amanhã a gente vai buscar o Moura no morro. Descansa, Torres.' }], this.shotAt(L.galpao.x + L.galpao.nx * 3, L.galpao.z + L.galpao.nz * 3, 1.4, 6, 3)),
    ];
  }
  private m11(): Stage[] {
    const g = this.g, t = g.tac; const f = this.site('industrial', 3);
    return [
      this.sceneStage([{ who: 'duarte', text: 'Cinco da manhã. Mandados para Ferraz, Moura e o Major Teles. Primeiro o depósito de armas.' }, { who: 'vidal', text: 'Depois o blindado até o largo do Cruzeiro. Moura vivo, se der.' }], this.shotSquad()),
      this.occStage('Feche o depósito de armas no Setor Industrial', () => ({ name: `Depósito de armas — ${f.name}`, site: f, seed: 1111, arriveR: 45,
        suspects: [{ name: 'Guarda do depósito 1', at: { o: 3, t: 4 }, armed: true, aggr: 0.75 }, { name: 'Guarda do depósito 2', at: { o: 2.5, t: -4 }, armed: true, aggr: 0.7 }, { name: 'Gerente', at: { o: 1.5, t: 0 }, aggr: 0.3 }],
        evidence: [{ label: 'Caixas de fuzis', at: { o: 1, t: 3 } }, { label: 'Notas da Ferraz Logística', at: { o: 1, t: -3 } }] }), { scoreTag: 'Depósito de armas' }),
      this.customStage({ label: 'Rádio', update: () => { this.radio('duarte', 'Depósito fechado. Blindado esperando no batalhão — sobe o morro.'); return 'done'; } }),
      this.encStage('Suba o Morro do Cruzeiro e capture Dênis Moura', 'morro', () => { const mo = t.morroOp; if (mo) this.flags.moura = mo.outcome === 'capture' ? 'capture' : 'kill'; this.effects.evidence += mo?.outcome === 'capture' ? 10 : 2; }),
      this.sceneStage([{ who: 'moura', text: 'Vocês acham que acabou? O Ferraz paga o Teles, o Teles paga juiz…' }, { who: 'duarte', text: 'Então amanhã a gente vê o que o juiz faz com as provas.' }], null),
    ];
  }
  private m12(): Stage[] {
    const g = this.g; const fo = this.site('centro', 13); const c = this.c;
    return [
      this.sceneStage([{ who: 'meireles', text: 'O processo está nesta pasta, Torres. Leve até o fórum. Sem desvios.' }], this.shotSquad()),
      this.customStage({ label: 'Embarque na viatura com o processo', target: () => ({ name: 'Viatura UOE-01', x: g.vehicle.x, z: g.vehicle.z }), update: () => (g.mode === 'car' ? 'done' : 'run') }),
      this.gotoStage('Leve o processo ao fórum', () => this.P('Fórum de Santa Guanabara', fo.x + fo.nx * 10, fo.z + fo.nz * 10), 18, 'car'),
      this.customStage({ label: 'Julgamento', update: () => { this.scores.push(Math.round(50 + c.evidence * 0.3 + c.trust * 0.2)); return 'done'; } }),
      this.sceneStage(() => this.verdictLines(), this.shotSite(fo, 12)),
    ];
  }
  private verdictLines(): Line[] {
    const c = this.c; const e = endingFor(c, this.regs); const E = ENDINGS.find((q) => q.id === e)!; const regs = this.regs;
    const ids: RegionId[] = ['centro', 'vila_nova', 'jardim', 'porto', 'industrial', 'morro', 'aurora'];
    return [
      { who: 'meireles', text: `Provas válidas: ${Math.round(c.evidence)}/100. ${c.flags.brandao === 'preso' ? 'O depoimento do Cabo Brandão preso fechou a ligação com o Major Teles.' : 'Sem Brandão preso, a defesa atacou a ligação com o Major Teles.'}` },
      { who: 'meireles', text: c.flags.evidence === 'livia' ? 'A cadeia de custódia das provas do porto ficou intacta.' : 'A defesa questionou quem teve acesso às provas do porto no batalhão.' },
      { who: 'duarte', text: `Balanço da cidade: ${ids.map((r) => `${r.replace('_', ' ')} crime ${Math.round(regs[r].crime)} · confiança ${Math.round(regs[r].trust)}`).join(' | ')}` },
      { who: 'duarte', text: `${E.title}. ${E.text}` },
      { who: 'vidal', text: 'A sirene desliga, Torres. Amanhã a rua continua. A carreira também.' },
    ];
  }
}
