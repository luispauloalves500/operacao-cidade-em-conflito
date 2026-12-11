/** CP05 · Piloto automático simples (pure pursuit) sobre uma polilinha: usado pelo motorista da equipe quando o
 *  jogador assume o posto de atirador do blindado. Empurra barricadas (não dá ré nelas); preso em parede, dá ré. Puro. */
import type { DriveInput, Vehicle } from './vehicle';

export interface AutoState { stuck: number; rev: number; arrived: boolean }
export const newAutoState = (): AutoState => ({ stuck: 0, rev: 0, arrived: false });

/** Ponto mais próximo da polilinha: índice do segmento, parâmetro e distância. */
export function closestOnPath(pts: [number, number][], x: number, z: number): { i: number; u: number; d: number; x: number; z: number; yaw: number } {
  let best = { i: 0, u: 0, d: Infinity, x: pts[0][0], z: pts[0][1], yaw: 0 };
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const ex = bx - ax, ez = bz - az; const L2 = ex * ex + ez * ez || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); const px = ax + ex * u, pz = az + ez * u; const d = Math.hypot(px - x, pz - z);
    if (d < best.d) best = { i, u, d, x: px, z: pz, yaw: Math.atan2(-ex, -ez) };
  }
  return best;
}
export function followPath(v: Vehicle, pts: [number, number][], st: AutoState, dt: number, nearBarricade: boolean, cruise = 7.5): DriveInput {
  const end = pts[pts.length - 1]; const dEnd = Math.hypot(end[0] - v.x, end[1] - v.z);
  if (dEnd < 5 || (st.arrived && dEnd < 12)) { st.arrived = true; return { throttle: 0, brake: 1, steer: 0, handbrake: true }; }
  if (st.rev > 0) { st.rev -= dt; return { throttle: 0, brake: 1, steer: 0.5, handbrake: false }; }
  const c = closestOnPath(pts, v.x, v.z);
  let look = 7.5, i = c.i, u = c.u, lx = end[0], lz = end[1];
  for (;;) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const len = Math.hypot(bx - ax, bz - az); const rem = (1 - u) * len;
    if (rem >= look || i + 2 >= pts.length) { const uu = Math.min(1, u + look / Math.max(len, 1e-3)); lx = ax + (bx - ax) * uu; lz = az + (bz - az) * uu; break; }
    look -= rem; i++; u = 0;
  }
  const want = Math.atan2(-(lx - v.x), -(lz - v.z)); let dy = want - v.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
  const steer = Math.max(-1, Math.min(1, -dy * 2.2)); const target = Math.abs(dy) > 0.35 ? 3.5 : dEnd < 18 ? 4 : cruise;
  const fs = v.forwardSpeed; const throttle = fs < target ? Math.min(1, 0.55 + (target - fs) * 0.25) : 0; const brake = fs > target + 1.5 ? 0.5 : 0;
  st.stuck = v.stuckTime > 2.5 && !nearBarricade ? st.stuck + dt : 0; if (st.stuck > 0.5) { st.stuck = 0; st.rev = 1.4; }
  return { throttle, brake, steer, handbrake: false };
}
