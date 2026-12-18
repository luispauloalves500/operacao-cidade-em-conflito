/** Visual da viatura (pintura, faixas, giroflex, interior), do trânsito (instanciado) e dos semáforos.
 *  Sombras de veículos são "blob" (textura radial) para não invalidar o cache do mapa de sombras. */
import * as THREE from 'three';
import { carGeo } from '../world/props';
import { headlightGeo, headlightMaterial } from '../world/nightLights';
import type { Vehicle } from './vehicle';
import type { Agent } from '../ai/traffic';
import { lightFor } from '../ai/traffic';
import { type RoadNet, type Axis, roadDirs } from '../world/roadnet';
import type { CollisionWorld } from '../world/collision';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { carModel, farCarGeo, carTypeFor, CAR_TYPES, type CarType } from './carModels';

export function blobTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 4, 32, 32, 31); gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function textTexture(text: string, w: number, h: number, bg: string | null, fg: string, font: string): THREE.Texture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };

export class ViaturaView {
  readonly group = new THREE.Group(); readonly body = new THREE.Group(); readonly interior = new THREE.Group();
  private wheel: THREE.Mesh; private lightL: THREE.MeshBasicMaterial; private lightR: THREE.MeshBasicMaterial;
  private glowL: THREE.Sprite; private glowR: THREE.Sprite; private glowMat: THREE.SpriteMaterial[] = [];
  readonly beams: THREE.Mesh; private brake: THREE.MeshBasicMaterial; readonly mats: THREE.Material[] = []; readonly geos: THREE.BufferGeometry[] = [];
  constructor(flashTex: THREE.Texture, blob: THREE.Texture) {
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.3, envMapIntensity: 1.3 });
    const g = carGeo(); this.geos.push(g);
    const shell = new THREE.Mesh(g, paint); shell.castShadow = false; shell.receiveShadow = true; this.body.add(shell);
    // pintura da UOE: faixas petróleo + âmbar nas portas, capô escuro, para-choque de impulsão
    const livery = new THREE.MeshStandardMaterial({ color: 0x123a44, roughness: 0.4, metalness: 0.2 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xd99a1e, roughness: 0.45, metalness: 0.1 });
    const black = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.3 });
    const lg = mergeGeometries([box(1.745, 0.2, 3.3, 0, 0.66, 0.05)]); const ag = mergeGeometries([box(1.75, 0.05, 3.3, 0, 0.53, 0.05)]);
    const bg = mergeGeometries([box(1.5, 0.14, 0.14, 0, 0.45, -2.1), box(0.1, 0.36, 0.1, 0.55, 0.6, -2.12), box(0.1, 0.36, 0.1, -0.55, 0.6, -2.12), box(1.2, 0.08, 0.12, 0, 0.78, -2.12)]);
    this.geos.push(lg, ag, bg);
    this.body.add(new THREE.Mesh(lg, livery), new THREE.Mesh(ag, amber), new THREE.Mesh(bg, black));
    // letreiros "UOE" (portas) e "POLÍCIA" (capô) — fictícios
    const doorTex = textTexture('UOE', 256, 96, null, '#ffffff', 'bold 72px sans-serif');
    const hoodTex = textTexture('POLÍCIA', 512, 96, null, '#123a44', 'bold 64px sans-serif');
    const dm = new THREE.MeshBasicMaterial({ map: doorTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const hm = new THREE.MeshStandardMaterial({ map: hoodTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 0.4 });
    this.mats.push(paint, livery, amber, black, dm, hm);
    const dg = new THREE.PlaneGeometry(0.9, 0.34); this.geos.push(dg);
    for (const s of [-1, 1]) { const d = new THREE.Mesh(dg, dm); d.position.set(s * 0.877, 0.66, 0.2); d.rotation.y = s * Math.PI / 2; this.body.add(d); }
    const hg = new THREE.PlaneGeometry(1.1, 0.22); this.geos.push(hg); const h = new THREE.Mesh(hg, hm); h.rotation.x = -Math.PI / 2; h.position.set(0, 1.015, -1.4); this.body.add(h);
    // giroflex: base + duas cúpulas (vermelho/azul) + brilhos aditivos
    const baseG = box(1.2, 0.07, 0.3, 0, 1.565, 0.0); this.geos.push(baseG); this.body.add(new THREE.Mesh(baseG, black));
    this.lightL = new THREE.MeshBasicMaterial({ color: 0x400808 }); this.lightR = new THREE.MeshBasicMaterial({ color: 0x081040 }); this.mats.push(this.lightL, this.lightR);
    const domeG = new THREE.CapsuleGeometry(0.1, 0.36, 2, 8); domeG.rotateZ(Math.PI / 2); this.geos.push(domeG);
    const dl = new THREE.Mesh(domeG, this.lightL); dl.position.set(-0.3, 1.65, 0); const dr = new THREE.Mesh(domeG, this.lightR); dr.position.set(0.3, 1.65, 0); this.body.add(dl, dr);
    const mk = (c: number) => { const m = new THREE.SpriteMaterial({ map: flashTex, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }); this.glowMat.push(m); this.mats.push(m); const s = new THREE.Sprite(m); s.scale.setScalar(1.6); return s; };
    this.glowL = mk(0xff2a1a); this.glowL.position.set(-0.35, 1.68, 0); this.glowR = mk(0x2a5bff); this.glowR.position.set(0.35, 1.68, 0); this.body.add(this.glowL, this.glowR);
    this.brake = new THREE.MeshBasicMaterial({ color: 0x3a0505 }); this.mats.push(this.brake);
    const brG = mergeGeometries([box(0.32, 0.11, 0.03, 0.6, 0.78, 2.03), box(0.32, 0.11, 0.03, -0.6, 0.78, 2.03)]); this.geos.push(brG); this.body.add(new THREE.Mesh(brG, this.brake));
    { const hg = headlightGeo(), hm = headlightMaterial(); this.geos.push(hg); this.mats.push(hm); this.beams = new THREE.Mesh(hg, hm); this.beams.visible = false; this.beams.renderOrder = 1; this.body.add(this.beams); }
    // interior (só na câmera de cabine): painel, volante, colunas, teto, portas
    const dash = new THREE.MeshStandardMaterial({ color: 0x1e2124, roughness: 0.85 }); const trim = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.9 }); this.mats.push(dash, trim);
    const dashG = mergeGeometries([box(1.5, 0.22, 0.45, 0, 0.92, -0.72), box(0.5, 0.1, 0.18, -0.38, 1.06, -0.62), box(0.36, 0.3, 0.5, 0, 0.72, -0.25)]);
    const pillarG = mergeGeometries([(() => { const p = box(0.05, 0.62, 0.06, 0, 0, 0); p.rotateX(-0.62); p.translate(0.72, 1.25, -0.66); return p; })(), (() => { const p = box(0.05, 0.62, 0.06, 0, 0, 0); p.rotateX(-0.62); p.translate(-0.72, 1.25, -0.66); return p; })(),
      box(1.36, 0.03, 1.5, 0, 1.47, 0.15), box(0.04, 0.42, 1.6, 0.82, 0.74, 0.25), box(0.04, 0.42, 1.6, -0.82, 0.74, 0.25), box(0.08, 0.5, 0.08, 0.72, 1.2, 0.35), box(0.08, 0.5, 0.08, -0.72, 1.2, 0.35)]);
    this.geos.push(dashG, pillarG); this.interior.add(new THREE.Mesh(dashG, dash), new THREE.Mesh(pillarG, trim));
    const wg = new THREE.TorusGeometry(0.18, 0.022, 6, 20); this.geos.push(wg); this.wheel = new THREE.Mesh(wg, dash); this.wheel.position.set(-0.38, 1.05, -0.5); this.wheel.rotation.x = -0.45;
    const spoke = box(0.34, 0.03, 0.02, 0, 0, 0); this.geos.push(spoke); this.wheel.add(new THREE.Mesh(spoke, dash)); this.interior.add(this.wheel);
    // velocímetro (canvas) no painel
    this.interior.visible = false; this.body.add(this.interior);
    // sombra "blob"
    const bm = new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0.85 }); this.mats.push(bm);
    const bgeo = new THREE.PlaneGeometry(2.4, 4.9); bgeo.rotateX(-Math.PI / 2); this.geos.push(bgeo);
    const bl = new THREE.Mesh(bgeo, bm); bl.position.y = 0.03; bl.renderOrder = -1; this.group.add(bl);
    this.group.add(this.body);
  }
  update(v: Vehicle, siren: boolean, time: number, cockpit: boolean, braking: boolean): void {
    this.group.position.set(v.x, v.y, v.z); this.group.rotation.set(0, v.yaw, 0);
    this.body.rotation.set(v.pitch + v.slope, 0, v.roll);
    this.wheel.rotation.z = -v.steer * 2.4;
    this.interior.visible = cockpit;
    // padrão de giroflex: alternado duplo (vermelho 2x, azul 2x)
    const ph = (time * 3.2) % 1; const a = siren && (ph < 0.12 || (ph > 0.2 && ph < 0.32)), b = siren && ((ph > 0.5 && ph < 0.62) || (ph > 0.7 && ph < 0.82));
    this.lightL.color.setHex(a ? 0xff3020 : 0x400808); this.lightR.color.setHex(b ? 0x3060ff : 0x081040);
    this.glowMat[0].opacity = a ? (cockpit ? 0.06 : 0.95) : 0; this.glowMat[1].opacity = b ? (cockpit ? 0.06 : 0.95) : 0;
    this.brake.color.setHex(braking ? 0xff2a1a : 0x3a0505);
  }
  dispose(): void { this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose()); }
}

