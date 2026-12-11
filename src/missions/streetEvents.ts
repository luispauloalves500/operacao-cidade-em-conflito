/** CP07 — eventos aleatórios de rua (puro). Briga, veículo suspeito, pessoa ferida e perturbação do sossego.
 *  Peso por criminalidade/confiança da área e pela hora do dia. Cada evento vira uma Occurrence kind 'evento'. */
import { Rng } from '../util/rng';
import type { RegionIdx } from '../career/regions';
export type EventSub = 'briga' | 'veiculo' | 'ferido' | 'perturbacao';
export const EVENT_SUBS: EventSub[] = ['briga', 'veiculo', 'ferido', 'perturbacao'];
export const EVENT_LABEL: Record<EventSub, string> = { briga: 'Briga de rua', veiculo: 'Veículo suspeito', ferido: 'Pessoa ferida', perturbacao: 'Perturbação do sossego' };
export const EVENT_HINT: Record<EventSub, string> = {
  briga: 'Separe a briga: ordem verbal (F) e algeme (E) os envolvidos',
  veiculo: 'Aborde o ocupante do veículo: ordem verbal (F) e revista (segure E)',
  ferido: 'Atenda a vítima (segure E) — o kit médico (5) acelera',
  perturbacao: 'Acalme o perturbador: ordem verbal (F), revista e libere ou prenda',
};
/** Pesos relativos. Noite: mais brigas/perturbação; crime alto: mais veículos suspeitos; confiança alta: mais chamados de ferido (a população avisa). */
export function eventWeights(hour: number, r: RegionIdx): Record<EventSub, number> {
  const h = ((hour % 24) + 24) % 24; const night = h >= 19 || h < 5; const late = h >= 22 || h < 4; const c = r.crime / 100, t = r.trust / 100;
  return {
    briga: 1 + (night ? 1.2 : 0) + (late ? 0.6 : 0) + c * 0.8,
    veiculo: 0.6 + c * 2.2 + (night ? 0.5 : 0),
    ferido: 0.8 + t * 1.0 + (h >= 7 && h < 19 ? 0.4 : 0),
    perturbacao: 0.5 + (late ? 2.0 : night ? 0.9 : 0.1) + (1 - t) * 0.4,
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
