// Ferramenta de inspeção visual (dev): cenas de CP02 em screenshots rápidos.
import puppeteer from 'puppeteer-core';
const URL0 = process.env.URL0 || 'http://localhost:5199/?preset=medio';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const frames = async (n) => { const f0 = await p.evaluate(() => window.__occ?.frameCount ?? 0); await p.waitForFunction((t) => (window.__occ?.frameCount ?? 0) >= t, { timeout: 120000, polling: 50 }, f0 + n); };
await p.goto(URL0); await p.waitForFunction(() => window.__occ?.state === 'menu', { timeout: 120000 });
await frames(5); await p.screenshot({ path: '/tmp/ps-menu.png' });
await p.evaluate(() => window.__occ['startPlay']()); await frames(5);
await p.screenshot({ path: '/tmp/ps-spawn.png' });
const scenes = (process.env.SCENES || 'car,cockpit,chase,street').split(',');
for (const s of scenes) {
  if (s === 'car') { await p.evaluate(() => { const g = window.__occ; const v = g.vehicle; g.player.pos.x = v.x + 3; g.player.pos.z = v.z + 5; g.lookAtPoint(v.x, 0.8, v.z); }); await frames(6); await p.screenshot({ path: '/tmp/ps-car.png' }); }
  if (s === 'cockpit') { await p.evaluate(() => { const g = window.__occ; g.enterCar(); g.input.simKey('KeyW', true); g.input.simKey('KeyF', true); }); await frames(3); await p.evaluate(() => window.__occ.input.simKey('KeyF', false)); await frames(40); await p.evaluate(() => window.__occ.input.simKey('KeyW', false)); await frames(2); await p.screenshot({ path: '/tmp/ps-cockpit.png' }); }
  if (s === 'chase') { await p.evaluate(() => { const g = window.__occ; g.camMode = 'chase'; }); await frames(12); await p.screenshot({ path: '/tmp/ps-chase.png' }); }
  if (s === 'peds') { await frames(30); await p.evaluate(() => { const g = window.__occ; if (g.mode === 'car') g.exitCar(true); const ps = g.peds.active.filter((q) => q.state === 'walk' && !q.cross); const q = ps[0]; const n = g.peds.nodes[q.to]; const dx = n.x - q.x, dz = n.z - q.z, d = Math.hypot(dx, dz) || 1;
    g.player.pos.x = q.x + dx / d * 3.5; g.player.pos.z = q.z + dz / d * 3.5; g.player.pos.y = 0.15; g.lookAtPoint(q.x, 1.1, q.z); }); await frames(4); await p.screenshot({ path: '/tmp/ps-peds.png' }); }
  if (s === 'street') { await p.evaluate(() => { const g = window.__occ; if (g.mode === 'car') g.exitCar(true); const r = g.net.v[1]; g.player.pos.x = r.c + r.half + 1.5; g.player.pos.z = 20; g.player.yaw = 0; g.player.pitch = 0.02; }); await frames(10); await p.screenshot({ path: '/tmp/ps-street.png' }); }
}
console.log(JSON.stringify(await p.evaluate(() => { const g = window.__occ; return { fi: g.frameInfo, act: g.visibleActors, mode: g.mode, v: { x: g.vehicle.x, z: g.vehicle.z, kmh: g.vehicle.kmh }, stage: g.stage, gps: g.hud.gpsText }; })));
console.log('ERRS', errs.slice(0, 5).join(' | '));
await b.close();
