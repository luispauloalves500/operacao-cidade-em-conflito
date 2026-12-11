/** CP05 · Morro do Cruzeiro (fictício): constrói a favela a partir do MorroLayout.
 *  Geometria mesclada por setor (32 m) e material, com LOD em 3 níveis:
 *  hi (texturas + detalhes, perto) → lo (caixas coloridas, 1 draw call por setor) → far (morro inteiro em 1 malha, visto do bairro).
 *  Árvores, postes e caixas d'água são instanciados; fiação em uma única LineSegments. */
import * as THREE from 'three';
import { GeoBuilder } from './builder';
import type { CollisionWorld, Box } from './collision';
import { type MorroLayout, type MHouse, type MStair, type MBox, morroCollision, backdropHeight, MORRO } from './morroGen';
import { NavGrid } from '../ai/navgrid';
import * as P from './props';
import { Rng } from '../util/rng';

export interface MorroMaterials { facade: THREE.Material; brick: THREE.Material; roof: THREE.Material; asphalt: THREE.Material; detail: THREE.Material; prop: THREE.Material; car: THREE.Material; }
const CH = 32;
const HAZE = new THREE.Color(0xb9c6cf);
/** Faixa sem janelas da textura de fachada (muros, arrimos). */
const PLAIN_V = 0.93, PLAIN_SV = 45;

interface MChunk { center: THREE.Vector3; radius: number; hi: THREE.Mesh[]; lo: THREE.Mesh | null; hiOn: boolean; loOn: boolean; }
type HB = Record<'facade' | 'brick' | 'roof' | 'detail', GeoBuilder>;
export interface BarricadeState { i: number; x: number; z: number; y: number; kind: string; hp: number; maxHp: number; alive: boolean; boxes: Box[]; group: THREE.Group; fire: number[]; }

export class MorroWorld {
  readonly group = new THREE.Group();
  readonly chunks: MChunk[] = [];
  readonly geometries: THREE.BufferGeometry[] = [];
  readonly materials: THREE.Material[] = [];
  readonly barricades: BarricadeState[] = [];
  readonly nav: NavGrid;
  far!: THREE.Mesh; road!: THREE.Mesh; filler: THREE.Mesh | null = null;
  gateMesh!: THREE.Mesh; gateBox!: Box; gateOpen = false;
  triangles = 0;
  farMode = true;
  private inst: THREE.InstancedMesh[] = [];
  private wires!: THREE.LineSegments;
  private fire!: THREE.InstancedMesh; private smoke!: THREE.InstancedMesh;
  private fxParts: { b: number; x: number; y: number; z: number; ph: number; smoke: boolean; s: number }[] = [];
  private t = 0;

