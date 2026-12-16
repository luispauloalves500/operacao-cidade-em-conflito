/** v0.7.4 — gerenciador de LOD unificado. Cada item tem níveis (0 = perto/completo … n-1 = mais simples) e some além do último
 *  limiar. Histerese por item (não pisca na borda) e orçamento de trocas por quadro (as trocas excedentes ficam para o próximo
 *  quadro, as mais próximas primeiro). Usado pelos setores do bairro (prédios: completo → sem detalhes → impostor mesclado → fora)
 *  e pelos atores (carros/pedestres: modelo completo → simples → billboard). */
import * as THREE from 'three';

export interface LodItem {
  id: string; kind: string; center: THREE.Vector3; radius: number;
  /** limiares de distância (até a borda da esfera) para cada nível; além do último = desligado */
  dist: number[];
  /** aplica o nível (−1 = desligado) */
  apply(level: number): void;
  level: number; pending?: number; swaps: number;
}

export class LodManager {
  readonly items: LodItem[] = [];
  /** trocas de nível permitidas por quadro (0 = sem limite) */
  budget = 6; hysteresis = 6; scale = 1;
  swapsTotal = 0; swapsLast = 0; deferred = 0;
  add(it: Omit<LodItem, 'level' | 'swaps'>, initial = 0): LodItem { const o = { ...it, level: initial, swaps: 0 } as LodItem; o.apply(initial); this.items.push(o); return o; }
  update(cam: THREE.Vector3, force = false): void {
    const want: { it: LodItem; lvl: number; d: number }[] = [];
    for (const it of this.items) {
      const d = Math.max(0, cam.distanceTo(it.center) - it.radius);
      const lvl = hyst(d, it.dist, it.level, this.hysteresis, this.scale);
      if (lvl !== it.level) want.push({ it, lvl, d });
    }
    want.sort((a, b) => a.d - b.d);
    const n = force || !this.budget ? want.length : Math.min(this.budget, want.length);
    for (let k = 0; k < n; k++) { const w = want[k]; w.it.apply(w.lvl); w.it.level = w.lvl; w.it.swaps++; }
    this.swapsLast = n; this.swapsTotal += n; this.deferred = want.length - n;
  }
  stats(): { items: number; levels: Record<string, number[]>; swapsTotal: number; deferred: number } {
    const levels: Record<string, number[]> = {};
    for (const it of this.items) { const a = (levels[it.kind] ||= [0, 0, 0, 0, 0]); a[it.level < 0 ? 4 : Math.min(3, it.level)]++; }
    return { items: this.items.length, levels, swapsTotal: this.swapsTotal, deferred: this.deferred };
  }
}

/** histerese: para subir de detalhe (nível menor) é preciso estar H metros DENTRO do limiar; para descer, H metros FORA. */
export function hyst(d: number, dist: number[], cur: number, H: number, scale = 1): number {
  for (let i = 0; i < dist.length; i++) {
    const lim = dist[i] * scale;
    // limiar entre nível i e i+1: se hoje estou em nível ≤ i, fico até lim+H; se estou em nível > i (ou desligado), só entro com d < lim−H
    const inside = cur >= 0 && cur <= i ? d < lim + H : d < lim - H;
    if (inside) return i;
  }
  return -1;
}
