/** v0.7.4 — modelos procedurais dos carros do trânsito (sem asset externo). Frente = −z. Cada vértice leva cor + aKind:
 *  0 pintura (cor da instância), 1 vidro (escuro, reflexivo), 2 pneu (banda de rodagem procedural), 3 cromado/aro,
 *  4 farol (aceso à noite), 5 lanterna (acesa à noite, forte ao frear), 6 pisca esquerdo, 7 pisca direito, 8 plástico escuro, 9 piloto (moto). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type CarType = 'hatch' | 'sedan' | 'pickup' | 'van' | 'caminhao' | 'moto';
export const CAR_TYPES: CarType[] = ['hatch', 'sedan', 'pickup', 'van', 'caminhao', 'moto'];
export const CAR_LEN: Record<CarType, number> = { hatch: 3.7, sedan: 4.3, pickup: 4.9, van: 4.6, caminhao: 6.0, moto: 2.0 };
/** tipo do carro pelo id (determinístico): 33% hatch, 28% sedã, 12% picape, 11% van, 6% caminhão baú, 10% moto */
export function carTypeFor(id: number): CarType {
  const h = ((id * 2654435761) >>> 0) % 100;
  return h < 33 ? 'hatch' : h < 61 ? 'sedan' : h < 73 ? 'pickup' : h < 84 ? 'van' : h < 90 ? 'caminhao' : 'moto';
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
type P = THREE.BufferGeometry;
function part(g: P, color: number, kind: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): P {
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(1, 1, 1)); g.applyMatrix4(_m);
  const gg = g.index ? g.toNonIndexed() : g; const n = gg.attributes.position.count; const c = new THREE.Color(color);
  const col = new Float32Array(n * 3), k = new Float32Array(n); for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; k[i] = kind; }
  gg.setAttribute('color', new THREE.BufferAttribute(col, 3)); gg.setAttribute('aKind', new THREE.BufferAttribute(k, 1));
  if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return gg;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
/** caixa com o topo afunilado (capô/cabine): sx/sz encolhem a face de cima, dz desloca o topo */
function taper(w: number, h: number, d: number, sx: number, szF: number, szB: number): P {
  const g = box(w, h, d); const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * sx); const z = p.getZ(i); p.setZ(i, z < 0 ? z * szF : z * szB); }
  g.computeVertexNormals(); return g;
}
const DARK = 0x151618, CHROME = 0xb8bcc0, GLASS = 0x1a232b, TIRE = 0x1b1b1b, HEAD = 0xf4efe0, TAIL = 0x9a1010, AMBER = 0xd98a1a;
function wheel(parts: P[], x: number, z: number, r = 0.31, w = 0.22): void {
  const s = Math.sign(x);
  parts.push(part(new THREE.CylinderGeometry(r, r, w, 12, 1, true), TIRE, 2, x, r, z, 0, 0, Math.PI / 2));
  parts.push(part(new THREE.CircleGeometry(r * 0.62, 10), CHROME, 3, x + s * (w / 2 + 0.002), r, z, 0, s * Math.PI / 2, 0)); // aro
  parts.push(part(new THREE.CircleGeometry(r * 0.2, 6), DARK, 8, x + s * (w / 2 + 0.006), r, z, 0, s * Math.PI / 2, 0)); // cubo
  parts.push(part(new THREE.RingGeometry(r * 0.62, r, 12), TIRE, 2, x + s * (w / 2 + 0.001), r, z, 0, s * Math.PI / 2, 0)); // lateral do pneu
}
function lights(parts: P[], halfW: number, y: number, zF: number, zB: number, wl = 0.34): void {
  for (const s of [-1, 1]) {
    parts.push(part(box(wl, 0.12, 0.05), HEAD, 4, s * (halfW - wl / 2 - 0.06), y, zF - 0.01));
    parts.push(part(box(0.1, 0.07, 0.05), AMBER, s < 0 ? 6 : 7, s * (halfW - 0.04), y - 0.11, zF - 0.005)); // pisca dianteiro
    parts.push(part(box(wl * 0.9, 0.12, 0.05), TAIL, 5, s * (halfW - wl * 0.45 - 0.06), y + 0.02, zB + 0.01));
    parts.push(part(box(0.1, 0.1, 0.05), AMBER, s < 0 ? 6 : 7, s * (halfW - 0.04), y - 0.11, zB + 0.012)); // pisca traseiro
  }
}
function finish(parts: P[]): THREE.BufferGeometry { const g = mergeGeometries(parts, false)!; parts.forEach((p) => p.dispose()); g.computeBoundingSphere(); return g; }