  constructor(readonly L: MorroLayout, private M: MorroMaterials, col: CollisionWorld) {
    const rng = new Rng(L.seed ^ 0x3a11);
    // ---------- colisão ----------
    for (const b of morroCollision(L)) col.addRect(b.x0, b.z0, b.x1, b.z1, b.y0, b.y1, b.tag);
    const c = L.compound;
    this.gateBox = col.addRect(c.gate.x0, c.gate.z0, c.gate.x1, c.gate.z1, c.y, c.y + 2.7, 'portao');
    for (const [i, bd] of L.barricades.entries()) {
      const boxes: Box[] = []; const hw = L.roadW / 2 + 0.2; const th = bd.kind === 'entulho' ? 1.15 : 0.9;
      if (bd.axis === 'z') boxes.push(col.addRect(bd.x - hw, bd.z - 0.9, bd.x + hw, bd.z + 0.9, bd.y - 0.5, bd.y + th, 'barricada'));
      else boxes.push(col.addRect(bd.x - 0.9, bd.z - hw, bd.x + 0.9, bd.z + hw, bd.y - 0.5, bd.y + th, 'barricada'));
      this.barricades.push({ i, x: bd.x, z: bd.z, y: bd.y, kind: bd.kind, hp: bd.hp, maxHp: bd.hp, alive: true, boxes, group: new THREE.Group(), fire: [] });
    }
    // portão fechado também bloqueia a navegação
    this.nav = NavGrid.fromHeights(col, L.rect, 0.5, 0.3);
    this.nav.maxExp = 60000;

    // ---------- geometria ----------
    const r = L.rect; const nx = Math.ceil((r.x1 - r.x0) / CH), nz = Math.ceil((r.z1 - r.z0) / CH);
    const his: HB[] = []; const los: GeoBuilder[] = [];
    const key = (x: number, z: number) => Math.min(nz - 1, Math.max(0, Math.floor((z - r.z0) / CH))) * nx + Math.min(nx - 1, Math.max(0, Math.floor((x - r.x0) / CH)));
    const hi = (x: number, z: number): HB => { const k = key(x, z); return (his[k] ??= { facade: new GeoBuilder(), brick: new GeoBuilder(), roof: new GeoBuilder(), detail: new GeoBuilder() }); };
    const lo = (x: number, z: number): GeoBuilder => { const k = key(x, z); return (los[k] ??= new GeoBuilder()); };
    const tanks: THREE.Matrix4[] = [], trees: THREE.Matrix4[] = [], palms: THREE.Matrix4[] = [], poles: THREE.Matrix4[] = [];
    const mtx = (x: number, y: number, z: number, rot = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(s, s, s));
    const roadB = new GeoBuilder();

    this.buildTerrain(hi, lo);
    this.buildRoad(roadB, hi, lo);
    for (const s of L.stairs) this.buildStair(s, hi(s.x0, (s.zTop + s.zBot) / 2), lo((s.x0 + s.x1) / 2, (s.zTop + s.zBot) / 2));
    for (const h of L.houses) this.buildHouse(h, hi((h.x0 + h.x1) / 2, (h.z0 + h.z1) / 2), lo((h.x0 + h.x1) / 2, (h.z0 + h.z1) / 2), rng, tanks);
    this.buildCompound(hi(c.x0 + 11, c.z0 + 10), lo(c.x0 + 11, c.z0 + 10), tanks);
    this.buildBar(hi((L.bar.x0 + L.bar.x1) / 2, L.bar.z0), rng);
    for (const t of L.trees) (rng.chance(0.2) ? palms : trees).push(mtx(t.x, t.y, t.z, rng.range(0, 6.28), rng.range(0.8, 1.15)));
    for (const p of L.poles) poles.push(mtx(p.x, p.y, p.z, Math.PI / 2));

    // casario de enchimento nas áreas fechadas entre a estrada e o morro (só caixas: inacessível)
    const filler = new GeoBuilder();
    { const pal = [0xa65f3e, 0xb86a44, 0xcfc2ab, 0x9fb88a, 0x8fa0b0, 0xc8907e, 0xd8c8a0, 0x9a8f80];
      for (const b of L.blocked) for (let x = b.x0 + 0.5; x < b.x1 - 3; ) { const w = rng.range(4, 7); for (let z = b.z0 + 0.5; z < b.z1 - 3; ) { const d = rng.range(4, 7);
        const xx = Math.min(x + w, b.x1 - 0.5), zz = Math.min(z + d, b.z1 - 0.5); const gy = backdropHeight(L, (x + xx) / 2, Math.max(z, zz)) - 0.5; const hgt = rng.range(2.8, 6.5);
        if (rng.chance(0.85)) filler.box(x, gy, z, xx, gy + hgt, zz, new THREE.Color(rng.pick(pal)).multiplyScalar(rng.range(0.75, 1)), 1, 1, 'NSEWT'); z = zz + rng.range(0, 1.2); } x += w + rng.range(0, 1.2); } }
    const fg = filler.build();
    // ---------- malhas por setor ----------
    const farB: THREE.BufferGeometry[] = [];
    const loMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }); this.materials.push(loMat);
    for (let k = 0; k < nx * nz; k++) {
      const hb = his[k], lb = los[k]; if (!hb && !lb) continue;
      const ch: MChunk = { center: new THREE.Vector3(), radius: 0, hi: [], lo: null, hiOn: true, loOn: false };
      const box = new THREE.Box3();
      if (hb) for (const [name, mat, shadow] of [['facade', M.facade, true], ['brick', M.brick, true], ['roof', M.roof, true], ['detail', M.detail, false]] as const) {
        const g = hb[name].build(); if (!g) continue;
        const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false;
        this.geometries.push(g); this.group.add(m); ch.hi.push(m); box.union(g.boundingBox!); this.triangles += g.index!.count / 3;
      }
      if (lb) { const g = lb.build(); if (g) { const m = new THREE.Mesh(g, loMat); m.matrixAutoUpdate = false; m.receiveShadow = false; m.visible = false; this.geometries.push(g); this.group.add(m); ch.lo = m; box.union(g.boundingBox!); farB.push(g); } }
      box.getCenter(ch.center); ch.radius = box.getSize(new THREE.Vector3()).length() / 2;
      this.chunks.push(ch);
    }
    if (fg) { this.filler = new THREE.Mesh(fg, loMat); this.filler.matrixAutoUpdate = false; this.filler.receiveShadow = true; this.group.add(this.filler); this.geometries.push(fg); farB.push(fg); }
    // estrada (1 malha) e malha distante (cores com neblina embutida, sem fog — combina com a encosta de fundo)
    const rg = roadB.build()!; this.road = new THREE.Mesh(rg, M.asphalt); this.road.receiveShadow = true; this.road.matrixAutoUpdate = false; this.group.add(this.road); this.geometries.push(rg);
    {
      const parts = farB.map((g) => { const c2 = g.clone(); c2.deleteAttribute('uv'); return c2; });
      const rf = rg.clone(); rf.deleteAttribute('uv'); const cc = new Float32Array(rf.attributes.position.count * 3); for (let i = 0; i < cc.length; i += 3) { cc[i] = 0.3; cc[i + 1] = 0.3; cc[i + 2] = 0.31; } rf.setAttribute('color', new THREE.BufferAttribute(cc, 3)); parts.push(rf);
      const merged = mergeIndexed(parts); parts.forEach((p) => p.dispose());
      const col3 = merged.attributes.color as THREE.BufferAttribute; const tc = new THREE.Color();
      for (let i = 0; i < col3.count; i++) { tc.setRGB(col3.getX(i), col3.getY(i), col3.getZ(i)).multiplyScalar(0.7).lerp(HAZE, 0.3); col3.setXYZ(i, tc.r, tc.g, tc.b); }
      const fm = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }); this.materials.push(fm);
      this.far = new THREE.Mesh(merged, fm); this.far.matrixAutoUpdate = false; this.group.add(this.far); this.geometries.push(merged);
    }
    // instanciados
    const addInst = (geo: THREE.BufferGeometry, list: THREE.Matrix4[], shadow: boolean) => {
      if (!list.length) return; const im = new THREE.InstancedMesh(geo, M.prop, list.length); list.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = shadow; im.receiveShadow = true; im.matrixAutoUpdate = false; im.computeBoundingSphere(); this.group.add(im); this.inst.push(im); this.geometries.push(geo);
      this.triangles += ((geo.index ? geo.index.count : geo.attributes.position.count) / 3) * list.length;
    };
    addInst(P.treeGeo(), trees, true); addInst(P.palmGeo(), palms, true); addInst(P.utilityPoleGeo(), poles, true); addInst(P.tankGeo(), tanks, false);
    this.wires = this.buildWires(rng); this.group.add(this.wires);
    this.buildGate(); this.buildBarricades(rng);
    this.setFar(true);
  }

  // ======================================================================= terreno
  private buildTerrain(hi: (x: number, z: number) => HB, lo: (x: number, z: number) => GeoBuilder): void {
    const L = this.L, F = L.favela; const TT = L.terraces; const top = TT[TT.length - 1];
    const ground = 0xf2ebe0, earth = new THREE.Color(0x8a7a62), wall = new THREE.Color(0xb3ab9c);
    // tiras de 16 m em x para cair no setor certo
    const strips = (x0: number, x1: number, f: (a: number, b: number) => void) => { for (let x = x0; x < x1 - 0.01; x += 16) f(x, Math.min(x1, x + 16)); };
    const plane = (z0: number, z1: number, y: number, color: number, loColor: number) => strips(F.x0, F.x1, (a, b) => {
      for (let z = z1; z > z0 + 0.01; z -= 16) { const zz = Math.max(z0, z - 16); hi(a, (z + zz) / 2).roof.box(a, y - 0.2, zz, b, y, z, color, 4, 4, 'T'); lo(a, (z + zz) / 2).box(a, y - 0.2, zz, b, y, z, loColor, 1, 1, 'T'); }
    });
    plane(L.largo.z0, L.largo.z1, L.largo.y, 0xf6efe4, 0x9a948a);
    for (const T of TT) plane(T.z0, T.z1, T.y, ground, 0x948d82);
    plane(L.rect.z0, top.z0, top.y, 0xa8b878, 0x5f6b40); // mata do topo (capim)
    // muros de arrimo (face sul de cada patamar) e testeiras laterais
    const levels = [{ z1: L.largo.z1, y: L.largo.y, prev: 0 }, ...TT.map((T, i) => ({ z1: T.z1, y: T.y, prev: i === 0 ? L.largo.y : TT[i - 1].y }))];
    for (const lv of levels.slice(1)) strips(F.x0, F.x1, (a, b) => {
      hi(a, lv.z1).facade.wall('S', a, lv.z1 - 0.2, b, lv.z1, lv.prev - 0.2, lv.y, [a / 6.4, PLAIN_V, b / 6.4, PLAIN_V + (lv.y - lv.prev) / PLAIN_SV], wall, 0.7);
      lo(a, lv.z1).wall('S', a, lv.z1 - 0.2, b, lv.z1, lv.prev, lv.y, [0, 0, 1, 1], 0x8f897e);
    });
    const ends = [{ z0: L.largo.z0, z1: L.largo.z1, y: L.largo.y }, ...TT.map((T) => ({ z0: T.z0, z1: T.z1, y: T.y })), { z0: L.rect.z0, z1: top.z0, y: top.y }];
    for (const e of ends) for (const side of ['W', 'E'] as const) {
      const x = side === 'W' ? F.x0 : F.x1; const yb = Math.max(0, e.y - 9);
      hi(x, (e.z0 + e.z1) / 2).facade.wall(side, x, e.z0, x, e.z1, yb, e.y, [e.z0 / 6.4, PLAIN_V, e.z1 / 6.4, PLAIN_V + (e.y - yb) / PLAIN_SV], earth, 0.6);
      lo(x, (e.z0 + e.z1) / 2).wall(side, x, e.z0, x, e.z1, yb, e.y, [0, 0, 1, 1], 0x6e6250);
    }
    // largo: face sul (onde não há casas) — barranco até a estrada
    strips(F.x0, F.x1, (a, b) => { hi(a, L.largo.z1).facade.wall('S', a, L.largo.z1, b, L.largo.z1, 0, L.largo.y, [a / 6.4, PLAIN_V, b / 6.4, PLAIN_V + L.largo.y / PLAIN_SV], earth, 0.6); });
    // mureta do beco 0 sobre o largo (recalculada como na colisão)
    for (const b of morroCollision(L).filter((q) => q.tag === 'mureta' && Math.abs(q.z1 - L.largo.z0) < 0.01)) {
      hi(b.x0, b.z0).facade.box(b.x0, TT[0].y, b.z0, b.x1, b.y1, b.z1, 0xd9d0c0, 6.4, PLAIN_SV, 'NSEWT', 0, PLAIN_V);
    }
  }

  // ======================================================================= estrada
  private buildRoad(rb: GeoBuilder, hi: (x: number, z: number) => HB, lo: (x: number, z: number) => GeoBuilder): void {
    const L = this.L, hw = L.roadW / 2, SW = MORRO.sidewalk;
    for (const [gi, g] of L.road.entries()) {
      const lo2 = Math.min(g.a, g.b), hi2 = Math.max(g.a, g.b); const ext = gi < L.road.length - 1 ? hw + SW : 0;
      const yAt = (s: number) => g.ya + (g.yb - g.ya) * Math.max(0, Math.min(1, (s - g.a) / (g.b - g.a)));
      const n = Math.ceil((hi2 - lo2) / 4);
      for (let k = 0; k < n; k++) {
        const s0 = lo2 + ((hi2 - lo2) * k) / n, s1 = lo2 + ((hi2 - lo2) * (k + 1)) / n; const y0 = yAt(s0), y1 = yAt(s1);
        const P3 = (s: number, cross: number, y: number): [number, number, number] => (g.axis === 'z' ? [g.c + cross, y, s] : [s, y, g.c + cross]);
        // asfalto
        const q = (c0: number, c1: number, ya: number, yb: number, B: GeoBuilder, color: number, sc: number) => {
          const p = [P3(s0, c0, ya), P3(s0, c1, ya), P3(s1, c1, yb), P3(s1, c0, yb)];
          if (g.axis === 'z') B.quad(p[1], p[0], p[3], p[2], [0, 1, 0], [(g.c + c1) / sc, s0 / sc, (g.c + c0) / sc, s1 / sc], color);
          else B.quad(p[0], p[1], p[2], p[3], [0, 1, 0], [s0 / sc, (g.c + c0) / sc, s1 / sc, (g.c + c1) / sc], color);
        };
        const mid = (s0 + s1) / 2; const Pm = P3(mid, 0, 0);
        q(-hw, hw, y0, y1, rb, 0xffffff, 8);
        const H = hi(Pm[0], Pm[2]);
        q(-hw - SW, -hw, y0 + 0.15, y1 + 0.15, H.roof, 0xf4eee4, 4); q(hw, hw + SW, y0 + 0.15, y1 + 0.15, H.roof, 0xf4eee4, 4);
        q(-hw - SW, hw + SW, y0 + 0.1, y1 + 0.1, lo(Pm[0], Pm[2]), 0x55565a, 1);
        // meios-fios (faces verticais) e barranco lateral
        for (const sgn of [-1, 1]) {
          const a = P3(s0, sgn * hw, y0), b = P3(s1, sgn * hw, y1); const au: [number, number, number] = [a[0], a[1] + 0.15, a[2]], bu: [number, number, number] = [b[0], b[1] + 0.15, b[2]];
          const nrm: [number, number, number] = g.axis === 'z' ? [-sgn, 0, 0] : [0, 0, -sgn];
          H.detail.quad(a, b, bu, au, nrm, [0, 0, 1, 1], 0x9a958c); H.detail.quad(b, a, au, bu, nrm, [0, 0, 1, 1], 0x9a958c);
        }
      }
      if (ext) { // quina plana
        const cx = g.axis === 'z' ? g.c : g.b, cz = g.axis === 'z' ? g.b : g.c; const e = hw + SW;
        rb.box(cx - hw, g.yb - 0.2, cz - hw, cx + hw, g.yb, cz + hw, 0xffffff, 8, 8, 'T');
        const H = hi(cx, cz); H.roof.box(cx - e, g.yb - 0.2, cz - e, cx + e, g.yb + 0.15, cz + e, 0xf4eee4, 4, 4, 'T');
        lo(cx, cz).box(cx - e, g.yb - 0.2, cz - e, cx + e, g.yb + 0.1, cz + e, 0x55565a, 1, 1, 'T');
      }
    }
    // faixa central amarela tracejada (detalhe)
    for (const g of L.road) {
      const lo2 = Math.min(g.a, g.b), hi2 = Math.max(g.a, g.b);
      for (let s = lo2 + 1; s < hi2 - 2; s += 4) {
        const t0 = (s - g.a) / (g.b - g.a), t1 = (s + 2 - g.a) / (g.b - g.a); const ya = g.ya + (g.yb - g.ya) * t0 + 0.02, yb = g.ya + (g.yb - g.ya) * t1 + 0.02;
        const p = (ss: number, c: number, y: number): [number, number, number] => (g.axis === 'z' ? [g.c + c, y, ss] : [ss, y, g.c + c]);
        const H = hi(g.axis === 'z' ? g.c : s, g.axis === 'z' ? s : g.c).detail;
        if (g.axis === 'z') H.quad(p(s, 0.08, ya), p(s, -0.08, ya), p(s + 2, -0.08, yb), p(s + 2, 0.08, yb), [0, 1, 0], [0, 0, 1, 1], 0xd8b23a);
        else H.quad(p(s, -0.08, ya), p(s, 0.08, ya), p(s + 2, 0.08, yb), p(s + 2, -0.08, yb), [0, 1, 0], [0, 0, 1, 1], 0xd8b23a);
      }
    }
  }

  // ======================================================================= escadarias
  private buildStair(s: MStair, H: HB, Lb: GeoBuilder): void {
    const tread = (s.zBot - s.zTop) / s.steps, rise = (s.yTop - s.yBot) / s.steps;
    for (let k = 1; k <= s.steps; k++) {
      const z1 = s.zBot - (k - 1) * tread, z0 = s.zBot - k * tread, y = s.yBot + rise * k;
      const c = k % 2 ? 0xf0e9de : 0xe2dbd0;
      H.roof.box(s.x0, y - rise, z0, s.x1, y, z1, c, 2, 2, 'ST');
      H.roof.box(s.x0, s.yBot, z0, s.x1, y, z1, 0xc9c2b6, 2, 2, 'EW');
    }
    Lb.quad([s.x0, s.yBot, s.zBot], [s.x1, s.yBot, s.zBot], [s.x1, s.yTop, s.zTop], [s.x0, s.yTop, s.zTop], [0, 0.7, 0.7], [0, 0, 1, 1], 0xa49d90);
    // corrimão (tubo) + montantes
    const x = s.x0 + 0.12, h = 0.9;
    slab(H.detail, [x, s.yBot + h, s.zBot], [x, s.yTop + h, s.zTop], 0.05, 0.05, 0x4a4d50);
    for (let k = 0; k <= s.steps; k += 4) { const z = s.zBot - k * tread - tread * 0.5, y = s.yBot + rise * Math.max(1, k); H.detail.box(x - 0.025, y, z - 0.025, x + 0.025, y + h, z + 0.025, 0x4a4d50, 1, 1, 'NSEW'); }
  }

  // ======================================================================= casas
  private buildHouse(h: MHouse, H: HB, Lb: GeoBuilder, rng: Rng, tanks: THREE.Matrix4[]): void {
    const L = this.L; const brick = h.style === 'tijolo';
    const B = brick ? H.brick : H.facade;
    const tint = brick ? new THREE.Color(0xffffff).multiplyScalar(rng.range(0.85, 1.05)) : new THREE.Color(h.color);
    const loC = brick ? new THREE.Color(0xa45f3f) : new THREE.Color(h.color).multiplyScalar(0.82);
    const y0 = h.terrace === -2 ? 0 : h.terrace === -1 ? h.y - 2 : h.y, top = h.top;
    const next = h.terrace >= 0 ? L.terraces[h.terrace + 1] : undefined;
    const floors = Math.max(1, (top - h.y) / MORRO.floorH);
    const win = (len: number) => Math.max(1, Math.round(len / 3.2)) / 2;
    const vAt = (y: number) => (y - h.y) / MORRO.floorH / 2;
    const face = (f: 'N' | 'S' | 'E' | 'W', ya: number, yb: number) => {
      const len = f === 'N' || f === 'S' ? h.x1 - h.x0 : h.z1 - h.z0;
      B.wall(f, h.x0, h.z0, h.x1, h.z1, ya, yb, [0, vAt(ya), win(len), vAt(yb)], tint, ya <= h.y + 0.01 ? 0.65 : 1);
    };
    const front = h.front;
    face('S', y0, top); face('E', y0, top); face('W', y0, top);
    if (next) { if (top > next.y + 0.05) face('N', next.y, top); } else face('N', y0, top);
    // cobertura
    H.roof.box(h.x0, top - 0.1, h.z0, h.x1, top, h.z1, h.laje ? 0xf0eadf : 0xd6d0c6, 4, 4, 'T');
    Lb.box(h.x0, y0, h.z0, h.x1, top, h.z1, loC, 1, 1, next && top <= next.y + 0.05 ? 'SEWT' : 'NSEWT');
    // laje aparente (cinta de concreto) e pilares nas casas de tijolo
    const fz = front === 'S' ? h.z1 : front === 'N' ? h.z0 : 0;
    if (front === 'S' || front === 'N') {
      const o = front === 'S' ? 0.05 : -0.05; const za = Math.min(fz, fz + o), zb = Math.max(fz, fz + o);
      for (let f = 1; f <= Math.floor(floors + 0.01); f++) { const y = Math.min(top, h.y + f * MORRO.floorH); H.detail.box(h.x0, y - 0.2, za, h.x1, y, zb, 0x9f9a92, 1, 1, front); }
      if (brick) for (const x of [h.x0, h.x1 - 0.25]) H.detail.box(x, y0, za, x + 0.25, top, zb, 0x9f9a92, 1, 1, front);
      // porta + degrau
      const dx = Math.max(h.x0 + 0.7, Math.min(h.x1 - 0.7, h.doorX)); const dc = rng.pick([0x4a5a6a, 0x6b3a2a, 0x2f5a3a, 0x7a7a74, 0x8a2a22, 0x2a3a6a]);
      const o2 = front === 'S' ? 0.06 : -0.06; H.detail.box(dx - 0.48, h.y, Math.min(fz, fz + o2), dx + 0.48, h.y + 2.1, Math.max(fz, fz + o2), dc, 1, 1, front);
      H.detail.box(dx - 0.55, h.y + 2.1, Math.min(fz, fz + o2 * 1.5), dx + 0.55, h.y + 2.2, Math.max(fz, fz + o2 * 1.5), 0x8c877e, 1, 1, front + 'T');
      // ar-condicionado / caixa de luz
      if (floors >= 2 && rng.chance(0.4)) { const ax = rng.range(h.x0 + 0.6, h.x1 - 0.6), ay = h.y + MORRO.floorH + 1.6; const oo = front === 'S' ? 0.35 : -0.35; H.detail.box(ax - 0.38, ay, Math.min(fz, fz + oo), ax + 0.38, ay + 0.48, Math.max(fz, fz + oo), 0xe2e0da, 1, 1, front + 'TEW'); }
      if (rng.chance(0.5)) { const mx = dx + (dx > (h.x0 + h.x1) / 2 ? -0.9 : 0.9); const oo = front === 'S' ? 0.12 : -0.12; H.detail.box(mx - 0.15, h.y + 1.4, Math.min(fz, fz + oo), mx + 0.15, h.y + 1.8, Math.max(fz, fz + oo), 0xc8c4b8, 1, 1, front + 'T'); }
    } else {
      const fx = front === 'W' ? h.x0 : h.x1; const o = front === 'W' ? -0.06 : 0.06; const dz = Math.max(h.z0 + 0.7, Math.min(h.z1 - 0.7, (h.z0 + h.z1) / 2));
      H.detail.box(Math.min(fx, fx + o), h.y, dz - 0.48, Math.max(fx, fx + o), h.y + 2.1, dz + 0.48, rng.pick([0x4a5a6a, 0x6b3a2a, 0x7a7a74]), 1, 1, front);
      for (let f = 1; f <= Math.floor(floors + 0.01); f++) { const y = Math.min(top, h.y + f * MORRO.floorH); H.detail.box(Math.min(fx, fx + o), y - 0.2, h.z0, Math.max(fx, fx + o), y, h.z1, 0x9f9a92, 1, 1, front); }
    }
    // laje com mureta / platibanda
    if (h.laje) {
      const t = 0.16, ph = 0.95;
      B.box(h.x0, top, h.z1 - t, h.x1, top + ph, h.z1, tint, 3.2, 6, 'NSEWT', 0, 0.02);
      B.box(h.x0, top, h.z0 + 0.6, h.x0 + t, top + ph, h.z1 - t, tint, 3.2, 6, 'EWT', 0, 0.02);
      B.box(h.x1 - t, top, h.z0 + 0.6, h.x1, top + ph, h.z1 - t, tint, 3.2, 6, 'EWT', 0, 0.02);
      Lb.box(h.x0, top, h.z1 - t, h.x1, top + ph, h.z1, loC, 1, 1, 'ST');
    } else if (floors >= 2) {
      B.box(h.x0, top, h.z1 - 0.15, h.x1, top + 0.4, h.z1, tint, 3.2, 6, 'NSEWT', 0, 0.02);
    }
    // caixa d'água, ferragens expostas, varal, antena
    if (h.tank) tanks.push(new THREE.Matrix4().compose(new THREE.Vector3(rng.range(h.x0 + 1, h.x1 - 1), top, rng.range(h.z0 + 1.2, h.z1 - 1.5)), new THREE.Quaternion(), new THREE.Vector3(1, 0.9, 1)));
    if (h.rebar) for (const [x, z] of [[h.x0 + 0.2, h.z1 - 0.2], [h.x1 - 0.2, h.z1 - 0.2], [h.x0 + 0.2, h.z0 + 0.2]]) for (let k = 0; k < 3; k++) H.detail.box(x + k * 0.07, top, z - 0.02, x + k * 0.07 + 0.03, top + rng.range(0.5, 1.1), z + 0.01, 0x5a3a2a, 1, 1, 'NSEW');
    if (h.varal && h.x1 - h.x0 > 3) {
      const z = (h.z0 + h.z1) / 2 + 0.6, xa = h.x0 + 0.6, xb = h.x1 - 0.6, yv = top + 1.6;
      for (const x of [xa, xb]) H.detail.box(x - 0.03, top, z - 0.03, x + 0.03, yv, z + 0.03, 0x6a6a66, 1, 1, 'NSEW');
      H.detail.box(xa, yv - 0.02, z - 0.01, xb, yv, z + 0.01, 0x222222, 1, 1, 'S');
      for (let x = xa + 0.4; x < xb - 0.5; x += rng.range(0.6, 0.9)) { const w = rng.range(0.35, 0.6), hh = rng.range(0.4, 0.8); const cc = rng.pick([0xc23b3b, 0x3b6fc2, 0xf0f0f0, 0xe8c040, 0x3a9a5a, 0x222a3a, 0xd070a0]); H.detail.box(x, yv - hh, z - 0.01, x + w, yv - 0.02, z + 0.01, cc, 1, 1, 'NS'); }
    }
    if (h.antenna) { const ax = h.x1 - 0.8, az = h.z0 + 1.2; H.detail.box(ax - 0.03, top, az - 0.03, ax + 0.03, top + 2.4, az + 0.03, 0x8a8a8a, 1, 1, 'NSEW'); H.detail.box(ax - 0.5, top + 2.0, az - 0.02, ax + 0.5, top + 2.04, az + 0.02, 0x8a8a8a, 1, 1, 'NST'); }
  }

  // ======================================================================= casa do dono
  private buildCompound(H: HB, Lb: GeoBuilder, tanks: THREE.Matrix4[]): void {
    const c = this.L.compound, y = c.y, mh = y + 2.8, Hs = c.house, gh = y + 3.0;
    const boxes = morroCollision(this.L).filter((b) => b.x0 >= c.x0 - 0.01 && b.x1 <= c.x1 + 0.01 && b.z0 >= c.z0 - 0.01 && b.z1 <= c.z1 + 0.01);
    const muro = new THREE.Color(0xe4dccb), inner = new THREE.Color(0xbfb39c);
    for (const b of boxes) {
      if (b.tag === 'muro') { H.facade.box(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, muro, 6.4, PLAIN_SV, 'NSEWT', 0, PLAIN_V); Lb.box(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, 0xc8c0b0, 1, 1, 'NSEWT'); H.detail.box(b.x0, b.y1, b.z0, b.x1, b.y1 + 0.12, b.z1, 0x2a2a2a, 1, 1, 'NSEWT'); }
      else if (b.tag === 'parede') H.facade.box(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, inner, 6.4, PLAIN_SV, 'NSEW', 0, PLAIN_V);
      else if (b.tag === 'mesa') { H.detail.box(b.x0, b.y1 - 0.06, b.z0, b.x1, b.y1, b.z1, 0x6a4a30, 1, 1, 'NSEWT'); for (const [x, z] of [[b.x0 + 0.05, b.z0 + 0.05], [b.x1 - 0.1, b.z0 + 0.05], [b.x0 + 0.05, b.z1 - 0.1], [b.x1 - 0.1, b.z1 - 0.1]]) H.detail.box(x, b.y0, z, x + 0.05, b.y1 - 0.06, z + 0.05, 0x3a2a20, 1, 1, 'NSEW'); }
      else if (b.tag === 'mureta') { H.facade.box(b.x0, b.y0, b.z0, b.x1, b.y1 - 0.2, b.z1, muro, 6.4, PLAIN_SV, 'NSEWT', 0, PLAIN_V); H.detail.box(b.x0 + 0.08, b.y1 - 0.2, b.z0 + 0.08, b.x1 - 0.08, b.y1, b.z1 - 0.08, 0x3d6a2a, 1, 1, 'T'); }
    }
    // fachadas externas com janelas (sobrepostas 1 cm para fora)
    const fac = new THREE.Color(0xefe0bc); const w = (len: number) => Math.round(len / 3.2) / 2;
    H.facade.wall('S', Hs.x0, Hs.z0, c.frontDoor.x0, Hs.z1 + 0.01, y, gh + 0.25, [0, 0, w(c.frontDoor.x0 - Hs.x0), 0.5], fac, 0.7);
    H.facade.wall('S', c.frontDoor.x1, Hs.z0, Hs.x1, Hs.z1 + 0.01, y, gh + 0.25, [0, 0, w(Hs.x1 - c.frontDoor.x1), 0.5], fac, 0.7);
    H.facade.wall('E', Hs.x0, Hs.z0, Hs.x1 + 0.01, Hs.z1, y, gh + 0.25, [0, 0, w(Hs.z1 - Hs.z0), 0.5], fac, 0.7);
    H.facade.wall('W', Hs.x0 - 0.01, Hs.z0, Hs.x1, Hs.z1, y, gh + 0.25, [0, 0, w(Hs.z1 - Hs.z0), 0.5], fac, 0.7);
    H.facade.wall('N', Hs.x0, Hs.z0 - 0.01, c.rearDoor.x0, Hs.z1, y, gh + 0.25, [0, 0, 1, 0.5], fac, 0.7);
    H.facade.wall('N', c.rearDoor.x1, Hs.z0 - 0.01, Hs.x1, Hs.z1, y, gh + 0.25, [0, 0, w(Hs.x1 - c.rearDoor.x1), 0.5], fac, 0.7);
    // andar de cima (bloco) com janelas e varanda, cobertura
    const up = new THREE.Color(0xf3e6c6);
    for (const f of ['N', 'S', 'E', 'W'] as const) H.facade.wall(f, Hs.x0, Hs.z0, Hs.x1, Hs.z1, gh + 0.25, y + 6.0, [0, 0.5, w(f === 'N' || f === 'S' ? Hs.x1 - Hs.x0 : Hs.z1 - Hs.z0), 1.0], up);
    H.roof.box(Hs.x0, y + 5.9, Hs.z0, Hs.x1, y + 6.0, Hs.z1, 0xb5aea3, 4, 4, 'T');
    H.facade.box(Hs.x0, y + 6.0, Hs.z1 - 0.15, Hs.x1, y + 6.9, Hs.z1, up, 6.4, PLAIN_SV, 'NSEWT', 0, PLAIN_V);
    H.facade.box(Hs.x0, y + 6.0, Hs.z0, Hs.x0 + 0.15, y + 6.9, Hs.z1, up, 6.4, PLAIN_SV, 'EWT', 0, PLAIN_V);
    H.facade.box(Hs.x1 - 0.15, y + 6.0, Hs.z0, Hs.x1, y + 6.9, Hs.z1, up, 6.4, PLAIN_SV, 'EWT', 0, PLAIN_V);
    Lb.box(Hs.x0, y, Hs.z0, Hs.x1, y + 6.0, Hs.z1, 0xd8c8a0, 1, 1, 'NSEWT');
    H.detail.box(Hs.x0 + 1, gh + 0.25, Hs.z1, Hs.x1 - 1, gh + 0.4, Hs.z1 + 1.2, 0xa8a298, 1, 1, 'NSEWTB'); // varanda
    H.detail.box(Hs.x0 + 1, gh + 0.4, Hs.z1 + 1.15, Hs.x1 - 1, gh + 1.4, Hs.z1 + 1.2, 0x2a2c2e, 1, 1, 'NS');
    tanks.push(new THREE.Matrix4().compose(new THREE.Vector3(Hs.x0 + 2, y + 6.0, Hs.z0 + 2), new THREE.Quaternion(), new THREE.Vector3(1.2, 1.2, 1.2)));
    tanks.push(new THREE.Matrix4().compose(new THREE.Vector3(Hs.x0 + 4, y + 6.0, Hs.z0 + 2), new THREE.Quaternion(), new THREE.Vector3(1.2, 1.2, 1.2)));
    // interior: piso cerâmico, forro escuro, sofá, TV, cama
    H.roof.box(Hs.x0, y, Hs.z0, Hs.x1, y + 0.02, Hs.z1, 0xb88a66, 1.5, 1.5, 'T');
    H.detail.quad([Hs.x0, gh, Hs.z0], [Hs.x1, gh, Hs.z0], [Hs.x1, gh, Hs.z1], [Hs.x0, gh, Hs.z1], [0, -1, 0], [0, 0, 1, 1], 0x6a6258);
    H.detail.box(Hs.x1 - 3.4, y, Hs.z0 + 0.4, Hs.x1 - 0.6, y + 0.85, Hs.z0 + 1.3, 0x3a3a52, 1, 1, 'NSEWT');
    H.detail.box(Hs.x1 - 3.0, y + 1.0, Hs.z1 - 0.4, Hs.x1 - 1.4, y + 1.9, Hs.z1 - 0.3, 0x111111, 1, 1, 'NSEWT');
    H.detail.box(Hs.x0 + 0.4, y, Hs.z1 - 2.6, Hs.x0 + 2.4, y + 0.55, Hs.z1 - 0.4, 0xd8d0c0, 1, 1, 'NSEWT');
    // portão dos fundos (aberto, folha encostada no muro)
    H.detail.box(c.rearGate.x1 + 0.05, y, c.rearGate.z1, c.rearGate.x1 + 1.65, y + 2.4, c.rearGate.z1 + 0.08, 0x2e3133, 1, 1, 'NSEWT');
    // carro do dono (carcaça simples em detalhe; colisão já existe)
    const cx = (c.car.x0 + c.car.x1) / 2, cz = (c.car.z0 + c.car.z1) / 2;
    H.detail.box(cx - 0.86, y + 0.3, cz - 2.0, cx + 0.86, y + 0.95, cz + 2.0, 0x15151a, 1, 1, 'NSEWT');
    H.detail.box(cx - 0.72, y + 0.95, cz - 1.0, cx + 0.72, y + 1.45, cz + 1.0, 0x1b2228, 1, 1, 'NSEWT');
  }

  private buildBar(H: HB, rng: Rng): void {
    const b = this.L.bar; if (b.x1 - b.x0 < 1) return; const y = this.L.largo.y;
    H.detail.box(b.x0, y + 2.4, b.z0 - 1.6, b.x1, y + 2.5, b.z0, 0xb02a24, 1, 1, 'NSEWTB'); // toldo
    H.detail.box(b.x0 + 0.5, y + 2.55, b.z0 - 0.08, b.x1 - 0.5, y + 3.1, b.z0, 0xf0d040, 1, 1, 'NT'); // placa
    for (let k = 0; k < 3; k++) { const x = b.x0 + 1 + k * 1.8, z = b.z0 - 2.6 - rng.range(0, 0.8); if (x > b.x1) break; H.detail.box(x - 0.4, y + 0.72, z - 0.4, x + 0.4, y + 0.76, z + 0.4, 0xd8c020, 1, 1, 'NSEWT'); H.detail.box(x - 0.05, y, z - 0.05, x + 0.05, y + 0.72, z + 0.05, 0xd8c020, 1, 1, 'NSEW'); }
  }

  // ======================================================================= portão, barricadas
  private buildGate(): void {
    const c = this.L.compound; const g = new THREE.BoxGeometry(c.gate.x1 - c.gate.x0, 2.6, 0.12); g.translate(0, 1.3, 0);
    const m = new THREE.MeshStandardMaterial({ color: 0x34383b, roughness: 0.6, metalness: 0.5 }); this.materials.push(m); this.geometries.push(g);
    this.gateMesh = new THREE.Mesh(g, m); this.gateMesh.position.set((c.gate.x0 + c.gate.x1) / 2, c.y, (c.gate.z0 + c.gate.z1) / 2); this.gateMesh.castShadow = true; this.group.add(this.gateMesh);
    this.nav.setBlocked(c.gate.x0, c.gate.z0 - 0.3, c.gate.x1, c.gate.z1 + 0.3, true);
  }
  /** Abre (arromba) o portão: some da colisão e libera a navegação. */
  openGate(): void {
    if (this.gateOpen) return; this.gateOpen = true; const c = this.L.compound;
    this.gateBox.minY = -1000; this.gateBox.maxY = -999;
    this.nav.setBlocked(c.gate.x0, c.gate.z0 - 0.3, c.gate.x1, c.gate.z1 + 0.3, false);
    this.gateMesh.rotation.x = -Math.PI / 2 + 0.12; this.gateMesh.position.z += 1.4; this.gateMesh.position.y += 0.06; // caído para dentro
  }
  closeGate(): void {
    if (!this.gateOpen) return; this.gateOpen = false; const c = this.L.compound;
    this.gateBox.minY = c.y; this.gateBox.maxY = c.y + 2.7; this.nav.setBlocked(c.gate.x0, c.gate.z0 - 0.3, c.gate.x1, c.gate.z1 + 0.3, true);
    this.gateMesh.rotation.x = 0; this.gateMesh.position.set((c.gate.x0 + c.gate.x1) / 2, c.y, (c.gate.z0 + c.gate.z1) / 2);
  }
  private buildBarricades(rng: Rng): void {
    const fireGeo = new THREE.PlaneGeometry(1, 1); const smokeGeo = new THREE.PlaneGeometry(1, 1); this.geometries.push(fireGeo, smokeGeo);
    const fireTex = makeGlowTexture(); const fm = new THREE.MeshBasicMaterial({ map: fireTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff, fog: true });
    const sm = new THREE.MeshBasicMaterial({ map: fireTex, transparent: true, depthWrite: false, color: 0x2a2826, opacity: 0.55 }); this.materials.push(fm, sm);
    for (const b of this.barricades) {
      const gb = new GeoBuilder(); const L = this.L; const bd = L.barricades[b.i]; const hw = L.roadW / 2;
      const across = (c: number, a: number): [number, number] => (bd.axis === 'z' ? [b.x + c, b.z + a] : [b.x + a, b.z + c]);
      if (b.kind === 'entulho') {
        for (let k = 0; k < 16; k++) { const [x, z] = across(rng.range(-hw, hw), rng.range(-0.8, 0.8)); const s = rng.range(0.3, 0.8), hgt = rng.range(0.2, 0.7); gb.box(x - s, b.y - 0.1, z - s * 0.7, x + s, b.y + hgt, z + s * 0.7, rng.pick([0x8a8478, 0x6f6a60, 0xa0968a, 0x7a5a40]), 1, 1, 'NSEWT'); }
        for (let k = 0; k < 4; k++) { const [x, z] = across(rng.range(-hw, hw), rng.range(-0.6, 0.6)); gb.box(x - 0.08, b.y, z - 1.0, x + 0.08, b.y + 0.12, z + 1.0, 0x5a4030, 1, 1, 'NSEWT'); }
        // carcaça queimada atravessada
        const [cx, cz] = across(-0.6, 0); gb.box(cx - 2.0, b.y + 0.15, cz - 0.86, cx + 2.0, b.y + 0.95, cz + 0.86, 0x2a2622, 1, 1, 'NSEWT'); gb.box(cx - 1.0, b.y + 0.95, cz - 0.72, cx + 1.0, b.y + 1.38, cz + 0.72, 0x1c1a18, 1, 1, 'NSEWT');
      } else {
        for (let k = 0; k < 9; k++) { const [x, z] = across(-hw + 0.4 + k * ((2 * hw - 0.8) / 8), rng.range(-0.3, 0.3)); const n = rng.int(2, 4); for (let j = 0; j < n; j++) gb.box(x - 0.36, b.y + j * 0.24, z - 0.36, x + 0.36, b.y + j * 0.24 + 0.22, z + 0.36, 0x1a1a1a, 1, 1, 'NSEWT'); }
        for (let k = 0; k < 6; k++) { const [x, z] = across(rng.range(-hw, hw), rng.range(-0.7, 0.7)); gb.box(x - 0.6, b.y - 0.05, z - 0.3, x + 0.6, b.y + 0.3, z + 0.3, 0x5a4a38, 1, 1, 'NSEWT'); }
      }
      const g = gb.build()!; this.geometries.push(g); const mesh = new THREE.Mesh(g, this.M.detail); mesh.castShadow = true; mesh.receiveShadow = true; b.group.add(mesh); this.group.add(b.group);
      const nf = b.kind === 'pneus' ? 9 : 3;
      for (let k = 0; k < nf; k++) { const [x, z] = across(rng.range(-hw + 0.5, hw - 0.5), rng.range(-0.3, 0.3)); b.fire.push(this.fxParts.length); this.fxParts.push({ b: b.i, x, y: b.y + 0.5, z, ph: rng.range(0, 6), smoke: false, s: rng.range(0.9, 1.5) }); }
      for (let k = 0; k < (b.kind === 'pneus' ? 6 : 3); k++) { const [x, z] = across(rng.range(-1.5, 1.5), 0); b.fire.push(this.fxParts.length); this.fxParts.push({ b: b.i, x, y: b.y + 1.5, z, ph: k / 6, smoke: true, s: rng.range(2.0, 3.0) }); }
    }
    const nF = this.fxParts.filter((p) => !p.smoke).length, nS = this.fxParts.length - nF;
    this.fire = new THREE.InstancedMesh(fireGeo, fm, Math.max(1, nF)); this.smoke = new THREE.InstancedMesh(smokeGeo, sm, Math.max(1, nS));
    for (const im of [this.fire, this.smoke]) { im.frustumCulled = false; im.renderOrder = 5; this.group.add(im); }
  }
  /** Dano numa barricada (empurrão do blindado, tiros, granada). Retorna true se ela caiu agora. */
  damageBarricade(i: number, dmg: number): boolean {
    const b = this.barricades[i]; if (!b || !b.alive) return false;
    b.hp -= dmg; if (b.hp > 0) return false;
    b.alive = false; b.hp = 0;
    for (const bx of b.boxes) { bx.maxY = b.y - 0.3; }
    b.group.scale.set(1.15, 0.22, 1.15); b.group.position.set(b.x * -0.15, b.y * 0.78, b.z * -0.15); // espalha e achata em torno do centro
    return true;
  }
  resetBarricades(): void {
    for (const b of this.barricades) { b.alive = true; b.hp = b.maxHp; for (const bx of b.boxes) bx.maxY = b.y + (b.kind === 'entulho' ? 1.15 : 0.9); b.group.scale.set(1, 1, 1); b.group.position.set(0, 0, 0); }
  }

  // ======================================================================= fiação
  private buildWires(rng: Rng): THREE.LineSegments {
    const pts: number[] = []; const L = this.L;
    const sag = (a: THREE.Vector3, b: THREE.Vector3, droop: number) => { const N = 6; let prev = a.clone(); for (let i = 1; i <= N; i++) { const t = i / N; const p = a.clone().lerp(b, t); p.y -= Math.sin(t * Math.PI) * droop; pts.push(prev.x, prev.y, prev.z, p.x, p.y, p.z); prev = p; } };
    // postes do mesmo beco ligados entre si; "gatos" para as casas próximas
    const byT = new Map<number, typeof L.poles>(); for (const p of L.poles) { const k = Math.round(p.y * 10); (byT.get(k) ?? byT.set(k, []).get(k)!).push(p); }
    for (const list of byT.values()) {
      list.sort((a, b) => a.x - b.x);
      for (let i = 1; i < list.length; i++) if (list[i].x - list[i - 1].x < 40) for (const o of [-0.9, 0.9]) sag(new THREE.Vector3(list[i - 1].x, list[i - 1].y + 9.0, list[i - 1].z + o), new THREE.Vector3(list[i].x, list[i].y + 9.0, list[i].z + o), 0.9);
      for (const p of list) {
        const near = L.houses.filter((h) => h.terrace >= 0 && Math.abs(h.y - p.y) < 0.1 && Math.abs((h.x0 + h.x1) / 2 - p.x) < 14).slice(0, 6);
        for (const h of near) if (rng.chance(0.35)) sag(new THREE.Vector3(p.x, p.y + 7.0 + rng.range(-0.3, 0.3), p.z), new THREE.Vector3(rng.range(h.x0 + 0.5, h.x1 - 0.5), Math.min(h.top, h.y + 2.6) + rng.range(-0.2, 0.3), h.z1), rng.range(0.3, 1.0));
      }
    }
    // linha da estrada
    for (const g of L.road) { const n = Math.ceil(Math.abs(g.b - g.a) / 18); for (let k = 0; k < n; k++) { const s0 = g.a + ((g.b - g.a) * k) / n, s1 = g.a + ((g.b - g.a) * (k + 1)) / n; const y0 = g.ya + (g.yb - g.ya) * (k / n), y1 = g.ya + (g.yb - g.ya) * ((k + 1) / n); const off = L.roadW / 2 + 0.9; const P3 = (s: number, y: number) => (g.axis === 'z' ? new THREE.Vector3(g.c + off, y + 8.6, s) : new THREE.Vector3(s, y + 8.6, g.c + off)); sag(P3(s0, y0), P3(s1, y1), 0.7); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.computeBoundingSphere();
    const m = new THREE.LineBasicMaterial({ color: 0x15171a }); this.materials.push(m); this.geometries.push(g);
    const ls = new THREE.LineSegments(g, m); ls.matrixAutoUpdate = false; return ls;
  }

  // ======================================================================= LOD / atualização
  private setFar(on: boolean): void {
    this.farMode = on; this.far.visible = on;
    for (const c of this.chunks) { c.hi.forEach((m) => (m.visible = !on && c.hiOn)); if (c.lo) c.lo.visible = !on && c.loOn; }
    this.road.visible = !on; this.wires.visible = !on; if (this.filler) this.filler.visible = !on; this.inst.forEach((m) => (m.visible = !on));
    for (const b of this.barricades) b.group.visible = !on;
    this.fire.visible = this.smoke.visible = !on;
  }
  /** Distância do ponto ao retângulo da zona (0 dentro). */
  distToZone(x: number, z: number): number { const r = this.L.rect; const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1); return Math.hypot(dx, dz); }
  inZone(x: number, z: number, margin = 0): boolean { const r = this.L.rect; return x > r.x0 - margin && x < r.x1 + margin && z > r.z0 - margin && z < r.z1 + margin; }
  /** LOD por setor: hi até detailDistance, lo até viewDistance; malha única quando a câmera está longe da zona. */
  updateLOD(cam: THREE.Camera, detailDistance: number, viewDistance: number): void {
    const p = cam.position; const far = this.distToZone(p.x, p.z) > (this.farMode ? 40 : 52);
    if (far !== this.farMode) this.setFar(far);
    if (far) return;
    const Hh = 5;
    for (const c of this.chunks) {
      const d = Math.max(0, Math.hypot(p.x - c.center.x, p.z - c.center.z, (p.y - c.center.y) * 0.5) - c.radius);
      const hiOn = d < detailDistance + (c.hiOn ? Hh : -Hh); const loOn = !hiOn && d < viewDistance + Hh;
      if (hiOn !== c.hiOn) { c.hiOn = hiOn; c.hi.forEach((m) => (m.visible = hiOn)); }
      if (loOn !== c.loOn) { c.loOn = loOn; if (c.lo) c.lo.visible = loOn; }
    }
  }
  private _m = new THREE.Matrix4(); private _q = new THREE.Quaternion(); private _v = new THREE.Vector3(); private _s = new THREE.Vector3(); private _c = new THREE.Color();
  /** Fogo/fumaça das barricadas (billboards instanciados). */
  update(dt: number, cam: THREE.Camera): void {
    if (this.farMode) return; this.t += dt;
    let nf = 0, ns = 0; cam.getWorldQuaternion(this._q);
    for (const p of this.fxParts) {
      const b = this.barricades[p.b]; const on = b.alive || p.smoke; if (!on) continue;
      if (Math.hypot(cam.position.x - p.x, cam.position.z - p.z) > 140) continue;
      if (p.smoke) {
        const k = (this.t * 0.12 + p.ph) % 1; const s = p.s * (0.6 + k * 1.6) * (b.alive ? 1 : 0.6);
        this._v.set(p.x + Math.sin(k * 3 + p.ph) * 0.6, p.y + k * 9, p.z); this._s.set(s, s, s);
        this._m.compose(this._v, this._q, this._s); this.smoke.setMatrixAt(ns, this._m); this.smoke.setColorAt(ns, this._c.setScalar(1 - k * 0.6)); ns++;
      } else {
        const fl = 0.75 + 0.25 * Math.sin(this.t * 13 + p.ph * 7) + 0.1 * Math.sin(this.t * 31 + p.ph);
        this._v.set(p.x, p.y + fl * 0.2, p.z); this._s.set(p.s * 0.9, p.s * 1.4 * fl, 1);
        this._m.compose(this._v, this._q, this._s); this.fire.setMatrixAt(nf, this._m); this.fire.setColorAt(nf, this._c.setRGB(1, 0.55 + 0.2 * fl, 0.18)); nf++;
      }
    }
    this.fire.count = nf; this.smoke.count = ns;
    this.fire.instanceMatrix.needsUpdate = true; this.smoke.instanceMatrix.needsUpdate = true;
    if (this.fire.instanceColor) this.fire.instanceColor.needsUpdate = true; if (this.smoke.instanceColor) this.smoke.instanceColor.needsUpdate = true;
    this.fire.visible = nf > 0; this.smoke.visible = ns > 0;
  }
  /** Contagem de draw calls ativas do morro (para o painel de perf). */
  dispose(): void { this.geometries.forEach((g) => g.dispose()); this.materials.forEach((m) => m.dispose()); }
}

