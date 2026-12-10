/** Ponto de entrada leve: tela de carregamento + configurações; o jogo (Three.js) vem em chunk separado. */
import './ui/style.css';
import { loadSettings, saveSettings, suggestPreset } from './core/settings';

const t0 = performance.now();
const app = document.getElementById('app')!;
const loading = document.createElement('div'); loading.id = 'loading';
loading.innerHTML = '<h1 class="brand" style="text-align:center"><span>OPERAÇÃO</span>CIDADE EM CONFLITO</h1><div class="bar"><i></i></div><div class="msg">Carregando…</div>';
document.body.appendChild(loading);
const bar = loading.querySelector('.bar i') as HTMLElement, msg = loading.querySelector('.msg') as HTMLElement;
const progress = (p: number, m: string) => { bar.style.width = `${Math.round(p * 100)}%`; msg.textContent = m; };

const hasSaved = !!localStorage.getItem('occ_settings');
const settings = loadSettings();
if (!hasSaved) { settings.preset = suggestPreset(navigator.hardwareConcurrency || 4, /Mobi|Android/i.test(navigator.userAgent)); saveSettings(settings); }
const q = new URLSearchParams(location.search);
const qp = q.get('preset'); if (qp && ['baixo', 'medio', 'alto', 'ultra'].includes(qp)) settings.preset = qp as typeof settings.preset;

function fail(e: unknown): void {
  console.error(e);
  msg.textContent = 'Não foi possível iniciar o WebGL2 neste navegador. Atualize o navegador ou ative a aceleração de hardware.';
}
(async () => {
  try {
    progress(0.05, 'Carregando motor gráfico');
    const { Game } = await import('./game/Game');
    const game = new Game(app, settings);
    await game.init(progress);
    loading.remove();
    const w = window as unknown as Record<string, unknown>;
    w.__occ = game; w.__occBootMs = performance.now() - t0;
    const bench = q.get('bench');
    if (bench !== null) void game.startBenchmark(Math.max(5, Number(bench) || 20));
  } catch (e) { fail(e); }
})();
