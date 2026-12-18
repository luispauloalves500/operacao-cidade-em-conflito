/** CP06 · Camada de carreira no jogo: save (IndexedDB), recompensas no relatório, loja do batalhão, residência
 *  (cama/guarda-roupa/armário pessoal), tela de carreira, melhorias da viatura e roupa (folga × serviço). */
import type { Game } from './Game';
import type { Row } from '../ui/menu';
import { type Career, newCareer, applyResult, buy, canBuy, caps, fitLoadout, allowedOutfits, onDuty, spreadMul, evaluation, nextRankInfo, endShift, RANKS, KINDS, COMPLEX, type Kind, type Grade, type Reward } from '../career/career';
import { SHOP, ITEM, CAT_LABEL, OUTFITS, type ShopCat } from '../career/shop';
import { SaveManager, openKV, MemoryKV, SaveError } from '../career/save';
import { buildResidencia, type Residencia } from '../world/residencia';
import { CAR } from '../vehicles/vehicle';
import { ENC_LABEL } from '../missions/occurrence';

const KLABEL = (k: Kind): string => (k === 'campanha' ? 'Missões da campanha' : ENC_LABEL[k]);
const fmt = (n: number) => n.toLocaleString('pt-BR');
export class CareerLayer {
  c: Career = newCareer(); sm: SaveManager = new SaveManager(new MemoryKV(), null);
  hasSave = false; source = 'nenhum'; loadError = ''; res: Residencia | null = null; gpsHome = false;
  private rewarded = new Set<string>(); lastReward: Reward | null = null; private shopCat: ShopCat = 'equipamento'; private confirmNew = false;
  constructor(private g: Game) {}
  /** Lê o save (antes do mundo tático: o loadout vem da carreira). */
  async load(): Promise<void> {
    const kv = await openKV(); this.sm = new SaveManager(kv);
    const r = await this.sm.load(); this.source = r.source; this.loadError = r.error ?? '';
    if (r.career) { this.c = r.career; this.hasSave = r.source !== 'migrado' ? true : true; if (r.source === 'migrado') await this.sm.save(this.c); } else { this.c = newCareer(); this.hasSave = false; }
  }
  get storage(): string { return this.sm.kv.kind; }
  /** Residência no mundo (chamado pelo Tactical antes da grade de navegação). */
  buildWorld(): void {
    const g = this.g, L = g.layout; const b = L.buildings.find((q) => q.special === 'residencia'); if (!b) return;
    this.res = buildResidencia(b, L.residencia, g.district.collision); g.scene.add(this.res.group); this.applyHome();
  }
  /** Aplica tudo o que a carreira muda no jogo: loadout permitido, viatura, roupa, dispersão. */
  applyAll(): void {
    const g = this.g, c = this.c; g.tac.loadout = fitLoadout(c, c.loadout); c.loadout = { ...g.tac.loadout }; g.tac.applyLoadout(false);
    const s = g.viaturaCar.spec as { maxSpeed: number; accel: number; grip: number; bulletMul: number };
    s.maxSpeed = CAR.maxSpeed * (this.owns('motor') ? 1.1 : 1); s.accel = CAR.accel * (this.owns('motor') ? 1.12 : 1); s.grip = CAR.grip * (this.owns('pneus') ? 1.15 : 1); s.bulletMul = CAR.bulletMul * (this.owns('blindagem_v') ? 0.6 : 1);
    g.spreadMul = spreadMul(c); this.applyOutfit(); this.applyHome();
  }
  owns(id: string): boolean { return this.c.owned.includes(id); }
  private applyOutfit(): void { const o = OUTFITS.find((q) => q.id === this.c.outfit) ?? OUTFITS[0]; this.g.vm.setArms(o.sleeve, this.owns('luvas_coyote') ? 0x8a7350 : 0x24282c); }
  /** Reforma (tapete/cortina/quadro) só com 'casa_melhor'; mobília só com 'mobilia'. Conferido também por quadro (homeCheck). */
  homeCheck(): boolean { if (!this.res) return true; const ok = this.res.reform.visible === this.owns('casa_melhor') && this.res.extra.visible === this.owns('mobilia'); if (!ok) this.applyHome(); return ok; }
  private applyHome(): void { if (!this.res) return; this.res.extra.visible = this.owns('mobilia'); this.res.reform.visible = this.owns('casa_melhor'); }
  get onDuty(): boolean { return onDuty(this.c); }
  get rankName(): string { return RANKS[this.c.rank].name; }
  hudLine(): string { const c = this.c; const n = nextRankInfo(c); return `${this.g.world ? `${this.g.world.clockText} · ` : ''}${this.rankName.toUpperCase()} · ${fmt(c.xp)} XP${n ? ` / ${fmt(n.xp)}` : ''} · R$ ${fmt(c.money)} · ${c.pr} PR${this.onDuty ? '' : ' · DE FOLGA'}`; }
  async save(reason: string, toast = true): Promise<boolean> {
    const g = this.g; this.c.loadout = { ...g.tac.loadout };
    const ok = await this.sm.save(this.c); this.hasSave = this.hasSave || ok;
    if (toast) g.hud.toast(ok ? `JOGO SALVO<br><small>${reason}</small>` : `FALHA AO SALVAR<br><small>${this.sm.lastError}</small>`, ok ? 1.6 : 3.5);
    return ok;
  }
  /** Autosave seguro (GDD: não salvar com morte iminente). */
  autosave(reason: string): void { if (!this.g.tac.playerAlive || this.g.tac.vitals.hp < 25) return; void this.save(reason); }

