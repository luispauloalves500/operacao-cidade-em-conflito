/** v0.7.2 — plantas dos interiores visitáveis (puro, sem Three.js, testável). Cada planta gera, a partir do prédio:
 *  caixas (paredes internas, mobília, balcões, prateleiras, pessoas) em coordenadas de mundo, quais delas colidem,
 *  pontos de luz e pontos de interesse (porta, dentro, balcão, atendente, local do assalto, andar de cima).
 *  Eixos locais: o = profundidade (da fachada para dentro), t = lateral (ao longo da fachada). */
import { SIDEWALK_H, facadeOf, interiorFits, type Building, type Rect, type InteriorKind } from './layout';
export type { InteriorKind };
export const INTERIOR_LABEL: Record<InteriorKind, string> = { bar: 'Padaria / bar', farmacia: 'Farmácia', mercadinho: 'Mercadinho', predio: 'Prédio residencial (portaria + 2 apartamentos)', barbearia: 'Salão / barbearia', lanchonete: 'Lanchonete', oficina: 'Oficina mecânica', deposito: 'Escritório do depósito industrial' };
export interface IBox { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; c: number; col?: boolean; tag?: string; f?: string; emi?: boolean; }
export interface P3 { x: number; y: number; z: number; }
/** v0.7.3: pessoas do interior (atendente/cliente) são NPCs com reação a tiros — não fazem parte da malha estática. */
export interface INpc { x: number; y: number; z: number; yaw: number; shirt: number; seated: boolean; role: 'clerk' | 'customer'; }
export interface InteriorPlan {
  kind: InteriorKind; name: string; b: Building; rect: Rect; inner: Rect;
  /** vão da porta (pontos na fachada), largura e altura */
  door: { x0: number; z0: number; x1: number; z1: number; w: number; h: number };
  /** altura útil oca (andares ocos × pé-direito) */
  hollow: number; boxes: IBox[]; lights: P3[]; npcs: INpc[];
  /** v0.7.3: ligação de navegação entre andares (pé e topo da escada, faixa da escada em mundo, altura do 1º andar) */
  stair?: { bottom: P3; top: P3; band: Rect; yF: number; /** porta do apto 102 no patamar */ door: P3 };
  spots: { outside: P3; inside: P3; counter: P3; clerk: P3; robber: P3; victim: P3; deep: P3; up?: P3; apt?: P3[] };
}
export const IN_H = 3, WALL_T = 0.25;
const DOOR_W: Record<InteriorKind, number> = { bar: 1.8, farmacia: 1.8, mercadinho: 2.0, predio: 1.6, deposito: 2.6, barbearia: 1.6, lanchonete: 2.0, oficina: 3.4 };
const doorH = (k: InteriorKind) => (k === 'deposito' ? 3.2 : k === 'oficina' ? 2.9 : 2.35);

