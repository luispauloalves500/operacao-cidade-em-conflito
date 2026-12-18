import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { spatialSiren, SIREN_SOUND } from '../../src/audio/sirenSpatial';
import { backupLightbar } from '../../src/game/reinforce';
import { canCallBackup, selectBackupTarget, BACKUP } from '../../src/game/backup';
import { makeActor } from '../../src/ai/tactical';
import { makeSuspect } from '../../src/ai/suspects';
import { chooseFleeExit, FleeCar } from '../../src/ai/fleeCar';
import type { RoadNet } from '../../src/world/roadnet';
import { Rng } from '../../src/util/rng';
import { buildCarbine, buildPistol, type Mats } from '../../src/combat/gunmodels';
import { magHand } from '../../src/combat/m12anim';
import { clampPhotoPose, stepPhotoPose, PHOTO } from '../../src/game/photoMode';
import { VERSION } from '../../src/ui/menu';
import hudSrc from '../../src/ui/hud.ts?raw';
import menuSrc from '../../src/ui/menu.ts?raw';
import pkgRaw from '../../package.json?raw';

const road = (c: number, axis: 'v' | 'h', lo: number, hi: number) => ({ c, half: 4, dir: 1, two: true, road: axis === 'v' ? { x0: c - 4, x1: c + 4, z0: lo, z1: hi } : { x0: lo, x1: hi, z0: c - 4, z1: c + 4 } });
const GRID = { bounds: 150, v: [-60, 0, 60].map((c) => road(c, 'v', -120, 120)), h: [-60, 0, 60].map((c) => road(c, 'h', -120, 120)) } as unknown as RoadNet;

describe('v1.1.0 · sirene estéreo posicional com Doppler', () => {
  const cam = { x: 0, z: 0, rightX: 1, rightZ: 0 };
  it('pan estéreo acompanha esquerda/direita e atenua ganho com a distância', () => {
    const right = spatialSiren({ x: 20, z: 0, vx: 0, vz: 0 }, cam, 1);
    const left = spatialSiren({ x: -20, z: 0, vx: 0, vz: 0 }, cam, 1);
    const far = spatialSiren({ x: 100, z: 0, vx: 0, vz: 0 }, cam, 1);
    const off = spatialSiren({ x: 20, z: 0, vx: 0, vz: 0 }, cam, 0);
    expect(right.pan).toBeGreaterThan(0.95); expect(left.pan).toBeLessThan(-0.95);
    expect(right.gain).toBeGreaterThan(far.gain); expect(far.gain).toBeGreaterThan(0); expect(off.gain).toBe(0);
    expect(spatialSiren({ x: SIREN_SOUND.maxDist + 10, z: 0, vx: 0, vz: 0 }, cam, 1).gain).toBe(0);
  });
  it('efeito Doppler: mais agudo aproximando, 1.0 parado, mais grave afastando (com clamp seguro)', () => {
    const approach = spatialSiren({ x: 30, z: 0, vx: -15, vz: 0 }, cam, 1);
    const parked = spatialSiren({ x: 30, z: 0, vx: 0, vz: 0 }, cam, 1);
    const recede = spatialSiren({ x: 30, z: 0, vx: 15, vz: 0 }, cam, 1);
    expect(approach.doppler).toBeGreaterThan(1.03); expect(parked.doppler).toBe(1); expect(recede.doppler).toBeLessThan(0.97);
    const extreme = spatialSiren({ x: 10, z: 0, vx: -400, vz: 0 }, cam, 1);
    expect(extreme.doppler).toBeLessThanOrEqual(SIREN_SOUND.maxDoppler);
    expect(extreme.doppler).toBeGreaterThanOrEqual(SIREN_SOUND.minDoppler);
  });
});

describe('v1.1.0 · reforço policial aliado', () => {
  it('regras de cooldown, ocorrência ativa e giroflex azul/branco alternado', () => {
    expect(canCallBackup({ active: false, cooldown: 0, occActive: true, phase: 'onsite' }).ok).toBe(true);
    expect(canCallBackup({ active: true, cooldown: 0, occActive: true, phase: 'onsite' }).ok).toBe(false);
    expect(canCallBackup({ active: false, cooldown: 12, occActive: true, phase: 'onsite' }).ok).toBe(false);
    expect(canCallBackup({ active: false, cooldown: 0, occActive: false, phase: 'onsite' }).ok).toBe(false);
    expect(canCallBackup({ active: false, cooldown: 0, occActive: true, phase: 'done' }).ok).toBe(false);
    expect(BACKUP.cooldown).toBeGreaterThanOrEqual(45); expect(BACKUP.officers).toBe(2);
    let b = 0, w = 0;
    for (let t = 0; t < 1; t += 0.01) { const l = backupLightbar(t); if (l.blue) b++; if (l.white) w++; expect(l.blue && l.white).toBe(false); }
    expect(b).toBeGreaterThan(10); expect(w).toBeGreaterThan(10);
  });
  it('engaja apenas suspeitos armados/em combate — nunca rendidos, algemados ou desarmados', () => {
    const mk = (id: number, x: number, state: 'fight' | 'kneel' | 'cuffed' | 'idle', armed: boolean) => {
      const s = makeSuspect(makeActor(id, 'suspect', 'S', x, 0, { skin: 0, shirt: 0, pants: 0, hair: 0 }, 100, 0), 0.8, armed);
      s.state = state; return s;
    };
    const safe = [mk(1, 5, 'kneel', false), mk(2, 6, 'cuffed', false), mk(3, 7, 'idle', false)];
    expect(selectBackupTarget({ x: 0, z: 0 }, safe)).toBeNull();
    const armed = mk(4, 15, 'fight', true);
    expect(selectBackupTarget({ x: 0, z: 0 }, [...safe, armed])?.id).toBe(4);
  });
});

