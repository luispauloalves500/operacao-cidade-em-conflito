/** Braços + armas em primeira pessoa (cena própria, FOV fixo, sem atravessar paredes).
 *  Animação 100% procedural: balanço, sprint, recuo com mola, recarga com troca de carregador, troca de arma. */
import * as THREE from 'three';
import { buildPistol, buildCarbine, type Mats } from './gunmodels';

const std = (color: number, rough = 0.6, metal = 0.2) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
export interface GunModel { stock?: THREE.Object3D; root: THREE.Group; mag: THREE.Object3D; muzzle: THREE.Object3D; slide?: THREE.Object3D; hip: THREE.Vector3; ads: THREE.Vector3; /** CP10 */ pump?: THREE.Object3D; shell?: THREE.Object3D; }

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private sway = new THREE.Group(); private holder = new THREE.Group();
  guns: GunModel[] = []; current = 0;
  readonly flash: THREE.Sprite; private flashT = 0;
  private recoil = { z: 0, vz: 0, rx: 0, vrx: 0, ry: 0 };
  private swapT = 1; private swapTo = -1;
  private lookLag = new THREE.Vector2();
  /** CP10: estado legível da animação (testes/smoke): recuo da telha, cartucho visível, carregador fora, ferrolho */
  anim = { pumpZ: 0, shellVis: false, shellY: 0, magOut: 0, rack: 0, bolt: 0, pumps: 0 }; private pumpWas = 0; private bolt = 0;
  readonly mats: THREE.Material[] = [];

  constructor(flashTex: THREE.Texture) {
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
    this.scene.add(this.camera); this.camera.add(this.sway); this.sway.add(this.holder);
    const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x5a4a3a, 1.4); this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.2); sun.position.set(-1, 2, 1.5); this.scene.add(sun);
    const metal = std(0x2b2d30, 0.36, 0.7), poly = std(0x1d1e20, 0.72, 0.05), dark = std(0x121315, 0.6, 0.4), tan = std(0x4e4b40, 0.78, 0.05);
    const glove = std(0x24282c, 0.88, 0), knuckle = std(0x33383c, 0.6, 0.05), sleeve = std(0x30353a, 0.92, 0), cuff = std(0x191b1d, 0.8, 0);
    // v0.7.4: texturas procedurais — manga em rip-stop (trama quadriculada + costura) e luva tática (pespontos, palma emborrachada)
    sleeve.map = fabricTex('ripstop'); glove.map = fabricTex('glove'); knuckle.map = glove.map; cuff.map = fabricTex('ripstop');
    const glass = new THREE.MeshStandardMaterial({ color: 0x8fb0c0, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.4, depthWrite: false });
    const dot = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    this.mats.push(metal, poly, dark, tan, glove, knuckle, sleeve, cuff, glass, dot);
    const M: Mats = { metal, poly, dark, tan, glass, dot, arms: { glove, knuckle, sleeve, cuff } }; this.armMats = { sleeve, glove };
    // PT-9 Guará (pistola fictícia) e CR-5 Tuiuiú (carabina fictícia) — modelos em gunmodels.ts
    const pt = buildPistol(M);
    this.guns.push({ root: pt.root, mag: pt.mag, muzzle: pt.muzzle, slide: pt.slide, hip: new THREE.Vector3(0.095, -0.1, -0.3), ads: new THREE.Vector3(0, -0.0365, -0.3) });
    const cr = buildCarbine(M);
    this.guns.push({ root: cr.root, stock: cr.stock, mag: cr.mag, muzzle: cr.muzzle, hip: new THREE.Vector3(0.14, -0.13, -0.36), ads: new THREE.Vector3(0, -0.068, -0.3) });
    // SM-7 Carcará (submetralhadora fictícia) e ET-1 Sabiá (menos letal: corpo amarelo de alta visibilidade)
    const sm = buildCarbine(M, true);
    this.guns.push({ root: sm.root, stock: sm.stock, mag: sm.mag, muzzle: sm.muzzle, hip: new THREE.Vector3(0.13, -0.125, -0.33), ads: new THREE.Vector3(0, -0.068, -0.27) });
    const yellow = std(0xd9b21e, 0.5, 0.05); this.mats.push(yellow);
    const et = buildPistol({ ...M, metal: yellow });
    this.guns.push({ root: et.root, mag: et.mag, muzzle: et.muzzle, slide: et.slide, hip: new THREE.Vector3(0.095, -0.1, -0.3), ads: new THREE.Vector3(0, -0.0365, -0.3) });
    // CP09: M12 Tática (espingarda de bombeamento): corpo da carabina sem carregador + cano grosso, tubo e telha (pump)
    const sg = buildCarbine(M); sg.mag.visible = false;
    { const bm = new THREE.CylinderGeometry(0.0115, 0.0115, 0.44, 12), tm = new THREE.CylinderGeometry(0.0105, 0.0105, 0.36, 12), pm = new THREE.CylinderGeometry(0.02, 0.02, 0.12, 12);
      const b = new THREE.Mesh(bm, M.dark); b.rotation.x = Math.PI / 2; b.position.set(0, 0.012, -0.36); const t = new THREE.Mesh(tm, M.metal); t.rotation.x = Math.PI / 2; t.position.set(0, -0.016, -0.31);
      const pu = new THREE.Mesh(pm, M.poly); pu.rotation.x = Math.PI / 2; pu.position.set(0, -0.012, -0.27); sg.root.add(b, t, pu); sg.muzzle.position.z -= 0.06;
      // CP10: cartucho (vermelho, base de latão) que sobe até a janela de alimentação na recarga cartucho a cartucho
      const shell = new THREE.Group(); const red = new THREE.MeshBasicMaterial({ color: 0xd8322a }), brass = new THREE.MeshBasicMaterial({ color: 0xd9ad45 }); // sem luz: o cartucho fica legível junto à arma this.mats.push(red, brass);
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.056, 10), red); const base = new THREE.Mesh(new THREE.CylinderGeometry(0.0118, 0.0118, 0.013, 10), brass); base.position.y = -0.03; shell.add(hull, base);
      shell.rotation.set(Math.PI / 2, 0, 0); shell.position.set(-0.06, -0.03, 0.02); shell.scale.setScalar(1.4); // CP10: ao lado da janela de alimentação (perto da câmera), visível na tela
      shell.visible = false; sg.root.add(shell);
      this.guns.push({ root: sg.root, stock: sg.stock, mag: sg.mag, muzzle: sg.muzzle, pump: pu, shell, hip: new THREE.Vector3(0.14, -0.13, -0.36), ads: new THREE.Vector3(0, -0.07, -0.3) }); }
    this.guns.forEach((gm, i) => { gm.root.visible = i === 0; gm.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.frustumCulled = false; }); this.holder.add(gm.root); });
    const fm = new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: 0xffd9a0 }); this.mats.push(fm);
    this.flash = new THREE.Sprite(fm); this.flash.scale.setScalar(0.12); this.flash.visible = false;
  }
  get gun(): GunModel { return this.guns[this.current]; }
  aspect(a: number): void { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }
  switchTo(i: number): void { if (i === this.current && this.swapTo < 0) return; this.swapTo = i; this.swapT = 0; }
  /** Troca imediata (sem animação) — ao equipar no armário. */
  setGun(i: number): void { this.guns.forEach((g, k) => (g.root.visible = k === i)); this.current = i; this.swapTo = -1; this.swapT = 1; }
  get switching(): boolean { return this.swapTo >= 0; }
  fire(kick: number): void {
    this.recoil.vz += 1.6 * kick; this.recoil.vrx += 22 * kick; this.recoil.ry = (Math.random() - 0.5) * 0.04 * kick;
    this.flashT = 0.05; this.flash.visible = true; this.flash.material.rotation = Math.random() * 6.28; this.flash.scale.setScalar(0.09 + Math.random() * 0.06);
    this.gun.muzzle.add(this.flash);
    if (this.gun.slide) this.gun.slide.position.z = 0.03;
    this.bolt = 1; // CP10: ferrolho/coronha recuam um pouco a cada tiro
  }
  /** aim 0..1, reload 0..1 (0 = não recarregando), move = velocidade normalizada, sprint 0..1. */
  update(dt: number, s: { aim: number; reload: number; pump?: number; shell?: boolean; bob: number; move: number; sprint: number; crouch: number; lookX: number; lookY: number; land: number; headBob: boolean }): void {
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
    const A = this.anim; A.shellVis = false; A.magOut = 0; A.rack = 0;
    this.bolt = Math.max(0, this.bolt - dt * 9); A.bolt = this.bolt; this.holder.position.z += this.bolt * 0.012; rx += this.bolt * 0.02;
    if (rl > 0 && s.shell) {
      // CP10: espingarda — gira a arma para mostrar a janela, cartucho sobe e entra no tubo (um por ciclo)
      rz += 0.42; rx += -0.12; this.holder.position.y -= 0.03; this.holder.position.x -= 0.02;
      const k = Math.min(1, rl / 0.7); const push = rl > 0.55 ? Math.sin(Math.min(1, (rl - 0.55) / 0.45) * Math.PI) : 0; rx += push * 0.04;
      if (g.shell) { g.shell.visible = rl < 0.8; g.shell.position.y = -0.03 + k * 0.035; g.shell.position.x = -0.06 + k * 0.035; A.shellVis = g.shell.visible; A.shellY = g.shell.position.y; }
      g.mag.visible = false;
    } else if (rl > 0) {
      const tilt = Math.sin(Math.min(1, rl * 1.15) * Math.PI);
      rx += -0.28 * tilt; rz += 0.7 * tilt; this.holder.position.y -= 0.06 * tilt;
      // CP10: carregador cai com giro (0.2–0.4), some, o novo entra com tranco (0.55–0.8) e o ferrolho é puxado (0.82–0.98)
      const out = rl < 0.2 ? 0 : rl < 0.4 ? (rl - 0.2) / 0.2 : rl < 0.55 ? 1 : rl < 0.8 ? 1 - (rl - 0.55) / 0.25 : 0;
      g.mag.position.y = -out * 0.32; g.mag.position.z = out * 0.04; g.mag.rotation.x = out * 0.5; g.mag.visible = out < 0.95; A.magOut = out;
      const seat = rl > 0.76 && rl < 0.82 ? Math.sin(((rl - 0.76) / 0.06) * Math.PI) : 0; this.holder.position.y += seat * 0.012;
      const rack = rl > 0.82 && rl < 0.98 ? Math.sin(((rl - 0.82) / 0.16) * Math.PI) : 0; A.rack = rack; this.holder.position.z += rack * 0.035; ry -= rack * 0.12; rz -= rack * 0.15;
      if (g.slide) g.slide.position.z = Math.max(g.slide.position.z, rack * 0.03);
    } else { g.mag.position.y = 0; g.mag.position.z = 0; g.mag.rotation.x = 0; g.mag.visible = !g.pump; }
    if (g.shell && !(rl > 0 && s.shell)) g.shell.visible = false;
    // CP10: bombeamento — telha vai para trás e volta; a arma sobe um pouco
    const pp = s.pump ?? 0; if (g.pump) { const z = pp > 0 ? Math.sin(pp * Math.PI) * 0.075 : 0; g.pump.position.z = -0.27 + z; A.pumpZ = z; rx += z * 0.6; if (pp > 0 && this.pumpWas === 0) A.pumps++; } else A.pumpZ = 0; this.pumpWas = pp;
    this.holder.rotation.set(rx, ry, rz);
    if (g.stock) g.stock.visible = s.aim < 0.6; // coronha encostada no rosto: fora do quadro na mira
  }
  private armMats!: { sleeve: THREE.MeshStandardMaterial; glove: THREE.MeshStandardMaterial };
  /** CP06: cor da manga (roupa/farda) e das luvas (personalização). */
  setArms(sleeve: number, glove: number): void { this.armMats.sleeve.color.setHex(sleeve); this.armMats.glove.color.setHex(glove); }
  dispose(): void { this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); this.mats.forEach((m) => m.dispose()); }
}

