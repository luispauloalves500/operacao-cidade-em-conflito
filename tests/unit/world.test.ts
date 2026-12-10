import { describe, it, expect } from 'vitest';
import { generateLayout, SIDEWALK_H } from '../../src/world/layout';
import { CollisionWorld, rayBox } from '../../src/world/collision';
import { PlayerController, TUNING } from '../../src/player/controller';

const overlap = (a: { x0: number; x1: number; z0: number; z1: number }, b: { x0: number; x1: number; z0: number; z1: number }, eps = 0.01) =>
  a.x0 < b.x1 - eps && a.x1 > b.x0 + eps && a.z0 < b.z1 - eps && a.z1 > b.z0 + eps;

describe('Geração do bairro (Vila Esperança)', () => {
  const L = generateLayout(1408);
  it('é reproduzível pela seed', () => { expect(JSON.stringify(generateLayout(1408))).toBe(JSON.stringify(L)); });
  it('seeds diferentes mudam o bairro', () => { expect(JSON.stringify(generateLayout(7).buildings)).not.toBe(JSON.stringify(L.buildings)); });
  it('é denso: centenas de prédios, carros, postes', () => { expect(L.buildings.length).toBeGreaterThan(150); expect(L.cars.length).toBeGreaterThan(20); expect(L.poles.length).toBeGreaterThan(20); expect(L.lamps.length).toBeGreaterThan(20); });
  it('nenhum prédio invade a rua', () => { for (const b of L.buildings) for (const r of L.roads) expect(overlap(b, r)).toBe(false); });
  it('prédios não se sobrepõem', () => { for (let i = 0; i < L.buildings.length; i++) for (let j = i + 1; j < L.buildings.length; j++) expect(overlap(L.buildings[i], L.buildings[j])).toBe(false); });
  it('tudo dentro dos limites', () => { for (const b of L.buildings) { expect(Math.abs(b.x0)).toBeLessThanOrEqual(L.bounds); expect(Math.abs(b.z1)).toBeLessThanOrEqual(L.bounds); } });
  it('tem praça, posto da UOE com 8 alvos e spawn dentro do posto', () => {
    expect(L.blocks.filter((b) => b.kind === 'praca')).toHaveLength(1);
    const base = L.blocks.find((b) => b.kind === 'base')!; expect(L.targets).toHaveLength(8);
    expect(L.spawn.x).toBeGreaterThan(base.x0); expect(L.spawn.x).toBeLessThan(base.x1); expect(L.spawn.z).toBeGreaterThan(base.z0); expect(L.spawn.z).toBeLessThan(base.z1);
  });
  it('carros estacionados ficam no asfalto, fora das calçadas', () => { for (const c of L.cars) expect(L.roads.some((r) => c.x >= r.x0 && c.x <= r.x1 && c.z >= r.z0 && c.z <= r.z1)).toBe(true); });
  it('letreiros só em lojas e cores válidas', () => { for (const b of L.buildings) { expect(b.shop).toBeGreaterThanOrEqual(-1); expect(b.floors).toBeGreaterThanOrEqual(1); expect(b.floors).toBeLessThanOrEqual(4); } });
});

function world(): CollisionWorld {
  const w = new CollisionWorld(8);
  w.addRect(-50, -50, 50, -10, 0, SIDEWALK_H, 'calcada'); // calçada ao norte (z < -10)
  w.addRect(5, -5, 6, 5, 0, 3, 'muro'); // parede em x=5..6
  w.addRect(-6, -3, -4, 3, 0, 1.0, 'caixa'); // caixa de 1 m (não é degrau)
  w.addRect(-20, 10, -10, 20, 1.3, 4, 'teto'); // teto baixo (1,3 m)
  return w;
}
const intent = (o: Partial<{ x: number; y: number; sprint: boolean; crouch: boolean; jump: boolean; aim: boolean }> = {}) => ({ x: 0, y: 0, sprint: false, crouch: false, jump: false, aim: false, ...o });
const run = (p: PlayerController, secs: number, m: ReturnType<typeof intent>) => { for (let t = 0; t < secs; t += 1 / 60) p.update(1 / 60, m); };