/** carro de passeio genérico: corpo, capô, cabine com vidros, para-choques, grade, placa, retrovisores, rodas com aro */
function passenger(L: number, W: number, cabinL: number, cabinZ: number, opts: { trunkLow?: boolean; hatch?: boolean } = {}): THREE.BufferGeometry {
  const parts: P[] = []; const hw = W / 2, zF = -L / 2, zB = L / 2;
  parts.push(part(taper(W, 0.5, L, 0.98, 0.97, 0.97), 0xffffff, 0, 0, 0.6, 0)); // carroceria
  parts.push(part(taper(W * 0.97, 0.12, L * 0.3, 0.95, 0.9, 1), 0xffffff, 0, 0, 0.9, zF + L * 0.15 + 0.05)); // capô
  if (opts.trunkLow !== false && !opts.hatch) parts.push(part(box(W * 0.96, 0.1, L * 0.2), 0xffffff, 0, 0, 0.9, zB - L * 0.1 - 0.05)); // tampa do porta-malas
  // cabine: vidro (afunilado) + teto pintado + colunas
  const cg = taper(W * 0.9, 0.52, cabinL, 0.84, opts.hatch ? 0.66 : 0.62, opts.hatch ? 0.9 : 0.72); parts.push(part(cg, GLASS, 1, 0, 1.21, cabinZ));
  parts.push(part(box(W * 0.74, 0.06, cabinL * 0.62), 0xffffff, 0, 0, 1.49, cabinZ + (opts.hatch ? cabinL * 0.08 : 0.02)));
  parts.push(part(box(0.06, 0.5, 0.08), 0xffffff, 0, hw * 0.86, 1.2, cabinZ)); parts.push(part(box(0.06, 0.5, 0.08), 0xffffff, 0, -hw * 0.86, 1.2, cabinZ)); // coluna B
  // para-choques, grade, placas, retrovisores, saias
  parts.push(part(box(W + 0.02, 0.2, 0.14), DARK, 8, 0, 0.42, zF)); parts.push(part(box(W + 0.02, 0.2, 0.14), DARK, 8, 0, 0.42, zB));
  parts.push(part(box(W * 0.5, 0.12, 0.04), 0x2a2c2e, 8, 0, 0.7, zF - 0.01)); parts.push(part(box(W * 0.46, 0.02, 0.045), CHROME, 3, 0, 0.74, zF - 0.012));
  parts.push(part(box(0.42, 0.12, 0.02), 0xe9e9e4, 3, 0, 0.45, zF - 0.075)); parts.push(part(box(0.42, 0.12, 0.02), 0xe9e9e4, 3, 0, 0.6, zB + 0.04));
  for (const s of [-1, 1]) parts.push(part(box(0.14, 0.08, 0.1), DARK, 8, s * (hw + 0.06), 1.02, cabinZ - cabinL * 0.42));
  parts.push(part(box(W + 0.01, 0.08, L * 0.6), DARK, 8, 0, 0.38, 0));
  lights(parts, hw, 0.76, zF, zB);
  const wz = L * 0.33; for (const s of [-1, 1]) { wheel(parts, s * (hw - 0.1), -wz); wheel(parts, s * (hw - 0.1), wz); }
  return finish(parts);
}
function pickup(): THREE.BufferGeometry {
  const L = 4.9, W = 1.78, hw = W / 2, zF = -L / 2, zB = L / 2; const parts: P[] = [];
  parts.push(part(box(W, 0.55, L), 0xffffff, 0, 0, 0.66, 0));
  parts.push(part(taper(W * 0.97, 0.12, 1.3, 0.95, 0.9, 1), 0xffffff, 0, 0, 0.99, zF + 0.7));
  parts.push(part(taper(W * 0.92, 0.6, 1.6, 0.88, 0.7, 0.95), GLASS, 1, 0, 1.3, -0.35)); parts.push(part(box(W * 0.8, 0.06, 1.2), 0xffffff, 0, 0, 1.62, -0.3));
  // caçamba aberta
  parts.push(part(box(W, 0.4, 0.06), 0xffffff, 0, 0, 1.12, 0.48)); parts.push(part(box(0.06, 0.4, 1.95), 0xffffff, 0, hw - 0.03, 1.12, 1.45)); parts.push(part(box(0.06, 0.4, 1.95), 0xffffff, 0, -hw + 0.03, 1.12, 1.45));
  parts.push(part(box(W, 0.4, 0.06), 0xffffff, 0, 0, 1.12, zB - 0.03)); parts.push(part(box(W - 0.12, 0.02, 1.9), 0x2a2a2a, 8, 0, 0.94, 1.45));
  parts.push(part(box(W + 0.04, 0.22, 0.16), DARK, 8, 0, 0.45, zF)); parts.push(part(box(W + 0.04, 0.2, 0.16), CHROME, 3, 0, 0.45, zB));
  parts.push(part(box(W * 0.56, 0.18, 0.04), 0x2a2c2e, 8, 0, 0.8, zF - 0.01));
  for (const s of [-1, 1]) parts.push(part(box(0.16, 0.1, 0.1), DARK, 8, s * (hw + 0.07), 1.15, -0.9));
  lights(parts, hw, 0.82, zF, zB, 0.3);
  for (const s of [-1, 1]) { wheel(parts, s * (hw - 0.1), -1.5, 0.36, 0.26); wheel(parts, s * (hw - 0.1), 1.55, 0.36, 0.26); }
  return finish(parts);
}
function van(): THREE.BufferGeometry {
  const L = 4.6, W = 1.86, hw = W / 2, zF = -L / 2, zB = L / 2; const parts: P[] = [];
  parts.push(part(taper(W, 1.55, L - 0.5, 0.97, 0.97, 1), 0xffffff, 0, 0, 1.25, 0.25)); // baú
  parts.push(part(taper(W, 0.7, 0.8, 0.96, 0.6, 1), 0xffffff, 0, 0, 0.75, zF + 0.4)); // frente baixa
  parts.push(part(taper(W * 0.94, 0.62, 0.5, 0.94, 0.5, 1), GLASS, 1, 0, 1.45, zF + 0.72)); // para-brisa
  for (const s of [-1, 1]) { parts.push(part(box(0.02, 0.45, 0.9), GLASS, 1, s * (hw + 0.005), 1.55, zF + 1.3)); parts.push(part(box(0.02, 0.4, 1.3), GLASS, 1, s * (hw + 0.005), 1.6, 0.6)); }
  parts.push(part(box(W * 0.8, 0.5, 0.02), GLASS, 1, 0, 1.6, zB + 0.005)); parts.push(part(box(0.03, 1.4, 0.02), DARK, 8, 0, 1.2, zB + 0.012));
  parts.push(part(box(W + 0.02, 0.22, 0.14), DARK, 8, 0, 0.42, zF)); parts.push(part(box(W + 0.02, 0.22, 0.14), DARK, 8, 0, 0.42, zB));
  for (const s of [-1, 1]) parts.push(part(box(0.16, 0.18, 0.08), DARK, 8, s * (hw + 0.07), 1.35, zF + 0.85));
  lights(parts, hw, 0.8, zF, zB, 0.3);
  for (const s of [-1, 1]) { wheel(parts, s * (hw - 0.12), -1.45, 0.33); wheel(parts, s * (hw - 0.12), 1.5, 0.33); }
  return finish(parts);
}
function truck(): THREE.BufferGeometry {
  const L = 6.0, W = 2.2, hw = W / 2, zF = -L / 2, zB = L / 2; const parts: P[] = [];
  parts.push(part(box(W, 1.35, 1.7), 0xffffff, 0, 0, 1.35, zF + 0.85)); // cabine
  parts.push(part(box(W * 0.92, 0.7, 0.04), GLASS, 1, 0, 1.75, zF - 0.01)); for (const s of [-1, 1]) parts.push(part(box(0.03, 0.55, 0.9), GLASS, 1, s * (hw + 0.005), 1.75, zF + 0.6));
  parts.push(part(box(W + 0.06, 2.3, L - 1.85), 0xeeeeea, 8, 0, 1.95, zF + 1.85 + (L - 1.85) / 2)); // baú (claro, sem pintura)
  parts.push(part(box(W + 0.07, 0.25, L - 1.85), 0xffffff, 0, 0, 1.2, zF + 1.85 + (L - 1.85) / 2)); // faixa pintada no baú
  parts.push(part(box(W * 0.9, 0.3, L - 0.2), DARK, 8, 0, 0.62, 0.1)); // chassi
  parts.push(part(box(W + 0.04, 0.26, 0.16), DARK, 8, 0, 0.55, zF)); parts.push(part(box(W * 0.6, 0.3, 0.04), 0x2a2c2e, 8, 0, 0.95, zF - 0.01));
  for (const s of [-1, 1]) parts.push(part(box(0.06, 0.32, 0.2), DARK, 8, s * (hw + 0.12), 1.7, zF + 0.2));
  lights(parts, hw, 0.86, zF, zB, 0.32);
  for (const s of [-1, 1]) { wheel(parts, s * (hw - 0.18), -2.0, 0.45, 0.3); wheel(parts, s * (hw - 0.18), 1.6, 0.45, 0.3); wheel(parts, s * (hw - 0.18), 2.35, 0.45, 0.3); }
  return finish(parts);
}
function moto(): THREE.BufferGeometry {
  const parts: P[] = [];
  parts.push(part(taper(0.34, 0.32, 1.1, 0.8, 0.8, 1), 0xffffff, 0, 0, 0.72, -0.05)); // tanque/carenagem
  parts.push(part(box(0.3, 0.12, 0.7), 0x1a1a1a, 8, 0, 0.86, 0.45)); // banco
  parts.push(part(box(0.08, 0.6, 0.08), CHROME, 3, 0, 0.75, -0.72, -0.35, 0, 0)); parts.push(part(box(0.62, 0.05, 0.05), DARK, 8, 0, 1.08, -0.62)); // garfo, guidão
  parts.push(part(box(0.16, 0.12, 0.05), HEAD, 4, 0, 0.95, -0.8)); parts.push(part(box(0.14, 0.07, 0.05), TAIL, 5, 0, 0.86, 0.82));
  for (const s of [-1, 1]) { parts.push(part(box(0.05, 0.05, 0.05), AMBER, s < 0 ? 6 : 7, s * 0.14, 0.95, -0.78)); parts.push(part(box(0.05, 0.05, 0.05), AMBER, s < 0 ? 6 : 7, s * 0.12, 0.86, 0.84)); }
  for (const z of [-0.72, 0.68]) { parts.push(part(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12, 1, true), TIRE, 2, 0, 0.3, z, 0, 0, Math.PI / 2)); for (const s of [-1, 1]) parts.push(part(new THREE.CircleGeometry(0.2, 10), CHROME, 3, s * 0.052, 0.3, z, 0, s * Math.PI / 2, 0)); }
  parts.push(part(box(0.12, 0.2, 0.5), 0x3a3a3a, 3, 0.12, 0.45, 0.35)); // escapamento
  // piloto: jaqueta, calça, capacete
  parts.push(part(taper(0.38, 0.55, 0.26, 0.9, 1, 1), 0x2a3440, 9, 0, 1.22, 0.32, 0.25, 0, 0)); parts.push(part(new THREE.SphereGeometry(0.14, 10, 8), 0xf2f2f2, 9, 0, 1.6, 0.22));
  parts.push(part(box(0.28, 0.06, 0.12), 0x111111, 1, 0, 1.6, 0.1));
  for (const s of [-1, 1]) { parts.push(part(box(0.11, 0.45, 0.13), 0x1d2328, 9, s * 0.15, 0.82, 0.18, -1.0, 0, 0)); parts.push(part(box(0.09, 0.4, 0.09), 0x2a3440, 9, s * 0.2, 1.2, -0.05, -1.1, 0, 0)); }
  return finish(parts);
}
const cache: Partial<Record<CarType, THREE.BufferGeometry>> = {};
export function carModel(t: CarType): THREE.BufferGeometry {
  if (cache[t]) return cache[t]!.clone();
  const g = t === 'hatch' ? passenger(3.7, 1.66, 1.9, 0.35, { hatch: true }) : t === 'sedan' ? passenger(4.3, 1.74, 1.95, 0.05) : t === 'pickup' ? pickup() : t === 'van' ? van() : t === 'caminhao' ? truck() : moto();
  cache[t] = g; return g.clone();
}
/** LOD distante: caixa de carro simples (corpo + cabine escura), ~30 triângulos */
export function farCarGeo(): THREE.BufferGeometry {
  return finish([part(box(1.72, 0.65, 4.1), 0xffffff, 0, 0, 0.62, 0), part(taper(1.5, 0.5, 2.0, 0.85, 0.7, 0.75), GLASS, 1, 0, 1.18, 0.1), part(box(1.76, 0.3, 3.0), TIRE, 2, 0, 0.3, 0)]);
}
