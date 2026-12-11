/** Galpão com interior (CP04, prisão com resistência): paredes de bloco, telhado de zinco, porta de aço que
 *  pode ser arrombada. Tudo procedural; 3 draw calls (estrutura, porta, luminárias). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CollisionWorld, Box } from './collision';
import type { Building, Incident } from './layout';
import { SIDEWALK_H } from './layout';

export const GALPAO = { wall: 0.3, height: 4.4, door: 2.0 };
export interface Galpao { group: THREE.Group; door: THREE.Mesh; doorBox: Box; doorRect: [number, number, number, number]; open: boolean; inner: [number, number, number, number]; }

export function buildGalpao(b: Building, site: Incident, col: CollisionWorld): Galpao {
  const parts: THREE.BufferGeometry[] = []; const T = GALPAO.wall, H = GALPAO.height, y0 = SIDEWALK_H;
  const box = (x0: number, ya: number, z0: number, x1: number, yb: number, z1: number, color: number, collide = true) => {
    const g = new THREE.BoxGeometry(x1 - x0, yb - ya, z1 - z0); g.translate((x0 + x1) / 2, (ya + yb) / 2, (z0 + z1) / 2);
    const c = new THREE.Color(color); const n = g.attributes.position.count; const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = 0.92 + ((i * 7) % 5) * 0.02; cols[i * 3] = c.r * k; cols[i * 3 + 1] = c.g * k; cols[i * 3 + 2] = c.b * k; }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); parts.push(g.toNonIndexed());
    if (collide) col.addRect(x0, z0, x1, z1, ya < 0.5 ? 0 : ya, yb, 'galpao');
  };
  const wallC = 0x7d7a72, trim = 0x5d5a54, floorC = 0x6b6862, roofC = 0x9aa3a6;
  const { x0, x1, z0, z1 } = b; const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; const dw = GALPAO.door / 2;
  // piso interno
  box(x0, 0, z0, x1, y0 + 0.02, z1, floorC, false);
  // paredes; a frontal tem a abertura da porta no centro
  const front = b.face; let doorRect: [number, number, number, number];
  const side = (f: string, ax0: number, az0: number, ax1: number, az1: number) => {
    if (f !== front) { box(ax0, 0, az0, ax1, y0 + H, az1, wallC); return; }
    if (f === 'N' || f === 'S') { box(ax0, 0, az0, cx - dw, y0 + H, az1, wallC); box(cx + dw, 0, az0, ax1, y0 + H, az1, wallC); box(cx - dw, y0 + 2.4, az0, cx + dw, y0 + H, az1, wallC, false); doorRect = [cx - dw, az0, cx + dw, az1]; }
    else { box(ax0, 0, az0, ax1, y0 + H, cz - dw, wallC); box(ax0, 0, cz + dw, ax1, y0 + H, az1, wallC); box(ax0, y0 + 2.4, cz - dw, ax1, y0 + H, cz + dw, wallC, false); doorRect = [ax0, cz - dw, ax1, cz + dw]; }
  };
  side('N', x0, z0, x1, z0 + T); side('S', x0, z1 - T, x1, z1); side('W', x0, z0 + T, x0 + T, z1 - T); side('E', x1 - T, z0 + T, x1, z1 - T);
  // pilares de concreto e rodapé escuro em todas as faces externas (quebra a parede lisa)
  const pil = 0x6f6b63, base = 0x55524c, out = 0.06; const dr0 = doorRect!;
  const inDoor = (ax0: number, az0: number, ax1: number, az1: number) => ax0 < dr0[2] + 0.4 && ax1 > dr0[0] - 0.4 && az0 < dr0[3] + 0.4 && az1 > dr0[1] - 0.4;
  const pbox = (ax0: number, ya: number, az0: number, ax1: number, yb: number, az1: number, c: number) => { if (!inDoor(ax0, az0, ax1, az1)) box(ax0, ya, az0, ax1, yb, az1, c, false); };
  for (let x = x0; x <= x1 + 1e-3; x += (x1 - x0) / Math.max(2, Math.round((x1 - x0) / 3.2))) { pbox(x - 0.18, 0, z0 - out, x + 0.18, y0 + H, z0 + 0.02, pil); pbox(x - 0.18, 0, z1 - 0.02, x + 0.18, y0 + H, z1 + out, pil); }
  for (let z = z0; z <= z1 + 1e-3; z += (z1 - z0) / Math.max(2, Math.round((z1 - z0) / 3.2))) { pbox(x0 - out, 0, z - 0.18, x0 + 0.02, y0 + H, z + 0.18, pil); pbox(x1 - 0.02, 0, z - 0.18, x1 + out, y0 + H, z + 0.18, pil); }
  pbox(x0 - out * 0.5, 0, z0 - out * 0.5, x1 + out * 0.5, y0 + 0.55, z0 + 0.02, base); pbox(x0 - out * 0.5, 0, z1 - 0.02, x1 + out * 0.5, y0 + 0.55, z1 + out * 0.5, base);
  pbox(x0 - out * 0.5, 0, z0, x0 + 0.02, y0 + 0.55, z1, base); pbox(x1 - 0.02, 0, z0, x1 + out * 0.5, y0 + 0.55, z1, base);
  // faixa de acabamento e telhado (laje fina com beiral)
  box(x0 - 0.05, y0 + H, z0 - 0.05, x1 + 0.05, y0 + H + 0.25, z1 + 0.05, trim, false);
  box(x0 - 0.4, y0 + H + 0.25, z0 - 0.4, x1 + 0.4, y0 + H + 0.35, z1 + 0.4, roofC, false);
  // mureta interna (cobertura) e prateleiras
  const s = site, at = (o: number, t: number) => ({ x: s.x + s.nx * o - s.nz * t, z: s.z + s.nz * o + s.nx * t });
  const D = s.d ?? 9, W = s.w ?? 10;
  const sh = at(-D + 0.6, -W * 0.25); const along = Math.abs(s.nx) > 0.5; // prateleira no fundo
  if (along) box(sh.x - 0.3, 0, sh.z - 1.6, sh.x + 0.3, y0 + 2.0, sh.z + 1.6, 0x4a4f55); else box(sh.x - 1.6, 0, sh.z - 0.3, sh.x + 1.6, y0 + 2.0, sh.z + 0.3, 0x4a4f55);
  const geo = mergeGeometries(parts, false)!; parts.forEach((p) => p.dispose());
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true;
  const group = new THREE.Group(); group.add(mesh);
  // porta de aço (enrolar): some ao abrir
  const dr = doorRect!; const dmid = { x: (dr[0] + dr[2]) / 2, z: (dr[1] + dr[3]) / 2 };
  const dg = new THREE.BoxGeometry(Math.max(0.12, dr[2] - dr[0]), 2.4, Math.max(0.12, dr[3] - dr[1])); const door = new THREE.Mesh(dg, new THREE.MeshStandardMaterial({ color: 0x3b4a52, roughness: 0.5, metalness: 0.5 }));
  door.position.set(dmid.x, y0 + 1.2, dmid.z); door.castShadow = true; group.add(door);
  const doorBox = col.addRect(dr[0], dr[1], dr[2], dr[3], 0, y0 + 2.4, 'porta');
  // luminárias (emissivas, sem luz real)
  const lg = new THREE.BoxGeometry(1.2, 0.06, 0.25); const lamps = new THREE.InstancedMesh(lg, new THREE.MeshBasicMaterial({ color: 0xfff1c8 }), 2);
  const m = new THREE.Matrix4(); [at(-D * 0.33, 0), at(-D * 0.72, 0)].forEach((p, i) => { m.makeTranslation(p.x, y0 + H - 0.1, p.z); lamps.setMatrixAt(i, m); }); group.add(lamps);
  return { group, door, doorBox, doorRect: dr, open: false, inner: [x0 + T, z0 + T, x1 - T, z1 - T] };
}
/** Abre a porta (arrombamento/entrada): some a malha e a colisão. */
export function openGalpao(g: Galpao): void { if (g.open) return; g.open = true; g.door.visible = false; g.doorBox.minY = g.doorBox.maxY = -5; }
export function closeGalpao(g: Galpao): void { g.open = false; g.door.visible = true; g.doorBox.minY = 0; g.doorBox.maxY = SIDEWALK_H + 2.4; }
