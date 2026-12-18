/** Braços + armas em primeira pessoa (cena própria, FOV fixo, sem atravessar paredes).
 *  Animação 100% procedural: balanço, sprint, recuo com mola, recarga com troca de carregador, troca de arma. */
import * as THREE from 'three';
import { buildPistol, buildCarbine, buildShotgun, M12_GEO, type Mats } from './gunmodels';
import { m12Hand, magHand, approach, M12_HAND, type MagPhase } from './m12anim';

const std = (color: number, rough = 0.6, metal = 0.2) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
export interface GunModel { stock?: THREE.Object3D; root: THREE.Group; mag: THREE.Object3D; muzzle: THREE.Object3D; slide?: THREE.Object3D; hip: THREE.Vector3; ads: THREE.Vector3; /** CP10 */ pump?: THREE.Object3D; shell?: THREE.Object3D; /** v1.0.0 */ lhand?: THREE.Object3D; /** v1.1.0 */ kind?: 'pistol' | 'carbine' | 'shotgun'; }

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private sway = new THREE.Group(); private holder = new THREE.Group();
  guns: GunModel[] = []; current = 0;
  readonly flash: THREE.Sprite; private flashT = 0;
  private recoil = { z: 0, vz: 0, rx: 0, vrx: 0, ry: 0 };
  private swapT = 1; private swapTo = -1;
  private lookLag = new THREE.Vector2(); private idleT = 0; private sprintBlend = 0;
  /** CP10: estado legível da animação (testes/smoke): recuo da telha, cartucho visível, carregador fora, ferrolho */
  anim = { pumpZ: 0, shellVis: false, shellY: 0, magOut: 0, rack: 0, bolt: 0, pumps: 0, /** v1.0.0: mão esquerda da M12 */ hand: 0, handY: 0, handZ: 0, push: 0, fetch: 0, /** v1.1.0: mão esquerda na troca de carregador */ magHand: 0, magPhase: 'idle' as MagPhase, /** v1.3.0 */ breath: 0, sprintBlend: 0, swapDip: 0 }; private handBlend = 0; private pumpWas = 0; private bolt = 0;
  readonly mats: THREE.Material[] = [];

  constructor(flashTex: THREE.Texture) {
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
    this.scene.add(this.camera); this.camera.add(this.sway); this.sway.add(this.holder);
    const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x5a4a3a, 1.4); this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.2); sun.position.set(-1, 2, 1.5); this.scene.add(sun);
    const metal = std(0x32363d, 0.25, 0.86), poly = std(0x1b1d20, 0.78, 0.06), dark = std(0x101215, 0.55, 0.48), tan = std(0x524e42, 0.76, 0.06);
    const glove = std(0x24282c, 0.88, 0), knuckle = std(0x33383c, 0.6, 0.05), sleeve = std(0x30353a, 0.92, 0), cuff = std(0x191b1d, 0.8, 0);
    // v0.7.4: texturas procedurais — manga em rip-stop (trama quadriculada + costura) e luva tática (pespontos, palma emborrachada)
    sleeve.map = fabricTex('ripstop'); glove.map = fabricTex('glove'); knuckle.map = glove.map; cuff.map = fabricTex('ripstop');
    const glass = new THREE.MeshStandardMaterial({ color: 0x8fb0c0, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.4, depthWrite: false });
    const dot = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    this.mats.push(metal, poly, dark, tan, glove, knuckle, sleeve, cuff, glass, dot);
    const M: Mats = { metal, poly, dark, tan, glass, dot, arms: { glove, knuckle, sleeve, cuff } }; this.armMats = { sleeve, glove };
    // PT-9 Guará (pistola fictícia) e CR-5 Tuiuiú (carabina fictícia) — modelos em gunmodels.ts
    const pt = buildPistol(M);
    this.guns.push({ root: pt.root, mag: pt.mag, muzzle: pt.muzzle, slide: pt.slide, lhand: pt.lhand, kind: 'pistol', hip: new THREE.Vector3(0.095, -0.1, -0.3), ads: new THREE.Vector3(0, -0.0365, -0.3) });
    const cr = buildCarbine(M);
    this.guns.push({ root: cr.root, stock: cr.stock, mag: cr.mag, muzzle: cr.muzzle, lhand: cr.lhand, kind: 'carbine', hip: new THREE.Vector3(0.14, -0.13, -0.36), ads: new THREE.Vector3(0, -0.068, -0.3) });
    // SM-7 Carcará (submetralhadora fictícia) e ET-1 Sabiá (menos letal: corpo amarelo de alta visibilidade)
    const sm = buildCarbine(M, true);
    this.guns.push({ root: sm.root, stock: sm.stock, mag: sm.mag, muzzle: sm.muzzle, lhand: sm.lhand, kind: 'carbine', hip: new THREE.Vector3(0.13, -0.125, -0.33), ads: new THREE.Vector3(0, -0.068, -0.27) });
    const yellow = std(0xd9b21e, 0.5, 0.05); this.mats.push(yellow);
    const arcBlue = new THREE.MeshBasicMaterial({ color: 0x38d6ff }); this.mats.push(arcBlue);
    const et = buildPistol({ ...M, metal: yellow, dot: arcBlue });
    this.guns.push({ root: et.root, mag: et.mag, muzzle: et.muzzle, slide: et.slide, lhand: et.lhand, kind: 'pistol', hip: new THREE.Vector3(0.095, -0.1, -0.3), ads: new THREE.Vector3(0, -0.0365, -0.3) });
    // v1.0.0: M12 Tática com corpo próprio (buildShotgun): tubo-carregador, telha com nervuras, cano longo com protetor térmico e mão esquerda que leva cada cartucho à janela
    { const sg = buildShotgun(M); this.mats.push(...sg.mats);
      this.guns.push({ root: sg.root, stock: sg.stock, mag: sg.mag, muzzle: sg.muzzle, pump: sg.pump, shell: sg.shell, lhand: sg.lhand, kind: 'shotgun', hip: new THREE.Vector3(0.14, -0.125, -0.36), ads: new THREE.Vector3(0, -M12_GEO.sightY, -0.3) }); }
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
    this.idleT += dt; this.sprintBlend += (s.sprint - this.sprintBlend) * Math.min(1, dt * 9);
    // mola do recuo
    const r = this.recoil;
    r.vz += (-r.z * 260 - r.vz * 22) * dt; r.z += r.vz * dt;
    r.vrx += (-r.rx * 300 - r.vrx * 24) * dt; r.rx += r.vrx * dt; r.ry *= Math.max(0, 1 - dt * 14);
    if (this.gun.slide) this.gun.slide.position.z = Math.max(0, this.gun.slide.position.z - dt * 0.6);
    this.flashT -= dt; if (this.flashT <= 0 && this.flash.visible) { this.flash.visible = false; }
    // atraso da mira (inércia ao girar)
    this.lookLag.x += (-s.lookX * 0.6 - this.lookLag.x) * Math.min(1, dt * 10);
    this.lookLag.y += (-s.lookY * 0.6 - this.lookLag.y) * Math.min(1, dt * 10);
    const g = this.gun; const aimE = s.aim * s.aim * (3 - 2 * s.aim); const p = g.hip.clone().lerp(g.ads, aimE);
    const breathAmp = (1 - aimE * 0.78) * (1 - s.move * 0.5);
    const brX = Math.sin(this.idleT * 1.35) * 0.0022 * breathAmp, brY = Math.sin(this.idleT * 2.7) * 0.0026 * breathAmp;
    const bobAmt = (s.headBob ? 1 : 0.35) * (1 - aimE * 0.88) * s.move * (1 + this.sprintBlend * 0.45);
    const bx = Math.sin(s.bob) * 0.013 * bobAmt + brX, by = -Math.abs(Math.cos(s.bob)) * 0.015 * bobAmt + brY;
    this.holder.position.set(p.x + bx + this.lookLag.x * 0.022 * (1 - aimE), p.y + by - s.land * 0.5 - swapDip * 0.24 - s.crouch * 0.012, p.z + r.z * 0.05);
    // pose de corrida suave + recarga + troca de arma
    const rl = s.reload; let rx = r.rx * 0.08 + this.lookLag.y * 0.032 - swapDip * 0.32, ry = r.ry + this.lookLag.x * 0.042, rz = -swapDip * 0.18;
    rx -= this.sprintBlend * 0.36; ry += this.sprintBlend * 0.58; rz += this.sprintBlend * 0.28 + Math.sin(s.bob) * 0.04 * this.sprintBlend;
    const A = this.anim; A.shellVis = false; A.magOut = 0; A.rack = 0; A.push = 0; A.fetch = 0; A.magHand = 0; A.magPhase = 'idle'; A.breath = brY; A.sprintBlend = this.sprintBlend; A.swapDip = swapDip;
    this.bolt = Math.max(0, this.bolt - dt * 9); A.bolt = this.bolt; this.holder.position.z += this.bolt * 0.012; rx += this.bolt * 0.02;
    if (rl > 0 && s.shell) {
      // v1.0.0: espingarda — arma sobe e gira mostrando a janela de baixo; a mão esquerda busca o cartucho e o empurra para dentro
      rz -= 0.42; rx -= 0.06; ry += 0.12; this.holder.position.y += 0.045; this.holder.position.x -= 0.035; this.holder.position.z -= 0.04;
      const hp = m12Hand(rl); rx += hp.push * 0.03; A.push = hp.push; A.fetch = hp.fetch;
      if (g.shell) { g.shell.visible = hp.shellVis; g.shell.position.set(M12_HAND.shell[0] * (1 - hp.push), M12_HAND.shell[1] + hp.push * M12_HAND.pushUp, M12_HAND.shell[2]); A.shellVis = g.shell.visible; A.shellY = g.shell.position.y; }
      g.mag.visible = false;
    } else if (rl > 0) {
      // v1.1.0: recarga com a mão esquerda visível puxando o carregador gasto, trazendo o novo e puxando o ferrolho
      const tilt = Math.sin(Math.min(1, rl * 1.1) * Math.PI);
      rx += 0.14 * tilt; rz -= 0.34 * tilt; this.holder.position.y += 0.045 * tilt; this.holder.position.x -= 0.025 * tilt;
      const mh = magHand(rl, g.kind === 'pistol' ? 'pistol' : 'carbine');
      const out = mh.magOut;
      g.mag.position.y = -out * 0.28; g.mag.position.z = out * 0.035; g.mag.rotation.x = out * 0.38; g.mag.visible = out < 0.96; A.magOut = out;
      const seat = rl > 0.76 && rl < 0.82 ? Math.sin(((rl - 0.76) / 0.06) * Math.PI) : 0; this.holder.position.y += seat * 0.012;
      const rack = mh.rack; A.rack = rack; this.holder.position.z += rack * 0.035; ry -= rack * 0.1; rz -= rack * 0.12;
      if (g.slide) g.slide.position.z = Math.max(g.slide.position.z, rack * 0.03);
      if (g.lhand && g.kind !== 'shotgun') {
        g.lhand.position.set(mh.dx, mh.dy, mh.dz); g.lhand.rotation.set(mh.rx, 0, mh.rz);
        A.magHand = 1; A.magPhase = mh.phase; A.handY = mh.dy; A.handZ = mh.dz;
      }
    } else {
      g.mag.position.y = 0; g.mag.position.z = 0; g.mag.rotation.x = 0; g.mag.visible = !g.pump;
      if (g.lhand && g.kind !== 'shotgun') { g.lhand.position.set(0, 0, 0); g.lhand.rotation.set(0, 0, 0); }
    }
    if (g.shell && !(rl > 0 && s.shell)) g.shell.visible = false;
    // CP10: bombeamento — telha vai para trás e volta; a arma sobe um pouco
    const pp = s.pump ?? 0; if (g.pump) { const z = pp > 0 ? Math.sin(pp * Math.PI) * 0.075 : 0; g.pump.position.z = M12_GEO.pumpZ + z; A.pumpZ = z; rx += z * 0.6; if (pp > 0 && this.pumpWas === 0) A.pumps++; } else A.pumpZ = 0; this.pumpWas = pp;
    if (g.lhand && g.kind === 'shotgun') { // mão esquerda: na telha (acompanha o bombeamento) ↔ na janela de alimentação (recarga), com ida ao cinto entre cartuchos
      const shellRl = rl > 0 && !!s.shell; this.handBlend = approach(this.handBlend, shellRl ? 1 : 0, dt); const k = this.handBlend, e = k * k * (3 - 2 * k);
      const hp = shellRl ? m12Hand(rl) : { fetch: 0, push: 0 }; const R = M12_HAND.rest, Pt = M12_HAND.port, F = M12_HAND.fetch;
      const x = R[0] + (Pt[0] - R[0]) * e + F[0] * hp.fetch * e, y = R[1] + (Pt[1] - R[1]) * e + F[1] * hp.fetch * e + hp.push * 0.012 * e, z = R[2] + (Pt[2] - R[2]) * e + F[2] * hp.fetch * e + (g.pump ? g.pump.position.z - M12_GEO.pumpZ : 0) * (1 - e);
      g.lhand.position.set(x, y, z); g.lhand.rotation.set(0.25 * e, 0, -0.55 * e); A.hand = e; A.handY = y; A.handZ = z;
      if (g.shell && e < 0.6) g.shell.visible = false; if (g.shell) A.shellVis = g.shell.visible;
    }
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
