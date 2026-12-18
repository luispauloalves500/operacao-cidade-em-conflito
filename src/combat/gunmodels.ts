/** Modelos procedurais (fictícios) das armas e mãos em 1ª pessoa — perfis extrudados com chanfro, luvas
 *  arredondadas, dedos em cápsula e antebraços cônicos. Peças estáticas são fundidas por material
 *  (poucas draw calls); só ferrolho e carregador ficam separados para animar. Frente = -Z. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type P = [number, number];
/** Coletor: acumula geometrias já transformadas por material e funde no final. */
export class Parts {
  private by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(g: THREE.BufferGeometry, m: THREE.Material, pos?: THREE.Vector3Like, rot?: THREE.Euler | THREE.Quaternion): this {
    const mat = new THREE.Matrix4(); const q = rot instanceof THREE.Quaternion ? rot : new THREE.Quaternion().setFromEuler(rot ?? new THREE.Euler());
    mat.compose(new THREE.Vector3(pos?.x ?? 0, pos?.y ?? 0, pos?.z ?? 0), q, new THREE.Vector3(1, 1, 1));
    let geo = g.index ? g.toNonIndexed() : g; if (geo === g) geo = g.clone(); g.dispose();
    geo.deleteAttribute('uv'); geo.deleteAttribute('uv1'); geo.deleteAttribute('uv2'); for (const k of Object.keys(geo.attributes)) if (!['position', 'normal'].includes(k)) geo.deleteAttribute(k);
    geo.applyMatrix4(mat); (this.by.get(m) ?? this.by.set(m, []).get(m)!).push(geo); return this;
  }
  build(): THREE.Group {
    const g = new THREE.Group();
    for (const [m, list] of this.by) { const merged = mergeGeometries(list, false)!; list.forEach((x) => x.dispose()); const mesh = new THREE.Mesh(merged, m); mesh.frustumCulled = false; g.add(mesh); }
    return g;
  }
}
/** Perfil lateral (u = para frente, v = para cima) extrudado na largura (X), centralizado. */
export function profile(pts: P[], width: number, bevel = 0.0018, holes: P[][] = [], curveSeg = 1): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([u, v]) => new THREE.Vector2(u, v))));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, width - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: curveSeg });
  g.rotateY(Math.PI / 2); g.translate(-(width - bevel * 2) / 2, 0, 0); return g;
}
/** Arco (amostrado) para perfis curvos. */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, n = 6): P[] { const o: P[] = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return o; }
export const rbox = (w: number, h: number, d: number, r = 0.006) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
/** Segmento cônico de "a" até "b" (antebraço, dedos). */
export function limb(parts: Parts, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, m: THREE.Material, seg = 10, capsule = false): void {
  const d = b.clone().sub(a); const len = d.length(); const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  const g = capsule ? new THREE.CapsuleGeometry(r0, Math.max(0.001, len - r0 * 2), 3, seg) : new THREE.CylinderGeometry(r1, r0, len, seg, 1);
  parts.add(g, m, a.clone().add(b).multiplyScalar(0.5), q);
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface ArmMats { glove: THREE.Material; knuckle: THREE.Material; sleeve: THREE.Material; cuff: THREE.Material; }
/** Mão enluvada: palma arredondada + 4 dedos curvados (cápsulas) + polegar; antebraço até fora da tela. */
export function hand(parts: Parts, M: ArmMats, o: { palm: THREE.Vector3; palmRot: THREE.Euler; size?: [number, number, number]; fingers: [THREE.Vector3, THREE.Vector3][]; thumb: [THREE.Vector3, THREE.Vector3]; elbow: THREE.Vector3; wrist: THREE.Vector3 }): void {
  const [w, h, d] = o.size ?? [0.05, 0.062, 0.03];
  parts.add(rbox(w, h, d, 0.012), M.glove, o.palm, o.palmRot);
  for (const [a, b] of o.fingers) limb(parts, a, b, 0.0085, 0.0085, M.glove, 6, true);
  parts.add(new THREE.SphereGeometry(0.0095, 6, 4), M.knuckle, o.fingers[0][0]);
  limb(parts, o.thumb[0], o.thumb[1], 0.0095, 0.0095, M.glove, 6, true);
  limb(parts, o.wrist, o.wrist.clone().lerp(o.elbow, 0.12), 0.027, 0.029, M.cuff, 12); // punho da luva
  limb(parts, o.wrist.clone().lerp(o.elbow, 0.1), o.elbow, 0.032, 0.046, M.sleeve, 12); // manga (cônica)
}

export interface Mats { metal: THREE.Material; poly: THREE.Material; dark: THREE.Material; tan: THREE.Material; glass: THREE.Material; dot: THREE.Material; arms: ArmMats; }

export function buildPistol(M: Mats) {
  const P = new Parts(), S = new Parts(), MG = new Parts(), LH = new Parts();
  // ferrolho (anima) — topo em y≈0.029, mira alinhada ao ADS
  S.add(profile([[-0.078, -0.001], [0.112, -0.001], [0.116, 0.016], [0.108, 0.029], [-0.07, 0.029], [-0.079, 0.021]], 0.026, 0.0024), M.metal);
  for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) S.add(new THREE.BoxGeometry(0.0012, 0.017, 0.0022), M.dark, V(sx * 0.0128, 0.013, 0.055 + i * 0.0045));
  S.add(new THREE.BoxGeometry(0.002, 0.012, 0.03), M.dark, V(0.0128, 0.02, -0.005)); // janela de ejeção
  S.add(new THREE.BoxGeometry(0.004, 0.007, 0.006), M.dark, V(0, 0.0325, -0.104)); // massa de mira
  for (const sx of [-1, 1]) S.add(new THREE.BoxGeometry(0.006, 0.007, 0.007), M.dark, V(sx * 0.0055, 0.0325, 0.066)); // alça de mira (entalhe)
  S.add(new THREE.CylinderGeometry(0.0045, 0.0045, 0.006, 10), M.dark, V(0, 0.012, -0.1165), new THREE.Euler(Math.PI / 2, 0, 0)); // boca do cano
  // armação de polímero com guarda-mato vazado e empunhadura inclinada
  const frame: P[] = [[-0.072, -0.001], [0.11, -0.001], [0.11, -0.017], [0.048, -0.02], [0.045, -0.026], ...arc(0.028, -0.04, 0.019, 0, -Math.PI / 2, 5).slice(1), [-0.008, -0.059], [-0.02, -0.035],
    [-0.045, -0.118], [-0.05, -0.124], [-0.088, -0.12], [-0.09, -0.112], [-0.072, -0.03], [-0.084, -0.012], [-0.08, -0.004]];
  const hole: P[] = [[0.036, -0.024], ...arc(0.026, -0.04, 0.012, 0, -Math.PI / 2, 4).slice(1), [-0.006, -0.052], [-0.012, -0.026]];
  P.add(profile(frame, 0.028, 0.0026, [hole]), M.poly);
  for (let i = 0; i < 5; i++) P.add(new THREE.BoxGeometry(0.0294, 0.0035, 0.024), M.dark, V(0, -0.05 - i * 0.014, 0.068 + i * 0.0035), new THREE.Euler(-0.27, 0, 0)); // textura da empunhadura
  P.add(profile([[0.004, -0.024], [0.01, -0.03], [0.006, -0.044], [0.0, -0.044], [0.003, -0.032], [-0.002, -0.025]], 0.006, 0.001), M.metal); // gatilho
  for (let i = 0; i < 3; i++) P.add(new THREE.BoxGeometry(0.0285, 0.0018, 0.004), M.dark, V(0, -0.0105, -0.07 - i * 0.008)); // trilho inferior
  // carregador (anima): base aparente sob a empunhadura
  MG.add(profile([[-0.044, -0.116], [-0.05, -0.13], [-0.093, -0.127], [-0.09, -0.113]], 0.03, 0.002), M.metal);
  MG.add(new THREE.BoxGeometry(0.022, 0.09, 0.03), M.metal, V(0, -0.075, 0.062), new THREE.Euler(-0.27, 0, 0));
  // mãos: direita empunhando, esquerda envolvendo por baixo (tiro com as duas mãos)
  hand(P, M.arms, { palm: V(0.012, -0.072, 0.07), palmRot: new THREE.Euler(-0.27, 0, 0), size: [0.024, 0.07, 0.05],
    fingers: [[V(-0.006, -0.048, 0.018), V(-0.006, -0.054, 0.03)], [V(0.0, -0.064, 0.022), V(-0.016, -0.066, 0.034)], [V(0.0, -0.08, 0.028), V(-0.016, -0.082, 0.04)], [V(0.0, -0.095, 0.034), V(-0.015, -0.096, 0.045)]],
    thumb: [V(-0.012, -0.03, 0.06), V(-0.018, -0.022, 0.02)], wrist: V(0.012, -0.11, 0.1), elbow: V(0.08, -0.22, 0.34) });
  limb(P, V(0.016, -0.027, 0.02), V(0.016, -0.03, -0.012), 0.0082, 0.0082, M.arms.glove, 6, true); // indicador ao longo da armação (fora do gatilho)
  hand(LH, M.arms, { palm: V(-0.026, -0.078, 0.058), palmRot: new THREE.Euler(-0.27, 0.35, 0), size: [0.022, 0.066, 0.048],
    fingers: [[V(-0.02, -0.06, 0.03), V(0.006, -0.063, 0.018)], [V(-0.02, -0.075, 0.034), V(0.006, -0.078, 0.022)], [V(-0.02, -0.09, 0.038), V(0.006, -0.092, 0.028)], [V(-0.018, -0.104, 0.044), V(0.004, -0.106, 0.034)]],
    thumb: [V(-0.02, -0.03, 0.04), V(-0.018, -0.024, 0.0)], wrist: V(-0.035, -0.11, 0.09), elbow: V(-0.13, -0.22, 0.32) });
  const g = P.build(); const slide = S.build(); const mag = MG.build(); const lhand = LH.build(); g.add(slide, mag, lhand);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.012, -0.12); g.add(muzzle);
  return { root: g, slide, mag, muzzle, lhand };
}