/** Carros do trânsito (v0.7.4): 1 InstancedMesh por tipo de carroceria (hatch, sedã, picape, van, caminhão baú, moto) +
 *  1 de LOD distante (caixa simples) + sombras blob + fachos dos faróis. Material único com shader por vértice (aKind):
 *  pintura pela cor da instância, vidro escuro reflexivo, pneu com banda de rodagem, aro cromado, faróis/lanternas/luz de freio
 *  e setas acesos por instância (aState). Recorte por distância/frustum. */
export class TrafficView {
  readonly group = new THREE.Group(); readonly meshes: Record<CarType, THREE.InstancedMesh>; readonly far: THREE.InstancedMesh; readonly blobs: THREE.InstancedMesh; readonly lights: THREE.InstancedMesh;
  /** compat: malha do tipo mais comum (código antigo) */ get mesh(): THREE.InstancedMesh { return this.meshes.hatch; }
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private qp = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private c = new THREE.Color(); private sph = new THREE.Sphere(); private axisX = new THREE.Vector3(1, 0, 0);
  private states: Record<CarType, THREE.InstancedBufferAttribute>; private fxAttrs: Record<CarType, THREE.InstancedBufferAttribute>; private farFx!: THREE.InstancedBufferAttribute; private prevSpeed = new Map<Agent, number>(); private brakeT = new Map<Agent, number>(); private wheelPhase = new Map<Agent, number>(); private pitchSmooth = new Map<Agent, number>();
  private uTime = { value: 0 }; private night = false; readonly material: THREE.MeshStandardMaterial;
  /** distância do modelo completo → caixa simples */ nearDist = 65; lastCounts: Record<string, number> = {};
  constructor(_carMat: THREE.Material, blob: THREE.Texture, max: number) {
    const mat = this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.35, envMapIntensity: 1.2 });
    const uTime = this.uTime;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute float aKind; attribute vec2 aUv; attribute vec4 aState; attribute vec3 aFx; varying float vKind; varying vec2 vCarUv; varying vec4 vState; varying vec3 vFx;`)
        .replace('#include <color_vertex>', `vColor = vec4(color, 1.0);
        #ifdef USE_INSTANCING_COLOR
        if (aKind < 0.5) vColor.rgb *= instanceColor.rgb;
        #endif
        vKind = aKind; vCarUv = aUv; vState = aState; vFx = aFx;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform float uTime; varying float vKind; varying vec2 vCarUv; varying vec4 vState; varying vec3 vFx;
        bool isK(float k){ return abs(vKind - k) < 0.5; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        if (isK(2.)) { float t = step(0.5, fract(vCarUv.x * 16. + vFx.x)); diffuseColor.rgb *= mix(0.52, 1.0, t); }
        if (isK(3.)) { float sp = step(0.55, fract((vCarUv.x + vCarUv.y) * 5. + vFx.x * 0.5)); diffuseColor.rgb *= mix(0.84, 1.08, sp); }
        if (isK(0.)) { float fl = fract(sin(dot(floor(vCarUv * 90.), vec2(12.9898, 78.233))) * 43758.5453); diffuseColor.rgb *= 0.96 + fl * 0.06; }
        if (vFx.z > 0.5) { float soot = 0.08 + 0.08 * fract(sin(dot(floor(vCarUv * 24.), vec2(12.9898, 78.233))) * 43758.5453); diffuseColor.rgb = mix(diffuseColor.rgb * 0.14, vec3(soot), 0.72); }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (vFx.z > 0.5) roughnessFactor = 0.95; else if (isK(1.)) roughnessFactor = 0.04; else if (isK(2.) || isK(8.) || isK(9.)) roughnessFactor = 0.9; else if (isK(3.)) roughnessFactor = 0.14; else if (isK(0.)) roughnessFactor = 0.24;`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        if (vFx.z > 0.5) metalnessFactor = 0.08; else if (isK(1.)) metalnessFactor = 0.65; else if (isK(3.)) metalnessFactor = 0.92; else if (isK(2.) || isK(8.) || isK(9.)) metalnessFactor = 0.0;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float blink = step(0.5, fract(uTime * 1.5));
        if (vFx.z < 0.5) {
          if (isK(4.)) totalEmissiveRadiance += vec3(1.0, 0.96, 0.84) * (0.25 + 2.5 * vState.x);
          else if (isK(5.)) totalEmissiveRadiance += vec3(1.0, 0.07, 0.03) * (vState.x * 0.85 + vState.y * 2.8);
          else if (isK(6.)) totalEmissiveRadiance += vec3(1.0, 0.58, 0.08) * 2.8 * vState.z * blink;
          else if (isK(7.)) totalEmissiveRadiance += vec3(1.0, 0.58, 0.08) * 2.8 * vState.w * blink;
        }
        if (vFx.y > 0.05) { float flk = 0.65 + 0.35 * sin(uTime * 22.0 + vCarUv.x * 9.0); totalEmissiveRadiance += vec3(1.0, 0.28, 0.04) * vFx.y * flk * 0.95; }`);
    };
    mat.customProgramCacheKey = () => 'occ-car-v130';
    const mk = (geo: THREE.BufferGeometry, n: number, name: string) => {
      geo.setAttribute('aUv', geo.attributes.uv.clone()); const st = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); st.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aState', st);
      const fx = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); fx.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aFx', fx);
      const im = new THREE.InstancedMesh(geo, mat, n); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.receiveShadow = true; im.count = 0; im.name = name;
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); return { im, st, fx };
    };
    const ms = {} as Record<CarType, THREE.InstancedMesh>, ss = {} as Record<CarType, THREE.InstancedBufferAttribute>, fxs = {} as Record<CarType, THREE.InstancedBufferAttribute>;
    for (const t of CAR_TYPES) { const { im, st, fx } = mk(carModel(t), max, 'carros ' + t); ms[t] = im; ss[t] = st; fxs[t] = fx; this.group.add(im); }
    this.meshes = ms; this.states = ss; this.fxAttrs = fxs;
    const f = mk(farCarGeo(), max, 'carros (LOD)'); this.far = f.im; this.farState = f.st; this.farFx = f.fx; this.group.add(this.far);
    const bg = new THREE.PlaneGeometry(2.3, 4.7); bg.rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(bg, new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0.8 }), max); this.blobs.frustumCulled = false; this.blobs.renderOrder = -1;
    this.lights = new THREE.InstancedMesh(headlightGeo(), headlightMaterial(), max); this.lights.frustumCulled = false; this.lights.visible = false; this.lights.renderOrder = 1; this.lights.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.blobs, this.lights);
  }
  private farState: THREE.InstancedBufferAttribute;
  setHeadlights(on: boolean): void { this.lights.visible = on; this.night = on; }
  update(agents: Agent[], cam: THREE.Camera, frustum: THREE.Frustum, maxDist: number): number {
    let n = 0, nf = 0; const cnt: Record<string, number> = {}; for (const t of CAR_TYPES) cnt[t] = 0; this.uTime.value = performance.now() / 1000;
    const head = this.night ? 1 : 0;
    for (const a of agents) {
      if (!a.active) continue;
      // luz de freio: desacelerando (com pequena retenção para não piscar)
      const pv = this.prevSpeed.get(a) ?? a.speed; const dv = a.speed - pv; let bt = (this.brakeT.get(a) ?? 0) - 1 / 60; if (dv < -0.015 || (a.speed < 0.3 && a.state === 'drive' && !a.wreck)) bt = 0.5; this.brakeT.set(a, bt); this.prevSpeed.set(a, a.speed);
      const wp = ((this.wheelPhase.get(a) ?? 0) + a.speed * 0.045) % 100; this.wheelPhase.set(a, wp);
      const tgtPitch = a.wreck ? 0 : Math.max(-0.045, Math.min(0.055, dv * 0.28)); const ps = (this.pitchSmooth.get(a) ?? 0) + (tgtPitch - (this.pitchSmooth.get(a) ?? 0)) * 0.22; this.pitchSmooth.set(a, ps);
      this.p.set(a.x, 0, a.z); const d = this.p.distanceTo(cam.position); if (d > maxDist) continue;
      this.sph.set(this.p.set(a.x, 0.8, a.z), 3); if (!frustum.intersectsSphere(this.sph)) continue;
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, a.visYaw);
      if (Math.abs(ps) > 0.001) { this.qp.setFromAxisAngle(this.axisX, ps); this.q.multiply(this.qp); }
      this.p.set(a.x, 0, a.z);
      this.m.compose(this.p, this.q, this.s); this.c.setHex(a.wreck ? 0x161618 : a.color);
      const t = carTypeFor(a.body ?? a.id); const brake = bt > 0 && !a.wreck ? 1 : 0, sl = !a.wreck && a.signal === -1 ? 1 : 0, sr = !a.wreck && a.signal === 1 ? 1 : 0;
      const burn = a.burning ? 1 : 0, wrk = a.wreck ? 1 : 0;
      if (d > this.nearDist && t !== 'moto') { this.far.setMatrixAt(nf, this.m); this.far.setColorAt(nf, this.c); this.farState.setXYZW(nf, wrk ? 0 : head, brake, 0, 0); this.farFx.setXYZ(nf, wp, burn, wrk); nf++; }
      else { const im = this.meshes[t], k = cnt[t]++; im.setMatrixAt(k, this.m); im.setColorAt(k, this.c); this.states[t].setXYZW(k, wrk ? 0 : head, brake, sl, sr); this.fxAttrs[t].setXYZ(k, wp, burn, wrk); }
      if (t !== 'moto') { this.p.y = 0.025; this.m.compose(this.p, this.q, this.s); this.blobs.setMatrixAt(n, this.m); this.p.y = 0; this.m.compose(this.p, this.q, this.s); this.lights.setMatrixAt(n, this.m); n++; }
    }
    for (const t of CAR_TYPES) { const im = this.meshes[t]; im.count = cnt[t]; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; this.states[t].needsUpdate = true; this.fxAttrs[t].needsUpdate = true; }
    this.far.count = nf; this.far.instanceMatrix.needsUpdate = true; if (this.far.instanceColor) this.far.instanceColor.needsUpdate = true; this.farState.needsUpdate = true; this.farFx.needsUpdate = true;
    this.blobs.count = this.lights.count = n; this.blobs.instanceMatrix.needsUpdate = true; this.lights.instanceMatrix.needsUpdate = true;
    this.lastCounts = { ...cnt, far: nf };
    return Object.values(cnt).reduce((x, y) => x + y, 0) + nf;
  }
}

