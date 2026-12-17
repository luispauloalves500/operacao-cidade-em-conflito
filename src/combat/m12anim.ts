/** v1.0.0: animação da mão esquerda da M12 (pura, testável). rl = progresso do ciclo de UM cartucho (0..1).
 *  0–0.3: mão desce até o cinto e pega o cartucho · 0.3–0.6: sobe até a janela · 0.6–0.85: empurra o cartucho para dentro
 *  · 0.85–1: volta a buscar o próximo. blend = 0 na telha, 1 na janela (suavizado fora daqui). */
export const M12_HAND = { blendRate: 7, rest: [0, -0.022, -0.29] as const, port: [0.006, -0.068, 0.012] as const, fetch: [-0.05, -0.07, 0.03] as const, pushUp: 0.03, shell: [-0.032, -0.006, -0.012] as const };
export function m12Hand(rl: number): { fetch: number; push: number; shellVis: boolean } {
  if (rl <= 0) return { fetch: 0, push: 0, shellVis: false };
  const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const fetch = rl < 0.3 ? ss(0, 0.18, rl) : rl < 0.6 ? 1 - ss(0.3, 0.6, rl) : rl < 0.85 ? 0 : ss(0.85, 1, rl);
  const push = rl < 0.6 ? 0 : rl < 0.85 ? ss(0.6, 0.85, rl) : 1;
  return { fetch, push, shellVis: rl >= 0.12 && rl < 0.85 };
}
/** Suaviza blend em direção ao alvo (0/1). */
export function approach(cur: number, target: number, dt: number, rate = M12_HAND.blendRate): number { const d = target - cur; const s = Math.min(Math.abs(d), rate * dt); return cur + Math.sign(d) * s; }
