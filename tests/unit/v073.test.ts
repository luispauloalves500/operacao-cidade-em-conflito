import { describe, it, expect } from 'vitest';
import { generateLayout } from '../../src/world/layout';
import { buildRoadNet, route, laneOffset } from '../../src/world/roadnet';
import { Traffic } from '../../src/ai/traffic';

const L = generateLayout(); const net = buildRoadNet(L);

describe('v0.7.3 · avenidas com 2 faixas por sentido', () => {
  it('as duas avenidas são de mão dupla e as ruas locais seguem de mão única', () => {
    expect(net.v.filter((r) => r.two).length).toBe(1); expect(net.h.filter((r) => r.two).length).toBe(1);
    for (const r of [...net.v, ...net.h]) if (r.two) { expect(r.half * 2).toBeGreaterThanOrEqual(12.5); expect(laneOffset(r, 1) + 1).toBeLessThan(r.half); expect(laneOffset(r, 0) - 1).toBeGreaterThan(0); }
  });
  it('trânsito usa as duas faixas e os dois sentidos da avenida, e troca de faixa', () => {
    const tr = new Traffic(net, 26, 5); const viewer = { x: 0, z: 0, fx: 0, fz: -1 };
    const seen = new Set<string>(); let changes = 0;
    for (let i = 0; i < 3000; i++) {
      tr.update(1 / 30, { time: i / 30, obstacles: [], siren: null, viewer, nearDist: 1000 });
      if (i % 30 === 0) for (const a of tr.active) { const r = tr.road(a.axis, a.idx); if (r.two && a.state === 'drive') seen.add(a.dir + ':' + a.lane); }
    }
    for (const a of tr.agents) changes += a.laneChanges;
    expect(seen.size).toBe(4); expect(changes).toBeGreaterThan(0);
  });
  it('GPS da viatura pode usar a avenida nos dois sentidos', () => {
    const av = net.v.find((r) => r.two)!; const [h0, h1] = [net.h[0].c, net.h[net.h.length - 1].c];
    const a = route(net, av.c, h0 + 5, av.c, h1 - 5, true), b = route(net, av.c, h1 - 5, av.c, h0 + 5, true);
    const straight = Math.abs(h1 - h0) - 10; expect(a.length).toBeLessThan(straight + 1); expect(b.length).toBeLessThan(straight + 1);
  });
});
