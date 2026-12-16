/** v0.7.2 — interiores visitáveis montados SOB DEMANDA. A colisão (paredes com vão de porta, mobília, escada, laje) é
 *  permanente e barata; a malha do interior (1 malha opaca + 1 emissiva = 2 draw calls) só existe perto da porta:
 *  monta a < LOAD m do prédio e descarta a > UNLOAD m (histerese). Uma única PointLight (criada no início para não
 *  recompilar shaders) acompanha o interior onde o jogador está. Enquanto o interior não está montado, um "tampão"
 *  escuro (InstancedMesh) fecha o vão da porta. */
import * as THREE from 'three';
import { GeoBuilder } from './builder';
import type { CollisionWorld } from './collision';
import { planInterior, insideOf, IN_H, type InteriorPlan, type IBox, type INpc } from './interiorPlan';
import type { Building, InteriorKind } from './layout';
import { SIDEWALK_H } from './layout';
import { FLOOR_H } from './district';
import { rectDist } from './sectorGen';

export const INTERIOR_LOAD = 28, INTERIOR_UNLOAD = 42;
interface Loaded { mesh: THREE.Mesh; emi: THREE.Mesh | null; npcs: THREE.Mesh[]; }
/** v0.7.3: estado do NPC do interior (persiste entre montar/desmontar). */
export interface NpcState { def: INpc; x: number; z: number; state: 'idle' | 'duck' | 'flee' | 'hide' | 'gone'; t: number; path: { x: number; z: number }[]; hidden: boolean; crouch: number; }
/** Atlas procedural 2×2 (sem assets externos): 0 = piso cerâmico, 1 = parede pintada (reboco), 2 = madeira, 3 = azulejo. */
export const TILE = { floor: 0, plaster: 1, wood: 2, tile: 3 } as const;
function interiorAtlas(): THREE.Texture {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S * 2; const x = c.getContext('2d')!;
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const noise = (ox: number, oy: number, amp: number, n: number) => { for (let i = 0; i < n; i++) { const v = Math.round(255 - rnd() * amp); x.fillStyle = `rgba(${v},${v},${v},0.35)`; x.fillRect(ox + rnd() * S, oy + rnd() * S, 1 + rnd() * 3, 1 + rnd() * 3); } };
  // 0: piso cerâmico 2×2 (0,5 m) com rejunte e leve variação por peça
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const v = 222 + Math.round(rnd() * 26); x.fillStyle = `rgb(${v},${v},${v - 4})`; x.fillRect(i * 128, j * 128, 128, 128); }
  noise(0, 0, 60, 900); x.fillStyle = '#8a857c'; for (let k = 0; k <= 2; k++) { x.fillRect(k * 128 - 3, 0, 6, S); x.fillRect(0, k * 128 - 3, S, 6); }
  // 1: reboco pintado (manchas suaves)
  x.fillStyle = '#f2f2f2'; x.fillRect(S, 0, S, S); for (let i = 0; i < 60; i++) { const v = 228 + Math.round(rnd() * 22); x.fillStyle = `rgba(${v},${v},${v},0.5)`; x.beginPath(); x.arc(S + rnd() * S, rnd() * S, 8 + rnd() * 30, 0, 7); x.fill(); } noise(S, 0, 40, 1200);
  // 2: madeira (tábuas de 0,25 m com veios)
  for (let k = 0; k < 4; k++) { const v = 200 + Math.round(rnd() * 40); x.fillStyle = `rgb(${v},${Math.round(v * 0.93)},${Math.round(v * 0.85)})`; x.fillRect(0, S + k * 64, S, 64);
    for (let l = 0; l < 9; l++) { x.strokeStyle = `rgba(90,60,30,${0.12 + rnd() * 0.15})`; x.lineWidth = 1 + rnd() * 2; x.beginPath(); const y = S + k * 64 + 4 + rnd() * 56; x.moveTo(0, y); for (let px = 0; px <= S; px += 32) x.lineTo(px, y + Math.sin(px * 0.05 + l) * 3); x.stroke(); }
    x.fillStyle = 'rgba(60,40,20,0.7)'; x.fillRect(0, S + k * 64, S, 3); x.fillRect(((k * 97) % S), S + k * 64, 3, 64); }
  // 3: azulejo 4×4 (0,25 m) brilhante com rejunte claro
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const v = 235 + Math.round(rnd() * 18); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(S + i * 64, S + j * 64, 64, 64); x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(S + i * 64 + 6, S + j * 64 + 6, 20, 6); }
  x.fillStyle = '#a9a59c'; for (let k = 0; k <= 4; k++) { x.fillRect(S + k * 64 - 2, S, 4, S); x.fillRect(S, S + k * 64 - 2, S, 4); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; return t;
}
/** Material de cada caixa do interior (piso, paredes, madeira…), por etiqueta, tipo e cor. */
export function tileFor(kind: string, b: IBox): number {
  const tag = b.tag ?? ''; const r = (b.c >> 16) & 255, g = (b.c >> 8) & 255, bl = b.c & 255; const brown = r > g && g > bl && r - bl > 40;
  if (tag === 'piso') return kind === 'bar' || brown ? TILE.wood : TILE.floor;
  if (tag === 'parede' || tag === 'divisoria') return kind === 'farmacia' || kind === 'mercadinho' ? TILE.tile : TILE.plaster;
  if (tag === 'balcao' || tag === 'mesa' || tag === 'banco' || tag === 'escada' || tag === 'palete' || brown) return TILE.wood;
  return TILE.plaster;
}
export class Interiors {
  readonly group = new THREE.Group(); readonly plans: InteriorPlan[]; readonly light: THREE.PointLight;
  private loaded = new Map<number, Loaded>(); readonly npcs: NpcState[][]; private calm = 0; private npcGeo = new Map<string, THREE.BufferGeometry>(); private plugs: THREE.InstancedMesh; private mat: THREE.MeshStandardMaterial; private emiMat: THREE.MeshStandardMaterial;
  stats = { loads: 0, unloads: 0, triangles: 0, maxLoaded: 0 }; night = 0;
  constructor(list: { kind: InteriorKind; name: string; b: Building }[], private col: CollisionWorld) {
    this.group.name = 'interiores';
    this.plans = list.map((q) => planInterior(q.b, q.kind, q.name));
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, envMapIntensity: 0.2, map: typeof document !== 'undefined' ? interiorAtlas() : null });
    // v0.7.3: textura procedural por caixa (atributo 'tile' escolhe o quadro do atlas; UV em metros, repetido com fract)
    this.mat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute float tile;\nvarying float vTile;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvTile = tile;');
      sh.fragmentShader = 'varying float vTile;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#ifdef USE_MAP
        vec2 tl = vec2(mod(vTile, 2.0), 1.0 - floor(vTile / 2.0)); /* flipY: linha 0 do canvas fica no alto */ vec2 lu = fract(vMapUv);
        diffuseColor *= texture2D(map, (tl + 0.01 + lu * 0.98) * 0.5);
      #endif`);
    };
    this.npcs = this.plans.map((p) => p.npcs.map((d) => ({ def: d, x: d.x, z: d.z, state: 'idle' as const, t: 0, path: [], hidden: false, crouch: 0 })));
    this.emiMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.9, toneMapped: true });
    this.emiMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb;'); };
    this.light = new THREE.PointLight(0xffe2b8, 0, 11, 1.6); this.light.castShadow = false; this.group.add(this.light);
    // colisão permanente: casca, mobília, escada, laje + bloco maciço acima do volume oco
    for (const p of this.plans) {
      for (const b of p.boxes) if (b.col) col.addRect(b.x0, b.z0, b.x1, b.z1, b.y0, b.y1, b.tag ?? 'movel');
      const top = SIDEWALK_H + p.b.floors * FLOOR_H + 0.6, yH = SIDEWALK_H + p.hollow;
      if (top > yH + 0.05) col.addRect(p.rect.x0, p.rect.z0, p.rect.x1, p.rect.z1, yH, top, 'predio');
    }
    // tampões das portas (1 draw call para todos)
    const pg = new THREE.PlaneGeometry(1, 1); pg.translate(0, 0.5, 0);
    this.plugs = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.4, metalness: 0.2 }), Math.max(1, this.plans.length));
    this.plans.forEach((p, i) => this.setPlug(i, true)); this.plugs.count = this.plans.length; this.plugs.frustumCulled = false; this.group.add(this.plugs);
  }
  private setPlug(i: number, on: boolean): void {
    const p = this.plans[i]; const d = p.door; const cx = (d.x0 + d.x1) / 2, cz = (d.z0 + d.z1) / 2; const s = p.b.face;
    const n = s === 'N' ? [0, -1] : s === 'S' ? [0, 1] : s === 'E' ? [1, 0] : [-1, 0]; const yaw = Math.atan2(n[0], n[1]);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(cx - n[0] * 0.12, SIDEWALK_H, cz - n[1] * 0.12), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), on ? new THREE.Vector3(d.w, d.h, 1) : new THREE.Vector3(0, 0, 0));
    this.plugs.setMatrixAt(i, m); this.plugs.instanceMatrix.needsUpdate = true;
  }
  isLoaded(i: number): boolean { return this.loaded.has(i); }
  get loadedCount(): number { return this.loaded.size; }
  /** Interior onde está o ponto (ou -1). */
  at(x: number, z: number, m = 0): number { return this.plans.findIndex((p) => insideOf(p, x, z, m)); }
  update(x: number, y: number, z: number): void {
    this.plans.forEach((p, i) => {
      const d = rectDist(x, z, p.rect); const on = this.loaded.has(i);
      if (!on && d < INTERIOR_LOAD) this.load(i); else if (on && d > INTERIOR_UNLOAD) this.unload(i);
    });
    this.stats.maxLoaded = Math.max(this.stats.maxLoaded, this.loaded.size);
    // luz: interior onde o jogador está (ou o mais perto, já montado, a até 6 m)
    let best = -1, bd = 6;
    for (const i of this.loaded.keys()) { const d = rectDist(x, z, this.plans[i].inner); if (d < bd) { bd = d; best = i; } }
    if (best < 0) { this.light.intensity = 0; return; } // nunca "visible = false": mudaria o nº de luzes e recompilaria os shaders
    const p = this.plans[best]; const up = p.lights.length > 1 && y > SIDEWALK_H + IN_H - 0.5 ? p.lights[1] : p.lights[0];
    this.light.position.set(up.x, up.y, up.z); this.light.intensity = (p.kind === 'deposito' ? 26 : p.kind === 'oficina' ? 18 : p.kind === 'farmacia' ? 8 : 12) * (bd > 0 ? Math.max(0, 1 - bd / 6) : 1);
  }
  private load(i: number): void {
    const p = this.plans[i]; const g = new GeoBuilder(), e = new GeoBuilder();
    const tiles: number[] = [];
    for (const b of p.boxes) { const B = b.emi ? e : g; const n0 = B.vertexCount; B.box(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, b.c, 1, 1, b.f ?? 'NSEWTB'); if (!b.emi) { const t = tileFor(p.kind, b); for (let k = n0; k < g.vertexCount; k++) tiles.push(t); } }
    const geo = g.build()!; geo.setAttribute('tile', new THREE.Float32BufferAttribute(tiles, 1)); const mesh = new THREE.Mesh(geo, this.mat); mesh.matrixAutoUpdate = false; mesh.receiveShadow = true; mesh.castShadow = false;
    const eg = e.build(); const emi = eg ? new THREE.Mesh(eg, this.emiMat) : null; if (emi) emi.matrixAutoUpdate = false;
    this.group.add(mesh); if (emi) this.group.add(emi);
    const npcs = this.npcs[i].map((n) => { const m = new THREE.Mesh(this.npcGeometry(n.def), this.mat); m.castShadow = false; this.group.add(m); return m; });
    this.loaded.set(i, { mesh, emi, npcs }); this.setPlug(i, false); this.syncNpcs(i); this.stats.loads++;
    this.stats.triangles = this.triangles();
  }
  private unload(i: number): void {
    const l = this.loaded.get(i)!; for (const m of l.npcs) this.group.remove(m); for (const n of this.npcs[i]) Object.assign(n, { x: n.def.x, z: n.def.z, state: 'idle', t: 0, path: [], crouch: 0 }); this.group.remove(l.mesh); l.mesh.geometry.dispose(); if (l.emi) { this.group.remove(l.emi); l.emi.geometry.dispose(); }
    this.loaded.delete(i); this.setPlug(i, true); this.stats.unloads++; this.stats.triangles = this.triangles();
  }
  triangles(): number { let t = 0; for (const l of this.loaded.values()) { t += l.mesh.geometry.index!.count / 3; for (const m of l.npcs) t += m.geometry.index!.count / 3; if (l.emi) t += l.emi.geometry.index!.count / 3; } return t; }
  /** Geometria de uma pessoa (pernas, tronco, cabeça) em coordenadas locais, compartilhada por camisa/pose. */
  private npcGeometry(d: INpc): THREE.BufferGeometry {
    const key = d.shirt + ':' + d.seated; let geo = this.npcGeo.get(key);
    if (!geo) { const g = new GeoBuilder(); const h = d.seated ? -0.45 : 0;
      g.box(-0.2, 0, -0.12, 0.2, 0.85 + h, 0.12, 0x2e3440, 1, 1, 'NSEWT'); g.box(-0.24, 0.85 + h, -0.14, 0.24, 1.45 + h, 0.14, d.shirt, 1, 1, 'NSEWT'); g.box(-0.1, 1.47 + h, -0.11, 0.1, 1.72 + h, 0.11, 0xc69a74, 1, 1, 'NSEWT');
      geo = g.build()!; geo.setAttribute('tile', new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count).fill(TILE.plaster), 1)); this.npcGeo.set(key, geo); }
    return geo;
  }
  private syncNpcs(i: number): void {
    const l = this.loaded.get(i); if (!l) return;
    this.npcs[i].forEach((n, k) => { const m = l.npcs[k]; m.visible = !n.hidden && n.state !== 'gone'; m.position.set(n.x, n.def.y, n.z); m.rotation.y = n.def.yaw; m.scale.set(1, 1 - n.crouch * 0.45, 1); });
  }
  /** v0.7.3: tiro/explosão perto: atendentes se abaixam atrás do balcão; clientes fogem pela porta ou se escondem no fundo. */
  alarm(x: number, z: number, r = 30): number {
    let n = 0; this.calm = 0;
    this.plans.forEach((p, i) => {
      if (rectDist(x, z, p.rect) > r) return;
      this.npcs[i].forEach((s, k) => {
        if (s.state !== 'idle') return; n++;
        if (s.def.role === 'clerk' || s.def.seated) { s.state = 'duck'; s.t = 0; return; }
        const flee = ((i * 7 + k * 3 + Math.floor(x * 13)) & 3) !== 0; // ~75% fogem, o resto se esconde
        if (flee) { const o = p.spots.outside, f = p.spots.inside; const nx = o.x - f.x, nz = o.z - f.z, d = Math.hypot(nx, nz) || 1;
          s.state = 'flee'; s.path = [{ x: f.x, z: f.z }, { x: o.x, z: o.z }, { x: o.x + (nx / d) * 9, z: o.z + (nz / d) * 9 }]; }
        else { s.state = 'hide'; s.path = [{ x: p.spots.deep.x, z: p.spots.deep.z }]; }
      });
    });
    return n;
  }
  /** Passo dos NPCs. occupants: atores da ocorrência (a vítima no lugar do atendente esconde o NPC dele). */
  updateNpcs(dt: number, occupants: { x: number; z: number }[]): void {
    this.calm += dt;
    for (const i of this.loaded.keys()) {
      for (const s of this.npcs[i]) {
        s.hidden = occupants.some((a) => Math.hypot(a.x - s.def.x, a.z - s.def.z) < 0.9);
        s.t += dt;
        if (s.state === 'duck') s.crouch = Math.min(1, s.crouch + dt * 4);
        if ((s.state === 'flee' || s.state === 'hide') && s.path.length) {
          const q = s.path[0]; const dx = q.x - s.x, dz = q.z - s.z, d = Math.hypot(dx, dz); const v = s.state === 'flee' ? 3.2 : 2.4;
          if (d < 0.15) { s.path.shift(); if (!s.path.length) { if (s.state === 'flee') s.state = 'gone'; } }
          else { const st = Math.min(d, v * dt); s.x += (dx / d) * st; s.z += (dz / d) * st; }
        }
        if (s.state === 'hide' && !s.path.length) s.crouch = Math.min(1, s.crouch + dt * 4);
        // calmaria longa: quem ficou dentro volta ao normal
        if (this.calm > 40 && (s.state === 'duck' || s.state === 'hide')) Object.assign(s, { state: 'idle', x: s.def.x, z: s.def.z, crouch: 0, path: [] });
      }
      this.syncNpcs(i);
    }
  }
  /** v0.7.3 — navegação multiandar (ligação pela escada): se o agente (bx,by,bz) e o alvo (tx,ty,tz) estão em andares
   *  diferentes do mesmo prédio, devolve o próximo ponto: o pé da escada (via grade do térreo) ou, já na escada/no andar
   *  de cima, um ponto para seguir em linha reta (direct). null = mesmo andar, segue normal. */
  stairLink(bx: number, by: number, bz: number, tx: number, ty: number, tz: number): { x: number; z: number; direct: boolean } | null {
    for (const p of this.plans) {
      const st = p.stair; if (!st) continue;
      const tIn = insideOf(p, tx, tz, 0.2), bIn = insideOf(p, bx, bz, 0.2); if (!tIn && !bIn) continue;
      const up = (y: number, x: number, z: number) => (insideOf(p, x, z, 0.2) && y > st.yF - 1.2 ? 1 : 0);
      const onStair = bx > st.band.x0 && bx < st.band.x1 && bz > st.band.z0 && bz < st.band.z1 && by < st.yF - 0.1;
      const ft = tIn ? up(ty, tx, tz) : 0;
      if (onStair) return ft ? { x: st.top.x, z: st.top.z, direct: true } : { x: st.bottom.x + (st.bottom.x - st.top.x) * 0.15, z: st.bottom.z + (st.bottom.z - st.top.z) * 0.15, direct: true };
      const fb = up(by, bx, bz);
      const inBand = (x: number, z: number) => x > st.band.x0 && x < st.band.x1 && z > st.band.z0 && z < st.band.z1;
      if (fb === ft) { // mesmo andar: no 1º andar, do patamar para o apartamento passa pela porta (e vice-versa)
        if (fb === 1) { if (inBand(bx, bz) !== inBand(tx, tz) && Math.hypot(bx - st.door.x, bz - st.door.z) > 0.5) return { x: st.door.x, z: st.door.z, direct: true }; return { x: tx, z: tz, direct: true }; }
        continue;
      }
      if (ft > fb) { // subir
        if (onStair || Math.hypot(bx - st.bottom.x, bz - st.bottom.z) < 0.6) return { x: st.top.x, z: st.top.z, direct: true };
        return { x: st.bottom.x, z: st.bottom.z, direct: false };
      }
      // descer (do apartamento, primeiro até a porta do patamar)
      if (!inBand(bx, bz) && Math.hypot(bx - st.door.x, bz - st.door.z) > 0.5) return { x: st.door.x, z: st.door.z, direct: true };
      if (onStair || Math.hypot(bx - st.top.x, bz - st.top.z) < 0.6) return { x: st.bottom.x + (st.bottom.x - st.top.x) * 0.15, z: st.bottom.z + (st.bottom.z - st.top.z) * 0.15, direct: true };
      return { x: st.top.x, z: st.top.z, direct: true };
    }
    return null;
  }
  npcDebug(): { kind: string; role: string; state: string; hidden: boolean; x: number; z: number; crouch: number }[][] {
    return this.npcs.map((l, i) => l.map((s) => ({ kind: this.plans[i].kind, role: s.def.role, state: s.state, hidden: s.hidden, x: +s.x.toFixed(2), z: +s.z.toFixed(2), crouch: +s.crouch.toFixed(2) })));
  }
  /** Noite: lâmpadas/telas mais intensas (o dia já é claro por dentro com a PointLight). */
  setNight(level: number): void { this.night = level; this.emiMat.emissiveIntensity = 0.75 + level * 0.6; }
  debug(): { kind: string; name: string; loaded: boolean; door: { x: number; z: number }; inside: { x: number; z: number } }[] {
    return this.plans.map((p, i) => ({ kind: p.kind, name: p.name, loaded: this.loaded.has(i), door: { x: (p.door.x0 + p.door.x1) / 2, z: (p.door.z0 + p.door.z1) / 2 }, inside: { x: p.spots.inside.x, z: p.spots.inside.z } }));
  }
  dispose(): void { for (const i of [...this.loaded.keys()]) this.unload(i); this.plugs.geometry.dispose(); (this.plugs.material as THREE.Material).dispose(); this.mat.map?.dispose(); this.mat.dispose(); this.emiMat.dispose(); for (const g of this.npcGeo.values()) g.dispose(); }
}