/** CR-5 (carabina) ou, com compact=true, SM-7 (submetralhadora: guarda-mão/cano curtos, carregador reto, polímero escuro). */
export function buildCarbine(M: Mats, compact = false) {
  const P = new Parts(), MG = new Parts(), LH = new Parts(); const furn = compact ? M.poly : M.tan; const lz = compact ? 0.075 : 0;
  // receptor superior/inferior (perfil), trilho com ranhuras, guarda-mato
  P.add(profile([[-0.13, 0.032], [0.13, 0.032], [0.135, 0.026], [0.135, 0.0], [0.12, -0.004], [-0.02, -0.004], [-0.025, -0.012], [-0.115, -0.012], [-0.13, 0.0]], 0.044, 0.003), M.metal);
  P.add(profile([[-0.12, -0.004], [0.12, -0.004], [0.12, -0.03], [0.095, -0.04], [0.035, -0.04], [0.025, -0.034], [0.02, -0.058], [-0.05, -0.06], [-0.055, -0.034], [-0.12, -0.03]], 0.04, 0.0025,
    [[[0.015, -0.038], [0.012, -0.053], [-0.045, -0.054], [-0.045, -0.038]]]), M.metal);
  for (let i = 0; i < 18; i++) P.add(new THREE.BoxGeometry(0.03, 0.006, 0.012), M.metal, V(0, 0.036, 0.12 - i * 0.022)); // trilho picatinny
  P.add(new THREE.BoxGeometry(0.034, 0.003, 0.4), M.dark, V(0, 0.0335, -0.06));
  P.add(new THREE.BoxGeometry(0.003, 0.016, 0.05), M.dark, V(0.0225, 0.014, 0.02)); // janela de ejeção
  P.add(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 10), M.dark, V(0.028, 0.012, 0.06), new THREE.Euler(0, 0, Math.PI / 2)); // assistente do ferrolho
  // empunhadura com dedeira (inclinada para trás)
  P.add(profile([[-0.055, -0.034], [-0.06, -0.06], [-0.054, -0.072], [-0.066, -0.088], [-0.06, -0.1], [-0.072, -0.13], [-0.115, -0.134], [-0.112, -0.11], [-0.098, -0.05], [-0.1, -0.034]], 0.032, 0.003), M.poly);
  P.add(profile([[-0.002, -0.036], [0.003, -0.046], [-0.004, -0.054], [-0.008, -0.054], [-0.004, -0.046], [-0.008, -0.036]], 0.006, 0.001), M.metal); // gatilho
  // coronha regulável
  const ST = new Parts();
  ST.add(profile([[-0.165, 0.026], [-0.31, 0.022], [-0.325, 0.014], [-0.328, -0.056], [-0.312, -0.062], [-0.29, -0.05], [-0.21, -0.012], [-0.165, -0.006]], 0.034, 0.004,
    [[[-0.215, 0.012], [-0.288, 0.01], [-0.298, -0.03], [-0.272, -0.034]]]), furn);
  ST.add(rbox(0.038, 0.088, 0.014, 0.004), M.dark, V(0, -0.018, 0.33)); // soleira
  ST.add(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 10), M.metal, V(0, 0.012, 0.2), new THREE.Euler(Math.PI / 2, 0, 0));
  // guarda-mão octogonal com ranhuras + cano + quebra-chamas
  const hgL = compact ? 0.15 : 0.27, hgZ = compact ? -0.205 : -0.265, brZ = compact ? -0.33 : -0.46, mzZ = compact ? -0.375 : -0.53;
  P.add(new THREE.CylinderGeometry(0.03, 0.03, hgL, 8, 1), furn, V(0, 0.006, hgZ), new THREE.Euler(Math.PI / 2, 0, Math.PI / 8));
  for (let i = 0; i < (compact ? 3 : 5); i++) for (const sx of [-1, 1]) P.add(new THREE.BoxGeometry(0.004, 0.012, 0.028), M.dark, V(sx * 0.0285, 0.006, -0.17 - i * 0.045));
  P.add(new THREE.CylinderGeometry(0.0095, 0.0095, compact ? 0.1 : 0.12, 10), M.metal, V(0, 0.006, brZ), new THREE.Euler(Math.PI / 2, 0, 0));
  P.add(new THREE.CylinderGeometry(compact ? 0.016 : 0.0125, compact ? 0.016 : 0.0125, compact ? 0.07 : 0.045, 8), M.dark, V(0, 0.006, mzZ), new THREE.Euler(Math.PI / 2, 0, Math.PI / 8));
  if (!compact) P.add(new THREE.CylinderGeometry(0.006, 0.0045, 0.022, 8), M.dark, V(0, 0.034, -0.395), new THREE.Euler(0, 0, 0)); // massa de mira rebatível
  // mira holográfica: base, capô com janela, vidro e ponto (ponto em y=0.068 → alinhado ao ADS)
  P.add(rbox(0.04, 0.012, 0.07, 0.003), M.poly, V(0, 0.045, -0.03));
  { // capô da mira: seção frontal (x,y) com janela, extrudada ao longo de Z (tubo vazado)
    const sh = new THREE.Shape([[-0.024, 0.05], [0.024, 0.05], [0.024, 0.088], [0.016, 0.097], [-0.016, 0.097], [-0.024, 0.088]].map(([x, y]) => new THREE.Vector2(x, y)));
    sh.holes.push(new THREE.Path([[-0.018, 0.054], [-0.018, 0.086], [-0.013, 0.091], [0.013, 0.091], [0.018, 0.086], [0.018, 0.054]].map(([x, y]) => new THREE.Vector2(x, y))));
    const hg = new THREE.ExtrudeGeometry(sh, { depth: 0.056, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0015, bevelSegments: 1 }); hg.translate(0, 0, -0.058);
    P.add(hg, M.poly);
  }
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.034), M.glass); glass.position.set(0, 0.07, -0.045);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0012, 8), M.dot); dot.position.set(0, 0.068, -0.044);
  // carregador curvo (anima)
  if (compact) { // carregador reto e estreito
    MG.add(profile([[0.045, -0.01], [0.085, -0.01], [0.088, -0.17], [0.05, -0.17]], 0.022, 0.002), M.metal);
    MG.add(new THREE.BoxGeometry(0.026, 0.01, 0.044), M.dark, V(0, -0.172, -0.067));
  } else {
    MG.add(profile([[0.04, -0.01], [0.093, -0.01], [0.1, -0.07], [0.118, -0.13], [0.13, -0.16], [0.088, -0.172], [0.076, -0.14], [0.06, -0.08], [0.046, -0.04]], 0.028, 0.002), M.metal);
    MG.add(new THREE.BoxGeometry(0.032, 0.008, 0.046), M.dark, V(0, -0.168, -0.108), new THREE.Euler(-0.3, 0, 0));
  }
  // mãos: direita na empunhadura, esquerda sob o guarda-mão
  hand(P, M.arms, { palm: V(0.01, -0.085, 0.1), palmRot: new THREE.Euler(-0.3, 0, 0), size: [0.024, 0.07, 0.05],
    fingers: [[V(0.004, -0.048, 0.06), V(-0.018, -0.05, 0.064)], [V(0.006, -0.066, 0.064), V(-0.018, -0.068, 0.068)], [V(0.006, -0.082, 0.068), V(-0.018, -0.084, 0.072)], [V(0.006, -0.098, 0.074), V(-0.016, -0.1, 0.078)]],
    thumb: [V(-0.018, -0.05, 0.09), V(-0.024, -0.03, 0.055)], wrist: V(0.014, -0.125, 0.13), elbow: V(0.11, -0.25, 0.36) });
  limb(P, V(0.021, -0.04, 0.035), V(0.022, -0.036, -0.002), 0.0082, 0.0082, M.arms.glove, 6, true); // indicador estendido (disciplina de gatilho)
  const W = (x: number, y: number, z: number) => V(x, y, z + lz);
  hand(LH, M.arms, { palm: W(-0.022, -0.026, -0.28), palmRot: new THREE.Euler(0, 0, 0.5), size: [0.022, 0.05, 0.075],
    fingers: [[W(-0.014, -0.034, -0.305), W(0.022, -0.026, -0.3)], [W(-0.014, -0.036, -0.285), W(0.024, -0.028, -0.282)], [W(-0.014, -0.036, -0.265), W(0.024, -0.028, -0.264)], [W(-0.012, -0.034, -0.247), W(0.022, -0.026, -0.248)]],
    thumb: [W(-0.03, 0.0, -0.26), W(-0.026, 0.014, -0.31)], wrist: W(-0.045, -0.04, -0.23), elbow: W(-0.16, -0.2, -0.02) });
  const g = P.build(); const mag = MG.build(); const stock = ST.build(); const lhand = LH.build(); g.add(mag, stock, lhand, glass, dot);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.006, compact ? -0.415 : -0.555); g.add(muzzle);
  return { root: g, mag, muzzle, stock, lhand };
}

