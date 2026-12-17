/** CP09 — combate FPS: funções puras (chumbos da espingarda, zonas de acerto, indicador de dano direcional,
 *  mira dinâmica e intensidade de ação). Sem Three.js. */
export type Intensity = 'tatico' | 'acao' | 'intenso';
export const INTENSITIES: Intensity[] = ['tatico', 'acao', 'intenso'];
export const INTENSITY_LABEL: Record<Intensity, string> = { tatico: 'Tático (padrão)', acao: 'Ação', intenso: 'Intenso' };
export interface IntensityParams { aggr: number; fireRate: number; accuracy: number; armedChance: number; flank: number; reinforce: number; }
/** Multiplicadores por nível. "tatico" = comportamento original (1×), "intenso" = trocação de tiro pesada. */
export function intensityParams(i: Intensity | undefined): IntensityParams {
  switch (i) {
    case 'intenso': return { aggr: 1.6, fireRate: 1.6, accuracy: 1.1, /* v1.0.0: picos de dano menores no Intenso */ armedChance: 0.85, flank: 0.6, reinforce: 3 };
    case 'acao': return { aggr: 1.3, fireRate: 1.35, accuracy: 1.05, armedChance: 0.6, flank: 0.35, reinforce: 2 };
    default: return { aggr: 1, fireRate: 1, accuracy: 1, armedChance: 0, flank: 0, reinforce: 1 };
  }
}
export function sanitizeIntensity(v: unknown): Intensity { return INTENSITIES.includes(v as Intensity) ? v as Intensity : 'tatico'; }

/** Chumbos: offsets (a, r) num cone de raio `spread` (rad), distribuídos em anel + centro, com jitter da rng. */
export function pelletOffsets(n: number, spread: number, rnd: () => number): { dx: number; dy: number }[] {
  const out: { dx: number; dy: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) { out.push({ dx: (rnd() - 0.5) * spread * 0.2, dy: (rnd() - 0.5) * spread * 0.2 }); continue; }
    const a = ((i - 1) / Math.max(1, n - 1)) * Math.PI * 2 + (rnd() - 0.5) * 0.6; const r = spread * (0.45 + rnd() * 0.55);
    out.push({ dx: Math.cos(a) * r, dy: Math.sin(a) * r });
  }
  return out;
}
/** Dano por chumbo com queda pela distância (forte de perto, fraco longe). */
export function pelletDamage(base: number, dist: number, range: number): number { const k = dist <= 6 ? 1 : Math.max(0.15, 1 - (dist - 6) / Math.max(1, range - 6)); return Math.round(base * k * 10) / 10; }

export type HitZone = 'head' | 'body' | 'legs';
/** Zona pela altura relativa do acerto (0 = pé, top = topo da cabeça). */
export function hitZone(y: number, top: number, down = false): HitZone { if (down) return 'body'; if (y > top - 0.27) return 'head'; if (y < top * 0.45) return 'legs'; return 'body'; }
export const ZONE_MUL: Record<HitZone, number> = { head: 2, body: 1, legs: 0.75 };
export type MarkerKind = 'body' | 'head' | 'kill';
export function markerFor(zone: HitZone, result: string): MarkerKind { return result === 'down' ? 'kill' : zone === 'head' ? 'head' : 'body'; }

/** Ângulo (rad) do atirador relativo para onde o jogador olha: 0 = à frente, +π/2 = à direita, ±π = atrás.
 *  Convenção da câmera: yaw 0 olha para −z; yaw positivo gira para a esquerda (−x). */
export function damageAngle(px: number, pz: number, yaw: number, sx: number, sz: number): number {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw); const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const dx = sx - px, dz = sz - pz; return Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
}
/** Abertura da mira em px para uma dispersão (rad) e FOV vertical (graus) numa tela de altura h. */
export function crosshairGap(spread: number, fovDeg: number, h: number): number { const px = (Math.tan(spread) / Math.tan((fovDeg * Math.PI) / 360)) * (h / 2); return Math.max(3, Math.min(60, Math.round(px + 3))); }
/** Orçamento dos efeitos de tiro: tudo em pool, poucas chamadas de desenho. */
export const FX_BUDGET = { tracers: 64, flashes: 24, drawCalls: 4 };
