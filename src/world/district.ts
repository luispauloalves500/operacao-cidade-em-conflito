/** Constrói o bairro a partir do Layout: geometria mesclada por setor/material, props instanciados com
 *  corte por distância/frustum, LOD de detalhes com histerese e colisão. */
import * as THREE from 'three';
import { GeoBuilder } from './builder';
import { CollisionWorld } from './collision';
import { SIDEWALK_H, type Layout, type Building, type Face, type PropXZ } from './layout';
import { doorSpan } from './interiorPlan';
import type { CityTextures } from './textures';
import type { GraphicsPreset } from '../core/settings';
import * as P from './props';
import { Rng } from '../util/rng';
import { LodManager } from './lod';
import { carModel } from '../vehicles/carModels';

export const FLOOR_H = 3;
const CHUNK = 56;

export interface Chunk { center: THREE.Vector3; radius: number; base: THREE.Mesh[]; detail: THREE.Mesh[]; detailOn: boolean; baseOn: boolean; /** v0.7.4: impostor mesclado (1 draw call) */ far: THREE.Mesh | null; level: number; }
/** v0.7.4: camada só do mapa de sombras (proxy de sombra dos prédios: 1 draw call no passe de sombra, 0 no passe principal). */
export const SHADOW_LAYER = 1;
interface PropItem { m: THREE.Matrix4; c?: THREE.Color; x: number; y: number; z: number; r: number; }
export interface PropSet { name: string; mesh: THREE.InstancedMesh; items: PropItem[]; visibleCount: number; distMul: number; }

export class District {
  readonly group = new THREE.Group();
  readonly chunks: Chunk[] = [];
  readonly props: PropSet[] = [];
  readonly collision = new CollisionWorld(8);
  readonly materials: THREE.Material[] = []; carMaterial!: THREE.Material;
  /** Materiais compartilhados (o morro do CP05 reaproveita as mesmas texturas). */
  mats!: Record<'facade' | 'brick' | 'shop' | 'roof' | 'sidewalk' | 'asphalt' | 'detail' | 'sign' | 'marks' | 'prop' | 'car', THREE.Material>;
  readonly geometries: THREE.BufferGeometry[] = [];
  triangles = 0;
  /** Faixa x [a,b] aberta no limite norte (estrada do morro). */
  northGap: [number, number] = [0, 0];
  private wires!: THREE.LineSegments;
  /** v0.7.4: LOD unificado dos setores (completo → sem detalhes → impostor → fora) */
  readonly lod = new LodManager();
  /** v0.7.4: proxy de sombra (caixas dos prédios e muros, camada SHADOW_LAYER) */
  shadowProxy!: THREE.Mesh;
  farMat!: THREE.MeshStandardMaterial;

