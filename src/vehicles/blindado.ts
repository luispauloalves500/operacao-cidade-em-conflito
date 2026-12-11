/** CP05 · Blindado UOE (fictício): casco 4×4 com chapas inclinadas, visores, escotilha de atirador com escudo,
 *  para-choque de remoção de barricadas, giroflex e letreiros. Poucos draw calls (geometrias mescladas por material). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vehicle } from './vehicle';

const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g; };
function label(text: string, w: number, h: number, fg: string, font: string): THREE.Texture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
  g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class BlindadoView {
  readonly group = new THREE.Group(); readonly body = new THREE.Group(); readonly interior = new THREE.Group();
  readonly mats: THREE.Material[] = []; readonly geos: THREE.BufferGeometry[] = [];
  private lightL: THREE.MeshBasicMaterial; private lightR: THREE.MeshBasicMaterial; private brake: THREE.MeshBasicMaterial;
  private hatch: THREE.Mesh; private gun: THREE.Group; private wheels: THREE.Mesh; private dmg: THREE.MeshStandardMaterial;
  constructor(blob: THREE.Texture) {
    const paint = new THREE.MeshStandardMaterial({ color: 0x3a4044, roughness: 0.55, metalness: 0.35 }); this.dmg = paint;
    const dark = new THREE.MeshStandardMaterial({ color: 0x151719, roughness: 0.8, metalness: 0.2 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x1d2a33, roughness: 0.15, metalness: 0.6 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xd99a1e, roughness: 0.5 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x5a6066, roughness: 0.45, metalness: 0.7 });
    this.mats.push(paint, dark, glass, amber, steel);
    // casco: base retangular + chapas inclinadas (capô, laterais superiores, traseira)
    const hull = mergeGeometries([
      box(2.4, 1.05, 5.4, 0, 1.05, 0), // caixa inferior
      box(2.2, 0.75, 3.7, 0, 1.95, 0.55), // cabine/compartimento
      box(2.3, 0.22, 1.5, 0, 1.62, -1.95, -0.32), // capô inclinado
      box(2.3, 0.6, 0.18, 0, 2.0, -1.3, -0.5), // para-brisa blindado (moldura)
      box(0.16, 0.66, 3.6, 1.12, 1.92, 0.55, 0, 0.18), box(0.16, 0.66, 3.6, -1.12, 1.92, 0.55, 0, -0.18), // laterais inclinadas
      box(1.1, 0.12, 1.1, 0, 2.38, 0.6), // anel da escotilha
      box(2.5, 0.35, 0.5, 0, 0.62, 2.55), // traseira
    ]);
    const darkG = mergeGeometries([
      box(2.6, 0.25, 0.32, 0, 0.62, -2.82), box(0.18, 0.9, 0.2, 0.9, 0.85, -2.86), box(0.18, 0.9, 0.2, -0.9, 0.85, -2.86), box(2.2, 0.12, 0.2, 0, 1.18, -2.88), // lâmina/para-choque
      box(2.46, 0.3, 4.0, 0, 0.6, 0), // chassi entre rodas
      box(0.06, 0.5, 0.8, 1.21, 1.2, 2.2), box(0.06, 0.5, 0.8, -1.21, 1.2, 2.2), // portas traseiras (dobradiças)
      box(0.9, 0.9, 0.06, 0.48, 1.25, 2.72), box(0.9, 0.9, 0.06, -0.48, 1.25, 2.72), // portas traseiras
      box(0.5, 0.04, 0.12, 0.8, 1.22, -2.71), box(0.5, 0.04, 0.12, -0.8, 1.22, -2.71), // grade
    ]);
    const glassG = mergeGeometries([
      box(1.9, 0.42, 0.05, 0, 2.02, -1.33, -0.5), // para-brisa
      box(0.05, 0.28, 0.7, 1.19, 1.98, -0.5, 0, 0.18), box(0.05, 0.28, 0.7, -1.19, 1.98, -0.5, 0, -0.18), // visores dianteiros
      box(0.05, 0.22, 0.45, 1.17, 1.95, 0.9, 0, 0.18), box(0.05, 0.22, 0.45, -1.17, 1.95, 0.9, 0, -0.18), box(0.05, 0.22, 0.45, 1.17, 1.95, 1.7, 0, 0.18), box(0.05, 0.22, 0.45, -1.17, 1.95, 1.7, 0, -0.18),
    ]);
    const amberG = mergeGeometries([box(2.42, 0.14, 5.0, 0, 1.36, 0.1)]);
    const steelG = mergeGeometries([box(0.12, 0.12, 0.12, 1.05, 2.4, -0.9), box(0.12, 0.12, 0.12, -1.05, 2.4, -0.9), box(0.08, 0.06, 1.6, 1.05, 2.33, 1.2), box(0.08, 0.06, 1.6, -1.05, 2.33, 1.2)]);
    this.geos.push(hull, darkG, glassG, amberG, steelG);
    const shell = new THREE.Mesh(hull, paint); shell.castShadow = true; shell.receiveShadow = true;
    this.body.add(shell, new THREE.Mesh(darkG, dark), new THREE.Mesh(glassG, glass), new THREE.Mesh(amberG, amber), new THREE.Mesh(steelG, steel));
    // rodas (1 malha)
    const wparts: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) for (const z of [-1.75, 1.75]) { const c = new THREE.CylinderGeometry(0.56, 0.56, 0.42, 14); c.rotateZ(Math.PI / 2); c.translate(sx * 1.12, 0.56, z); wparts.push(c); }
    const wg = mergeGeometries(wparts); wparts.forEach((g) => g.dispose()); this.geos.push(wg); this.wheels = new THREE.Mesh(wg, dark); this.body.add(this.wheels);
    // letreiros
    const tx = label('UOE', 256, 96, '#f2f2f2', 'bold 76px sans-serif'), tp = label('POLÍCIA', 512, 96, '#f2f2f2', 'bold 66px sans-serif');
    const lm = new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const pm = new THREE.MeshBasicMaterial({ map: tp, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); this.mats.push(lm, pm);
    const lg = new THREE.PlaneGeometry(1.0, 0.38), pg = new THREE.PlaneGeometry(1.5, 0.28); this.geos.push(lg, pg);
    for (const s of [-1, 1]) { const d = new THREE.Mesh(lg, lm); d.position.set(s * 1.205, 1.0, -0.4); d.rotation.y = s * Math.PI / 2; this.body.add(d); const p = new THREE.Mesh(pg, pm); p.position.set(s * 1.205, 0.76, 0.9); p.rotation.y = s * Math.PI / 2; this.body.add(p); }
    const rp = new THREE.Mesh(pg, pm); rp.position.set(0, 1.62, 2.76); this.body.add(rp);
    // giroflex
    this.lightL = new THREE.MeshBasicMaterial({ color: 0x400808 }); this.lightR = new THREE.MeshBasicMaterial({ color: 0x081040 }); this.brake = new THREE.MeshBasicMaterial({ color: 0x3a0505 }); this.mats.push(this.lightL, this.lightR, this.brake);
    const lb = box(0.36, 0.12, 0.16, 0, 0, 0); this.geos.push(lb);
    const l1 = new THREE.Mesh(lb, this.lightL); l1.position.set(-0.75, 2.4, -0.95); const l2 = new THREE.Mesh(lb, this.lightR); l2.position.set(0.75, 2.4, -0.95); this.body.add(l1, l2);
    const br = mergeGeometries([box(0.3, 0.12, 0.04, 0.95, 1.5, 2.72), box(0.3, 0.12, 0.04, -0.95, 1.5, 2.72)]); this.geos.push(br); this.body.add(new THREE.Mesh(br, this.brake));
    // escotilha (tampa) e posto de atirador (escudo + arma)
    const hg = new THREE.CylinderGeometry(0.46, 0.46, 0.07, 14); this.geos.push(hg); this.hatch = new THREE.Mesh(hg, paint); this.hatch.position.set(0, 2.47, 0.6); this.body.add(this.hatch);
    this.gun = new THREE.Group(); const sg = mergeGeometries([box(1.0, 0.55, 0.06, 0, 2.75, 0.12), box(0.06, 0.55, 0.5, 0.5, 2.75, 0.35, 0, 0), box(0.06, 0.55, 0.5, -0.5, 2.75, 0.35)]); this.geos.push(sg);
    this.gun.add(new THREE.Mesh(sg, steel)); this.gun.position.set(0, 0, 0.6); this.gun.visible = false; this.gun.position.z = 0.45; this.body.add(this.gun);
    // interior (cabine)
    const dashG = mergeGeometries([box(2.0, 0.3, 0.5, 0, 1.45, -1.05), box(0.6, 0.6, 1.4, 0, 1.0, -0.3), box(2.0, 0.04, 3.4, 0, 2.3, 0.6)]); this.geos.push(dashG); this.interior.add(new THREE.Mesh(dashG, dark));
    const sw = new THREE.TorusGeometry(0.2, 0.025, 6, 18); this.geos.push(sw); const wheel = new THREE.Mesh(sw, dark); wheel.position.set(-0.55, 1.6, -0.85); wheel.rotation.x = -0.6; this.interior.add(wheel);
    this.interior.visible = false; this.body.add(this.interior);
    const bm = new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0.9 }); this.mats.push(bm);
    const bgeo = new THREE.PlaneGeometry(3.2, 6.4); bgeo.rotateX(-Math.PI / 2); this.geos.push(bgeo); const bl = new THREE.Mesh(bgeo, bm); bl.position.y = 0.04; bl.renderOrder = -1; this.group.add(bl);
    this.group.add(this.body);
  }
  update(v: Vehicle, siren: boolean, time: number, cockpit: boolean, braking: boolean, gunner = false): void {
    this.group.position.set(v.x, v.y, v.z); this.group.rotation.set(0, v.yaw, 0);
    this.body.rotation.set(v.pitch + v.slope, 0, v.roll);
    this.interior.visible = cockpit; this.hatch.position.set(gunner ? 0.55 : 0, gunner ? 2.7 : 2.47, 0.6); this.hatch.rotation.z = gunner ? 1.3 : 0; this.gun.visible = gunner;
    const ph = (time * 3.2) % 1; const a = siren && (ph < 0.12 || (ph > 0.2 && ph < 0.32)), b = siren && ((ph > 0.5 && ph < 0.62) || (ph > 0.7 && ph < 0.82));
    this.lightL.color.setHex(a ? 0xff3020 : 0x400808); this.lightR.color.setHex(b ? 0x3060ff : 0x081040); this.brake.color.setHex(braking ? 0xff2a1a : 0x3a0505);
    const d = v.damage / 100; this.dmg.color.setRGB(0.227 - d * 0.1, 0.25 - d * 0.12, 0.267 - d * 0.13).convertSRGBToLinear();
  }
  dispose(): void { this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose()); }
}