describe('v1.1.0 · fuga dinâmica pela malha nas perseguições', () => {
  it('no cruzamento avalia todas as saídas e foge para longe do vetor de perseguição', () => {
    // carro chegando do sul ([1,0] → [1,1] em (0,0)), perseguidor vindo do norte (0, 50) bloqueando a frente
    const ch = chooseFleeExit(GRID, [1, 1], [1, 0], { x: 0, z: 50, vx: 0, vz: -10 }, new Rng(7));
    expect(ch.node).not.toEqual([1, 2]); // não vai de encontro ao perseguidor
    expect(ch.node).not.toEqual([1, 0]); // não faz retorno na própria rua
    expect(Math.abs(ch.turn)).toBe(1); // vira para esquerda ou direita no cruzamento
  });
  it('FleeCar expõe seta (turnSignal), contador de curvas (turns) e frenagem em curva', () => {
    const f = new FleeCar(GRID, 0, -50, Math.PI, new Rng(11)); f.start();
    expect(f.turnSignal).toBe(0); expect(f.turns).toBe(0); expect(f.braking).toBe(false);
  });
});

const mats = (): Mats => { const m = () => new THREE.MeshBasicMaterial(); return { metal: m(), poly: m(), dark: m(), tan: m(), glass: m(), dot: m(), arms: { glove: m(), knuckle: m(), sleeve: m(), cuff: m() } }; };
describe('v1.1.0 · mão esquerda trocando carregador na CR-5, SM-7 e PT-9', () => {
  it('CR-5, SM-7 e PT-9 possuem mão esquerda separada (lhand) no viewmodel', () => {
    const cr = buildCarbine(mats(), false), sm = buildCarbine(mats(), true), pt = buildPistol(mats());
    expect(cr.lhand.parent).toBe(cr.root); expect(sm.lhand.parent).toBe(sm.root); expect(pt.lhand.parent).toBe(pt.root);
    expect(cr.lhand.children.length).toBeGreaterThan(0); expect(pt.lhand.children.length).toBeGreaterThan(0);
  });
  it('ciclo completo de recarga: reach → pull → swap → insert → rack → return', () => {
    expect(magHand(0, 'carbine').phase).toBe('idle');
    expect(magHand(0.1, 'carbine').phase).toBe('reach');
    const pull = magHand(0.32, 'carbine'); expect(pull.phase).toBe('pull'); expect(pull.magOut).toBeGreaterThan(0.3); expect(pull.dy).toBeLessThan(-0.15);
    const swap = magHand(0.5, 'carbine'); expect(swap.phase).toBe('swap'); expect(swap.magOut).toBe(1);
    const ins = magHand(0.7, 'carbine'); expect(ins.phase).toBe('insert'); expect(ins.magOut).toBeLessThan(0.8);
    const rack = magHand(0.88, 'pistol'); expect(rack.phase).toBe('rack'); expect(rack.rack).toBeGreaterThan(0.8);
    expect(magHand(0.98, 'pistol').phase).toBe('return');
  });
});

describe('v1.1.0 · Modo Foto e versão', () => {
  it('limites da câmera livre (raio, altura, pitch e FOV) e movimento', () => {
    const anchor = { x: 10, y: 1.7, z: -20 };
    const clamped = clampPhotoPose({ x: 200, y: -5, z: -20, yaw: 0, pitch: 3, fov: 150 }, anchor);
    expect(Math.hypot(clamped.x - anchor.x, clamped.z - anchor.z)).toBeCloseTo(PHOTO.maxDist, 3);
    expect(clamped.y).toBeGreaterThanOrEqual(PHOTO.minY);
    expect(clamped.pitch).toBeLessThanOrEqual(1.45);
    expect(clamped.fov).toBe(PHOTO.maxFov);
    const moved = stepPhotoPose({ x: 10, y: 2, z: -20, yaw: 0, pitch: 0, fov: 60 }, anchor, { fwd: 1, right: 0, up: 1, dyaw: 0.2, dpitch: -0.1, dfov: -10 }, 0.5);
    expect(moved.z).toBeLessThan(-20); expect(moved.y).toBeGreaterThan(2); expect(moved.fov).toBe(50);
  });
  it('versão v1.1.0 no menu, HUD, créditos e package.json', () => {
    expect(VERSION).toMatch(/^v1\.\d+\.\d+$/); expect(hudSrc).toMatch(/OBJETIVO · v1\.\d+\.\d+/);
    expect(menuSrc).toMatch(/versão 1\.\d+\.\d+/); expect(JSON.parse(pkgRaw).version).toMatch(/^1\.\d+\.\d+$/);
  });
});
