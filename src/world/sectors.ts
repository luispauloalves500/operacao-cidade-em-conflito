/** CP07 — streaming assíncrono dos setores da expansão (Setor Industrial). Por setor:
 *  · lo  = caixas mescladas (1 draw call) + chão/ruas (1) — montado na hora (barato) ao entrar no raio de carga;
 *  · hi  = prédios completos (gerador do bairro), postes e carros — montado em fatias por quadro (orçamento em ms)
 *          a partir do raio de preparo, e só trocado quando pronto (sem pop-in);
 *  · histerese em todas as transições (carrega < 200 m / descarrega > 240 m; hi < 95 m / volta a lo > 120 m; preparo < 140 m).
 *  Colisão entra na primeira carga e é "desligada" (caixas colapsadas) ao descarregar. */
import * as THREE from 'three';
import type { District } from './district';
import { farBuilding } from './district';
import { FLOOR_H } from './district';
import { GeoBuilder } from './builder';
import { SIDEWALK_H, type Layout } from './layout';
import type { Box, CollisionWorld } from './collision';
import { generateExpansion, rectDist, nextLod, LOD, type Expansion, type Sector, type LodState } from './sectorGen';
import * as P from './props';
import { Rng } from '../util/rng';
import type { LampLights } from './nightLights';

