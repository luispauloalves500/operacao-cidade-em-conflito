/** v0.7.2 — interiores visitáveis montados SOB DEMANDA. A colisão (paredes com vão de porta, mobília, escada, laje) é
 *  permanente e barata; a malha do interior (1 malha opaca + 1 emissiva = 2 draw calls) só existe perto da porta:
 *  monta a < LOAD m do prédio e descarta a > UNLOAD m (histerese). Uma única PointLight (criada no início para não
 *  recompilar shaders) acompanha o interior onde o jogador está. Enquanto o interior não está montado, um "tampão"
 *  escuro (InstancedMesh) fecha o vão da porta. */
import * as THREE from 'three';
import { GeoBuilder } from './builder';
import type { CollisionWorld } from './collision';
import { planInterior, insideOf, IN_H, type InteriorPlan } from './interiorPlan';
import type { Building, InteriorKind } from './layout';
import { SIDEWALK_H } from './layout';
import { FLOOR_H } from './district';
import { rectDist } from './sectorGen';

export const INTERIOR_LOAD = 28, INTERIOR_UNLOAD = 42;
interface Loaded { mesh: THREE.Mesh; emi: THREE.Mesh | null; }
export class Interiors {
  readonly group = new THREE.Group(); readonly plans: InteriorPlan[]; readonly light: THREE.PointLight;
  private loaded = new Map<number, Loaded>(); private plugs: THREE.InstancedMesh; private mat: THREE.MeshStandardMaterial; private emiMat: THREE.MeshStandardMaterial;
  stats = { loads: 0, unloads: 0, triangles: 0, maxLoaded: 0 }; night = 0;
  constructor(list: { kind: InteriorKind; name: string; b: Building }[], private col: CollisionWorld) {
    this.group.name = 'interiores';
    this.plans = list.map((q) => planInterior(q.b, q.kind, q.name));
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 0.35 });
    this.emiMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.9, toneMapped: true });
    this.emiMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb;'); };
    this.light = new THREE.PointLight(0xffe2b8, 0, 11, 1.6); this.light.castShadow = false; this.group.add(this.light);
    // colisão permanente: casca, mobília, escada, laje + bloco maciço acima do volume oco
    for (const p of this.plans) {
      for (const b of p.boxes) if (b.col) col.addRect(b.x0, b.z0, b.x1, b.z1, b.y0, b.y1, b.tag ?? 'movel');
      const top = SIDEWALK_H + p.b.floors * FLOOR_H + 0.6, yH = SIDEWALK_H + p.hollow;
      if (top > yH + 0.05) col.addRect(p.rect.x0, p.rect.z0, p.rect.x1, p.rect.z1, yH, top, 'predio');
    }
    // tampões das portas (1 draw call para todos)
    const pg = new THREE.PlaneGeometry(1, 1); pg.translate(0, 0.5, 0);
    this.plugs = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.4, metalness: 0.2 }), Math.max(1, this.plans.length));
    this.plans.forEach((p, i) => this.setPlug(i, true)); this.plugs.count = this.plans.length; this.plugs.frustumCulled = false; this.group.add(this.plugs);
  }
  private setPlug(i: number, on: boolean): void {
    const p = this.plans[i]; const d = p.door; const cx = (d.x0 + d.x1) / 2, cz = (d.z0 + d.z1) / 2; const s = p.b.face;
    const n = s === 'N' ? [0, -1] : s === 'S' ? [0, 1] : s === 'E' ? [1, 0] : [-1, 0]; const yaw = Math.atan2(n[0], n[1]);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(cx - n[0] * 0.12, SIDEWALK_H, cz - n[1] * 0.12), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), on ? new THREE.Vector3(d.w, d.h, 1) : new THREE.Vector3(0, 0, 0));
    this.plugs.setMatrixAt(i, m); this.plugs.instanceMatrix.needsUpdate = true;
  }
  isLoaded(i: number): boolean { return this.loaded.has(i); }
  get loadedCount(): number { return this.loaded.size; }
  /** Interior onde está o ponto (ou -1). */
  at(x: number, z: number, m = 0): number { return this.plans.findIndex((p) => insideOf(p, x, z, m)); }
  update(x: number, y: number, z: number): void {
    this.plans.forEach((p, i) => {
      const d = rectDist(x, z, p.rect); const on = this.loaded.has(i);
      if (!on && d < INTERIOR_LOAD) this.load(i); else if (on && d > INTERIOR_UNLOAD) this.unload(i);
    });
    this.stats.maxLoaded = Math.max(this.stats.maxLoaded, this.loaded.size);
    // luz: interior onde o jogador está (ou o mais perto, já montado, a até 6 m)
    let best = -1, bd = 6;
    for (const i of this.loaded.keys()) { const d = rectDist(x, z, this.plans[i].inner); if (d < bd) { bd = d; best = i; } }
    if (best < 0) { this.light.intensity = 0; return; } // nunca "visible = false": mudaria o nº de luzes e recompilaria os shaders
    const p = this.plans[best]; const up = p.lights.length > 1 && y > SIDEWALK_H + IN_H - 0.5 ? p.lights[1] : p.lights[0];
    this.light.position.set(up.x, up.y, up.z); this.light.intensity = (p.kind === 'deposito' ? 26 : 14) * (bd > 0 ? Math.max(0, 1 - bd / 6) : 1);
  }
  private load(i: number): void {
    const p = this.plans[i]; const g = new GeoBuilder(), e = new GeoBuilder();
    for (const b of p.boxes) (b.emi ? e : g).box(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, b.c, 1, 1, b.f ?? 'NSEWTB');
    const geo = g.build()!; const mesh = new THREE.Mesh(geo, this.mat); mesh.matrixAutoUpdate = false; mesh.receiveShadow = true; mesh.castShadow = false;
    const eg = e.build(); const emi = eg ? new THREE.Mesh(eg, this.emiMat) : null; if (emi) emi.matrixAutoUpdate = false;
    this.group.add(mesh); if (emi) this.group.add(emi);
    this.loaded.set(i, { mesh, emi }); this.setPlug(i, false); this.stats.loads++;
    this.stats.triangles = this.triangles();
  }
  private unload(i: number): void {
    const l = this.loaded.get(i)!; this.group.remove(l.mesh); l.mesh.geometry.dispose(); if (l.emi) { this.group.remove(l.emi); l.emi.geometry.dispose(); }
    this.loaded.delete(i); this.setPlug(i, true); this.stats.unloads++; this.stats.triangles = this.triangles();
  }
  triangles(): number { let t = 0; for (const l of this.loaded.values()) { t += l.mesh.geometry.index!.count / 3; if (l.emi) t += l.emi.geometry.index!.count / 3; } return t; }
  /** Noite: lâmpadas/telas mais intensas (o dia já é claro por dentro com a PointLight). */
  setNight(level: number): void { this.night = level; this.emiMat.emissiveIntensity = 0.75 + level * 0.6; }
  debug(): { kind: string; name: string; loaded: boolean; door: { x: number; z: number }; inside: { x: number; z: number } }[] {
    return this.plans.map((p, i) => ({ kind: p.kind, name: p.name, loaded: this.loaded.has(i), door: { x: (p.door.x0 + p.door.x1) / 2, z: (p.door.z0 + p.door.z1) / 2 }, inside: { x: p.spots.inside.x, z: p.spots.inside.z } }));
  }
  dispose(): void { for (const i of [...this.loaded.keys()]) this.unload(i); this.plugs.geometry.dispose(); (this.plugs.material as THREE.Material).dispose(); this.mat.dispose(); this.emiMat.dispose(); }
}
