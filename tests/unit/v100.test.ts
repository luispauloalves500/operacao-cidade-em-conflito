import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { roadSegs, roadRoute, nearestSeg, PathFollower, pathLength, pointAt, lightbar, sirenLevel, REIN_ROAD, type RoadSeg } from '../../src/game/reinforce';
import type { RoadNet } from '../../src/world/roadnet';
import { buildShotgun, buildCarbine, M12_GEO, type Mats } from '../../src/combat/gunmodels';
import { m12Hand, approach, M12_HAND } from '../../src/combat/m12anim';
import { menuHidesHud, VERSION } from '../../src/ui/menu';
import hudSrc from '../../src/ui/hud.ts?raw';
import menuSrc from '../../src/ui/menu.ts?raw';
import pkgRaw from '../../package.json?raw';
import { newCareer, migrate, exportCareer, CAREER_VERSION } from '../../src/career/career';
import { completeSide } from '../../src/game/sideMissions';
import { intensityParams } from '../../src/combat/gunplay';

const road = (c: number, axis: 'v' | 'h', lo: number, hi: number) => ({ c, half: 4, dir: 1, two: true, road: axis === 'v' ? { x0: c - 4, x1: c + 4, z0: lo, z1: hi } : { x0: lo, x1: hi, z0: c - 4, z1: c + 4 } });
const NET = { bounds: 100, v: [road(0, 'v', -100, 100)], h: [road(-40, 'h', -100, 100), road(40, 'h', -100, 100)] } as unknown as RoadNet;
const run = (f: PathFollower, maxT = 30) => { let t = 0, vmax = 0; const speeds: number[] = []; while (!f.done && t < maxT) { const r = f.update(1 / 30); t += 1 / 30; vmax = Math.max(vmax, r.speed); speeds.push(r.speed); } return { t, vmax, speeds }; };

describe('v1.0.0 · reforço pela malha de ruas', () => {
  it('eixos das ruas em coordenadas de mundo (com deslocamento oz da malha local)', () => {
    const s = roadSegs(NET, 100); expect(s).toHaveLength(3); expect(s[0]).toEqual({ axis: 'v', c: 0, lo: 0, hi: 200 }); expect(s[1]).toEqual({ axis: 'h', c: 60, lo: -100, hi: 100 });
    const n = nearestSeg(roadSegs(NET), 9, 5)!; expect(n.g.axis).toBe('v'); expect(n.d).toBeCloseTo(9);
  });
  it('rota: vem pela transversal, vira no cruzamento e para no eixo da rua do local, longe do jogador', () => {
    const r = roadRoute(roadSegs(NET), 10, 0, 20, 15)!; expect(r.turned).toBe(true); expect(r.pts).toHaveLength(3);
    expect(r.stop).toEqual([0, -REIN_ROAD.shift]); expect(r.pts[1]).toEqual([0, -40]); expect(Math.abs(r.pts[0][0])).toBeGreaterThanOrEqual(18); expect(r.pts[0][1]).toBe(-40);
    // todos os pontos em cima de uma rua
    const segs = roadSegs(NET); for (const p of r.pts) expect(nearestSeg(segs, p[0], p[1])!.d).toBeLessThan(0.01);
  });
  it('sem cruzamento por perto → reta pela própria rua', () => {
    const lone = { bounds: 100, v: [road(0, 'v', -100, 100)], h: [] } as unknown as RoadNet; const r = roadRoute(roadSegs(lone), 6, 0, 30, 0)!;
    expect(r.turned).toBe(false); expect(r.pts).toHaveLength(2); expect(r.pts[0][0]).toBe(0); expect(Math.abs(r.pts[0][1] - r.stop[1])).toBeGreaterThan(30);
  });
  it('segue a rota: cruzeiro, reduz na curva, freia e para exatamente no fim, de frente para o sentido da rua', () => {
    const r = roadRoute(roadSegs(NET), 10, 0, 20, 15)!; const f = new PathFollower(r.pts); const o = run(f);
    expect(f.done).toBe(true); expect(o.t).toBeLessThan(12); expect(o.vmax).toBeLessThanOrEqual(REIN_ROAD.cruise + 1e-6); expect(f.maxCornerV).toBeLessThan(9);
    const p = f.pos; expect(p[0]).toBeCloseTo(0); expect(p[1]).toBeCloseTo(-10); expect(o.speeds[o.speeds.length - 1]).toBe(0);
    expect(Math.cos(f.yaw - Math.PI)).toBeGreaterThan(0.95); // andando para +z: frente (-z do modelo) virada para +z
    expect(pathLength(r.pts)).toBeCloseTo(f.L); expect(pointAt(r.pts, 0)).toEqual(r.pts[0]);
  });
  it('giroflex alterna vermelho/azul (nunca os dois juntos) e sirene some ao estacionar', () => {
    let red = 0, blue = 0; for (let t = 0; t < 1; t += 0.01) { const l = lightbar(t); if (l.red) red++; if (l.blue) blue++; expect(l.red && l.blue).toBe(false); }
    expect(red).toBeGreaterThan(10); expect(blue).toBeGreaterThan(10);
    expect(sirenLevel('arriving', 0)).toBe(1); expect(sirenLevel('parked', 0)).toBe(1); expect(sirenLevel('parked', 0.75)).toBeCloseTo(0.5); expect(sirenLevel('parked', 2)).toBe(0); expect(sirenLevel('gone', 0)).toBe(0);
  });
});