  constructor(readonly layout: Layout, private tex: CityTextures, preset: GraphicsPreset, opts: { openSouth?: boolean; openEast?: boolean; westGap?: [number, number] } = {}) {
    const std = (o: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...o }); this.materials.push(m); return m; };
    const ns = new THREE.Vector2(0.6, 0.6);
    const M = {
      facade: std({ ...tex.plaster, vertexColors: true, normalScale: ns, envMapIntensity: 0.9 }),
      brick: std({ ...tex.brick, vertexColors: true, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.8 }),
      shop: std({ ...tex.shop, vertexColors: true, normalScale: ns, envMapIntensity: 0.7 }),
      roof: std({ ...tex.roof, vertexColors: true, roughness: 0.95 }),
      sidewalk: std({ ...tex.sidewalk, vertexColors: true, roughness: 0.92 }),
      asphalt: std({ ...tex.asphalt, roughness: 0.88, envMapIntensity: 0.4 }),
      detail: std({ vertexColors: true, roughness: 0.75 }),
      sign: std({ map: tex.signs, roughness: 0.55, emissive: 0x111111 }),
      marks: std({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      prop: std({ vertexColors: true, roughness: 0.7 }),
      car: std({ vertexColors: true, roughness: 0.32, metalness: 0.35, envMapIntensity: 1.2 }),
    };
    this.carMaterial = M.car; this.mats = M;
    // v0.7.2: janelas acesas à noite — máscara (emissiveMap) × sorteio por janela (célula de UV + plano da fachada)
    for (const m of [M.facade, M.brick, M.shop] as THREE.MeshStandardMaterial[]) { m.emissive.setHex(0x000000); m.emissiveIntensity = 0; m.onBeforeCompile = nightWindows; m.customProgramCacheKey = () => 'occ-night-windows'; }
    const rng = new Rng(layout.seed ^ 0x5eed);
    const B = layout.bounds; const nC = Math.ceil((2 * B) / CHUNK);
    type CB = Record<'facade' | 'brick' | 'shop' | 'roof' | 'sidewalk' | 'sign' | 'detail' | 'far', GeoBuilder>;
    const cbs: CB[] = [];
    const chunkOf = (x: number, z: number): CB => {
      const i = Math.min(nC - 1, Math.max(0, Math.floor((x + B) / CHUNK))), j = Math.min(nC - 1, Math.max(0, Math.floor((z + B) / CHUNK)));
      const k = j * nC + i;
      if (!cbs[k]) cbs[k] = { facade: new GeoBuilder(), brick: new GeoBuilder(), shop: new GeoBuilder(), roof: new GeoBuilder(), sidewalk: new GeoBuilder(), sign: new GeoBuilder(), detail: new GeoBuilder(), far: new GeoBuilder() };
      return cbs[k];
    };
    const tanks: PropItem[] = [];
    const col = this.collision;
    const shadowB = new GeoBuilder();

    // calçadas (quarteirões elevados)
    for (const b of layout.blocks) {
      const cb = chunkOf((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
      cb.sidewalk.box(b.x0, 0, b.z0, b.x1, SIDEWALK_H, b.z1, b.kind === 'praca' ? 0xe0dccf : 0xffffff, 4, 4, 'NSEWT');
      col.addRect(b.x0, b.z0, b.x1, b.z1, 0, SIDEWALK_H, 'calcada');
      cb.far.box(b.x0, 0, b.z0, b.x1, SIDEWALK_H, b.z1, b.kind === 'praca' ? 0x8f9a7a : 0x8e8a80, 1, 1, 'NSEWT', 0, 0); farFlat(cb.far);
      if (b.kind === 'praca') this.buildPraca(b, chunkOf((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2).detail);
    }
    // prédios
    for (const bd of layout.buildings) {
      if (bd.special === 'galpao' || bd.special === 'residencia') continue; // interior oco montado em world/galpao.ts
      const cb = chunkOf((bd.x0 + bd.x1) / 2, (bd.z0 + bd.z1) / 2);
      this.buildBuilding(bd, cb, rng, tanks);
      farBuilding(bd, cb.far, shadowB);
    }
    // muros
    for (const w of layout.walls) {
      const cb = chunkOf((w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2);
      // muro rebocado: usa a faixa sem janelas da textura de fachada (esticada = escorrido de chuva) + capa de concreto
      cb.facade.box(w.x0, SIDEWALK_H, w.z0, w.x1, SIDEWALK_H + w.h, w.z1, 0xd6cfc0, 6.4, 45, 'NSEW', 0, 0.93);
      cb.roof.box(w.x0 - 0.03, SIDEWALK_H + w.h, w.z0 - 0.03, w.x1 + 0.03, SIDEWALK_H + w.h + 0.06, w.z1 + 0.03, 0xbdb6a8, 3, 3, 'NSEWT');
      col.addRect(w.x0, w.z0, w.x1, w.z1, 0, SIDEWALK_H + w.h, 'muro');
      cb.far.box(w.x0, SIDEWALK_H, w.z0, w.x1, SIDEWALK_H + w.h, w.z1, 0xb8b0a0, 1, 1, 'NSEWT'); farFlat(cb.far); shadowB.box(w.x0, SIDEWALK_H, w.z0, w.x1, SIDEWALK_H + w.h, w.z1, 0xffffff, 1, 1, 'NSEWT');
    }
    // limites invisíveis do mapa de teste
    const E = B - 0.5;
    // CP05: abertura no limite norte para a estrada de acesso ao Morro do Cruzeiro (continuação da 3ª avenida)
    // v0.7.3: a abertura acompanha a largura da rua (a estrada do morro continua com a mesma largura, + calçadas de 1,3 m)
    const rr = layout.roads[2]; const rx = (rr.x0 + rr.x1) / 2; const gw = (rr.x1 - rr.x0) / 2 + 1.3; this.northGap = [rx - gw, rx + gw];
    col.addRect(-B - 5, -B - 5, rx - gw, -E, 0, 30, 'limite'); col.addRect(rx + gw, -B - 5, B + 5, -E, 0, 30, 'limite'); if (!opts.openSouth) col.addRect(-B - 5, E, B + 5, B + 5, 0, 30, 'limite'); // CP07: sul aberto para o Setor Industrial (streaming)
    if (opts.westGap) { col.addRect(-B - 5, -B - 5, -E, opts.westGap[0], 0, 30, 'limite'); col.addRect(-B - 5, opts.westGap[1], -E, B + 5, 0, 30, 'limite'); } else col.addRect(-B - 5, -B - 5, -E, B + 5, 0, 30, 'limite'); // v0.7.5: abertura oeste para a Estrada da Aurora if (!opts.openEast) col.addRect(E, -B - 5, B + 5, B + 5, 0, 30, 'limite'); // v0.7.3: leste aberto para a Orla do Porto

    // malhas por setor
    const farMat = this.farMat = std({ ...farTexture(), vertexColors: true, roughness: 0.95 }) as THREE.MeshStandardMaterial; farMat.name = 'impostor';
    for (let k = 0; k < cbs.length; k++) {
      const cb = cbs[k]; if (!cb) continue;
      const chunk: Chunk = { center: new THREE.Vector3(), radius: 0, base: [], detail: [], detailOn: true, baseOn: true, far: null, level: 0 };
      // v0.7.4: as malhas do setor não projetam sombra — quem projeta é o proxy único (SHADOW_LAYER)
      const add = (b: GeoBuilder, mat: THREE.Material, list: THREE.Mesh[], _shadow: boolean) => {
        const g = b.build(); if (!g) return;
        const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; m.castShadow = false; m.receiveShadow = true;
        this.geometries.push(g); this.group.add(m); list.push(m); this.triangles += g.index!.count / 3;
      };
      { const g = cb.far.build(); if (g) { const m = new THREE.Mesh(g, farMat); m.matrixAutoUpdate = false; m.visible = false; this.geometries.push(g); this.group.add(m); chunk.far = m; } }
      add(cb.facade, M.facade, chunk.base, true); add(cb.brick, M.brick, chunk.base, true); add(cb.shop, M.shop, chunk.base, true);
      add(cb.roof, M.roof, chunk.base, true); add(cb.sidewalk, M.sidewalk, chunk.base, false); add(cb.sign, M.sign, chunk.base, false);
      add(cb.detail, M.detail, chunk.detail, true);
      const box = new THREE.Box3(); [...chunk.base, ...chunk.detail].forEach((m) => box.union(m.geometry.boundingBox!));
      box.getCenter(chunk.center); chunk.radius = box.getSize(new THREE.Vector3()).length() / 2;
      this.chunks.push(chunk);
    }
    { const g = shadowB.build()!; const m = new THREE.Mesh(g, M.detail); m.matrixAutoUpdate = false; m.castShadow = true; m.receiveShadow = false; m.layers.set(SHADOW_LAYER); m.name = 'proxy de sombra'; this.geometries.push(g); this.group.add(m); this.shadowProxy = m; }

    // chão (asfalto) + marcações viárias
    const ground = new GeoBuilder();
    ground.quad([-B - 4, 0, B + 4], [B + 4, 0, B + 4], [B + 4, 0, -B - 4], [-B - 4, 0, -B - 4], [0, 1, 0], [(-B - 4) / 8, (-B - 4) / 8, (B + 4) / 8, (B + 4) / 8]);
    const gm = new THREE.Mesh(ground.build()!, M.asphalt); gm.receiveShadow = true; gm.matrixAutoUpdate = false; this.group.add(gm); this.geometries.push(gm.geometry);
    const marks = this.buildMarkings();
    const mm = new THREE.Mesh(marks.build()!, M.marks); mm.receiveShadow = true; mm.matrixAutoUpdate = false; this.group.add(mm); this.geometries.push(mm.geometry);

    // props instanciados
    const items = (list: PropXZ[], y = SIDEWALK_H, r = 1, colors?: number[]) => list.map((p, i) => this.item(p.x, y, p.z, p.rot, r, colors ? colors[i] : undefined));
    this.addProps('postes de luz', P.lampGeo(), M.prop, items(layout.lamps, SIDEWALK_H, 4), true, 1.3);
    this.addProps('postes de energia', P.utilityPoleGeo(), M.prop, items(layout.poles, SIDEWALK_H, 5), true, 1.3);
    this.addProps('carros', carModel('hatch'), M.car, layout.cars.map((c) => this.item(c.x, 0, c.z, c.rot, 2.4, c.color)), true, 1);
    this.addProps('lixeiras', P.binGeo(), M.prop, items(layout.bins, SIDEWALK_H, 0.6), false, 0.6);
    const trees = layout.trees.filter((_, i) => i % 2 === 0), palms = layout.trees.filter((_, i) => i % 2 === 1);
    this.addProps('árvores', P.treeGeo(), M.prop, items(trees, SIDEWALK_H, 3.5), true, 1.4);
    this.addProps('palmeiras', P.palmGeo(), M.prop, items(palms, SIDEWALK_H, 3.5), true, 1.4);
    this.addProps('bancos', P.benchGeo(), M.prop, items(layout.benches, SIDEWALK_H, 1), false, 0.6);
    this.addProps('barreiras', P.barrierGeo(), M.prop, items(layout.barriers, 0, 1.6), false, 1);
    this.addProps('caixas d\'água', P.tankGeo(), M.prop, tanks, true, 0.9);
    // colisão dos props
    for (const p of layout.lamps) col.addRect(p.x - 0.15, p.z - 0.15, p.x + 0.15, p.z + 0.15, 0, 7.5, 'poste');
    for (const p of layout.poles) col.addRect(p.x - 0.2, p.z - 0.2, p.x + 0.2, p.z + 0.2, 0, 9.5, 'poste');
    for (const p of layout.bins) col.addRect(p.x - 0.33, p.z - 0.33, p.x + 0.33, p.z + 0.33, 0, SIDEWALK_H + 0.95, 'lixeira');
    for (const p of layout.trees) col.addRect(p.x - 0.3, p.z - 0.3, p.x + 0.3, p.z + 0.3, 0, 6, 'arvore');
    for (const c of layout.cars) { const along = Math.abs(Math.sin(c.rot)) < 0.5; const hw = along ? 0.88 : 2.02, hd = along ? 2.02 : 0.88; col.addRect(c.x - hw, c.z - hd, c.x + hw, c.z + hd, 0, 1.45, 'carro'); }
    for (const b of layout.barriers) { const along = Math.abs(Math.sin(b.rot)) < 0.5; const hw = along ? 1.5 : 0.3, hd = along ? 0.3 : 1.5; col.addRect(b.x - hw, b.z - hd, b.x + hw, b.z + hd, 0, 0.85, 'barreira'); }
    for (const b of layout.benches) col.addRect(b.x - 0.6, b.z - 0.6, b.x + 0.6, b.z + 0.6, 0, SIDEWALK_H + 0.5, 'banco');

    // fiação aérea emaranhada (uma única draw call de linhas)
    this.wires = this.buildWires(rng);
    this.group.add(this.wires);
    this.applyPreset(preset);
  }

  private item(x: number, y: number, z: number, rot: number, r: number, color?: number): PropItem {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(1, 1, 1));
    return { m, c: color !== undefined ? new THREE.Color(color) : undefined, x, y, z, r };
  }
  private addProps(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, items: PropItem[], shadow: boolean, distMul: number): void {
    if (!items.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    items.forEach((it, i) => { mesh.setMatrixAt(i, it.m); if (it.c) mesh.setColorAt(i, it.c); });
    // esfera englobando todas as instâncias (o corte por instância é feito em updateCulling)
    mesh.computeBoundingSphere();
    this.geometries.push(geo); this.group.add(mesh);
    this.props.push({ name, mesh, items, visibleCount: items.length, distMul });
    this.triangles += ((geo.index ? geo.index.count : geo.attributes.position.count) / 3) * items.length;
  }

  /** v0.7.2: nível noturno (0 dia … 1 noite) → janelas acesas (cor quente, ~45% das janelas). */
  nightLevel = 0;
  setNight(level: number): void {
    this.nightLevel = level; const M = this.mats;
    if (this.farMat) { this.farMat.emissive.setHex(level > 0.01 ? 0xffc27a : 0x000000); this.farMat.emissiveIntensity = level * 0.9; }
    for (const [m, k] of [[M.facade, 1.7], [M.brick, 1.7], [M.shop, 1.1]] as [THREE.MeshStandardMaterial, number][]) { m.emissive.setHex(level > 0.01 ? 0xffc27a : 0x000000); m.emissiveIntensity = level * k; }
  }
  /** Público no CP07: os setores do streaming montam prédios com o mesmo gerador. */
  buildBuilding(bd: Building, cb: Record<string, GeoBuilder>, rng: Rng, tanks: PropItem[], collide = true): void {
    const y0 = SIDEWALK_H, top = y0 + bd.floors * FLOOR_H;
    const wallB = bd.style === 'tijolo' ? cb.brick : cb.facade;
    const tint = new THREE.Color(bd.style === 'tijolo' ? 0xffffff : bd.color);
    if (bd.style === 'tijolo') tint.offsetHSL(0, 0, rng.range(-0.06, 0.04));
    else tint.offsetHSL(((bd.x0 * 13 + bd.z0 * 7) % 10) / 400, 0, ((bd.x0 * 3 + bd.z0 * 11) % 10) / 160 - 0.03); // v0.7.2: mais variação de cor
    const faces: Face[] = ['N', 'S', 'E', 'W'];
    const door = bd.interior ? doorSpan(bd) : null;
    for (const f of faces) {
      const L = f === 'N' || f === 'S' ? bd.x1 - bd.x0 : bd.z1 - bd.z0;
      const n = Math.max(1, Math.round(L / 3.2)); const u1 = n / 2;
      const isFront = f === bd.face;
      // v0.7.2: fachada com vão de porta real (interior visitável) — a parede é desenhada em pedaços
      const put = (b: GeoBuilder, ya: number, yb: number, uv: [number, number, number, number], c: THREE.Color, ao = 1) => {
        if (!(isFront && door) || ya > y0 + door.h) { b.wall(f, bd.x0, bd.z0, bd.x1, bd.z1, ya, yb, uv, c, ao); return; }
        wallPieces(b, f, bd, door, ya, yb, uv, c, ao);
      };
      if (isFront && bd.shop >= 0 && !bd.special) {
        const ns = Math.max(1, Math.round(L / 4));
        put(cb.shop, y0, y0 + FLOOR_H, [rng.chance(0.5) ? 0 : 0.5, 0, (rng.chance(0.5) ? 0 : 0.5) + ns / 2, 1], tint.clone().lerp(new THREE.Color(0xffffff), 0.6), 0.7);
        if (bd.floors > 1) wallB.wall(f, bd.x0, bd.z0, bd.x1, bd.z1, y0 + FLOOR_H, top, [0, 0, u1, (bd.floors - 1) / 2], tint);
      } else if (isFront && door) {
        put(wallB, y0, y0 + FLOOR_H, [0, 0, u1, 0.5], tint, 0.7);
        if (bd.floors > 1) wallB.wall(f, bd.x0, bd.z0, bd.x1, bd.z1, y0 + FLOOR_H, top, [0, 0.5, u1, bd.floors / 2], tint);
      } else {
        wallB.wall(f, bd.x0, bd.z0, bd.x1, bd.z1, y0, top, [0, 0, u1, bd.floors / 2], tint, bd.floors > 2 ? 0.62 : 0.7);
      }
    }
    // laje + platibanda
    cb.roof.box(bd.x0, top - 0.01, bd.z0, bd.x1, top, bd.z1, 0xffffff, 6, 6, 'T');
    const t = 0.16, ph = 0.6;
    const parapet = (x0: number, z0: number, x1: number, z1: number) => {
      const L = Math.max(x1 - x0, z1 - z0);
      wallB.box(x0, top, z0, x1, top + ph, z1, tint, 6.4, 6, 'NSEWT');
      void L;
    };
    parapet(bd.x0, bd.z0, bd.x1, bd.z0 + t); parapet(bd.x0, bd.z1 - t, bd.x1, bd.z1);
    parapet(bd.x0, bd.z0 + t, bd.x0 + t, bd.z1 - t); parapet(bd.x1 - t, bd.z0 + t, bd.x1, bd.z1 - t);
    if (collide && !bd.interior) this.collision.addRect(bd.x0, bd.z0, bd.x1, bd.z1, 0, top + ph, 'predio'); // interiores: paredes/mobília em world/interiors.ts

    // frente: vetor normal e eixo ao longo da fachada
    const fr = frontInfo(bd);
    const d = cb.detail;
    const iron = 0x2a2c2e;
    const dark = tint.clone().multiplyScalar(0.72);
    // porta ou toldo + letreiro
    if (bd.shop >= 0) {
      const aw = Math.min(fr.len - 0.6, 5.5);
      const c = rng.pick([0xb8322a, 0x1f5d8a, 0x2e7d4f, 0xd9a21b, 0xe7e2d6]);
      if (!bd.special) awning(d, fr, aw, y0 + FLOOR_H - 0.05, 1.3, c);
      else {
        // entrada do batalhão: porta de vidro dupla, marquise de concreto e faixas azul-petróleo/âmbar
        boxAlong(d, fr, fr.mid - 1.4, fr.mid + 1.4, 0, 0.06, y0, y0 + 2.5, 0xe9e5dc);
        boxAlong(d, fr, fr.mid - 1.25, fr.mid + 1.25, 0.06, 0.08, y0, y0 + 2.4, 0x22343c);
        boxAlong(d, fr, fr.mid - 2.4, fr.mid + 2.4, 0, 1.8, y0 + 2.75, y0 + 2.9, 0xbdb6a8);
        boxAlong(d, fr, 0.05 - fr.len / 2 + fr.mid, fr.mid + fr.len / 2 - 0.05, 0, 0.03, y0 + 2.95, y0 + 3.1, 0x123a44);
        boxAlong(d, fr, 0.05 - fr.len / 2 + fr.mid, fr.mid + fr.len / 2 - 0.05, 0, 0.035, y0 + 3.1, y0 + 3.16, 0xe0a23a);
      }
      // letreiro
      const sw = Math.min(fr.len - 0.8, bd.special ? 7 : 4.6), sy0 = y0 + FLOOR_H + 0.05, sy1 = sy0 + 0.78;
      const k = bd.shop, col = k % 2, row = Math.floor(k / 2);
      const u0 = col * 0.5, u1 = u0 + 0.5, v1 = 1 - row / 7, v0 = v1 - 1 / 7;
      const out = 0.14; const c0 = fr.mid - sw / 2, c1 = fr.mid + sw / 2;
      const flipS = fr.face === 'N' || fr.face === 'E';
      const P0 = fr.pt(flipS ? c1 : c0, out), P1 = fr.pt(flipS ? c0 : c1, out);
      cb.sign.quad([P0[0], sy0, P0[1]], [P1[0], sy0, P1[1]], [P1[0], sy1, P1[1]], [P0[0], sy1, P0[1]], fr.n3, [u0, v0 + 0.01, u1, v1 - 0.01]);
      boxAlong(d, fr, c0, c1, 0, out - 0.01, sy0 - 0.03, sy1 + 0.03, 0x222222);
    } else if (door) {
      // portaria/depósito: moldura do vão real, marquise e número
      boxAlong(d, fr, door.a0 - 0.14, door.a0, 0, 0.08, y0, y0 + door.h + 0.12, 0xe9e5dc); boxAlong(d, fr, door.a1, door.a1 + 0.14, 0, 0.08, y0, y0 + door.h + 0.12, 0xe9e5dc);
      boxAlong(d, fr, door.a0 - 0.14, door.a1 + 0.14, 0, 0.08, y0 + door.h, y0 + door.h + 0.14, 0xe9e5dc);
      boxAlong(d, fr, door.a0 - 0.6, door.a1 + 0.6, 0, bd.interior === 'deposito' ? 1.6 : 1.0, y0 + door.h + 0.25, y0 + door.h + 0.35, 0xb8b2a6);
    } else {
      const dw = 1.0, dc = fr.len > 4 ? fr.mid + rng.range(-fr.len / 4, fr.len / 4) : fr.mid;
      boxAlong(d, fr, dc - dw / 2 - 0.08, dc + dw / 2 + 0.08, 0, 0.06, y0, y0 + 2.25, 0xe9e5dc);
      boxAlong(d, fr, dc - dw / 2, dc + dw / 2, 0.06, 0.08, y0, y0 + 2.1, rng.pick([0x6b4a2e, 0x3a4a5a, 0x7a2e24, 0x2e3a2e, 0x8a8a84]));
      if (rng.chance(0.5)) boxAlong(d, fr, dc - 0.7, dc + 0.7, 0, 0.5, y0 + 2.3, y0 + 2.38, 0xb8b2a6); // pequena marquise
    }
    // varanda
    if (bd.balcony && bd.floors > 1) {
      const fl = rng.int(1, bd.floors - 1), by = y0 + fl * FLOOR_H; const bw = Math.min(fr.len * 0.6, 3.6), dep = 0.9;
      const c0 = fr.mid - bw / 2, c1 = fr.mid + bw / 2;
      boxAlong(d, fr, c0, c1, 0, dep, by - 0.12, by, 0xcfc8ba);
      boxAlong(d, fr, c0, c1, dep - 0.05, dep, by + 0.95, by + 1.0, iron);
      for (let k = 0; k <= 6; k++) { const a = c0 + (k / 6) * (bw - 0.04); boxAlong(d, fr, a, a + 0.04, dep - 0.04, dep, by, by + 0.95, iron); }
    }
    // v0.7.2: peitoris salientes sob as janelas da frente, faixas de laje (cornija) e casa de máquinas/escada na laje
    {
      const nW = Math.max(1, Math.round(fr.len / 3.2)), cw = fr.len / nW, a0 = fr.mid - fr.len / 2; const sill = bd.style === 'tijolo' ? 0xc9c0b0 : 0xe2ddd2;
      for (let fl = 1; fl < bd.floors; fl++) {
        const yb = y0 + fl * FLOOR_H + 0.88;
        for (let k = 0; k < nW; k++) { const a = a0 + (k + 0.5) * cw; boxAlong(d, fr, a - 0.74, a + 0.74, 0, 0.13, yb - 0.07, yb, sill); }
        if (bd.style !== 'tijolo') boxAlong(d, fr, a0 + 0.02, a0 + fr.len - 0.02, 0, 0.07, y0 + fl * FLOOR_H - 0.07, y0 + fl * FLOOR_H + 0.07, dark.getHex());
      }
      if (bd.floors >= 3 && Math.min(bd.x1 - bd.x0, bd.z1 - bd.z0) > 6) {
        const bx = bd.face === 'E' ? bd.x0 + 0.4 : bd.x1 - 2.8, bz = bd.face === 'S' ? bd.z0 + 0.4 : bd.z1 - 2.6;
        wallB.box(bx, top, bz, bx + 2.4, top + 2.4, bz + 2.2, tint, 6.4, 6, 'NSEWT', 0, 0.02); cb.roof.box(bx - 0.1, top + 2.4, bz - 0.1, bx + 2.5, top + 2.5, bz + 2.3, 0xbdb6a8, 3, 3, 'NSEWT');
      }
      // rufo (capa) da platibanda
      d.box(bd.x0 - 0.04, top + 0.6, bd.z0 - 0.04, bd.x1 + 0.04, top + 0.66, bd.z0 + 0.2, 0xcfc8ba, 1, 1, 'NSEWT'); d.box(bd.x0 - 0.04, top + 0.6, bd.z1 - 0.2, bd.x1 + 0.04, top + 0.66, bd.z1 + 0.04, 0xcfc8ba, 1, 1, 'NSEWT');
      d.box(bd.x0 - 0.04, top + 0.6, bd.z0 + 0.2, bd.x0 + 0.2, top + 0.66, bd.z1 - 0.2, 0xcfc8ba, 1, 1, 'NSEWT'); d.box(bd.x1 - 0.2, top + 0.6, bd.z0 + 0.2, bd.x1 + 0.04, top + 0.66, bd.z1 - 0.2, 0xcfc8ba, 1, 1, 'NSEWT');
    }
    // ar-condicionado
    for (let k = 0; k < bd.ac && bd.floors > 1; k++) {
      const fl = rng.int(1, bd.floors - 1), ay = y0 + fl * FLOOR_H + 0.3, ac = fr.mid + (k ? -1 : 1) * fr.len * 0.3;
      boxAlong(d, fr, ac - 0.4, ac + 0.4, 0, 0.34, ay, ay + 0.52, 0xe6e4de);
      boxAlong(d, fr, ac - 0.2, ac + 0.2, 0.34, 0.36, ay + 0.1, ay + 0.42, 0x3c3c3c);
    }
    // vergalhões expostos (laje "para o próximo andar")
    if (bd.rebar) for (const [x, z] of [[bd.x0 + 0.25, bd.z0 + 0.25], [bd.x1 - 0.25, bd.z0 + 0.25], [bd.x0 + 0.25, bd.z1 - 0.25], [bd.x1 - 0.25, bd.z1 - 0.25]]) {
      for (let k = 0; k < 4; k++) { const ox = (k % 2) * 0.12, oz = Math.floor(k / 2) * 0.12; d.box(x + ox - 0.015, top, z + oz - 0.015, x + ox + 0.015, top + rng.range(0.6, 1.1), z + oz + 0.015, 0x5a3d2c, 1, 1, 'NSEW'); }
      d.box(x - 0.12, top, z - 0.12, x + 0.24, top + 0.35, z + 0.24, 0x9a958c, 1, 1, 'NSEWT');
    }
    // antena
    if (rng.chance(0.3)) { const ax = (bd.x0 + bd.x1) / 2 + rng.range(-1, 1), az = (bd.z0 + bd.z1) / 2 + rng.range(-1, 1); d.box(ax - 0.02, top, az - 0.02, ax + 0.02, top + 2.4, az + 0.02, 0x777777, 1, 1, 'NSEW'); d.box(ax - 0.6, top + 2.0, az - 0.015, ax + 0.6, top + 2.03, az + 0.015, 0x777777, 1, 1, 'NSEWT'); }
    // caixa d'água (instanciada)
    if (bd.tank) {
      const tx = rng.range(bd.x0 + 1.2, Math.max(bd.x0 + 1.2, bd.x1 - 1.2)), tz = rng.range(bd.z0 + 1.2, Math.max(bd.z0 + 1.2, bd.z1 - 1.2));
      d.box(tx - 0.8, top, tz - 0.8, tx + 0.8, top + 0.5, tz + 0.8, 0x9e988e, 1, 1, 'NSEWT');
      tanks.push(this.item(tx, top + 0.5, tz, rng.range(0, 6.28), 1.2));
    }
    void dark;
  }

  private buildPraca(b: { x0: number; z0: number; x1: number; z1: number }, d: GeoBuilder): void {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, w = (b.x1 - b.x0) * 0.32, h = (b.z1 - b.z0) * 0.32;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x0 = cx + (sx < 0 ? -w - 4 : 4), z0 = cz + (sz < 0 ? -h - 4 : 4);
      d.box(x0, SIDEWALK_H, z0, x0 + w, SIDEWALK_H + 0.32, z0 + h, 0x9a958c, 1, 1, 'NSEW');
      d.box(x0 + 0.12, SIDEWALK_H, z0 + 0.12, x0 + w - 0.12, SIDEWALK_H + 0.3, z0 + h - 0.12, 0x4f7a37, 1, 1, 'T');
    }
    d.box(cx - 1.6, SIDEWALK_H, cz - 1.6, cx + 1.6, SIDEWALK_H + 0.9, cz + 1.6, 0xb8b2a6, 1, 1, 'NSEWT');
    d.box(cx - 1.3, SIDEWALK_H + 0.9, cz - 1.3, cx + 1.3, SIDEWALK_H + 0.92, cz + 1.3, 0x4a6e86, 1, 1, 'T');
  }

  private buildMarkings(): GeoBuilder {
    const g = new GeoBuilder(); const L = this.layout; const y = 0.012; const B = L.bounds;
    const xsC = L.roads.filter((r) => r.axis === 'z'), zsC = L.roads.filter((r) => r.axis === 'x');
    const inCross = (a: number, list: typeof L.roads, axis: 'x' | 'z', m = 2.5) => list.some((r) => axis === 'x' ? a > r.x0 - m && a < r.x1 + m : a > r.z0 - m && a < r.z1 + m);
    const rectXZ = (x0: number, z0: number, x1: number, z1: number, c: number) => g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [0, 0, 1, 1], c);
    const yellow = 0xd9a520, white = 0xe8e6df;
    // ruas de mão única: linhas de bordo amarelas contínuas junto ao meio-fio + setas brancas de sentido
    const arrow = (x: number, z: number, ax: 'x' | 'z', dir: number) => {
      const L2 = 1.6 * dir, W = 0.55; // triângulo + haste
      const tri = (pts: number[][]) => { const [a, b, c] = pts; const n: [number, number, number] = [0, 1, 0]; g.pos.push(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1]); for (let i = 0; i < 3; i++) { g.nor.push(...n); g.uv.push(0, 0); const cc = new THREE.Color(white); g.col.push(cc.r, cc.g, cc.b); } const k = g.vertexCount - 3; const cw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (cw < 0) g.idx.push(k, k + 1, k + 2); else g.idx.push(k, k + 2, k + 1); };
      if (ax === 'z') { rectXZ(x - 0.12, Math.min(z, z + L2), x + 0.12, Math.max(z, z + L2), white); tri([[x - W, z + L2], [x + W, z + L2], [x, z + L2 + 1.1 * dir]]); }
      else { rectXZ(Math.min(x, x + L2), z - 0.12, Math.max(x, x + L2), z + 0.12, white); tri([[x + L2, z - W], [x + L2, z + W], [x + L2 + 1.1 * dir, z]]); }
    };
    const free = (blocked: number[][]) => { const out: [number, number][] = []; let a = -B; for (const [b0, b1] of [...blocked].sort((p, q) => p[0] - q[0])) { if (b0 > a) out.push([a, b0]); a = Math.max(a, b1); } if (a < B) out.push([a, B]); return out; };
    for (const r of xsC) { const cx = (r.x0 + r.x1) / 2; const fr = free(zsC.map((q) => [q.z0 - 3.8, q.z1 + 3.8])); for (const e of [r.x0 + 0.25, r.x1 - 0.35]) for (const [a, b] of fr) rectXZ(e, a, e + 0.1, b, yellow);
      if (r.lanes === 2) { // v0.7.3: avenida de mão dupla — eixo amarelo duplo, faixas brancas tracejadas, setas por faixa
        const hw = (r.x1 - r.x0) / 2, m = (hw - 0.4) * 0.5;
        for (const [a, b] of fr) { rectXZ(cx - 0.2, a, cx - 0.08, b, yellow); rectXZ(cx + 0.08, a, cx + 0.2, b, yellow); for (let z = a + 1; z < b - 3; z += 6) for (const sx of [-m, m]) rectXZ(cx + sx - 0.06, z, cx + sx + 0.06, z + 3, white); }
        for (let z = -B + 10; z < B - 10; z += 22) if (!inCross(z, zsC, 'z', 6)) for (const d of [1, -1]) { const rx = d > 0 ? -1 : 1; for (const lo of [0.27, 0.73]) arrow(cx + rx * (hw - 0.4) * lo, z + d * 5, 'z', d); }
      } else for (let z = -B + 10; z < B - 10; z += 22) if (!inCross(z, zsC, 'z', 6)) arrow(cx, z, 'z', r.dir); }
    for (const r of zsC) { const cz = (r.z0 + r.z1) / 2; const fr = free(xsC.map((q) => [q.x0 - 3.8, q.x1 + 3.8])); for (const e of [r.z0 + 0.25, r.z1 - 0.35]) for (const [a, b] of fr) rectXZ(a, e, b, e + 0.1, yellow);
      if (r.lanes === 2) {
        const hw = (r.z1 - r.z0) / 2, m = (hw - 0.4) * 0.5;
        for (const [a, b] of fr) { rectXZ(a, cz - 0.2, b, cz - 0.08, yellow); rectXZ(a, cz + 0.08, b, cz + 0.2, yellow); for (let x = a + 1; x < b - 3; x += 6) for (const sz of [-m, m]) rectXZ(x, cz + sz - 0.06, x + 3, cz + sz + 0.06, white); }
        for (let x = -B + 10; x < B - 10; x += 22) if (!inCross(x, xsC, 'x', 6)) for (const d of [1, -1]) { const rz = d > 0 ? 1 : -1; for (const lo of [0.27, 0.73]) arrow(x + d * 5, cz + rz * (hw - 0.4) * lo, 'x', d); }
      } else for (let x = -B + 10; x < B - 10; x += 22) if (!inCross(x, xsC, 'x', 6)) arrow(x, cz, 'x', r.dir); }
    // faixas de pedestres nos cruzamentos
    for (const rx of xsC) for (const rz of zsC) {
      for (const zEdge of [rz.z0 - 3.6, rz.z1 + 0.6]) for (let x = rx.x0 + 0.3; x < rx.x1 - 0.4; x += 0.9) rectXZ(x, zEdge, x + 0.5, zEdge + 3, white);
      for (const xEdge of [rx.x0 - 3.6, rx.x1 + 0.6]) for (let z = rz.z0 + 0.3; z < rz.z1 - 0.4; z += 0.9) rectXZ(xEdge, z, xEdge + 3, z + 0.5, white);
    }
    // bueiros e remendos (detalhe de chão barato)
    const rng = new Rng(9);
    for (let k = 0; k < 60; k++) { const r = rng.pick(L.roads); const x = r.axis === 'z' ? rng.range(r.x0 + 0.5, r.x1 - 1.5) : rng.range(-B, B), z = r.axis === 'x' ? rng.range(r.z0 + 0.5, r.z1 - 1.5) : rng.range(-B, B); const s = rng.range(0.8, 2.4); rectXZ(x, z, x + s, z + s * rng.range(0.6, 1.4), rng.chance(0.3) ? 0x3a3a3a : 0x55524e); }
    return g;
  }

  private buildWires(rng: Rng): THREE.LineSegments {
    const L = this.layout; const pts: number[] = [];
    const sag = (a: THREE.Vector3, b: THREE.Vector3, droop: number) => {
      const N = 8; let prev = a.clone();
      for (let i = 1; i <= N; i++) { const t = i / N; const p = a.clone().lerp(b, t); p.y -= Math.sin(t * Math.PI) * droop; pts.push(prev.x, prev.y, prev.z, p.x, p.y, p.z); prev = p; }
    };
    const top = SIDEWALK_H + 8.9;
    for (const [i, j] of L.wires) {
      const a = L.poles[i], b = L.poles[j];
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz); const px = -dz / len, pz = dx / len;
      for (const o of [-0.95, 0, 0.95]) sag(new THREE.Vector3(a.x + px * o, top + 0.15, a.z + pz * o), new THREE.Vector3(b.x + px * o, top + 0.15, b.z + pz * o), 0.55);
      for (let k = 0; k < 3; k++) { const o = rng.range(-0.3, 0.3); sag(new THREE.Vector3(a.x + px * o, 6.9 - k * 0.25, a.z + pz * o), new THREE.Vector3(b.x + px * o, 6.9 - k * 0.25, b.z + pz * o), rng.range(0.4, 1.0)); }
    }
    // ligações de postes às casas ("gatos" e ramais)
    for (const p of L.poles) {
      const near = L.buildings.filter((b) => Math.hypot((b.x0 + b.x1) / 2 - p.x, (b.z0 + b.z1) / 2 - p.z) < 16).slice(0, 4);
      for (const b of near) { const fr = frontInfo(b); const q = fr.pt(fr.mid + rng.range(-1, 1), 0.05); sag(new THREE.Vector3(p.x, 6.7, p.z), new THREE.Vector3(q[0], SIDEWALK_H + Math.min(b.floors, 2) * FLOOR_H - 0.4, q[1]), rng.range(0.3, 0.9)); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.computeBoundingSphere();
    const m = new THREE.LineBasicMaterial({ color: 0x15171a }); this.materials.push(m); this.geometries.push(g);
    const ls = new THREE.LineSegments(g, m); ls.matrixAutoUpdate = false; return ls;
  }

  private preset!: GraphicsPreset;
  applyPreset(p: GraphicsPreset): void {
    this.preset = p; this.lastCull.set(1e9, 0, 0);
    if (!this.lod.items.length) this.chunks.forEach((c, i) => this.lod.add({ id: 'setor' + i, kind: 'setor', center: c.center, radius: c.radius, dist: [], apply: (l) => this.applyChunk(c, l) }, 0));
    const far = lodFarDistance(p); for (const it of this.lod.items) it.dist = [p.detailDistance, far, p.viewDistance];
    for (const it of this.lod.items) { it.level = 99; }
  }
  /** v0.7.4: nível do setor — 0 completo, 1 sem detalhes, 2 impostor (1 draw call), −1 fora */
  private applyChunk(c: Chunk, l: number): void {
    c.level = l; const base = l === 0 || l === 1, det = l === 0, far = l === 2 && !!c.far;
    c.baseOn = base || (l === 2 && !c.far); c.detailOn = det;
    c.base.forEach((m) => (m.visible = c.baseOn)); c.detail.forEach((m) => (m.visible = det)); if (c.far) c.far.visible = far;
  }
  private lastCull = new THREE.Vector3(1e9, 0, 0); private lastDir = new THREE.Vector3(); private _sphere = new THREE.Sphere();
  /** LOD de setores + corte por instância (distância e frustum). Barato: roda a cada ~0,15 s ou quando a câmera se move/gira. */
  updateCulling(cam: THREE.Camera, frustum: THREE.Frustum, force = false): void {
    const p = cam.position; const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    this.lod.update(p, force); // v0.7.4: LOD dos setores todo quadro (orçamento de trocas por quadro + histerese)
    if (!force && p.distanceToSquared(this.lastCull) < 4 && dir.dot(this.lastDir) > 0.985) return;
    this.lastCull.copy(p); this.lastDir.copy(dir);
    const pr = this.preset;
    this.wires.visible = true;
    for (const ps of this.props) {
      const maxD = pr.propDistance * ps.distMul; let n = 0;
      for (const it of ps.items) {
        const dx = it.x - p.x, dz = it.z - p.z;
        if (dx * dx + dz * dz > (maxD + it.r) ** 2) continue;
        this._sphere.center.set(it.x, it.y + it.r * 0.5, it.z); this._sphere.radius = it.r * 1.2;
        if (!frustum.intersectsSphere(this._sphere)) continue;
        ps.mesh.setMatrixAt(n, it.m); if (it.c) ps.mesh.setColorAt(n, it.c); n++;
      }
      ps.mesh.count = n; ps.visibleCount = n;
      ps.mesh.instanceMatrix.needsUpdate = true; if (ps.mesh.instanceColor) ps.mesh.instanceColor.needsUpdate = true;
    }
  }
  dispose(): void { this.geometries.forEach((g) => g.dispose()); this.materials.forEach((m) => m.dispose()); }
}

/** Utilitário de fachada: coordenadas ao longo da frente e para fora dela. */
interface FrontInfo { len: number; mid: number; n3: [number, number, number]; pt(a: number, out: number): [number, number]; face: Face; base: number; }
function frontInfo(b: Building): FrontInfo {
  switch (b.face) {
    case 'N': return { face: 'N', len: b.x1 - b.x0, mid: (b.x0 + b.x1) / 2, n3: [0, 0, -1], base: b.z0, pt: (a, o) => [a, b.z0 - o] };
    case 'S': return { face: 'S', len: b.x1 - b.x0, mid: (b.x0 + b.x1) / 2, n3: [0, 0, 1], base: b.z1, pt: (a, o) => [a, b.z1 + o] };
    case 'E': return { face: 'E', len: b.z1 - b.z0, mid: (b.z0 + b.z1) / 2, n3: [1, 0, 0], base: b.x1, pt: (a, o) => [b.x1 + o, a] };
    default: return { face: 'W', len: b.z1 - b.z0, mid: (b.z0 + b.z1) / 2, n3: [-1, 0, 0], base: b.x0, pt: (a, o) => [b.x0 - o, a] };
  }
}
function boxAlong(g: GeoBuilder, fr: FrontInfo, a0: number, a1: number, o0: number, o1: number, y0: number, y1: number, color: number): void {
  const p = fr.pt(a0, o0), q = fr.pt(a1, o1);
  g.box(Math.min(p[0], q[0]), y0, Math.min(p[1], q[1]), Math.max(p[0], q[0]), y1, Math.max(p[1], q[1]), color, 1, 1, 'NSEWT');
}
function awning(g: GeoBuilder, fr: FrontInfo, w: number, y: number, depth: number, color: number): void {
  const a0 = fr.mid - w / 2, a1 = fr.mid + w / 2;
  const A = fr.pt(a0, 0.02), Bp = fr.pt(a1, 0.02), C = fr.pt(a1, depth), D = fr.pt(a0, depth);
  const yl = y - 0.45; const n: [number, number, number] = [fr.n3[0] * 0.5, 0.86, fr.n3[2] * 0.5];
  // superior (visível de cima/longe) e inferior (visível da calçada)
  const flip = fr.face === 'N' || fr.face === 'E';
  if (!flip) { g.quad([D[0], yl, D[1]], [C[0], yl, C[1]], [Bp[0], y, Bp[1]], [A[0], y, A[1]], n, [0, 0, 1, 1], color); g.quad([A[0], y, A[1]], [Bp[0], y, Bp[1]], [C[0], yl, C[1]], [D[0], yl, D[1]], [0, -1, 0], [0, 0, 1, 1], new THREE.Color(color).multiplyScalar(0.6)); }
  else { g.quad([C[0], yl, C[1]], [D[0], yl, D[1]], [A[0], y, A[1]], [Bp[0], y, Bp[1]], n, [0, 0, 1, 1], color); g.quad([Bp[0], y, Bp[1]], [A[0], y, A[1]], [D[0], yl, D[1]], [C[0], yl, C[1]], [0, -1, 0], [0, 0, 1, 1], new THREE.Color(color).multiplyScalar(0.6)); }
  // aba frontal
  const nOut = fr.n3, nIn = fr.n3.map((v) => -v) as [number, number, number];
  g.quad([D[0], yl - 0.25, D[1]], [C[0], yl - 0.25, C[1]], [C[0], yl, C[1]], [D[0], yl, D[1]], flip ? nIn : nOut, [0, 0, 1, 1], color);
  g.quad([C[0], yl - 0.25, C[1]], [D[0], yl - 0.25, D[1]], [D[0], yl, D[1]], [C[0], yl, C[1]], flip ? nOut : nIn, [0, 0, 1, 1], color);
}

/** v0.7.2 — parede da fachada com o vão da porta: pedaço esquerdo, direito e verga (UV fatiado para manter as janelas no lugar). */
function wallPieces(b: GeoBuilder, f: Face, bd: Building, door: { a0: number; a1: number; h: number }, ya: number, yb: number, uv: [number, number, number, number], c: THREE.Color, ao: number): void {
  const ns = f === 'N' || f === 'S'; const A0 = ns ? bd.x0 : bd.z0, A1 = ns ? bd.x1 : bd.z1; const [U0, V0, U1, V1] = uv;
  const inc = f === 'S' || f === 'W'; // u cresce com a coordenada
  const u = (a: number) => inc ? U0 + ((a - A0) / (A1 - A0)) * (U1 - U0) : U0 + ((A1 - a) / (A1 - A0)) * (U1 - U0);
  const v = (y: number) => V0 + ((y - ya) / (yb - ya)) * (V1 - V0);
  const part = (a0: number, a1: number, y0: number, y1: number, aoK: number) => {
    if (a1 - a0 < 0.01 || y1 - y0 < 0.01) return;
    const r = ns ? [a0, bd.z0, a1, bd.z1] : [bd.x0, a0, bd.x1, a1];
    b.wall(f, r[0], r[1], r[2], r[3], y0, y1, inc ? [u(a0), v(y0), u(a1), v(y1)] : [u(a1), v(y0), u(a0), v(y1)], c, aoK);
  };
  const yd = SIDEWALK_H + door.h;
  part(A0, door.a0, ya, yb, ao); part(door.a1, A1, ya, yb, ao); part(door.a0, door.a1, Math.max(ya, yd), yb, 1);
}

/** Shader: acende só parte das janelas (hash por janela), sem custo de draw call e sem recompilar ao trocar a hora. */
function nightWindows(sh: { vertexShader: string; fragmentShader: string }): void {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWinPlane;')
    .replace('#include <project_vertex>', '#include <project_vertex>\n  { vec4 wq = modelMatrix * vec4(transformed, 1.0); vec3 wn = normalize(mat3(modelMatrix) * objectNormal); vWinPlane = dot(wq.xyz, wn) + wn.x * 17.0 + wn.z * 31.0; }');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWinPlane;')
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  #ifdef USE_EMISSIVEMAP
  { vec2 cellW = floor(vEmissiveMapUv * vec2(2.0, 2.0)); float hw = fract(sin(dot(vec3(cellW, floor(vWinPlane * 2.0)), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    totalEmissiveRadiance *= step(0.55, hw) * (0.75 + 0.5 * fract(hw * 7.31)); }
  #endif`);
}

/** v0.7.4: distância do impostor (entre o fim dos detalhes e o fim da visão). */
export function lodFarDistance(p: GraphicsPreset): number { return Math.round(p.detailDistance + (p.viewDistance - p.detailDistance) * 0.4); }
/** impostor: UV das faces planas (laje, calçada) no canto liso da textura (sem janela) */
function farFlat(b: GeoBuilder): void { const n = b.vertexCount; for (let i = Math.max(0, n - 24); i < n; i++) { b.uv[i * 2] = 0.04; b.uv[i * 2 + 1] = 0.04; } }
/** v0.7.4 — impostor do prédio: caixa única com textura de janelas (1 vão de 3,2 m × 1 andar por repetição) tingida por vértice,
 *  laje mais escura; + caixa no proxy de sombra. ~12 triângulos por prédio (o completo tem centenas). */
export function farBuilding(bd: Building, far: GeoBuilder, sh: GeoBuilder): void {
  const y0 = SIDEWALK_H, top = y0 + bd.floors * FLOOR_H;
  const c = new THREE.Color(bd.style === 'tijolo' ? 0xa86a4a : bd.color).multiplyScalar(0.92);
  const w = bd.x1 - bd.x0, d = bd.z1 - bd.z0; const nu = (L: number) => Math.max(1, Math.round(L / 3.2));
  far.wall('S', bd.x0, bd.z0, bd.x1, bd.z1, y0, top, [0, 0, nu(w), bd.floors], c, 0.75);
  far.wall('N', bd.x0, bd.z0, bd.x1, bd.z1, y0, top, [0, 0, nu(w), bd.floors], c, 0.75);
  far.wall('E', bd.x0, bd.z0, bd.x1, bd.z1, y0, top, [0, 0, nu(d), bd.floors], c, 0.75);
  far.wall('W', bd.x0, bd.z0, bd.x1, bd.z1, y0, top, [0, 0, nu(d), bd.floors], c, 0.75);
  far.box(bd.x0, top - 0.01, bd.z0, bd.x1, top + 0.5, bd.z1, 0x8d8a84, 1, 1, 'T'); farFlat(far);
  sh.box(bd.x0, y0, bd.z0, bd.x1, top + 0.6, bd.z1, 0xffffff, 1, 1, 'NSEWT');
}
let _farTex: { map: THREE.Texture; emissiveMap: THREE.Texture } | null = null;
/** textura procedural do impostor (64×64): reboco claro, janela com moldura e vidro escuro; máscara emissiva das janelas à noite */
function farTexture(): { map: THREE.Texture; emissiveMap: THREE.Texture } {
  if (_farTex) return _farTex;
  const mk = (night: boolean) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d')!;
    x.fillStyle = night ? '#000' : '#f2efe8'; x.fillRect(0, 0, 64, 64);
    if (!night) { x.fillStyle = '#d8d3c8'; x.fillRect(0, 54, 64, 10); x.fillStyle = '#e6e1d6'; x.fillRect(16, 14, 32, 32); }
    x.fillStyle = night ? '#c9a060' : '#3a4450'; x.fillRect(20, 18, 24, 26);
    if (!night) { x.fillStyle = '#56616e'; x.fillRect(20, 18, 24, 6); x.fillStyle = '#e6e1d6'; x.fillRect(31, 18, 2, 26); }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; return t;
  };
  _farTex = { map: mk(false), emissiveMap: mk(true) }; return _farTex;
}
