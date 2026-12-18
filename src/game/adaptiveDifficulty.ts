/** v1.2.0: Dificuldade adaptativa guiada pela média móvel das últimas notas da carreira (puro, testável).
 *  Preserva a compatibilidade total dos saves v1–v4 (lê o histórico existente da carreira + flag nas opções). */
import type { IntensityParams } from '../combat/gunplay';

export const GRADE_SCORE: Record<string, number> = { S: 100, A: 85, B: 70, C: 55, D: 40, F: 30 };
export const ADAPTIVE = { window: 5, neutral: 70, minMul: 0.85, maxMul: 1.18 };

export interface AdaptiveStatus {
  enabled: boolean;
  samples: number;
  avg: number;
  mul: number;
  tier: string;
}

/** Calcula média móvel (últimas 5 ocorrências) e multiplicador tático (0.85×–1.18×). Puro. */
export function adaptiveStatus(
  history: readonly { grade: string; failed?: boolean }[],
  enabled = true,
): AdaptiveStatus {
  const recent = history.slice(-ADAPTIVE.window);
  const samples = recent.length;
  const avg = samples
    ? Math.round(recent.reduce((acc, h) => acc + (h.failed ? GRADE_SCORE.F : (GRADE_SCORE[h.grade] ?? ADAPTIVE.neutral)), 0) / samples)
    : ADAPTIVE.neutral;
  if (!enabled) return { enabled: false, samples, avg, mul: 1, tier: 'Desligada' };
  if (!samples) return { enabled: true, samples: 0, avg: ADAPTIVE.neutral, mul: 1, tier: 'Padrão' };
  const raw = avg >= ADAPTIVE.neutral
    ? 1 + ((avg - ADAPTIVE.neutral) / (100 - ADAPTIVE.neutral)) * (ADAPTIVE.maxMul - 1)
    : 1 - ((ADAPTIVE.neutral - avg) / (ADAPTIVE.neutral - 40)) * (1 - ADAPTIVE.minMul);
  const mul = +Math.max(ADAPTIVE.minMul, Math.min(ADAPTIVE.maxMul, raw)).toFixed(2);
  const tier = mul >= 1.1 ? 'Pressão Alta' : mul >= 1.03 ? 'Acima do padrão' : mul <= 0.9 ? 'Assistida' : mul <= 0.97 ? 'Moderada' : 'Equilibrada';
  return { enabled: true, samples, avg, mul, tier };
}

/** Aplica o multiplicador adaptativo sobre os parâmetros da intensidade de ação (cadência, precisão e agressividade). Puro. */
export function applyAdaptive(base: IntensityParams, mul: number): IntensityParams {
  if (Math.abs(mul - 1) < 1e-4) return base;
  return {
    ...base,
    aggr: +(base.aggr * mul).toFixed(3),
    fireRate: +(base.fireRate * mul).toFixed(3),
    accuracy: +(base.accuracy * (1 + (mul - 1) * 0.7)).toFixed(3),
  };
}
