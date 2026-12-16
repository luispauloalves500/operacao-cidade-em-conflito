/** CP07 — eventos aleatórios de rua (puro). Briga, veículo suspeito, pessoa ferida e perturbação do sossego.
 *  Peso por criminalidade/confiança da área e pela hora do dia. Cada evento vira uma Occurrence kind 'evento'. */
import { Rng } from '../util/rng';
import type { RegionIdx } from '../career/regions';
/** v0.7.2: 'roubo' = roubo dentro de uma loja com interior (só sorteado quando o local é um interior visitável). */
export type EventSub = 'briga' | 'veiculo' | 'ferido' | 'perturbacao' | 'roubo';
export const EVENT_SUBS: EventSub[] = ['briga', 'veiculo', 'ferido', 'perturbacao'];
/** Eventos que podem acontecer DENTRO de um interior (loja/prédio). */
export const INDOOR_SUBS: EventSub[] = ['roubo', 'briga', 'perturbacao', 'ferido'];
export const EVENT_LABEL: Record<EventSub, string> = { briga: 'Briga de rua', veiculo: 'Veículo suspeito', ferido: 'Pessoa ferida', perturbacao: 'Perturbação do sossego', roubo: 'Roubo na loja' };
export const EVENT_HINT: Record<EventSub, string> = {
  briga: 'Separe a briga: ordem verbal (F) e algeme (E) os envolvidos',
  veiculo: 'Aborde o ocupante do veículo: ordem verbal (F) e revista (segure E)',
  ferido: 'Atenda a vítima (segure E) — o kit médico (5) acelera',
  perturbacao: 'Acalme o perturbador: ordem verbal (F), revista e libere ou prenda',
  roubo: 'Entre na loja: renda o assaltante (F), revista/algeme (E) e atenda a vítima (segure E)',
};
/** Pesos relativos. Noite: mais brigas/perturbação; crime alto: mais veículos suspeitos; confiança alta: mais chamados de ferido (a população avisa). */
export function eventWeights(hour: number, r: RegionIdx): Record<EventSub, number> {
  const h = ((hour % 24) + 24) % 24; const night = h >= 19 || h < 5; const late = h >= 22 || h < 4; const c = r.crime / 100, t = r.trust / 100;
  return {
    briga: 1 + (night ? 1.2 : 0) + (late ? 0.6 : 0) + c * 0.8,
    veiculo: 0.6 + c * 2.2 + (night ? 0.5 : 0),
    ferido: 0.8 + t * 1.0 + (h >= 7 && h < 19 ? 0.4 : 0),
    perturbacao: 0.5 + (late ? 2.0 : night ? 0.9 : 0.1) + (1 - t) * 0.4,
    roubo: 0.5 + c * 1.6 + (night ? 0.4 : 0),
  };
}
export function pickEvent(rng: Rng, hour: number, r: RegionIdx): EventSub {
  const w = eventWeights(hour, r); const tot = EVENT_SUBS.reduce((s, k) => s + w[k], 0); let x = rng.next() * tot;
  for (const k of EVENT_SUBS) { x -= w[k]; if (x <= 0) return k; } return 'briga';
}
/** Intervalo (s reais) até o próximo evento na patrulha: crime alto e noite = mais frequente. */
export function eventInterval(hour: number, r: RegionIdx): number {
  const h = ((hour % 24) + 24) % 24; const night = h >= 19 || h < 5;
  return Math.max(25, 75 - r.crime * 0.35 - (night ? 12 : 0) + (r.presence > 60 ? 15 : 0));
}
/** v0.7.2: tipo de evento dentro de um interior (roubo domina em loja; prédio residencial: perturbação/briga/ferido). */
export function pickIndoorEvent(rng: Rng, hour: number, r: RegionIdx, shop: boolean): EventSub {
  const w = eventWeights(hour, r); const subs: EventSub[] = shop ? ['roubo', 'briga', 'ferido'] : ['perturbacao', 'briga', 'ferido'];
  const ww = subs.map((k) => (k === 'roubo' ? w[k] * 2.2 : w[k])); const tot = ww.reduce((a, b) => a + b, 0); let x = rng.next() * tot;
  for (let i = 0; i < subs.length; i++) { x -= ww[i]; if (x <= 0) return subs[i]; } return subs[0];
}