/** v1.0.0: M12 Tática — espingarda de bombeamento com corpo próprio: receptor alto com janela de alimentação embaixo,
 *  tubo-carregador sob o cano, telha (pump) com nervuras e barras de ação, cano longo com protetor térmico vazado,
 *  coronha fixa com soleira, mira de anel fantasma + massa. Mão esquerda separada (lhand) para levar cada cartucho
 *  à janela; o cartucho (shell) fica preso aos dedos dela. Frente = -Z. */
export const M12_GEO = { portZ: 0, portY: -0.046, pumpZ: -0.29, pumpY: -0.022, barrelLen: 0.56, tubeLen: 0.46, muzzleZ: -0.675, ribs: 7, sightY: 0.058 };
export function buildShotgun(M: Mats) {
  const P = new Parts(), ST = new Parts(), PU = new Parts(), LH = new Parts(); const G = M12_GEO;
  // receptor (perfil alto, cantos chanfrados) + janela de alimentação (embaixo) + janela de ejeção (direita)
  P.add(profile([[-0.125, 0.04], [0.1, 0.04], [0.112, 0.03], [0.112, -0.032], [0.098, -0.046], [-0.125, -0.046], [-0.132, -0.03], [-0.132, 0.03]], 0.048, 0.003), M.metal);
  P.add(new THREE.BoxGeometry(0.03, 0.004, 0.072), M.dark, V(0, G.portY - 0.0005, G.portZ));
  P.add(new THREE.BoxGeometry(0.003, 0.02, 0.06), M.dark, V(0.0245, 0.014, -0.005));
  P.add(new THREE.BoxGeometry(0.003, 0.006, 0.19), M.dark, V(-0.0245, 0.0, 0.0)); // friso lateral
  // guarda-mato vazado + gatilho + empunhadura de pistola
  P.add(profile([[-0.005, -0.046], [-0.075, -0.046], [-0.078, -0.07], [-0.065, -0.078], [-0.01, -0.078], [0.0, -0.066]], 0.012, 0.0015, [[[-0.012, -0.05], [-0.068, -0.05], [-0.07, -0.068], [-0.015, -0.071]]]), M.poly);
  P.add(profile([[-0.03, -0.048], [-0.035, -0.058], [-0.042, -0.066], [-0.046, -0.066], [-0.04, -0.056], [-0.036, -0.048]], 0.006, 0.001), M.metal);
  P.add(profile([[-0.08, -0.046], [-0.085, -0.07], [-0.078, -0.082], [-0.09, -0.098], [-0.084, -0.11], [-0.096, -0.14], [-0.138, -0.144], [-0.134, -0.12], [-0.12, -0.06], [-0.126, -0.046]], 0.034, 0.003), M.poly);
  // cano longo + protetor térmico vazado + massa (conta) na boca
  const bz = -0.11 - G.barrelLen / 2;
  P.add(new THREE.CylinderGeometry(0.0125, 0.0125, G.barrelLen, 12), M.dark, V(0, 0.018, bz), new THREE.Euler(Math.PI / 2, 0, 0));
  P.add(new THREE.CylinderGeometry(0.0185, 0.0185, 0.3, 12, 1, true, -Math.PI * 0.85, Math.PI * 1.7), M.metal, V(0, 0.018, -0.3), new THREE.Euler(Math.PI / 2, 0, 0));
  for (let i = 0; i < 6; i++) for (const a of [-0.9, 0, 0.9]) P.add(new THREE.BoxGeometry(0.008, 0.002, 0.026), M.dark, V(Math.sin(a) * 0.0188, 0.018 + Math.cos(a) * 0.0188, -0.18 - i * 0.045), new THREE.Euler(0, 0, -a));
  P.add(new THREE.CylinderGeometry(0.0145, 0.0145, 0.02, 12), M.dark, V(0, 0.018, G.muzzleZ + 0.012), new THREE.Euler(Math.PI / 2, 0, 0));
  P.add(new THREE.BoxGeometry(0.003, 0.026, 0.007), M.dark, V(0, G.sightY - 0.013, -0.64)); // massa de mira
  P.add(new THREE.SphereGeometry(0.0035, 8, 6), M.dot, V(0, G.sightY, -0.64));
  // anel fantasma (mira traseira) sobre o receptor
  P.add(new THREE.TorusGeometry(0.0075, 0.0022, 6, 14), M.dark, V(0, G.sightY, 0.075));
  for (const sx of [-1, 1]) P.add(new THREE.BoxGeometry(0.004, 0.022, 0.012), M.dark, V(sx * 0.011, 0.05, 0.075));
  P.add(rbox(0.03, 0.008, 0.04, 0.002), M.metal, V(0, 0.044, 0.075));
  // tubo-carregador sob o cano + tampa + braçadeira
  const tz = -0.11 - G.tubeLen / 2;
  P.add(new THREE.CylinderGeometry(0.0115, 0.0115, G.tubeLen, 12), M.metal, V(0, G.pumpY, tz), new THREE.Euler(Math.PI / 2, 0, 0));
  P.add(new THREE.CylinderGeometry(0.0138, 0.0138, 0.022, 12), M.dark, V(0, G.pumpY, -0.11 - G.tubeLen - 0.009), new THREE.Euler(Math.PI / 2, 0, 0));
  P.add(rbox(0.016, 0.05, 0.018, 0.003), M.dark, V(0, -0.002, -0.53));
  // coronha fixa (polímero) + soleira de borracha
  ST.add(profile([[-0.13, 0.032], [-0.36, 0.018], [-0.372, 0.006], [-0.374, -0.078], [-0.34, -0.086], [-0.21, -0.048], [-0.13, -0.04]], 0.04, 0.004, [[[-0.2, 0.008], [-0.31, 0.0], [-0.322, -0.05], [-0.29, -0.055]]]), M.poly);
  ST.add(rbox(0.044, 0.1, 0.02, 0.005), M.dark, V(0, -0.03, 0.385));
  // telha (pump) com nervuras + barras de ação até o receptor (anima junto)
  PU.add(new THREE.CylinderGeometry(0.0235, 0.0235, 0.15, 12), M.poly, V(0, 0, 0), new THREE.Euler(Math.PI / 2, 0, 0));
  for (let i = 0; i < G.ribs; i++) PU.add(new THREE.CylinderGeometry(0.0262, 0.0262, 0.007, 12), M.dark, V(0, 0, -0.06 + i * 0.02), new THREE.Euler(Math.PI / 2, 0, 0));
  for (const sx of [-1, 1]) PU.add(new THREE.BoxGeometry(0.003, 0.005, 0.2), M.metal, V(sx * 0.016, 0.008, 0.17));
  // mão direita (empunhadura) — igual à da carabina
  hand(P, M.arms, { palm: V(0.01, -0.09, 0.11), palmRot: new THREE.Euler(-0.3, 0, 0), size: [0.024, 0.07, 0.05],
    fingers: [[V(0.004, -0.053, 0.07), V(-0.018, -0.055, 0.074)], [V(0.006, -0.071, 0.074), V(-0.018, -0.073, 0.078)], [V(0.006, -0.087, 0.078), V(-0.018, -0.089, 0.082)], [V(0.006, -0.103, 0.084), V(-0.016, -0.105, 0.088)]],
    thumb: [V(-0.018, -0.055, 0.1), V(-0.024, -0.035, 0.065)], wrist: V(0.014, -0.13, 0.14), elbow: V(0.11, -0.255, 0.37) });
  limb(P, V(0.021, -0.045, 0.045), V(0.022, -0.041, 0.008), 0.0082, 0.0082, M.arms.glove, 6, true);
  // mão esquerda (lhand): origem no centro da telha; antebraço até fora da tela
  const L = (x: number, y: number, z: number) => V(x, y, z);
  hand(LH, M.arms, { palm: L(-0.024, -0.004, 0), palmRot: new THREE.Euler(0, 0, 0.5), size: [0.022, 0.05, 0.075],
    fingers: [[L(-0.016, -0.014, -0.027), L(0.022, -0.008, -0.022)], [L(-0.016, -0.016, -0.007), L(0.024, -0.01, -0.004)], [L(-0.016, -0.016, 0.013), L(0.024, -0.01, 0.014)], [L(-0.014, -0.014, 0.031), L(0.022, -0.008, 0.03)]],
    thumb: [L(-0.032, 0.02, 0.018), L(-0.028, 0.034, -0.03)], wrist: L(-0.047, -0.02, 0.05), elbow: L(-0.16, -0.18, 0.26) });
  const root = P.build(), stock = ST.build(), pump = PU.build(), lhand = LH.build();
  pump.position.set(0, G.pumpY, G.pumpZ); lhand.position.copy(pump.position); root.add(stock, pump, lhand);
  // cartucho na ponta dos dedos (vermelho, base de latão; sem luz para ficar legível)
  const shell = new THREE.Group(); const red = new THREE.MeshBasicMaterial({ color: 0xd8322a }), brass = new THREE.MeshBasicMaterial({ color: 0xd9ad45 });
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.056, 10), red); const base = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.013, 10), brass); base.position.y = -0.03; shell.add(hull, base);
  shell.rotation.set(-Math.PI / 2, 0, 0); shell.position.set(-0.032, -0.006, -0.012); shell.visible = false; lhand.add(shell);
  const mag = new THREE.Group(); mag.visible = false; root.add(mag); // sem carregador destacável
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.018, G.muzzleZ); root.add(muzzle);
  return { root, stock, pump, lhand, shell, mag, muzzle, mats: [red, brass] };
}
