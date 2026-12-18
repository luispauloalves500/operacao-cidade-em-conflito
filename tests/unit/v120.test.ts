import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { avoidTraffic, signalCaution, roadRoute, ReinforcementCar, type RoadSeg } from '../../src/game/reinforce';
import { Traffic, lightFor } from '../../src/ai/traffic';
import { ReplayBuffer, REPLAY, type ReplayFrame } from '../../src/game/replay';
import { adaptiveStatus, applyAdaptive, GRADE_SCORE, ADAPTIVE } from '../../src/game/adaptiveDifficulty';
import { DEFAULT_SETTINGS, sanitize } from '../../src/core/settings';
import { CollisionWorld } from '../../src/world/collision';
import { intensityParams } from '../../src/combat/gunplay';
import type { RoadNet } from '../../src/world/roadnet';
import { VERSION } from '../../src/ui/menu';
import hudSrc from '../../src/ui/hud.ts?raw';
import menuSrc from '../../src/ui/menu.ts?raw';
import pkgRaw from '../../package.json?raw';

const mkRoad = (c: number, axis: 'v' | 'h') => ({ c, axis, half: 5, lo: -60, hi: 60 });
const MINI_NET = { bounds: 60, v: [-30, 0, 30].map((c) => mkRoad(c, 'v')), h: [-30, 0, 30].map((c) => mkRoad(c, 'h')) } as unknown as RoadNet;

const MINI_SEGS: RoadSeg[] = [
  { axis: 'v', c: 0, lo: -60, hi: 60 },
  { axis: 'v', c: 30, lo: -60, hi: 60 },
  { axis: 'h', c: 0, lo: -60, hi: 60 },
  { axis: 'h', c: 30, lo: -60, hi: 60 },
];

describe('v1.2.0 · desvio de trânsito, reação a sirenes e semáforos nas viaturas de reforço', () => {
  it('avoidTraffic retorna offset lateral limpo ao encontrar carro civil à frente', () => {
    const clear = avoidTraffic({ x: 0, z: 0 }, { x: 0, z: 1 }, []);
    expect(clear.avoiding).toBe(false); expect(clear.latTarget).toBe(0);
    const ahead = avoidTraffic({ x: 0, z: 0 }, { x: 0, z: 1 }, [{ x: 0.2, z: 8 }]);
    expect(ahead.avoiding).toBe(true);
    expect(Math.abs(ahead.latTarget)).toBeGreaterThanOrEqual(1.8);
    expect(ahead.speedMul).toBeLessThan(1);
  });

  it('avoidTraffic freia com segurança quando ambos os lados estão bloqueados', () => {
    const blocked = avoidTraffic({ x: 0, z: 0 }, { x: 0, z: 1 }, [
      { x: 0, z: 7 }, { x: 2.0, z: 8 }, { x: -2.0, z: 8 },
    ]);
    expect(blocked.avoiding).toBe(true);
    expect(blocked.speedMul).toBeLessThanOrEqual(0.5);
  });

  it('signalCaution reduz velocidade no sinal vermelho em cruzamento à frente e libera no verde', () => {
    let tRed = 0, tGreen = 0;
    for (let t = 0; t < 20; t += 0.5) {
      const l = lightFor('v', t);
      if (l === 'red') tRed = t;
      if (l === 'green') tGreen = t;
    }
    const rRed = signalCaution({ x: 0, z: -12 }, { x: 0, z: 1 }, MINI_SEGS, tRed);
    const rGreen = signalCaution({ x: 0, z: -12 }, { x: 0, z: 1 }, MINI_SEGS, tGreen);
    expect(rRed.checked).toBe(true); expect(rRed.caution).toBe(true); expect(rRed.light).toBe('red'); expect(rRed.speedCap).toBeLessThan(7);
    expect(rGreen.checked).toBe(true); expect(rGreen.caution).toBe(false); expect(rGreen.light).toBe('green');
  });

  it('carros civis cedem passagem (yields) quando sirene de reforço se aproxima', () => {
    const traffic = new Traffic(MINI_NET, 10, 42);
    const c0 = traffic.agents[0]!;
    traffic.update(0.2, {
      time: 1, obstacles: [], siren: null,
      sirens: [{ x: c0.x, z: c0.z, fx: 0, fz: 1 }],
      viewer: { x: 0, z: 0, fx: 0, fz: 1 }, nearDist: 80,
    });
    expect(traffic.yields).toBeGreaterThan(0);
  });

  it('ReinforcementCar registra telemetria de desvios e checagens de semáforo', () => {
    const route = roadRoute(MINI_SEGS, 0, 28, 0, 35);
    expect(route).not.toBeNull();
    const world = new CollisionWorld();
    const mat = new THREE.MeshBasicMaterial();
    const car = new ReinforcementCar(route!.pts, 'sedan', mat, world, 0, 'ally');
    const a = route!.pts[0]!; const b = route!.pts[1]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
    const obs = { x: a[0] + (dx / len) * 9, z: a[1] + (dz / len) * 9 };
    for (let i = 0; i < 60; i++) car.update(0.1, { cars: [obs], segs: MINI_SEGS, time: i * 0.5 });
    expect(car.telemetry.avoidances).toBeGreaterThan(0);
    expect(car.telemetry.maxLatOffset).toBeGreaterThan(0.5);
    expect(car.telemetry.signalChecks).toBeGreaterThan(0);
    car.dispose(new THREE.Scene());
  });
});

