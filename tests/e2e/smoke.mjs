// Smoke test em Chromium headless (puppeteer-core + SwiftShader): carrega o build (local ou BASE_URL publicado),
// verifica assets/MIME, menu por teclado e gamepad, gameplay FPS (mover, correr, agachar, colisão, mirar, atirar,
// recarregar, trocar arma, pausar), CP02 (viatura: entrar/dirigir/sirene/recuperar/sair; trânsito; pedestres; GPS),
// CP03 (armário, equipe, ordens, rendição/prisão, provas, vítimas, granada, kit, relatório, viatura bloqueia balas),
// perfis gráficos, benchmark e ausência de erros no console. Gera screenshots.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE_URL || '';
const PORT = 4190;
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const SHOTS = process.env.SHOTS_DIR || new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
let server = null;
if (!BASE) {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
  await new Promise((res, rej) => { server.stdout.on('data', (d) => { if (String(d).includes(String(PORT))) res(); }); server.on('exit', () => rej(new Error('preview saiu'))); setTimeout(() => rej(new Error('timeout preview')), 20000); });
}
const URL0 = BASE || `http://localhost:${PORT}/`;
const results = []; const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info }); console.log(`${ok ? '✔' : '✘'} ${name}${info ? ' — ' + info : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
/** Espera n frames reais do loop do jogo (independe do FPS do SwiftShader). */
const frames = async (n = 3) => { const f0 = await page.evaluate(() => window.__occ?.frameCount ?? 0); await page.waitForFunction((t) => (window.__occ?.frameCount ?? 0) >= t, { timeout: 60000, polling: 50 }, f0 + n); };
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--autoplay-policy=no-user-gesture-required'] });
const errors = []; const assets = [];
try {
  page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 }); await page.setCacheEnabled(false);
  await page.evaluateOnNewDocument(() => {
    const mk = () => ({ pressed: false, touched: false, value: 0 });
    window.__pad = { id: 'Controle de teste (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, mk) };
    navigator.getGamepads = () => [window.__pad];
  });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push('FALHA ' + r.url()));
  page.on('response', (r) => { const u = r.url(); if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${u}`); if (/\.(js|css)(\?|$)/.test(u)) assets.push({ u: u.split('/').pop(), s: r.status(), t: r.headers()['content-type'] || '' }); });
  const wait = async (fn, arg, timeout = 60000) => { try { await page.waitForFunction(fn, { timeout, polling: 100 }, arg); return true; } catch { return false; } };
  const t0 = Date.now();
  await page.goto(URL0, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.goto(URL0 + (URL0.includes('?') ? '&' : '?') + 'preset=medio', { waitUntil: 'load' });
  check('Mundo carregado e menu principal visível', await wait(() => window.__occ?.state === 'menu' && !document.getElementById('menu').classList.contains('hidden'), null, 120000), `${Date.now() - t0} ms (real)`);
  const boot = await page.evaluate(() => ({ boot: Math.round(window.__occBootMs), ready: Math.round(window.__occReadyMs) }));
  check('Tempo até o menu medido', boot.boot > 0, `${boot.boot} ms (inclui geração procedural; SwiftShader)`);
  const fresh = assets.filter((a) => a.s === 200);
  check('JS/CSS servidos com status 200 e MIME correto', fresh.length >= 3 && fresh.every((a) => (a.u.includes('.css') ? a.t.includes('css') : a.t.includes('javascript'))) && assets.every((a) => a.s === 200 || a.s === 304), fresh.map((a) => `${a.u} ${a.s} ${a.t.split(';')[0]}`).join(' | '));
  check('Chunk do jogo separado (code-splitting)', assets.some((a) => /^Game-.*\.js/.test(a.u)) && assets.some((a) => /^index-.*\.js/.test(a.u)));
  await sleep(1200);
  await page.screenshot({ path: SHOTS + '01-menu.png' });

  // Navegação por teclado
  const focus = () => page.evaluate(() => window.__occ.menu.nav.current?.id);
  check('Foco inicial em "Jogar"', (await focus()) === 'play');
  await page.keyboard.press('ArrowDown'); await frames(3);
  check('Teclado: ↓ move o foco', (await focus()) === 'bench', await focus());
  await page.keyboard.press('ArrowDown'); await frames(3); await page.keyboard.press('Enter'); await frames(3);
  check('Teclado: Enter abre Opções', await page.evaluate(() => window.__occ.menu.screen === 'options'));
  const p0 = await page.evaluate(() => window.__occ.settings.preset);
  await page.keyboard.press('ArrowRight'); await frames(3);
  const p1 = await page.evaluate(() => window.__occ.settings.preset);
  check('Teclado: → troca o perfil gráfico e salva', p0 !== p1 && (await page.evaluate(() => JSON.parse(localStorage.getItem('occ_settings')).preset)) === p1, `${p0} → ${p1}`);
  await page.keyboard.press('ArrowLeft'); await frames(3);
  await page.keyboard.press('ArrowDown'); await frames(3);
  const fov0 = await page.evaluate(() => window.__occ.settings.fov); await page.keyboard.press('ArrowRight'); await frames(3);
  check('Teclado: FOV ajustável (75–105)', (await page.evaluate(() => window.__occ.settings.fov)) === Math.min(105, fov0 + 5));
  await page.keyboard.press('Escape'); await frames(3);
  check('Teclado: Esc volta ao menu principal', await page.evaluate(() => window.__occ.menu.screen === 'main'));

  // Navegação por gamepad (D-pad baixo e A)
  const padPress = async (i) => { await page.evaluate((i) => { window.__pad.buttons[i].pressed = true; window.__pad.buttons[i].value = 1; }, i); await frames(3); await page.evaluate((i) => { window.__pad.buttons[i].pressed = false; window.__pad.buttons[i].value = 0; }, i); await frames(3); };
  await page.evaluate(() => window.__occ.menu.nav.focusId('play'));
  await padPress(13);
  check('Gamepad: D-pad ↓ move o foco', (await focus()) === 'bench', await focus());
  await padPress(12);
  check('Gamepad: D-pad ↑ volta', (await focus()) === 'play');
  await page.evaluate(() => { window.__pad.axes[1] = 0.95; }); await frames(3); await page.evaluate(() => { window.__pad.axes[1] = 0; }); await frames(3);
  check('Gamepad: analógico navega no menu (com zona morta)', (await focus()) === 'bench');
  await page.evaluate(() => window.__occ.menu.nav.focusId('play'));
  await padPress(0);
  check('Gamepad: A inicia o jogo', await wait(() => window.__occ.state === 'playing', null, 10000));
  check('HUD visível (objetivo, munição, minimapa)', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden') && document.querySelector('#obj .b').textContent.includes('Ocorrência') && document.querySelector('#obj .s').textContent.includes('viatura') && document.querySelector('#obj .s').textContent.includes('Estande') && !!document.getElementById('mini')));

  // Movimento
  const P = () => page.evaluate(() => { const p = window.__occ.player; return { x: p.pos.x, y: p.pos.y, z: p.pos.z, sp: p.horizontalSpeed, eye: p.eye, sprint: p.sprinting, crouch: p.crouching }; });
  const start = await P();
  await page.evaluate(() => window.__occ.input.simKey('KeyW', true));
  await wait((z0) => window.__occ.player.pos.z < z0 - 1.5, start.z, 30000);
  const walk = await P();
  check('Teclado: W anda para frente', walk.z < start.z - 1.5, `Δz=${(walk.z - start.z).toFixed(2)} m, v=${walk.sp.toFixed(2)} m/s`);
  await page.evaluate(() => window.__occ.input.simKey('ShiftLeft', true));
  await wait(() => window.__occ.player.horizontalSpeed > 6.0, null, 20000);
  const run = await P();
  check('Shift corre (mais rápido que andar)', run.sprint && run.sp > walk.sp + 1.5, `${run.sp.toFixed(2)} m/s`);
  await page.evaluate(() => { const i = window.__occ.input; i.simKey('ShiftLeft', false); i.simKey('KeyW', false); i.simKey('KeyC', true); });
  await wait(() => window.__occ.player.eye < 1.1, null, 20000);
  const cr = await P();
  check('C agacha (olho mais baixo)', cr.crouch && cr.eye < 1.1, `olho ${cr.eye.toFixed(2)} m`);
  await page.evaluate(() => window.__occ.input.simKey('KeyC', false));
  // colisão: anda contra o muro do posto e não atravessa
  const wallZ = await page.evaluate(() => { const g = window.__occ; const L = g.layout; const base = L.blocks.find((b) => b.kind === 'base'); const sp = L.spawn; g.player.pos.x = sp.x + 10; g.player.pos.z = base.z1 - 4; g.player.yaw = Math.PI; return base.z1 - 2.2 - 0.3; });
  await page.evaluate(() => window.__occ.input.simKey('KeyW', true));
  await frames(40);
  await page.evaluate(() => window.__occ.input.simKey('KeyW', false));
  const afterWall = await P();
  check('Colisão: muro do posto bloqueia o jogador', afterWall.z < wallZ, `z=${afterWall.z.toFixed(2)} limite=${wallZ.toFixed(2)}`);

  // Mira e tiro no estande
  await page.evaluate(() => { const g = window.__occ; g.resetRange(); const t = g.layout.targets[3]; g.lookAtPoint(t.x, 0.15 + 1.47, t.z); });
  await page.evaluate(() => window.__occ.input.simMouse(2, true));
  check('Botão direito mira (ADS)', await wait(() => window.__occ.aimAmount > 0.95, null, 20000));
  await page.evaluate(() => { const g = window.__occ; const t = g.layout.targets[3]; g.lookAtPoint(t.x, 0.15 + 1.47, t.z); });
  const mag0 = await page.evaluate(() => window.__occ.weapon.mag);
  // até 3 cliques (dispersão aleatória mínima na mira a 24 m pode errar a placa de 32 cm)
  let clicks = 0;
  for (; clicks < 3; ) {
    await page.evaluate(() => { const g = window.__occ; const t = g.layout.targets[3]; g.lookAtPoint(t.x, 0.15 + 1.47, t.z); g.input.simMouse(0, true); }); clicks++; await sleep(600); await page.evaluate(() => window.__occ.input.simMouse(0, false));
    if (await wait(() => window.__occ.rangeHits >= 1, null, 5000)) break;
    await frames(10);
  }
  const shot = await page.evaluate(() => ({ mag: window.__occ.weapon.mag, hits: window.__occ.rangeHits, down: window.__occ.range.downCount, decals: window.__occ.fx.decalCount }));
  check('Disparo consome munição (semiautomática: 1 tiro por clique)', shot.mag === mag0 - clicks, `${mag0} → ${shot.mag} em ${clicks} clique(s)`);
  check('Acerto derruba a placa (feedback + contagem do objetivo)', shot.hits === 1 && shot.down >= 1, JSON.stringify(shot));
  await frames(3);
  await page.screenshot({ path: SHOTS + '03-mira-estande.png' });
  await page.evaluate(() => window.__occ.input.simMouse(2, false));
  // recarga
  await page.evaluate(() => window.__occ.input.simKey('KeyR', true)); await frames(3); await page.evaluate(() => window.__occ.input.simKey('KeyR', false));
  check('R inicia a recarga', await wait(() => window.__occ.weapon.phase === 'reloading', null, 5000));
  check('Recarga completa repõe o carregador', await wait(() => window.__occ.weapon.phase === 'ready' && window.__occ.weapon.mag === 15, null, 30000), await page.evaluate(() => `${window.__occ.weapon.mag}/${window.__occ.weapon.reserve}`));
  // trocar arma e rajada automática
  await page.evaluate(() => window.__occ.input.simKey('Digit2', true)); await frames(3); await page.evaluate(() => window.__occ.input.simKey('Digit2', false));
  check('2 troca para a carabina CR-5', await wait(() => window.__occ.wi === 1 && !window.__occ.vm.switching, null, 20000));
  await page.evaluate(() => { const g = window.__occ; const t = g.layout.targets[5]; g.lookAtPoint(t.x, 0.15 + 1.47, t.z); g.input.simMouse(2, true); });
  await wait(() => window.__occ.aimAmount > 0.95, null, 20000);
  const cm0 = await page.evaluate(() => window.__occ.weapon.mag);
  await page.evaluate(() => window.__occ.input.simMouse(0, true));
  await wait((m) => window.__occ.weapon.mag <= m - 3, cm0, 20000);
  await page.screenshot({ path: SHOTS + '04-carabina-rajada.png' });
  await page.evaluate(() => { window.__occ.input.simMouse(0, false); window.__occ.input.simMouse(2, false); });
  const cm1 = await page.evaluate(() => window.__occ.weapon.mag);
  check('Carabina automática dispara segurando o gatilho', cm1 <= cm0 - 3, `${cm0} → ${cm1}`);
  check('Recuo levanta a mira durante a rajada', await page.evaluate(() => window.__occ.player.pitch) > 0);
  // ===== CP02: viatura, trânsito, pedestres, GPS =====
  await page.evaluate(() => { const g = window.__occ; g.switchWeapon?.(0); const v = g.vehicle; g.player.pos.x = v.x + 4.5; g.player.pos.z = v.z - 4.5; g.player.pos.y = 0; g.lookAtPoint(v.x, 0.7, v.z); });
  await frames(8);
  await page.screenshot({ path: SHOTS + '05-viatura-patio.png' });
  await page.evaluate(() => { const g = window.__occ; const v = g.vehicle; g.player.pos.x = v.x + 2.2; g.player.pos.z = v.z; g.lookAtPoint(v.x, 0.9, v.z); });
  await frames(4);
  check('Prompt "Entrar na viatura" perto do carro', await page.evaluate(() => !document.getElementById('prompt').classList.contains('hidden') && document.getElementById('prompt').textContent.includes('Entrar')));
  // a pé, a viatura bloqueia (colisor dinâmico)
  const blocked = await page.evaluate(() => { const g = window.__occ; const v = g.vehicle; return { vx: v.x, d0: Math.hypot(g.player.pos.x - v.x, g.player.pos.z - v.z) }; });
  await page.evaluate(() => { const g = window.__occ; g.player.yaw = Math.PI / 2; g.input.simKey('KeyW', true); }); await frames(20); await page.evaluate(() => window.__occ.input.simKey('KeyW', false));
  const dAfter = await page.evaluate(() => { const g = window.__occ; return Math.abs(g.player.pos.x - g.vehicle.x); });
  check('A pé: viatura é sólida (colisão dinâmica)', dAfter > 1.1, `distância lateral ${dAfter.toFixed(2)} m (antes ${blocked.d0.toFixed(2)})`);
  await page.evaluate(() => window.__occ.input.simKey('KeyE', true)); await frames(3); await page.evaluate(() => window.__occ.input.simKey('KeyE', false));
  check('E entra na viatura (objetivo avança: GPS até a ocorrência)', await wait(() => window.__occ.mode === 'car' && window.__occ.stage === 1, null, 10000), await page.evaluate(() => document.querySelector('#obj .b').textContent));
  check('HUD de direção (km/h) e GPS com rota no minimapa', await page.evaluate(() => !document.getElementById('drive').classList.contains('hidden') && !document.getElementById('gps').classList.contains('hidden') && (window.__occ.gpsRoute?.length ?? 0) >= 2), await page.evaluate(() => window.__occ.hud.gpsText));
  const c0 = await page.evaluate(() => { const v = window.__occ.vehicle; return { x: v.x, z: v.z, yaw: v.yaw }; });
  await page.evaluate(() => window.__occ.input.simKey('KeyW', true));
  check('W acelera a viatura (> 5 m/s)', await wait(() => window.__occ.vehicle.speed > 5, null, 60000), await page.evaluate(() => `${window.__occ.vehicle.kmh.toFixed(0)} km/h`));
  await page.evaluate(() => window.__occ.input.simKey('KeyD', true)); await frames(12); await page.evaluate(() => { const i = window.__occ.input; i.simKey('KeyD', false); i.simKey('KeyW', false); i.simKey('KeyS', true); });
  const c1 = await page.evaluate(() => { const v = window.__occ.vehicle; return { x: v.x, z: v.z, yaw: v.yaw }; });
  check('A/D esterçam (rumo muda)', Math.abs(c1.yaw - c0.yaw) > 0.05 && Math.hypot(c1.x - c0.x, c1.z - c0.z) > 3, `Δyaw=${(c1.yaw - c0.yaw).toFixed(2)} rad`);
  await page.evaluate(() => window.__occ.input.simKey('KeyF', true)); await frames(3); await page.evaluate(() => window.__occ.input.simKey('KeyF', false));
  check('F liga sirene e giroflex', await page.evaluate(() => window.__occ.siren && document.querySelector('#drive .sir').textContent.includes('ON')));
  check('S freia a viatura', await wait(() => window.__occ.vehicle.speed < 1, null, 60000));
  await page.evaluate(() => window.__occ.input.simKey('KeyS', false));
  await page.screenshot({ path: SHOTS + '06-cabine-sirene.png' });
  // recuperação: viatura "presa" numa parede → R volta para a rua alinhada à via
  await page.evaluate(() => { const g = window.__occ; const b = g.layout.buildings.find((b) => !b.special && b.x1 - b.x0 > 5); g.vehicle.recover({ x: (b.x0 + b.x1) / 2, z: b.z1 + 2.2, yaw: 0 }); g.input.simKey('KeyR', true); });
  await frames(3); await page.evaluate(() => window.__occ.input.simKey('KeyR', false)); await frames(2);
  const rec = await page.evaluate(() => { const g = window.__occ; const v = g.vehicle; const onRoad = g.layout.roads.some((r) => v.x >= r.x0 && v.x <= r.x1 && v.z >= r.z0 && v.z <= r.z1); return { onRoad, x: v.x, z: v.z, yaw: v.yaw }; });
  check('R recupera a viatura para a rua', rec.onRoad, JSON.stringify(rec));
  // câmera externa + dirigir pela rua com trânsito
  await page.evaluate(() => { const i = window.__occ.input; i.simKey('KeyV', true); }); await frames(3); await page.evaluate(() => window.__occ.input.simKey('KeyV', false));
  check('V alterna para câmera externa', await page.evaluate(() => window.__occ.camMode === 'chase'));
  await page.evaluate(() => window.__occ.input.simKey('KeyW', true)); await frames(25); await page.evaluate(() => window.__occ.input.simKey('KeyW', false)); await frames(6);
  await page.screenshot({ path: SHOTS + '07-externa-giroflex.png' });
  // gamepad: RT acelera
  const sp0 = await page.evaluate(() => window.__occ.vehicle.speed);
  await page.evaluate(() => { window.__pad.buttons[7].pressed = true; window.__pad.buttons[7].value = 1; }); await frames(15);
  const sp1 = await page.evaluate(() => window.__occ.vehicle.speed);
  await page.evaluate(() => { window.__pad.buttons[7].pressed = false; window.__pad.buttons[7].value = 0; });
  check('Gamepad: RT acelera a viatura', sp1 > sp0 + 0.5, `${sp0.toFixed(1)} → ${sp1.toFixed(1)} m/s`);
  await page.evaluate(() => { const g = window.__occ; g.vehicle.vx = g.vehicle.vz = 0; g.input.simKey('KeyE', true); }); await frames(3); await page.evaluate(() => window.__occ.input.simKey('KeyE', false));
  check('E sai da viatura (a pé, fora do carro)', await wait(() => window.__occ.mode === 'foot', null, 10000) && await page.evaluate(() => { const g = window.__occ; return Math.hypot(g.player.pos.x - g.vehicle.x, g.player.pos.z - g.vehicle.z) > 1.2; }));
  // trânsito e pedestres
  const tr0 = await page.evaluate(() => window.__occ.traffic.active.map((a) => [a.x, a.z]));
  await frames(30);
  const tr1 = await page.evaluate(() => window.__occ.traffic.active.map((a) => [a.x, a.z]));
  const movedCars = tr0.filter((p, i) => Math.hypot(p[0] - tr1[i][0], p[1] - tr1[i][1]) > 1).length;
  const allOnRoad = await page.evaluate(() => { const g = window.__occ; return g.traffic.active.every((a) => g.layout.roads.some((r) => a.x >= r.x0 - 0.5 && a.x <= r.x1 + 0.5 && a.z >= r.z0 - 0.5 && a.z <= r.z1 + 0.5)); });
  check('Trânsito: carros circulam pelas ruas (sempre no asfalto)', movedCars >= 3 && allOnRoad, `${movedCars}/${tr0.length} em movimento`);
  const pedInfo = await page.evaluate(() => { const g = window.__occ; return { n: g.peds.active.length, walking: g.peds.active.filter((p) => p.state === 'walk' && p.speed > 0.5).length, skins: new Set(g.peds.active.map((p) => p.skin)).size }; });
  check('Pedestres caminham (aparência variada)', pedInfo.walking >= 5 && pedInfo.skins >= 5, JSON.stringify(pedInfo));
  const flee = await page.evaluate(() => { const g = window.__occ; const p = g.peds.active.find((p) => p.state === 'walk'); g.player.pos.x = p.x + 6; g.player.pos.z = p.z; g.player.pos.y = 0.15; g.player.pitch = 0.6; g.fire(); return { id: p.id, state: g.peds.peds[p.id].state }; });
  await frames(10);
  check('Disparo assusta pedestres próximos (fogem)', flee.state === 'flee' || await page.evaluate((id) => window.__occ.peds.peds[id].state, flee.id) === 'flee', JSON.stringify(flee));
  // calçada com pedestres (screenshot): atrás de um pedestre caminhando, olhando ao longo da calçada
  await page.evaluate(() => { const g = window.__occ; g.peds.peds.forEach((p) => { if (p.state === 'flee') p.timer = 0; }); });
  await frames(20);
  await page.evaluate(() => { const g = window.__occ; const all = g.peds.active;
    let best = null; for (const p of all.filter((p) => p.state === 'walk' && !p.cross)) { const n = g.peds.nodes[p.to]; const dx = n.x - p.x, dz = n.z - p.z, d = Math.hypot(dx, dz) || 1; const cx = p.x - dx / d * 9, cz = p.z - dz / d * 9;
      const clear = all.every((q) => Math.hypot(q.x - cx, q.z - cz) > 4); const ahead = all.filter((q) => { const ax = q.x - cx, az = q.z - cz; const along = (ax * dx + az * dz) / d; return along > 3 && along < 30 && Math.abs((ax * -dz + az * dx) / d) < 6; }).length;
      if (clear && (!best || ahead > best.ahead)) best = { cx, cz, tx: p.x + dx / d * 12, tz: p.z + dz / d * 12, ahead }; }
    if (best) { g.player.pos.x = best.cx; g.player.pos.z = best.cz; g.player.pos.y = 0.15; g.lookAtPoint(best.tx, 1.3, best.tz); } });
  await frames(8);
  await page.screenshot({ path: SHOTS + '08-calcada-pedestres.png' });
  // rua com trânsito (screenshot)
  // rua (screenshot)
  await page.evaluate(() => { const g = window.__occ; const r = g.layout.roads.find((r) => r.axis === 'z' && r.x0 > -40 && r.x0 < 0); g.player.pos.x = r.x0 + 1.6; g.player.pos.z = 14; g.player.pos.y = 0; g.player.yaw = -0.08; g.player.pitch = 0.03; g.switchWeapon?.(0); });
  await sleep(2500);
  await page.screenshot({ path: SHOTS + '02-rua-vila-esperanca.png' });
  const playInfo = await page.evaluate(() => ({ ...window.__occ.frameInfo }));
  check('Draw calls na rua dentro da meta do GDD (≤ 250)', playInfo.calls <= 250, `${playInfo.calls} draw calls, ${playInfo.triangles} triângulos`);
  check('Triângulos visíveis dentro da meta (≤ 350 mil)', playInfo.triangles <= 350000);
  // ===== CP03: armário, equipe, ordens, rendição/prisão, provas, vítimas, granada, kit, relatório, viatura bloqueia balas =====
  const key = async (code, n = 3) => { await page.evaluate((c) => window.__occ.input.simKey(c, true), code); await frames(n); await page.evaluate((c) => window.__occ.input.simKey(c, false), code); await frames(2); };
  const D = () => page.evaluate(() => window.__occ.tac.debug());
  await page.evaluate(() => window.__occ.restartOccurrence()); await frames(5);
  check('CP03: ocorrência despachada (objetivo e GPS)', await page.evaluate(() => window.__occ.tac.occ.phase === 'dispatch' && document.querySelector('#obj .b').textContent.includes('Ocorrência')), await page.evaluate(() => document.querySelector('#obj .b').textContent));
  check('HUD: vida/proteção ligadas ao estado e painel da equipe (3 bots)', await page.evaluate(() => document.querySelector('#vitals .hpn').textContent === '100' && document.querySelectorAll('#squad .bot').length === 3), await page.evaluate(() => document.getElementById('squad').textContent));
  // armário
  await page.evaluate(() => { const g = window.__occ; const a = g.tac.armoryPos; const sp = g.layout.spawn; const dx = sp.x - a.x, dz = sp.z - a.z, d = Math.hypot(dx, dz); g.player.pos.x = a.x + dx / d * 2.1; g.player.pos.z = a.z + dz / d * 2.1; g.player.pos.y = 0.15; g.lookAtPoint(a.x, 1.2, a.z); });
  await frames(5);
  check('Prompt do armário perto do equipamento', await page.evaluate(() => document.getElementById('prompt').textContent.includes('Armário')), await page.evaluate(() => document.getElementById('prompt').textContent));
  await page.screenshot({ path: SHOTS + '09-armario-batalhao.png' });
  await key('KeyE');
  check('E abre o armário (tela de equipamento)', await wait(() => window.__occ.menu.screen === 'armory', null, 10000));
  await page.evaluate(() => window.__occ.menu.nav.focusId('prim')); await page.keyboard.press('ArrowRight'); await frames(3);
  await page.evaluate(() => window.__occ.menu.nav.focusId('vest')); await page.keyboard.press('ArrowRight'); await frames(3);
  await page.screenshot({ path: SHOTS + '10-armario-menu.png' });
  await page.evaluate(() => window.__occ.menu.nav.focusId('ok')); await page.keyboard.press('Enter'); await frames(5);
  const lo = await page.evaluate(() => ({ ids: window.__occ.weapons.map((w) => w.def.id), armor: window.__occ.tac.vitals.armor, saved: JSON.parse(localStorage.getItem('occ_loadout') || '{}'), state: window.__occ.state, speed: window.__occ.player.speedMul }));
  check('Armário: SM-7 + colete pesado equipados, salvos e jogo retomado', lo.ids.join() === 'pt9,sm7,et1' && lo.armor === 100 && lo.saved.primary === 'sm7' && lo.state === 'playing' && lo.speed < 1, JSON.stringify(lo));
  await key('Digit3');
  check('3 seleciona o menos letal ET-1', await wait(() => window.__occ.weapon.def.id === 'et1' && !window.__occ.vm.switching, null, 20000));
  await key('Digit1');
  // equipe segue o jogador
  await page.evaluate(() => { const g = window.__occ; const sp = g.layout.spawn; Object.assign(g.player.pos, { x: sp.x, y: 0.15, z: sp.z }); g.player.yaw = 0; g.player.pitch = 0; g.tac.squad.order('follow'); g.tac.squad.resetTrail(sp.x, sp.z); g.tac.squad.bots.forEach((b, i) => { b.x = sp.x + (i - 1) * 1.2; b.z = sp.z + 2.5; }); });
  const bots0 = (await D()).bots;
  await page.evaluate(() => window.__occ.input.simKey('KeyW', true)); await wait((z0) => window.__occ.player.pos.z < z0 - 6, (await P()).z, 30000); await page.evaluate(() => window.__occ.input.simKey('KeyW', false)); await frames(40);
  const pAfter = await P(); const bots1 = (await D()).bots;
  const follow = bots1.map((b, i) => ({ moved: +Math.hypot(b.x - bots0[i].x, b.z - bots0[i].z).toFixed(1), dist: +Math.hypot(b.x - pAfter.x, b.z - pAfter.z).toFixed(1) }));
  check('Equipe segue o jogador (3 bots em formação)', follow.every((f) => f.moved > 2 && f.dist < 9), JSON.stringify(follow));
  // ordens: X aguardar, Z seguir, B empilhar; gamepad D-pad ← →
  await key('KeyX'); const holdPos = (await D()).bots;
  await page.evaluate(() => window.__occ.input.simKey('KeyS', true)); await frames(30); await page.evaluate(() => window.__occ.input.simKey('KeyS', false)); await frames(10);
  const held = (await D()).bots;
  check('X: equipe aguarda na posição', held.every((b, i) => b.order === 'hold' && Math.hypot(b.x - holdPos[i].x, b.z - holdPos[i].z) < 1), JSON.stringify(held.map((b) => b.order)));
  await key('KeyZ'); check('Z: equipe volta a seguir', (await D()).bots.every((b) => b.order === 'follow'));
  await page.evaluate(() => window.__occ.lookAtPoint(window.__occ.player.pos.x, 1.2, window.__occ.player.pos.z - 10));
  await key('KeyB'); const st1 = (await D()).bots[0].order; await key('KeyB'); const st2 = (await D()).bots[0].order;
  check('B: empilhar no ponto mirado; 2× = entrar', st1 === 'stack' && st2 === 'breach', `${st1} → ${st2}`);
  await padPress(15); const ph1 = (await D()).bots[0].order; await padPress(14); const ph2 = (await D()).bots[0].order;
  check('Gamepad: D-pad → aguardar, D-pad ← seguir', ph1 === 'hold' && ph2 === 'follow', `${ph1} → ${ph2}`);
  // nunca preso: bot jogado longe/atrás de prédio reaparece perto
  const stuckRes = await page.evaluate(async () => { const g = window.__occ; const b = g.tac.squad.bots[2]; const bd = g.layout.buildings.find((q) => !q.special && Math.hypot((q.x0 + q.x1) / 2 - g.player.pos.x, (q.z0 + q.z1) / 2 - g.player.pos.z) > 60); b.x = (bd.x0 + bd.x1) / 2; b.z = bd.z1 + 0.5; return g.tac.stats.teleports; });
  await frames(30);
  const stuckAfter = await page.evaluate(() => { const g = window.__occ; const b = g.tac.squad.bots[2]; return { tp: g.tac.stats.teleports, d: Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z) }; });
  check('Bot longe/preso reaparece perto do jogador (fora de vista)', stuckAfter.tp > stuckRes && stuckAfter.d < 18, JSON.stringify(stuckAfter));
  // viatura bloqueia balas
  const vh0 = await page.evaluate(() => { const g = window.__occ; const cs = g.layout.carSpawn; g.vehicle.recover({ x: cs.x, z: cs.z, yaw: cs.rot }); const v = g.vehicle; const side = [-4, 4].find((k) => { const x = v.x + v.rightX * k, z = v.z + v.rightZ * k; return !g.district.collision.query(x - 0.5, z - 0.5, x + 0.5, z + 0.5).some((b) => b.maxY > 0.5 && b.minX < x + 0.5 && b.maxX > x - 0.5 && b.minZ < z + 0.5 && b.maxZ > z - 0.5); }) ?? -4; g.player.pos.x = v.x + v.rightX * side; g.player.pos.z = v.z + v.rightZ * side; g.player.pos.y = 0.15; g.lookAtPoint(v.x, 0.95, v.z); return g.viaturaHits; });
  await frames(3);
  await page.evaluate(() => { const g = window.__occ; const v = g.vehicle; g.lookAtPoint(v.x, 0.95, v.z); g.fire(); });
  check('Bala para na viatura (não atravessa mais)', await page.evaluate((n) => window.__occ.viaturaHits > n, vh0), await page.evaluate(() => `impactos na viatura: ${window.__occ.viaturaHits}`));
  // encontro: jogador a 9 m da fachada, equipe aguardando longe (prisão feita pelo jogador)
  await page.evaluate(() => { const g = window.__occ; const o = g.tac.occ; const x = o.site.x + o.site.nx * 9, z = o.site.z + o.site.nz * 9; Object.assign(g.player.pos, { x, y: 0.15, z }); g.lookAtPoint(o.sx, 1.2, o.sz);
    g.tac.squad.order('hold'); g.tac.squad.bots.forEach((b, i) => { b.x = x + o.site.nx * 22 + i; b.z = z + o.site.nz * 22 + i; b.goal = { x: b.x, z: b.z }; }); g.tac.vitals.hp = 100; g.tac.vitals.armor = 100; });
  await frames(10);
  check('Chegada ao local muda a fase (no local)', await wait(() => window.__occ.tac.occ.phase === 'onsite', null, 20000));
  const aimSus = () => page.evaluate(() => { const g = window.__occ; const s = g.tac.occ.suspects.find((s) => s.active && !['kneel', 'cuffed', 'down', 'escaped', 'surrender'].includes(s.state)); if (s) g.lookAtPoint(s.x, s.y + 1.3, s.z); return !!s; });
  let yells = 0;
  for (; yells < 14; yells++) { await aimSus(); await key('KeyF', 2); await frames(14); const d = await D(); if (d.suspects.filter((s) => s.state === 'kneel' || s.state === 'surrender' || s.state === 'cuffed').length >= 2 || !d.suspects.some((s) => s.armed)) break; if (!(await page.evaluate(() => window.__occ.state === 'playing'))) break; }
  await frames(30);
  let dd = await D();
  check('F: ordem verbal leva suspeito(s) à rendição (larga a arma → prova)', dd.suspects.some((s) => s.state === 'kneel' || s.state === 'cuffed') && dd.evidence.length >= 1, `${yells + 1} ordens · ${dd.suspects.map((s) => s.state).join(',')} · provas ${dd.evidence.length}`);
  // apreender arma
  await page.evaluate(() => { const g = window.__occ; const e = g.tac.occ.evidence.find((e) => !e.secured); if (e) { g.player.pos.x = e.x + g.tac.occ.site.nx * 1.0; g.player.pos.z = e.z + g.tac.occ.site.nz * 1.0; g.lookAtPoint(e.x, 0.1, e.z); } });
  await frames(5); const secPrompt = await page.evaluate(() => document.getElementById('prompt').textContent);
  await key('KeyE');
  check('E apreende a arma largada (prova)', secPrompt.includes('Apreender') && (await D()).evidence.some((e) => e.secured), secPrompt);
  await page.evaluate(() => { const g = window.__occ; const s = g.tac.occ.suspects.find((s) => s.state === 'kneel'); g.tac.occ.evidence.forEach((e) => { if (Math.hypot(e.x - (s?.x ?? 1e9), e.z - (s?.z ?? 1e9)) < 3) e.secured = true; }); if (s) { g.player.pos.x = s.x + g.tac.occ.site.nx * 1.4; g.player.pos.z = s.z + g.tac.occ.site.nz * 1.4; g.lookAtPoint(s.x, 0.8, s.z); } });
  await frames(6);
  await page.screenshot({ path: SHOTS + '11-rendicao-etiquetas.png' });
  const cuffPrompt = await page.evaluate(() => document.getElementById('prompt').textContent);
  const cuffs0 = (await D()).cuffs;
  await page.evaluate(() => window.__occ.input.simKey('KeyE', true));
  const cuffed = await wait((c) => window.__occ.tac.cuffs < c, cuffs0, 30000);
  await page.evaluate(() => window.__occ.input.simKey('KeyE', false)); await frames(3);
  check('Segurar E algema o suspeito rendido (barra de progresso)', cuffPrompt.includes('Algemar') && cuffed, `${cuffPrompt} · algemas ${cuffs0} → ${(await D()).cuffs}`);
  // atender vítima
  await page.evaluate(() => { const g = window.__occ; const o = g.tac.occ; const p = o.at(1.1, 0.15); g.player.pos.x = p.x; g.player.pos.z = p.z; g.lookAtPoint(o.victims[0].x, 0.6, o.victims[0].z); });
  await frames(4); await page.evaluate(() => window.__occ.input.simKey('KeyE', true));
  const att = await wait(() => window.__occ.tac.occ.victims.some((v) => v.attended), null, 30000); await page.evaluate(() => window.__occ.input.simKey('KeyE', false));
  check('Segurar E atende a vítima', att);
  // granada de luz, kit médico, gamepad (D-pad ↑ ordem verbal)
  const fl0 = await D(); await page.evaluate(() => { const g = window.__occ; const o = g.tac.occ; g.lookAtPoint(o.sx + o.site.nx * 3, 0.6, o.sz + o.site.nz * 3 + 4); });
  await key('KeyG'); await frames(60);
  const fl1 = await D();
  check('G lança granada de luz (detona e atordoa no raio)', fl1.flash === fl0.flash - 1 && fl1.stats.flashes === 1, `granadas ${fl0.flash} → ${fl1.flash}`);
  await page.evaluate(() => { window.__occ.tac.vitals.hp = 40; }); await key('KeyH');
  const mk = await D(); check('H usa kit médico (+50 de vida)', mk.hp === 90 && mk.med === 0, `vida ${mk.hp} · kits ${mk.med}`);
  const y0 = (await D()).stats.yells; await padPress(12);
  check('Gamepad: D-pad ↑ dá a ordem verbal', (await D()).stats.yells === y0 + 1);
  // resolve o restante (cenário controlado) e envia o relatório pela viatura
  await page.evaluate(() => { const g = window.__occ; const o = g.tac.occ; for (const s of o.suspects) if (s.state !== 'cuffed' && s.state !== 'down' && s.state !== 'escaped') { s.state = 'kneel'; s.hasWeapon = false; s.armed = false; s.state = 'cuffed'; } for (const e of o.evidence) e.secured = true; for (const v of o.victims) v.attended = true; });
  check('Local seguro → fase "relatório"', await wait(() => window.__occ.tac.occ.phase === 'report', null, 20000), await page.evaluate(() => document.querySelector('#obj .b').textContent));
  await page.evaluate(() => { const g = window.__occ; const v = g.vehicle; g.player.pos.x = v.x + v.rightX * -2.2; g.player.pos.z = v.z + v.rightZ * -2.2; g.player.pos.y = 0.15; g.lookAtPoint(v.x, 0.9, v.z); });
  await frames(4); const repPrompt = await page.evaluate(() => document.getElementById('prompt').textContent);
  await key('KeyE');
  check('E na viatura envia o relatório (tela com nota e pesos do GDD)', await wait(() => window.__occ.menu.screen === 'report' && window.__occ.tac.occ.phase === 'done', null, 10000) && repPrompt.includes('relatório'), await page.evaluate(() => document.querySelector('.report')?.textContent.replace(/\s+/g, ' ').slice(0, 160)));
  await frames(5);
  await page.screenshot({ path: SHOTS + '12-relatorio-ocorrencia.png' });
  await page.evaluate(() => window.__occ.menu.nav.focusId('cont')); await page.keyboard.press('Enter'); await frames(5);
  check('Relatório → "Continuar patrulha" retoma o jogo', await page.evaluate(() => window.__occ.state === 'playing' && window.__occ.mode === 'car'));
  await page.evaluate(() => { const g = window.__occ; g.vehicle.vx = g.vehicle.vz = 0; g.exitCar(true); });
  await page.keyboard.press('Escape'); await frames(3);
  await page.evaluate(() => window.__occ.menu.nav.focusId('restartOcc')); await page.keyboard.press('Enter'); await frames(5);
  check('Pausa → "Repetir ocorrência" reinicia (suspeitos, equipe, vida)', await page.evaluate(() => { const g = window.__occ; return g.state === 'playing' && g.tac.occ.phase === 'dispatch' && g.tac.occ.suspects.every((s) => s.state === 'idle') && g.tac.vitals.hp === 100; }));
  // cena de combate da equipe (screenshot) e custo de render no local
  await page.evaluate(() => { const g = window.__occ; const o = g.tac.occ; const x = o.site.x + o.site.nx * 13, z = o.site.z + o.site.nz * 13 + 6; Object.assign(g.player.pos, { x, y: 0.15, z }); g.lookAtPoint(o.sx, 1.1, o.sz); g.tac.squad.order('follow'); g.tac.squad.resetTrail(x, z); g.tac.squad.bots.forEach((b, i) => { b.x = x - 1.5 + i * 1.5; b.z = z - 2.2; b.y = 0.15; }); });
  await frames(70);
  await page.screenshot({ path: SHOTS + '13-equipe-em-acao.png' });
  const siteInfo = await page.evaluate(() => ({ ...window.__occ.frameInfo, actors: window.__occ.visibleActors.tac }));
  check('No local da ocorrência: draw calls ≤ 250 e triângulos ≤ 350 mil', siteInfo.calls <= 250 && siteInfo.triangles <= 350000, JSON.stringify(siteInfo));
  const tacFinal = await D(); playInfo.site = siteInfo; playInfo.cp03 = { stats: tacFinal.stats, conduct: tacFinal.conduct };
  await page.evaluate(() => { const g = window.__occ; g.respawnAtBase(); });
  // pausa
  await page.keyboard.press('Escape'); await frames(3);
  check('Esc pausa o jogo (pausa real)', await page.evaluate(() => window.__occ.state === 'paused' && window.__occ.menu.screen === 'pause'));
  const frozen = await P(); await sleep(800); const frozen2 = await P();
  check('Pausado: jogador não se move', frozen.x === frozen2.x && frozen.z === frozen2.z);
  await page.keyboard.press('Enter'); await frames(3);
  check('Enter em "Continuar" retoma', await page.evaluate(() => window.__occ.state === 'playing'));
  // F3 painel de desempenho
  await page.keyboard.press('F3'); await frames(3);
  check('F3 mostra painel de desempenho', await page.evaluate(() => !document.getElementById('perf').classList.contains('hidden') && document.getElementById('perf').textContent.includes('draw calls')));
  await page.keyboard.press('F3'); await frames(3);
  // Perfis gráficos: troca em tempo real sem erros
  const presetStats = {};
  for (const id of ['baixo', 'alto', 'ultra', 'medio']) {
    await page.evaluate((id) => { const g = window.__occ; g.settings.preset = id; g.menu['cb'].settingsChanged(g.settings); }, id);
    await sleep(1800);
    presetStats[id] = await page.evaluate(() => ({ ...window.__occ.frameInfo, shadows: window.__occ.renderer.shadowMap.enabled }));
  }
  check('Perfis Baixo/Alto/Ultra/Médio aplicam em tempo real', presetStats.baixo.shadows === false && presetStats.alto.shadows === true && presetStats.ultra.calls >= presetStats.baixo.calls, JSON.stringify(presetStats));
  // Benchmark
  await page.evaluate(() => { const g = window.__occ; g['toMenu'](); });
  const bench = await page.evaluate(() => window.__occ.startBenchmark(8));
  check('Benchmark conclui e mede frame time/draw calls', bench && bench.frames > 3 && bench.drawCallsMax > 0, JSON.stringify(bench));
  check('Benchmark: draw calls máx. ≤ 250 e triângulos ≤ 350 mil', bench.drawCallsMax <= 250 && bench.trianglesMax <= 350000);
  check('Tela de resultado do benchmark', await page.evaluate(() => window.__occ.menu.screen === 'bench' && document.getElementById('benchOut').textContent.includes('Frame time')));
  writeFileSync(SHOTS + 'bench.json', JSON.stringify({ bench, presetStats, playInfo, boot }, null, 2));
  check('Nenhum erro no console / HTTP / pageerror', errors.length === 0, errors.slice(0, 5).join(' | '));
} catch (e) {
  check('Execução sem exceções', false, String(e?.stack || e));
} finally {
  await browser.close(); server?.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações OK`);
process.exit(failed.length ? 1 : 0);
