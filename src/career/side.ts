/** CP10 — progresso das missões secundárias no save (puro, sem dependências: usado pela carreira). */
export type SideId = 'cais' | 'deposito' | 'aurora' | 'centro';
export const SIDE_IDS: SideId[] = ['cais', 'deposito', 'aurora', 'centro'];
export type SideProgress = Partial<Record<SideId, { done: number; best: string }>>;
const GR = ['S', 'A', 'B', 'C', 'D', 'F'];
export function sanitizeSide(raw: unknown): SideProgress {
  const out: SideProgress = {}; if (!raw || typeof raw !== 'object') return out; const r = raw as Record<string, { done?: unknown; best?: unknown }>;
  for (const id of SIDE_IDS) { const e = r[id]; if (!e || typeof e !== 'object') continue; const d = Number(e.done); out[id] = { done: Number.isFinite(d) ? Math.max(0, Math.min(999, Math.round(d))) : 0, best: GR.includes(e.best as string) ? e.best as string : '' }; }
  return out;
}
