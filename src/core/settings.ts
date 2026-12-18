/** Configurações persistentes + perfis gráficos (GDD §07: baixo/médio/alto). */
export type PresetId = 'baixo' | 'medio' | 'alto' | 'ultra';
export interface GraphicsPreset {
  label: string;
  pixelRatio: number;      // multiplicador sobre devicePixelRatio (limitado)
  maxDpr: number;
  shadows: 0 | 1024 | 2048;
  shadowRange: number;     // metros cobertos pelo mapa de sombra ao redor do jogador
  viewDistance: number;    // far plane / neblina
  detailDistance: number;  // LOD: detalhes de fachada e props pequenos
  propDistance: number;    // corte por distância das instâncias
  antialias: boolean;
  anisotropy: number;
  backdropHouses: number;  // densidade do morro ao fundo
  dynamicRes: boolean;
  traffic: number;         // carros de trânsito ativos (CP02)
  peds: number;            // pedestres ativos
  simNear: number;         // raio de simulação completa (fora dele: LOD de simulação)
  actorDistance: number;   // distância de render de carros/pedestres
}
export const PRESETS: Record<PresetId, GraphicsPreset> = {
  baixo: { label: 'Baixo', pixelRatio: 0.75, maxDpr: 1, shadows: 0, shadowRange: 0, viewDistance: 110, detailDistance: 45, propDistance: 55, antialias: false, anisotropy: 1, backdropHouses: 500, dynamicRes: true, traffic: 8, peds: 16, simNear: 70, actorDistance: 80 },
  medio: { label: 'Médio', pixelRatio: 1, maxDpr: 1, shadows: 1024, shadowRange: 45, viewDistance: 170, detailDistance: 75, propDistance: 90, antialias: false, anisotropy: 4, backdropHouses: 1200, dynamicRes: true, traffic: 14, peds: 30, simNear: 100, actorDistance: 110 },
  alto: { label: 'Alto', pixelRatio: 1, maxDpr: 1.5, shadows: 2048, shadowRange: 60, viewDistance: 240, detailDistance: 110, propDistance: 130, antialias: true, anisotropy: 8, backdropHouses: 2200, dynamicRes: false, traffic: 20, peds: 45, simNear: 130, actorDistance: 150 },
  ultra: { label: 'Ultra', pixelRatio: 1, maxDpr: 2, shadows: 2048, shadowRange: 80, viewDistance: 320, detailDistance: 160, propDistance: 180, antialias: true, anisotropy: 16, backdropHouses: 3200, dynamicRes: false, traffic: 26, peds: 60, simNear: 160, actorDistance: 190 },
};
export const PRESET_ORDER: PresetId[] = ['baixo', 'medio', 'alto', 'ultra'];

export interface Settings {
  schemaVersion: 1;
  preset: PresetId;
  fov: number;          // 75–105 (GDD §04)
  sensitivity: number;  // 0.2–3
  invertY: boolean;
  headBob: boolean;     // redução de balanço
  aimToggle: boolean;   // alternância de mira
  volume: number;       // 0–1
  showPerf: boolean;
  /** CP09: intensidade de ação (agressividade, cadência, frequência de chamados armados) */ intensity?: 'tatico' | 'acao' | 'intenso';
  /** v1.2.0: dificuldade adaptativa pela média móvel da carreira */ adaptiveDifficulty?: boolean;
}
export const DEFAULT_SETTINGS: Settings = { schemaVersion: 1, preset: 'medio', fov: 85, sensitivity: 1, invertY: false, headBob: true, aimToggle: false, volume: 0.8, showPerf: false, adaptiveDifficulty: true };
const KEY = 'occ_settings';
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function sanitize(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const s: Settings = { ...DEFAULT_SETTINGS };
  if (r.preset && r.preset in PRESETS) s.preset = r.preset;
  if (typeof r.fov === 'number' && isFinite(r.fov)) s.fov = Math.round(clamp(r.fov, 75, 105));
  if (typeof r.sensitivity === 'number' && isFinite(r.sensitivity)) s.sensitivity = clamp(r.sensitivity, 0.2, 3);
  if (typeof r.volume === 'number' && isFinite(r.volume)) s.volume = clamp(r.volume, 0, 1);
  if (r.intensity === 'acao' || r.intensity === 'intenso') s.intensity = r.intensity;
  for (const k of ['invertY', 'headBob', 'aimToggle', 'showPerf', 'adaptiveDifficulty'] as const) if (typeof r[k] === 'boolean') s[k] = r[k] as boolean;
  return s;
}
export function loadSettings(store: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null): Settings {
  try { return sanitize(JSON.parse(store?.getItem(KEY) || '{}')); } catch { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(s: Settings, store: Pick<Storage, 'setItem'> | null = globalThis.localStorage ?? null): void {
  try { store?.setItem(KEY, JSON.stringify(s)); } catch { /* armazenamento indisponível */ }
}
/** Detecta um perfil inicial conservador. */
export function suggestPreset(cores: number, mobile: boolean): PresetId {
  if (mobile || cores <= 2) return 'baixo';
  if (cores <= 4) return 'medio';
  return 'alto';
}
