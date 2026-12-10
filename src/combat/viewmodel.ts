/** Braços + armas em primeira pessoa (cena própria, FOV fixo, sem atravessar paredes).
 *  Animação 100% procedural: balanço, sprint, recuo com mola, recarga com troca de carregador, troca de arma. */
import * as THREE from 'three';

const std = (color: number, rough = 0.6, metal = 0.2) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
export interface GunModel { root: THREE.Group; mag: THREE.Object3D; muzzle: THREE.Object3D; slide?: THREE.Object3D; hip: THREE.Vector3; ads: THREE.Vector3; }

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b;
}
function cyl(r: number, l: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 10): THREE.Mesh {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, seg), m); c.rotation.x = Math.PI / 2; c.position.set(x, y, z); return c;
}

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private sway = new THREE.Group(); private holder = new THREE.Group();
  guns: GunModel[] = []; current = 0;
  readonly flash: THREE.Sprite; private flashT = 0;
  private recoil = { z: 0, vz: 0, rx: 0, vrx: 0, ry: 0 };
  private swapT = 1; private swapTo = -1;
  private lookLag = new THREE.Vector2();
  readonly mats: THREE.Material[] = [];

  constructor(flashTex: THREE.Texture) {
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
    this.scene.add(this.camera); this.camera.add(this.sway); this.sway.add(this.holder);
    const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x5a4a3a, 1.4); this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.2); sun.position.set(-1, 2, 1.5); this.scene.add(sun);
    const metal = std(0x2a2c2f, 0.38, 0.65), poly = std(0x1c1d1f, 0.7, 0.05), glove = std(0x1e2226, 0.85, 0), sleeve = std(0x26414a, 0.9, 0), skin = std(0xb98262, 0.7, 0), tan = std(0x4b4a42, 0.75, 0.05);
    this.mats.push(metal, poly, glove, sleeve, skin, tan);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a }); this.mats.push(dotMat);

    // PT-9 Guará (pistola fictícia)
    {
      const g = new THREE.Group();
      const slide = new THREE.Group(); slide.add(box(0.032, 0.034, 0.19, metal, 0, 0.012, -0.02), box(0.006, 0.008, 0.01, metal, 0, 0.033, -0.105), box(0.016, 0.008, 0.008, metal, 0, 0.033, 0.065));
      g.add(slide);
      g.add(box(0.03, 0.022, 0.17, poly, 0, -0.016, -0.01));
      const grip = box(0.03, 0.11, 0.045, poly, 0, -0.07, 0.045); grip.rotation.x = -0.28; g.add(grip);
      g.add(box(0.006, 0.03, 0.04, poly, 0, -0.04, -0.01));
      const mag = box(0.024, 0.02, 0.034, metal, 0, -0.125, 0.06); g.add(mag);
      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.012, -0.12); g.add(muzzle);
      // mãos: direita na empunhadura, esquerda apoiando
      const rh = new THREE.Group(); rh.add(box(0.05, 0.08, 0.06, glove, 0.006, -0.065, 0.05), box(0.06, 0.06, 0.15, sleeve, 0.05, -0.13, 0.15), box(0.02, 0.02, 0.05, glove, -0.02, -0.035, 0.01)); rh.children[1].rotation.set(0.95, -0.25, 0); g.add(rh);
      const lh = new THREE.Group(); lh.add(box(0.05, 0.07, 0.065, glove, -0.024, -0.07, 0.04), box(0.06, 0.06, 0.15, sleeve, -0.09, -0.14, 0.15)); lh.children[1].rotation.set(0.95, 0.35, 0); g.add(lh);
      this.guns.push({ root: g, mag, muzzle, slide, hip: new THREE.Vector3(0.15, -0.14, -0.48), ads: new THREE.Vector3(0, -0.037, -0.46) });
    }
    // CR-5 Tuiuiú (carabina fictícia) com mira holográfica
    {
      const g = new THREE.Group();
      g.add(box(0.045, 0.06, 0.26, metal, 0, 0, 0), box(0.05, 0.055, 0.24, tan, 0, -0.002, -0.24), cyl(0.011, 0.2, metal, 0, 0.005, -0.44));
      g.add(box(0.03, 0.012, 0.42, metal, 0, 0.036, -0.1)); // trilho
      const stock = box(0.04, 0.07, 0.2, tan, 0, -0.025, 0.22); g.add(stock); g.add(box(0.035, 0.1, 0.03, poly, 0, -0.035, 0.33));
      const grip = box(0.032, 0.09, 0.04, poly, 0, -0.07, 0.08); grip.rotation.x = -0.3; g.add(grip);
      const mag = new THREE.Group(); const mm = box(0.03, 0.12, 0.06, metal, 0, -0.08, -0.06); mm.rotation.x = 0.18; mag.add(mm); g.add(mag);
      // mira holográfica: corpo + vidro + ponto vermelho
      g.add(box(0.044, 0.006, 0.06, poly, 0, 0.046, -0.03), box(0.006, 0.044, 0.06, poly, -0.02, 0.068, -0.03), box(0.006, 0.044, 0.06, poly, 0.02, 0.068, -0.03), box(0.044, 0.006, 0.06, poly, 0, 0.09, -0.03));
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.034, 0.038), new THREE.MeshStandardMaterial({ color: 0x8fb0c0, transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.4 })); glass.position.set(0, 0.068, -0.045); g.add(glass); this.mats.push(glass.material as THREE.Material);
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0012, 8), dotMat); dot.position.set(0, 0.068, -0.044); g.add(dot);
      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.005, -0.55); g.add(muzzle);
      const rh = new THREE.Group(); rh.add(box(0.05, 0.075, 0.06, glove, 0.008, -0.07, 0.09), box(0.075, 0.075, 0.26, sleeve, 0.04, -0.11, 0.24)); rh.children[1].rotation.set(0.3, -0.2, 0); g.add(rh);
      const lh = new THREE.Group(); lh.add(box(0.06, 0.05, 0.08, glove, -0.012, -0.04, -0.26), box(0.075, 0.075, 0.3, sleeve, -0.07, -0.1, -0.1)); lh.children[1].rotation.set(0.25, 0.45, 0); g.add(lh);
      this.guns.push({ root: g, mag, muzzle, hip: new THREE.Vector3(0.14, -0.14, -0.4), ads: new THREE.Vector3(0, -0.068, -0.33) });
    }
    this.guns.forEach((gm, i) => { gm.root.visible = i === 0; gm.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.frustumCulled = false; }); this.holder.add(gm.root); });
    const fm = new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: 0xffd9a0 }); this.mats.push(fm);
    this.flash = new THREE.Sprite(fm); this.flash.scale.setScalar(0.12); this.flash.visible = false;
  }
  get gun(): GunModel { return this.guns[this.current]; }
  aspect(a: number): void { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }
  switchTo(i: number): void { if (i === this.current && this.swapTo < 0) return; this.swapTo = i; this.swapT = 0; }
  get switching(): boolean { return this.swapTo >= 0; }
  fire(kick: number): void {
    this.recoil.vz += 1.6 * kick; this.recoil.vrx += 22 * kick; this.recoil.ry = (Math.random() - 0.5) * 0.04 * kick;
    this.flashT = 0.05; this.flash.visible = true; this.flash.material.rotation = Math.random() * 6.28; this.flash.scale.setScalar(0.09 + Math.random() * 0.06);
    this.gun.muzzle.add(this.flash);
    if (this.gun.slide) this.gun.slide.position.z = 0.03;
  }
  /** aim 0..1, reload 0..1 (0 = não recarregando), move = velocidade normalizada, sprint 0..1. */
  update(dt: number, s: { aim: number; reload: number; bob: number; move: number; sprint: number; crouch: number; lookX: number; lookY: number; land: number; headBob: boolean }): void {
    // troca de arma: abaixa, troca, levanta
    if (this.swapTo >= 0) {
      this.swapT += dt / 0.4;
      if (this.swapT >= 0.5 && this.current !== this.swapTo) { this.guns[this.current].root.visible = false; this.current = this.swapTo; this.gun.root.visible = true; }
      if (this.swapT >= 1) { this.swapT = 1; this.swapTo = -1; }
    }
    const swapDip = this.swapTo >= 0 ? Math.sin(Math.min(1, this.swapT) * Math.PI) : 0;
    // mola do recuo
    const r = this.recoil;
    r.vz += (-r.z * 260 - r.vz * 22) * dt; r.z += r.vz * dt;
    r.vrx += (-r.rx * 300 - r.vrx * 24) * dt; r.rx += r.vrx * dt; r.ry *= Math.max(0, 1 - dt * 14);
    if (this.gun.slide) this.gun.slide.position.z = Math.max(0, this.gun.slide.position.z - dt * 0.6);
    this.flashT -= dt; if (this.flashT <= 0 && this.flash.visible) { this.flash.visible = false; }
    // atraso da mira (inércia ao girar)
    this.lookLag.x += (-s.lookX * 0.6 - this.lookLag.x) * Math.min(1, dt * 10);
    this.lookLag.y += (-s.lookY * 0.6 - this.lookLag.y) * Math.min(1, dt * 10);
    const g = this.gun; const p = g.hip.clone().lerp(g.ads, s.aim);
    const bobAmt = (s.headBob ? 1 : 0.35) * (1 - s.aim * 0.85) * s.move;
    const bx = Math.sin(s.bob) * 0.012 * bobAmt, by = -Math.abs(Math.cos(s.bob)) * 0.014 * bobAmt;
    this.holder.position.set(p.x + bx + this.lookLag.x * 0.02 * (1 - s.aim), p.y + by - s.land * 0.5 - swapDip * 0.25 - s.crouch * 0.01, p.z + r.z * 0.05);
    // pose de corrida + recarga
    const rl = s.reload; let rx = r.rx * 0.08 + this.lookLag.y * 0.03, ry = r.ry + this.lookLag.x * 0.04, rz = 0;
    rx -= s.sprint * 0.35; ry += s.sprint * 0.55; rz += s.sprint * 0.25;
    if (rl > 0) {
      const tilt = Math.sin(Math.min(1, rl * 1.15) * Math.PI);
      rx += -0.25 * tilt; rz += 0.6 * tilt; this.holder.position.y -= 0.05 * tilt;
      // carregador: sai (0.2–0.4), some, volta (0.55–0.8)
      const out = rl < 0.2 ? 0 : rl < 0.4 ? (rl - 0.2) / 0.2 : rl < 0.55 ? 1 : rl < 0.8 ? 1 - (rl - 0.55) / 0.25 : 0;
      g.mag.position.y = -out * 0.25; g.mag.visible = out < 0.95;
    } else { g.mag.position.y = 0; g.mag.visible = true; }
    this.holder.rotation.set(rx, ry, rz);
  }
  dispose(): void { this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); this.mats.forEach((m) => m.dispose()); }
}
