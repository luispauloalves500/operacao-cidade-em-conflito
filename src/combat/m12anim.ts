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

/** v1.1.0: animação da mão esquerda trocando carregador na CR-5, SM-7 e PT-9 (pura, testável).
 *  Fases durante rl (0..1): 0–0.18 alcança o carregador · 0.18–0.42 puxa para baixo/fora · 0.42–0.58 pega o novo no cinto
 *  · 0.58–0.80 sobe e encaixa o carregador novo · 0.80–0.96 puxa o ferrolho/alavanca · 0.96–1.00 volta à empunhadura. */
export type MagPhase = 'idle' | 'reach' | 'pull' | 'swap' | 'insert' | 'rack' | 'return';
export interface MagHandPose { phase: MagPhase; dx: number; dy: number; dz: number; rx: number; rz: number; magOut: number; rack: number; }
const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function magHand(rl: number, kind: 'carbine' | 'pistol'): MagHandPose {
  if (rl <= 0) return { phase: 'idle', dx: 0, dy: 0, dz: 0, rx: 0, rz: 0, magOut: 0, rack: 0 };
  const isP = kind === 'pistol';
  // deslocamento local da mão esquerda (relativo à sua posição de repouso) até o carregador e o ferrolho
  const toMag = isP ? [0.005, -0.055, 0.015] : [0.02, -0.075, 0.175];
  const toRack = isP ? [0.01, 0.068, -0.045] : [0.018, 0.055, 0.25];
  const dropY = isP ? -0.22 : -0.25;
  const rack = rl > 0.8 && rl < 0.96 ? Math.sin(((rl - 0.8) / 0.16) * Math.PI) : 0;
  const magOut = rl < 0.18 ? 0 : rl < 0.42 ? ss(0.18, 0.42, rl) : rl < 0.58 ? 1 : rl < 0.8 ? 1 - ss(0.58, 0.8, rl) : 0;
  if (rl < 0.18) {
    const k = ss(0, 0.18, rl);
    return { phase: 'reach', dx: toMag[0] * k, dy: toMag[1] * k, dz: toMag[2] * k, rx: 0.15 * k, rz: -0.2 * k, magOut, rack };
  }
  if (rl < 0.42) {
    const k = ss(0.18, 0.42, rl);
    return { phase: 'pull', dx: toMag[0] - 0.015 * k, dy: toMag[1] + dropY * k, dz: toMag[2] + 0.03 * k, rx: 0.15 + 0.25 * k, rz: -0.2, magOut, rack };
  }
  if (rl < 0.58) {
    const k = Math.sin(((rl - 0.42) / 0.16) * Math.PI);
    return { phase: 'swap', dx: toMag[0] - 0.015 - 0.02 * k, dy: toMag[1] + dropY - 0.05 * k, dz: toMag[2] + 0.03 + 0.02 * k, rx: 0.4, rz: -0.25, magOut, rack };
  }
  if (rl < 0.8) {
    const k = ss(0.58, 0.8, rl);
    return { phase: 'insert', dx: toMag[0] - 0.015 * (1 - k), dy: toMag[1] + dropY * (1 - k), dz: toMag[2] + 0.03 * (1 - k), rx: 0.4 - 0.25 * k, rz: -0.2, magOut, rack };
  }
  if (rl < 0.96) {
    const toR = ss(0.8, 0.85, rl);
    return {
      phase: 'rack',
      dx: toMag[0] + (toRack[0] - toMag[0]) * toR,
      dy: toMag[1] + (toRack[1] - toMag[1]) * toR,
      dz: toMag[2] + (toRack[2] - toMag[2]) * toR + rack * 0.055,
      rx: 0.15 * (1 - toR),
      rz: -0.2 * (1 - toR),
      magOut,
      rack,
    };
  }
  const k = 1 - ss(0.96, 1, rl);
  return { phase: 'return', dx: toRack[0] * k, dy: toRack[1] * k, dz: toRack[2] * k, rx: 0, rz: 0, magOut: 0, rack: 0 };
}
