/** Render dos pedestres: 1 InstancedMesh, ciclo de caminhada na GPU (pernas/braços giram no vertex shader),
 *  cores por instância (pele, camisa, calça, cabelo). Sem sombras projetadas (blob simples). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Pose } from './tactical';

/** Qualquer pessoa renderizável: pedestre (state/downYaw) ou ator tático (pose/hair). */
export interface PersonLike { id: number; active: boolean; x: number; y: number; z: number; yaw: number; speed: number; phase: number; height: number; skin: number; shirt: number; pants: number; state?: string; downYaw?: number; pose?: Pose; hair?: number; }
/** Pose → (braço base, perna esq, perna dir, balanço dos braços, abaixamento do corpo). Ângulo positivo = para frente. */
export const POSES: Record<Pose, [number, number, number, number, number]> = {
  walk: [0, 0, 0, 1, 0], aim: [1.45, 0, 0, 0, 0], crouchAim: [1.45, 0.6, -0.9, 0, 0.3], handsUp: [2.9, 0, 0, 0, 0],
  kneel: [2.9, -1.45, -1.45, 0, 0.72], kneelCuffed: [-0.42, -1.45, -1.45, 0, 0.72], sit: [2.5, 1.5, 1.5, 0, 0.58], down: [0, 0, 0, 0, 0],
};

// parte: 0 = corpo/cabeça (fixo), 1 = perna esq, 2 = perna dir, 3 = braço esq, 4 = braço dir
// material: 0 pele, 1 camisa, 2 calça, 3 calçado, 4 cabelo
function personGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, part: number, mat: number) => {
    g.translate(x, y, z); const n = g.attributes.position.count; const gg = g.index ? g.toNonIndexed() : g; const c = gg.attributes.position.count; void n;
    gg.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(c).fill(part), 1));
    gg.setAttribute('aMat', new THREE.Float32BufferAttribute(new Array(c).fill(mat), 1));
    gg.setAttribute('color', new THREE.Float32BufferAttribute(new Array(c * 3).fill(1), 3));
    gg.deleteAttribute('uv'); parts.push(gg);
  };
  const cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 2, 7);
  add(cap(0.155, 0.36), 0, 1.2, 0, 0, 1); // tronco
  add(new THREE.CylinderGeometry(0.15, 0.16, 0.18, 8), 0, 0.92, 0, 0, 2); // quadril
  add(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 6), 0, 1.5, 0, 0, 0); // pescoço
  add(new THREE.SphereGeometry(0.105, 10, 8), 0, 1.62, 0.0, 0, 0); // cabeça
  add(new THREE.SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 1.635, 0.012, 0, 4); // cabelo
  add(new THREE.BoxGeometry(0.035, 0.03, 0.04), 0, 1.6, -0.1, 0, 0); // nariz
  for (const s of [-1, 1]) {
    const leg = s < 0 ? 1 : 2, arm = s < 0 ? 3 : 4;
    add(cap(0.068, 0.62), s * 0.085, 0.5, 0, leg, 2); // perna
    add(new THREE.BoxGeometry(0.1, 0.07, 0.24), s * 0.085, 0.035, -0.04, leg, 3); // calçado
    add(cap(0.055, 0.28), s * 0.21, 1.27, 0, arm, 1); // braço (manga)
    add(cap(0.045, 0.2), s * 0.215, 0.98, -0.01, arm, 0); // antebraço
  }
  const g = mergeGeometries(parts)!; parts.forEach((p) => p.dispose()); return g;
}

