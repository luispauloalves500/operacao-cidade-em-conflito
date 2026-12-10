/** Estande de tiro: placas de aço que tombam ao serem atingidas e voltam após alguns segundos. */
import * as THREE from 'three';
import type { CollisionWorld, Box } from '../world/collision';
import type { PropXZ } from '../world/layout';
import { SIDEWALK_H } from '../world/layout';

export interface Target { group: THREE.Group; plate: THREE.Group; box: Box; down: boolean; angle: number; resetAt: number; hits: number; }
export class TargetRange {
  readonly group = new THREE.Group(); readonly targets: Target[] = [];
  private geos: THREE.BufferGeometry[] = []; private mats: THREE.Material[] = [];
  constructor(spots: PropXZ[], col: CollisionWorld) {
    const steel = new THREE.MeshStandardMaterial({ color: 0xe9e4d6, roughness: 0.55, metalness: 0.35 });
    const ring = new THREE.MeshStandardMaterial({ color: 0xc23b22, roughness: 0.6, metalness: 0.2 });
    const post = new THREE.MeshStandardMaterial({ color: 0x3a3c3e, roughness: 0.7, metalness: 0.5 });
    this.mats.push(steel, ring, post);
    const plateG = new THREE.CylinderGeometry(0.32, 0.32, 0.03, 20); plateG.rotateX(Math.PI / 2);
    const ringG = new THREE.RingGeometry(0.12, 0.17, 20); const postG = new THREE.BoxGeometry(0.08, 1.1, 0.08); const baseG = new THREE.BoxGeometry(0.7, 0.12, 0.5);
    this.geos.push(plateG, ringG, postG, baseG);
    spots.forEach((s, i) => {
      const g = new THREE.Group(); g.position.set(s.x, SIDEWALK_H, s.z);
      const base = new THREE.Mesh(baseG, post); base.position.y = 0.06; g.add(base);
      const p = new THREE.Mesh(postG, post); p.position.y = 0.6; g.add(p);
      const plate = new THREE.Group(); plate.position.set(0, 1.15, 0); // dobradiça na base da placa
      const pm = new THREE.Mesh(plateG, steel); pm.position.y = 0.32; pm.castShadow = true; plate.add(pm);
      const rm = new THREE.Mesh(ringG, ring); rm.position.set(0, 0.32, 0.017); plate.add(rm);
      g.add(plate); this.group.add(g);
      const box = col.add({ minX: s.x - 0.32, maxX: s.x + 0.32, minZ: s.z - 0.04, maxZ: s.z + 0.04, minY: SIDEWALK_H + 1.15, maxY: SIDEWALK_H + 1.79, tag: 'target', id: 100000 + i });
      this.targets.push({ group: g, plate, box, down: false, angle: 0, resetAt: 0, hits: 0 });
    });
  }
  byBox(b: Box | null): Target | undefined { return b ? this.targets.find((t) => t.box === b) : undefined; }
  hit(t: Target, now: number): boolean { if (t.down) return false; t.down = true; t.hits++; t.resetAt = now + 3500; return true; }
  get downCount(): number { return this.targets.filter((t) => t.down).length; }
  update(dt: number, now: number): void {
    for (const t of this.targets) {
      if (t.down && now > t.resetAt) t.down = false;
      const goal = t.down ? -Math.PI / 2 : 0; t.angle += (goal - t.angle) * Math.min(1, dt * (t.down ? 14 : 5));
      t.plate.rotation.x = t.angle;
    }
  }
  reset(): void { for (const t of this.targets) { t.down = false; t.hits = 0; } }
  dispose(): void { this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose()); }
}
