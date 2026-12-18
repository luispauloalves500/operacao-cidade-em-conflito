/** Render das pessoas (pedestres, equipe, suspeitos, vítimas, PMs): 1 InstancedMesh com o modelo articulado + 1 InstancedMesh
 *  de billboards ao longe (LOD). Animação na GPU (vertex shader: pernas, braços, inclinação na corrida, respiração parada),
 *  cores por instância (pele, roupa, calça, cabelo, equipamento) e peças opcionais ligadas por bits por instância
 *  (cabelo curto/longo, boné, capacete, mochila, vestido, colete POLÍCIA, cinto com equipamento, brasão PM/UOE, bermuda,
 *  botas, manga curta, luvas, bandana). v0.7.4: modelo novo + atlas procedural (personTex.ts). Sem sombras projetadas. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Pose } from './tactical';
import { personAtlas, T } from './personTex';

/** Qualquer pessoa renderizável: pedestre (state/downYaw) ou ator tático (pose/hair). v0.7.4: look (bits LOOK) e gear (cor do equipamento). */
export interface PersonLike { id: number; active: boolean; x: number; y: number; z: number; yaw: number; speed: number; phase: number; height: number; skin: number; shirt: number; pants: number; state?: string; downYaw?: number; pose?: Pose; hair?: number; look?: number; gear?: number; build?: number; flinch?: number; recoil?: number; }
/** Pose → (braço base, perna esq, perna dir, balanço dos braços, abaixamento do corpo). Ângulo positivo = para frente. */
export const POSES: Record<Pose, [number, number, number, number, number]> = {
  walk: [0, 0, 0, 1, 0], aim: [1.45, 0, 0, 0, 0], crouchAim: [1.45, 0.6, -0.9, 0, 0.3], handsUp: [2.9, 0, 0, 0, 0],
  kneel: [2.9, -1.45, -1.45, 0, 0.72], kneelCuffed: [-0.42, -1.45, -1.45, 0, 0.72], sit: [2.5, 1.5, 1.5, 0, 0.58], down: [0, 0, 0, 0, 0],
};
/** bits das peças opcionais (índice do bit) */
export const LOOK = { hairShort: 0, hairLong: 1, cap: 2, helmet: 3, backpack: 4, skirt: 5, vest: 6, belt: 7, patchPM: 8, patchUOE: 9, shorts: 10, boots: 11, shortSleeve: 12, gloves: 13, bandana: 14, stripes: 15 } as const;
export const bits = (...k: (keyof typeof LOOK)[]) => k.reduce((s, n) => s | (1 << LOOK[n]), 0);
/** Uniformes: UOE (tático preto/cinza, capacete, luvas, botas, colete com POLÍCIA e brasão UOE) e PM (farda azul, boné, colete) */
export const OUTFIT = {
  uoe: { look: bits('helmet', 'vest', 'belt', 'patchUOE', 'boots', 'gloves'), shirt: 0x2b2f33, pants: 0x25292c, gear: 0x1c1f22, hair: 0x1a1a1a },
  pm: { look: bits('cap', 'vest', 'belt', 'patchPM', 'boots', 'hairShort'), shirt: 0x5d7fa8, pants: 0x2d3e5c, gear: 0x2a3446, hair: 0x1a1410 },
};
/** visual de civil derivado do id (determinístico): cabelo, boné, mochila, vestido, bermuda, manga curta, listras, porte */
export function civilianLook(id: number): { look: number; gear: number; build: number } {
  let h = (id * 2654435761) >>> 0; const r = () => { h = (h ^ (h << 13)) >>> 0; h = (h ^ (h >>> 17)) >>> 0; h = (h ^ (h << 5)) >>> 0; return (h % 1000) / 1000; };
  let look = 0; const hair = r();
  if (hair < 0.45) look |= 1 << LOOK.hairShort; else if (hair < 0.75) look |= 1 << LOOK.hairLong; else if (hair < 0.9) look |= (1 << LOOK.cap) | (1 << LOOK.hairShort);
  const dress = (look & (1 << LOOK.hairLong)) !== 0 && r() < 0.4; if (dress) look |= 1 << LOOK.skirt; else if (r() < 0.3) look |= 1 << LOOK.shorts;
  if (r() < 0.6) look |= 1 << LOOK.shortSleeve; if (r() < 0.18) look |= 1 << LOOK.backpack; if (r() < 0.25) look |= 1 << LOOK.stripes;
  if (r() < 0.24) look |= 1 << LOOK.backpack;
  const gear = [0xb33a3a, 0x2f5d8a, 0x3c6b3c, 0xd9a23a, 0x5a4a7a, 0x222222, 0xc8c2b6, 0x2a6f75, 0x8c4a2e, 0x4b5563][Math.floor(r() * 10)];
  return { look, gear, build: 0.9 + r() * 0.24 };
}