describe('v1.2.0 · replay tático de ocorrência (ring buffer, interpolação e eventos)', () => {
  const mkFrame = (t: number, x: number, yaw = 0): ReplayFrame => ({
    t,
    actors: [{ id: 1, kind: 'suspect', x: x + 5, y: 0, z: 2, yaw, pose: 'aim', active: true, look: { skin: 0xcaa, shirt: 0x333, pants: 0x222, hair: 0x111, height: 1.75 } }],
    cars: [{ kind: 'viatura', x, y: 0, z: -4, yaw }],
  });

  it('interpola posição e ângulo suavemente entre quadros gravados', () => {
    const buf = new ReplayBuffer(10);
    buf.push(mkFrame(0, 0, 0));
    buf.push(mkFrame(1, 10, 1));
    const mid = buf.sample(0.5)!;
    expect(mid.actors[0]!.x).toBeCloseTo(10, 2);
    expect(mid.actors[0]!.yaw).toBeCloseTo(0.5, 2);
    expect(mid.cars[0]!.x).toBeCloseTo(5, 2);
    expect(mid.cars[0]!.yaw).toBeCloseTo(0.5, 2);
  });

  it('respeita capacidade do ring buffer e descarta eventos expirados', () => {
    const buf = new ReplayBuffer(5);
    for (let i = 0; i < 8; i++) {
      buf.push(mkFrame(i * 0.5, i));
      if (i === 0) buf.addEvent({ t: 0, kind: 'shot', label: 'Antigo' });
      if (i === 6) buf.addEvent({ t: 3.0, kind: 'kill', label: 'Recente' });
    }
    expect(buf.frames.length).toBe(5);
    expect(buf.startT).toBeCloseTo(1.5, 3);
    expect(buf.endT).toBeCloseTo(3.5, 3);
    expect(buf.events.some((e) => e.label === 'Antigo')).toBe(false);
    expect(buf.events.some((e) => e.label === 'Recente')).toBe(true);
    expect(REPLAY.speeds).toEqual([0.5, 1, 2]);
  });
});

describe('v1.2.0 · dificuldade adaptativa pela nota média da carreira', () => {
  it('sobe o multiplicador com notas S/A e alivia com notas C/D dentro dos limites', () => {
    const high = adaptiveStatus(['S', 'S', 'A', 'S', 'S'].map((grade) => ({ grade })), true);
    const low = adaptiveStatus(['D', 'D', 'C', 'D', 'D'].map((grade) => ({ grade })), true);
    const off = adaptiveStatus(['S', 'S', 'S'].map((grade) => ({ grade })), false);
    expect(high.mul).toBeGreaterThan(1.1);
    expect(high.mul).toBeLessThanOrEqual(ADAPTIVE.maxMul);
    expect(high.tier).toBe('Pressão Alta');
    expect(low.mul).toBeLessThan(0.92);
    expect(low.mul).toBeGreaterThanOrEqual(ADAPTIVE.minMul);
    expect(low.tier).toBe('Assistida');
    expect(off.mul).toBe(1); expect(off.tier).toBe('Desligada');
    expect(GRADE_SCORE.S).toBe(100);
  });

  it('usa apenas as últimas 5 notas (janela deslizante) e aplica em parâmetros de IA', () => {
    const st = adaptiveStatus(['D', 'D', 'D', 'S', 'S', 'S', 'S', 'S'].map((grade) => ({ grade })), true);
    expect(st.samples).toBe(5); expect(st.avg).toBe(100); expect(st.mul).toBe(ADAPTIVE.maxMul);
    const base = intensityParams("acao");
    const scaled = applyAdaptive(base, st.mul);
    expect(scaled.aggr).toBeGreaterThan(1.1);
    expect(scaled.fireRate).toBeGreaterThan(1.1);
    expect(scaled.accuracy).toBeGreaterThan(1.05);
  });

  it('persiste adaptiveDifficulty nas configurações sem quebrar migração', () => {
    expect(DEFAULT_SETTINGS.adaptiveDifficulty).toBe(true);
    expect(sanitize({ adaptiveDifficulty: false }).adaptiveDifficulty).toBe(false);
    expect(sanitize({}).adaptiveDifficulty).toBe(true);
  });

  it('versão v1.2.0 no menu, HUD, créditos e package.json', () => {
    expect(VERSION).toMatch(/^v1\.\d+\.\d+$/);
    expect(hudSrc).toMatch(/OBJETIVO · v1\.\d+\.\d+/);
    expect(menuSrc).toMatch(/versão 1\.\d+\.\d+/);
    expect(JSON.parse(pkgRaw).version).toMatch(/^1\.\d+\.\d+$/);
  });
});
