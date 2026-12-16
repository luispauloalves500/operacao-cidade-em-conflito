import { describe, it, expect } from 'vitest';
import { generateLayout } from '../../src/world/layout';
import { buildRoadNet, buildRoadNetFrom } from '../../src/world/roadnet';
import { Traffic } from '../../src/ai/traffic';
import { generateExpansion, generatePorto, PORTO_PROM } from '../../src/world/sectorGen';
import { hyst, LodManager } from '../../src/world/lod';
import * as THREE from 'three';

function setup(seed = 1408) {
  const L = generateLayout(seed); const core = new Traffic(buildRoadNet(L), 14, 7);
  const ex = generateExpansion(L), zc = (ex.z0 + ex.z1) / 2;
  const inet = buildRoadNetFrom(ex.roads.map((r) => ({ ...r, z0: r.z0 - zc, z1: r.z1 - zc })), ex.B); inet.ext = { x0: -ex.B, x1: ex.B, z0: ex.z0 - zc, z1: ex.z1 - zc };
  const ind = new Traffic(inet, 10, 8, zc);
  const po = generatePorto(L), pr = po.rect!; const pn = buildRoadNetFrom(po.roads, po.B); pn.ext = { x0: pr.x0, x1: pr.x1 - PORTO_PROM, z0: pr.z0, z1: pr.z1 };
  const port = new Traffic(pn, 10, 9);
  core.links = [ind, port]; ind.links = [core]; port.links = [core];
  return { L, core, ind, port, ex, po };
}

describe('v0.7.4 · trânsito atravessa as emendas', () => {
  it('avenidas do bairro continuam no Setor Industrial e ruas leste–oeste na Orla', () => {
    const { core } = setup(); let south = 0, east = 0;
    for (const a of core.agents) {
      for (const [axis, list] of [['v', core.net.v], ['h', core.net.h]] as const) for (let i = 0; i < list.length; i++) for (const dir of [1, -1] as const) {
        Object.assign(a, { axis, idx: i, dir }); const l = core.exitLink(a); if (l && dir === 1) { if (axis === 'v') south++; else east++; }
      }
      break;
    }
    expect(south).toBeGreaterThanOrEqual(1); expect(east).toBeGreaterThanOrEqual(1);
  });
  it('carros passam de um trânsito para o outro e continuam nas ruas', () => {
    const { core, ind, port } = setup(); const viewer = { x: 0, z: -60, fx: 0, fz: -1 };
    const ctx = (t: number) => ({ time: t, obstacles: [], siren: null, viewer, nearDist: 400 });
    for (let k = 0; k < 30 * 240; k++) { const t = k / 30; core.update(1 / 30, ctx(t)); ind.update(1 / 30, ctx(t)); port.update(1 / 30, ctx(t)); }
    expect(core.handoffs).toBeGreaterThan(2);
    expect(ind.handoffs + port.handoffs).toBeGreaterThan(2);
    for (const T of [core, ind, port]) for (const a of T.active) { const r = T.road(a.axis, a.idx); const off = a.axis === 'v' ? Math.abs(a.x - r.c) : Math.abs(a.z - (r.c + T.oz)); expect(off).toBeLessThan(r.half + 1.5); }
  });
});

describe('v0.7.4 · LOD unificado', () => {
  it('histerese: não troca de nível na borda', () => {
    const d = [75, 113, 170];
    expect(hyst(50, d, 0, 6)).toBe(0); expect(hyst(78, d, 0, 6)).toBe(0); expect(hyst(82, d, 0, 6)).toBe(1);
    expect(hyst(72, d, 1, 6)).toBe(1); expect(hyst(68, d, 1, 6)).toBe(0); expect(hyst(200, d, 2, 6)).toBe(-1); expect(hyst(172, d, -1, 6)).toBe(-1); expect(hyst(160, d, -1, 6)).toBe(2);
  });
  it('orçamento de trocas por quadro, mais próximas primeiro', () => {
    const M = new LodManager(); M.budget = 2; const applied: string[] = [];
    for (let i = 0; i < 6; i++) M.add({ id: 's' + i, kind: 'setor', center: new THREE.Vector3(i * 40, 0, 0), radius: 5, dist: [30, 60, 90], apply: (l) => applied.push(i + ':' + l) }, 0);
    applied.length = 0; M.update(new THREE.Vector3(0, 0, 0));
    expect(M.swapsLast).toBe(2); expect(M.deferred).toBeGreaterThan(0); expect(applied[0].startsWith('1:') || applied[0].startsWith('2:')).toBe(true);
    for (let k = 0; k < 5; k++) M.update(new THREE.Vector3(0, 0, 0));
    expect(M.deferred).toBe(0); expect(M.items.map((i) => i.level)).toEqual([0, 0, 2, -1, -1, -1]);
  });
});

import { carTypeFor, carModel, CAR_TYPES, farCarGeo } from '../../src/vehicles/carModels';
import { personGeo, civilianLook, OUTFIT, LOOK } from '../../src/ai/pedView';

describe('v0.7.4 · carros e pessoas novos', () => {
  it('todas as 6 carrocerias aparecem e cada modelo tem rodas, vidro e luzes', () => {
    const seen = new Set(Array.from({ length: 200 }, (_, i) => carTypeFor(i))); expect(seen.size).toBe(6);
    for (const t of CAR_TYPES) { const g = carModel(t); const k = new Set(Array.from(g.attributes.aKind.array as Float32Array)); for (const need of [0, 1, 2, 3, 4, 5, 6, 7]) expect(k.has(need)).toBe(true); const tri = g.attributes.position.count / 3; expect(tri).toBeLessThan(2200); }
    expect(farCarGeo().attributes.position.count / 3).toBeLessThan(60);
  });
  it('pessoa: modelo articulado com peças opcionais; UOE ≠ PM; civis variados e determinísticos', () => {
    const g = personGeo(); const info = g.attributes.aInfo.array as Float32Array; const parts = new Set<number>(), opts = new Set<number>();
    for (let i = 0; i < info.length; i += 4) { parts.add(info[i]); opts.add(Math.abs(info[i + 3])); }
    expect([...parts].sort()).toEqual([0, 1, 2, 3, 4]); expect(opts.size).toBeGreaterThanOrEqual(12); expect(g.attributes.position.count / 3).toBeLessThan(2400);
    expect(OUTFIT.uoe.look).not.toBe(OUTFIT.pm.look); expect((OUTFIT.uoe.look >> LOOK.helmet) & 1).toBe(1); expect((OUTFIT.pm.look >> LOOK.cap) & 1).toBe(1);
    const looks = new Set(Array.from({ length: 60 }, (_, i) => civilianLook(i).look)); expect(looks.size).toBeGreaterThan(12);
    expect(civilianLook(7)).toEqual(civilianLook(7));
  });
});