// parte: 0 = corpo/cabeça (fixo), 1 = perna esq, 2 = perna dir, 3 = braço esq, 4 = braço dir
// material: 0 pele, 1 camisa, 2 calça, 3 calçado, 4 cabelo, 5 equipamento (gear), 6 preto, 7 metal
// opt: 0 sempre; +n = só com o bit n−1 ligado; −n = só com o bit n−1 desligado
export function personGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, part: number, mat: number, tile: number, opt = 0) => {
    g.translate(x, y, z); const gg = g.index ? g.toNonIndexed() : g; const c = gg.attributes.position.count;
    const info: number[] = []; for (let i = 0; i < c; i++) info.push(part, mat, tile, opt);
    gg.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
    if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(c * 2).fill(0.5), 2));
    parts.push(gg);
  };
  const o = (k: keyof typeof LOOK) => LOOK[k] + 1;
  const cap = (r: number, l: number, seg = 7) => new THREE.CapsuleGeometry(r, l, 2, seg);
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const plane = (w: number, h: number, back = false) => { const p = new THREE.PlaneGeometry(w, h); if (!back) p.rotateY(Math.PI); return p; }; // frente = −z
  // tronco (achatado), quadril, pescoço
  { const g = cap(0.16, 0.34, 8); g.scale(1, 1, 0.72); add(g, 0, 1.2, 0, 0, 1, T.knit); }
  { const g = new THREE.CylinderGeometry(0.15, 0.155, 0.2, 8); g.scale(1, 1, 0.8); add(g, 0, 0.92, 0, 0, 2, T.denim); }
  add(new THREE.CylinderGeometry(0.05, 0.056, 0.1, 6), 0, 1.5, 0, 0, 0, T.skin);
  // cabeça + rosto (decalque) + orelhas + nariz
  { const g = new THREE.SphereGeometry(0.105, 10, 8); g.scale(0.95, 1.05, 1); add(g, 0, 1.62, 0, 0, 0, T.skin); }
  add(plane(0.13, 0.13), 0, 1.615, -0.097, 0, 0, T.face);
  for (const s of [-1, 1]) add(box(0.02, 0.045, 0.03), s * 0.1, 1.615, 0.005, 0, 0, T.skin);
  add(box(0.03, 0.035, 0.035), 0, 1.6, -0.108, 0, 0, T.skin);
  // cabelo curto / longo
  add(new THREE.SphereGeometry(0.112, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), 0, 1.638, 0.012, 0, 4, T.hair, o('hairShort'));
  add(new THREE.SphereGeometry(0.116, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 1.635, 0.014, 0, 4, T.hair, o('hairLong'));
  { const g = box(0.2, 0.3, 0.05); add(g, 0, 1.5, 0.085, 0, 4, T.hair, o('hairLong')); }
  // boné (copa + aba) e capacete balístico
  { const g = new THREE.SphereGeometry(0.118, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.45); add(g, 0, 1.655, 0.008, 0, 5, T.cap, o('cap')); add(box(0.17, 0.014, 0.1), 0, 1.668, -0.125, 0, 5, T.cap, o('cap')); }
  { const g = new THREE.SphereGeometry(0.132, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.56); g.scale(1, 0.95, 1.05); add(g, 0, 1.63, 0.01, 0, 6, T.cap, o('helmet')); add(box(0.2, 0.03, 0.05), 0, 1.66, -0.12, 0, 6, T.plain, o('helmet')); }
  // bandana (rosto coberto)
  { const g = new THREE.CylinderGeometry(0.108, 0.1, 0.08, 10, 1, true); add(g, 0, 1.565, -0.004, 0, 5, T.knit, o('bandana')); }
  // mochila
  add(box(0.28, 0.36, 0.13), 0, 1.2, 0.17, 0, 5, T.vest, o('backpack'));
  // vestido (saia em cone do quadril ao joelho)
  { const g = new THREE.CylinderGeometry(0.17, 0.27, 0.5, 9, 1, true); add(g, 0, 0.66, 0, 0, 1, T.knit, o('skirt')); }
  // colete: corpo + frente (POLÍCIA + bolsos) + costas (POLÍCIA)
  { const g = box(0.36, 0.42, 0.27); add(g, 0, 1.2, 0, 0, 5, T.vest, o('vest')); add(plane(0.34, 0.4), 0, 1.2, -0.137, 0, 5, T.vestFront, o('vest')); add(plane(0.34, 0.4, true), 0, 1.2, 0.137, 0, 5, T.vestBack, o('vest'));
    add(box(0.12, 0.1, 0.05), 0.09, 1.07, -0.16, 0, 6, T.vest, o('vest')); add(box(0.05, 0.12, 0.04), -0.12, 1.31, -0.155, 0, 6, T.plain, o('vest')); }
  // cinto com equipamento (anel + coldre + porta-algemas)
  { const g = new THREE.CylinderGeometry(0.165, 0.165, 0.06, 10, 1, true); add(g, 0, 0.99, 0, 0, 6, T.belt, o('belt')); add(box(0.06, 0.18, 0.11), 0.19, 0.9, 0.0, 0, 6, T.leather, o('belt')); add(box(0.08, 0.06, 0.05), -0.12, 0.98, 0.15, 0, 7, T.plain, o('belt')); }
  for (const s of [-1, 1]) {
    const leg = s < 0 ? 1 : 2, arm = s < 0 ? 3 : 4;
    // perna: coxa (calça) + canela (calça, ou pele com bermuda/vestido) + calçado (tênis, ou bota)
    add(cap(0.072, 0.3), s * 0.085, 0.69, 0, leg, 2, T.denim, -o('skirt'));
    add(cap(0.066, 0.3), s * 0.085, 0.69, 0, leg, 0, T.skin, o('skirt'));
    add(cap(0.06, 0.32), s * 0.085, 0.3, 0, leg, 2, T.denim, -o('shorts'));
    add(cap(0.056, 0.32), s * 0.085, 0.3, 0, leg, 0, T.skin, o('shorts'));
    add(box(0.1, 0.08, 0.25), s * 0.085, 0.04, -0.04, leg, 3, T.leather, -o('boots'));
    add(box(0.11, 0.2, 0.25), s * 0.085, 0.1, -0.035, leg, 6, T.leather, o('boots'));
    // braço: manga + antebraço (manga longa ou pele) + mão (pele ou luva) + brasão na manga
    add(cap(0.058, 0.26), s * 0.215, 1.28, 0, arm, 1, T.knit);
    add(cap(0.048, 0.2), s * 0.218, 1.0, -0.01, arm, 1, T.knit, -o('shortSleeve'));
    add(cap(0.044, 0.2), s * 0.218, 1.0, -0.01, arm, 0, T.skin, o('shortSleeve'));
    add(box(0.07, 0.1, 0.05), s * 0.22, 0.84, -0.015, arm, 0, T.skin, -o('gloves'));
    add(box(0.078, 0.11, 0.06), s * 0.22, 0.84, -0.015, arm, 6, T.glove, o('gloves'));
    { const p = new THREE.PlaneGeometry(0.08, 0.09); p.rotateY(s * Math.PI / 2); add(p, s * 0.276, 1.32, 0, arm, 7, s > 0 ? T.patchPM : T.patchPM, o('patchPM')); }
    { const p = new THREE.PlaneGeometry(0.08, 0.09); p.rotateY(s * Math.PI / 2); add(p, s * 0.276, 1.32, 0, arm, 7, T.patchUOE, o('patchUOE')); }
  }
  const g = mergeGeometries(parts)!; parts.forEach((p) => p.dispose()); g.setAttribute('aUv', g.attributes.uv.clone()); return g;
}