const mats = (): Mats => { const m = () => new THREE.MeshBasicMaterial(); return { metal: m(), poly: m(), dark: m(), tan: m(), glass: m(), dot: m(), arms: { glove: m(), knuckle: m(), sleeve: m(), cuff: m() } }; };
const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
describe('v1.0.0 · M12 com corpo próprio e mão esquerda', () => {
  it('geometria distinta: cano mais longo, telha com nervuras separada, tubo, mão esquerda com o cartucho', () => {
    const sg = buildShotgun(mats()), cr = buildCarbine(mats());
    expect(sg.muzzle.position.z).toBeLessThan(cr.muzzle.position.z - 0.1); expect(sg.pump.parent).toBe(sg.root); expect(sg.lhand.parent).toBe(sg.root); expect(sg.shell.parent).toBe(sg.lhand);
    expect(sg.shell.visible).toBe(false); expect(sg.mag.visible).toBe(false); expect(M12_GEO.ribs).toBeGreaterThanOrEqual(5);
    expect(sg.pump.position.z).toBeCloseTo(M12_GEO.pumpZ); const L = box(sg.root); expect(L.max.z - L.min.z).toBeGreaterThan(box(cr.root).max.z - box(cr.root).min.z);
    let meshes = 0; sg.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; }); expect(meshes).toBeLessThanOrEqual(20); // poucas draw calls
  });
  it('ciclo da mão: busca no cinto → sobe à janela → empurra (cartucho some ao entrar)', () => {
    expect(m12Hand(0)).toEqual({ fetch: 0, push: 0, shellVis: false });
    expect(m12Hand(0.2).fetch).toBe(1); expect(m12Hand(0.2).shellVis).toBe(true); expect(m12Hand(0.6).fetch).toBe(0);
    expect(m12Hand(0.72).push).toBeGreaterThan(0.2); expect(m12Hand(0.72).shellVis).toBe(true); expect(m12Hand(0.9).push).toBe(1); expect(m12Hand(0.9).shellVis).toBe(false);
    let b = 0; for (let i = 0; i < 6; i++) b = approach(b, 1, 1 / 30); expect(b).toBeGreaterThan(0.5); expect(approach(1, 1, 0.1)).toBe(1); expect(M12_HAND.port[1]).toBeLessThan(M12_GEO.portY);
  });
});

describe('v1.0.0 · HUD, versão, saves e balanceamento', () => {
  it('toda tela de menu esconde o HUD (body.menu-open)', () => {
    for (const id of ['main', 'options', 'controls', 'credits', 'pause', 'bench', 'armory', 'report', 'career', 'shop', 'regions', 'campaign']) expect(menuHidesHud(id)).toBe(true);
    expect(menuHidesHud('none')).toBe(false); expect(menuSrc).toContain("classList.toggle('menu-open', menuHidesHud(id))"); expect(menuSrc).toContain("classList.add('menu-open')"); // regra CSS conferida no smoke (visibilidade computada)
  });
  it('versão 1.0.0 no menu, HUD, créditos e package.json', () => {
    expect(VERSION).toMatch(/^v1\.\d+\.\d+$/); expect(hudSrc).toMatch(/OBJETIVO · v1\.\d+\.\d+/); expect(menuSrc).toMatch(/versão 1\.\d+\.\d+/); expect(JSON.parse(pkgRaw).version).toMatch(/^1\.\d+\.\d+$/);
  });
  it('migração de saves v1, v2, v3 e v4 → atual', () => {
    const v1 = migrate({ schemaVersion: 1, primary: 'sm7', armor: 'pesado', flashbangs: 1, medkits: 2, profile: 'patrulha' }, 5); expect(v1.schemaVersion).toBe(CAREER_VERSION); expect(v1.owned).toContain('sm7'); expect(v1.migratedFrom).toBe(1);
    const v2 = migrate({ game: 'occ', schemaVersion: 2, money: 4321, xp: 900, owned: ['mobilia'] }, 5); expect(v2.money).toBe(4321); expect(v2.migratedFrom).toBeGreaterThanOrEqual(2); expect(v2.world).toBeTruthy(); expect(v2.side).toEqual({});
    const o3 = JSON.parse(exportCareer(newCareer(1))); delete o3.campaign; delete o3.side; o3.schemaVersion = 3; o3.money = 777; const v3 = migrate(o3, 5); expect(v3.money).toBe(777); expect(v3.migratedFrom).toBeGreaterThanOrEqual(3); expect(v3.campaign).toBeTruthy();
    const c4 = newCareer(1); completeSide(c4, 'cais', 'A'); const v4 = migrate(JSON.parse(exportCareer(c4)), 5); expect(v4.side!.cais).toBeTruthy(); expect(v4.xp).toBe(c4.xp); expect(v4.schemaVersion).toBe(CAREER_VERSION);
  });
  it('balanceamento final: Intenso mais duro que Ação, mas sem picos (cadência ≤ 1,6×, precisão ≤ 1,1×)', () => {
    const a = intensityParams('acao'), i = intensityParams('intenso'); expect(i.fireRate).toBeGreaterThan(a.fireRate); expect(i.fireRate).toBeLessThanOrEqual(1.6); expect(i.accuracy).toBeLessThanOrEqual(1.1); expect(i.accuracy).toBeGreaterThanOrEqual(a.accuracy);
  });
});
