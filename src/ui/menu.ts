/** Menus (principal, opções, controles, créditos, pausa, benchmark) em DOM, navegáveis por mouse, teclado e gamepad. */
import { INTENSITIES, INTENSITY_LABEL } from '../combat/gunplay';
import { MenuNav, type NavItem, type NavInput } from './menuNav';
import { PRESETS, PRESET_ORDER, type Settings } from '../core/settings';

export interface MenuCallbacks {
  play(): void; benchmark(): void; resume(): void; quit(): void; restart(): void; restartOcc(): void; special(): void; settingsChanged(s: Settings): void; uiSound(): void;
  playLabel?(): string; mainExtra?(): Row[]; pauseExtra?(): Row[]; adaptiveInfo?(): string;
}
type ScreenId = 'main' | 'options' | 'controls' | 'credits' | 'pause' | 'bench' | 'armory' | 'report' | 'career' | 'shop' | 'regions' | 'campaign' | 'none';
export interface Row { id: string; label: string; value?: () => string; confirm?: () => void; left?: () => void; right?: () => void; disabled?: () => boolean; }

export const VERSION = 'v1.2.0';
export class Menu {
  readonly nav = new MenuNav();
  screen: ScreenId = 'none'; private prev: ScreenId = 'main';
  private root: HTMLDivElement; private rows: Row[] = []; private els: HTMLElement[] = [];
  ready = false; benchResult = '';
  constructor(private s: Settings, private cb: MenuCallbacks) {
    this.root = document.createElement('div'); this.root.id = 'menu'; this.root.className = 'screen hidden';
    document.body.appendChild(this.root);
    
    this.nav.onFocus = (_it, i) => { this.els.forEach((e, k) => e.classList.toggle('focus', k === i)); };
  }
  get open(): boolean { return this.screen !== 'none'; }
  private change(): void { this.cb.settingsChanged(this.s); this.refreshValues(); }
  private cyclePreset(d: number): void { const i = PRESET_ORDER.indexOf(this.s.preset); this.s.preset = PRESET_ORDER[(i + d + PRESET_ORDER.length) % PRESET_ORDER.length]; this.change(); }
  show(id: ScreenId): void {
    if (id !== 'options' && id !== 'controls') this.prev = id === 'none' ? this.prev : id;
    this.screen = id; document.body.classList.remove('report-open'); document.body.classList.toggle('menu-open', menuHidesHud(id)); this.root.classList.toggle('hidden', id === 'none'); this.root.classList.toggle('center', id === 'pause' || id === 'bench' || id === 'armory' || id === 'report' || id === 'career' || id === 'shop' || id === 'regions');
    if (id === 'none') return;
    const back = () => this.show(this.prev);
    let title = '', body = '', rows: Row[] = [], onBack: (() => void) | null = null;
    if (id === 'main') {
      title = '<h1 class="brand"><span>OPERAÇÃO</span>CIDADE EM<br>CONFLITO</h1><p class="tag">O crime não dorme. A cidade não pode esperar.</p>';
      rows = [
        { id: 'play', label: this.ready ? (this.cb.playLabel?.() ?? 'Jogar — Vila Esperança') : 'Carregando a cidade…', confirm: () => this.cb.play(), disabled: () => !this.ready },
        { id: 'bench', label: 'Benchmark de desempenho', confirm: () => this.cb.benchmark(), disabled: () => !this.ready },
        { id: 'options', label: 'Opções', confirm: () => this.show('options') },
        { id: 'controls', label: 'Controles', confirm: () => this.show('controls') },
        { id: 'credits', label: 'Créditos', confirm: () => this.show('credits') },
        { id: 'special', label: 'Operação especial — Morro do Cruzeiro', confirm: () => this.cb.special(), disabled: () => !this.ready },
        ...(this.cb.mainExtra?.() ?? []),
      ];
      body = '<p class="hint">Mouse, teclado (↑ ↓ Enter) ou controle (D-pad / analógico + A)</p>';
    } else if (id === 'options') {
      title = '<h2>Opções</h2>'; onBack = back;
      rows = [
        { id: 'preset', label: 'Qualidade gráfica', value: () => PRESETS[this.s.preset].label, left: () => this.cyclePreset(-1), right: () => this.cyclePreset(1) },
        { id: 'fov', label: 'Campo de visão', value: () => `${this.s.fov}°`, left: () => { this.s.fov = Math.max(75, this.s.fov - 5); this.change(); }, right: () => { this.s.fov = Math.min(105, this.s.fov + 5); this.change(); } },
        { id: 'sens', label: 'Sensibilidade', value: () => this.s.sensitivity.toFixed(1), left: () => { this.s.sensitivity = Math.max(0.2, +(this.s.sensitivity - 0.1).toFixed(1)); this.change(); }, right: () => { this.s.sensitivity = Math.min(3, +(this.s.sensitivity + 0.1).toFixed(1)); this.change(); } },
        { id: 'invert', label: 'Inverter eixo Y', value: () => (this.s.invertY ? 'Sim' : 'Não'), left: () => { this.s.invertY = !this.s.invertY; this.change(); }, right: () => { this.s.invertY = !this.s.invertY; this.change(); } },
        { id: 'bob', label: 'Balanço da câmera', value: () => (this.s.headBob ? 'Normal' : 'Reduzido'), left: () => { this.s.headBob = !this.s.headBob; this.change(); }, right: () => { this.s.headBob = !this.s.headBob; this.change(); } },
        { id: 'aim', label: 'Mira', value: () => (this.s.aimToggle ? 'Alternar' : 'Segurar'), left: () => { this.s.aimToggle = !this.s.aimToggle; this.change(); }, right: () => { this.s.aimToggle = !this.s.aimToggle; this.change(); } },
        { id: 'vol', label: 'Volume', value: () => `${Math.round(this.s.volume * 100)}%`, left: () => { this.s.volume = Math.max(0, +(this.s.volume - 0.1).toFixed(1)); this.change(); }, right: () => { this.s.volume = Math.min(1, +(this.s.volume + 0.1).toFixed(1)); this.change(); } },
        { id: 'perf', label: 'Mostrar desempenho (F3)', value: () => (this.s.showPerf ? 'Sim' : 'Não'), left: () => { this.s.showPerf = !this.s.showPerf; this.change(); }, right: () => { this.s.showPerf = !this.s.showPerf; this.change(); } },
        { id: 'intensity', label: 'Intensidade de ação (combate)', value: () => INTENSITY_LABEL[this.s.intensity ?? 'tatico'], left: () => { const i = INTENSITIES.indexOf(this.s.intensity ?? 'tatico'); this.s.intensity = INTENSITIES[(i + 2) % 3]; this.change(); }, right: () => { const i = INTENSITIES.indexOf(this.s.intensity ?? 'tatico'); this.s.intensity = INTENSITIES[(i + 1) % 3]; this.change(); } },
        { id: 'adaptive', label: 'Dificuldade adaptativa', value: () => this.s.adaptiveDifficulty === false ? 'Desligada' : (this.cb.adaptiveInfo?.() || 'Ligada · 1.00×'), left: () => { this.s.adaptiveDifficulty = this.s.adaptiveDifficulty === false; this.change(); }, right: () => { this.s.adaptiveDifficulty = this.s.adaptiveDifficulty === false; this.change(); }, confirm: () => { this.s.adaptiveDifficulty = this.s.adaptiveDifficulty === false; this.change(); } },
        { id: 'back', label: 'Voltar', confirm: back },
      ];
      body = '<p class="hint">◀ ▶ altera o valor · Esc / B volta</p>';
    } else if (id === 'controls') {
      title = '<h2>Controles</h2>'; onBack = back;
      body = `<div class="keys">
        <b>WASD / analógico esq.</b><span>Mover</span><b>Mouse / analógico dir.</b><span>Olhar</span>
        <b>Shift / L3</b><span>Correr</span><b>C ou Ctrl / B</b><span>Agachar</span><b>Espaço / A</b><span>Saltar obstáculo</span>
        <b>Botão esq. / RT</b><span>Atirar</span><b>Botão dir. / LT</b><span>Mirar</span><b>R / X</b><span>Recarregar</span>
        <b>Q, 1, 2, 3 / Y</b><span>Trocar arma (3 = menos letal)</span><b>E / X</b><span>Interagir · segurar: algemar, revistar, atender, arrombar</span><b>Esc / Start</b><span>Pausa</span><b>F3 / Select</b><span>Painel de desempenho</span>
        <b class="sec">EQUIPE E OCORRÊNCIA</b><b>F / D-pad ↑</b><span>Ordem verbal (“Polícia! Mãos na cabeça!”)</span><b>Z / D-pad ←</b><span>Equipe: seguir</span><b>X / D-pad →</b><span>Equipe: aguardar</span>
        <b>B / D-pad ↓</b><span>Empilhar no ponto mirado (2× = entrar)</span><b>G / RB</b><span>Granada de luz</span><b>H / R3</b><span>Kit médico</span>
        <b>Segurar Tab / LB</b><span>Roda de ordens: mouse ou analógico dir. escolhe, soltar confirma (seguir, aguardar, empilhar/entrar, me cubram, prender, granada da equipe, reagrupar)</span>
        <b>E perto de quem corre</b><span>Imobilizar suspeito em fuga</span>
        <b class="sec">VIATURA</b><b>W, S / RT, LT</b><span>Acelerar, frear/ré</span><b>A, D / analógico esq.</b><span>Esterçar</span><b>Espaço / A</b><span>Freio de mão</span>
        <b>F / Y</b><span>Sirene e giroflex</span><b>T / D-pad ↑</b><span>Blindado: alternar volante ↔ posto de atirador (o motorista da equipe dirige)</span><b>H / L3</b><span>Buzina</span><b>V ou C / B</b><span>Câmera cabine/externa</span><b>R / D-pad ↓</b><span>Recuperar viatura</span>
        <b class="sec">CARREIRA</b><b>E no armário do batalhão</b><span>Equipamento e loja do batalhão</span><b>E na residência</b><span>Cama (descansar, salvar, encerrar turno), guarda-roupa, armário pessoal</span><b>Pausa → GPS: residência</b><span>Rota até a sua casa</span><b>Menu → Carreira</b><span>Patente, saldo, progresso, exportar/importar save</span><b>Mouse / analógico dir.</b><span>Olhar ao redor</span></div>`;
      rows = [{ id: 'back', label: 'Voltar', confirm: back }];
    } else if (id === 'credits') {
      title = '<h2>Créditos</h2>'; onBack = back;
      body = `<p class="text">Operação: Cidade em Conflito — versão 1.2.0 (desvio inteligente de trânsito e reação a semáforos nas viaturas de reforço, replay tático de ocorrência com linha do tempo e câmera livre e dificuldade adaptativa pela nota média da carreira), sobre a versão 1.1.0 (reforço policial aliado pelas ruas, sirene estéreo posicional com Doppler, fuga dinâmica pela malha nas perseguições, recarga com mão esquerda na CR-5/SM-7/PT-9 e Modo Foto), sobre a versão 1.0.0 (lançamento: reforços que chegam pelas ruas com sirene e giroflex, M12 com corpo próprio e mão que carrega cada cartucho, HUD limpo atrás de todos os menus e balanceamento final), sobre o CP10 (Reforços de carro, M12 com bombeamento e recarga cartucho a cartucho, tiro na perna que faz mancar, missões secundárias regionais e carregamento em partes), sobre o CP09 (Combate FPS e trocação de tiro: espingarda M12, headshots, traçantes, indicador de dano, IA que flanqueia, Confronto aberto e confrontos na Orla, Setor Industrial e Jardim Aurora), sobre o CP08 (Campanha "Linha de Ruptura": 12 missões em 3 atos, elenco recorrente, briefings, cenas, missões noturnas, escolhas e 3 finais), sobre a v0.7.5 (Jardim Aurora) e o CP07 (Mundo dinâmico).<br>Projeto e direção: Luis Paulo Alves.<br>
        Santa Guanabara, o Morro do Cruzeiro, a UOE, personagens, marcas, letreiros e armas são fictícios. Gráficos e sons gerados proceduralmente em código, sem recursos de terceiros.<br>Feito com Three.js (licença MIT).</p>`;
      rows = [{ id: 'back', label: 'Voltar', confirm: back }];
    } else if (id === 'pause') {
      title = '<h2>Pausado</h2>'; onBack = () => this.cb.resume();
      rows = [
        { id: 'resume', label: 'Continuar', confirm: () => this.cb.resume() },
        { id: 'restartOcc', label: 'Repetir ocorrência', confirm: () => this.cb.restartOcc() },
        { id: 'special', label: 'Rádio: operação especial (Morro do Cruzeiro)', confirm: () => this.cb.special() },
        { id: 'restart', label: 'Reiniciar estande', confirm: () => this.cb.restart() },
        ...(this.cb.pauseExtra?.() ?? []),
        { id: 'options', label: 'Opções', confirm: () => this.show('options') },
        { id: 'controls', label: 'Controles', confirm: () => this.show('controls') },
        { id: 'quit', label: 'Menu principal', confirm: () => this.cb.quit() },
      ];
    } else if (id === 'bench') {
      title = '<h2>Resultado do benchmark</h2>'; onBack = () => this.show('main');
      body = `<pre class="text" id="benchOut">${this.benchResult}</pre>`;
      rows = [{ id: 'back', label: 'Voltar', confirm: () => this.show('main') }];
    }
    this.render(title, body, rows, onBack);
  }
  /** Tela montada por fora (armário do batalhão, relatório da ocorrência). */
  showCustom(id: 'armory' | 'report' | 'career' | 'shop' | 'regions' | 'campaign', title: string, body: string, rows: Row[], onBack: (() => void) | null): void {
    this.screen = id; this.root.classList.remove('hidden'); this.root.classList.add('center'); document.body.classList.toggle('report-open', id === 'report'); document.body.classList.add('menu-open'); this.render(title, body, rows, onBack);
  }
  private render(title: string, body: string, rows: Row[], onBack: (() => void) | null): void {
    this.root.innerHTML = `<div class="panel">${title}<div class="menu"></div>${body}</div><div class="version">${VERSION}</div>`;
    const list = this.root.querySelector('.menu')!; this.rows = rows; this.els = [];
    rows.forEach((r, i) => {
      const el = document.createElement('div'); el.className = 'item'; el.dataset.id = r.id;
      el.innerHTML = `<span>${r.label}</span>${r.value ? `<span class="val">${r.value()}</span>` : ''}`;
      if (r.disabled?.()) el.classList.add('disabled');
      el.addEventListener('mouseenter', () => { if (!r.disabled?.()) this.nav.focusId(r.id); });
      el.addEventListener('click', (e) => {
        if (r.disabled?.()) return; this.cb.uiSound();
        if (r.value) { const rect = el.getBoundingClientRect(); ((e as MouseEvent).clientX < rect.left + rect.width * 0.55 ? r.left : r.right)?.(); }
        else r.confirm?.();
      });
      list.appendChild(el); this.els.push(el);
      void i;
    });
    const items: NavItem[] = rows.map((r) => ({ id: r.id, disabled: r.disabled?.(), confirm: r.confirm, left: r.left, right: r.right }));
    this.nav.set(items, onBack);
  }
  refreshValues(): void { this.rows.forEach((r, i) => { const v = this.els[i]?.querySelector('.val'); if (v && r.value) v.textContent = r.value(); }); }
  setReady(): void { this.ready = true; if (this.screen === 'main') this.show('main'); }
  update(inp: NavInput): void { if (this.open && this.nav.handle(inp)) this.cb.uiSound(); }
}

/** v1.0.0: qualquer tela de menu sobreposta (pausa, mapa regional, carreira, loja, armário, briefing, relatório, benchmark…) esconde o HUD. */
export function menuHidesHud(id: string): boolean { return id !== 'none'; }
