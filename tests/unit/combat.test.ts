import { describe, it, expect } from 'vitest';
import { WEAPONS, WeaponState, recoilKick } from '../../src/combat/weapons';

const pistol = () => new WeaponState(WEAPONS.find((w) => w.id === 'pt9')!);
const carbine = () => new WeaponState(WEAPONS.find((w) => w.id === 'cr5')!);

describe('Armas fictícias', () => {
  it('nomes fictícios e categorias do GDD', () => { expect(WEAPONS.map((w) => w.category)).toEqual(['pistola', 'carabina', 'submetralhadora', 'menos-letal', 'espingarda']); for (const w of WEAPONS) expect(w.name).toMatch(/^[A-Z]{2}-\d /); });
  it('semiautomática exige soltar o gatilho', () => {
    const w = pistol(); expect(w.trigger(0, true)).toBe('fired'); expect(w.trigger(1000, true)).toBe('idle'); w.trigger(1000, false); expect(w.trigger(1001, true)).toBe('fired');
  });
  it('cadência limita disparos', () => { const w = pistol(); w.trigger(0, true); w.trigger(10, false); expect(w.trigger(20, true)).toBe('blocked'); });
  it('automática dispara segurando, na cadência', () => {
    const w = carbine(); let n = 0; for (let t = 0; t <= 1000; t += 5) if (w.trigger(t, true) === 'fired') n++;
    expect(n).toBeGreaterThanOrEqual(12); expect(n).toBeLessThanOrEqual(13); // 720 rpm = 12/s
  });
  it('carregador vazio → "empty" e recarga repõe da reserva', () => {
    const w = pistol(); let t = 0; for (let i = 0; i < 15; i++) { w.trigger(t, true); w.trigger(t + 1, false); t += 500; }
    expect(w.mag).toBe(0); expect(w.trigger(t, true)).toBe('empty');
    expect(w.startReload(t)).toBe(true); expect(w.phase).toBe('reloading'); expect(w.trigger(t + 100, true)).toBe('blocked');
    w.update(t + w.def.reloadEmptyMs - 1, 0); expect(w.phase).toBe('reloading');
    expect(w.update(t + w.def.reloadEmptyMs + 1, 0)).toBe(true); expect(w.mag).toBe(15); expect(w.reserve).toBe(45);
  });
  it('recarga tática usa tempo menor e não desperdiça munição', () => {
    const w = pistol(); w.trigger(0, true); w.trigger(1, false); expect(w.startReload(10)).toBe(true); w.update(10 + w.def.reloadMs + 1, 0); expect(w.mag).toBe(15); expect(w.reserve).toBe(59);
  });
  it('não recarrega cheio nem sem reserva', () => { const w = pistol(); expect(w.startReload(0)).toBe(false); w.mag = 3; w.reserve = 0; expect(w.startReload(0)).toBe(false); });
  it('progresso da recarga vai de 0 a 1', () => { const w = pistol(); w.mag = 5; w.startReload(0); expect(w.reloadProgress(w.def.reloadMs / 2)).toBeCloseTo(0.5, 1); });
  it('mirar reduz a dispersão; mover aumenta; bloom recupera', () => {
    const w = carbine(); expect(w.spread(1, 0)).toBeLessThan(w.spread(0, 0)); expect(w.spread(0, 1)).toBeGreaterThan(w.spread(0, 0));
    w.trigger(0, true); const b = w.bloom; expect(b).toBeGreaterThan(0); w.update(0, 1); expect(w.bloom).toBeLessThan(b);
  });
  it('recuo legível: sempre sobe, menor mirando', () => { const d = WEAPONS[1]; for (let i = 0; i < 20; i++) { const k = recoilKick(d, i, 0); expect(k.pitch).toBeGreaterThan(0); expect(recoilKick(d, i, 1).pitch).toBeLessThan(k.pitch); } });
  it('trocar de arma cancela a recarga', () => { const w = pistol(); w.mag = 1; w.startReload(0); w.cancelReload(); expect(w.phase).toBe('ready'); expect(w.mag).toBe(1); });
});