/** Tubo fino reto entre dois pontos (corrimão): 2 faces (topo e lateral). */
function slab(B: GeoBuilder, a: [number, number, number], b: [number, number, number], w: number, h: number, color: number): void {
  const [ax, ay, az] = a, [bx, by, bz] = b;
  B.quad([ax - w, ay, az], [ax + w, ay, az], [bx + w, by, bz], [bx - w, by, bz], [0, 1, 0], [0, 0, 1, 1], color);
  B.quad([ax + w, ay - h, az], [bx + w, by - h, bz], [bx + w, by, bz], [ax + w, ay, az], [1, 0, 0], [0, 0, 1, 1], color);
  B.quad([bx - w, by - h, bz], [ax - w, ay - h, az], [ax - w, ay, az], [bx - w, by, bz], [-1, 0, 0], [0, 0, 1, 1], color);
}
function mergeIndexed(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let nv = 0, ni = 0; for (const p of parts) { nv += p.attributes.position.count; ni += p.index ? p.index.count : p.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3); const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let ov = 0, oi = 0;
  for (const p of parts) {
    const n = p.attributes.position.count; pos.set(p.attributes.position.array as Float32Array, ov * 3); nor.set(p.attributes.normal.array as Float32Array, ov * 3); col.set(p.attributes.color.array as Float32Array, ov * 3);
    if (p.index) { const a = p.index.array; for (let i = 0; i < a.length; i++) idx[oi + i] = a[i] + ov; oi += a.length; } else { for (let i = 0; i < n; i++) idx[oi + i] = ov + i; oi += n; }
    ov += n;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); return g;
}
function makeGlowTexture(): THREE.Texture {
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) return new THREE.Texture();
  c.width = c.height = 64; const x = c.getContext('2d')!; const g = x.createRadialGradient(32, 36, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.65)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export type { MBox };
