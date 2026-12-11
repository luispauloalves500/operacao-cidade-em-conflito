/** Equipamento escolhido no armário do batalhão (GDD §04/§05: equipamento essencial gratuito; atributos compensatórios). Puro. */
export type Primary = 'cr5' | 'sm7' | 'nenhuma';
export type ArmorKind = 'leve' | 'pesado' | 'nenhum';
export type SquadProfile = 'apoio' | 'atendimento';
export interface Loadout { schemaVersion: 1; primary: Primary; lessLethal: boolean; armor: ArmorKind; helmet: boolean; flashbangs: number; medkits: number; profile: SquadProfile; }
export const DEFAULT_LOADOUT: Loadout = { schemaVersion: 1, primary: 'cr5', lessLethal: true, armor: 'leve', helmet: true, flashbangs: 2, medkits: 1, profile: 'apoio' };
export const PRIMARY_LABEL: Record<Primary, string> = { cr5: 'CR-5 Tuiuiú (carabina)', sm7: 'SM-7 Carcará (submetralhadora)', nenhuma: 'Nenhuma' };
export const ARMOR_LABEL: Record<ArmorKind, string> = { leve: 'Leve (proteção 50)', pesado: 'Pesado (proteção 100)', nenhum: 'Sem colete' };
export const PROFILE_LABEL: Record<SquadProfile, string> = { apoio: 'Apoio (cobertura e precisão)', atendimento: 'Atendimento (socorro e vítimas)' };
export const HANDCUFFS = 4;
const KEY = 'occ_loadout';

export function sanitizeLoadout(raw: unknown): Loadout {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Loadout>; const l = { ...DEFAULT_LOADOUT };
  if (r.primary && r.primary in PRIMARY_LABEL) l.primary = r.primary;
  if (r.armor && r.armor in ARMOR_LABEL) l.armor = r.armor;
  if (r.profile && r.profile in PROFILE_LABEL) l.profile = r.profile;
  if (typeof r.lessLethal === 'boolean') l.lessLethal = r.lessLethal;
  if (typeof r.helmet === 'boolean') l.helmet = r.helmet;
  if (typeof r.flashbangs === 'number' && isFinite(r.flashbangs)) l.flashbangs = Math.max(0, Math.min(2, Math.round(r.flashbangs)));
  if (typeof r.medkits === 'number' && isFinite(r.medkits)) l.medkits = Math.max(0, Math.min(2, Math.round(r.medkits)));
  return l;
}
export function loadLoadout(store: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null): Loadout { try { return sanitizeLoadout(JSON.parse(store?.getItem(KEY) || '{}')); } catch { return { ...DEFAULT_LOADOUT }; } }
export function saveLoadout(l: Loadout, store: Pick<Storage, 'setItem'> | null = globalThis.localStorage ?? null): void { try { store?.setItem(KEY, JSON.stringify(l)); } catch { /* sem armazenamento */ } }
/** Ordem das armas (teclas 1/2/3): pistola sempre; primária e menos letal opcionais. */
export function weaponIds(l: Loadout): string[] { const ids = ['pt9']; if (l.primary !== 'nenhuma') ids.push(l.primary); if (l.lessLethal) ids.push('et1'); return ids; }
export function armorValue(l: Loadout): number { return l.armor === 'pesado' ? 100 : l.armor === 'leve' ? 50 : 0; }
/** Peso total → multiplicador de velocidade (colete pesado e mais itens deixam o policial um pouco mais lento). */
export function speedMul(l: Loadout): number {
  let w = l.armor === 'pesado' ? 0.08 : l.armor === 'leve' ? 0.03 : 0; if (l.helmet) w += 0.01; if (l.primary === 'cr5') w += 0.02; if (l.primary === 'sm7') w += 0.01;
  w += l.flashbangs * 0.005 + l.medkits * 0.005; return +(1 - w).toFixed(3);
}