  // ---------- relatório → recompensas ----------
  onReport(kind: Kind, sc: { grade: string; total: number }, failed: boolean, conduct: { unjustified: number; civiliansHurt: number; friendlyFire: number; botsDown: number }, key: string, outcome: 'capture' | 'kill' | null, arrests: number, neutralized: number, shots: number): Reward | null {
    if (this.rewarded.has(key)) return this.lastReward; this.rewarded.add(key);
    const r = applyResult(this.c, { kind, grade: sc.grade as Grade, total: sc.total, failed, conduct, outcome, arrests, neutralized, shots }); this.lastReward = r;
    const g = this.g;
    if (r.rankUp !== null) { g.sfx.ding(); setTimeout(() => g.hud.toast(`PROMOÇÃO: ${RANKS[r.rankUp!].name.toUpperCase()}<br><small>Novos itens liberados na loja do batalhão</small>`, 4), 300); }
    void this.save('Autosave após o relatório', false);
    return r;
  }
  reportHtml(r: Reward | null): string {
    if (!r) return ''; const n = nextRankInfo(this.c);
    return `<div class="career-rep"><b>Carreira</b> · ${r.xp >= 0 ? '+' : ''}${r.xp} XP · +R$ ${fmt(r.money)} · +${r.pr} PR · reputação ${r.rep >= 0 ? '+' : ''}${r.rep}${r.rankUp !== null ? ` · <span class="up">PROMOVIDO A ${RANKS[r.rankUp].name.toUpperCase()}</span>` : ''}${r.pending ? ' · promoção pendente (avaliação mínima)' : ''}<br><small>${r.lines.join(' · ')}${n ? ` · próxima patente: ${n.name} (faltam ${fmt(n.need)} XP)` : ''}</small></div>`;
  }

