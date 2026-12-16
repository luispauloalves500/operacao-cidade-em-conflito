/** v0.7.4 — atlas procedural das pessoas (512×512, 4×4 ladrilhos de 128 px). Sem assets externos.
 *  RGB = textura; A = 255 → tingida pela cor da peça (pele/camisa/calça…), A = 0 → decalque com a própria cor (letreiro
 *  POLÍCIA, brasões, olhos, fivelas). Montado como DataTexture para não perder cor em alfa (canvas pré-multiplica). */
import * as THREE from 'three';

export const T = { plain: 0, skin: 1, knit: 2, denim: 3, vest: 4, vestFront: 5, vestBack: 6, patchPM: 7, patchUOE: 8, leather: 9, face: 10, hair: 11, belt: 12, glove: 13, cap: 14, stripes: 15 } as const;

let tex: THREE.DataTexture | null = null;
export function personAtlas(): THREE.DataTexture {
  if (tex) return tex;
  const S = 128, N = 4, W = S * N;
  const col = document.createElement('canvas'); col.width = col.height = W; const c = col.getContext('2d')!;
  const msk = document.createElement('canvas'); msk.width = msk.height = W; const m = msk.getContext('2d')!;
  m.fillStyle = '#000'; m.fillRect(0, 0, W, W);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const at = (t: number) => [(t % N) * S, Math.floor(t / N) * S] as const;
  const base = (t: number, l: number) => { const [x, y] = at(t); c.fillStyle = `rgb(${l},${l},${l})`; c.fillRect(x, y, S, S); return [x, y] as const; };
  const noise = (t: number, a: number, n = 900) => { const [x, y] = at(t); for (let i = 0; i < n; i++) { const v = rnd() < 0.5 ? 0 : 255; c.fillStyle = `rgba(${v},${v},${v},${a})`; c.fillRect(x + rnd() * S, y + rnd() * S, 1 + rnd() * 1.5, 1 + rnd() * 1.5); } };
  const decal = (t: number, draw: (x: number, y: number, ctx: CanvasRenderingContext2D, mask: boolean) => void) => { const [x, y] = at(t); draw(x, y, c, false); m.save(); m.fillStyle = '#fff'; m.strokeStyle = '#fff'; draw(x, y, m, true); m.restore(); };
  // 0 liso
  base(T.plain, 235); noise(T.plain, 0.05);
  // 1 pele: poros/manchas suaves
  base(T.skin, 238); noise(T.skin, 0.06, 1400);
  // 2 malha (camiseta): trama fina
  { const [x, y] = base(T.knit, 228); for (let i = 0; i < S; i += 2) { c.fillStyle = 'rgba(0,0,0,0.07)'; c.fillRect(x, y + i, S, 1); } for (let i = 0; i < S; i += 3) { c.fillStyle = 'rgba(255,255,255,0.05)'; c.fillRect(x + i, y, 1, S); } noise(T.knit, 0.05); c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(x, y + S - 10, S, 3); }
  // 3 brim/jeans: sarja diagonal + costura
  { const [x, y] = base(T.denim, 220); c.save(); c.beginPath(); c.rect(x, y, S, S); c.clip(); c.strokeStyle = 'rgba(0,0,0,0.13)'; c.lineWidth = 1; for (let i = -S; i < S * 2; i += 3) { c.beginPath(); c.moveTo(x + i, y); c.lineTo(x + i + S, y + S); c.stroke(); } c.restore(); noise(T.denim, 0.07); c.fillStyle = 'rgba(255,220,150,0.35)'; c.fillRect(x + S * 0.48, y, 1, S); }
  // 4 colete (cordura): trama grossa + bolsos (fileira de baixo)
  const cordura = (t: number) => { const [x, y] = base(t, 205); for (let i = 0; i < S; i += 4) { c.fillStyle = 'rgba(0,0,0,0.10)'; c.fillRect(x, y + i, S, 2); c.fillRect(x + i, y, 2, S); } noise(t, 0.06); return [x, y] as const; };
  { const [x, y] = cordura(T.vest); for (let k = 0; k < 3; k++) { c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x + 8 + k * 40, y + 78, 32, 40); c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(x + 8 + k * 40, y + 78, 32, 6); } }
  // 5 frente do colete: bolsos de carregador + POLÍCIA
  { const [x, y] = cordura(T.vestFront); for (let k = 0; k < 4; k++) { c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x + 6 + k * 30, y + 76, 26, 44); c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(x + 6 + k * 30, y + 76, 26, 5); }
    decal(T.vestFront, (x, y, ctx, mask) => { ctx.fillStyle = mask ? '#fff' : '#f2f2f2'; ctx.font = 'bold 21px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('POLÍCIA', x + S / 2, y + 40); }); }
  // 6 costas: POLÍCIA grande
  { cordura(T.vestBack); decal(T.vestBack, (x, y, ctx, mask) => { ctx.fillStyle = mask ? '#fff' : '#f4f4f4'; ctx.font = 'bold 25px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('POLÍCIA', x + S / 2, y + 50); }); }
  // 7 brasão PM (escudo azul/amarelo) na manga
  { base(T.patchPM, 225); noise(T.patchPM, 0.05); decal(T.patchPM, (x, y, ctx, mask) => { ctx.beginPath(); ctx.moveTo(x + 44, y + 30); ctx.lineTo(x + 84, y + 30); ctx.lineTo(x + 84, y + 70); ctx.lineTo(x + 64, y + 92); ctx.lineTo(x + 44, y + 70); ctx.closePath(); ctx.fillStyle = mask ? '#fff' : '#1d3f8a'; ctx.fill(); if (!mask) { ctx.strokeStyle = '#e8c547'; ctx.lineWidth = 4; ctx.stroke(); ctx.fillStyle = '#e8c547'; ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('PM', x + 64, y + 62); } }); }
  // 8 distintivo UOE (caveira estilizada / faca) na manga
  { base(T.patchUOE, 225); noise(T.patchUOE, 0.05); decal(T.patchUOE, (x, y, ctx, mask) => { ctx.beginPath(); ctx.arc(x + 64, y + 60, 30, 0, Math.PI * 2); ctx.fillStyle = mask ? '#fff' : '#111'; ctx.fill(); if (!mask) { ctx.strokeStyle = '#c9a43a'; ctx.lineWidth = 4; ctx.stroke(); ctx.fillStyle = '#d8d8d8'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('UOE', x + 64, y + 60); } }); }
  // 9 couro (calçado/bota) com solado
  { const [x, y] = base(T.leather, 200); noise(T.leather, 0.1, 1200); c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(x, y + S - 22, S, 22); c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(x, y + 10, S, 4); }
  // 10 rosto: sobrancelhas, olhos, boca (decalques escuros sobre pele tingida)
  { base(T.face, 238); noise(T.face, 0.05); decal(T.face, (x, y, ctx, mask) => { ctx.fillStyle = mask ? '#fff' : '#20160f'; ctx.fillRect(x + 30, y + 44, 22, 5); ctx.fillRect(x + 76, y + 44, 22, 5); ctx.fillStyle = mask ? '#fff' : '#f4f1ea'; ctx.fillRect(x + 32, y + 56, 18, 10); ctx.fillRect(x + 78, y + 56, 18, 10); ctx.fillStyle = mask ? '#fff' : '#2a1c12'; ctx.fillRect(x + 38, y + 56, 8, 10); ctx.fillRect(x + 84, y + 56, 8, 10); ctx.fillStyle = mask ? '#fff' : '#7a3f35'; ctx.fillRect(x + 48, y + 96, 32, 6); }); }
  // 11 cabelo: fios
  { const [x, y] = base(T.hair, 215); for (let i = 0; i < 260; i++) { const v = rnd() < 0.5 ? 0 : 255; c.strokeStyle = `rgba(${v},${v},${v},0.12)`; c.beginPath(); const px = x + rnd() * S, py = y + rnd() * S; c.moveTo(px, py); c.lineTo(px + (rnd() - 0.5) * 6, py + 10 + rnd() * 14); c.stroke(); } }
  // 12 cinto com porta-carregador, algemas e coldre (fivela clara)
  { const [x, y] = base(T.belt, 70); noise(T.belt, 0.08); for (let k = 0; k < 5; k++) { c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(x + 4 + k * 25, y + 20, 20, 90); } decal(T.belt, (x, y, ctx, mask) => { ctx.fillStyle = mask ? '#fff' : '#9a9a9a'; ctx.fillRect(x + 56, y + 50, 16, 26); }); }
  // 13 luva tática: nós dos dedos
  { const [x, y] = base(T.glove, 60); noise(T.glove, 0.1); for (let k = 0; k < 4; k++) { c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(x + 10 + k * 28, y + 20, 22, 18); } }
  // 14 boné/capacete: aba e costura
  { const [x, y] = base(T.cap, 220); noise(T.cap, 0.06); c.strokeStyle = 'rgba(0,0,0,0.2)'; c.lineWidth = 2; for (let k = 0; k < 6; k++) { c.beginPath(); c.moveTo(x + k * 22, y); c.lineTo(x + k * 22, y + S); c.stroke(); } }
  // 15 listrada (camisa)
  { const [x, y] = base(T.stripes, 235); for (let i = 0; i < S; i += 16) { c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(x, y + i, S, 6); } noise(T.stripes, 0.05); }
  const a = c.getImageData(0, 0, W, W).data, b = m.getImageData(0, 0, W, W).data; const out = new Uint8Array(W * W * 4);
  // DataTexture: linha 0 = base (v = 0) → inverte para casar com a convenção do canvas (v = 1 no topo)
  for (let yy = 0; yy < W; yy++) for (let xx = 0; xx < W; xx++) { const si = (yy * W + xx) * 4, di = ((W - 1 - yy) * W + xx) * 4; out[di] = a[si]; out[di + 1] = a[si + 1]; out[di + 2] = a[si + 2]; out[di + 3] = b[si] > 127 ? 0 : 255; }
  tex = new THREE.DataTexture(out, W, W, THREE.RGBAFormat); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
  return tex;
}