type CB = Record<'facade' | 'brick' | 'shop' | 'roof' | 'sidewalk' | 'sign' | 'detail', GeoBuilder>;
interface SState {
  s: Sector; state: LodState; lo: THREE.Mesh[]; hi: THREE.Object3D[]; hiReady: boolean; job: Generator<void, void, void> | null;
  boxes: Box[]; boxY: [number, number][]; colOn: boolean; lampStart: number; loads: number; buildMs: number;
}
export class SectorStreamer {
  readonly group = new THREE.Group(); readonly exp: Expansion; readonly st: SState[];
  /** Limiares por instância (a carga acompanha o alcance de visão do perfil gráfico: lo entra antes da neblina/plano distante). */
  cfg = { ...LOD };
  budgetMs = 3; stats = { loads: 0, unloads: 0, hiSwaps: 0, loSwaps: 0, maxSliceMs: 0, jobsDone: 0 };
  private lampGeo = P.lampGeo(); private carGeo = P.carGeo(); private treeGeo = P.treeGeo();
  constructor(L: Layout, private d: District, private col: CollisionWorld, private lamps: LampLights | null, exp?: Expansion) {
    this.exp = exp ?? generateExpansion(L); this.st = this.exp.sectors.map((s) => ({ s, state: 'off', lo: [], hi: [], hiReady: false, job: null, boxes: [], boxY: [], colOn: false, lampStart: -1, loads: 0, buildMs: 0 }));
    this.group.name = 'setores';
  }
  /** Ponto dentro da área da expansão (para limites do carro e das IAs). */
  inZone(x: number, z: number, m = 0): boolean { const e = this.exp; if (e.rect) return x > e.rect.x0 - m && x < e.rect.x1 + m && z > e.rect.z0 - m && z < e.rect.z1 + m; return x > -e.B - m && x < e.B + m && z > e.z0 - m && z < e.z1 + m; }
  setLampLights(l: LampLights): void { this.lamps = l; }
  setRange(viewFar: number): void { this.cfg.load = Math.max(LOD.load, Math.ceil(viewFar + 8)); this.cfg.unload = this.cfg.load + 40; }
  /** Por quadro: estados de LOD por distância da câmera + fatia de montagem assíncrona. */
  update(x: number, z: number, force = false): void {
    for (const t of this.st) {
      const dist = rectDist(x, z, t.s.rect);
      // preparo do detalhe antes de precisar (sem pop-in)
      if (!t.hiReady && !t.job && t.state !== 'off' && dist < this.cfg.prep) t.job = this.hiJob(t);
      const next = force ? nextLod(nextLod(t.state, dist, t.hiReady, this.cfg), dist, t.hiReady, this.cfg) : nextLod(t.state, dist, t.hiReady, this.cfg);
      if (next !== t.state) this.transition(t, next);
    }
    // montagem assíncrona: um job por vez, dentro do orçamento
    const t0 = performance.now(); const job = this.st.filter((t) => t.job).sort((a, b) => rectDist(x, z, a.s.rect) - rectDist(x, z, b.s.rect))[0];
    if (job?.job) { const s0 = performance.now(); while (performance.now() - t0 < this.budgetMs) { if (job.job.next().done) { job.job = null; job.hiReady = true; this.stats.jobsDone++; break; } } const ms = performance.now() - s0; job.buildMs += ms; this.stats.maxSliceMs = Math.max(this.stats.maxSliceMs, ms); }
  }
  /** Força tudo síncrono (testes/telas de carga). */
  finishJobs(): void { for (const t of this.st) if (t.job) { while (!t.job.next().done); t.job = null; t.hiReady = true; } }
  private transition(t: SState, next: LodState): void {
    if (next === 'off') { this.unload(t); t.state = 'off'; return; }
    if (t.state === 'off') this.load(t);
    if (next === 'hi') { for (const m of t.lo) if (m.userData.lo) m.visible = false; for (const o of t.hi) o.visible = true; this.stats.hiSwaps++; }
    else { for (const m of t.lo) m.visible = true; for (const o of t.hi) o.visible = false; if (t.state === 'hi') this.stats.loSwaps++; }
    t.state = next;
  }
  private load(t: SState): void {
    const s = t.s, M = this.d.mats; t.loads++; this.stats.loads++;
    // chão (asfalto) com marcações simples
    const g = new GeoBuilder(); const r = s.rect;
    g.quad([r.x0, -0.01, r.z1], [r.x1, -0.01, r.z1], [r.x1, -0.01, r.z0], [r.x0, -0.01, r.z0], [0, 1, 0], [r.x0 / 8, r.z0 / 8, r.x1 / 8, r.z1 / 8]);
    const ground = new THREE.Mesh(g.build()!, M.asphalt); ground.receiveShadow = true; ground.matrixAutoUpdate = false; ground.userData.lo = false;
    // lo: calçadas + caixas dos prédios + muros (1 malha, material "detail" com cor por vértice)
    const lo = new GeoBuilder();
    for (const b of s.blocks) lo.box(b.x0, 0, b.z0, b.x1, SIDEWALK_H, b.z1, 0x9a968c, 1, 1, 'NSEWT');
    // v0.7.5: prédios no lo = impostor do bairro (textura de janelas, acendem à noite), 1 malha por setor
    const fb = new GeoBuilder(), shDummy = new GeoBuilder(); for (const b of s.buildings) farBuilding(b, fb, shDummy);
    for (const d of s.deco ?? []) lo.box(d.x0, d.y0, d.z0, d.x1, d.y1, d.z1, d.color, 1, 1, 'NSEWT');
    for (const w of s.walls) lo.box(w.x0, 0, w.z0, w.x1, w.h, w.z1, 0xb8b0a0, 1, 1, 'NSEWT');
    for (const rd of s.roads) { const along = rd.axis === 'z'; const c = along ? (rd.x0 + rd.x1) / 2 : (rd.z0 + rd.z1) / 2; for (let a = (along ? rd.z0 : rd.x0) + 2; a < (along ? rd.z1 : rd.x1) - 2; a += 6) lo.box(along ? c - 0.06 : a, 0.005, along ? a : c - 0.06, along ? c + 0.06 : a + 3, 0.012, along ? a + 3 : c + 0.06, 0xd9d2b0, 1, 1, 'T'); }
    const lm = new THREE.Mesh(lo.build()!, M.detail); lm.matrixAutoUpdate = false; lm.receiveShadow = true; lm.userData.lo = true;
    t.lo = [ground, lm]; this.group.add(ground, lm);
    const fg = fb.build(); if (fg) { const fm = new THREE.Mesh(fg, this.d.farMat); fm.name = 'impostor-setor'; fm.matrixAutoUpdate = false; fm.receiveShadow = true; fm.castShadow = true; fm.userData.lo = true; t.lo.push(fm); this.group.add(fm); }
    if (s.fields?.length) { // v0.7.5: gramados, quadra, acostamento (sempre visíveis enquanto o setor está carregado)
      const gg = new GeoBuilder(); for (const f of s.fields) gg.quad([f.x0, 0.004, f.z1], [f.x1, 0.004, f.z1], [f.x1, 0.004, f.z0], [f.x0, 0.004, f.z0], [0, 1, 0], [0, 0, 1, 1], f.color);
      const gm = new THREE.Mesh(gg.build()!, M.detail); gm.matrixAutoUpdate = false; gm.receiveShadow = true; gm.userData.lo = false; gm.name = 'gramados'; t.lo.push(gm); this.group.add(gm);
    }
    const wr = this.exp.water; if (wr && r.x1 >= wr.x0 - 1) { // v0.7.3: mar além do cais (plano escuro) + paredão
      const za = r.z0 - (r.z0 <= this.exp.z0 ? 300 : 0), zb = r.z1 + (r.z1 >= this.exp.z1 ? 300 : 0); const wg = new GeoBuilder();
      wg.quad([wr.x0, -1.2, zb], [wr.x1, -1.2, zb], [wr.x1, -1.2, za], [wr.x0, -1.2, za], [0, 1, 0], [0, 0, 1, 1], 0x1d4a5e);
      wg.box(wr.x0 - 0.3, -1.2, r.z0, wr.x0, 0.0, r.z1, 0x8c877c, 1, 1, 'E');
      const wm = new THREE.Mesh(wg.build()!, M.detail); wm.matrixAutoUpdate = false; wm.userData.lo = false; t.lo.push(wm); this.group.add(wm);
    }
    // colisão (1ª carga cria; recargas restauram)
    if (!t.boxes.length) {
      const C = this.col; const add = (b: Box) => { t.boxes.push(b); t.boxY.push([b.minY, b.maxY]); };
      for (const b of s.blocks) add(C.addRect(b.x0, b.z0, b.x1, b.z1, 0, SIDEWALK_H, 'calcada'));
      for (const b of s.buildings) if (!b.interior) add(C.addRect(b.x0, b.z0, b.x1, b.z1, 0, SIDEWALK_H + b.floors * FLOOR_H + 0.5, 'predio'));
      for (const w of s.walls) add(C.addRect(w.x0, w.z0, w.x1, w.z1, 0, 30, 'limite'));
      for (const d of s.deco ?? []) if (d.solid) add(C.addRect(d.x0, d.z0, d.x1, d.z1, 0, d.y1, 'muro'));
      for (const p of s.trees ?? []) add(C.addRect(p.x - 0.25, p.z - 0.25, p.x + 0.25, p.z + 0.25, 0, 5, 'poste'));
      for (const p of s.lamps) add(C.addRect(p.x - 0.15, p.z - 0.15, p.x + 0.15, p.z + 0.15, 0, 7.5, 'poste'));
      for (const c of s.cars) { const along = Math.abs(Math.sin(c.rot)) < 0.5; const hw = along ? 0.88 : 2.02, hd = along ? 2.02 : 0.88; add(C.addRect(c.x - hw, c.z - hd, c.x + hw, c.z + hd, 0, 1.45, 'carro')); }
    } else t.boxes.forEach((b, i) => { b.minY = t.boxY[i][0]; b.maxY = t.boxY[i][1]; });
    t.colOn = true;
    if (this.lamps) t.lampStart = this.lamps.add(s.lamps);
  }
  private unload(t: SState): void {
    for (const m of t.lo) { this.group.remove(m); m.geometry.dispose(); }
    for (const o of t.hi) { this.group.remove(o); const m = o as THREE.Mesh; if (m.geometry && m.geometry !== this.lampGeo && m.geometry !== this.carGeo && m.geometry !== this.treeGeo) m.geometry.dispose(); if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); }
    t.lo = []; t.hi = []; t.hiReady = false; t.job = null; this.stats.unloads++;
    for (const b of t.boxes) { b.minY = -60; b.maxY = -59; } t.colOn = false;
    if (this.lamps && t.lampStart >= 0) this.lamps.hide(t.lampStart, t.s.lamps.length); t.lampStart = -1;
  }
  /** Montagem do detalhe em fatias (yield por prédio). */
  private *hiJob(t: SState): Generator<void, void, void> {
    const s = t.s, M = this.d.mats; const rng = new Rng(4400 + s.id);
    const cb: CB = { facade: new GeoBuilder(), brick: new GeoBuilder(), shop: new GeoBuilder(), roof: new GeoBuilder(), sidewalk: new GeoBuilder(), sign: new GeoBuilder(), detail: new GeoBuilder() };
    for (const b of s.blocks) cb.sidewalk.box(b.x0, 0, b.z0, b.x1, SIDEWALK_H, b.z1, 0xffffff, 4, 4, 'NSEWT');
    for (const w of s.walls) { cb.facade.box(w.x0, 0, w.z0, w.x1, w.h, w.z1, 0xd6cfc0, 6.4, 45, 'NSEW', 0, 0.93); cb.roof.box(w.x0 - 0.03, w.h, w.z0 - 0.03, w.x1 + 0.03, w.h + 0.06, w.z1 + 0.03, 0xbdb6a8, 3, 3, 'NSEWT'); }
    yield;
    for (const b of s.buildings) { this.d.buildBuilding(b, cb as unknown as Record<string, GeoBuilder>, rng, [], false); yield; }
    for (const d of s.deco ?? []) cb.detail.box(d.x0, d.y0, d.z0, d.x1, d.y1, d.z1, d.color, 1, 1, 'NSEWT');
    for (const rd of s.roads) { const along = rd.axis === 'z'; const c = along ? (rd.x0 + rd.x1) / 2 : (rd.z0 + rd.z1) / 2; for (let a = (along ? rd.z0 : rd.x0) + 2; a < (along ? rd.z1 : rd.x1) - 2; a += 6) cb.detail.box(along ? c - 0.06 : a, 0.005, along ? a : c - 0.06, along ? c + 0.06 : a + 3, 0.012, along ? a + 3 : c + 0.06, 0xd9d2b0, 1, 1, 'T'); }
    yield;
    const out: THREE.Object3D[] = [];
    const add = (b: GeoBuilder, mat: THREE.Material, shadow: boolean) => { const g = b.build(); if (!g) return; const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; m.castShadow = shadow; m.receiveShadow = true; m.visible = false; out.push(m); };
    add(cb.facade, M.facade, true); yield; add(cb.brick, M.brick, true); add(cb.shop, M.shop, true); yield; add(cb.roof, M.roof, true); add(cb.sidewalk, M.sidewalk, false); add(cb.sign, M.sign, false); add(cb.detail, M.detail, true); yield;
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, items: { x: number; y: number; z: number; rot: number; color?: number }[]) => {
      if (!items.length) return; const im = new THREE.InstancedMesh(geo, mat, items.length); const m = new THREE.Matrix4(), q = new THREE.Quaternion(); const c = new THREE.Color();
      items.forEach((it, i) => { m.compose(new THREE.Vector3(it.x, it.y, it.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, it.rot), new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m); if (it.color !== undefined) im.setColorAt(i, c.setHex(it.color)); });
      im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = true; im.visible = false; out.push(im);
    };
    inst(this.lampGeo, M.prop, s.lamps.map((p) => ({ ...p, y: SIDEWALK_H }))); inst(this.carGeo, M.car, s.cars.map((p) => ({ ...p, y: 0 }))); if (s.trees?.length) inst(this.treeGeo, M.prop, s.trees.map((p) => ({ ...p, y: 0 })));
    t.hi = out; this.group.add(...out);
  }
  /** Diagnóstico para testes/benchmark. */
  debug(): { id: number; state: LodState; hiReady: boolean; building: boolean; col: boolean; loads: number; buildMs: number }[] { return this.st.map((t) => ({ id: t.s.id, state: t.state, hiReady: t.hiReady, building: !!t.job, col: t.colOn, loads: t.loads, buildMs: Math.round(t.buildMs * 10) / 10 })); }
}
