/** Efeitos de impacto com pool fixo (zero alocação em combate): furos (decals instanciados), faíscas/poeira (Points), traçantes. */
import * as THREE from 'three';

import { FX_BUDGET } from './gunplay';
const MAX_DECALS = 128, MAX_PARTS = 256, MAX_TRACERS = FX_BUDGET.tracers, MAX_FLASH = FX_BUDGET.flashes;
export class Effects {
  readonly group = new THREE.Group();
  private decals: THREE.InstancedMesh; private decalI = 0;
  private parts: THREE.Points; private pPos: Float32Array; private pCol: Float32Array; private pVel: Float32Array; private pLife: Float32Array; private pI = 0;
  /** CP09: traçantes num único LineSegments (1 draw call) e clarões de cano num único Points (1 draw call) */
  private trLines: THREE.LineSegments; private trPos: Float32Array; private trCol: Float32Array; private trT = new Float32Array(MAX_TRACERS); private trI = 0; private trTint = new Float32Array(MAX_TRACERS * 3);
  private flPts: THREE.Points; private flPos: Float32Array; private flCol: Float32Array; private flT = new Float32Array(MAX_FLASH); private flI = 0;
  tracersFired = 0; flashesFired = 0;
  private _m = new THREE.Matrix4(); private _q = new THREE.Quaternion(); private _v = new THREE.Vector3(); private _n = new THREE.Vector3();
  readonly light: THREE.PointLight; private lightT = 0;
  private disposables: { dispose(): void }[] = [];
  constructor(holeTex: THREE.Texture) {
    const dg = new THREE.PlaneGeometry(0.12, 0.12);
    const dm = new THREE.MeshStandardMaterial({ map: holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, roughness: 1 });
    this.decals = new THREE.InstancedMesh(dg, dm, MAX_DECALS); this.decals.count = 0; this.decals.frustumCulled = false;
    this.group.add(this.decals);
    const pg = new THREE.BufferGeometry();
    this.pPos = new Float32Array(MAX_PARTS * 3).fill(-999); this.pCol = new Float32Array(MAX_PARTS * 3); this.pVel = new Float32Array(MAX_PARTS * 3); this.pLife = new Float32Array(MAX_PARTS);
    pg.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3).setUsage(THREE.DynamicDrawUsage));
    const pm = new THREE.PointsMaterial({ size: 0.06, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
    this.parts = new THREE.Points(pg, pm); this.parts.frustumCulled = false; this.group.add(this.parts);
    { const g = new THREE.BufferGeometry(); this.trPos = new Float32Array(MAX_TRACERS * 6).fill(-999); this.trCol = new Float32Array(MAX_TRACERS * 6);
      g.setAttribute('position', new THREE.BufferAttribute(this.trPos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.trCol, 3).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
      this.trLines = new THREE.LineSegments(g, m); this.trLines.frustumCulled = false; this.trLines.name = 'tracers'; this.group.add(this.trLines); this.disposables.push(g, m); }
    { const g = new THREE.BufferGeometry(); this.flPos = new Float32Array(MAX_FLASH * 3).fill(-999); this.flCol = new Float32Array(MAX_FLASH * 3);
      g.setAttribute('position', new THREE.BufferAttribute(this.flPos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.flCol, 3).setUsage(THREE.DynamicDrawUsage));
      const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!; const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,220,140,0.9)'); gr.addColorStop(1, 'rgba(255,140,40,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c); const m = new THREE.PointsMaterial({ size: 0.7, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      this.flPts = new THREE.Points(g, m); this.flPts.frustumCulled = false; this.flPts.name = 'muzzleFlashes'; this.group.add(this.flPts); this.disposables.push(g, m, tex); }
    this.light = new THREE.PointLight(0xffc27a, 0, 9, 2); this.group.add(this.light);
    this.disposables.push(dg, dm, pg, pm);
  }
  get decalCount(): number { return this.decals.count; }
  impact(p: THREE.Vector3, n: THREE.Vector3, metal: boolean): void {
    this._n.copy(n);
    this._q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this._n);
    const s = 0.7 + Math.random() * 0.6;
    this._m.compose(this._v.copy(p).addScaledVector(this._n, 0.004), this._q, new THREE.Vector3(s, s, s));
    this.decals.setMatrixAt(this.decalI, this._m); this.decalI = (this.decalI + 1) % MAX_DECALS;
    this.decals.count = Math.min(MAX_DECALS, this.decals.count + 1); this.decals.instanceMatrix.needsUpdate = true;
    const count = metal ? 14 : 9;
    for (let k = 0; k < count; k++) {
      const i = this.pI; this.pI = (this.pI + 1) % MAX_PARTS;
      this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y; this.pPos[i * 3 + 2] = p.z;
      const sp = metal ? 4 + Math.random() * 3 : 1 + Math.random() * 1.5;
      this.pVel[i * 3] = (n.x + (Math.random() - 0.5) * 1.4) * sp; this.pVel[i * 3 + 1] = (n.y + Math.random() * 0.9) * sp; this.pVel[i * 3 + 2] = (n.z + (Math.random() - 0.5) * 1.4) * sp;
      this.pLife[i] = metal ? 0.25 + Math.random() * 0.2 : 0.5 + Math.random() * 0.4;
      const c = metal ? [1, 0.75, 0.35] : [0.45, 0.42, 0.38];
      this.pCol[i * 3] = c[0]; this.pCol[i * 3 + 1] = c[1]; this.pCol[i * 3 + 2] = c[2];
    }
  }
  /** CP09: borrifo no acerto em pessoa (partículas escuras avermelhadas, sem decal). */
  blood(p: THREE.Vector3, n: THREE.Vector3): void {
    for (let k = 0; k < 7; k++) { const i = this.pI; this.pI = (this.pI + 1) % MAX_PARTS; this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y; this.pPos[i * 3 + 2] = p.z;
      const sp = 1.2 + Math.random() * 1.6; this.pVel[i * 3] = (n.x + (Math.random() - 0.5)) * sp; this.pVel[i * 3 + 1] = (n.y + Math.random() * 0.6) * sp; this.pVel[i * 3 + 2] = (n.z + (Math.random() - 0.5)) * sp;
      this.pLife[i] = 0.3 + Math.random() * 0.2; this.pCol[i * 3] = 0.55; this.pCol[i * 3 + 1] = 0.05; this.pCol[i * 3 + 2] = 0.04; }
  }
  /** Clarão forte (granada de luz) reaproveitando a mesma luz pontual (sem recompilar shaders). */
  burst(p: THREE.Vector3, intensity = 60, secs = 0.18): void { this.light.position.copy(p); this.light.intensity = intensity; this.lightT = secs; }
  muzzle(p: THREE.Vector3, big = 1): void { this.light.position.copy(p); this.light.intensity = 6 * big; this.lightT = 0.05; this.flash(p, big); }
  /** Clarão de cano (sprite aditivo do pool). */
  flash(p: THREE.Vector3, big = 1): void { const i = this.flI; this.flI = (this.flI + 1) % MAX_FLASH; this.flPos[i * 3] = p.x; this.flPos[i * 3 + 1] = p.y; this.flPos[i * 3 + 2] = p.z; this.flT[i] = 0.05 * big; this.flCol[i * 3] = 1; this.flCol[i * 3 + 1] = 0.85; this.flCol[i * 3 + 2] = 0.55; this.flashesFired++; }
  get activeTracers(): number { let n = 0; for (let i = 0; i < MAX_TRACERS; i++) if (this.trT[i] > 0) n++; return n; }
  get activeFlashes(): number { let n = 0; for (let i = 0; i < MAX_FLASH; i++) if (this.flT[i] > 0) n++; return n; }
  /** Traçante: segmento curto e brilhante que "voa" da boca do cano ao alvo. enemy = tom avermelhado. */
  tracer(a: THREE.Vector3, b: THREE.Vector3, enemy = false): void {
    const i = this.trI; this.trI = (this.trI + 1) % MAX_TRACERS; const o = i * 6;
    this.trPos[o] = a.x; this.trPos[o + 1] = a.y; this.trPos[o + 2] = a.z; this.trPos[o + 3] = b.x; this.trPos[o + 4] = b.y; this.trPos[o + 5] = b.z;
    const c = enemy ? [1, 0.45, 0.25] : [1, 0.85, 0.5]; this.trTint[i * 3] = c[0]; this.trTint[i * 3 + 1] = c[1]; this.trTint[i * 3 + 2] = c[2];
    this.trT[i] = 0.09; this.tracersFired++;
  }
  update(dt: number): void {
    let alive = false;
    for (let i = 0; i < MAX_PARTS; i++) {
      if (this.pLife[i] <= 0) continue; alive = true;
      this.pLife[i] -= dt;
      if (this.pLife[i] <= 0) { this.pPos[i * 3 + 1] = -999; continue; }
      this.pVel[i * 3 + 1] -= 9.8 * dt;
      this.pPos[i * 3] += this.pVel[i * 3] * dt; this.pPos[i * 3 + 1] += this.pVel[i * 3 + 1] * dt; this.pPos[i * 3 + 2] += this.pVel[i * 3 + 2] * dt;
      const f = Math.max(0, 1 - dt * 3); this.pCol[i * 3] *= f; this.pCol[i * 3 + 1] *= f; this.pCol[i * 3 + 2] *= f;
    }
    if (alive) { this.parts.geometry.attributes.position.needsUpdate = true; this.parts.geometry.attributes.color.needsUpdate = true; }
    let tr = false;
    for (let i = 0; i < MAX_TRACERS; i++) { if (this.trT[i] <= 0) continue; tr = true; this.trT[i] -= dt; const k = Math.max(0, this.trT[i] / 0.09); const o = i * 6;
      if (this.trT[i] <= 0) { for (let j = 0; j < 6; j++) { this.trPos[o + j] = -999; this.trCol[o + j] = 0; } continue; }
      // a "cabeça" corre para o alvo: o início avança (segmento encurta) e a cor esmaece
      const f = Math.min(1, dt * 9); for (let j = 0; j < 3; j++) this.trPos[o + j] += (this.trPos[o + 3 + j] - this.trPos[o + j]) * f;
      for (let j = 0; j < 3; j++) { this.trCol[o + j] = this.trTint[i * 3 + j] * k * 0.5; this.trCol[o + 3 + j] = this.trTint[i * 3 + j] * k; } }
    if (tr) { this.trLines.geometry.attributes.position.needsUpdate = true; this.trLines.geometry.attributes.color.needsUpdate = true; }
    let fl = false;
    for (let i = 0; i < MAX_FLASH; i++) { if (this.flT[i] <= 0) continue; fl = true; this.flT[i] -= dt; if (this.flT[i] <= 0) { this.flPos[i * 3 + 1] = -999; this.flCol[i * 3] = this.flCol[i * 3 + 1] = this.flCol[i * 3 + 2] = 0; } }
    if (fl) { this.flPts.geometry.attributes.position.needsUpdate = true; this.flPts.geometry.attributes.color.needsUpdate = true; }
    if (this.lightT > 0) { this.lightT -= dt; if (this.lightT <= 0) this.light.intensity = 0; }
  }
  clear(): void { this.decals.count = 0; this.pLife.fill(0); this.pPos.fill(-999); this.trT.fill(0); this.trPos.fill(-999); this.flT.fill(0); this.flPos.fill(-999); }
  dispose(): void { this.disposables.forEach((d) => d.dispose()); }
}
