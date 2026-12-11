/** Barramento de eventos tipado. */
export type GameEvents = {
  shot: { weapon: string; hit: boolean };
  hit: { kind: 'target' | 'world'; id: number };
  reload: { weapon: string };
  targetDown: { id: number; total: number; down: number };
  settings: void;
  enterCar: Record<string, never>; exitCar: Record<string, never>; recover: Record<string, never>; siren: { on: boolean }; poi: { stage: number };
};
type Handler<T> = (p: T) => void;
export class EventBus<E extends Record<string, unknown> = GameEvents> {
  private map = new Map<keyof E, Set<Handler<any>>>();
  on<K extends keyof E>(k: K, h: Handler<E[K]>): () => void {
    let s = this.map.get(k); if (!s) this.map.set(k, (s = new Set()));
    s.add(h); return () => s!.delete(h);
  }
  emit<K extends keyof E>(k: K, p: E[K]): void { this.map.get(k)?.forEach((h) => h(p)); }
}
