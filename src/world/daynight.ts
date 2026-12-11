/** CP07 — ciclo dia/noite (puro, sem three). Hora do jogo em [0,24). 1 s real = 1 min de jogo (dia = 24 min).
 *  Gera direção do sol, cores/intensidades das luzes, céu, neblina, postes e faróis. */
export const MIN_PER_SEC = 1;
export const START_HOUR = 17;
export type RGB = [number, number, number];
export interface Lighting {
  hour: number; sunDir: [number, number, number]; sunUp: number; sunColor: RGB; sunIntensity: number;
  hemiSky: RGB; hemiGround: RGB; hemiIntensity: number; env: number;
  skyTop: RGB; skyMid: RGB; skyHorizon: RGB; sunGlow: RGB; fog: RGB;
  /** 0 = postes apagados · 1 = acesos */ lamps: number; headlights: boolean; night: boolean; phase: 'madrugada' | 'manhã' | 'tarde' | 'noite';
  /** escurece o cenário de fundo (materiais sem luz) */ backdrop: number;
}
export const wrapHour = (h: number): number => ((h % 24) + 24) % 24;
export function advance(hour: number, dtSec: number, rate = MIN_PER_SEC): number { return wrapHour(hour + (dtSec * rate) / 60); }
export function clock(hour: number): string { const h = wrapHour(hour); const m = Math.floor((h % 1) * 60); return `${String(Math.floor(h)).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
/** Altura do sol: nasce 6h, a pino 12h, se põe 18h. */
export function sunElevation(hour: number): number { return Math.sin(((wrapHour(hour) - 6) / 12) * Math.PI); }
export function isNight(hour: number): boolean { const h = wrapHour(hour); return h >= 18.75 || h < 5.5; }
export function phaseOf(hour: number): Lighting['phase'] { const h = wrapHour(hour); return h < 5.5 ? 'madrugada' : h < 12 ? 'manhã' : h < 18.75 ? 'tarde' : 'noite'; }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const hex = (c: number): RGB => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Paletas: dia (CP06 original ~17h é "tarde dourada"), crepúsculo e noite. */
const DAY = { top: hex(0x3d6fa8), mid: hex(0x9fbad3), hor: hex(0xc9cdd0), fog: hex(0xb4c2cf), sun: hex(0xfff0d8), glow: hex(0xffd9a0), hs: hex(0xbfd4ff), hg: hex(0x6b5a48) };
const DUSK = { top: hex(0x2c3f6e), mid: hex(0xc98a6a), hor: hex(0xe7a070), fog: hex(0x9a8a86), sun: hex(0xff9a50), glow: hex(0xff8a40), hs: hex(0x9a8fb0), hg: hex(0x4a3a30) };
const NIGHT = { top: hex(0x03060f), mid: hex(0x0b1424), hor: hex(0x1a2232), fog: hex(0x101722), sun: hex(0x8fa8d8), glow: hex(0x203048), hs: hex(0x34466e), hg: hex(0x141018) };

export function lighting(hour: number): Lighting {
  const h = wrapHour(hour); const el = sunElevation(h);
  // azimute: leste (+x) de manhã → oeste (-x) à tarde; levemente ao sul (+z) como no CP06
  const az = ((h - 6) / 12) * Math.PI; const up = Math.max(el, -0.3);
  let sx = Math.cos(az) * 0.9, sz = 0.55, sy = Math.max(0.12, up);
  if (el <= 0) { // noite: "lua" alta e fria a partir do lado oposto
    const ma = ((wrapHour(h - 18)) / 12) * Math.PI; sx = Math.cos(ma) * 0.6; sy = 0.35 + Math.sin(ma) * 0.4; sz = -0.4;
  }
  const len = Math.hypot(sx, sy, sz); const sunDir: [number, number, number] = [sx / len, sy / len, sz / len];
  const day = sstep(-0.08, 0.35, el); // 0 noite · 1 dia pleno
  const dusk = (1 - Math.abs(el - 0.05) / 0.35) > 0 ? Math.max(0, 1 - Math.abs(el - 0.05) / 0.35) : 0; // pico no nascer/pôr
  const base = (k: keyof typeof DAY): RGB => mix(mix(NIGHT[k], DAY[k], day), DUSK[k], dusk * 0.75);
  const lamps = 1 - sstep(-0.05, 0.12, el);
  const night = isNight(h);
  return {
    hour: h, sunDir, sunUp: el, sunColor: base('sun'), sunIntensity: el > 0 ? lerp(0.22, 2.7, sstep(0, 0.45, el)) : 0.22, hemiSky: base('hs'), hemiGround: base('hg'), hemiIntensity: lerp(0.32, 0.85, day),
    env: lerp(0.18, 1, day), skyTop: base('top'), skyMid: base('mid'), skyHorizon: base('hor'), sunGlow: base('glow'), fog: base('fog'), lamps, headlights: lamps > 0.3, night, phase: phaseOf(h), backdrop: lerp(0.16, 1, day),
  };
}
/** Descanso: dorme até as 7h seguintes (ou +8h se já for dia). Retorna [nova hora, dias avançados]. */
export function restUntilMorning(hour: number): { hour: number; days: number } {
  const h = wrapHour(hour);
  if (h >= 7 && h < 18) { const n = h + 8; return { hour: wrapHour(n), days: n >= 24 ? 1 : 0 }; }
  return { hour: 7, days: h >= 7 ? 1 : 0 };
}
