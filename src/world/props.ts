/** Geometrias procedurais dos objetos repetidos (instanciados): poucos triângulos, cor por vértice. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
function part(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  g.applyMatrix4(_m);
  const c = new THREE.Color(color); const n = g.attributes.position.count; const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g.index ? g : g;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg, 1);
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  parts.forEach((p) => p.dispose()); g.computeBoundingSphere(); return g;
}

export function lampGeo(): THREE.BufferGeometry {
  return merge([
    part(cyl(0.07, 0.11, 7.2), 0x5d6266, 0, 3.6, 0),
    part(box(0.08, 0.08, 1.6), 0x5d6266, 0, 7.05, 0.75),
    part(box(0.34, 0.12, 0.6), 0x3b3f42, 0, 6.98, 1.5),
    part(box(0.26, 0.03, 0.5), 0xfff1c9, 0, 6.91, 1.5),
  ]);
}
export function utilityPoleGeo(): THREE.BufferGeometry {
  return merge([
    part(cyl(0.11, 0.17, 9.5, 6), 0x9c988e, 0, 4.75, 0),
    part(box(2.2, 0.12, 0.12), 0x8a857b, 0, 8.9, 0),
    part(box(1.4, 0.1, 0.1), 0x8a857b, 0, 8.2, 0),
    part(cyl(0.05, 0.05, 0.16, 5), 0xd8d4c8, -0.95, 9.04, 0), part(cyl(0.05, 0.05, 0.16, 5), 0xd8d4c8, 0.95, 9.04, 0), part(cyl(0.05, 0.05, 0.16, 5), 0xd8d4c8, 0, 9.04, 0),
    part(box(0.3, 0.6, 0.3), 0x6f7478, 0.28, 6.9, 0), // caixa/transformador pequeno
    part(box(0.25, 0.35, 0.12), 0xc9c4b8, 0, 1.6, 0.16), // placa/medidor
  ]);
}
/** Carro popular genérico (sem marca). Carroceria branca: a cor vem de instanceColor. */
export function carGeo(): THREE.BufferGeometry {
  const body = 0xffffff, glass = 0x1b2228, dark = 0x161616, chrome = 0x9a9a9a;
  const cabin = new THREE.BoxGeometry(1.56, 0.55, 2.0);
  const pos = cabin.attributes.position as THREE.BufferAttribute; // afunila a cabine
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0) { pos.setX(i, pos.getX(i) * 0.86); pos.setZ(i, pos.getZ(i) * (pos.getZ(i) > 0 ? 0.62 : 0.8)); }
  cabin.computeVertexNormals();
  const parts = [
    part(box(1.72, 0.62, 4.0), body, 0, 0.62, 0),
    part(box(1.6, 0.08, 1.2), body, 0, 0.97, -1.35),
    part(cabin, glass, 0, 1.2, 0.15),
    part(box(1.5, 0.08, 1.15), body, 0, 1.49, 0.05),
    part(box(1.74, 0.16, 0.12), dark, 0, 0.42, 2.0), part(box(1.74, 0.16, 0.12), dark, 0, 0.42, -2.0),
    part(box(0.34, 0.1, 0.04), 0xfff4d0, 0.58, 0.75, -2.01), part(box(0.34, 0.1, 0.04), 0xfff4d0, -0.58, 0.75, -2.01),
    part(box(0.3, 0.1, 0.04), 0xb01818, 0.6, 0.78, 2.01), part(box(0.3, 0.1, 0.04), 0xb01818, -0.6, 0.78, 2.01),
    part(box(0.36, 0.1, 0.03), chrome, 0, 0.55, -2.03),
  ];
  for (const [x, z] of [[0.78, 1.25], [-0.78, 1.25], [0.78, -1.3], [-0.78, -1.3]]) {
    parts.push(part(cyl(0.31, 0.31, 0.22, 10), dark, x, 0.31, z, 0, 0, Math.PI / 2));
    parts.push(part(cyl(0.17, 0.17, 0.23, 8), chrome, x, 0.31, z, 0, 0, Math.PI / 2));
  }
  return merge(parts);
}
export function binGeo(): THREE.BufferGeometry {
  return merge([part(box(0.6, 0.9, 0.6), 0x2f6b3a, 0, 0.45, 0), part(box(0.66, 0.08, 0.66), 0x245530, 0, 0.94, 0), part(box(0.3, 0.3, 0.3), 0x222222, 0.5, 0.15, 0.2)]);
}
export function treeGeo(): THREE.BufferGeometry {
  const leaf = (r: number, x: number, y: number, z: number, c: number) => { const g = new THREE.IcosahedronGeometry(r, 1); const p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const k = 1 + Math.sin(i * 12.9898) * 0.12; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k); } g.computeVertexNormals(); return part(g, c, x, y, z); };
  return merge([
    part(cyl(0.16, 0.26, 3.4, 6), 0x5b4632, 0, 1.7, 0),
    part(cyl(0.08, 0.12, 1.6, 5), 0x5b4632, 0.5, 3.4, 0.2, 0, 0, -0.6),
    leaf(1.9, 0, 4.6, 0, 0x3f6b2f), leaf(1.4, 1.2, 4.2, 0.6, 0x4a7a35), leaf(1.3, -1.0, 4.0, -0.7, 0x365f29), leaf(1.1, 0.2, 5.6, -0.4, 0x548541),
  ]);
}
export function palmGeo(): THREE.BufferGeometry {
  const parts = [part(cyl(0.14, 0.22, 7.5, 6), 0x7a6a52, 0.3, 3.75, 0, 0, 0, -0.08)];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    parts.push(part(box(0.5, 0.04, 2.8), k % 2 ? 0x4e7d34 : 0x3f6d2b, 0.6 + Math.sin(a) * 1.3, 7.1, Math.cos(a) * 1.3, -0.45, a, 0));
  }
  return merge(parts);
}
export function benchGeo(): THREE.BufferGeometry {
  return merge([part(box(1.8, 0.08, 0.5), 0x7a5a3a, 0, 0.46, 0), part(box(1.8, 0.4, 0.06), 0x7a5a3a, 0, 0.75, 0.24), part(box(0.1, 0.46, 0.45), 0x333333, -0.8, 0.23, 0), part(box(0.1, 0.46, 0.45), 0x333333, 0.8, 0.23, 0)]);
}
export function tankGeo(): THREE.BufferGeometry {
  return merge([part(cyl(0.72, 0.62, 1.0, 14), 0x2f6fb0, 0, 0.5, 0), part(cyl(0.76, 0.76, 0.12, 14), 0x285f99, 0, 1.06, 0), part(cyl(0.1, 0.1, 0.1, 6), 0x285f99, 0, 1.16, 0)]);
}
export function acGeo(): THREE.BufferGeometry {
  return merge([part(box(0.8, 0.52, 0.32), 0xe6e4de, 0, 0, 0), part(cyl(0.18, 0.18, 0.02, 12), 0x444444, 0.12, 0, 0.165, Math.PI / 2), part(box(0.05, 0.05, 0.36), 0x666666, -0.42, -0.2, 0)]);
}
export function barrierGeo(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(3.0, 0.82, 0.6); const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.35);
  g.computeVertexNormals();
  return merge([part(g, 0xb8b2a6, 0, 0.41, 0), part(box(3.02, 0.12, 0.62), 0xd9a21b, 0, 0.1, 0)]);
}