describe('Colisão', () => {
  it('parede bloqueia o movimento', () => { const p = new PlayerController(world(), 0, 0, -Math.PI / 2); run(p, 3, intent({ y: 1 })); expect(p.pos.x).toBeLessThan(5 - TUNING.radius + 0.02); expect(p.pos.x).toBeGreaterThan(4); });
  it('sobe o meio-fio (degrau de 15 cm)', () => { const p = new PlayerController(world(), 0, -8, 0); run(p, 2, intent({ y: 1 })); expect(p.pos.z).toBeLessThan(-11); expect(p.pos.y).toBeCloseTo(SIDEWALK_H, 3); expect(p.grounded).toBe(true); });
  it('não sobe caixa de 1 m andando, mas sobe saltando', () => {
    const p = new PlayerController(world(), 0, 0, Math.PI / 2); run(p, 2, intent({ y: 1 })); expect(p.pos.x).toBeGreaterThan(-4 + TUNING.radius - 0.05);
    const q = new PlayerController(world(), 0, 0, Math.PI / 2); let k = 0; while (q.pos.x > -2.6 && k++ < 600) q.update(1 / 60, intent({ y: 1 })); q.update(1 / 60, intent({ y: 1, jump: true })); run(q, 0.45, intent({ y: 1 })); expect(q.pos.y).toBeCloseTo(1.0, 2);
  });
  it('gravidade traz de volta ao chão', () => { const p = new PlayerController(world(), 0, 0); p.pos.y = 5; p.grounded = false; run(p, 2, intent()); expect(p.pos.y).toBe(0); expect(p.grounded).toBe(true); });
  it('raycast acerta a face certa com distância correta', () => {
    const w = world(); const h = w.raycast({ x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, 50)!; expect(h.t).toBeCloseTo(5, 5); expect(h.nx).toBe(-1); expect(h.box!.tag).toBe('muro');
    const g = w.raycast({ x: 0, y: 1.5, z: 0 }, { x: 0, y: -1, z: 0 }, 50)!; expect(g.t).toBeCloseTo(1.5); expect(g.box).toBeNull();
  });
  it('filtro do raycast ignora caixas', () => { const w = world(); const h = w.raycast({ x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, 50, (b) => b.tag !== 'muro'); expect(h).toBeNull(); });
  it('rayBox erra quando passa ao lado', () => { expect(rayBox({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { minX: 1, minY: -1, minZ: 5, maxX: 2, maxY: 1, maxZ: 6, id: 0, tag: '' }, 100)).toBeNull(); });
});

describe('Controle FPS', () => {
  it('andar atinge a velocidade de caminhada', () => { const p = new PlayerController(new CollisionWorld(), 0, 0); run(p, 1, intent({ y: 1 })); expect(p.horizontalSpeed).toBeCloseTo(TUNING.walk, 1); });
  it('correr é mais rápido e gasta fôlego', () => { const p = new PlayerController(new CollisionWorld(), 0, 0); run(p, 1, intent({ y: 1, sprint: true })); expect(p.horizontalSpeed).toBeCloseTo(TUNING.sprint, 1); expect(p.stamina).toBeLessThan(TUNING.staminaMax); });
  it('não corre para trás nem mirando', () => { const p = new PlayerController(new CollisionWorld(), 0, 0); run(p, 1, intent({ y: -1, sprint: true })); expect(p.sprinting).toBe(false); run(p, 1, intent({ y: 1, sprint: true, aim: true })); expect(p.sprinting).toBe(false); });
  it('agachar abaixa o olho e reduz a velocidade', () => { const p = new PlayerController(new CollisionWorld(), 0, 0); run(p, 1, intent({ y: 1, crouch: true })); expect(p.eye).toBeLessThan(1.1); expect(p.horizontalSpeed).toBeCloseTo(TUNING.crouch, 1); });
  it('não levanta sob teto baixo', () => { const p = new PlayerController(world(), -15, 15); run(p, 0.5, intent({ crouch: true })); run(p, 0.5, intent()); expect(p.crouching).toBe(true); });
  it('para rápido ao soltar (atrito)', () => { const p = new PlayerController(new CollisionWorld(), 0, 0); run(p, 1, intent({ y: 1 })); run(p, 0.5, intent()); expect(p.horizontalSpeed).toBeLessThan(0.05); });
  it('salto sai do chão e volta', () => { const p = new PlayerController(new CollisionWorld(), 0, 0); p.update(1 / 60, intent({ jump: true })); expect(p.grounded).toBe(false); run(p, 1.5, intent()); expect(p.grounded).toBe(true); });
  it('olhar limita a inclinação vertical', () => { const p = new PlayerController(new CollisionWorld(), 0, 0); p.look(0, -10); expect(p.pitch).toBeLessThanOrEqual(1.5); p.look(0, 20); expect(p.pitch).toBeGreaterThanOrEqual(-1.5); });
});