export class PedView {
  readonly mesh: THREE.InstancedMesh; private aAnim: THREE.InstancedBufferAttribute; private aSkin: THREE.InstancedBufferAttribute; private aShirt: THREE.InstancedBufferAttribute; private aPants: THREE.InstancedBufferAttribute; private aHair: THREE.InstancedBufferAttribute; private aPose: THREE.InstancedBufferAttribute;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private qd = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color(); private sph = new THREE.Sphere();
  private seen = new Map<number, number>();
  constructor(max: number) {
    const geo = personGeo();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float aPart; attribute float aMat; attribute vec2 aAnim; attribute vec3 aSkin; attribute vec3 aShirt; attribute vec3 aPants; attribute vec3 aHair; attribute vec4 aPose;
          mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
          float limbAngle(){ float sw = sin(aAnim.x) * aAnim.y; if (aPart < 0.5) return 0.; if (aPart < 1.5) return aPose.y + sw; if (aPart < 2.5) return aPose.z - sw; if (aPart < 3.5) return aPose.x - sw * 0.8 * aPose.w; return aPose.x + sw * 0.8 * aPose.w; }
          vec3 limbPivot(){ return aPart < 2.5 ? vec3(0., 0.88, 0.) : vec3(0., 1.42, 0.); }`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          float la = limbAngle(); objectNormal = rotX(la) * objectNormal;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 pv = limbPivot(); transformed = rotX(la) * (transformed - pv) + pv;`)
        .replace('#include <color_vertex>', `#if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
          vColor = vec4(aMat < 0.5 ? aSkin : aMat < 1.5 ? aShirt : aMat < 2.5 ? aPants : aMat < 3.5 ? vec3(0.08) : aHair, 1.0);
          #endif`);
    };
    const max3 = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n);
    this.aAnim = max3(2); this.aSkin = max3(3); this.aShirt = max3(3); this.aPants = max3(3); this.aHair = max3(3); this.aPose = max3(4);
    for (let i = 0; i < max; i++) this.aPose.setW(i, 1);
    for (const a of [this.aAnim, this.aSkin, this.aShirt, this.aPants, this.aHair, this.aPose]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAnim', this.aAnim); geo.setAttribute('aSkin', this.aSkin); geo.setAttribute('aShirt', this.aShirt); geo.setAttribute('aPants', this.aPants); geo.setAttribute('aHair', this.aHair); geo.setAttribute('aPose', this.aPose);
    this.mesh = new THREE.InstancedMesh(geo, mat, max); this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.count = 0;
  }
  private static HAIR = [0x111111, 0x2a1b12, 0x3d2817, 0x6b4a2b, 0x8a8a8a, 0xc9b38a, 0x1a1410];
  update(peds: readonly PersonLike[], cam: THREE.Camera, frustum: THREE.Frustum, maxDist: number): number {
    let n = 0;
    for (const p of peds) {
      if (!p.active) continue;
      this.p.set(p.x, p.y, p.z); if (this.p.distanceTo(cam.position) > maxDist) continue;
      this.sph.set(this.p.set(p.x, p.y + 0.9, p.z), 1.1); if (!frustum.intersectsSphere(this.sph)) continue;
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw);
      const sc = p.height; this.s.set(sc, sc, sc);
      const down = p.state === 'down' || p.pose === 'down'; const pose = POSES[p.pose ?? 'walk'];
      if (down) { this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.downYaw ?? p.yaw); this.qd.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2 - 0.05); this.q.multiply(this.qd); this.p.set(p.x, p.y + 0.12, p.z); }
      else this.p.set(p.x, p.y - pose[4] * sc, p.z);
      this.aPose.setXYZW(n, pose[0], pose[1], pose[2], pose[3]);
      this.m.compose(this.p, this.q, this.s); this.mesh.setMatrixAt(n, this.m);
      const moving = !down && p.speed > 0.2 && pose[4] === 0; const amp = moving ? Math.min(0.75, 0.32 + p.speed * 0.12) : 0;
      this.aAnim.setXY(n, p.phase, amp);
      // cores por pessoa: só reescreve quando o slot muda de dono
      if (this.seen.get(n) !== p.id) {
        this.seen.set(n, p.id);
        this.c.setHex(p.skin); this.aSkin.setXYZ(n, this.c.r, this.c.g, this.c.b);
        this.c.setHex(p.shirt); this.aShirt.setXYZ(n, this.c.r, this.c.g, this.c.b);
        this.c.setHex(p.pants); this.aPants.setXYZ(n, this.c.r, this.c.g, this.c.b);
        this.c.setHex(p.hair ?? PedView.HAIR[p.id % PedView.HAIR.length]); this.aHair.setXYZ(n, this.c.r, this.c.g, this.c.b);
        this.aSkin.needsUpdate = this.aShirt.needsUpdate = this.aPants.needsUpdate = this.aHair.needsUpdate = true;
      }
      n++;
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; this.aAnim.needsUpdate = true; this.aPose.needsUpdate = true;
    return n;
  }
}