export function planInterior(b: Building, kind: InteriorKind, name: string): InteriorPlan {
  const s = facadeOf(b, name); const W = s.w!, D = s.d!; const y0 = SIDEWALK_H; const T = WALL_T;
  const at = (o: number, t: number) => ({ x: s.x - s.nx * o - s.nz * t, z: s.z - s.nz * o + s.nx * t });
  const p3 = (o: number, t: number, y = y0): P3 => ({ ...at(o, t), y });
  const boxes: IBox[] = [];
  /** caixa local (o0..o1, t0..t1, ya..yb) → AABB de mundo */
  const lb = (o0: number, o1: number, t0: number, t1: number, ya: number, yb: number, c: number, col = false, tag = 'movel', extra: Partial<IBox> = {}) => {
    const a = at(o0, t0), q = at(o1, t1);
    boxes.push({ x0: Math.min(a.x, q.x), z0: Math.min(a.z, q.z), x1: Math.max(a.x, q.x), z1: Math.max(a.z, q.z), y0: ya, y1: yb, c, col, tag, ...extra });
  };
  /** letra da face de mundo para uma direção local (do = +1 → para dentro; dt = +1 → lateral +) */
  const faceOf = (dO: number, dT: number) => { const x = -s.nx * dO - s.nz * dT, z = -s.nz * dO + s.nx * dT; return Math.abs(x) > Math.abs(z) ? (x > 0 ? 'E' : 'W') : (z > 0 ? 'S' : 'N'); };
  const allBut = (dO: number, dT: number) => 'NSEWTB'.replace(faceOf(dO, dT), '');
  const hollowFloors = kind === 'predio' ? 2 : kind === 'deposito' ? b.floors : 1;
  const HH = hollowFloors * IN_H; const top = y0 + HH; const dw = DOOR_W[kind]; const dh = doorH(kind);
  const L = W / 2 - T, Dd = D - T; // faces internas
  const palette: Record<InteriorKind, { wall: number; floor: number; ceil: number }> = {
    bar: { wall: 0xe9dcc0, floor: 0x9a7a58, ceil: 0xf2eee6 }, farmacia: { wall: 0xcfdcd6, floor: 0xa9b3ad, ceil: 0xe2e6e3 } /* v0.7.3: menos estourada */,
    mercadinho: { wall: 0xe8e4d2, floor: 0xbfb8a6, ceil: 0xf4f2ec }, barbearia: { wall: 0xd9c7a8, floor: 0xb9b2a8, ceil: 0xefe9df }, lanchonete: { wall: 0xf0d79a, floor: 0xb8574a, ceil: 0xf3efe6 }, oficina: { wall: 0xa9a49a, floor: 0x6f6d68, ceil: 0x8e8b84 }, predio: { wall: 0xe6dfcf, floor: 0x8e8a80, ceil: 0xf2efe8 }, deposito: { wall: 0xb9b6ad, floor: 0x7c7a74, ceil: 0x9a978e },
  };
  const P = palette[kind];
  // ---------- casca: paredes internas com colisão (sem a face externa: a fachada é desenhada pelo bairro) ----------
  lb(0, T, -W / 2, -dw / 2, 0, top, P.wall, true, 'parede', { f: allBut(-1, 0) });
  lb(0, T, dw / 2, W / 2, 0, top, P.wall, true, 'parede', { f: allBut(-1, 0) });
  lb(0, T, -dw / 2, dw / 2, y0 + dh, top, P.wall, true, 'parede', { f: allBut(-1, 0) }); // verga
  lb(Dd, D, -W / 2, W / 2, 0, top, P.wall, true, 'parede', { f: allBut(1, 0) });
  lb(T, Dd, -W / 2, -L, 0, top, P.wall, true, 'parede', { f: allBut(0, -1) });
  lb(T, Dd, L, W / 2, 0, top, P.wall, true, 'parede', { f: allBut(0, 1) });
  // batentes da porta (moldura) e piso/teto
  lb(-0.02, T + 0.02, -dw / 2 - 0.1, -dw / 2, y0, y0 + dh + 0.1, 0x5a4a3a); lb(-0.02, T + 0.02, dw / 2, dw / 2 + 0.1, y0, y0 + dh + 0.1, 0x5a4a3a); lb(-0.02, T + 0.02, -dw / 2 - 0.1, dw / 2 + 0.1, y0 + dh, y0 + dh + 0.1, 0x5a4a3a);
  lb(T, Dd, -L, L, y0 - 0.02, y0 + 0.01, P.floor, false, 'piso', { f: 'T' });
  lb(T, Dd, -L, L, top - 0.02, top, P.ceil, false, 'teto', { f: 'B' });
  lb(T, Dd, -L, -L + 0.02, y0, y0 + 0.12, 0x6d655b); lb(T, Dd, L - 0.02, L, y0, y0 + 0.12, 0x6d655b); lb(Dd - 0.02, Dd, -L, L, y0, y0 + 0.12, 0x6d655b); // rodapé
  const lights: P3[] = [];
  const lamp = (o: number, t: number, y: number) => { lb(o - 0.5, o + 0.5, t - 0.12, t + 0.12, y - 0.06, y - 0.01, 0xfff4d8, false, 'luz', { emi: true, f: 'B' }); };
  const npcs: INpc[] = []; const npcYaw = Math.atan2(s.nx, s.nz);
  const person = (o: number, t: number, shirt: number, seated = false, yy = y0, role: INpc['role'] = npcs.length ? 'customer' : 'clerk') => { // v0.7.3: NPC (atendente/cliente)
    npcs.push({ ...at(o, t), y: yy, yaw: npcYaw, shirt, seated, role });
  };
  const shelf = (o0: number, o1: number, t0: number, t1: number, h: number, body: number, levels: number, seed: number) => { // gôndola com produtos coloridos
    lb(o0, o1, t0, t1, y0, y0 + h, body, true, 'prateleira');
    const cols = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0xe67e22, 0x8e44ad, 0xecf0f1, 0x16a085];
    const alongO = o1 - o0 > t1 - t0; const n = Math.max(2, Math.round((alongO ? o1 - o0 : t1 - t0) / 0.5));
    for (let l = 0; l < levels; l++) for (let k = 0; k < n; k++) {
      const c = cols[(k * 3 + l * 5 + seed) % cols.length]; const y = y0 + 0.25 + l * ((h - 0.35) / levels); const hh = 0.18 + ((k + l + seed) % 3) * 0.06;
      if (alongO) { const a = o0 + (k / n) * (o1 - o0); lb(a + 0.04, a + (o1 - o0) / n - 0.04, t0 - 0.04, t1 + 0.04, y, y + hh, c); }
      else { const a = t0 + (k / n) * (t1 - t0); lb(o0 - 0.04, o1 + 0.04, a + 0.04, a + (t1 - t0) / n - 0.04, y, y + hh, c); }
    }
  };
  let stair: InteriorPlan['stair'];
  const spots: InteriorPlan['spots'] = { outside: p3(-1.6, 0), inside: p3(1.4, 0), counter: p3(2, 0), clerk: p3(2.5, 0), robber: p3(D * 0.5, 0), victim: p3(2.5, 0), deep: p3(D - 1.5, 0) };
  if (kind === 'mercadinho') {
    // caixa (balcão) à direita da entrada, freezers na parede esquerda, 2 gôndolas, prateleira no fundo
    lb(1.0, 1.8, L - 2.3, L - 0.9, y0, y0 + 1.0, 0x7b5a3c, true, 'balcao'); lb(1.2, 1.6, L - 1.8, L - 1.4, y0 + 1.0, y0 + 1.25, 0x333333); lb(1.25, 1.55, L - 1.75, L - 1.45, y0 + 1.25, y0 + 1.27, 0x66ffcc, false, 'tela', { emi: true });
    person(1.3, L - 0.45, 0xd35400); spots.clerk = p3(1.3, L - 0.45); spots.counter = p3(1.4, L - 2.9); spots.victim = spots.clerk;
    lb(2.2, Dd - 0.8, -L, -L + 0.75, y0, y0 + 2.0, 0xd5d8dc, true, 'freezer'); lb(2.25, Dd - 0.85, -L + 0.75, -L + 0.77, y0 + 0.2, y0 + 1.9, 0xbfe9ff, false, 'vidro', { emi: true });
    const g1 = Math.min(-0.2, -L + 2.1), g2 = Math.max(g1 + 2.0, 0.9);
    if (g2 + 0.7 < L - 0.9) { shelf(3.0, Dd - 1.6, g1 - 0.35, g1 + 0.35, 1.6, 0x9aa3ab, 3, 1); shelf(3.0, Dd - 1.6, g2 - 0.35, g2 + 0.35, 1.6, 0x9aa3ab, 3, 4); }
    else shelf(3.0, Dd - 1.6, -0.35, 0.35, 1.6, 0x9aa3ab, 3, 2);
    shelf(Dd - 0.5, Dd, -L + 1.0, L - 0.2, 2.0, 0x8a8f94, 4, 6);
    person(Math.min(Dd - 1.4, 3.6), (g1 + g2) / 2 > L - 1 ? 0.9 : (g1 + g2) / 2, 0x7d3c98); // cliente entre as gôndolas
    spots.robber = p3(Math.min(2.3, D * 0.4), L - 2.6); spots.deep = p3(Dd - 1.1, (g1 + g2) / 2 > L - 1 ? 0 : g1 + 0.95);
    lamp(D * 0.33, 0, top); lamp(D * 0.7, 0, top); lights.push(p3(D * 0.5, 0, top - 0.4));
  } else if (kind === 'farmacia') {
    // balcão transversal no fundo (passagem lateral), prateleiras atrás do balcão, 2 gôndolas baixas, cadeira de espera
    const cb = Dd - 1.9; lb(cb, cb + 0.6, -L + 0.2, L - 1.2, y0, y0 + 1.05, 0xf4f6f6, true, 'balcao'); lb(cb - 0.02, cb, -L + 0.2, L - 1.2, y0 + 0.2, y0 + 0.9, 0x1e8449);
    shelf(Dd - 0.45, Dd, -L + 0.2, L - 0.2, 2.1, 0xe5e8e8, 5, 3);
    person(cb + 0.95, -0.8, 0xffffff); spots.clerk = p3(cb + 0.95, -0.8); spots.counter = p3(cb - 0.7, -0.8); spots.victim = spots.clerk;
    shelf(2.4, Math.max(3.2, cb - 1.3), -L + 0.35, -L + 1.0, 1.4, 0xd0d3d4, 3, 7); shelf(2.4, Math.max(3.2, cb - 1.3), 0.6, 1.25, 1.2, 0xd0d3d4, 3, 2);
    lb(1.0, 1.5, L - 0.6, L - 0.1, y0, y0 + 0.45, 0x2471a3, true); lb(1.0, 1.5, L - 0.15, L - 0.1, y0 + 0.45, y0 + 0.9, 0x2471a3);
    lb(0.9, 1.6, -L, -L + 0.04, y0 + 1.3, y0 + 2.0, 0x27ae60, false, 'cruz', { emi: true }); // cruz verde interna
    person(cb - 0.7, -1.6, 0xb03a2e); // cliente no balcão
    spots.robber = p3(cb - 1.0, 0.2); spots.deep = p3(cb - 0.8, L - 0.6);
    lamp(D * 0.3, 0, top); lamp(D * 0.66, 0, top); lights.push(p3(D * 0.5, 0, top - 0.4));
  } else if (kind === 'bar') {
    // balcão em L à direita, garrafas na parede, banquetas, 2 mesas com cadeiras, vitrine de pães, clientes
    const c0 = L - 1.7; lb(1.6, Dd - 1.0, c0, c0 + 0.6, y0, y0 + 1.1, 0x6e4b2a, true, 'balcao'); lb(1.6, Dd - 1.0, c0 - 0.08, c0 + 0.6, y0 + 1.1, y0 + 1.16, 0x3b2a1c);
    lb(1.7, 2.9, c0 - 0.02, c0 + 0.5, y0 + 1.16, y0 + 1.6, 0xfff1c9, false, 'vitrine', { emi: true });
    shelf(2.0, Dd - 0.8, L - 0.35, L, 2.0, 0x4a3426, 3, 5);
    for (let k = 0; k < 3; k++) { const o = 2.4 + k * 1.1; if (o > Dd - 1.4) break; lb(o - 0.18, o + 0.18, c0 - 0.6, c0 - 0.24, y0, y0 + 0.72, 0x8b1e1e, true, 'banco'); }
    person(Math.min(3.0, Dd - 1.6), L - 0.85, 0xf5f5f5); spots.clerk = p3(Math.min(3.0, Dd - 1.6), L - 0.85); spots.counter = p3(2.8, c0 - 1.1); spots.victim = spots.clerk;
    const tables = [[2.6, -L + 1.0], [Math.min(D - 2.0, 5.2), -L + 1.0]];
    tables.forEach(([o, t], i) => { lb(o - 0.4, o + 0.4, t - 0.4, t + 0.4, y0, y0 + 0.75, 0xd9d2c3, true, 'mesa'); for (const dt of [-0.65, 0.65]) lb(o - 0.2, o + 0.2, t + dt - 0.2, t + dt + 0.2, y0, y0 + 0.45, 0xa04020, false); if (i === 0) person(o, t - 0.65, 0x2e86c1, true); });
    lb(Dd - 0.4, Dd, -L + 0.3, -L + 1.6, y0 + 1.3, y0 + 2.0, 0x1b1b1b, false, 'tv'); lb(Dd - 0.42, Dd - 0.4, -L + 0.35, -L + 1.55, y0 + 1.35, y0 + 1.95, 0x5dade2, false, 'tela', { emi: true });
    person(2.4, c0 - 0.9, 0x1e8449); // cliente no balcão
    spots.robber = p3(2.4, -0.2); spots.deep = p3(Dd - 1.2, -0.5);
    lamp(D * 0.3, -0.5, top); lamp(D * 0.68, -0.5, top); lights.push(p3(D * 0.5, 0, top - 0.4));
  } else if (kind === 'predio') {
    // portaria: caixas de correio, escada encostada na parede direita subindo para o fundo, laje do 1º andar com vão,
    // corredor e dois apartamentos (frente e fundos) separados por divisórias com portas.
    const sw = 1.3, t0 = L - sw, step = 0.25, n = Math.round(IN_H / step), tread = 0.3, land = 1.4; const sEnd = Dd - land, sStart = sEnd - n * tread; const yF = y0 + IN_H;
    for (let k = 0; k < n; k++) lb(sStart + k * tread, sEnd, t0, L, 0, y0 + (k + 1) * step, k % 2 ? 0xa49c8e : 0x9a9284, true, 'escada');
    lb(sStart, sEnd, t0 - 0.06, t0, y0 + 0.9, y0 + 1.0, 0x3a3a3a); // corrimão
    // laje do 1º andar (colisão) com o vão da escada
    const slab = (o0: number, o1: number, ta: number, tb: number) => lb(o0, o1, ta, tb, yF - 0.18, yF, 0xbdb6a8, true, 'laje', { f: 'TB' });
    slab(T, Dd, -L, t0); slab(T, sStart, t0, L); slab(sEnd, Dd, t0, L);
    lb(T, Dd, -L, L, yF + 0.0, yF + 0.01, 0x9a6f4a, false, 'piso', { f: 'T' });
    lb(T, Dd, -L, L, y0 + 2 * IN_H - 0.02, y0 + 2 * IN_H, P.ceil, false, 'teto', { f: 'B' });
    // guarda-corpo do vão
    lb(sStart, sEnd, t0 - 0.05, t0, yF, yF + 1.0, 0x3a3a3a, true, 'guarda');
    // caixas de correio + capacho + vaso
    lb(1.2, 2.6, -L, -L + 0.3, y0 + 1.0, y0 + 1.7, 0x7f8c8d); lb(0.3, 1.1, -0.6, 0.6, y0, y0 + 0.02, 0x5d4037); lb(1.0, 1.4, L - 0.5, L - 0.1, y0, y0 + 0.9, 0x6e8b3d, true);
    // divisórias do 1º andar: corredor do lado da escada; apto 101 (frente) e 102 (fundos)
    const cw = t0 - 0.12, mid = (T + Dd) / 2;
    const wallO = (o0: number, o1: number) => lb(o0, o1, cw, t0, yF, yF + IN_H, P.wall, true, 'divisoria');
    const da0 = Math.max(T + 0.5, Math.min(sStart - 1.25, mid - 1.1)), db0 = sEnd + 0.1; // porta A no corredor da frente; porta B no patamar
    wallO(T, da0); wallO(da0 + 0.95, db0); wallO(db0 + 0.95, Dd); // duas portas no corredor
    lb(mid - 0.06, mid + 0.06, -L, cw, yF, yF + IN_H, P.wall, true, 'divisoria');
    // apto 101 (frente): sofá, TV, mesa; apto 102 (fundos): cama, guarda-roupa
    lb(T + 0.4, T + 1.2, -L + 0.1, -L + 2.0, yF, yF + 0.45, 0x2f4a6b, true); lb(T + 1.6, T + 2.1, -L + 0.4, -L + 1.4, yF, yF + 0.75, 0x8b6a48, true);
    lb(mid - 0.45, mid - 0.1, -L + 0.4, -L + 1.6, yF + 0.5, yF + 1.2, 0x111418); lb(mid - 0.46, mid - 0.45, -L + 0.45, -L + 1.55, yF + 0.55, yF + 1.15, 0x5dade2, false, 'tela', { emi: true });
    lb(Dd - 2.1, Dd - 0.1, -L + 0.1, -L + 1.5, yF, yF + 0.5, 0x5a4636, true); lb(Dd - 2.0, Dd - 0.2, -L + 0.15, -L + 1.45, yF + 0.5, yF + 0.62, 0xdfe6ee);
    lb(mid + 0.4, mid + 1.0, -L + 0.05, -L + 1.4, yF, yF + 2.0, 0x7a5a3e, true);
    person(1.9, L - 0.6 - sw, 0x566573); spots.clerk = p3(1.9, L - 0.6 - sw); spots.victim = spots.clerk; spots.counter = p3(1.9, 0);
    spots.up = p3(Dd - land / 2, t0 + sw / 2, yF); spots.apt = [p3(T + 1.0, (-L + cw) / 2, yF), p3(Dd - 1.0, (-L + cw) / 2 + 0.6, yF)];
    spots.robber = p3(D * 0.5, -0.4); spots.deep = p3(sStart - 0.6, 0);
    { const a = at(sStart - 0.9, t0 + 0.05), q = at(Dd, L - 0.05); stair = { bottom: p3(sStart - 0.6, t0 + sw / 2), top: p3(Dd - land / 2, t0 + sw / 2, yF), band: { x0: Math.min(a.x, q.x), z0: Math.min(a.z, q.z), x1: Math.max(a.x, q.x), z1: Math.max(a.z, q.z) }, yF, door: p3(db0 + 0.47, cw - 0.06, yF) }; }
    lamp(D * 0.35, -0.3, yF - 0.18); lamp((T + mid) / 2, (-L + cw) / 2, y0 + 2 * IN_H); lamp((mid + Dd) / 2, (-L + cw) / 2, y0 + 2 * IN_H);
    lights.push(p3(D * 0.4, 0, yF - 0.5), p3(mid, -0.5, y0 + 2 * IN_H - 0.4));
  } else if (kind === 'barbearia') {
    // v0.7.3: salão/barbearia — 2–3 cadeiras de barbeiro diante do espelho, bancada, sofá de espera, caixa na entrada
    const nC = Math.max(2, Math.min(3, Math.floor((Dd - 2.6) / 1.6))); lb(1.8, Dd - 0.4, -L, -L + 0.5, y0 + 0.8, y0 + 0.9, 0x5d4037, true, 'balcao');
    lb(1.8, Dd - 0.4, -L, -L + 0.03, y0 + 1.1, y0 + 2.1, 0xcfe8f5, false, 'espelho', { emi: true });
    for (let k = 0; k < nC; k++) { const o = 2.4 + k * 1.6; lb(o - 0.3, o + 0.3, -L + 0.9, -L + 1.5, y0, y0 + 0.55, 0x222222, true, 'cadeira'); lb(o - 0.3, o + 0.3, -L + 0.85, -L + 1.55, y0 + 0.55, y0 + 0.7, 0xa93226); lb(o - 0.3, o + 0.3, -L + 1.45, -L + 1.6, y0 + 0.7, y0 + 1.4, 0xa93226); }
    lb(Math.max(2.0, Dd - 2.6), Dd - 0.4, L - 0.7, L - 0.1, y0, y0 + 0.45, 0x2c3e50, true, 'banco'); lb(Math.max(2.0, Dd - 2.6), Dd - 0.4, L - 0.15, L - 0.1, y0 + 0.45, y0 + 0.95, 0x2c3e50);
    lb(0.7, 1.3, L - 1.3, L - 0.3, y0, y0 + 1.0, 0x6e4b2a, true, 'balcao');
    lb(Dd - 0.05, Dd, -1.0, 1.0, y0 + 1.2, y0 + 2.0, 0x1b4f72, false, 'quadro', { emi: true }); // poste/quadro de cortes
    person(2.4, -L + 2.1, 0x111111); spots.clerk = p3(2.4, -L + 2.1); spots.victim = spots.clerk; spots.counter = p3(1.0, L - 1.8);
    person(2.4, -L + 1.2, 0xecf0f1, true); person(Math.max(2.3, Dd - 1.5), L - 0.45, 0x7d6608, true);
    spots.robber = p3(Math.min(2.6, D * 0.35), 0.4); spots.deep = p3(Dd - 0.9, 0.3);
    lamp(D * 0.35, -0.5, top); lamp(D * 0.7, -0.5, top); lights.push(p3(D * 0.5, 0, top - 0.4));
  } else if (kind === 'lanchonete') {
    // v0.7.3: lanchonete — balcão comprido com banquetas, chapa e estufa atrás, cardápio luminoso, geladeira, 2 mesas
    const c0 = -L + 1.6; lb(1.4, Dd - 1.2, c0, c0 + 0.6, y0, y0 + 1.05, 0xb03a2e, true, 'balcao'); lb(1.4, Dd - 1.2, c0 - 0.1, c0 + 0.6, y0 + 1.05, y0 + 1.1, 0xd5d8dc);
    lb(2.0, 3.4, -L, -L + 0.6, y0, y0 + 0.9, 0x7f8c8d, true, 'chapa'); lb(2.05, 3.35, -L + 0.05, -L + 0.55, y0 + 0.9, y0 + 0.93, 0x2c2c2c);
    lb(Math.min(Dd - 1.4, 3.8), Math.min(Dd - 0.6, 4.6), -L, -L + 0.6, y0, y0 + 1.9, 0xecf0f1, true, 'geladeira');
    lb(1.6, Math.min(Dd - 0.4, 4.2), -L, -L + 0.03, y0 + 1.6, y0 + 2.3, 0xf7dc6f, false, 'cardapio', { emi: true });
    lb(1.6, 2.6, c0 + 0.05, c0 + 0.5, y0 + 1.1, y0 + 1.5, 0xfdebd0, false, 'estufa', { emi: true });
    for (let k = 0; k < 4; k++) { const o = 1.9 + k * 0.9; if (o > Dd - 1.5) break; lb(o - 0.17, o + 0.17, c0 + 0.85, c0 + 1.19, y0, y0 + 0.72, 0xd4ac0d, true, 'banco'); }
    const tabs = [[2.4, L - 1.0], [Math.min(Dd - 1.2, 4.6), L - 1.0]];
    tabs.forEach(([o, t], i) => { lb(o - 0.4, o + 0.4, t - 0.4, t + 0.4, y0, y0 + 0.75, 0xfdfefe, true, 'mesa'); for (const d of [-0.65, 0.65]) lb(o + d - 0.2, o + d + 0.2, t - 0.2, t + 0.2, y0, y0 + 0.45, 0xc0392b, false); if (i === 0) person(o - 0.65, t, 0x5b2c6f, true); });
    person(2.6, -L + 1.0, 0xfdfefe); spots.clerk = p3(2.6, -L + 1.0); spots.victim = spots.clerk; spots.counter = p3(2.6, c0 + 1.6);
    person(3.0, c0 + 1.5, 0x117a65);
    spots.robber = p3(Math.min(2.2, D * 0.35), 0.3); spots.deep = p3(Dd - 0.9, 0.2);
    lamp(D * 0.3, 0, top); lamp(D * 0.68, 0, top); lights.push(p3(D * 0.5, 0, top - 0.4));
  } else if (kind === 'oficina') {
    // v0.7.3: oficina mecânica — porta larga, elevador com carro, bancada de ferramentas, pneus, tambores de óleo, balcão
    const cx = Math.min(D * 0.55, Dd - 3.2); lb(cx - 2.2, cx + 2.2, -1.6, -1.4, y0, y0 + 0.12, 0xf1c40f, false); lb(cx - 2.2, cx + 2.2, 1.4, 1.6, y0, y0 + 0.12, 0xf1c40f, false);
    lb(cx - 2.0, cx + 2.0, -0.9, 0.9, y0 + 1.1, y0 + 1.75, 0x2471a3, true, 'carro'); lb(cx - 1.0, cx + 1.1, -0.8, 0.8, y0 + 1.75, y0 + 2.25, 0x1b4f72, true, 'carro');
    for (const t of [-1.25, 1.25]) lb(cx - 0.12, cx + 0.12, t - 0.12, t + 0.12, y0, y0 + 1.1, 0xc0392b, true, 'elevador');
    for (const [o, t] of [[cx - 1.3, -0.95], [cx + 1.3, -0.95], [cx - 1.3, 0.75], [cx + 1.3, 0.75]]) lb(o - 0.33, o + 0.33, t, t + 0.2, y0 + 0.85, y0 + 1.5, 0x111111);
    lb(Dd - 0.7, Dd, -L + 0.3, L - 2.4, y0, y0 + 0.9, 0x7b241c, true, 'bancada'); lb(Dd - 0.05, Dd, -L + 0.3, L - 2.4, y0 + 1.1, y0 + 2.2, 0x515a5a, false, 'painel');
    for (let k = 0; k < 4; k++) lb(1.2, 1.9, L - 0.75, L - 0.05, y0 + k * 0.22, y0 + k * 0.22 + 0.2, 0x1c1c1c, k === 0, 'pneu');
    for (let k = 0; k < 3; k++) lb(Dd - 1.3, Dd - 0.7, L - 0.7 - k * 0.65, L - 0.1 - k * 0.65, y0, y0 + 0.9, k % 2 ? 0x1e8449 : 0x2e4053, true, 'tambor');
    lb(1.0, 1.6, -L + 0.1, -L + 1.6, y0, y0 + 1.0, 0x6e4b2a, true, 'balcao');
    person(cx + 2.6, 1.7, 0x1f3a93); spots.clerk = p3(1.3, -L + 2.0); person(1.3, -L + 2.0, 0x6c3483); spots.victim = spots.clerk; spots.counter = p3(2.1, -L + 1.0);
    spots.robber = p3(Math.max(2.0, cx - 2.6), -0.2); spots.deep = p3(Dd - 1.3, -L + 1.2); spots.inside = p3(1.5, 0.6);
    lamp(D * 0.3, 0, top); lamp(D * 0.66, 0, top); lights.push(p3(D * 0.5, 0, top - 0.3));
  } else {
    // depósito industrial: porta larga, porta-paletes com caixas, empilhadeira, paletes no chão e um escritório envidraçado no fundo
    const ow = Math.min(5.0, W * 0.38), od = Math.min(4.2, D * 0.35); const oo = Dd - od, ot = -L + ow;
    lb(oo, oo + 0.12, -L, ot - 1.1, y0, y0 + 2.8, 0xd5d8dc, true, 'divisoria'); lb(oo, oo + 0.12, ot - 0.1, ot, y0, y0 + 2.8, 0xd5d8dc, true, 'divisoria');
    lb(oo + 0.12, Dd, ot - 0.12, ot, y0, y0 + 2.8, 0xd5d8dc, true, 'divisoria'); lb(oo, oo + 0.12, -L, ot, y0 + 2.8, y0 + 2.95, 0x7f8c8d);
    lb(oo - 0.01, oo, -L + 0.2, ot - 1.3, y0 + 1.0, y0 + 2.4, 0xaed6f1, false, 'vidro', { emi: true }); // janela do escritório (vidro claro)
    lb(oo + 0.12, Dd, -L, ot, y0 + 2.95, y0 + 3.0, 0xd9d9d9, false, 'forro', { f: 'TB' });
    lb(oo + 1.0, oo + 1.8, -L + 0.4, -L + 2.0, y0, y0 + 0.76, 0x6e4b2a, true, 'mesa'); lb(oo + 1.25, oo + 1.3, -L + 0.8, -L + 1.4, y0 + 0.76, y0 + 1.15, 0x222222); lb(oo + 1.31, oo + 1.32, -L + 0.84, -L + 1.36, y0 + 0.8, y0 + 1.12, 0x85c1e9, false, 'tela', { emi: true });
    lb(Dd - 0.5, Dd, ot - 1.6, ot - 0.2, y0, y0 + 1.4, 0x7f8c8d, true, 'arquivo');
    person(oo + 2.2, -L + 1.2, 0x1f618d, true); spots.clerk = p3(oo + 2.2, -L + 1.2); spots.victim = spots.clerk; spots.counter = p3(oo + 2.6, ot - 0.9);
    const rack = (t: number) => { for (const lv of [0, 1.4, 2.8]) lb(2.5, oo - 1.6, t - 0.5, t + 0.5, y0 + lv, y0 + lv + 0.08, 0xd35400, lv === 0, 'estante'); for (let o = 2.5; o <= oo - 1.6; o += 2.2) lb(o, o + 0.08, t - 0.5, t + 0.5, y0, y0 + 3.6, 0x2e4053, true, 'estante');
      for (let o = 2.7; o < oo - 1.9; o += 0.9) for (const lv of [0.08, 1.48, 2.88]) if (((o * 7 + lv * 3 + t) | 0) % 4 !== 0) lb(o, o + 0.75, t - 0.42, t + 0.42, y0 + lv, y0 + lv + 0.7, 0xb9935a); };
    if (oo - 1.6 > 4.5) { rack(L - 0.7); if (W > 12) rack(L - 4.6); }
    lb(1.6, 3.4, -L + 1.0, -L + 2.2, y0, y0 + 1.2, 0xf1c40f, true, 'empilhadeira'); lb(1.4, 1.6, -L + 1.1, -L + 2.1, y0, y0 + 2.4, 0x333333);
    for (let k = 0; k < 3; k++) lb(2.0 + k * 1.3, 3.1 + k * 1.3, 0.9, 2.1, y0, y0 + 0.15 + (k % 2) * 0.8, k % 2 ? 0xb9935a : 0x9c7a4a, true, 'palete');
    spots.robber = p3(Math.max(2.5, oo - 1.0), 0); spots.deep = p3(oo + 1.4, ot - 0.6); spots.inside = p3(1.6, -0.8);
    lamp(D * 0.3, 0, top); lamp(D * 0.6, 0, top); lamp(oo + od / 2, -L + ow / 2, y0 + 2.95); lights.push(p3(D * 0.45, 0, y0 + 4.0));
  }
  const dA = at(0, -dw / 2), dB = at(0, dw / 2);
  const inner = (() => { const a = at(T, -L), q = at(Dd, L); return { x0: Math.min(a.x, q.x), z0: Math.min(a.z, q.z), x1: Math.max(a.x, q.x), z1: Math.max(a.z, q.z) }; })();
  return { kind, name, b, rect: { x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 }, inner, door: { x0: dA.x, z0: dA.z, x1: dB.x, z1: dB.z, w: dw, h: dh }, hollow: HH, boxes, lights, spots, npcs, stair };
}
export const fits = interiorFits;
/** Ponto dentro do vão útil de um interior (para o jogo saber "dentro de onde" o jogador está). */
export function insideOf(p: InteriorPlan, x: number, z: number, m = 0): boolean { return x > p.inner.x0 - m && x < p.inner.x1 + m && z > p.inner.z0 - m && z < p.inner.z1 + m; }
/** Vão da porta ao longo da fachada (coordenada de mundo x para N/S, z para L/O) — usado pelo bairro para recortar a parede. */
export function doorSpan(b: Building): { a0: number; a1: number; h: number } {
  const k = b.interior!; const w = DOOR_W[k]; const ns = b.face === 'N' || b.face === 'S'; const mid = ns ? (b.x0 + b.x1) / 2 : (b.z0 + b.z1) / 2;
  return { a0: mid - w / 2, a1: mid + w / 2, h: doorH(k) };
}
