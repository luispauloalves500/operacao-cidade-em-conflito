/** CP07 — luzes noturnas baratas (sem PointLights): cabeças dos postes acesas + "poças" de luz aditivas no chão,
 *  e faróis dos carros (lentes + facho no asfalto) como InstancedMesh que copia as matrizes do trânsito. 2–3 draw calls. */
import * as THREE from 'three';

let poolTex: THREE.DataTexture | null = null;
/** Textura radial (centro claro → borda transparente), gerada em código. */
export function poolTexture(): THREE.DataTexture {
  if (poolTex) return poolTex;
  const N = 64; const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (x + 0.5) / N * 2 - 1, dy = (y + 0.5) / N * 2 - 1; const r = Math.min(1, Math.hypot(dx, dy)); const a = Math.pow(1 - r, 1.8);
    const i = (y * N + x) * 4; data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = Math.round(a * 255);
  }
  poolTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); poolTex.needsUpdate = true; poolTex.magFilter = THREE.LinearFilter; poolTex.minFilter = THREE.LinearFilter;
  return poolTex;
}
export interface LampXZ { x: number; z: number; rot: number }
export class LampLights {
  readonly group = new THREE.Group(); readonly heads: THREE.InstancedMesh; readonly pools: THREE.InstancedMesh;
  private headMat: THREE.MeshBasicMaterial; private poolMat: THREE.MeshBasicMaterial; private n = 0; level = -1;
  constructor(max: number) {
    const hg = new THREE.PlaneGeometry(0.28, 0.52); hg.rotateX(Math.PI / 2); // virada para baixo
    this.headMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, fog: false });
    this.heads = new THREE.InstancedMesh(hg, this.headMat, max);
    const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2);
    this.poolMat = new THREE.MeshBasicMaterial({ map: poolTexture(), color: 0xffc070, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4 });
    this.pools = new THREE.InstancedMesh(pg, this.poolMat, max); this.pools.renderOrder = 1;
    this.heads.count = this.pools.count = 0; this.group.add(this.pools, this.heads); this.group.visible = false;
  }
  /** Acrescenta postes (bairro central ou setores carregados). Retorna o índice inicial. */
  add(lamps: LampXZ[], ground = 0.16): number {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1); const start = this.n;
    for (const l of lamps) {
      if (this.n >= this.heads.instanceMatrix.count) break;
      const ox = Math.sin(l.rot) * 1.5, oz = Math.cos(l.rot) * 1.5; q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, l.rot);
      m.compose(p.set(l.x + ox, 6.89, l.z + oz), q, s.set(1, 1, 1)); this.heads.setMatrixAt(this.n, m);
      m.compose(p.set(l.x + ox * 1.2, ground + 0.03, l.z + oz * 1.2), q, s.set(11, 1, 11)); this.pools.setMatrixAt(this.n, m); this.n++;
    }
    this.heads.count = this.pools.count = this.n; this.heads.instanceMatrix.needsUpdate = this.pools.instanceMatrix.needsUpdate = true;
    this.heads.computeBoundingSphere(); this.pools.computeBoundingSphere(); return start;
  }
  /** Remove instâncias [start, start+count) (setor descarregado): colapsa a escala. */
  hide(start: number, count: number): void { const z = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = start; i < start + count && i < this.n; i++) { this.heads.setMatrixAt(i, z); this.pools.setMatrixAt(i, z); } this.heads.instanceMatrix.needsUpdate = this.pools.instanceMatrix.needsUpdate = true; }
  get count(): number { return this.n; }
  setLevel(k: number): void {
    k = Math.round(k * 50) / 50; if (k === this.level) return; this.level = k;
    this.group.visible = k > 0.02; this.poolMat.opacity = 0.42 * k; this.headMat.color.setRGB(0.35 + 0.65 * k, 0.33 + 0.55 * k, 0.3 + 0.3 * k);
  }
}
/** Faróis do trânsito: lentes + facho (aditivo) com a matriz de cada carro; frente = -z. */
export function headlightGeo(): THREE.BufferGeometry {
  const beam = new THREE.PlaneGeometry(3.4, 11); beam.rotateX(-Math.PI / 2); beam.translate(0, 0.06, -2.2 - 5.5);
  const uv = beam.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.25 + uv.getX(i) * 0.5, 0.5 + uv.getY(i) * 0.5); // metade da textura radial (brilho perto do carro)
  const lens = (x: number) => { const g = new THREE.PlaneGeometry(0.36, 0.13); g.translate(x, 0.75, -2.04); const u = g.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < u.count; i++) u.setXY(i, 0.5, 0.5); return g; };
  const l1 = lens(0.58), l2 = lens(-0.58);
  const parts = [beam, l1, l2].map((g) => g.toNonIndexed());
  const pos: number[] = [], uvs: number[] = [];
  for (const g of parts) { pos.push(...(g.attributes.position.array as Float32Array)); uvs.push(...(g.attributes.uv.array as Float32Array)); }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return out;
}
export function headlightMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map: poolTexture(), color: 0xfff0c8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
}
