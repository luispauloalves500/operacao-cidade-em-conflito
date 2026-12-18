import { describe, it, expect } from 'vitest';
import { CarExplosionManager, blastDamageAt, stateForHp, CAR_MAX_HP, CAR_BURN_SECS } from '../../src/vehicles/carExplosion';
import { civilianLook } from '../../src/ai/pedView';
import { SHIRT, PANTS } from '../../src/ai/peds';
import { VERSION } from '../../src/ui/menu';

import hudSrc from '../../src/ui/hud.ts?raw';
import menuSrc from '../../src/ui/menu.ts?raw';
import pkgRaw from '../../package.json?raw';

describe('v1.3.0 · explosão de carros, animações, pedestres, HUD e versão', () => {
  it('progressão de dano de veículo: intact -> smoking -> burning -> exploded', () => {
    const m = new CarExplosionManager();
    const info = { kind: 'traffic' as const, x: 10, y: 0, z: 20, yaw: 0 };

    // Dano leve mantém intacto (>60% HP)
    const r1 = m.damage('t:0:1', info, 25);
    expect(r1.state).toBe('intact');
    expect(r1.hp).toBe(CAR_MAX_HP - 25);

    // Atinge <=60% -> smoking
    const r2 = m.damage('t:0:1', info, 20);
    expect(r2.state).toBe('smoking');
    expect(r2.justSmoked).toBe(true);
    expect(r2.justIgnited).toBe(false);

    // Atinge <=25% -> burning
    const r3 = m.damage('t:0:1', info, 35);
    expect(r3.state).toBe('burning');
    expect(r3.justIgnited).toBe(true);
    expect(m.activeBurningCount).toBe(1);

    // Aviso de proximidade detecta carro em chamas
    const warn = m.nearestBurning(14, 20, 13);
    expect(warn).not.toBeNull();
    expect(warn!.dist).toBeCloseTo(4, 2);
    expect(warn!.timeLeft).toBeGreaterThan(0);

    // Avança o tempo de queima até explodir
    let exploded = 0;
    let fireEmitters = 0;
    for (let i = 0; i < 40; i++) {
      const res = m.update(0.1);
      exploded += res.explosions.length;
      fireEmitters += res.emitters.filter((e) => e.state === 'burning').length;
    }
    expect(exploded).toBe(1);
    expect(fireEmitters).toBeGreaterThan(5);
    expect(m.getState('t:0:1')).toBe('exploded');
    expect(m.activeBurningCount).toBe(0);
    expect(m.wreckCount).toBe(1);
    expect(m.stats.exploded).toBe(1);
  });

  it('tiros extras em carro em chamas aceleram a explosão e reação em cadeia conta estatística', () => {
    const m = new CarExplosionManager();
    const info = { kind: 'traffic' as const, x: 0, z: 0 };
    m.damage('t:0:2', info, 80); // burning
    const before = m.entries.get('t:0:2')!.burnTimer;
    expect(before).toBeCloseTo(CAR_BURN_SECS, 2);
    m.damage('t:0:2', info, 30);
    expect(m.entries.get('t:0:2')!.burnTimer).toBeLessThan(before);

    // Reação em cadeia
    const chain = m.damage('t:0:3', { kind: 'traffic', x: 5, z: 0 }, 85, true);
    expect(chain.state).toBe('burning');
    expect(m.stats.chainExplosions).toBe(1);
    expect(m.entries.get('t:0:3')!.burnTimer).toBeLessThan(1.0);
  });

  it('blastDamageAt reduz suavemente com a distância e zera fora do raio', () => {
    const d0 = blastDamageAt(0, 0, 0, 0, 100, 10);
    const d5 = blastDamageAt(0, 0, 5, 0, 100, 10);
    const d11 = blastDamageAt(0, 0, 11, 0, 100, 10);
    expect(d0).toBeCloseTo(100, 1);
    expect(d5).toBeGreaterThan(20);
    expect(d5).toBeLessThan(60);
    expect(d11).toBe(0);
    expect(stateForHp(100)).toBe('intact');
    expect(stateForHp(60)).toBe('smoking');
    expect(stateForHp(25)).toBe('burning');
  });

  it('pedestres têm paletas ampliadas e variedade visual determinística', () => {
    expect(SHIRT.length).toBeGreaterThanOrEqual(16);
    expect(PANTS.length).toBeGreaterThanOrEqual(10);
    const looks = new Set<number>();
    const gears = new Set<number>();
    for (let id = 0; id < 60; id++) {
      const c = civilianLook(id);
      looks.add(c.look);
      gears.add(c.gear);
    }
    expect(looks.size).toBeGreaterThan(10);
    expect(gears.size).toBeGreaterThan(6);
  });

  it('versão v1.3.0 no menu, HUD, créditos e package.json + hitmarker de veículo', () => {
    expect(VERSION).toBe('v1.3.0');
    expect(hudSrc).toContain('OBJETIVO · v1.3.0');
    expect(hudSrc).toContain('setCarWarning');
    expect(hudSrc).toContain("'vehicle'");
    expect(menuSrc).toMatch(/versão 1\.3\.0/);
    expect(JSON.parse(pkgRaw).version).toBe('1.3.0');
  });
});
