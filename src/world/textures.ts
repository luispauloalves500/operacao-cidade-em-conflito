/** Texturas procedurais geradas em canvas no carregamento: zero download de imagens.
 *  Cada material ganha mapa de cor + normal (derivado da altura) e, nas fachadas, rugosidade (vidro reflete o céu). */
import * as THREE from 'three';
import { Rng } from '../util/rng';
import { SIGN_TEXTS } from './layout';

type Ctx = CanvasRenderingContext2D;
function canvas(w: number, h = w): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}
const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/** Ruído suave: grade aleatória pequena ampliada com interpolação, várias oitavas. */
function noise(ctx: Ctx, w: number, h: number, rng: Rng, base: [number, number, number], amp: number, octaves = 4, alpha = 1): void {
  for (let o = 0; o < octaves; o++) {
    const cells = 4 << o; const [c, x] = canvas(cells);
    const img = x.createImageData(cells, cells);
    for (let i = 0; i < cells * cells; i++) {
      const v = (rng.next() - 0.5) * amp;
      img.data[i * 4] = base[0] + v; img.data[i * 4 + 1] = base[1] + v; img.data[i * 4 + 2] = base[2] + v; img.data[i * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    ctx.globalAlpha = o === 0 ? alpha : alpha / (o + 1);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(c, 0, 0, w, h);
  }
  ctx.globalAlpha = 1;
}
function speckle(ctx: Ctx, w: number, h: number, rng: Rng, n: number, cols: string[], size = 1.5): void {
  for (let i = 0; i < n; i++) { ctx.fillStyle = rng.pick(cols); const s = rng.range(0.5, size); ctx.fillRect(rng.range(0, w), rng.range(0, h), s, s); }
}
/** Gera normal map a partir da luminância de um canvas de altura. */
function normalFromHeight(src: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = src.width, h = src.height; const sd = src.getContext('2d')!.getImageData(0, 0, w, h).data;
  const [c, x] = canvas(w, h); const out = x.createImageData(w, h);
  const H = (i: number, j: number) => sd[(((j + h) % h) * w + ((i + w) % w)) * 4] / 255;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (H(i + 1, j) - H(i - 1, j)) * strength, dy = (H(i, j + 1) - H(i, j - 1)) * strength;
    const l = Math.hypot(dx, dy, 1); const k = (j * w + i) * 4;
    out.data[k] = (-dx / l * 0.5 + 0.5) * 255; out.data[k + 1] = (dy / l * 0.5 + 0.5) * 255; out.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; out.data[k + 3] = 255;
  }
  x.putImageData(out, 0, 0); return c;
}
function tex(c: HTMLCanvasElement, srgb: boolean, aniso: number, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
export interface TexSet { map: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture; /** v0.7.2: máscara das janelas acesas à noite */ emissiveMap?: THREE.Texture; }
export interface CityTextures {
  asphalt: TexSet; sidewalk: TexSet; plaster: TexSet; brick: TexSet; shop: TexSet; roof: TexSet; signs: THREE.Texture; hole: THREE.Texture; flash: THREE.Texture; dispose(): void;
}

export function makeCityTextures(aniso: number, normals: boolean, S = 512): CityTextures {
  const rng = new Rng(77);
  const all: THREE.Texture[] = [];
  const T = (c: HTMLCanvasElement, srgb: boolean, rep = true) => { const t = tex(c, srgb, aniso, rep); all.push(t); return t; };
  const N = (h: HTMLCanvasElement, s: number) => (normals ? T(normalFromHeight(h, s), false) : undefined);

  // ASFALTO (1 repetição = 8 m)
  const [a, ax] = canvas(S); noise(ax, S, S, rng, [72, 72, 74], 40, 5);
  speckle(ax, S, S, rng, 9000, ['#5a5a5c', '#8a8a88', '#3c3c3e', '#9a9690'], 1.6);
  ax.strokeStyle = 'rgba(25,25,25,0.55)'; ax.lineWidth = 1.2;
  for (let i = 0; i < 14; i++) { ax.beginPath(); let x = rng.range(0, S), y = rng.range(0, S); ax.moveTo(x, y); for (let k = 0; k < 8; k++) { x += rng.range(-22, 22); y += rng.range(-22, 22); ax.lineTo(x, y); } ax.stroke(); }
  for (let i = 0; i < 6; i++) { const g = ax.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, 'rgba(20,20,22,0.35)'); g.addColorStop(1, 'rgba(20,20,22,0)'); ax.save(); ax.translate(rng.range(0, S), rng.range(0, S)); ax.scale(rng.range(20, 60), rng.range(14, 40)); ax.fillStyle = g; ax.beginPath(); ax.arc(0, 0, 1, 0, 7); ax.fill(); ax.restore(); }
  const asphalt: TexSet = { map: T(a, true), normalMap: N(a, 2.2) };

  // CALÇADA: placas de concreto 1 m (1 repetição = 4 m)
  const [sw, sx] = canvas(S); noise(sx, S, S, rng, [158, 154, 146], 34, 5);
  speckle(sx, S, S, rng, 5000, ['#8d8a84', '#b9b4aa', '#77736d'], 1.4);
  const [swH, shx] = canvas(S); shx.fillStyle = '#fff'; shx.fillRect(0, 0, S, S);
  const cell = S / 4;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    sx.fillStyle = rgb(0, 0, 0, rng.range(0, 0.12)); sx.fillRect(i * cell, j * cell, cell, cell);
    if (rng.chance(0.25)) { sx.strokeStyle = 'rgba(40,38,35,0.5)'; sx.beginPath(); sx.moveTo(i * cell + rng.range(0, cell), j * cell); sx.lineTo(i * cell + rng.range(0, cell), (j + 1) * cell); sx.stroke(); }
  }
  sx.strokeStyle = 'rgba(55,52,48,0.85)'; shx.strokeStyle = '#000'; sx.lineWidth = shx.lineWidth = 3;
  for (let k = 0; k <= 4; k++) { for (const c of [sx, shx]) { c.beginPath(); c.moveTo(k * cell, 0); c.lineTo(k * cell, S); c.moveTo(0, k * cell); c.lineTo(S, k * cell); c.stroke(); } }
  const sidewalk: TexSet = { map: T(sw, true), normalMap: N(swH, 3) };

  // FACHADA REBOCADA: célula = 1 janela (3,2 m × 3 m); 2×2 variações (grade, cortina, veneziana)
  const facade = (brick: boolean): TexSet => {
    const [c, x] = canvas(S); const [hC, hx] = canvas(S); const [rC, rx] = canvas(S); const [eC, ex] = canvas(S);
    const half = S / 2; ex.fillStyle = '#000'; ex.fillRect(0, 0, S, S);
    if (brick) {
      x.fillStyle = '#bdb3a8'; x.fillRect(0, 0, S, S); hx.fillStyle = '#000'; hx.fillRect(0, 0, S, S);
      const bw = S / 16, bh = S / 24;
      for (let j = 0; j < 24; j++) for (let i = -1; i < 17; i++) {
        const ox = (j % 2) * bw / 2; const v = rng.range(-18, 18);
        x.fillStyle = rgb(196 + v, 104 + v * 0.6, 62 + v * 0.4); x.fillRect(i * bw + ox + 1.5, j * bh + 1.5, bw - 3, bh - 3);
        hx.fillStyle = '#fff'; hx.fillRect(i * bw + ox + 1.5, j * bh + 1.5, bw - 3, bh - 3);
      }
      noise(x, S, S, rng, [128, 128, 128], 60, 3, 0.18);
    } else {
      noise(x, S, S, rng, [236, 232, 224], 26, 5); hx.fillStyle = '#808080'; hx.fillRect(0, 0, S, S); noise(hx, S, S, rng, [128, 128, 128], 50, 5, 0.6);
    }
    rx.fillStyle = '#f0f0f0'; rx.fillRect(0, 0, S, S); // rugosidade alta (fosco)
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const ox = i * half, oy = j * half; const ww = half * 0.42, wh = half * 0.5; const wx = ox + (half - ww) / 2, wy = oy + half * 0.2;
      // escorrimento de sujeira sob a janela
      const g = x.createLinearGradient(0, wy + wh, 0, oy + half); g.addColorStop(0, 'rgba(60,55,45,0.35)'); g.addColorStop(1, 'rgba(60,55,45,0)');
      x.fillStyle = g; x.fillRect(wx + 4, wy + wh, ww - 8, oy + half - wy - wh);
      // moldura / peitoril
      if (!brick) { x.fillStyle = '#f4f1ea'; x.fillRect(wx - 6, wy - 6, ww + 12, wh + 14); x.fillStyle = '#d8d2c6'; x.fillRect(wx - 9, wy + wh + 4, ww + 18, 7); }
      hx.fillStyle = '#202020'; hx.fillRect(wx, wy, ww, wh);
      // vidro: gradiente escuro azulado + reflexo
      const gg = x.createLinearGradient(wx, wy, wx + ww, wy + wh); gg.addColorStop(0, '#2b3a46'); gg.addColorStop(0.5, '#4d6272'); gg.addColorStop(1, '#1b252d');
      x.fillStyle = gg; x.fillRect(wx, wy, ww, wh);
      rx.fillStyle = '#1a1a1a'; rx.fillRect(wx, wy, ww, wh);
      // v0.7.2: janela em vão recuado (sombra no alto e na lateral), verga e peitoril salientes no tijolo
      x.fillStyle = 'rgba(10,12,16,0.45)'; x.fillRect(wx, wy, ww, 9); x.fillRect(wx, wy, 6, wh);
      if (brick) { x.fillStyle = '#cdc4b4'; x.fillRect(wx - 10, wy - 14, ww + 20, 10); x.fillRect(wx - 10, wy + wh + 2, ww + 20, 9); hx.fillStyle = '#ffffff'; hx.fillRect(wx - 10, wy - 14, ww + 20, 10); hx.fillRect(wx - 10, wy + wh + 2, ww + 20, 9); }
      // máscara de luz: vidro (luz quente), cortina filtra
      const eg = ex.createLinearGradient(0, wy, 0, wy + wh); eg.addColorStop(0, '#d8d8d8'); eg.addColorStop(1, '#ffffff'); ex.fillStyle = eg; ex.fillRect(wx + 6, wy + 9, ww - 6, wh - 9);
      const v = (i + j * 2 + (brick ? 1 : 0)) % 4;
      if (v === 1) { ex.fillStyle = 'rgba(0,0,0,0.45)'; ex.fillRect(wx + 3, wy + 3, ww * 0.35, wh - 6); x.fillStyle = rng.pick(['#b45a4a', '#d9c58a', '#7a9a6a', '#c8c0b0']); x.fillRect(wx + 3, wy + 3, ww * 0.35, wh - 6); rx.fillStyle = '#e0e0e0'; rx.fillRect(wx + 3, wy + 3, ww * 0.35, wh - 6); }
      if (v === 2) { ex.fillStyle = 'rgba(0,0,0,0.5)'; for (let k = 0; k < 9; k++) ex.fillRect(wx, wy + k * (wh / 9), ww, wh / 18); x.fillStyle = '#e8e2d4'; for (let k = 0; k < 9; k++) x.fillRect(wx, wy + k * (wh / 9), ww, wh / 18); rx.fillStyle = '#d0d0d0'; rx.fillRect(wx, wy, ww, wh); }
      // caixilho
      x.fillStyle = brick ? '#6d6a66' : '#e9e5dc'; x.fillRect(wx + ww / 2 - 2, wy, 4, wh); x.fillRect(wx, wy + wh * 0.45 - 2, ww, 4);
      // grade de ferro
      if (v === 0 || v === 3) { x.fillStyle = '#26282a'; for (let k = 1; k < 7; k++) x.fillRect(wx + (k * ww) / 7 - 1.5, wy - 3, 3, wh + 6); x.fillRect(wx - 3, wy + wh * 0.2, ww + 6, 3); x.fillRect(wx - 3, wy + wh * 0.8, ww + 6, 3); hx.fillStyle = '#ffffff'; for (let k = 1; k < 7; k++) hx.fillRect(wx + (k * ww) / 7 - 1.5, wy - 3, 3, wh + 6); }
      // linha de laje/andar
      x.fillStyle = 'rgba(80,70,60,0.25)'; x.fillRect(ox, oy + half - 5, half, 5);
    }
    return { map: T(c, true), normalMap: N(hC, brick ? 3.5 : 1.2), roughnessMap: T(rC, false), emissiveMap: T(eC, true) };
  };
  const plaster = facade(false), brick = facade(true);

  // TÉRREO COMERCIAL: porta de aço ondulada meio aberta + vitrine (célula = 4 m × 3,5 m)
  const [sh, shc] = canvas(S, S / 2); const [shH, shh] = canvas(S, S / 2); const [shR, shr] = canvas(S, S / 2); const [shE, she] = canvas(S, S / 2); she.fillStyle = '#000'; she.fillRect(0, 0, S, S / 2);
  noise(shc, S, S / 2, rng, [222, 216, 205], 26, 4); shh.fillStyle = '#808080'; shh.fillRect(0, 0, S, S / 2); shr.fillStyle = '#eee'; shr.fillRect(0, 0, S, S / 2);
  for (let i = 0; i < 2; i++) {
    const ox = i * (S / 2), dw = S / 2 * 0.78, dx = ox + (S / 2 - dw) / 2, dy = S / 2 * 0.12, dh = S / 2 * 0.88;
    shc.fillStyle = '#1d1f20'; shc.fillRect(dx, dy, dw, dh); // interior escuro
    const open = i === 0 ? 0.45 : 1; // uma aberta parcialmente, outra fechada
    if (open < 1) { she.fillStyle = '#c8c0b0'; she.fillRect(dx + 4, dy + dh * open, dw - 8, dh * (1 - open) - 4); } // loja aberta à noite: interior iluminado
    for (let k = 0; k < dh * open; k += 6) { const v = 150 + Math.sin(k) * 18; shc.fillStyle = rgb(v, v, v + 4); shc.fillRect(dx, dy + k, dw, 4); shh.fillStyle = '#fff'; shh.fillRect(dx, dy + k, dw, 4); shh.fillStyle = '#000'; shh.fillRect(dx, dy + k + 4, dw, 2); shr.fillStyle = '#9a9a9a'; shr.fillRect(dx, dy + k, dw, 6); }
    if (i === 1) { shc.fillStyle = 'rgba(30,30,30,0.6)'; shc.font = 'bold 22px sans-serif'; shc.fillText('ALUGA-SE', dx + 40, dy + 70); }
    if (i === 0) { shc.fillStyle = '#c9a24a'; for (let k = 0; k < 5; k++) shc.fillRect(dx + 20 + k * 36, dy + dh * 0.62, 26, 30); }
    shc.fillStyle = 'rgba(40,35,30,0.35)'; shc.fillRect(ox, S / 2 - 16, S / 2, 16);
  }
  const shop: TexSet = { map: T(sh, true), normalMap: N(shH, 2), roughnessMap: T(shR, false), emissiveMap: T(shE, true) };

  // LAJE (cobertura)
  const [rf, rfx] = canvas(256); noise(rfx, 256, 256, rng, [146, 144, 140], 24, 5); speckle(rfx, 256, 256, rng, 1500, ['#6a6864', '#a8a49c'], 2);
  for (let i = 0; i < 5; i++) { rfx.fillStyle = 'rgba(40,45,35,0.06)'; rfx.beginPath(); rfx.arc(rng.range(0, 256), rng.range(0, 256), rng.range(10, 40), 0, 7); rfx.fill(); }
  const roof: TexSet = { map: T(rf, true), normalMap: N(rf, 1.6) };

  // LETREIROS (atlas 2 colunas × 7 linhas; o último é a placa do batalhão)
  const [sg, sgx] = canvas(1024, 896); const cw = 512, ch = 128;
  SIGN_TEXTS.forEach((name, k) => {
    const x = (k % 2) * cw, y = Math.floor(k / 2) * ch; const bgs = ['#b8322a', '#1f5d8a', '#2e7d4f', '#d9a21b', '#6a2c7a', '#e7e2d6', '#c4531f', '#20201f'];
    const bg = k === 12 ? '#123a44' : bgs[k % bgs.length]; sgx.fillStyle = bg; sgx.fillRect(x + 4, y + 8, cw - 8, ch - 16);
    sgx.strokeStyle = 'rgba(255,255,255,0.65)'; sgx.lineWidth = 4; sgx.strokeRect(x + 12, y + 16, cw - 24, ch - 32);
    sgx.fillStyle = bg === '#e7e2d6' || bg === '#d9a21b' ? '#1d1d1d' : '#fbf6e8';
    sgx.font = 'bold 46px "Arial Black", Impact, sans-serif'; sgx.textAlign = 'center'; sgx.textBaseline = 'middle';
    let size = 46; while (sgx.measureText(name).width > cw - 60 && size > 20) { size -= 2; sgx.font = `bold ${size}px "Arial Black", Impact, sans-serif`; }
    sgx.fillText(name, x + cw / 2, y + ch / 2 + 2);
    sgx.fillStyle = 'rgba(60,50,40,0.18)'; sgx.fillRect(x + 4, y + ch - 30, cw - 8, 22);
  });
  const signs = T(sg, true, false);

  // FURO DE BALA (decal) e CLARÃO DO DISPARO
  const [ho, hox] = canvas(64); const hg = hox.createRadialGradient(32, 32, 0, 32, 32, 32);
  hg.addColorStop(0, 'rgba(10,10,10,1)'); hg.addColorStop(0.18, 'rgba(25,22,20,0.95)'); hg.addColorStop(0.3, 'rgba(70,65,60,0.55)'); hg.addColorStop(1, 'rgba(90,85,80,0)');
  hox.fillStyle = hg; hox.fillRect(0, 0, 64, 64);
  const hole = T(ho, true, false);
  const [fl, flx] = canvas(128); flx.translate(64, 64);
  for (let k = 0; k < 7; k++) { flx.rotate((Math.PI * 2) / 7); const g = flx.createLinearGradient(0, 0, 60, 0); g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(1, 'rgba(255,150,40,0)'); flx.fillStyle = g; flx.beginPath(); flx.moveTo(0, -7); flx.lineTo(60, 0); flx.lineTo(0, 7); flx.fill(); }
  const fg = flx.createRadialGradient(0, 0, 0, 0, 0, 30); fg.addColorStop(0, 'rgba(255,255,230,1)'); fg.addColorStop(1, 'rgba(255,180,80,0)'); flx.fillStyle = fg; flx.beginPath(); flx.arc(0, 0, 30, 0, 7); flx.fill();
  const flash = T(fl, true, false);

  return { asphalt, sidewalk, plaster, brick, shop, roof, signs, hole, flash, dispose: () => all.forEach((t) => t.dispose()) };
}