/** v0.7.4: textura procedural de tecido para os braços em primeira pessoa (sem asset externo). */
function fabricTex(kind: 'ripstop' | 'glove'): THREE.CanvasTexture {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d')!;
  let seed = kind === 'glove' ? 3 : 11; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  x.fillStyle = '#e6e6e6'; x.fillRect(0, 0, S, S);
  if (kind === 'ripstop') {
    for (let i = 0; i < S; i += 2) { x.fillStyle = 'rgba(0,0,0,0.06)'; x.fillRect(0, i, S, 1); x.fillRect(i, 0, 1, S); }
    for (let i = 0; i < S; i += 16) { x.fillStyle = 'rgba(0,0,0,0.16)'; x.fillRect(0, i, S, 1); x.fillRect(i, 0, 1, S); }
    x.fillStyle = 'rgba(0,0,0,0.22)'; for (let i = 0; i < S; i += 6) x.fillRect(i, S * 0.7, 3, 1);
  } else {
    for (let i = 0; i < 1600; i++) { const v = r() < 0.5 ? 0 : 255; x.fillStyle = `rgba(${v},${v},${v},0.08)`; x.fillRect(r() * S, r() * S, 2, 2); }
    x.fillStyle = 'rgba(0,0,0,0.3)'; for (let k = 0; k < 4; k++) { for (let i = 0; i < S; i += 5) x.fillRect(k * 32 + 2, i, 1, 3); }
    x.fillStyle = 'rgba(255,255,255,0.12)'; for (let k = 0; k < 4; k++) x.fillRect(k * 32 + 6, 14, 20, 16);
  }
  for (let i = 0; i < 900; i++) { const v = r() < 0.5 ? 0 : 255; x.fillStyle = `rgba(${v},${v},${v},0.05)`; x.fillRect(r() * S, r() * S, 1, 1); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(2, 2); return t;
}
