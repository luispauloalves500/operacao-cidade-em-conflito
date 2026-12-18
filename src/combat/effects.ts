/** Efeitos de impacto e explosão com pool fixo (zero alocação em combate):
 *  furos (decals instanciados), faíscas/poeira (Points), traçantes, clarões,
 *  v1.3.0: fumaça, fogo/chamas, bolas de fogo + ondas de choque de explosão e cápsulas ejetadas. */
import * as THREE from 'three';

import { FX_BUDGET } from './gunplay';
const MAX_DECALS = 128, MAX_PARTS = 256, MAX_TRACERS = FX_BUDGET.tracers, MAX_FLASH = FX_BUDGET.flashes;
const MAX_SMOKE = 192, MAX_FIRE = 192, MAX_BLASTS = 8, MAX_CASINGS = 48;

function radialTex(stops: [number, string][]): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!; const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Effects {
  readonly group = new THREE.Group();
  private decals: THREE.InstancedMesh; private decalI = 0;
  private parts: THREE.Points; private pPos: Float32Array; private pCol: Float32Array; private pVel: Float32Array; private pLife: Float32Array; private pI = 0;
  /** CP09: traçantes num único LineSegments (1 draw call) e clarões de cano num único Points (1 draw call) */
  private trLines: THREE.LineSegments; private trPos: Float32Array; private trCol: Float32Array; private trT = new Float32Array(MAX_TRACERS); private trI = 0; private trTint = new Float32Array(MAX_TRACERS * 3);
  private flPts: THREE.Points; private flPos: Float32Array; private flCol: Float32Array; private flT = new Float32Array(MAX_FLASH); private flI = 0;
  /** v1.3.0: pool de fumaça (1 DC) e chamas/brasas (1 DC) */
  private smPts: THREE.Points; private smPos: Float32Array; private smCol: Float32Array; private smVel: Float32Array; private smLife: Float32Array; private smMax: Float32Array; private smI = 0;
  private frPts: THREE.Points; private frPos: Float32Array; private frCol: Float32Array; private frVel: Float32Array; private frLife: Float32Array; private frMax: Float32Array; private frI = 0;
  /** v1.3.0: bolas de fogo e ondas de choque de explosão (2 InstancedMeshes, count = 0 fora de explosões) */
  private blasts: THREE.InstancedMesh; private rings: THREE.InstancedMesh;
  private blData: { x: number; y: number; z: number; t: number; dur: number; maxR: number }[] = [];
  /** v1.3.0: cápsulas de latão ejetadas (1 InstancedMesh, 48 slots) */
  private casings: THREE.InstancedMesh;
  private csData: { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number; life: number }[] = [];
  private csI = 0;

  tracersFired = 0; flashesFired = 0; explosionsTriggered = 0; casingsEjected = 0;
  private _m = new THREE.Matrix4(); private _q = new THREE.Quaternion(); private _e = new THREE.Euler(); private _v = new THREE.Vector3(); private _s = new THREE.Vector3(); private _n = new THREE.Vector3(); private _c = new THREE.Color();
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
    const pm = new THREE.PointsMaterial({ size: 0.08, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
    this.parts = new THREE.Points(pg, pm); this.parts.frustumCulled = false; this.group.add(this.parts);

    { const g = new THREE.BufferGeometry(); this.trPos = new Float32Array(MAX_TRACERS * 6).fill(-999); this.trCol = new Float32Array(MAX_TRACERS * 6);
      g.setAttribute('position', new THREE.BufferAttribute(this.trPos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.trCol, 3).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
      this.trLines = new THREE.LineSegments(g, m); this.trLines.frustumCulled = false; this.trLines.name = 'tracers'; this.group.add(this.trLines); this.disposables.push(g, m); }

    { const g = new THREE.BufferGeometry(); this.flPos = new Float32Array(MAX_FLASH * 3).fill(-999); this.flCol = new Float32Array(MAX_FLASH * 3);
      g.setAttribute('position', new THREE.BufferAttribute(this.flPos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.flCol, 3).setUsage(THREE.DynamicDrawUsage));
      const tex = radialTex([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,220,140,0.9)'], [1, 'rgba(255,140,40,0)']]);
      const m = new THREE.PointsMaterial({ size: 0.72, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      this.flPts = new THREE.Points(g, m); this.flPts.frustumCulled = false; this.flPts.name = 'muzzleFlashes'; this.group.add(this.flPts); this.disposables.push(g, m, tex); }

    // v1.3.0: pool de fumaça (escuro/cinza, alpha normal)
    { const g = new THREE.BufferGeometry();
      this.smPos = new Float32Array(MAX_SMOKE * 3).fill(-999); this.smCol = new Float32Array(MAX_SMOKE * 3); this.smVel = new Float32Array(MAX_SMOKE * 3); this.smLife = new Float32Array(MAX_SMOKE); this.smMax = new Float32Array(MAX_SMOKE);
      g.setAttribute('position', new THREE.BufferAttribute(this.smPos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.smCol, 3).setUsage(THREE.DynamicDrawUsage));
      const tex = radialTex([[0, 'rgba(220,220,220,0.72)'], [0.45, 'rgba(130,130,130,0.42)'], [1, 'rgba(60,60,60,0)']]);
      const m = new THREE.PointsMaterial({ size: 1.55, map: tex, vertexColors: true, transparent: true, opacity: 0.72, depthWrite: false });
      this.smPts = new THREE.Points(g, m); this.smPts.frustumCulled = false; this.smPts.name = 'smokePool'; this.smPts.visible = false; this.group.add(this.smPts); this.disposables.push(g, m, tex); }

    // v1.3.0: pool de fogo e brasas (aditivo quente)
    { const g = new THREE.BufferGeometry();
      this.frPos = new Float32Array(MAX_FIRE * 3).fill(-999); this.frCol = new Float32Array(MAX_FIRE * 3); this.frVel = new Float32Array(MAX_FIRE * 3); this.frLife = new Float32Array(MAX_FIRE); this.frMax = new Float32Array(MAX_FIRE);
      g.setAttribute('position', new THREE.BufferAttribute(this.frPos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.frCol, 3).setUsage(THREE.DynamicDrawUsage));
      const tex = radialTex([[0, 'rgba(255,255,210,1)'], [0.3, 'rgba(255,175,45,0.92)'], [0.7, 'rgba(255,65,12,0.55)'], [1, 'rgba(180,20,0,0)']]);
      const m = new THREE.PointsMaterial({ size: 1.45, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      this.frPts = new THREE.Points(g, m); this.frPts.frustumCulled = false; this.frPts.name = 'firePool'; this.frPts.visible = false; this.group.add(this.frPts); this.disposables.push(g, m, tex); }

    // v1.3.0: bolas de fogo + anéis de onda de choque instanciados
    { const bg = new THREE.SphereGeometry(1, 12, 10);
      const bm = new THREE.MeshBasicMaterial({ color: 0xff8822, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
      this.blasts = new THREE.InstancedMesh(bg, bm, MAX_BLASTS); this.blasts.count = 0; this.blasts.frustumCulled = false; this.blasts.name = 'blastSpheres';
      this.blasts.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BLASTS * 3), 3);
      const rg = new THREE.RingGeometry(0.76, 1.0, 24); rg.rotateX(-Math.PI / 2);
      const rm = new THREE.MeshBasicMaterial({ color: 0xffcc77, transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      this.rings = new THREE.InstancedMesh(rg, rm, MAX_BLASTS); this.rings.count = 0; this.rings.frustumCulled = false; this.rings.name = 'blastRings';
      this.rings.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BLASTS * 3), 3);
      this.group.add(this.blasts, this.rings); this.disposables.push(bg, bm, rg, rm); }

    // v1.3.0: cápsulas de latão ejetadas (1 InstancedMesh)
    { const cg = new THREE.CylinderGeometry(0.007, 0.007, 0.032, 6);
      const cm = new THREE.MeshStandardMaterial({ color: 0xd9b24c, roughness: 0.28, metalness: 0.85 });
      this.casings = new THREE.InstancedMesh(cg, cm, MAX_CASINGS); this.casings.count = 0; this.casings.frustumCulled = false; this.casings.name = 'shellCasings';
      for (let i = 0; i < MAX_CASINGS; i++) this.csData.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, life: 0 });
      this.group.add(this.casings); this.disposables.push(cg, cm); }

    this.light = new THREE.PointLight(0xffc27a, 0, 14, 2); this.group.add(this.light);
    this.disposables.push(dg, dm, pg, pm);
  }

  get decalCount(): number { return this.decals.count; }
  get activeBlasts(): number { return this.blData.length; }

  impact(p: THREE.Vector3, n: THREE.Vector3, metal: boolean): void {
    this._n.copy(n);
    this._q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this._n);
    const s = 0.7 + Math.random() * 0.6;
    this._m.compose(this._v.copy(p).addScaledVector(this._n, 0.004), this._q, this._s.set(s, s, s));
    this.decals.setMatrixAt(this.decalI, this._m); this.decalI = (this.decalI + 1) % MAX_DECALS;
    this.decals.count = Math.min(MAX_DECALS, this.decals.count + 1); this.decals.instanceMatrix.needsUpdate = true;
    const count = metal ? 16 : 9;
    for (let k = 0; k < count; k++) {
      const i = this.pI; this.pI = (this.pI + 1) % MAX_PARTS;
      this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y; this.pPos[i * 3 + 2] = p.z;
      const sp = metal ? 4.5 + Math.random() * 3.5 : 1 + Math.random() * 1.5;
      this.pVel[i * 3] = (n.x + (Math.random() - 0.5) * 1.4) * sp; this.pVel[i * 3 + 1] = (n.y + Math.random() * 0.9) * sp; this.pVel[i * 3 + 2] = (n.z + (Math.random() - 0.5) * 1.4) * sp;
      this.pLife[i] = metal ? 0.28 + Math.random() * 0.22 : 0.5 + Math.random() * 0.4;
      const c = metal ? [1, 0.78, 0.32] : [0.45, 0.42, 0.38];
      this.pCol[i * 3] = c[0]; this.pCol[i * 3 + 1] = c[1]; this.pCol[i * 3 + 2] = c[2];
    }
  }

  /** v1.3.0: faíscas elétricas azuis para o incapacitador ET-1. */
  electricArc(p: THREE.Vector3, n: THREE.Vector3): void {
    for (let k = 0; k < 14; k++) {
      const i = this.pI; this.pI = (this.pI + 1) % MAX_PARTS;
      this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y; this.pPos[i * 3 + 2] = p.z;
      const sp = 2.2 + Math.random() * 3.2;
      this.pVel[i * 3] = (n.x + (Math.random() - 0.5) * 1.8) * sp; this.pVel[i * 3 + 1] = (n.y + (Math.random() - 0.2) * 1.4) * sp; this.pVel[i * 3 + 2] = (n.z + (Math.random() - 0.5) * 1.8) * sp;
      this.pLife[i] = 0.18 + Math.random() * 0.16;
      this.pCol[i * 3] = 0.35; this.pCol[i * 3 + 1] = 0.85; this.pCol[i * 3 + 2] = 1.0;
    }
  }

  /** CP09: borrifo no acerto em pessoa (partículas escuras avermelhadas, sem decal). */
  blood(p: THREE.Vector3, n: THREE.Vector3): void {
    for (let k = 0; k < 7; k++) { const i = this.pI; this.pI = (this.pI + 1) % MAX_PARTS; this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y; this.pPos[i * 3 + 2] = p.z;
      const sp = 1.2 + Math.random() * 1.6; this.pVel[i * 3] = (n.x + (Math.random() - 0.5)) * sp; this.pVel[i * 3 + 1] = (n.y + Math.random() * 0.6) * sp; this.pVel[i * 3 + 2] = (n.z + (Math.random() - 0.5)) * sp;
      this.pLife[i] = 0.3 + Math.random() * 0.2; this.pCol[i * 3] = 0.55; this.pCol[i * 3 + 1] = 0.05; this.pCol[i * 3 + 2] = 0.04; }
  }

  /** v1.3.0: fumaça escura/cinza (capô danificado, carcaça ou boca do cano). */
  smoke(x: number, y: number, z: number, dark = 0.32, count = 2, spread = 0.45): void {
    for (let k = 0; k < count; k++) {
      const i = this.smI; this.smI = (this.smI + 1) % MAX_SMOKE;
      this.smPos[i * 3] = x + (Math.random() - 0.5) * spread;
      this.smPos[i * 3 + 1] = y + Math.random() * 0.25;
      this.smPos[i * 3 + 2] = z + (Math.random() - 0.5) * spread;
      this.smVel[i * 3] = (Math.random() - 0.5) * 0.8;
      this.smVel[i * 3 + 1] = 1.4 + Math.random() * 1.4;
      this.smVel[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
      const life = 0.8 + Math.random() * 0.85;
      this.smLife[i] = life; this.smMax[i] = life;
      const v = dark + Math.random() * 0.14;
      this.smCol[i * 3] = v; this.smCol[i * 3 + 1] = v; this.smCol[i * 3 + 2] = v;
    }
  }

  /** v1.3.0: chamas e brasas (carro em chamas). */
  fire(x: number, y: number, z: number, intensity = 1, count = 3): void {
    for (let k = 0; k < count; k++) {
      const i = this.frI; this.frI = (this.frI + 1) % MAX_FIRE;
      this.frPos[i * 3] = x + (Math.random() - 0.5) * 0.9 * intensity;
      this.frPos[i * 3 + 1] = y + Math.random() * 0.35;
      this.frPos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.9 * intensity;
      this.frVel[i * 3] = (Math.random() - 0.5) * 1.1;
      this.frVel[i * 3 + 1] = 2.0 + Math.random() * 2.2 * intensity;
      this.frVel[i * 3 + 2] = (Math.random() - 0.5) * 1.1;
      const life = 0.32 + Math.random() * 0.35;
      this.frLife[i] = life; this.frMax[i] = life;
      this.frCol[i * 3] = 1.0; this.frCol[i * 3 + 1] = 0.45 + Math.random() * 0.4; this.frCol[i * 3 + 2] = 0.08 + Math.random() * 0.1;
    }
    if (this.lightT < 0.08) {
      this.light.color.setHex(0xff7722); this.light.position.set(x, y + 0.9, z);
      this.light.intensity = 14 * intensity; this.lightT = 0.09;
    }
  }

  /** v1.3.0: explosão completa de veículo (bola de fogo, onda de choque, fumaça, brasas e faíscas). */
  explosion(p: THREE.Vector3, radius = 10.5): void {
    this.explosionsTriggered++;
    this.light.color.setHex(0xffaa44);
    this.burst(p, 95, 0.45);
    if (this.blData.length >= MAX_BLASTS) this.blData.shift();
    this.blData.push({ x: p.x, y: p.y + 0.35, z: p.z, t: 0, dur: 0.72, maxR: Math.min(8.5, radius * 0.75) });
    // Chamas radiais
    for (let k = 0; k < 28; k++) {
      const i = this.frI; this.frI = (this.frI + 1) % MAX_FIRE;
      const a = Math.random() * Math.PI * 2, sp = 2.5 + Math.random() * 7.5;
      this.frPos[i * 3] = p.x + (Math.random() - 0.5) * 1.2;
      this.frPos[i * 3 + 1] = p.y + 0.4 + Math.random() * 0.6;
      this.frPos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 1.2;
      this.frVel[i * 3] = Math.cos(a) * sp; this.frVel[i * 3 + 1] = 3.5 + Math.random() * 6.5; this.frVel[i * 3 + 2] = Math.sin(a) * sp;
      const life = 0.45 + Math.random() * 0.55; this.frLife[i] = life; this.frMax[i] = life;
      this.frCol[i * 3] = 1; this.frCol[i * 3 + 1] = 0.55 + Math.random() * 0.35; this.frCol[i * 3 + 2] = 0.12;
    }
    // Nuvem densa de fumaça preta
    for (let k = 0; k < 24; k++) {
      const i = this.smI; this.smI = (this.smI + 1) % MAX_SMOKE;
      const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 5.0;
      this.smPos[i * 3] = p.x + (Math.random() - 0.5) * 1.5;
      this.smPos[i * 3 + 1] = p.y + 0.6 + Math.random() * 0.9;
      this.smPos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 1.5;
      this.smVel[i * 3] = Math.cos(a) * sp; this.smVel[i * 3 + 1] = 2.6 + Math.random() * 4.2; this.smVel[i * 3 + 2] = Math.sin(a) * sp;
      const life = 1.4 + Math.random() * 1.4; this.smLife[i] = life; this.smMax[i] = life;
      const v = 0.14 + Math.random() * 0.14;
      this.smCol[i * 3] = v; this.smCol[i * 3 + 1] = v; this.smCol[i * 3 + 2] = v;
    }
    // Estilhaços / faíscas voando alto
    for (let k = 0; k < 36; k++) {
      const i = this.pI; this.pI = (this.pI + 1) % MAX_PARTS;
      const a = Math.random() * Math.PI * 2, sp = 5 + Math.random() * 10;
      this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y + 0.6; this.pPos[i * 3 + 2] = p.z;
      this.pVel[i * 3] = Math.cos(a) * sp; this.pVel[i * 3 + 1] = 4 + Math.random() * 8; this.pVel[i * 3 + 2] = Math.sin(a) * sp;
      this.pLife[i] = 0.55 + Math.random() * 0.65;
      this.pCol[i * 3] = 1; this.pCol[i * 3 + 1] = 0.72; this.pCol[i * 3 + 2] = 0.25;
    }
  }

  /** v1.3.0: ejeta cápsula de latão da janela de ejeção (pool fixo, zero alocação). */
  ejectCasing(pos: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, fwd: THREE.Vector3): void {
    const c = this.csData[this.csI]; this.csI = (this.csI + 1) % MAX_CASINGS;
    c.x = pos.x; c.y = pos.y; c.z = pos.z;
    const spR = 1.6 + Math.random() * 0.9, spU = 1.1 + Math.random() * 0.7, spF = -0.3 + Math.random() * 0.4;
    c.vx = right.x * spR + up.x * spU + fwd.x * spF;
    c.vy = right.y * spR + up.y * spU + fwd.y * spF;
    c.vz = right.z * spR + up.z * spU + fwd.z * spF;
    c.rx = Math.random() * 6; c.ry = Math.random() * 6; c.rz = Math.random() * 6;
    c.life = 1.25;
    this.casingsEjected++;
  }

  /** Clarão forte (granada de luz ou explosão) reaproveitando a mesma luz pontual. */
  burst(p: THREE.Vector3, intensity = 60, secs = 0.18): void { this.light.position.copy(p); this.light.intensity = intensity; this.lightT = secs; }
  muzzle(p: THREE.Vector3, big = 1): void {
    this.light.color.setHex(0xffc27a); this.light.position.copy(p); this.light.intensity = 6 * big; this.lightT = 0.05;
    this.flash(p, big);
    if (Math.random() < 0.55) this.smoke(p.x, p.y, p.z, 0.55, 1, 0.1);
  }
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
      const f = Math.max(0, 1 - dt * 2.6); this.pCol[i * 3] *= f; this.pCol[i * 3 + 1] *= f; this.pCol[i * 3 + 2] *= f;
    }
    if (alive) { this.parts.geometry.attributes.position.needsUpdate = true; this.parts.geometry.attributes.color.needsUpdate = true; }

    let sm = false;
    for (let i = 0; i < MAX_SMOKE; i++) {
      if (this.smLife[i] <= 0) continue; sm = true;
      this.smLife[i] -= dt;
      if (this.smLife[i] <= 0) { this.smPos[i * 3 + 1] = -999; continue; }
      this.smPos[i * 3] += this.smVel[i * 3] * dt;
      this.smPos[i * 3 + 1] += this.smVel[i * 3 + 1] * dt;
      this.smPos[i * 3 + 2] += this.smVel[i * 3 + 2] * dt;
      this.smVel[i * 3] *= Math.max(0, 1 - dt * 1.2); this.smVel[i * 3 + 2] *= Math.max(0, 1 - dt * 1.2);
      const k = Math.max(0, this.smLife[i] / Math.max(0.01, this.smMax[i]));
      const fade = 0.25 + k * 0.75;
      this.smCol[i * 3] *= Math.min(1, fade + 0.02); this.smCol[i * 3 + 1] *= Math.min(1, fade + 0.02); this.smCol[i * 3 + 2] *= Math.min(1, fade + 0.02);
    }
    this.smPts.visible = sm; if (sm) { this.smPts.geometry.attributes.position.needsUpdate = true; this.smPts.geometry.attributes.color.needsUpdate = true; }

    let fr = false;
    for (let i = 0; i < MAX_FIRE; i++) {
      if (this.frLife[i] <= 0) continue; fr = true;
      this.frLife[i] -= dt;
      if (this.frLife[i] <= 0) { this.frPos[i * 3 + 1] = -999; continue; }
      this.frPos[i * 3] += this.frVel[i * 3] * dt;
      this.frPos[i * 3 + 1] += this.frVel[i * 3 + 1] * dt;
      this.frPos[i * 3 + 2] += this.frVel[i * 3 + 2] * dt;
      this.frVel[i * 3] *= Math.max(0, 1 - dt * 2.4); this.frVel[i * 3 + 2] *= Math.max(0, 1 - dt * 2.4);
      const k = Math.max(0, this.frLife[i] / Math.max(0.01, this.frMax[i]));
      this.frCol[i * 3] = k; this.frCol[i * 3 + 1] = k * k * 0.7; this.frCol[i * 3 + 2] = k * k * 0.18;
    }
    this.frPts.visible = fr; if (fr) { this.frPts.geometry.attributes.position.needsUpdate = true; this.frPts.geometry.attributes.color.needsUpdate = true; }

    // Bolas de fogo e ondas de choque
    if (this.blData.length > 0) {
      let bn = 0;
      for (let i = this.blData.length - 1; i >= 0; i--) {
        const b = this.blData[i]; b.t += dt;
        if (b.t >= b.dur) { this.blData.splice(i, 1); continue; }
        const u = b.t / b.dur;
        const r = (0.6 + Math.pow(u, 0.45) * b.maxR * 0.65) * (1 - u * 0.28);
        this._m.compose(this._v.set(b.x, b.y + u * 1.4, b.z), this._q.identity(), this._s.set(r, r * 0.9, r));
        this.blasts.setMatrixAt(bn, this._m);
        this._c.setRGB(1 - u * 0.4, Math.max(0.08, 0.75 * (1 - u)), Math.max(0.02, 0.25 * (1 - u * 1.3)));
        this.blasts.setColorAt(bn, this._c);
        const rr = 0.8 + Math.pow(u, 0.6) * b.maxR * 1.45;
        this._m.compose(this._v.set(b.x, 0.18, b.z), this._q.identity(), this._s.set(rr, 1, rr));
        this.rings.setMatrixAt(bn, this._m);
        const rk = Math.max(0, 1 - u);
        this._c.setRGB(rk, rk * 0.72, rk * 0.3);
        this.rings.setColorAt(bn, this._c);
        bn++;
      }
      this.blasts.count = bn; this.rings.count = bn;
      this.blasts.instanceMatrix.needsUpdate = true; this.rings.instanceMatrix.needsUpdate = true;
      if (this.blasts.instanceColor) this.blasts.instanceColor.needsUpdate = true;
      if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    } else if (this.blasts.count > 0) {
      this.blasts.count = 0; this.rings.count = 0;
    }

    // Cápsulas de latão
    let cn = 0;
    for (let i = 0; i < MAX_CASINGS; i++) {
      const c = this.csData[i];
      if (c.life <= 0) continue;
      c.life -= dt;
      if (c.life <= 0) continue;
      c.vy -= 9.8 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      if (c.y < 0.04) { c.y = 0.04; c.vy = Math.abs(c.vy) * 0.35; c.vx *= 0.65; c.vz *= 0.65; }
      c.rx += 12 * dt; c.ry += 9 * dt; c.rz += 14 * dt;
      this._q.setFromEuler(this._e.set(c.rx, c.ry, c.rz));
      this._m.compose(this._v.set(c.x, c.y, c.z), this._q, this._s.set(1, 1, 1));
      this.casings.setMatrixAt(cn++, this._m);
    }
    if (cn > 0 || this.casings.count > 0) {
      this.casings.count = cn;
      this.casings.instanceMatrix.needsUpdate = true;
    }

    let tr = false;
    for (let i = 0; i < MAX_TRACERS; i++) { if (this.trT[i] <= 0) continue; tr = true; this.trT[i] -= dt; const k = Math.max(0, this.trT[i] / 0.09); const o = i * 6;
      if (this.trT[i] <= 0) { for (let j = 0; j < 6; j++) { this.trPos[o + j] = -999; this.trCol[o + j] = 0; } continue; }
      const f = Math.min(1, dt * 9); for (let j = 0; j < 3; j++) this.trPos[o + j] += (this.trPos[o + 3 + j] - this.trPos[o + j]) * f;
      for (let j = 0; j < 3; j++) { this.trCol[o + j] = this.trTint[i * 3 + j] * k * 0.5; this.trCol[o + 3 + j] = this.trTint[i * 3 + j] * k; } }
    if (tr) { this.trLines.geometry.attributes.position.needsUpdate = true; this.trLines.geometry.attributes.color.needsUpdate = true; }

    let fl = false;
    for (let i = 0; i < MAX_FLASH; i++) { if (this.flT[i] <= 0) continue; fl = true; this.flT[i] -= dt; if (this.flT[i] <= 0) { this.flPos[i * 3 + 1] = -999; this.flCol[i * 3] = this.flCol[i * 3 + 1] = this.flCol[i * 3 + 2] = 0; } }
    if (fl) { this.flPts.geometry.attributes.position.needsUpdate = true; this.flPts.geometry.attributes.color.needsUpdate = true; }
    if (this.lightT > 0) { this.lightT -= dt; if (this.lightT <= 0) this.light.intensity = 0; }
  }

  clear(): void {
    this.decals.count = 0; this.pLife.fill(0); this.pPos.fill(-999);
    this.smLife.fill(0); this.smPos.fill(-999);
    this.frLife.fill(0); this.frPos.fill(-999);
    this.blData.length = 0; this.blasts.count = 0; this.rings.count = 0;
    for (const c of this.csData) c.life = 0; this.casings.count = 0;
    this.trT.fill(0); this.trPos.fill(-999); this.flT.fill(0); this.flPos.fill(-999);
  }
  dispose(): void { this.disposables.forEach((d) => d.dispose()); }
}
