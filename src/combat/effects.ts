/** Efeitos de impacto com pool fixo (zero alocação em combate): furos (decals instanciados), faíscas/poeira (Points), traçantes. */
import * as THREE from 'three';

const MAX_DECALS = 128, MAX_PARTS = 256, MAX_TRACERS = 6;
export class Effects {
  readonly group = new THREE.Group();
  private decals: THREE.InstancedMesh; private decalI = 0;
  private parts: THREE.Points; private pPos: Float32Array; private pCol: Float32Array; private pVel: Float32Array; private pLife: Float32Array; private pI = 0;
  private tracers: { line: THREE.Line; t: number }[] = [];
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
    for (let i = 0; i < MAX_TRACERS; i++) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const m = new THREE.LineBasicMaterial({ color: 0xffd28a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const line = new THREE.Line(g, m); line.frustumCulled = false; line.visible = false; this.group.add(line); this.tracers.push({ line, t: 0 });
      this.disposables.push(g, m);
    }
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
  /** Clarão forte (granada de luz) reaproveitando a mesma luz pontual (sem recompilar shaders). */
  burst(p: THREE.Vector3, intensity = 60, secs = 0.18): void { this.light.position.copy(p); this.light.intensity = intensity; this.lightT = secs; }
  muzzle(p: THREE.Vector3): void { this.light.position.copy(p); this.light.intensity = 6; this.lightT = 0.05; }
  tracer(a: THREE.Vector3, b: THREE.Vector3): void {
    const t = this.tracers.find((x) => x.t <= 0) || this.tracers[0];
    const arr = (t.line.geometry.attributes.position as THREE.BufferAttribute);
    arr.setXYZ(0, a.x, a.y, a.z); arr.setXYZ(1, b.x, b.y, b.z); arr.needsUpdate = true;
    t.t = 0.06; t.line.visible = true;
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
    for (const t of this.tracers) if (t.t > 0) { t.t -= dt; (t.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, t.t / 0.06) * 0.8; if (t.t <= 0) t.line.visible = false; }
    if (this.lightT > 0) { this.lightT -= dt; if (this.lightT <= 0) this.light.intensity = 0; }
  }
  clear(): void { this.decals.count = 0; this.pLife.fill(0); this.pPos.fill(-999); }
  dispose(): void { this.disposables.forEach((d) => d.dispose()); }
}
