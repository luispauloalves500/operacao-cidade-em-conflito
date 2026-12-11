import { describe, it, expect } from 'vitest';
import { Rng } from '../../src/util/rng';
import { sanitize, loadSettings, saveSettings, suggestPreset, DEFAULT_SETTINGS, PRESETS, PRESET_ORDER } from '../../src/core/settings';
import { FrameStats } from '../../src/perf/stats';
import { EventBus } from '../../src/core/events';
import { radialDeadzone } from '../../src/core/input';
import { MenuNav } from '../../src/ui/menuNav';

describe('Rng', () => {
  it('é determinístico por seed', () => { const a = new Rng(5), b = new Rng(5); for (let i = 0; i < 50; i++) expect(a.next()).toBe(b.next()); });
  it('seeds diferentes geram sequências diferentes', () => { expect(new Rng(1).next()).not.toBe(new Rng(2).next()); });
  it('range/int respeitam limites', () => { const r = new Rng(9); for (let i = 0; i < 500; i++) { const v = r.range(2, 3); expect(v).toBeGreaterThanOrEqual(2); expect(v).toBeLessThan(3); const k = r.int(1, 4); expect(k).toBeGreaterThanOrEqual(1); expect(k).toBeLessThanOrEqual(4); } });
});

describe('Configurações', () => {
  it('limita FOV a 75–105 (GDD §04)', () => { expect(sanitize({ fov: 200 }).fov).toBe(105); expect(sanitize({ fov: 10 }).fov).toBe(75); });
  it('ignora perfil inválido e tipos errados', () => { const s = sanitize({ preset: 'xyz', invertY: 'sim', volume: 7 }); expect(s.preset).toBe(DEFAULT_SETTINGS.preset); expect(s.invertY).toBe(false); expect(s.volume).toBe(1); });
  it('salva e carrega (ida e volta)', () => {
    const mem = new Map<string, string>(); const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveSettings({ ...DEFAULT_SETTINGS, preset: 'alto', fov: 95, invertY: true }, st);
    const l = loadSettings(st); expect(l.preset).toBe('alto'); expect(l.fov).toBe(95); expect(l.invertY).toBe(true); expect(l.schemaVersion).toBe(1);
  });
  it('JSON corrompido volta ao padrão', () => { expect(loadSettings({ getItem: () => '{oops' })).toEqual(DEFAULT_SETTINGS); });
  it('perfis ficam mais pesados em ordem', () => {
    for (let i = 1; i < PRESET_ORDER.length; i++) { const a = PRESETS[PRESET_ORDER[i - 1]], b = PRESETS[PRESET_ORDER[i]]; expect(b.viewDistance).toBeGreaterThan(a.viewDistance); expect(b.detailDistance).toBeGreaterThanOrEqual(a.detailDistance); expect(b.shadows).toBeGreaterThanOrEqual(a.shadows); expect(b.traffic).toBeGreaterThan(a.traffic); expect(b.peds).toBeGreaterThan(a.peds); expect(b.simNear).toBeGreaterThan(a.simNear); }
  });
  it('sugestão de perfil conservadora', () => { expect(suggestPreset(2, false)).toBe('baixo'); expect(suggestPreset(8, true)).toBe('baixo'); expect(suggestPreset(4, false)).toBe('medio'); expect(suggestPreset(12, false)).toBe('alto'); });
});

describe('FrameStats', () => {
  it('mediana e p95', () => { const f = new FrameStats(100); for (let i = 1; i <= 100; i++) f.push(i); expect(f.median()).toBe(50); expect(f.p95()).toBe(95); expect(f.mean()).toBeCloseTo(50.5); });
  it('anel descarta amostras antigas', () => { const f = new FrameStats(10); for (let i = 0; i < 10; i++) f.push(1000); for (let i = 0; i < 10; i++) f.push(5); expect(f.p95()).toBe(5); expect(f.count).toBe(10); });
  it('vazio retorna 0', () => { expect(new FrameStats().median()).toBe(0); });
});

describe('EventBus', () => {
  it('emite e cancela inscrição', () => { const b = new EventBus(); let n = 0; const off = b.on('reload', () => n++); b.emit('reload', { weapon: 'x' }); off(); b.emit('reload', { weapon: 'x' }); expect(n).toBe(1); });
});

describe('Zona morta radial', () => {
  it('zera dentro da zona', () => { expect(radialDeadzone(0.1, 0.05, 0.15)).toEqual([0, 0]); });
  it('reescala sem degrau e satura em 1', () => {
    const [x] = radialDeadzone(0.16, 0, 0.15); expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(0.05);
    const [a, b] = radialDeadzone(1, 1, 0.15); expect(Math.hypot(a, b)).toBeCloseTo(1, 5);
  });
});

describe('MenuNav (teclado/gamepad)', () => {
  const mk = (pressed: string[]) => ({ pressed: (a: string) => pressed.includes(a) });
  it('pula itens desabilitados e dá a volta', () => {
    const n = new MenuNav(); n.set([{ id: 'a' }, { id: 'b', disabled: true }, { id: 'c' }]);
    expect(n.current!.id).toBe('a'); n.handle(mk(['menuDown'])); expect(n.current!.id).toBe('c'); n.handle(mk(['menuDown'])); expect(n.current!.id).toBe('a');
    n.handle(mk(['menuUp'])); expect(n.current!.id).toBe('c');
  });
  it('esquerda/direita/confirmar/voltar', () => {
    let v = 0, ok = 0, back = 0; const n = new MenuNav();
    n.set([{ id: 'x', left: () => v--, right: () => v++, confirm: () => ok++ }], () => back++);
    n.handle(mk(['menuRight'])); n.handle(mk(['menuRight'])); n.handle(mk(['menuLeft'])); n.handle(mk(['confirm'])); n.handle(mk(['cancel']));
    expect([v, ok, back]).toEqual([1, 1, 1]);
  });
  it('primeiro item desabilitado: foco vai para o próximo', () => { const n = new MenuNav(); n.set([{ id: 'a', disabled: true }, { id: 'b' }]); expect(n.current!.id).toBe('b'); });
});
