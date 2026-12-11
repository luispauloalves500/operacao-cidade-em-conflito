/** CP06 · Residência do jogador: casa térrea (kitnet) com interior — cama (descansar/salvar), guarda-roupa,
 *  armário pessoal, mesa e geladeira. Mobília comprada (sofá + TV) e reforma aparecem em malhas separadas.
 *  Procedural, ≤ 4 draw calls (estrutura, móveis, mobília extra, reforma). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CollisionWorld } from './collision';
import type { Building, Incident } from './layout';
import { SIDEWALK_H } from './layout';

export interface Residencia { group: THREE.Group; extra: THREE.Mesh; reform: THREE.Mesh; spots: { bed: P; wardrobe: P; locker: P; door: P; inside: P }; inner: [number, number, number, number]; }
type P = { x: number; z: number };
const H = 3.0, T = 0.25, DOOR = 1.3;

export function buildResidencia(b: Building, site: Incident, col: CollisionWorld): Residencia {
  const y0 = SIDEWALK_H; const sets: Record<'s' | 'f' | 'x' | 'r', THREE.BufferGeometry[]> = { s: [], f: [], x: [], r: [] };
  const box = (k: 's' | 'f' | 'x' | 'r', x0: number, ya: number, z0: number, x1: number, yb: number, z1: number, color: number, collide = false, tag = 'casa') => {
    const g = new THREE.BoxGeometry(Math.max(0.02, x1 - x0), yb - ya, Math.max(0.02, z1 - z0)); g.translate((x0 + x1) / 2, (ya + yb) / 2, (z0 + z1) / 2);
    const c = new THREE.Color(color); const n = g.attributes.position.count; const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const kk = 0.9 + ((i * 7) % 5) * 0.025; cols[i * 3] = c.r * kk; cols[i * 3 + 1] = c.g * kk; cols[i * 3 + 2] = c.b * kk; }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); sets[k].push(g.toNonIndexed()); g.dispose();
    if (collide) col.addRect(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), 0, yb, tag);
  };
  const { x0, x1, z0, z1 } = b; const front = b.face; const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; const dw = DOOR / 2;
  const wallC = b.color, inC = 0xe9e2d2, floorC = 0x8a6440, trim = 0x6d655b;
  box('s', x0 + T, 0, z0 + T, x1 - T, y0 + 0.05, z1 - T, floorC);
  const side = (f: string, ax0: number, az0: number, ax1: number, az1: number) => {
    if (f !== front) { box('s', ax0, 0, az0, ax1, y0 + H, az1, wallC, true); return; }
    if (f === 'N' || f === 'S') { box('s', ax0, 0, az0, cx - dw, y0 + H, az1, wallC, true); box('s', cx + dw, 0, az0, ax1, y0 + H, az1, wallC, true); box('s', cx - dw, y0 + 2.2, az0, cx + dw, y0 + H, az1, wallC); }
    else { box('s', ax0, 0, az0, ax1, y0 + H, cz - dw, wallC, true); box('s', ax0, 0, cz + dw, ax1, y0 + H, az1, wallC, true); box('s', ax0, y0 + 2.2, cz - dw, ax1, y0 + H, cz + dw, wallC); }
  };
  side('N', x0, z0, x1, z0 + T); side('S', x0, z1 - T, x1, z1); side('W', x0, z0 + T, x0 + T, z1 - T); side('E', x1 - T, z0 + T, x1, z1 - T);
  // revestimento interno claro (pintura), com o vão da porta
  const e = 0.02, top = y0 + H - 0.05;
  const lineNS = (z: number, isFront: boolean) => { if (isFront) { box('s', x0 + T, y0, z, cx - dw, top, z + e, inC); box('s', cx + dw, y0, z, x1 - T, top, z + e, inC); box('s', cx - dw, y0 + 2.2, z, cx + dw, top, z + e, inC); } else box('s', x0 + T, y0, z, x1 - T, top, z + e, inC); };
  const lineWE = (x: number, isFront: boolean) => { if (isFront) { box('s', x, y0, z0 + T, x + e, top, cz - dw, inC); box('s', x, y0, cz + dw, x + e, top, z1 - T, inC); box('s', x, y0 + 2.2, cz - dw, x + e, top, cz + dw, inC); } else box('s', x, y0, z0 + T, x + e, top, z1 - T, inC); };
  lineNS(z0 + T, front === 'N'); lineNS(z1 - T - e, front === 'S'); lineWE(x0 + T, front === 'W'); lineWE(x1 - T - e, front === 'E');
  // pintura interna (faces internas mais claras), rodapé, laje e beiral
  box('s', x0 + T, y0, z0 + T, x1 - T, y0 + 0.12, z0 + T + 0.02, trim); box('s', x0 + T, y0, z1 - T - 0.02, x1 - T, y0 + 0.12, z1 - T, trim);
  box('s', x0 - 0.05, y0 + H, z0 - 0.05, x1 + 0.05, y0 + H + 0.22, z1 + 0.05, trim); box('s', x0 - 0.35, y0 + H + 0.22, z0 - 0.35, x1 + 0.35, y0 + H + 0.3, z1 + 0.35, 0x8c6f5a);
  box('s', x0 + T, y0 + H - 0.05, z0 + T, x1 - T, y0 + H, z1 - T, inC);
  // eixo local: o = profundidade (da porta para dentro), t = lateral
  const s = site, at = (o: number, t: number): P => ({ x: s.x - s.nx * o - s.nz * t, z: s.z - s.nz * o + s.nx * t });
  const D = (s.d ?? 8) - T * 2, W = (s.w ?? 7) - T * 2; const along = Math.abs(s.nz) > 0.5; // porta em N/S → profundidade ao longo de z
  const furn = (k: 'f' | 'x' | 'r', o: number, t: number, dO: number, dT: number, h: number, color: number, collide = true, ya = 0) => {
    const c = at(o, t); const hx = along ? dT / 2 : dO / 2, hz = along ? dO / 2 : dT / 2;
    box(k, c.x - hx, y0 + ya, c.z - hz, c.x + hx, y0 + ya + h, c.z + hz, color, collide, 'movel');
  };
  const L = W / 2 - 0.1; // encostado na lateral
  // cama (fundo, lado esquerdo), guarda-roupa e armário (lado direito), mesa e geladeira (frente)
  furn('f', D - 1.1, -L + 0.5, 2.0, 1.0, 0.45, 0x5a4636); furn('f', D - 1.1, -L + 0.5, 1.9, 0.9, 0.12, 0xdfe6ee, false, 0.45); furn('f', D - 0.35, -L + 0.5, 0.3, 0.9, 0.18, 0xf4f4f0, false, 0.57);
  furn('f', D - 0.35, -L + 0.5, 0.12, 1.0, 0.95, 0x4a382a, false);
  furn('f', D - 1.0, L - 0.32, 1.4, 0.6, 2.0, 0x7a5a3e); furn('f', D - 1.0, L - 0.01, 0.02, 0.02, 0.02, 0x222222, false); // guarda-roupa
  furn('f', D - 2.4, L - 0.25, 0.6, 0.5, 1.9, 0x56636e); // armário pessoal (aço)
  furn('f', 1.8, -L + 0.45, 0.9, 0.9, 0.75, 0x8b6a48); furn('f', 1.2, L - 0.35, 0.65, 0.65, 1.7, 0xeeeeee); // mesa e geladeira
  // mobília extra (comprada): sofá e TV
  furn('x', D * 0.5, -L + 0.45, 1.8, 0.8, 0.45, 0x2f4a6b); furn('x', D * 0.5, -L + 0.1, 1.8, 0.2, 0.85, 0x2f4a6b, false); furn('x', D * 0.5, L - 0.2, 1.2, 0.35, 0.5, 0x3a2b20); furn('x', D * 0.5, L - 0.22, 1.1, 0.06, 0.65, 0x111418, false, 0.5);
  // reforma: tapete, cortina, quadro
  furn('r', D * 0.5, 0, 2.4, 1.6, 0.02, 0xa8443a, false, 0.035); furn('r', D - 0.06, 0, 0.04, 1.6, 1.2, 0x6c8a4a, false, 1.1); furn('r', 2.6, -L - 0.03, 0.9, 0.04, 0.6, 0xd9b44a, false, 1.4);
  const mk = (k: 's' | 'f' | 'x' | 'r') => { const g = mergeGeometries(sets[k], false)!; sets[k].forEach((q) => q.dispose()); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.3 })); m.castShadow = k === 's'; m.receiveShadow = true; return m; };
  const group = new THREE.Group(); const main = mk('s'); const fm = mk('f'); const extra = mk('x'); const reform = mk('r'); extra.visible = false; reform.visible = false;
  group.add(main, fm, extra, reform);
  return { group, extra, reform, inner: [x0 + T, z0 + T, x1 - T, z1 - T],
    spots: { bed: at(D - 1.1, -L + 1.3), wardrobe: at(D - 1.0, L - 1.0), locker: at(D - 2.4, L - 0.9), door: at(-1.2, 0), inside: at(1.0, 0) } };
}