/** Semáforos: um por aproximação (2 por cruzamento, ruas de mão única), postes e lâmpadas instanciados. */
export class SignalView {
  readonly group = new THREE.Group(); private lamps: THREE.InstancedMesh; private heads: { axis: Axis }[] = []; private last = '';
  constructor(net: RoadNet, col: CollisionWorld) {
    const poleG = mergeGeometries([box(0.12, 3.2, 0.12, 0, 1.6, 0), box(0.12, 0.12, 1.6, 0, 3.1, -0.8), box(0.3, 0.95, 0.34, 0, 2.7, -1.5), box(0.04, 1.1, 0.5, 0.17, 2.7, -1.5)]);
    const lampG = new THREE.CircleGeometry(0.1, 12);
    const spots: { x: number; z: number; yaw: number; axis: Axis }[] = [];
    // v0.7.3: avenidas de mão dupla têm um semáforo por sentido
    for (const r of net.v) for (const h of net.h) for (const dir of roadDirs(r)) {
      const yaw = dir > 0 ? Math.PI : 0; const rx = Math.cos(yaw); // poste à direita do motorista, antes do cruzamento
      spots.push({ x: r.c + rx * (r.half + 0.7), z: h.c - dir * (h.half + 1.2), yaw, axis: 'v' });
    }
    for (const h of net.h) for (const r of net.v) for (const dir of roadDirs(h)) {
      const yaw = dir > 0 ? -Math.PI / 2 : Math.PI / 2; const rz = -Math.sin(yaw);
      spots.push({ x: r.c - dir * (r.half + 1.2), z: h.c + rz * (h.half + 0.7), yaw, axis: 'h' });
    }
    const poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.6, metalness: 0.5 }), spots.length);
    poles.castShadow = true; poles.receiveShadow = true;
    this.lamps = new THREE.InstancedMesh(lampG, new THREE.MeshBasicMaterial({ toneMapped: false }), spots.length * 3);
    this.lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 9), 3);
    const o = new THREE.Object3D();
    spots.forEach((s, i) => {
      // braço aponta para o meio da via: o poste fica à direita, o braço vai para a esquerda (−X local após girar)
      o.position.set(s.x, 0, s.z); o.rotation.set(0, s.yaw + Math.PI / 2, 0); o.updateMatrix(); poles.setMatrixAt(i, o.matrix);
      for (let k = 0; k < 3; k++) { // lâmpadas viradas para quem se aproxima (−X local)
        const w = new THREE.Matrix4().multiplyMatrices(o.matrix, new THREE.Matrix4().compose(new THREE.Vector3(-0.175, 3.0 - k * 0.3, -1.5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1)));
        this.lamps.setMatrixAt(i * 3 + k, w);
      }
      this.heads.push({ axis: s.axis });
      col.addRect(s.x - 0.1, s.z - 0.1, s.x + 0.1, s.z + 0.1, 0, 3.2, 'poste');
    });
    this.group.add(poles, this.lamps);
  }
  update(time: number): void {
    const v = lightFor('v', time), h = lightFor('h', time); const key = v + h; if (key === this.last) return; this.last = key;
    const c = new THREE.Color(); const on = { red: 0xff2a1a, yellow: 0xffb21a, green: 0x2aff6a } as const; const off = [0x2a0806, 0x2a1e06, 0x06200e];
    this.heads.forEach((hd, i) => { const st = hd.axis === 'v' ? v : h; (['red', 'yellow', 'green'] as const).forEach((k, j) => this.lamps.setColorAt(i * 3 + j, c.setHex(st === k ? on[k] : off[j]))); });
    if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
  }
}