  // ---------- telas ----------
  careerHtml(): string {
    const c = this.c; const n = nextRankInfo(c); const prev = RANKS[c.rank].xp; const pct = n ? Math.round(((c.xp - prev) / (n.xp - prev)) * 100) : 100;
    const rows = KINDS.map((k) => { const p = c.progress[k]; return `<tr><td>${KLABEL(k)} <small>(${COMPLEX[k]})</small></td><td>${p.done}</td><td>${p.failed}</td><td>${p.best || '—'}${p.best ? ` <small>${p.bestTotal}</small>` : ''}</td></tr>`; }).join('');
    const ad = this.g.adaptiveStatus();
    const adLine = `<p class="text"><b>Dificuldade adaptativa:</b> ${ad.enabled ? `${ad.tier} (${ad.mul.toFixed(2)}×)` : 'Desligada'} · média móvel: ${ad.samples ? `${ad.avg}/100 (${ad.samples} ocorr.)` : 'sem histórico'}</p>`;
    const hist = c.history.slice(-5).reverse().map((h) => `${KLABEL(h.kind)}: <b>${h.failed ? 'F' : h.grade}</b> ${h.xp >= 0 ? '+' : ''}${h.xp} XP`).join(' · ') || 'nenhuma ocorrência registrada';
    return `<div class="career">
      <div class="rank"><span class="badge">${'★'.repeat(c.rank + 1)}</span><b>${this.rankName}</b> · ${c.profile.callsign}<div class="xpbar"><i style="width:${pct}%"></i></div>
      <small>${fmt(c.xp)} XP${n ? ` · próxima: ${n.name} em ${fmt(n.xp)} XP (avaliação mínima ${n.minEval}${n.chapters ? ` · campanha: ${n.chapters} ato(s) concluído(s)` : ''})` : ' · patente máxima'}${c.pendingRank ? ' · <b>promoção pendente: melhore a avaliação ou avance na campanha</b>' : ''}</small></div>
      <table class="eco"><tr><td>Saldo pessoal</td><td>R$ ${fmt(c.money)}</td></tr><tr><td>Orçamento da UOE</td><td>${c.pr} PR</td></tr><tr><td>Reputação pública</td><td>${Math.round(c.reputation)}/100</td></tr><tr><td>Avaliação institucional</td><td>${evaluation(c)}/100</td></tr><tr><td>Turno atual</td><td>${c.shift.completed} ocorrência(s) · ${this.onDuty ? 'em serviço' : 'de folga'}</td></tr></table>
      <table><tr><th>Ocorrência</th><th>Concl.</th><th>Falhas</th><th>Melhor</th></tr>${rows}</table>
      <small>Últimas: ${hist}<br>Prisões ${c.stats.arrests} · neutralizados ${c.stats.neutralized} · força injustificada ${c.stats.unjustified} · turnos ${c.stats.shifts} · itens ${c.owned.length}/${SHOP.filter((i) => !i.consumable).length}<br>Save: ${this.storage} · ${c.saves} gravações${this.sm.lastError ? ` · <span style="color:#ff7a5a">${this.sm.lastError}</span>` : ''}</small></div>`;
  }
  openCareer(back: () => void): void {
    const g = this.g;
    const rows: Row[] = [
      { id: 'regions', label: 'Mapa regional (crime · confiança · presença)', confirm: () => this.openRegions(() => this.openCareer(back)) },
      { id: 'export', label: 'Exportar save (arquivo JSON)', confirm: () => this.exportFile() },
      { id: 'import', label: 'Importar save (arquivo JSON)', confirm: () => this.importFile(() => this.openCareer(back)) },
      { id: 'back', label: 'Voltar', confirm: back },
    ];
    g.menu.showCustom('career', '<h2>Carreira</h2>', this.careerHtml(), rows, back);
  }
  openRegions(back: () => void): void { const sm = this.g.side; this.g.menu.showCustom('regions', '<h2>Mapa regional</h2>', this.g.world.mapHtml() + (sm ? sm.html() : ''), [...(sm ? sm.rows() : []), { id: 'back', label: 'Voltar', confirm: back }], back); } // CP10: missões secundárias no mapa
  exportFile(): void {
    const blob = new Blob([this.sm.exportJSON(this.c)], { type: 'application/json' }); const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `occ-carreira-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    this.g.hud.toast('SAVE EXPORTADO<br><small>Arquivo JSON baixado</small>', 2);
  }
  importFile(done: () => void): void {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.onchange = async () => { const f = inp.files?.[0]; if (!f) return; const msg = await this.importText(await f.text()); this.g.hud.toast(msg, 3); done(); };
    inp.click();
  }
  /** Importa um JSON (também usado pelos testes). Retorna a mensagem mostrada ao jogador. */
  async importText(json: string): Promise<string> {
    try { this.c = await this.sm.importJSON(json); this.hasSave = true; this.rewarded.clear(); this.applyAll(); return `SAVE IMPORTADO<br><small>${this.rankName} · R$ ${fmt(this.c.money)}</small>`; }
    catch (e) { return `IMPORTAÇÃO RECUSADA<br><small>${e instanceof SaveError ? e.message : 'arquivo inválido'} · save atual mantido</small>`; }
  }
  async newCareer(): Promise<void> { this.c = newCareer(); this.rewarded.clear(); await this.sm.save(this.c); this.hasSave = true; this.applyAll(); }
  mainRows(): Row[] {
    return [
      { id: 'career', label: 'Carreira (patente, saldo, progresso, exportar/importar)', confirm: () => this.openCareer(() => this.g.menu.show('main')), disabled: () => !this.g.menu.ready },
      { id: 'newcareer', label: this.confirmNew ? 'Confirmar: apagar e começar nova carreira' : 'Nova carreira', confirm: () => { if (!this.hasSave || this.confirmNew) { this.confirmNew = false; void this.newCareer().then(() => this.g.menu.show('main')); } else { this.confirmNew = true; this.g.menu.show('main'); } }, disabled: () => !this.g.menu.ready },
    ];
  }
  playLabel(): string { return this.hasSave ? `Continuar carreira — ${this.rankName} · R$ ${fmt(this.c.money)}` : 'Nova carreira — Vila Esperança'; }

  // ---------- loja do batalhão ----------
  openShop(back: () => void): void {
    const g = this.g, c = this.c; const cats = Object.keys(CAT_LABEL) as ShopCat[];
    const st = (id: string) => { const k = canBuy(c, id); const it = ITEM[id]; return k === 'owned' ? 'Comprado' : k === 'rank' ? `Patente: ${RANKS[it.rank].name}` : k === 'funds' ? `${it.currency === 'PR' ? `${it.price} PR` : `R$ ${fmt(it.price)}`} · sem saldo` : `${it.currency === 'PR' ? `${it.price} PR` : `R$ ${fmt(it.price)}`}`; };
    const rows: Row[] = [
      { id: 'cat', label: 'Categoria', value: () => CAT_LABEL[this.shopCat], left: () => { this.shopCat = cats[(cats.indexOf(this.shopCat) + cats.length - 1) % cats.length]; this.openShop(back); }, right: () => { this.shopCat = cats[(cats.indexOf(this.shopCat) + 1) % cats.length]; this.openShop(back); } },
      ...SHOP.filter((i) => i.cat === this.shopCat).map((i): Row => ({ id: `buy_${i.id}`, label: `${i.name} <small>${i.desc}</small>`, value: () => st(i.id), confirm: () => this.purchase(i.id, back), left: () => {}, right: () => this.purchase(i.id, back), disabled: () => canBuy(c, i.id) === 'owned' })),
      { id: 'back', label: 'Voltar', confirm: back },
    ];
    g.menu.showCustom('shop', '<h2>Loja do batalhão</h2>', `<p class="hint">Saldo pessoal <b>R$ ${fmt(c.money)}</b> · Orçamento da UOE <b>${c.pr} PR</b> · ${this.rankName}<br>Equipamento, treinamento e viatura usam o orçamento da UOE; roupas, personalização e casa, o saldo pessoal. ◀ ▶ troca a categoria.</p>`, rows, back);
  }
  purchase(id: string, back?: () => void): string {
    const g = this.g; const k = buy(this.c, id); const it = ITEM[id];
    if (k === 'ok') {
      g.sfx.ding(); if (id === 'manutencao') { g.viaturaCar.damage = 0; }
      this.applyAll(); g.hud.toast(`COMPRADO<br><small>${it.name}</small>`, 2); void this.save('Compra registrada', false);
    } else g.hud.toast(`NÃO DISPONÍVEL<br><small>${k === 'rank' ? `Requer patente ${RANKS[it.rank].name}` : k === 'funds' ? 'Saldo insuficiente' : 'Já comprado'}</small>`, 2);
    if (back) this.openShop(back); return k;
  }

  // ---------- residência ----------
  homeTarget(): { name: string; x: number; z: number } | null { const r = this.res; return r ? { name: 'Residência', x: r.spots.door.x, z: r.spots.door.z } : null; }
  atHome(x: number, z: number): boolean { const r = this.res; if (!r) return false; const [a, b, c, d] = r.inner; return x > a && x < c && z > b && z < d; }
  candidates(px: number, pz: number, out: { kind: string; label: string; hold: number; ref: null; d: number }[]): void {
    const r = this.res; if (!r) return; const d = (p: { x: number; z: number }) => Math.hypot(p.x - px, p.z - pz);
    if (d(r.spots.bed) < 1.7) out.push({ kind: 'bed', label: 'Cama — descansar e salvar', hold: 0, ref: null, d: d(r.spots.bed) });
    if (d(r.spots.wardrobe) < 1.5) out.push({ kind: 'wardrobe', label: 'Guarda-roupa (roupa civil / farda)', hold: 0, ref: null, d: d(r.spots.wardrobe) });
    if (d(r.spots.locker) < 1.5) out.push({ kind: 'locker', label: 'Armário pessoal (equipamento)', hold: 0, ref: null, d: d(r.spots.locker) });
  }
  /** Descansar: recupera vida/proteção, encerra o turno (pagamento) e salva. */
  rest(): void {
    const g = this.g, t = g.tac; if (t.occ.phase === 'onsite' || t.occ.phase === 'report') { g.hud.toast('OCORRÊNCIA EM ANDAMENTO<br><small>Termine antes de descansar</small>', 2); return; }
    t.applyLoadout(false); const pay = endShift(this.c); this.c.stats.rests++; this.c.safe.place = 'residencia'; this.gpsHome = false; const slept = g.world ? g.world.rest() : '';
    g.sfx.ding(); g.hud.toast(`DESCANSO<br><small>${slept ? slept + ' · ' : ''}Vida e equipamento recuperados${pay ? ` · turno encerrado: +R$ ${pay}` : ''}</small>`, 3);
    void this.save('Descanso na residência', false);
  }
  openWardrobe(back: () => void): void {
    const g = this.g; const list = allowedOutfits(this.c);
    const rows: Row[] = [
      ...OUTFITS.map((o): Row => ({ id: `out_${o.id}`, label: o.name, value: () => (this.c.outfit === o.id ? 'Vestindo' : list.includes(o.id) ? '' : 'Loja'), confirm: () => { if (!list.includes(o.id)) return; this.c.outfit = o.id; this.applyOutfit(); g.hud.toast(o.civil ? 'DE FOLGA<br><small>Chamados do rádio suspensos até vestir a farda</small>' : 'EM SERVIÇO<br><small>Chamados do rádio retomados</small>', 2.5); void this.save('Roupa trocada', false); this.openWardrobe(back); }, disabled: () => !list.includes(o.id) })),
      { id: 'back', label: 'Voltar', confirm: back },
    ];
    g.menu.showCustom('shop', '<h2>Guarda-roupa</h2>', '<p class="hint">Roupa civil = folga (sem chamados). Roupas e personalização: loja do batalhão (saldo pessoal).</p>', rows, back);
  }
  capsText(): string { const k = caps(this.c); return `granadas até ${k.flash} · kits até ${k.med}`; }
}
