/** v1.1.0: áudio posicional estéreo + efeito Doppler para sirenes (puro, sem WebAudio). */
export interface SirenSource { x: number; z: number; vx: number; vz: number; }
export interface Listener2D { x: number; z: number; rightX: number; rightZ: number; }
export interface SirenSpatial { level: number; pan: number; gain: number; doppler: number; dist: number; }

export const SIREN_SOUND = { speedOfSound: 343, refDist: 12, maxDist: 140, minDoppler: 0.72, maxDoppler: 1.38 };

/** Calcula pan estéreo (-1..1), ganho por distância (0..1) e razão Doppler f'/f = c/(c + v_radial). Puro. */
export function spatialSiren(src: SirenSource, cam: Listener2D, level: number): SirenSpatial {
  const lvl = Math.max(0, Math.min(1, level));
  const dx = src.x - cam.x, dz = src.z - cam.z;
  const dist = Math.hypot(dx, dz);
  const ux = dist > 1e-3 ? dx / dist : 0, uz = dist > 1e-3 ? dz / dist : 0;
  // pan estéreo: projeção da direção da fonte no vetor direita da câmera (suavizado abaixo de 1 m)
  const rawPan = (ux * cam.rightX + uz * cam.rightZ) * Math.min(1, dist);
  const pan = Math.max(-1, Math.min(1, rawPan));
  // atenuação suave com distância (refDist = ganho alto, zera além de maxDist)
  const rolloff = SIREN_SOUND.refDist / (SIREN_SOUND.refDist + dist * 0.45);
  const tail = dist >= SIREN_SOUND.maxDist ? 0 : 1 - Math.max(0, (dist - 80) / (SIREN_SOUND.maxDist - 80));
  const gain = lvl <= 0 ? 0 : Math.max(0, Math.min(1, lvl * rolloff * tail));
  // velocidade radial (+ afastando, - aproximando): f' = f * c / (c + v_r)
  const vRadial = src.vx * ux + src.vz * uz;
  const c = SIREN_SOUND.speedOfSound;
  const doppler = Math.max(SIREN_SOUND.minDoppler, Math.min(SIREN_SOUND.maxDoppler, c / Math.max(10, c + vRadial)));
  return { level: lvl, pan: +pan.toFixed(4), gain: +gain.toFixed(4), doppler: +doppler.toFixed(4), dist: +dist.toFixed(2) };
}