/** billboard (LOD distante): silhueta 64×128 com regiões codificadas (R camisa, G calça, B pele, preto calçado) */
function billboardTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const x = cv.getContext('2d')!;
  x.fillStyle = '#0000ff'; x.beginPath(); x.arc(32, 14, 9, 0, Math.PI * 2); x.fill(); x.fillRect(29, 22, 6, 5);
  x.fillStyle = '#ff0000'; x.fillRect(20, 27, 24, 34); x.fillRect(13, 28, 7, 30); x.fillRect(44, 28, 7, 30);
  x.fillStyle = '#0000ff'; x.fillRect(13, 58, 7, 6); x.fillRect(44, 58, 7, 6);
  x.fillStyle = '#00ff00'; x.fillRect(21, 61, 22, 10); x.fillRect(21, 71, 10, 50); x.fillRect(33, 71, 10, 50);
  x.fillStyle = '#000000'; x.fillRect(20, 120, 11, 7); x.fillRect(33, 120, 11, 7);
  const t = new THREE.CanvasTexture(cv); t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t;
}

export class PedView {
  readonly mesh: THREE.InstancedMesh; readonly far: THREE.InstancedMesh;
  private aAnim: THREE.InstancedBufferAttribute; private aSkin: THREE.InstancedBufferAttribute; private aShirt: THREE.InstancedBufferAttribute; private aPants: THREE.InstancedBufferAttribute; private aHair: THREE.InstancedBufferAttribute; private aPose: THREE.InstancedBufferAttribute; private aGear: THREE.InstancedBufferAttribute;
  private fShirt: THREE.InstancedBufferAttribute; private fPants: THREE.InstancedBufferAttribute; private fSkin: THREE.InstancedBufferAttribute;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private qd = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color(); private sph = new THREE.Sphere();
  private seen = new Map<number, number>(); private downProg = new Map<number, number>(); private uTime = { value: 0 };
  /** v0.7.4: distância do modelo completo → billboard */
  nearDist = 42; lastNear = 0; lastFar = 0; readonly triPerPerson: number;
  constructor(max: number) {
    const geo = personGeo(); this.triPerPerson = geo.attributes.position.count / 3;
    const atlas = personAtlas();
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    const uTime = this.uTime;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uAtlas = { value: atlas }; sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 aInfo; attribute vec4 aAnim; attribute vec3 aSkin; attribute vec3 aShirt; attribute vec3 aPants; attribute vec3 aHair; attribute vec4 aPose; attribute vec3 aGear; attribute vec2 aUv;
          uniform float uTime; varying vec2 vAtlasUv; varying vec3 vTint;
          #define aPart aInfo.x
          #define aMat aInfo.y
          #define aTile aInfo.z
          #define aOpt aInfo.w
          #define aLook aAnim.zw
          mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
          mat3 rotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.,s, 0.,1.,0., -s,0.,c); }
          float limbAngle(){ float sw = sin(aAnim.x) * aAnim.y; if (aPart < 0.5) return 0.; if (aPart < 1.5) return aPose.y + sw; if (aPart < 2.5) return aPose.z - sw; if (aPart < 3.5) return aPose.x - sw * 0.8 * aPose.w; return aPose.x + sw * 0.8 * aPose.w; }
          vec3 limbPivot(){ return aPart < 2.5 ? vec3(0., 0.88, 0.) : vec3(0., 1.42, 0.); }
          bool optOn(){ if (aOpt == 0.) return true; int b = int(aLook.x + 0.5); int k = int(abs(aOpt) + 0.5) - 1; bool on = ((b >> k) & 1) == 1; return aOpt > 0. ? on : !on; }`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          float la = limbAngle(); float run = clamp((aAnim.y - 0.35) * 0.48, 0., 0.24); float fl = aAnim.w; objectNormal = rotX(la) * objectNormal;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 pv = limbPivot(); transformed = rotX(la) * (transformed - pv) + pv;
          // v1.3.0: giro sutil do tronco no passo, salto vertical da corrida, recuo/flinch (aAnim.w) e respiração parada
          if (aPart < 0.5 && transformed.y > 0.95 && aAnim.y > 0.05) { float tw = sin(aAnim.x) * aAnim.y * 0.11; transformed = rotY(tw) * transformed; }
          if ((aPart > 2.5 || aPart < 0.5) && transformed.y > 0.92 && abs(fl) > 0.005) { vec3 fp = vec3(0., 0.95, 0.); transformed = rotX(fl * 0.35) * (transformed - fp) + fp; }
          if (aPart > 2.5 || aPart < 0.5) { if (aAnim.y < 0.01 && aPose.w > 0.5 && transformed.y > 0.95) transformed.y += sin(uTime * 1.7 + aAnim.x * 3.) * 0.008; }
          if (aAnim.y > 0.05) transformed.y += abs(sin(aAnim.x)) * aAnim.y * 0.042;
          transformed = rotX(-run) * transformed;
          if (!optOn()) transformed = vec3(0.);
          int tile = int(aTile + 0.5); if (aMat > 0.5 && aMat < 1.5 && tile == ${T.knit} && ((int(aLook.x + 0.5) >> ${LOOK.stripes}) & 1) == 1) tile = ${T.stripes};
          vec2 tuv = clamp(aUv, 0.0, 1.0) * 0.94 + 0.03; vAtlasUv = (vec2(float(tile % 4), float(3 - tile / 4)) + tuv) * 0.25;`)
        .replace('#include <color_vertex>', `
          vTint = (aMat < 0.5 ? aSkin : aMat < 1.5 ? aShirt : aMat < 2.5 ? aPants : aMat < 3.5 ? vec3(0.09, 0.075, 0.065) : aMat < 4.5 ? aHair : aMat < 5.5 ? aGear : aMat < 6.5 ? vec3(0.05, 0.052, 0.055) : vec3(0.75)).rgb;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uAtlas; varying vec2 vAtlasUv; varying vec3 vTint;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec4 at = texture2D(uAtlas, vAtlasUv); diffuseColor.rgb = at.a > 0.5 ? vTint * at.rgb * 1.08 : at.rgb;`);
    };
    mat.customProgramCacheKey = () => 'occ-person-v130';
    const mk = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n);
    this.aAnim = mk(4); this.aSkin = mk(3); this.aShirt = mk(3); this.aPants = mk(3); this.aHair = mk(3); this.aPose = mk(4); this.aGear = mk(3);
    for (let i = 0; i < max; i++) this.aPose.setW(i, 1);
    for (const a of [this.aAnim, this.aSkin, this.aShirt, this.aPants, this.aHair, this.aPose, this.aGear]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAnim', this.aAnim); geo.setAttribute('aSkin', this.aSkin); geo.setAttribute('aShirt', this.aShirt); geo.setAttribute('aPants', this.aPants); geo.setAttribute('aHair', this.aHair); geo.setAttribute('aPose', this.aPose); geo.setAttribute('aGear', this.aGear);
    this.mesh = new THREE.InstancedMesh(geo, mat, max); this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.count = 0; this.mesh.name = 'pessoas';
    // billboards
    const bg = new THREE.PlaneGeometry(1, 1); bg.translate(0, 0.5, 0);
    this.fShirt = mk(3); this.fPants = mk(3); this.fSkin = mk(3); bg.setAttribute('aShirt', this.fShirt); bg.setAttribute('aPants', this.fPants); bg.setAttribute('aSkin', this.fSkin);
    for (const a of [this.fShirt, this.fPants, this.fSkin]) a.setUsage(THREE.DynamicDrawUsage);
    const bm = new THREE.MeshStandardMaterial({ map: billboardTex(), alphaTest: 0.5, roughness: 0.9, side: THREE.DoubleSide });
    bm.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute vec3 aShirt; attribute vec3 aPants; attribute vec3 aSkin; varying vec3 vSh; varying vec3 vPa; varying vec3 vSk;`).replace('#include <begin_vertex>', `#include <begin_vertex>
        vSh = aShirt; vPa = aPants; vSk = aSkin;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vSh; varying vec3 vPa; varying vec3 vSk;`).replace('#include <map_fragment>', `vec4 bt = texture2D(map, vMapUv); diffuseColor.rgb = vSh * bt.r + vPa * bt.g + vSk * bt.b + vec3(0.06) * (1. - min(1., bt.r + bt.g + bt.b)); diffuseColor.a = bt.a;`);
    };
    bm.customProgramCacheKey = () => 'occ-person-bb';
    this.far = new THREE.InstancedMesh(bg, bm, max); this.far.frustumCulled = false; this.far.count = 0; this.far.name = 'pessoas (billboard)';
    this.far.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.add(this.far);
  }
  private static HAIR = [0x111111, 0x2a1b12, 0x3d2817, 0x6b4a2b, 0x8a8a8a, 0xc9b38a, 0x1a1410];
  update(peds: readonly PersonLike[], cam: THREE.Camera, frustum: THREE.Frustum, maxDist: number): number {
    let n = 0, f = 0; this.uTime.value = performance.now() / 1000;
    const nearD = Math.min(this.nearDist, maxDist);
    for (const p of peds) {
      if (!p.active) continue;
      this.p.set(p.x, p.y, p.z); const dist = this.p.distanceTo(cam.position); if (dist > maxDist) continue;
      this.sph.set(this.p.set(p.x, p.y + 0.9, p.z), 1.1); if (!frustum.intersectsSphere(this.sph)) continue;
      const down = p.state === 'down' || p.pose === 'down'; const pose = POSES[p.pose ?? 'walk'];
      const cl = p.look === undefined ? civilianLook(p.id) : null; const build = p.build ?? cl?.build ?? 1;
      if (dist > nearD && !down && pose[4] === 0) {
        // LOD: billboard virado para a câmera (cilíndrico)
        const sc = p.height; this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(cam.position.x - p.x, cam.position.z - p.z));
        this.s.set(0.62 * sc * build, 1.78 * sc, 1); this.p.set(p.x, p.y, p.z); this.m.compose(this.p, this.q, this.s); this.far.setMatrixAt(f, this.m);
        this.c.setHex(p.shirt); this.fShirt.setXYZ(f, this.c.r, this.c.g, this.c.b); this.c.setHex(p.pants); this.fPants.setXYZ(f, this.c.r, this.c.g, this.c.b); this.c.setHex(p.skin); this.fSkin.setXYZ(f, this.c.r, this.c.g, this.c.b);
        f++; continue;
      }
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw);
      const sc = p.height; this.s.set(sc * build, sc, sc * (0.5 + build * 0.5));
      let dp = this.downProg.get(p.id) ?? (down ? 1 : 0);
      if (down) { dp = Math.min(1, dp + 0.12); this.downProg.set(p.id, dp); const ease = dp * dp * (3 - 2 * dp); this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.downYaw ?? p.yaw); this.qd.setFromAxisAngle(new THREE.Vector3(1, 0, 0), (Math.PI / 2 - 0.05) * ease); this.q.multiply(this.qd); this.p.set(p.x, p.y + 0.12 * ease, p.z); }
      else { if (dp > 0) this.downProg.set(p.id, 0); this.p.set(p.x, p.y - pose[4] * sc, p.z); }
      const panic = !down && (p.state === 'flee' || p.state === 'dodge');
      const armBase = panic ? 1.05 : pose[0];
      this.aPose.setXYZW(n, armBase, pose[1], pose[2], pose[3]);
      this.m.compose(this.p, this.q, this.s); this.mesh.setMatrixAt(n, this.m);
      const moving = !down && p.speed > 0.2 && pose[4] === 0; const amp = moving ? Math.min(0.95, 0.36 + p.speed * 0.14) : 0;
      this.aAnim.setX(n, p.phase); this.aAnim.setY(n, amp); this.aAnim.setW(n, (p.flinch ?? 0) * 0.85 + (p.recoil ?? 0) * 0.4);
      // cores/peças por pessoa: só reescreve quando o slot muda de dono
      const key = p.id * 31 + (p.look ?? -1);
      if (this.seen.get(n) !== key) {
        this.seen.set(n, key);
        this.c.setHex(p.skin); this.aSkin.setXYZ(n, this.c.r, this.c.g, this.c.b);
        this.c.setHex(p.shirt); this.aShirt.setXYZ(n, this.c.r, this.c.g, this.c.b);
        this.c.setHex(p.pants); this.aPants.setXYZ(n, this.c.r, this.c.g, this.c.b);
        this.c.setHex(p.hair ?? PedView.HAIR[p.id % PedView.HAIR.length]); this.aHair.setXYZ(n, this.c.r, this.c.g, this.c.b);
        this.c.setHex(p.gear ?? cl?.gear ?? 0x333333); this.aGear.setXYZ(n, this.c.r, this.c.g, this.c.b);
        this.aAnim.setZ(n, p.look ?? cl!.look);
        this.aSkin.needsUpdate = this.aShirt.needsUpdate = this.aPants.needsUpdate = this.aHair.needsUpdate = this.aGear.needsUpdate = true;
      }
      n++;
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; this.aAnim.needsUpdate = true; this.aPose.needsUpdate = true;
    this.far.count = f; this.far.instanceMatrix.needsUpdate = true; this.fShirt.needsUpdate = this.fPants.needsUpdate = this.fSkin.needsUpdate = true;
    this.lastNear = n; this.lastFar = f;
    return n + f;
  }
}
