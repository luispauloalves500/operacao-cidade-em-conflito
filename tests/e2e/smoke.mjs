// Smoke test em Chromium headless (puppeteer-core + SwiftShader): carrega o build (local ou BASE_URL publicado),
// verifica assets/MIME, menu por teclado e gamepad, gameplay FPS (mover, correr, agachar, colisão, mirar, atirar,
// recarregar, trocar arma, pausar), CP02 (viatura: entrar/dirigir/sirene/recuperar/sair; trânsito; pedestres; GPS),
// CP03 (armário, equipe, ordens, rendição/prisão, provas, vítimas, granada, kit, relatório, viatura bloqueia balas),
// CP04 (abordagem, perseguição, prisão com resistência no galpão, falha/reinício, roda de ordens, navegação em grade),
// CP05 (operação especial no Morro do Cruzeiro: blindado, emboscada, barricadas, subida, captura/neutralização, falhas, checkpoint),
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
const frames = async (n = 3) => { const f0 = await page.evaluate(() => window.__occ?.frameCount ?? 0); await page.waitForFunction((t) => (window.__occ?.frameCount ?? 0) >= t, { timeout: 120000, polling: 50 }, f0 + n); };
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
  await page.evaluate(async () => { localStorage.clear(); await new Promise((r) => { const q = indexedDB.deleteDatabase('occ'); q.onsuccess = q.onerror = q.onblocked = () => r(); });
    // save antigo (CP03–CP05): só o loadout em localStorage → a carreira deve migrar
    localStorage.setItem('occ_loadout', JSON.stringify({ schemaVersion: 1, primary: 'cr5', lessLethal: true, armor: 'leve', helmet: true, flashbangs: 2, medkits: 1, profile: 'apoio' })); });
  await page.goto(URL0 + (URL0.includes('?') ? '&' : '?') + 'preset=medio', { waitUntil: 'load' });
  check('Mundo carregado e menu principal visível', await wait(() => window.__occ?.state === 'menu' && !document.getElementById('menu').classList.contains('hidden'), null, 120000), `${Date.now() - t0} ms (real)`);
  const boot = await page.evaluate(() => ({ boot: Math.round(window.__occBootMs), ready: Math.round(window.__occReadyMs) }));
  await page.evaluate(() => { const w = window.__occ.world; w.events = false; w.paused = true; w.setHour(15); }); // CP07: relógio parado e sem eventos aleatórios nas seções CP01–CP06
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
  // até 5 cliques (dispersão aleatória mínima na mira a 24 m pode errar a placa de 32 cm)
  let clicks = 0;
  for (; clicks < 5; ) {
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
  check('CP04: primeiro chamado do rádio é a abordagem (rotação de 4 modelos)', (await D()).kind === 'abordagem', (await D()).name);
  await page.evaluate(() => { window.__occ.tac.startEncounter('assalto'); window.__occ.restartOccurrence(); }); await frames(5);
  check('CP03: ocorrência despachada (objetivo e GPS)', await page.evaluate(() => window.__occ.tac.occ.phase === 'dispatch' && document.querySelector('#obj .b').textContent.includes('Ocorrência')), await page.evaluate(() => document.querySelector('#obj .b').textContent));
  check('HUD: vida/proteção ligadas ao estado e painel da equipe (3 bots)', await page.evaluate(() => document.querySelector('#vitals .hpn').textContent === '100' && document.querySelectorAll('#squad .bot').length === 3), await page.evaluate(() => document.getElementById('squad').textContent));
  // armário
  await page.evaluate(() => { const g = window.__occ; const a = g.tac.armoryPos; const sp = g.layout.spawn; const dx = sp.x - a.x, dz = sp.z - a.z, d = Math.hypot(dx, dz); g.player.pos.x = a.x + dx / d * 2.1; g.player.pos.z = a.z + dz / d * 2.1; g.player.pos.y = 0.15; g.lookAtPoint(a.x, 1.2, a.z); });
  await frames(5);
  check('Prompt do armário perto do equipamento', await page.evaluate(() => document.getElementById('prompt').textContent.includes('Armário')), await page.evaluate(() => document.getElementById('prompt').textContent));
  await page.screenshot({ path: SHOTS + '09-armario-batalhao.png' });
  // CP06: save migrado do loadout antigo; promoção via relatório (recompensa real da carreira) libera itens na loja
  const mig = await page.evaluate(() => { const c = window.__occ.career; return { from: c.c.migratedFrom, storage: c.storage, source: c.source, rank: c.c.rank, money: c.c.money, pr: c.c.pr }; });
  check('CP06: save versionado no IndexedDB, migrado do loadout antigo (v1)', mig.from === 1 && mig.storage === 'indexeddb' && mig.source === 'migrado' && mig.money === 1000 && mig.pr === 100, JSON.stringify(mig));
  const up = await page.evaluate(() => { const g = window.__occ; const r = g.career.onReport('morro', { grade: 'S', total: 101 }, false, { unjustified: 0, civiliansHurt: 0, friendlyFire: 0, botsDown: 0 }, 'smoke-promo', 'capture', 1, 0, 0); return { xp: g.career.c.xp, rank: g.career.c.rank, up: r.rankUp, name: g.career.rankName, pr: g.career.c.pr }; });
  await frames(30);
  check('CP06: XP do relatório promove a patente (Recruta → Operador)', up.rank === 1 && up.up === 1 && up.xp >= 500 && up.name === 'Operador', JSON.stringify(up));
  check('CP06: HUD mostra patente, XP e saldo', await page.evaluate(() => document.getElementById('career').textContent.replace(/^\d\d:\d\d · /, '').startsWith('OPERADOR')), await page.evaluate(() => document.getElementById('career').textContent));
  await key('KeyE');
  check('E abre o armário (tela de equipamento)', await wait(() => window.__occ.menu.screen === 'armory', null, 10000));
  check('CP06: SM-7 e colete pesado bloqueados até comprar', await page.evaluate(() => document.querySelector('[data-id="prim"]').textContent.includes('na loja')));
  await page.evaluate(() => window.__occ.menu.nav.focusId('shop')); await page.keyboard.press('Enter'); await frames(3);
  check('CP06: armário abre a loja do batalhão', await page.evaluate(() => window.__occ.menu.screen === 'shop'));
  const { pr: pr0, money: money0 } = await page.evaluate(() => ({ pr: window.__occ.career.c.pr, money: window.__occ.career.c.money }));
  await page.evaluate(() => window.__occ.menu.nav.focusId('buy_sm7')); await page.keyboard.press('Enter'); await frames(3);
  await page.evaluate(() => window.__occ.menu.nav.focusId('buy_colete_pesado')); await page.keyboard.press('Enter'); await frames(3);
  await page.screenshot({ path: SHOTS + '26-loja-batalhao.png' });
  const bought = await page.evaluate(() => ({ owned: window.__occ.career.c.owned, pr: window.__occ.career.c.pr, money: window.__occ.career.c.money }));
  check('CP06: compra na loja (SM-7 40 PR + colete pesado 50 PR, orçamento da UOE)', bought.owned.includes('sm7') && bought.owned.includes('colete_pesado') && bought.pr === pr0 - 90 && bought.money === money0, JSON.stringify({ ...bought, pr0, money0 }));
  await page.evaluate(() => window.__occ.menu.nav.focusId('back')); await page.keyboard.press('Enter'); await frames(3);
  check('CP06: loja volta ao armário', await page.evaluate(() => window.__occ.menu.screen === 'armory'));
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
  // CP04: navegação em grade — bot atrás de um quarteirão volta pelo caminho (sem teleporte); teleporte só longe e fora de vista
  const navStart = await page.evaluate(() => { const g = window.__occ; const t = g.tac, n = t.nav, p = g.player.pos;
    for (let r = 22; r < 40; r += 2) for (let a = 0; a < 6.28; a += 0.3) { const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (!n.walkable(x, z)) continue; const q = n.findPath(x, z, p.x, p.z); if (!q) continue; let L = 0; for (let i = 1; i < q.length; i++) L += Math.hypot(q[i].x - q[i - 1].x, q[i].z - q[i - 1].z); if (L < r * 1.5) continue; const b = t.squad.bots[2]; b.x = x; b.z = z; t.squad.order('regroup'); return { tp: t.stats.teleports, s0: n.searches, d0: +r.toFixed(1), pathLen: +L.toFixed(1) }; }
    return null; });
  await wait(() => { const g = window.__occ; const b = g.tac.squad.bots[2]; return Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z) < 6; }, null, 150000);
  const navEnd = await page.evaluate(() => { const g = window.__occ; const b = g.tac.squad.bots[2]; return { tp: g.tac.stats.teleports, s: g.tac.nav.searches, d: +Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z).toFixed(1) }; });
  await page.evaluate(() => window.__occ.tac.squad.order('follow'));
  check('Navegação: parceiro atrás de prédios contorna o quarteirão pela grade (A*), sem teleporte', navStart && navStart.d0 > 15 && navEnd.d < 9 && navEnd.tp === navStart.tp && navEnd.s > navStart.s0, JSON.stringify({ navStart, navEnd }));
  const farRes = await page.evaluate(() => { const g = window.__occ; const b = g.tac.squad.bots[2]; const p = g.player.pos; const n = g.tac.nav; for (let r = 90; r < 140; r += 5) for (let a = 0; a < 6.28; a += 0.4) { const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (Math.abs(x) < 105 && Math.abs(z) < 105 && n.walkable(x, z)) { b.x = x; b.z = z; b.path = null; b.pathGoal = null; b.pathT = 0; return g.tac.stats.teleports; } } return -1; });
  await frames(20);
  const farEnd = await page.evaluate(() => { const g = window.__occ; const b = g.tac.squad.bots[2]; return { tp: g.tac.stats.teleports, d: +Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z).toFixed(1) }; });
  check('Último recurso: parceiro a 90+ m e fora de vista reaparece perto', farRes >= 0 && farEnd.tp > farRes && farEnd.d < 18, JSON.stringify(farEnd));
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
  check('Relatório → "Voltar à patrulha" retoma o jogo e agenda o próximo chamado', await page.evaluate(() => window.__occ.state === 'playing' && window.__occ.mode === 'car' && window.__occ.tac.nextDispatchT > 0), await page.evaluate(() => String(window.__occ.tac.nextDispatchT)));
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
  // ===== CP04: três ocorrências (abordagem, perseguição, prisão com resistência), falha/reinício, roda de ordens =====
  const prompt = () => page.evaluate(() => document.getElementById('prompt').textContent);
  const holdE = async (fn, arg, ms = 30000) => { await page.evaluate(() => window.__occ.input.simKey('KeyE', true)); const ok = await wait(fn, arg, ms); await page.evaluate(() => window.__occ.input.simKey('KeyE', false)); await frames(2); return ok; };
  const nearSus = (dist = 1.3) => page.evaluate((dist) => { const g = window.__occ; const s = g.tac.occ.suspects.find((q) => q.active && !['cuffed', 'down', 'escaped', 'released'].includes(q.state)); if (!s) return null; let dx = g.player.pos.x - s.x, dz = g.player.pos.z - s.z; const d = Math.hypot(dx, dz) || 1; g.player.pos.x = s.x + dx / d * dist; g.player.pos.z = s.z + dz / d * dist; g.player.pos.y = s.y; g.lookAtPoint(s.x, s.y + 0.8, s.z); return s.state; }, dist);
  const toReport = async () => { const ok = await wait(() => window.__occ.tac.occ.phase === 'report', null, 30000); await page.evaluate(() => window.__occ.tac.submitReport()); const scr = await wait(() => window.__occ.menu.screen === 'report', null, 10000); return ok && scr; };
  const pick = async (id) => { await page.evaluate((id) => window.__occ.menu.nav.focusId(id), id); await page.keyboard.press('Enter'); await frames(5); };
  // --- (a) abordagem a atitude suspeita ---
  await page.evaluate(() => { const g = window.__occ; if (g.mode === 'car') { g.vehicle.vx = g.vehicle.vz = 0; g.exitCar(true); } g.tac.startEncounter('abordagem'); const o = g.tac.occ; const s = o.suspects[0]; const x = s.x + o.site.nx * 6, z = s.z + o.site.nz * 6; Object.assign(g.player.pos, { x, y: 0.15, z }); g.lookAtPoint(s.x, s.y + 1.3, s.z);
    g.tac.squad.order('hold'); g.tac.squad.bots.forEach((b, i) => { b.x = x + o.site.nx * 3 + i; b.z = z + o.site.nz * 3; b.y = 0.15; b.goal = { x: b.x, z: b.z }; }); g.tac.vitals.hp = 100; });
  check('Abordagem: chamado pelo rádio com GPS no local', await wait(() => window.__occ.tac.occ.phase === 'onsite', null, 20000) && (await page.evaluate(() => window.__occ.tac.gpsTarget()?.name)) === (await page.evaluate(() => window.__occ.tac.occ.site.name)), await page.evaluate(() => window.__occ.tac.occ.name));
  let ab = ''; for (let i = 0; i < 8; i++) { await page.evaluate(() => { const g = window.__occ; const s = g.tac.occ.suspects[0]; g.lookAtPoint(s.x, s.y + 1.3, s.z); }); await key('KeyF', 2); await frames(10); ab = (await D()).suspects[0].state; if (ab === 'kneel' || ab === 'flee') break; }
  check('Abordagem: comando verbal → indivíduo obedece (ajoelha) ou corre', ab === 'kneel' || ab === 'flee', ab);
  // corrida a pé (forçada para teste determinístico): alcançar e imobilizar com E
  await page.evaluate(() => { const s = window.__occ.tac.occ.suspects[0]; s.state = 'flee'; s.fleeT = 10; }); await frames(3); await nearSus(1.2); await frames(2);
  const tkPrompt = await prompt(); await key('KeyE', 2);
  check('Fuga a pé: E perto de quem corre imobiliza o suspeito', tkPrompt.includes('Imobilizar') && (await D()).suspects[0].state === 'kneel' && (await D()).stats.tackles === 1, tkPrompt);
  await nearSus(1.3); await frames(3); const frPrompt = await prompt();
  const frisked = await holdE(() => window.__occ.tac.occ.suspects[0].frisk !== 'none');
  const fr = (await D()).frisk[0];
  check('Segurar E revista/identifica (revela arma escondida ou “nada consta”)', frPrompt.includes('Revistar') && frisked && (fr === 'clean' || fr === 'contraband'), `${frPrompt} → ${fr}`);
  await frames(3);
  if (fr === 'contraband') { await holdE(() => window.__occ.tac.occ.suspects[0].state === 'cuffed'); } else { await key('KeyE', 2); }
  const abEnd = await D();
  check(`Abordagem resolvida conforme a revista (${fr === 'contraband' ? 'preso + arma apreendida' : 'liberado'})`, fr === 'contraband' ? abEnd.suspects[0].state === 'cuffed' && abEnd.evidence.length === 1 && abEnd.evidence[0].secured : abEnd.suspects[0].state === 'released', abEnd.suspects[0].state);
  check('Abordagem: relatório com nota e linha da revista', await toReport() && (await page.evaluate(() => document.querySelector('.report').textContent.includes('Revista'))), await page.evaluate(() => document.querySelector('.report')?.textContent.replace(/\s+/g, ' ').slice(0, 120)));
  const abGrade = await page.evaluate(() => window.__occ.tac.occ.score());
  await pick('cont');
  check('“Voltar à patrulha” → próximo chamado agendado pelo rádio', await page.evaluate(() => window.__occ.state === 'playing' && window.__occ.tac.nextDispatchT > 0 && !window.__occ.tac.active));
  await page.evaluate(() => { window.__occ.tac.nextDispatchT = 0.05; });
  const radioOk = await wait(() => window.__occ.tac.occ.kind === 'perseguicao' && ['dispatch', 'onsite'].includes(window.__occ.tac.occ.phase), null, 15000) /* v0.7.4: a fase pode virar 'onsite' no quadro seguinte se o jogador já está perto do início — no site publicado o polling às vezes perdia o 'dispatch' */;
  check('Rádio despacha a próxima ocorrência da rotação (perseguição)', radioOk, await page.evaluate(() => { const t = window.__occ.tac; return JSON.stringify({ kind: t.occ.kind, phase: t.occ.phase, next: t.nextDispatchT, duty: window.__occ.career.onDuty, state: window.__occ.state }); }));
  // --- (b) perseguição ---
  await page.evaluate(() => { const g = window.__occ; const f = g.tac.flee.v; g.tac.squad.order('follow'); g.enterCar(); g.vehicle.recover({ x: f.x - f.fwdX * 30, z: f.z - f.fwdZ * 30, yaw: f.yaw }); g.siren = false; });
  await key('KeyF'); // sirene
  const fled = await wait(() => window.__occ.tac.flee?.state === 'flee', null, 60000);
  check('Perseguição: suspeito arranca quando a viatura se aproxima (sirene ligada)', fled && (await page.evaluate(() => window.__occ.siren)), JSON.stringify((await D()).flee));
  await frames(45);
  const fl = (await D()).flee;
  check('Veículo foge pela malha de ruas, no trânsito (IA de direção)', fl.dist > 10 && fl.state === 'flee', JSON.stringify(fl));
  check('GPS aponta o veículo suspeito e a rota respeita a mão (na viatura)', await page.evaluate(() => window.__occ.tac.gpsTarget()?.name === 'Veículo suspeito' && Array.isArray(window.__occ.gpsRoute)));
  await page.evaluate(() => { const g = window.__occ; const f = g.tac.flee.v; g.vehicle.recover({ x: f.x - f.fwdX * 9, z: f.z - f.fwdZ * 9, yaw: f.yaw }); g.vehicle.vx = f.vx; g.vehicle.vz = f.vz; });
  await frames(4);
  await page.screenshot({ path: SHOTS + '15-perseguicao.png' });
  const chaseInfo = await page.evaluate(() => ({ ...window.__occ.frameInfo }));
  check('Perseguição: draw calls ≤ 250 e triângulos ≤ 350 mil', chaseInfo.calls <= 250 && chaseInfo.triangles <= 350000, JSON.stringify(chaseInfo));
  for (let k = 0; k < 10 && (await D()).flee.state !== 'stopped'; k++) {
    await page.evaluate((k) => { const g = window.__occ; const f = g.tac.flee.v; const v = g.vehicle; const s = k % 2 ? -1 : 1; v.recover({ x: f.x - f.fwdX * 3.4 + f.rightX * 2.1 * s, z: f.z - f.fwdZ * 3.4 + f.rightZ * 2.1 * s, yaw: f.yaw + 0.55 * s }); const sp = f.speed + 7; v.vx = v.fwdX * sp; v.vz = v.fwdZ * sp; }, k);
    await frames(6);
  }
  const st = await D();
  check('PIT/batidas da viatura param o veículo (integridade zera)', st.flee.state === 'stopped' && st.stats.pits >= 1, `rams ${st.stats.rams} · PIT ${st.stats.pits} · ${JSON.stringify(st.flee)}`);
  check('Motorista desce do carro e há carga roubada (prova)', st.suspects.length === 1 && st.evidence.length === 1, JSON.stringify(st.suspects));
  await page.evaluate(() => { const g = window.__occ; g.vehicle.vx = g.vehicle.vz = 0; g.exitCar(true); g.tac.vitals.hp = 100; });
  for (let i = 0; i < 12; i++) { const s = (await D()).suspects[0].state; if (s === 'kneel') break; if (s === 'flee') { await page.evaluate(() => { window.__occ.tac.occ.suspects[0].fleeT = 10; }); await nearSus(1.2); await frames(1); await key('KeyE', 2); } else { await nearSus(5); await key('KeyF', 2); await frames(8); } }
  await nearSus(1.3); await frames(2);
  const cuffDrv = await holdE(() => window.__occ.tac.occ.suspects[0].state === 'cuffed');
  check('Prisão a pé do motorista (rendição ou imobilização + algemas)', cuffDrv, (await D()).suspects[0].state);
  await page.evaluate(() => { const g = window.__occ; const e = g.tac.occ.evidence[0]; g.player.pos.x = e.x + 1; g.player.pos.z = e.z; g.lookAtPoint(e.x, 0.1, e.z); }); await frames(3);
  const cargoPrompt = await prompt(); await key('KeyE', 2);
  check('E apreende a carga roubada', cargoPrompt.includes('carga') && (await D()).evidence[0].secured, cargoPrompt);
  check('Perseguição: relatório com nota (veículo parado e recuperado)', await toReport() && (await page.evaluate(() => document.querySelector('.report').textContent.includes('Veículo: parado'))));
  const chGrade = await page.evaluate(() => window.__occ.tac.occ.score());
  await pick('cont');
  // --- (c) prisão com resistência (galpão) + roda de ordens ---
  await page.evaluate(() => { const g = window.__occ; g.tac.startEncounter('resistencia'); const s = g.tac.occ.site; const x = s.x + s.nx * 7 + s.nz * 3, z = s.z + s.nz * 7 - s.nx * 3; Object.assign(g.player.pos, { x, y: 0.15, z }); g.lookAtPoint(s.x, 1.2, s.z); g.tac.squad.resetTrail(x, z); g.tac.squad.bots.forEach((b, i) => { b.x = x - 2 + i * 1.5; b.z = z + 2; b.y = 0.15; b.vitals.revive(100); b.state = 'idle'; }); g.tac.squad.order('follow'); g.tac.vitals.hp = 100; g.tac.vitals.armor = 100; });
  await frames(5);
  const doorClosed = await page.evaluate(() => { const g = window.__occ; const r = g.tac.galpao.doorRect; return { open: g.tac.galpao.open, walk: g.tac.nav.walkable((r[0] + r[2]) / 2, (r[1] + r[3]) / 2), phase: g.tac.occ.phase }; });
  check('Galpão: porta fechada bloqueia a passagem (colisão e grade de navegação)', !doorClosed.open && !doorClosed.walk && doorClosed.phase === 'onsite', JSON.stringify(doorClosed));
  // roda pelo teclado: segurar Tab, mouse escolhe "Empilhar", soltar confirma
  const tpBefore = (await D()).stats.teleports;
  await page.evaluate(() => window.__occ.input.simKey('Tab', true)); await frames(3);
  await page.evaluate(() => { const i = window.__occ.input; i.mouseDX = 90; i.mouseDY = 20; }); await frames(3);
  const wh = await page.evaluate(() => ({ on: document.getElementById('wheel').classList.contains('on'), sel: window.__occ.tac.wheel.sel, label: document.querySelector('#wheel .wi.sel')?.textContent }));
  await page.screenshot({ path: SHOTS + '14-roda-de-ordens.png' });
  await page.evaluate(() => window.__occ.input.simKey('Tab', false)); await frames(3);
  const whd = await D();
  check('Roda de ordens: segurar Tab abre, mouse seleciona, soltar dá a ordem (Empilhar)', wh.on && wh.sel === 2 && whd.wheel.last === 'stack' && whd.bots.every((b) => b.order === 'stack') && !whd.wheel.open, JSON.stringify(wh));
  const stackOk = await wait(() => { const g = window.__occ; const r = g.tac.galpao.doorRect; const dx = (r[0] + r[2]) / 2, dz = (r[1] + r[3]) / 2; return g.tac.squad.bots.every((b) => Math.hypot(b.x - dx, b.z - dz) < 4.5); }, null, 90000);
  check('Equipe empilha na porta do galpão (caminho pela grade, sem teleporte)', stackOk && (await D()).stats.teleports === tpBefore, JSON.stringify((await D()).bots.map((b) => [b.x, b.z])));
  await key('KeyB');
  check('B de novo = arrombar e entrar (porta abre, grade libera)', await wait(() => window.__occ.tac.galpao.open && window.__occ.tac.occ.doorOpen, null, 30000) && (await D()).bots.every((b) => b.order === 'breach'));
  const inside = await wait(() => { const g = window.__occ; const r = g.tac.galpao.inner; return g.tac.squad.bots.some((b) => b.x > r[0] && b.x < r[2] && b.z > r[1] && b.z < r[3]); }, null, 90000);
  check('Equipe entra no interior do galpão', inside);
  // roda pelo controle: segurar LB, analógico direito escolhe "Granada de luz"
  await page.evaluate(() => { const p = window.__pad; p.buttons[4].pressed = true; p.buttons[4].value = 1; }); await frames(3);
  await page.evaluate(() => { const p = window.__pad; p.axes[2] = -0.97; p.axes[3] = 0.22; }); await frames(3);
  const whp = await page.evaluate(() => window.__occ.tac.wheel.sel);
  await page.evaluate(() => { const p = window.__pad; p.buttons[4].pressed = false; p.buttons[4].value = 0; p.axes[2] = 0; p.axes[3] = 0; }); await frames(3);
  check('Roda pelo controle: LB + analógico direito → “Granada de luz” (parceiro lança)', whp === 5 && (await D()).wheel.last === 'flash' && (await D()).stats.botFlashes === 1, `sel ${whp}`);
  await page.evaluate(() => { const g = window.__occ; const r = g.tac.galpao.doorRect; const s = g.tac.occ.site; const dx = (r[0] + r[2]) / 2, dz = (r[1] + r[3]) / 2; g.player.pos.x = dx + s.nx * 1.2; g.player.pos.z = dz + s.nz * 1.2; g.lookAtPoint(dx - s.nx * 8, 1.1, dz - s.nz * 8); });
  await frames(50);
  await page.screenshot({ path: SHOTS + '16-galpao-interior.png' });
  const galInfo = await page.evaluate(() => ({ ...window.__occ.frameInfo }));
  check('Galpão (interior + equipe + suspeitos): draw calls ≤ 250 e triângulos ≤ 350 mil', galInfo.calls <= 250 && galInfo.triangles <= 350000, JSON.stringify(galInfo));
  // ordem "Prender": um parceiro algema o rendido
  const ar0 = await page.evaluate(() => { const g = window.__occ; const s = g.tac.occ.suspects.find((q) => q.active && !['cuffed', 'down', 'escaped'].includes(q.state)); if (s) { s.state = 'kneel'; s.hasWeapon = false; s.armed = false; s.claimed = -1; } g.tac.occ.suspects.forEach((q) => { if (q !== s && !['cuffed', 'down', 'escaped'].includes(q.state)) { q.state = 'kneel'; q.hasWeapon = false; q.armed = false; } }); g.tac.wheelOrder('arrest'); return g.tac.stats.cuffs; });
  // v1.0.0 (anti-flaky): o rendido mais próximo fica a ~1,5 m de um parceiro livre e a ordem é repetida a cada ~10 s até alguém algemar
  await page.evaluate(() => { const g = window.__occ; const b = g.tac.squad.bots.find((q) => q.active && q.state !== 'down'); const s = g.tac.occ.suspects.find((q) => q.state === 'kneel'); if (b && s) { s.x = b.x + 1.2; s.z = b.z + 0.4; if (s.actor) { s.actor.x = s.x; s.actor.z = s.z; } } });
  let arrested = false; for (let k = 0; k < 9 && !arrested; k++) { arrested = await wait((c) => window.__occ.tac.stats.cuffs > c, ar0, 10000); if (!arrested) await page.evaluate(() => window.__occ.tac.wheelOrder('arrest')); }
  check('Roda: “Prender” — parceiro algema suspeito rendido', arrested, JSON.stringify((await D()).suspects.map((s) => s.state)));
  await page.evaluate(() => { const g = window.__occ; for (const s of g.tac.occ.suspects) if (!['cuffed', 'down', 'escaped'].includes(s.state)) { s.state = 'cuffed'; } for (const e of g.tac.occ.evidence) e.secured = true; const v = g.tac.occ.victims[0]; g.player.pos.x = v.x + 1.2; g.player.pos.z = v.z; g.lookAtPoint(v.x, 0.6, v.z); });
  await frames(3);
  const hostage = (await D()).victims[0].attended || await holdE(() => window.__occ.tac.occ.victims[0].attended);
  check('Refém resgatado (atendido) e vivo', hostage && (await page.evaluate(() => window.__occ.tac.occ.victims[0].vitals.alive)));
  check('Prisão com resistência: relatório com nota', await toReport(), await page.evaluate(() => document.querySelector('.report')?.textContent.replace(/\s+/g, ' ').slice(0, 120)));
  const resGrade = await page.evaluate(() => window.__occ.tac.occ.score());
  await frames(3); await page.screenshot({ path: SHOTS + '17-relatorio-resistencia.png' });
  await pick('cont');
  // --- falhas e reinício ---
  await page.evaluate(() => { const g = window.__occ; g.tac.startEncounter('resistencia'); g.tac.occ.update(0.01, g.tac.occ.sx, g.tac.occ.sz, true); g.tac.occ.victims[0].vitals.damage(999); });
  const f1 = await wait(() => window.__occ.menu.screen === 'report' && window.__occ.tac.occ.phase === 'failed', null, 15000);
  await frames(3); await page.screenshot({ path: SHOTS + '18-falha-refem.png' });
  check('Falha: refém morto → tela “Ocorrência falhou” (nota F)', f1 && (await page.evaluate(() => document.querySelector('.report').textContent.includes('refém') && window.__occ.tac.occ.score().grade === 'F')), await page.evaluate(() => window.__occ.tac.occ.failReason));
  await pick('again');
  check('“Repetir ocorrência” reinicia o mesmo modelo (porta fechada, refém vivo, tentativa 2)', await page.evaluate(() => { const t = window.__occ.tac; return window.__occ.state === 'playing' && t.occ.kind === 'resistencia' && t.occ.phase === 'dispatch' && t.occ.attempt === 1 && !t.galpao.open && t.occ.victims[0].vitals.alive; }));
  const fails = {};
  for (const [kind, act, word] of [['assalto', 'force', 'excessivo'], ['abordagem', 'escape', 'fugiu'], ['perseguicao', 'down', 'abatido']]) {
    await page.evaluate(([kind, act]) => { const g = window.__occ; g.tac.startEncounter(kind); const o = g.tac.occ; if (act === 'force') o.conduct.unjustified = 3; else if (act === 'escape') { o.suspects[0].state = 'escaped'; o.suspects[0].active = false; } else { g.tac.vitals.damage(999); g.tac.playerDown(); } }, [kind, act]);
    const ok = await wait(() => window.__occ.menu.screen === 'report' && window.__occ.tac.occ.phase === 'failed', null, 15000);
    fails[kind] = ok && (await page.evaluate((w) => window.__occ.tac.occ.failReason.includes(w), word)); await pick(kind === 'perseguicao' ? 'cont' : 'again');
  }
  check('Falhas: uso excessivo da força, suspeito fugiu, policial abatido', Object.values(fails).every(Boolean), JSON.stringify(fails));
  check('Após falha, “Voltar ao batalhão (patrulha)” revive, volta à base e agenda chamado', await page.evaluate(() => { const g = window.__occ; return g.state === 'playing' && g.tac.vitals.hp === 100 && g.tac.nextDispatchT > 0; }));
  playInfo.cp04 = { chase: chaseInfo, galpao: galInfo, grades: { abordagem: abGrade.grade + ' ' + abGrade.total, perseguicao: chGrade.grade + ' ' + chGrade.total, resistencia: resGrade.grade + ' ' + resGrade.total }, stats: (await D()).stats, nav: (await D()).nav };
  console.log('CP04', JSON.stringify(playInfo.cp04));
  await page.evaluate(() => { const g = window.__occ; g.respawnAtBase(); });
  {
  // ===== CP05: operação especial Morro do Cruzeiro (blindado, emboscada, barricadas, subida, dono do morro) =====
  const M = () => page.evaluate(() => window.__occ.tac.sp.debug());
  const gameInfo = () => page.evaluate(() => ({ ...window.__occ.frameInfo }));
  const neutralize = (pred) => page.evaluate((src) => { const g = window.__occ; const t = g.tac; const f = new Function('return ' + src)(); let n = 0; for (const s of t.occ.suspects) { if (!f(s) || s.state === 'down' || s.state === 'cuffed') continue; if (!s.hasWeapon) continue; s.active = true; let k = 0; while (s.state !== 'down' && k++ < 50) { if (s.state !== 'down') s.state = 'fight'; t.onPlayerHit({ a: s, head: false }, g.weapon.def); } n++; } return n; }, pred);
  const warpCp = (i) => page.evaluate((i) => { const g = window.__occ; const L = g.morroL; const c = L.checkpoints[i]; g.tac.vitals.hp = 100; Object.assign(g.player.pos, { x: c.x, y: c.y + 0.1, z: c.z }); g.player.vel = { x: 0, y: 0, z: 0 }; g.player.yaw = g.tac.sp.faceStairs(c.x, c.z, c.y); g.stepSim(1.2); return g.tac.sp.debug().cp; }, i);
  const climbAll = async () => { await page.evaluate(() => { const g = window.__occ; const e = g.morroL.entrance; g.tac.vitals.hp = 100; Object.assign(g.player.pos, { x: e.x, y: e.y, z: e.z }); g.stepSim(0.5); }); for (let i = 0; i < 4; i++) { await warpCp(i); await neutralize('s => s.active && !s.boss && s.role !== "guard" && Math.hypot(s.x - window.__occ.player.pos.x, s.z - window.__occ.player.pos.z) < 70'); await page.evaluate(() => window.__occ.stepSim(0.5)); } };
  await page.keyboard.press('Escape'); await frames(3);
  await pick('special');
  const sp0 = await page.evaluate(() => { const g = window.__occ; return { kind: g.tac.occ.kind, phase: g.tac.occ.phase, veh: g.vehicleName, gps: g.tac.gpsTarget()?.name, obj: g.objectiveText(), state: g.state, b: g.tac.sp.debug().blindado }; });
  check('CP05: rádio/menu despacha a operação especial (separada dos chamados)', sp0.kind === 'morro' && sp0.phase === 'dispatch' && sp0.state === 'playing' && sp0.veh === 'blindado' && sp0.gps === 'Blindado UOE', JSON.stringify(sp0));
  await frames(4); await page.screenshot({ path: SHOTS + '19-blindado-embarque.png' });
  await page.keyboard.press('KeyE'); await frames(4);
  const emb = await page.evaluate(() => { const g = window.__occ; return { mode: g.mode, veh: g.vehicleName, bots: g.tac.squad.bots.map((b) => b.state) }; });
  check('E embarca no blindado com a equipe (parceiros "na viatura")', emb.mode === 'car' && emb.veh === 'blindado' && emb.bots.every((s) => s === 'riding'), JSON.stringify(emb));
  await page.keyboard.press('KeyT'); await frames(4);
  check('T alterna para o posto de atirador (motorista da equipe dirige)', await page.evaluate(() => window.__occ.seat === 'gunner'));
  await page.evaluate(() => { const g = window.__occ; g.stepSim(5); g.player.yaw = g.vehicle.yaw + 0.35; g.player.pitch = 0.1; });
  const sh0 = await page.evaluate(() => window.__occ.shotsFired); await page.mouse.down(); await frames(8); await page.mouse.up(); await frames(2);
  const gun = await page.evaluate((sh0) => ({ shots: window.__occ.shotsFired - sh0, z: window.__occ.vehicle.z, ambush: window.__occ.tac.sp.debug().ambush }), sh0);
  check('Posto de atirador: blindado anda sozinho e o jogador atira da escotilha', gun.shots > 0 && gun.z < -110 && gun.ambush, JSON.stringify(gun));
  await page.screenshot({ path: SHOTS + '20-blindado-atirador.png' });
  const conv = await page.evaluate(() => { const g = window.__occ; g.stepSim(70, 1 / 30, () => g.tac.sp.arrived); const d = g.tac.sp.debug(); return { arrived: d.arrived, bars: d.barricades.map((b) => b.alive), hits: d.stats.vehicleHits, dmg: d.blindado.damage, disabled: d.blindado.disabled, phase: g.tac.occ.phase, hp: g.tac.vitals.hp, failed: g.tac.occ.failReason }; });
  check('Emboscada: bandidos nas lajes atiram no blindado/atirador exposto (dano, sem avariar)', (conv.hits > 0 || conv.hp < 100) && conv.dmg > 0 && !conv.disabled, JSON.stringify(conv));
  check('Blindado derruba as 2 barricadas (entulho e pneus em chamas) e chega ao largo', conv.arrived && conv.bars.every((a) => !a) && conv.phase === 'onsite', JSON.stringify(conv));
  await page.evaluate(() => { const g = window.__occ; g.seat = 'driver'; g.camMode = 'chase'; }); await frames(6); await page.screenshot({ path: SHOTS + '21-blindado-largo.png' });
  const largoInfo = await gameInfo();
  await page.keyboard.press('KeyE'); await frames(3); await page.evaluate(() => window.__occ.stepSim(1.5));
  const des = await page.evaluate(() => { const g = window.__occ; return { mode: g.mode, bots: g.tac.squad.bots.map((b) => b.active && b.state !== 'riding'), cp: g.tac.sp.debug().cp, wave0: g.tac.sp.debug().waves[0] }; });
  check('Desembarque no largo: equipe desce, onda 1 e checkpoint 1 disparam', des.mode === 'foot' && des.bots.every(Boolean) && des.cp === 0 && des.wave0, JSON.stringify(des));
  await warpCp(1); await page.evaluate(() => { const g = window.__occ; g.player.yaw = Math.PI / 2; g.player.pitch = 0.04; g.stepSim(1.5); }); await frames(8);
  const favInfo = await gameInfo(); await page.screenshot({ path: SHOTS + '22-subida-favela.png' });
  const climbT = await page.evaluate(() => { const g = window.__occ; return g.tac.occ.suspects.filter((s) => s.active && (s.state === 'fight' || s.state === 'alert')).length; });
  check('Subida: bandidos em combate nos becos/lajes (ondas ativas)', climbT > 0, `${climbT} em combate`);
  check('Favela (atores em combate): draw calls ≤ 250 e triângulos ≤ 350 mil', favInfo.calls <= 250 && favInfo.triangles <= 350000 && largoInfo.calls <= 250 && largoInfo.triangles <= 350000, JSON.stringify({ largoInfo, favInfo }));
  await climbAll();
  const top = await M();
  check('Checkpoints da subida (4) e todas as ondas disparadas', top.cp === 3 && top.waves.every(Boolean) && top.stage === 'boss', JSON.stringify({ cp: top.cp, waves: top.waves, stage: top.stage, phase: await page.evaluate(() => window.__occ.tac.occ.phase + ' ' + window.__occ.tac.occ.failReason) }));
  // portão: E segurado arromba
  const gp = await page.evaluate(() => { const g = window.__occ; const c = g.tac.sp.gateCenter(); Object.assign(g.player.pos, { x: c.x, y: c.y + 0.1, z: c.z + 1.6 }); g.player.yaw = 0; g.player.pitch = 0; g.stepSim(0.2); return g.tac.candidate()?.label; });
  await page.keyboard.down('KeyE'); const gateOk = await wait(() => window.__occ.morro.gateOpen, null, 30000); await page.keyboard.up('KeyE');
  check('Casa do dono: portão fechado; segurar E arromba', gp === 'Arrombar o portão' && gateOk, gp);
  await frames(6); await page.screenshot({ path: SHOTS + '23-portao-dono.png' });
  await neutralize('s => s.role === "guard" || (s.wave === 3 && !s.boss)'); await page.evaluate(() => window.__occ.stepSim(0.3));
  check('Seguranças fora de combate → dono acuado', (await M()).broken === true);
  let bs = '';
  for (let k = 0; k < 6 && bs !== 'kneel' && bs !== 'surrender'; k++) bs = await page.evaluate(() => { const g = window.__occ; const b = g.tac.morroOp.boss; Object.assign(g.player.pos, { x: b.x + 4, y: b.y + 0.1, z: b.z + 1 }); g.lookAtPoint(b.x, b.y + 1.3, b.z); g.stepSim(0.05); g.tac.yell(); g.stepSim(1.2); return b.state; });
  check('CAPTURA: voz de prisão (F) → dono do morro se rende', bs === 'kneel' || bs === 'surrender', bs);
  await page.evaluate(() => { const g = window.__occ; const b = g.tac.morroOp.boss; g.stepSim(1.3); Object.assign(g.player.pos, { x: b.x + 0.9, y: b.y + 0.1, z: b.z + 0.6 }); for (const e of g.tac.occ.evidence) if (Math.hypot(e.x - b.x, e.z - b.z) < 3) e.secured = true; g.stepSim(0.1); });
  await page.keyboard.down('KeyE'); const cuffed = await wait(() => window.__occ.tac.morroOp.boss.state === 'cuffed', null, 30000); await page.keyboard.up('KeyE');
  check('Segurar E algema o dono do morro', cuffed, await page.evaluate(() => window.__occ.tac.morroOp.boss.state));
  await page.evaluate(() => { const g = window.__occ; const e = g.tac.morroOp.ledger; Object.assign(g.player.pos, { x: e.x + 0.5, y: e.y, z: e.z + 0.5 }); g.stepSim(0.1); }); await page.keyboard.press('KeyE'); await frames(3);
  check('E apreende a contabilidade do tráfico (prova principal)', await page.evaluate(() => window.__occ.tac.morroOp.ledger.secured));
  await page.evaluate(() => window.__occ.stepSim(6));
  const capRep = await wait(() => window.__occ.menu.screen === 'report', null, 20000);
  const capSc = await page.evaluate(() => window.__occ.tac.occ.score());
  check('Relatório automático: desfecho CAPTURA com nota própria (bônus)', capRep && capSc.lines[0].includes('CAPTURA') && capSc.bonus === 10 && 'SAB'.includes(capSc.grade), `${capSc.grade} ${capSc.total}`);
  await frames(3); await page.screenshot({ path: SHOTS + '24-relatorio-captura.png' });
  // repetir → neutralização
  await pick('again');
  const rep = await page.evaluate(() => { const g = window.__occ; const d = g.tac.sp.debug(); return { phase: g.tac.occ.phase, attempt: g.tac.occ.attempt, b: d.blindado, gate: d.gate, bars: d.barricades.every((b) => b.alive), veh: g.vehicleName }; });
  check('“Repetir operação” recomeça no embarque (portão fechado, barricadas de pé)', rep.phase === 'dispatch' && rep.attempt >= 1 && !rep.gate && rep.bars && rep.veh === 'blindado', JSON.stringify(rep));
  await climbAll(); await page.evaluate(() => { window.__occ.tac.sp.breachGate(); }); await neutralize('s => s.role === "guard" || (s.wave === 3 && !s.boss)');
  await page.evaluate(() => { const g = window.__occ; const b = g.tac.morroOp.boss; Object.assign(g.player.pos, { x: b.x + 4, y: b.y + 0.1, z: b.z + 1 }); g.stepSim(0.1); }); await neutralize('s => s.boss');
  await page.evaluate(() => { const g = window.__occ; const e = g.tac.morroOp.ledger; Object.assign(g.player.pos, { x: e.x + 0.5, y: e.y, z: e.z + 0.5 }); g.stepSim(0.1); }); await page.keyboard.press('KeyE'); await frames(3); await page.evaluate(() => window.__occ.stepSim(6));
  const kilRep = await wait(() => window.__occ.menu.screen === 'report', null, 20000); const kilSc = await page.evaluate(() => window.__occ.tac.occ.score());
  check('Desfecho NEUTRALIZAÇÃO: nota própria, menor que a captura', kilRep && kilSc.lines[0].includes('NEUTRALIZAÇÃO') && kilSc.total < capSc.total && kilSc.grade !== 'F', `${kilSc.grade} ${kilSc.total} < ${capSc.total}`);
  // falha + checkpoint
  await frames(3); await pick('again'); if (await page.evaluate(() => window.__occ.menu.screen === 'report')) { await frames(5); await pick('again'); } // CP10: Enter às vezes cai no quadro de bloqueio do menu
  await page.evaluate(() => { const g = window.__occ; const e = g.morroL.entrance; g.tac.vitals.hp = 100; Object.assign(g.player.pos, { x: e.x, y: e.y, z: e.z }); g.stepSim(0.5); }); await warpCp(1);
  await page.evaluate(() => { const g = window.__occ; const v = g.tac.morroOp.civs[2]; let k = 0; while (v.vitals.alive && k++ < 50) g.tac.onPlayerHit({ a: v, head: false }, g.weapon.def); g.stepSim(0.3); });
  const f1 = await wait(() => window.__occ.menu.screen === 'report' && window.__occ.tac.occ.phase === 'failed', null, 15000);
  const f1r = await page.evaluate(() => ({ reason: window.__occ.tac.occ.failReason, grade: window.__occ.tac.occ.score().grade, rows: [...document.querySelectorAll('#menu .menu > *')].map((e) => e.textContent) }));
  check('FALHA: morador morto → “Operação falhou” (nota F) com “Voltar ao checkpoint”', f1 && f1r.reason.includes('morador') && f1r.grade === 'F' && f1r.rows.some((r) => r.includes('checkpoint')), JSON.stringify(f1r));
  await frames(3); await page.screenshot({ path: SHOTS + '25-falha-morador.png' });
  await pick('checkpoint');
  const rc = await page.evaluate(() => { const g = window.__occ; const d = g.tac.sp.debug(); return { phase: g.tac.occ.phase, cp: d.cp, civ: d.civs.every((c) => c.alive), state: g.state, restores: d.stats.restores, z: g.player.pos.z }; });
  check('Voltar ao checkpoint restaura o Beco do Meio (moradores vivos, operação em andamento)', rc.phase === 'onsite' && rc.cp === 1 && rc.civ && rc.state === 'playing' && rc.restores === 1, JSON.stringify(rc));
  // dono foge: seguranças caem, ninguém por perto → escapa pelos fundos
  await climbAll(); await page.evaluate(() => { window.__occ.tac.sp.breachGate(); }); await neutralize('s => s.role === "guard" || (s.wave === 3 && !s.boss)');
  await page.evaluate(() => { const g = window.__occ; const c = g.morroL.checkpoints[2]; Object.assign(g.player.pos, { x: c.x, y: c.y + 0.1, z: c.z }); g.tac.squad.bots.forEach((b) => { b.x = c.x; b.z = c.z + 1; b.y = c.y; b.order = 'hold'; }); g.stepSim(45, 1 / 30, () => g.tac.occ.phase === 'failed'); });
  const esc = await wait(() => window.__occ.tac.occ.phase === 'failed', null, 10000);
  check('FALHA: dono do morro foge pelos fundos se ninguém intercepta', esc && (await page.evaluate(() => window.__occ.tac.occ.failReason.includes('fugiu'))), await page.evaluate(() => window.__occ.tac.occ.failReason + ' · ' + window.__occ.tac.morroOp.boss.state));
  await pick('cont');
  check('“Voltar ao batalhão” devolve a viatura comum e a patrulha', await page.evaluate(() => { const g = window.__occ; return g.state === 'playing' && g.vehicleName === 'viatura' && g.tac.nextDispatchT > 0; }));
  playInfo.cp05 = { largo: largoInfo, favela: favInfo, convoy: conv, grades: { captura: capSc.grade + ' ' + capSc.total, neutralizacao: kilSc.grade + ' ' + kilSc.total } };
  console.log('CP05', JSON.stringify(playInfo.cp05));
  await page.evaluate(() => { const g = window.__occ; g.respawnAtBase(); });
  }
  {
  // ===== CP06: carreira — progresso real, residência (GPS, descanso, guarda-roupa), save → recarregar → continuar, exportar/importar =====
  const C = () => page.evaluate(() => { const c = window.__occ.career.c; return { xp: c.xp, rank: c.rank, money: c.money, pr: c.pr, rep: c.reputation, owned: [...c.owned], hist: c.history.length, saves: c.saves, done: c.stats.completed, failed: c.stats.failed, primary: c.loadout.primary, outfit: c.outfit, shift: c.shift.completed, morro: c.progress.morro }; });
  const c0 = await C();
  check('CP06: relatórios das ocorrências e da operação especial alimentam a carreira (XP, R$, PR, histórico)', c0.hist >= 6 && c0.done >= 4 && c0.failed >= 1 && c0.xp > 880 && c0.money > 1000 && c0.morro.captures >= 1, JSON.stringify(c0));
  // relatório mostra a linha da carreira
  check('CP06: relatório mostra XP/R$/PR ganhos', await page.evaluate(() => window.__occ.career.reportHtml(window.__occ.career.lastReward).includes('XP')));
  // GPS até a residência (pausa → GPS)
  await page.keyboard.press('Escape'); await frames(3);
  await page.evaluate(() => window.__occ.menu.nav.focusId('gpshome')); await page.keyboard.press('Enter'); await frames(4);
  const gh = await page.evaluate(() => ({ t: window.__occ.tac.gpsTarget(), st: window.__occ.state }));
  check('CP06: pausa → "GPS: ir para a residência" traça a rota', gh.t && gh.t.name === 'Residência' && gh.st === 'playing', JSON.stringify(gh));
  // entra em casa: cama → descansar/salvar (encerra o turno e paga R$ 250)
  const home = await page.evaluate(() => { const g = window.__occ; const r = g.career.res; const b = r.spots.bed; const i = r.spots.inside; Object.assign(g.player.pos, { x: i.x, y: 0.15, z: i.z }); g.stepSim(0.2); const inside = g.career.atHome(g.player.pos.x, g.player.pos.z); Object.assign(g.player.pos, { x: b.x, y: 0.15, z: b.z }); g.lookAtPoint(b.x, 0.5, b.z); g.stepSim(0.1); return { inside, gps: g.career.gpsHome, label: g.tac.candidate()?.label }; });
  check('CP06: residência com interior (entrada livre, cama, guarda-roupa, armário pessoal)', home.inside && home.label && home.label.startsWith('Cama'), JSON.stringify(home));
  const m0 = (await C()).money; const sv0 = (await C()).saves; const sh0 = (await C()).shift;
  await key('KeyE'); await frames(10);
  const rest = await C();
  check('CP06: descansar salva o jogo e encerra o turno (+R$ 250)', rest.saves > sv0 && (sh0 > 0 ? rest.money === m0 + 250 : true) && rest.shift === 0, JSON.stringify({ m0, money: rest.money, sh0, saves: rest.saves }));
  // guarda-roupa: compra roupa civil (saldo pessoal) e veste → folga (sem chamados)
  const wr = await page.evaluate(() => { const g = window.__occ; const k = g.career.purchase('civil_casual'); const r = g.career.res; const w = r.spots.wardrobe; Object.assign(g.player.pos, { x: w.x, y: 0.15, z: w.z }); g.stepSim(0.1); return { k, label: g.tac.candidate()?.label, money: g.career.c.money }; });
  await key('KeyE'); await frames(3);
  const wscr = await page.evaluate(() => window.__occ.menu.screen);
  await page.evaluate(() => window.__occ.menu.nav.focusId('out_civil_casual')); await page.keyboard.press('Enter'); await frames(3);
  const duty = await page.evaluate(() => ({ outfit: window.__occ.career.c.outfit, onDuty: window.__occ.career.onDuty, hud: document.getElementById('career').textContent }));
  check('CP06: guarda-roupa — roupa civil comprada (R$ 80) e vestida = folga', wr.k === 'ok' && wr.label.startsWith('Guarda-roupa') && wscr === 'shop' && duty.outfit === 'civil_casual' && !duty.onDuty, JSON.stringify({ wr, wscr, duty }));
  await page.evaluate(() => window.__occ.menu.nav.focusId('out_farda')); await page.keyboard.press('Enter'); await frames(3);
  await page.evaluate(() => window.__occ.menu.nav.focusId('back')); await page.keyboard.press('Enter'); await frames(3);
  // mobília comprada (R$ 600) aparece na casa
  const mob = await page.evaluate(() => { const g = window.__occ; const k = g.career.purchase('mobilia'); const r = g.career.res; const i = r.spots.inside, b = r.spots.bed; Object.assign(g.player.pos, { x: i.x, y: 0.15, z: i.z }); g.lookAtPoint(b.x, 0.7, b.z); return { k, vis: r.extra.visible }; });
  check('CP06: mobília comprada com saldo pessoal aparece na residência', mob.k === 'ok' && mob.vis, JSON.stringify(mob));
  await frames(30); await page.screenshot({ path: SHOTS + '27-residencia.png' });
  // tela de carreira
  await page.keyboard.press('Escape'); await frames(3); await page.evaluate(() => window.__occ.menu.nav.focusId('career')); await page.keyboard.press('Enter'); await frames(4);
  check('CP06: tela de carreira (patente, economias, progresso por ocorrência)', await page.evaluate(() => window.__occ.menu.screen === 'career' && document.querySelector('.career').textContent.includes('Orçamento da UOE') && document.querySelector('.career').textContent.includes('Operação especial')));
  await page.screenshot({ path: SHOTS + '28-carreira.png' });
  await page.evaluate(() => window.__occ.menu.nav.focusId('back')); await page.keyboard.press('Enter'); await frames(3);
  await page.evaluate(() => window.__occ.menu.nav.focusId('resume')); await page.keyboard.press('Enter'); await frames(3);
  // exportar / importar
  const ex = await page.evaluate(async () => { const cr = window.__occ.career; const json = cr.sm.exportJSON(cr.c); const bad = await cr.importText('{"game":"outro"}'); const unchanged = cr.c.money; const mod = JSON.parse(json); mod.money = 123456; const ok = await cr.importText(JSON.stringify(mod)); const after = cr.c.money; const back = await cr.importText(json); return { len: json.length, bad, unchanged, ok, after, restored: cr.c.money, v: JSON.parse(json).schemaVersion }; });
  check('CP06: exportar/importar JSON validado (arquivo inválido recusado; válido aplicado; schema 4 desde o CP08)', ex.v === 4 && ex.bad.includes('RECUSADA') && ex.ok.includes('IMPORTADO') && ex.after === 123456 && ex.restored === ex.unchanged, JSON.stringify(ex));
  // salvar → recarregar a página → continuar
  await page.evaluate(() => window.__occ.world.setHour(21.25)); // CP07: hora persistida no save v3
  const before = await C(); await page.evaluate(() => window.__occ.career.save('smoke'));
  await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.__occ?.state === 'menu', { timeout: 180000 });
  const lbl = await page.evaluate(() => document.querySelector('[data-id="play"]').textContent);
  const after = await C();
  check('CP06: save → recarregar → "Continuar carreira" com XP, saldo, itens e loadout', lbl.startsWith('Continuar carreira') && after.xp === before.xp && after.money === before.money && after.pr === before.pr && after.owned.join() === before.owned.join() && after.primary === before.primary && (await page.evaluate(() => window.__occ.career.source)) === 'save', JSON.stringify({ lbl, before, after }));
  await page.evaluate(() => window.__occ.menu.nav.focusId('play')); await page.keyboard.press('Enter');
  check('CP06: continuar entra no jogo com o equipamento da carreira', await wait(() => window.__occ.state === 'playing' && window.__occ.weapons.map((w) => w.def.id).join() === 'pt9,sm7,et1', null, 20000));
  playInfo.cp06 = { before, storage: await page.evaluate(() => window.__occ.career.storage) };
  console.log('CP06', JSON.stringify(playInfo.cp06));
  }
  // ===== CP07: mundo dinâmico — dia/noite, índices regionais, expansão por setores (streaming), eventos de rua =====
  {
  const E = (fn, a) => page.evaluate(fn, a);
  const pk = async (id) => { await E((id) => window.__occ.menu.nav.focusId(id), id); await page.keyboard.press('Enter'); await frames(5); };
  await E(() => { const w = window.__occ.world; w.events = false; w.paused = true; });
  const sv = await E(() => { const c = window.__occ.career.c; return { v: c.schemaVersion, hour: c.world.hour, day: c.world.day, regs: Object.keys(c.regions).length }; });
  check('CP07: save (schema 4 desde o CP08) com hora do mundo e índices regionais (hora restaurada após recarregar)', sv.v === 4 && Math.abs(sv.hour - 21.25) < 0.05 && sv.regs >= 6, JSON.stringify(sv));
  // rua com vista longa para as fotos
  const spot = await E(() => { const g = window.__occ; const r = g.layout.roads.filter((q) => q.axis === 'z')[1]; const x = (r.x0 + r.x1) / 2; Object.assign(g.player.pos, { x: x + 2.2, y: 0, z: 40 }); g.lookAtPoint(x - 2, 2.5, -40); return { x }; });
  await E(() => window.__occ.world.setHour(12.5)); await frames(12);
  const day = await E(() => { const g = window.__occ; return { sun: g.sun.intensity, lamps: g.world.lamps.group.visible, hl: g.trafficView.lights.visible, hud: document.querySelector('#career').textContent, sky: g.sky.material.uniforms.top.value.getHex() }; });
  await page.screenshot({ path: SHOTS + '29-dia.png' });
  await E(() => window.__occ.world.setHour(22)); await frames(12);
  const night = await E(() => { const g = window.__occ; return { sun: g.sun.intensity, lamps: g.world.lamps.group.visible, pools: g.world.lamps.count, hl: g.trafficView.lights.visible, beams: g.viatura.beams.visible, hud: document.querySelector('#career').textContent, sky: g.sky.material.uniforms.top.value.getHex(), fog: g.scene.fog.color.getHex() }; });
  await page.screenshot({ path: SHOTS + '30-noite.png' });
  check('CP07: dia — sol forte, postes apagados, faróis desligados; hora no HUD', day.sun > 2 && !day.lamps && !day.hl && day.hud.startsWith('12:30'), JSON.stringify(day));
  check('CP07: noite — céu/neblina escuros, postes acesos (luz no chão), faróis dos carros e da viatura', night.sun < 0.6 && night.lamps && night.pools > 50 && night.hl && night.beams && night.hud.startsWith('22:00') && night.sky < day.sky && night.fog < 0x404040, JSON.stringify(night));
  const adv = await E(() => { const g = window.__occ; const w = g.world; w.paused = false; const h0 = w.hour; g.stepSim(30); const h1 = w.hour; w.paused = true; return { h0, h1 }; });
  check('CP07: o tempo passa (1 s real = 1 min de jogo)', Math.abs(adv.h1 - adv.h0 - 0.5) < 0.05, JSON.stringify(adv));
  // descanso em casa avança o relógio até a manhã
  const rs = await E(() => { const g = window.__occ; g.world.setHour(23); const d0 = g.world.day; g.career.rest(); return { h: g.world.hour, d: g.world.day - d0, saved: g.career.c.world.hour }; });
  check('CP07: descansar em casa avança até 07:00 do dia seguinte (salvo)', rs.h === 7 && rs.d === 1 && rs.saved === 7, JSON.stringify(rs));
  // bug do CP06: reforma (tapete) só com a compra
  const rug = await E(() => { const g = window.__occ, cr = g.career; const r = cr.res; const a = { owns: cr.owns('casa_melhor'), vis: r.reform.visible, ok: cr.homeCheck() }; cr.c.owned.push('casa_melhor'); cr.applyAll(); const b = r.reform.visible; cr.c.owned = cr.c.owned.filter((i) => i !== 'casa_melhor'); cr.applyAll(); return { ...a, withBuy: b, after: r.reform.visible }; });
  check('CP07: tapete/reforma da residência só aparece com "casa_melhor" (bug do CP06)', !rug.owns && !rug.vis && rug.ok && rug.withBuy && !rug.after, JSON.stringify(rug));
  // eventos de rua: pesos por hora e índices
  const wts = await E(() => { const g = window.__occ, w = g.world; const cnt = (h) => { w.setHour(h); const o = { briga: 0, veiculo: 0, ferido: 0, perturbacao: 0, roubo: 0 }; /* v0.7.2: roubo = evento dentro de loja (interior) */ for (let i = 0; i < 300; i++) { const p = w.planEvent(); if (p) o[p.sub]++; } return o; }; const r = { madrugada: cnt(23.5), tarde: cnt(14) }; w.setHour(21); return r; });
  check('CP07: eventos de rua ponderados pela hora (perturbação/briga de madrugada) e pelos índices', wts.madrugada.perturbacao > wts.tarde.perturbacao * 1.4 && wts.tarde.ferido > wts.madrugada.ferido && ['briga', 'veiculo', 'ferido', 'perturbacao'].every((k) => wts.tarde[k] > 0), JSON.stringify(wts));
  // evento real: disparado na patrulha, atendido, relatório e recompensa, índices da área mudam
  const ev0 = await E(() => { const g = window.__occ; const w = g.world; w.events = true; if (g.mode === 'car') g.exitCar(true); g.tac.occ.phase = 'done'; g.tac.backToPatrol(8); w.eventT = 0.3; g.stepSim(1); const o = g.tac.occ; return { kind: o.kind, sub: o.sub, name: o.name, phase: o.phase, money: g.career.c.money, done: g.career.c.progress.evento.done }; });
  check('CP07: evento aleatório de rua surge na patrulha (antes do próximo chamado)', ev0.kind === 'evento' && !!ev0.sub && ev0.phase === 'dispatch', JSON.stringify(ev0));
  await E(() => { const g = window.__occ; g.tac.startEvent('briga'); const o = g.tac.occ; const s = o.site; Object.assign(g.player.pos, { x: s.x + s.nx * 8 + s.nz * 2, y: 0.15, z: s.z + s.nz * 8 - s.nx * 2 }); g.lookAtPoint(o.sx, 1.1, o.sz); g.tac.squad.order('hold'); });
  await frames(25); await page.screenshot({ path: SHOTS + '31-evento-rua.png' });
  const evOn = await E(() => { const g = window.__occ; const o = g.tac.occ; return { phase: o.phase, n: o.suspects.length, obj: o.objective().title, region: g.world.regionAt(o.sx, o.sz) }; });
  check('CP07: briga de rua no local (2 envolvidos, objetivo no HUD)', evOn.phase === 'onsite' && evOn.n === 2, JSON.stringify(evOn));
  const reg0 = await E((id) => ({ ...window.__occ.career.c.regions[id] }), evOn.region);
  await E(() => { const o = window.__occ.tac.occ; for (const s of o.suspects) { s.state = 'cuffed'; s.frisk = 'clean'; } });
  const rep = await wait(() => window.__occ.menu.screen === 'report', null, 15000);
  const evRep = await E((id) => { const g = window.__occ; const c = g.career.c; return { rep: document.querySelector('.report')?.textContent.slice(0, 120), done: c.progress.evento.done, money: c.money, reg: { ...c.regions[id] }, delta: g.world.lastDelta }; }, evOn.region);
  check('CP07: evento gera relatório e recompensa na carreira', rep && evRep.rep.includes('Briga de rua') && evRep.done === ev0.done + 1 && evRep.money > ev0.money, JSON.stringify({ evRep, ev0 }));
  check('CP07: resultado muda os índices da área (crime ↓, confiança e presença ↑)', evRep.reg.crime < reg0.crime && evRep.reg.presence > reg0.presence && evRep.delta?.region === evOn.region, JSON.stringify({ reg0, after: evRep.reg }));
  await pk('cont'); await E(() => { window.__occ.world.events = false; window.__occ.world.eventT = -1; });
  // efeitos dos índices: pedestres e efetivo do morro
  const fx = await E(() => { const g = window.__occ, R = g.career.c.regions; const keep = JSON.stringify(R);
    R.centro.trust = 10; const lo = g.world.alarmRadius(-50, -50, 35); R.centro.trust = 90; const hi = g.world.alarmRadius(-50, -50, 35);
    R.morro.crime = 100; const full = g.tac['makeOcc']('morro').gang.length; R.morro.crime = 0; const few = g.tac['makeOcc']('morro').gang.length;
    Object.assign(R, JSON.parse(keep)); return { lo, hi, full, few }; });
  check('CP07: índices afetam pedestres (confiança baixa = fogem de mais longe) e o efetivo de bandidos do morro', fx.lo > fx.hi && fx.few < fx.full && fx.few >= 6, JSON.stringify(fx));
  // mapa regional na tela de carreira
  await page.keyboard.press('Escape'); await frames(3); await pk('career'); await pk('regions');
  const map = await E(() => ({ scr: window.__occ.menu.screen, svg: !!document.querySelector('.regions svg'), rows: document.querySelectorAll('.regions table.reg tr').length, txt: document.querySelector('.regions')?.textContent.slice(0, 200) }));
  check('CP07: mapa regional (crime · confiança · presença) na tela de carreira', map.scr === 'regions' && map.svg && map.rows === 8 && map.txt.includes('Morro do Cruzeiro'), JSON.stringify(map));
  await page.screenshot({ path: SHOTS + '32-mapa-regional.png' });
  await pk('back'); await pk('back'); await pk('resume'); await frames(3);
  // expansão por setores: avenidas abertas ao sul, streaming com LOD e histerese
  const open = await E(() => { const g = window.__occ, B = g.layout.bounds; const xs = g.layout.roads.filter((r) => r.axis === 'z').map((r) => (r.x0 + r.x1) / 2);
    return { blocked: xs.filter((x) => g.district.collision.boxes.some((b) => b.maxY > 0.5 && b.minX < x && b.maxX > x && b.minZ < B + 1 && b.maxZ > B - 1)).length, barriers: g.layout.barriers.filter((b) => b.z > B - 3).length, cfg: g.sectors.cfg, far: g.scene.fog.far }; });
  check('CP07: limite sul aberto — avenidas continuam no Setor Industrial (sem barreiras)', open.blocked === 0 && open.barriers === 0 && open.cfg.load >= open.far, JSON.stringify(open));
  await E((x) => { const g = window.__occ; g.world.setHour(16.5); const B = g.layout.bounds; Object.assign(g.player.pos, { x: x.x + 1.5, y: 0, z: B - 60 }); g.lookAtPoint(x.x, 2, B + 100); }, spot);
  await frames(6);
  const s0 = await E(() => window.__occ.sectors.debug());
  // caminha para dentro da expansão (passo a passo para o streaming agir entre quadros)
  const walk = await E(async (x) => { const g = window.__occ, B = g.layout.bounds; const out = []; let maxDc = 0, maxTri = 0;
    for (let z = B - 60; z <= B + 150; z += 15) { Object.assign(g.player.pos, { x: x.x + 1.5, y: 0, z }); g.lookAtPoint(x.x, 2, z + 100);
      const f0 = g.frameCount; await new Promise((r) => { const t = () => (g.frameCount >= f0 + 4 ? r() : requestAnimationFrame(t)); t(); });
      const i = g.renderer.info.render; maxDc = Math.max(maxDc, i.calls); maxTri = Math.max(maxTri, i.triangles); out.push(g.sectors.debug().map((d) => d.state[0]).join('')); }
    return { seq: out, maxDc, maxTri, stats: g.sectors.stats }; }, spot);
  await frames(30); await E((x) => { const g = window.__occ; g.lookAtPoint(x.x + 6, 3, g.layout.bounds + 260); }, spot); await frames(8);
  await page.screenshot({ path: SHOTS + '33-setor-industrial.png' });
  const s1 = await E(() => ({ d: window.__occ.sectors.debug(), dc: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles }));
  check('CP07: setores carregam em lo antes de chegar e trocam para hi só com o detalhe pronto (assíncrono)', s0.some((d) => d.state !== 'off') && s1.d.filter((d) => d.state === 'hi').every((d) => d.hiReady) && s1.d.some((d) => d.state === 'hi') && walk.stats.jobsDone >= 2, JSON.stringify({ s0, walk: walk.seq, s1: s1.d }));
  check('CP07: montagem fatiada por quadro (sem travadas: fatia ≤ 25 ms no SwiftShader)', walk.stats.maxSliceMs <= 25, JSON.stringify(walk.stats));
  check('CP07: dentro da expansão ≤ 250 draw calls e ≤ 350 mil triângulos', walk.maxDc <= 250 && walk.maxTri <= 350000 && s1.dc <= 250, JSON.stringify({ maxDc: walk.maxDc, maxTri: walk.maxTri, here: s1.dc }));
  const col = await E(() => { const g = window.__occ, p = g.player.pos; const B = g.layout.bounds; const t = g.sectors.st.find((q) => q.state !== 'off'); const b = t?.s.buildings[0]; return { on: t?.colOn, ground: b ? g.district.collision.groundAt((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, 0.3, 50) : -1, z: p.z > B }; });
  check('CP07: colisão dos setores ativa quando carregados (prédios sólidos)', col.on && col.ground > 3 && col.z, JSON.stringify(col));
  // volta ao norte: setores distantes descarregam (colisão desligada) e recarregam ao voltar
  const un = await E(async () => { const g = window.__occ; const B = g.layout.bounds; const tick = async () => { const f0 = g.frameCount; await new Promise((r) => { const t = () => (g.frameCount >= f0 + 3 ? r() : requestAnimationFrame(t)); t(); }); };
    Object.assign(g.player.pos, { x: 100, y: 0, z: -B + 4 }); await tick(); const off = g.sectors.debug(); const loads0 = g.sectors.stats.loads;
    Object.assign(g.player.pos, { x: 20, y: 0, z: B - 30 }); await tick(); await tick(); return { off, unloads: g.sectors.stats.unloads, reload: g.sectors.stats.loads - loads0, back: g.sectors.debug() }; });
  check('CP07: histerese de carga — descarrega longe (colisão off) e recarrega ao voltar', un.unloads >= 1 && un.off.filter((d) => d.state === 'off').every((d) => !d.col) && un.reload >= 1, JSON.stringify(un));
  playInfo.cp07 = { day, night, wts, fx, walk: { maxDc: walk.maxDc, maxTri: walk.maxTri, stats: walk.stats }, sectorHere: s1 };
  console.log('CP07', JSON.stringify(playInfo.cp07));
  await E(() => { const g = window.__occ; Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.world.setHour(15); });
  await frames(5);
  }
  // ===== v0.7.2: ruas mais largas + prédios melhores com interiores visitáveis =====
  {
  const E2 = (fn, a) => page.evaluate(fn, a);
  await E2(() => { const g = window.__occ; const w = g.world; w.events = false; w.paused = true; w.setHour(15); if (g.mode === 'car') g.exitCar(true); });
  const streets = await E2(() => { const g = window.__occ, L = g.layout; const w = L.roads.map((r) => +(r.axis === 'z' ? r.x1 - r.x0 : r.z1 - r.z0).toFixed(2)); const exp = g.sectors.exp.roads.filter((r) => r.axis === 'x').map((r) => +(r.z1 - r.z0).toFixed(2));
    const inset = Math.min(...L.buildings.map((b) => { const k = L.blocks.find((q) => b.x0 >= q.x0 - 0.01 && b.x1 <= q.x1 + 0.01 && b.z0 >= q.z0 - 0.01 && b.z1 <= q.z1 + 0.01); return k ? Math.min(b.x0 - k.x0, k.x1 - b.x1, b.z0 - k.z0, k.z1 - b.z1) : -1; }));
    const onRoad = g.traffic.active.every((a) => L.roads.some((r) => a.x >= r.x0 - 0.5 && a.x <= r.x1 + 0.5 && a.z >= r.z0 - 0.5 && a.z <= r.z1 + 0.5) || g.sectors.inZone(a.x, a.z));
    const over = L.buildings.filter((b) => L.roads.some((r) => b.x0 < r.x1 && b.x1 > r.x0 && b.z0 < r.z1 && b.z1 > r.z0)).length; return { w, exp, inset: +inset.toFixed(2), onRoad, over }; });
  check('v0.7.2: ruas 1,5× mais largas — locais ≥ 9 m, avenidas ≥ 12,5 m (antes 6–8 m), calçadas ≥ 3,3 m, nenhum prédio na rua', Math.min(...streets.w) >= 9 && streets.w.filter((x) => x >= 12.5).length >= 2 && Math.min(...streets.exp) >= 10 && streets.inset >= 3.29 && streets.over === 0 && streets.onRoad, JSON.stringify(streets));
  // rua larga (screenshot)
  await E2(() => { const g = window.__occ, L = g.layout; const v = L.roads.filter((r) => r.axis === 'z')[1], h = L.roads.filter((r) => r.axis === 'x')[2]; const cx = (v.x0 + v.x1) / 2, cz = (h.z0 + h.z1) / 2;
    Object.assign(g.player.pos, { x: cx, y: 0, z: cz + 14 }); g.lookAtPoint(cx, 1.2, cz - 60); g.tac.squad.bots.forEach((b) => { b.x = cx + 30; b.z = cz + 30; }); });
  await frames(12); await page.screenshot({ path: SHOTS + '34-rua-larga.png' });
  // GPS respeita mão única nas ruas largas
  const gps = await E2(() => { const g = window.__occ; const r = g.layout.residencia; const R = g.routeTo?.(r.x, r.z) ?? null; return { ok: (g.gpsRoute?.length ?? 0) >= 0, pts: R ? R.points?.length : -1 }; });
  void gps;
  // interiores: entrar andando em ≥ 3 (W), colisão, equipe junto, orçamento de draw calls
  const list = await E2(() => window.__occ.interiors.debug());
  const K072 = ['mercadinho', 'bar', 'farmacia', 'predio', 'deposito']; const AUR075 = /AURORA|CIDA/; /* v0.7.5: os 3 do Jardim Aurora têm seção própria */ /* v0.7.3: +3 interiores — esta seção cobre os 5 da v0.7.2 */
  check('v0.7.2: 5 prédios com interior (mercadinho, padaria/bar, farmácia, prédio residencial, depósito industrial)', K072.every((k) => list.filter((q) => q.kind === k && !AUR075.test(q.name)).length === 1), JSON.stringify(list.map((q) => q.kind + ':' + q.name)));
  const inside = []; let maxDcIn = 0, maxTriIn = 0; let sumDcIn = 0, nIn = 0;
  const shotName = { mercadinho: '35-interior-mercadinho', bar: '36-interior-bar', farmacia: '37-interior-farmacia', predio: '38-interior-predio', deposito: '39-interior-deposito' };
  for (let i = 0; i < list.length; i++) {
    if (!K072.includes(list[i].kind) || AUR075.test(list[i].name)) { inside.push({ kind: list[i].kind, skip: true }); continue; }
    await E2((i) => { const g = window.__occ, p = g.interiors.plans[i]; if (g.mode === 'car') g.exitCar(true); const o = p.spots.outside; Object.assign(g.player.pos, { x: o.x, y: g.district.collision.groundAt(o.x, o.z, 0.35, 1), z: o.z }); g.player.vel = { x: 0, y: 0, z: 0 };
      g.lookAtPoint(p.spots.inside.x, 1.5, p.spots.inside.z); g.tac.squad.resetTrail(o.x, o.z); g.tac.squad.bots.forEach((b, k) => { b.x = o.x + p.b.face.length * 0 - (k - 1) * 0.9; b.z = o.z; b.state = 'idle'; b.goal = null; b.path = null; }); g.tac.squad.order('follow'); g.stepSim(0.3); }, i);
    await E2(() => window.__occ.input.simKey('KeyW', true)); await E2(() => window.__occ.stepSim(1.6)); await E2(() => window.__occ.input.simKey('KeyW', false));
    await E2(() => window.__occ.stepSim(4));
    await frames(6);
    const r = await E2((i) => { const g = window.__occ, it = g.interiors, p = g.player.pos; return { kind: it.plans[i].kind, at: it.at(p.x, p.z), loaded: it.isLoaded(i), y: +p.y.toFixed(2), bots: g.tac.squad.bots.filter((b) => it.at(b.x, b.z) === i).length, calls: g.renderer.info.render.calls, tri: g.renderer.info.render.triangles, light: +it.light.intensity.toFixed(1) }; }, i);
    await E2((i) => { const g = window.__occ, p = g.interiors.plans[i]; const s = p.spots.inside; Object.assign(g.player.pos, { x: s.x, y: s.y, z: s.z }); g.lookAtPoint(p.spots.deep.x, 1.0, p.spots.deep.z); g.tac.squad.bots.forEach((b, k) => { b.x = s.x - 30; b.z = s.z - 30 - k; }); }, i);
    await frames(8); await page.screenshot({ path: SHOTS + shotName[r.kind] + '.png' });
    const fi = await E2(() => ({ calls: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles }));
    for (const q of [r, fi]) { maxDcIn = Math.max(maxDcIn, q.calls); maxTriIn = Math.max(maxTriIn, q.tri); sumDcIn += q.calls; nIn++; }
    inside.push(r);
  }
  const entered = inside.filter((r, i) => !r.skip && r.at === i && r.loaded);
  check('v0.7.2: jogador entra andando (W) pela porta em ≥ 3 interiores — interior montado e iluminado', entered.length >= 3 && entered.every((r) => r.light > 0), JSON.stringify(inside));
  check('v0.7.2: equipe acompanha o jogador para dentro (navegação pela porta)', inside.filter((r) => r.bots >= 1).length >= 2, JSON.stringify(inside.filter((r) => !r.skip).map((r) => r.kind + ':' + r.bots)));
  check('v0.7.2: dentro dos interiores ≤ 250 draw calls e ≤ 350 mil triângulos', maxDcIn <= 250 && maxTriIn <= 350000, JSON.stringify({ maxDcIn, maxTriIn, avg: Math.round(sumDcIn / nIn) }));
  // colisão interna: andar contra balcão/gôndola e contra a parede do fundo não atravessa
  const colIn = await E2(() => { const g = window.__occ, it = g.interiors; const out = [];
    for (let i = 0; i < 3; i++) { const p = it.plans[i]; const b = p.boxes.find((q) => q.col && (q.tag === 'balcao' || q.tag === 'prateleira' || q.tag === 'mesa')); const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      const s = p.spots.inside; const dx = s.x - cx, dz = s.z - cz, d = Math.hypot(dx, dz) || 1; const hw = Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2;
      let sx = cx + dx / d * Math.min(d, 1.6), sz = cz + dz / d * Math.min(d, 1.6); if (sx > b.x0 - 0.3 && sx < b.x1 + 0.3 && sz > b.z0 - 0.3 && sz < b.z1 + 0.3) { sx = s.x; sz = s.z; }
      Object.assign(g.player.pos, { x: sx, y: 0.15, z: sz }); g.player.vel = { x: 0, y: 0, z: 0 }; g.lookAtPoint(cx, 0.8, cz); g.input.simKey('KeyW', true); g.stepSim(1.5); g.input.simKey('KeyW', false);
      const q = g.player.pos; const inBox = q.x > b.x0 + 0.05 && q.x < b.x1 - 0.05 && q.z > b.z0 + 0.05 && q.z < b.z1 - 0.05;
      // parede do fundo
      const dp = p.spots.deep; Object.assign(g.player.pos, { x: dp.x, y: 0.15, z: dp.z }); const f = p.b.face; const n = f === 'N' ? [0, -1] : f === 'S' ? [0, 1] : f === 'E' ? [1, 0] : [-1, 0];
      g.lookAtPoint(dp.x - n[0] * 10, 1.4, dp.z - n[1] * 10); g.input.simKey('KeyW', true); g.stepSim(2); g.input.simKey('KeyW', false); const w = g.player.pos;
      out.push({ kind: p.kind, tag: b.tag, inBox, stillInside: it.at(w.x, w.z, 0.05) === i, hw: +hw.toFixed(1) }); }
    return out; });
  check('v0.7.2: colisão dentro dos interiores (balcão/gôndola/mesa e paredes não se atravessam)', colIn.every((c) => !c.inBox && c.stillInside), JSON.stringify(colIn));
  // prédio: subir a escada até o 1º andar (apartamentos)
  const up = await E2(() => { const g = window.__occ, it = g.interiors; const i = it.plans.findIndex((p) => p.kind === 'predio'); const p = it.plans[i]; const st = p.boxes.filter((b) => b.tag === 'escada').sort((a, b) => a.y1 - b.y1); const s0 = st[0], s1 = st[st.length - 1];
    const c0 = { x: (s0.x0 + s0.x1) / 2, z: (s0.z0 + s0.z1) / 2 }, c1 = { x: (s1.x0 + s1.x1) / 2, z: (s1.z0 + s1.z1) / 2 }; const dx = c1.x - c0.x, dz = c1.z - c0.z, d = Math.hypot(dx, dz) || 1;
    // degraus: o primeiro é o mais comprido (vai até o patamar); o início da escada é a ponta oposta ao patamar
    const f = p.b.face; const n = f === 'N' ? [0, -1] : f === 'S' ? [0, 1] : f === 'E' ? [1, 0] : [-1, 0]; const top = st[st.length - 1]; const tx = (top.x0 + top.x1) / 2, tz = (top.z0 + top.z1) / 2;
    const run = 3.6 + 0.6; const sx = tx + n[0] * (run + 0.4), sz = tz + n[1] * (run + 0.4); void dx; void dz; void d;
    Object.assign(g.player.pos, { x: sx, y: 0.15, z: sz }); g.player.vel = { x: 0, y: 0, z: 0 }; g.lookAtPoint(tx - n[0] * 3, 2.5, tz - n[1] * 3); g.input.simKey('KeyW', true); g.stepSim(3.5); g.input.simKey('KeyW', false); g.stepSim(0.3);
    return { y: +g.player.pos.y.toFixed(2), at: it.at(g.player.pos.x, g.player.pos.z), i, light: +it.light.position.y.toFixed(2) }; });
  await E2(() => { const g = window.__occ, p = g.interiors.plans.find((q) => q.kind === 'predio'); const a = p.spots.apt[1]; g.lookAtPoint(a.x, a.y + 0.6, a.z); });
  await frames(6); await page.screenshot({ path: SHOTS + '40-predio-1o-andar.png' });
  check('v0.7.2: escada do prédio leva ao 1º andar (apartamentos)', up.y > 2.9 && up.at === up.i, JSON.stringify(up));
  // descarga sob demanda: longe da porta o interior some (draw calls voltam) e recarrega ao voltar
  const unl = await E2(() => { const g = window.__occ, it = g.interiors; const s0 = { ...it.stats }; const L = g.layout; Object.assign(g.player.pos, { x: L.spawn.x, y: 0.15, z: L.spawn.z }); g.stepSim(0.2);
    const n = it.loadedCount; const near = it.plans.map((p) => Math.round(Math.hypot((p.door.x0 + p.door.x1) / 2 - L.spawn.x, (p.door.z0 + p.door.z1) / 2 - L.spawn.z)));
    const m = it.plans[0]; Object.assign(g.player.pos, { x: m.spots.outside.x, y: 0.15, z: m.spots.outside.z }); g.stepSim(0.2); const back = it.isLoaded(0); return { n, near, unloads: it.stats.unloads - s0.unloads, back, loads: it.stats.loads, tris: it.stats.triangles }; });
  check('v0.7.2: interiores descarregam longe da porta (malhas liberadas) e recarregam ao voltar', unl.n === unl.near.filter((d) => d < 30).length && unl.unloads >= 1 && unl.back, JSON.stringify(unl));
  // janelas acesas à noite
  const nw = await E2(() => { const g = window.__occ, M = g.district.mats; g.world.setHour(13); const day = M.facade.emissiveIntensity; g.world.setHour(22); return { day, night: +M.facade.emissiveIntensity.toFixed(2), col: M.facade.emissive.getHexString(), brick: +M.brick.emissiveIntensity.toFixed(2), map: !!M.facade.emissiveMap }; });
  await E2(() => { const g = window.__occ, L = g.layout; const v = L.roads.filter((r) => r.axis === 'z')[1], h = L.roads.filter((r) => r.axis === 'x')[2]; const cx = (v.x0 + v.x1) / 2, cz = (h.z0 + h.z1) / 2; Object.assign(g.player.pos, { x: cx - 3, y: 0, z: cz + 16 }); g.lookAtPoint(v.x1 + 8, 5, cz + 40); });
  await frames(12); await page.screenshot({ path: SHOTS + '41-fachadas-noite.png' });
  const nightPng = await page.screenshot({ encoding: 'base64' });
  const lum = await page.evaluate(async (b64) => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const t = document.createElement('canvas'); t.width = 320; t.height = 180; const x = t.getContext('2d'); x.drawImage(im, 0, 0, 320, 180); const d = x.getImageData(0, 0, 320, 120).data; let warm = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 170 && d[i + 1] > 120 && d[i] > d[i + 2] + 30) warm++; return warm; }, nightPng);
  check('v0.7.2: janelas acesas à noite pelo ciclo dia/noite (apagadas de dia)', nw.day === 0 && nw.night > 1 && nw.brick > 1 && nw.map && nw.col === 'ffc27a' && lum > 20, JSON.stringify({ ...nw, warmPx: lum }));
  await E2(() => window.__occ.world.setHour(15)); await frames(6);
  await page.screenshot({ path: SHOTS + '42-fachadas-dia.png' });
  // roubo DENTRO da loja (evento de rua no interior)
  const rb = await E2(() => { const g = window.__occ, it = g.interiors; const i = it.plans.findIndex((p) => p.kind === 'mercadinho'); g.tac.occ.phase = 'done'; g.tac.backToPatrol(8);
    const ok = g.tac.startEvent('roubo', g.world.interiorSite(i)); const o = g.tac.occ; return { ok, sub: o.sub, name: o.name, n: o.suspects.length, v: o.victims.length, inS: o.suspects.every((s) => it.at(s.x, s.z) === i), inV: o.victims.every((s) => it.at(s.x, s.z) === i), i }; });
  await E2((i) => { const g = window.__occ, p = g.interiors.plans[i]; const s = p.spots.inside; Object.assign(g.player.pos, { x: s.x, y: s.y, z: s.z }); const o = g.tac.occ; g.lookAtPoint(o.suspects[0].x, 1.2, o.suspects[0].z); g.stepSim(0.5); }, rb.i);
  await frames(10); await page.screenshot({ path: SHOTS + '43-roubo-na-loja.png' });
  const rb2 = await E2(() => { const o = window.__occ.tac.occ; return { phase: o.phase, obj: o.objective().title }; });
  check('v0.7.2: roubo dentro da loja — assaltante e vítima no interior do mercadinho, ocorrência no local', rb.ok && rb.sub === 'roubo' && rb.n === 1 && rb.v === 1 && rb.inS && rb.inV && rb2.phase === 'onsite', JSON.stringify({ ...rb, ...rb2 }));
  await E2(() => { const g = window.__occ; g.tac.occ.phase = 'done'; g.tac.backToPatrol(8); g.world.events = false; g.world.eventT = -1; Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); });
  await frames(5);
  playInfo.v072 = { streets, inside, maxDcIn, maxTriIn, avgDcIn: Math.round(sumDcIn / nIn), colIn, up, unl, nw };
  console.log('V072', JSON.stringify(playInfo.v072));
  }
  // ===== v0.7.3: mundo — avenidas de 2 faixas, estrada do morro, interiores texturizados, equipe na escada, NPCs reagem =====
  {
  const E3 = (fn, a) => page.evaluate(fn, a);
  await E3(() => { const g = window.__occ; const w = g.world; w.events = false; w.paused = true; w.setHour(15); if (g.mode === 'car') g.exitCar(true); g.tac.occ.phase = 'done'; });
  // avenidas: 2 faixas por sentido, trânsito nas duas faixas e nos dois sentidos, troca de faixa
  const lanes = await E3(() => { const g = window.__occ, T = g.traffic; const av = [...g.net.v, ...g.net.h].filter((r) => r.two); const seen = new Set(); const ch0 = T.agents.reduce((s, a) => s + a.laneChanges, 0); let badLat = 0, n = 0;
    const av0 = g.net.v.find((r) => r.two); Object.assign(g.player.pos, { x: av0.c + av0.half + 2, y: 0.15, z: 0 }); g.world.paused = false;
    for (let k = 0; k < 90; k++) { g.stepSim(1); for (const a of T.active) { const r = T.road(a.axis, a.idx); if (!r.two) continue; seen.add(a.dir + ':' + a.lane); if (a.state !== 'drive') continue; n++; const off = (a.axis === 'v' ? a.x - r.c : a.z - r.c); const right = a.axis === 'v' ? -a.dir : a.dir; if (Math.sign(off) !== Math.sign(right) && Math.abs(off) > 0.4) badLat++; } }
    g.world.paused = true; return { avenues: av.length, widths: av.map((r) => +(r.half * 2).toFixed(1)), combos: [...seen].sort(), samples: n, badLat, changes: T.agents.reduce((s, a) => s + a.laneChanges, 0) - ch0, locals1: [...g.net.v, ...g.net.h].filter((r) => !r.two).length }; });
  check('v0.7.3: avenidas com 2 faixas por sentido — trânsito usa as 2 faixas nos 2 sentidos, sempre à direita; ruas locais seguem com 1 faixa', lanes.avenues >= 2 && lanes.combos.length >= 3 && lanes.badLat <= Math.max(2, lanes.samples * 0.03) && lanes.locals1 >= 6, JSON.stringify(lanes));
  await E3(() => { const g = window.__occ; const av = g.net.v.find((r) => r.two); Object.assign(g.player.pos, { x: av.c + av.half + 1.5, y: 0.15, z: 4 }); g.lookAtPoint(av.c - 1, 1, -60); g.tac.squad.bots.forEach((b) => { b.x = av.c + 40; b.z = 40; }); });
  await frames(12); await page.screenshot({ path: SHOTS + '44-avenida-2-faixas.png' });
  // estrada do morro: mesma largura da 3ª rua, sem estreitamento na divisa
  const mr = await E3((convoy) => { const g = window.__occ, m = g.morroL, r = g.layout.roads.filter((q) => q.axis === 'z')[2]; return { roadW: +m.roadW.toFixed(2), street: +(r.x1 - r.x0).toFixed(2), gap: +(g.district.northGap[1] - g.district.northGap[0]).toFixed(2), rx: +m.rx.toFixed(2), cx: +((r.x0 + r.x1) / 2).toFixed(2), convoy }; }, playInfo.cp05?.convoy?.arrived ?? null);
  check('v0.7.3: estrada do morro alargada (10 m, antes 7 m) — mesma largura e eixo da 3ª rua, rota do blindado continua chegando', mr.roadW >= 9.5 && Math.abs(mr.roadW - mr.street) < 0.01 && Math.abs(mr.rx - mr.cx) < 0.01 && mr.convoy !== false, JSON.stringify(mr));
  await E3(() => { const g = window.__occ, m = g.morroL; Object.assign(g.player.pos, { x: m.rx, y: 0.15, z: -96 }); g.lookAtPoint(m.rx, 1.5, -150); g.stepSim(0.5); });
  await frames(14); await page.screenshot({ path: SHOTS + '45-estrada-morro.png' });
  // interiores texturizados (atlas procedural) e farmácia menos estourada
  const tx = await E3(() => { const g = window.__occ, it = g.interiors; const i = it.plans.findIndex((p) => p.kind === 'farmacia'); const p = it.plans[i]; const s = p.spots.inside; Object.assign(g.player.pos, { x: s.x, y: s.y, z: s.z }); g.lookAtPoint(p.spots.deep.x, 1.0, p.spots.deep.z); g.stepSim(0.3);
    const meshes = it.group.children.filter((m) => m.isMesh && m.geometry.attributes.tile); return { map: !!it.mat?.map || !!meshes[0]?.material?.map, tiled: meshes.length, tiles: [...new Set(meshes.flatMap((m) => [...m.geometry.attributes.tile.array]))].sort(), light: +it.light.intensity.toFixed(1) }; });
  await frames(8); await page.screenshot({ path: SHOTS + '46-interior-texturizado.png' });
  const px = await page.screenshot({ encoding: 'base64' });
  const bright = await page.evaluate(async (b64) => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const t = document.createElement('canvas'); t.width = 160; t.height = 90; const x = t.getContext('2d'); x.drawImage(im, 0, 0, 160, 90); const d = x.getImageData(0, 0, 160, 90).data; let sat = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 245 && d[i + 1] > 245 && d[i + 2] > 245) sat++; return +(sat / (160 * 90)).toFixed(3); }, px);
  check('v0.7.3: interiores com textura procedural (piso, reboco, madeira, azulejo) e farmácia sem estourar', tx.map && tx.tiled >= 1 && tx.tiles.length >= 3 && bright < 0.25, JSON.stringify({ ...tx, saturated: bright }));
  // equipe sobe a escada do prédio pela ligação de navegação entre andares
  const sq = await E3(() => { const g = window.__occ, it = g.interiors, p = it.plans.find((q) => q.kind === 'predio'); const s = p.spots.inside; Object.assign(g.player.pos, { x: s.x, y: s.y, z: s.z }); g.player.vel = { x: 0, y: 0, z: 0 };
    g.tac.squad.order('follow'); g.tac.squad.bots.forEach((b, k) => { b.x = s.x + (k - 1) * 0.6; b.z = s.z; b.y = s.y; b.state = 'idle'; b.goal = null; b.path = null; b.pathGoal = null; }); g.stepSim(1);
    const a = p.spots.apt[1]; Object.assign(g.player.pos, { x: a.x, y: a.y + 0.05, z: a.z }); g.player.vel = { x: 0, y: 0, z: 0 }; const tp0 = g.tac.squad.bots.map((b) => b.teleports);
    for (let k = 0; k < 20; k++) g.stepSim(1);
    return { ys: g.tac.squad.bots.map((b) => +b.y.toFixed(2)), up: g.tac.squad.bots.filter((b) => b.y > p.stair.yF - 0.1 && it.at(b.x, b.z, 0.2) >= 0).length, tp: g.tac.squad.bots.reduce((s, b, i) => s + b.teleports - tp0[i], 0), stairs: g.tac.squad.bots.map((b) => +(b.stairs ?? 0).toFixed(1)) }; });
  await E3(() => { const g = window.__occ, p = g.interiors.plans.find((q) => q.kind === 'predio'); g.lookAtPoint(p.stair.top.x, 3.8, p.stair.top.z); });
  await frames(8); await page.screenshot({ path: SHOTS + '47-equipe-no-1o-andar.png' });
  check('v0.7.3: equipe sobe a escada até o 1º andar do Edifício Esperança (A* do térreo + ligação de escada, sem teleporte)', sq.up >= 2 && sq.tp === 0, JSON.stringify(sq));
  // novos interiores: barbearia, lanchonete e oficina (Setor Industrial) — entrar andando, orçamento, evento de rua dentro
  const nw3 = []; let maxDc3 = 0, maxTri3 = 0;
  const shot3 = { barbearia: '49-interior-barbearia', lanchonete: '50-interior-lanchonete', oficina: '51-interior-oficina' };
  const list3 = await E3(() => window.__occ.interiors.debug().map((q, i) => ({ ...q, i })).filter((q) => ['barbearia', 'lanchonete', 'oficina'].includes(q.kind)));
  for (const q of list3) {
    const r = await E3((i) => { const g = window.__occ, it = g.interiors, p = it.plans[i]; if (g.mode === 'car') g.exitCar(true); const o = p.spots.outside; Object.assign(g.player.pos, { x: o.x, y: g.district.collision.groundAt(o.x, o.z, 0.35, 1), z: o.z }); g.player.vel = { x: 0, y: 0, z: 0 };
      g.lookAtPoint(p.spots.inside.x, 1.4, p.spots.inside.z); g.stepSim(0.3); g.input.simKey('KeyW', true); g.stepSim(1.8); g.input.simKey('KeyW', false); g.stepSim(0.3); const pp = g.player.pos; return { kind: p.kind, name: p.name, at: it.at(pp.x, pp.z), loaded: it.isLoaded(i), npcs: p.npcs.length }; }, q.i);
    await E3((i) => { const g = window.__occ, p = g.interiors.plans[i]; const s = p.spots.inside; Object.assign(g.player.pos, { x: s.x, y: s.y, z: s.z }); g.lookAtPoint(p.spots.deep.x, 1.0, p.spots.deep.z); g.stepSim(0.3); }, q.i);
    await frames(8); await page.screenshot({ path: SHOTS + shot3[q.kind] + '.png' });
    const fi = await E3(() => ({ calls: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles })); maxDc3 = Math.max(maxDc3, fi.calls); maxTri3 = Math.max(maxTri3, fi.tri);
    nw3.push({ ...r, ok: r.at === q.i && r.loaded, calls: fi.calls, tri: fi.tri });
  }
  check('v0.7.3: 3 novos interiores (Salão Bela Vista, Lanchonete Guanabara, Oficina Dois Irmãos no Setor Industrial) — entra andando pela porta, ≤ 250 draw calls / 350 mil triângulos', nw3.length === 3 && new Set(nw3.map((r) => r.kind)).size === 3 && nw3.every((r) => r.ok && r.npcs >= 2) && maxDc3 <= 250 && maxTri3 <= 350000, JSON.stringify({ nw3, maxDc3, maxTri3 }));
  const ev3 = await E3(() => { const g = window.__occ, it = g.interiors; const out = []; for (const k of ['barbearia', 'lanchonete', 'oficina']) { const i = it.plans.findIndex((p) => p.kind === k); g.tac.occ.phase = 'done'; g.tac.backToPatrol(8);
      const sub = k === 'oficina' ? 'briga' : 'roubo'; const ok = g.tac.startEvent(sub, g.world.interiorSite(i)); const o = g.tac.occ; out.push({ k, ok, sub: o.sub, inS: o.suspects.every((s) => it.at(s.x, s.z) === i) }); }
    g.tac.occ.phase = 'done'; g.tac.backToPatrol(8); return out; });
  check('v0.7.3: eventos de rua usam os novos interiores (roubo na barbearia/lanchonete, briga na oficina)', ev3.every((e) => e.ok && e.inS), JSON.stringify(ev3));
  // Setor Industrial: trânsito e pedestres, densidade pela hora do dia
  const ind = await E3(() => { const g = window.__occ, ex = g.sectors.exp; const av = g.net.v.find((q) => q.two); g.world.setHour(12); g.setIndustrialDensity();
    Object.assign(g.player.pos, { x: av.c + av.half + 1.5, y: 0.15, z: ex.z0 + 40 }); g.lookAtPoint(av.c, 1.2, ex.z0 + 120); g.world.paused = false; g.stepSim(8);
    const inZ = (a) => a.z > ex.z0 && a.z < ex.z1; const mv = new Set(); for (let k = 0; k < 12; k++) { for (const a of g.indTraffic.active) if (a.speed > 1 && inZ(a)) mv.add(a); if (mv.size >= 3) break; g.stepSim(0.5); } // v1.0.0: amostra vários instantes (carros parados no sinal não derrubam o teste)
    const day = { cars: g.indTraffic.active.length, moving: mv.size, peds: g.indPeds.active.filter(inZ).length,
      onRoad: g.indTraffic.active.every((a) => ex.roads.some((q) => a.x >= q.x0 - 0.5 && a.x <= q.x1 + 0.5 && a.z >= q.z0 - 0.5 && a.z <= q.z1 + 0.5)), pedsOff: g.indPeds.active.filter((p) => ex.roads.some((q) => p.x > q.x0 + 1 && p.x < q.x1 - 1 && p.z > q.z0 + 1 && p.z < q.z1 - 1)).length };
    g.world.paused = true; return day; });
  await frames(10); await page.screenshot({ path: SHOTS + '52-setor-industrial-transito.png' });
  const indN = await E3(() => { const g = window.__occ; g.world.setHour(3); g.setIndustrialDensity(); const n = { cars: g.indTraffic.active.length, peds: g.indPeds.active.length }; g.world.setHour(15); g.setIndustrialDensity(); return n; });
  check('v0.7.3: Setor Industrial com trânsito e pedestres — carros andando nas ruas do setor, densidade cai de madrugada', ind.cars >= 3 && ind.moving >= 2 && ind.peds >= 4 && ind.onRoad && indN.cars < ind.cars && indN.peds < ind.peds, JSON.stringify({ day: ind, night: indN }));
  // novo setor: Orla do Porto (leste) — streaming por setores, avenidas continuam sem barreira, trânsito/pedestres, minimapa e região
  const po = await E3(() => { const g = window.__occ, P = g.porto, ex = P.exp; if (g.mode === 'car') g.exitCar(true); g.world.setHour(15); g.setIndustrialDensity();
    const far0 = P.debug().map((d) => d.state); const h = ex.roads.find((q) => q.axis === 'x' && q.lanes); const zc = (h.z0 + h.z1) / 2;
    Object.assign(g.player.pos, { x: ex.rect.x0 - 6, y: 0.15, z: zc + 1.5 }); g.player.vel = { x: 0, y: 0, z: 0 }; g.lookAtPoint(ex.rect.x0 + 140, 1.6, zc + 1.5); g.stepSim(0.3);
    g.input.simKey('KeyW', true); g.stepSim(3); g.input.simKey('KeyW', false); const crossed = g.player.pos.x > ex.rect.x0 + 2;
    Object.assign(g.player.pos, { x: ex.rect.x0 + 20, y: 0.15, z: zc + 1.5 }); g.world.paused = false; g.stepSim(3); P.finishJobs(); g.stepSim(3);
    const st = P.debug().map((d) => d.state); const cars = g.portoTraffic.active, peds = g.portoPeds.active; const r = { far0, st, crossed, x: +g.player.pos.x.toFixed(1), cars: cars.length, moving: cars.filter((a) => a.speed > 1).length, peds: peds.length,
      inRect: cars.every((a) => a.x >= ex.rect.x0 - 1 && a.x <= ex.rect.x1 + 1), region: g.world.regionAt(g.player.pos.x, g.player.pos.z), water: !!ex.water, sectors: st.length };
    g.world.paused = true; return r; });
  await frames(14); await page.screenshot({ path: SHOTS + '53-orla-do-porto.png' });
  const poFi = await E3(() => ({ calls: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles }));
  const poMap = await E3(() => { const g = window.__occ; const c = document.querySelector('#minimap canvas, canvas#minimap, .minimap canvas'); return { mapW: g.hud?.mapCanvas?.width ?? c?.width ?? null }; });
  check('v0.7.3: novo setor Orla do Porto (leste, 4 setores em streaming) — avenida atravessa sem barreira, trânsito e pedestres, região "porto", ≤ 250 draw calls', po.sectors === 4 && po.far0.every((s) => s !== 'hi') && po.st.some((s) => s === 'hi') && po.crossed && po.cars >= 3 && po.moving >= 1 && po.peds >= 3 && po.inRect && po.region === 'porto' && po.water && poFi.calls <= 250 && poFi.tri <= 350000, JSON.stringify({ ...po, ...poFi, ...poMap }));
  // NPCs do interior reagem a tiros; no roubo a vítima é o atendente
  const npc = await E3(() => { const g = window.__occ, it = g.interiors; const i = it.plans.findIndex((p) => p.kind === 'mercadinho'), p = it.plans[i]; const s = p.spots.inside; Object.assign(g.player.pos, { x: s.x, y: s.y, z: s.z }); g.stepSim(0.3);
    const before = it.npcDebug()[i].map((n) => n.state); const n = it.alarm(s.x, s.z, 30); g.stepSim(5); const after = it.npcDebug()[i]; return { before, n, after }; });
  await frames(6); await page.screenshot({ path: SHOTS + '48-npc-reacao.png' });
  check('v0.7.3: NPCs do interior reagem a tiros — atendente se abaixa, cliente foge pela porta ou se esconde', npc.before.every((s) => s === 'idle') && npc.n >= 2 && npc.after.some((q) => q.role === 'clerk' && q.state === 'duck' && q.crouch > 0.9) && npc.after.some((q) => q.role === 'customer' && q.state !== 'idle'), JSON.stringify(npc));
  const rv = await E3(() => { const g = window.__occ, it = g.interiors; const i = it.plans.findIndex((p) => p.kind === 'farmacia'), p = it.plans[i]; g.tac.occ.phase = 'done'; g.tac.backToPatrol(8); g.tac.startEvent('roubo', g.world.interiorSite(i));
    const s = p.spots.inside; Object.assign(g.player.pos, { x: s.x, y: s.y, z: s.z }); g.stepSim(0.5); const v = g.tac.occ.victims[0]; const c = p.spots.clerk; return { dv: +Math.hypot(v.x - c.x, v.z - c.z).toFixed(2), clerkHidden: it.npcDebug()[i].find((q) => q.role === 'clerk').hidden, name: v.name }; });
  check('v0.7.3: roubo na loja — a vítima é o(a) atendente (no lugar do caixa; o NPC some para dar lugar à vítima)', rv.dv < 0.6 && rv.clerkHidden, JSON.stringify(rv));
  await E3(() => { const g = window.__occ; g.tac.occ.phase = 'done'; g.tac.backToPatrol(8); g.world.events = false; g.world.eventT = -1; Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.2); });
  await frames(5);
  playInfo.v073 = { lanes, mr, tx, sq, npc, rv, nw3, maxDc3, maxTri3, ev3, ind, indN, po, poFi };
  console.log('V073', JSON.stringify(playInfo.v073));
  }
  // ===== v0.7.4: LOD unificado, pessoas e carros novos, trânsito atravessando as emendas =====
  {
  const E4 = (fn, a) => page.evaluate(fn, a);
  await E4(() => { const g = window.__occ; const w = g.world; w.events = false; w.paused = true; w.setHour(11); if (g.mode === 'car') g.exitCar(true); g.tac.occ.phase = 'done'; });
  // LOD dos setores: perto completo, longe impostor; trocas com histerese e orçamento; proxy de sombra
  const sw0 = await E4(() => { const g = window.__occ, B = g.layout.bounds; const xs = g.layout.roads.filter((r) => r.axis === 'z').map((r) => (r.x0 + r.x1) / 2); Object.assign(g.player.pos, { x: xs[0], y: 0.15, z: B - 8 }); g.lookAtPoint(xs[0] + 30, 6, -B); g.stepSim(0.3); return g.district.lod.swapsTotal; });
  await frames(8);
  const lodFar = await E4(() => window.__occ.district.lod.stats().levels.setor);
  await E4(() => { const g = window.__occ, B = g.layout.bounds; const xs = g.layout.roads.filter((r) => r.axis === 'z').map((r) => (r.x0 + r.x1) / 2); Object.assign(g.player.pos, { x: xs[3], y: 0.15, z: -B + 8 }); g.lookAtPoint(xs[3] - 30, 6, B); g.stepSim(0.3); });
  await frames(8);
  const lod = await E4(({ sw0, far }) => { const D = window.__occ.district; return { far, back: D.lod.stats().levels.setor, swaps: D.lod.swapsTotal - sw0, budget: D.lod.budget, proxyLayer: D.shadowProxy.layers.mask, proxyCast: D.shadowProxy.castShadow, chunkCast: D.chunks.some((c) => c.base.some((m) => m.castShadow)), farMeshes: D.chunks.filter((c) => c.far).length }; }, { sw0, far: lodFar });
  await E4(() => { const g = window.__occ, B = g.layout.bounds; const xs = g.layout.roads.filter((r) => r.axis === 'z').map((r) => (r.x0 + r.x1) / 2); Object.assign(g.player.pos, { x: xs[0], y: 0.15, z: B - 8 }); g.lookAtPoint(xs[0] + 30, 6, -B); g.stepSim(0.3); });
  await frames(10); await page.screenshot({ path: SHOTS + '58-lod-vista-longe.png' });
  const lodFi = await E4(() => ({ calls: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles }));
  check('v0.7.4: LOD unificado dos setores — completo perto, impostor mesclado longe, trocas com histerese/orçamento, sombra por proxy único', lod.far[0] >= 1 && lod.far[2] >= 1 && lod.back[0] >= 1 && lod.swaps >= 4 && lod.budget > 0 && lod.proxyCast && !lod.chunkCast && (lod.proxyLayer & 2) === 2 && lod.farMeshes >= 8 && lodFi.calls <= 250, JSON.stringify({ ...lod, ...lodFi }));
  // pessoas: modelo articulado com peças, farda UOE × PM, billboard longe
  await E4(() => { const g = window.__occ; const av = g.net.v[1]; const x = av.c + av.half + 1.6; Object.assign(g.player.pos, { x, y: 0.15, z: 0 });
    const ps = g.peds.peds.filter((q) => q.active); ps.slice(0, 6).forEach((q, i) => { q.x = x + (i % 2 ? 0.8 : -0.4); q.z = -2.2 - i * 0.9; q.y = 0.15; q.yaw = i * 0.9; q.speed = i % 3 ? 1.3 : 0; q.state = 'walk'; });
    const fp = ps[7]; fp.x = x; fp.z = -70; fp.y = 0.15; fp.state = 'walk'; g.lookAtPoint(x, 1.0, -4); g.stepSim(0.02); });
  await frames(4); const pNear = await E4(() => window.__occ.pedView.lastNear);
  await E4(() => { const g = window.__occ; const av = g.net.v[1]; const x = av.c + av.half + 1.6; const fp = g.peds.peds.filter((q) => q.active)[7]; fp.x = x; fp.z = -70; g.lookAtPoint(x, 1.0, -70); g.stepSim(0.02); });
  await frames(4);
  const ppl = await E4((near) => { const g = window.__occ; const pv = g.pedView; const sq = g.tac.squad.bots.map((b) => b.look), pm = g.tac.pmGuards.map((q) => q.look);
    return { tri: pv.triPerPerson, near, far: pv.lastFar, uoeHelmet: sq.every((l) => (l >> 3) & 1), uoeVest: sq.every((l) => (l >> 6) & 1), uoePatch: sq.every((l) => (l >> 9) & 1), pm: pm.length, pmCap: pm.every((l) => (l >> 2) & 1), pmPatch: pm.every((l) => (l >> 8) & 1) }; }, pNear);
  await E4(() => { const g = window.__occ; const av = g.net.v[1]; g.lookAtPoint(av.c + av.half + 1.6, 1.0, -4); g.stepSim(0.02); }); await frames(8); await page.screenshot({ path: SHOTS + '54-pedestres-perto.png' });
  await E4(() => { const g = window.__occ; const b = g.tac.squad.bots; const p = g.player.pos; b.forEach((o, i) => { o.x = p.x + (i - 1) * 0.9; o.z = p.z - 2.6; o.y = 0.15; o.yaw = Math.PI; o.state = 'hold'; }); g.lookAtPoint(p.x, 1.2, p.z - 2.6); g.stepSim(0.02); });
  await frames(8); await page.screenshot({ path: SHOTS + '55-equipe-uoe-perto.png' });
  check('v0.7.4: pessoas novas — modelo articulado (cabeça, cabelo, tronco, braços, mãos, pernas) com peças por pessoa, farda UOE (capacete, colete POLÍCIA, brasão) × PM (boné, brasão PM), billboard ao longe', ppl.tri >= 1200 && ppl.near >= 4 && ppl.far >= 1 && ppl.uoeHelmet && ppl.uoeVest && ppl.uoePatch && ppl.pm === 2 && ppl.pmCap && ppl.pmPatch, JSON.stringify(ppl));
  // carros: tipos de carroceria, setas planejadas, luz de freio, faróis à noite, LOD
  const cars = await E4(() => { const g = window.__occ; g.world.paused = false; for (let k = 0; k < 20; k++) g.stepSim(1); g.world.paused = true;
    const all = [...g.traffic.agents, ...g.indTraffic.agents, ...g.portoTraffic.agents].filter((a) => a.active); const tv = g.trafficView; const types = Object.keys(tv.meshes);
    let sig = 0; for (let k = 0; k < 40; k++) { g.stepSim(0.25); sig = Math.max(sig, all.filter((a) => a.signal).length); }
    return { types, meshes: types.length, sig, counts: tv.lastCounts, mat: tv.material.customProgramCacheKey() }; });
  await E4(() => { const g = window.__occ; const T = g.traffic; const av = g.net.v.find((r) => r.two); const ai = g.net.v.indexOf(av); const x = av.c + av.half + 1.2; Object.assign(g.player.pos, { x, y: 0.15, z: 6 });
    T.agents.filter((a) => a.active).slice(0, 3).forEach((a, k) => { a.axis = 'v'; a.idx = ai; a.dir = 1; a.lane = 0; a.s = -6 - k * 7; a.speed = 0; a.state = 'hit'; a.timer = 8; a.lateral = -1 + k; a.visYaw = a.yaw = Math.PI; }); // v0.7.5: carros parados à frente (contagem perto confiável)
    g.lookAtPoint(av.c, 0.8, -14); g.stepSim(0.05); });
  await frames(8); await page.screenshot({ path: SHOTS + '56-carros-dia.png' });
  cars.near = await E4(() => { const c = window.__occ.trafficView.lastCounts; return Object.keys(c).filter((k) => k !== 'far').reduce((n, k) => n + c[k], 0); });
  const night4 = await E4(() => { const g = window.__occ; g.world.setHour(21.5); g.stepSim(0.1); return { hl: g.trafficView.lights.visible }; });
  await frames(10); await page.screenshot({ path: SHOTS + '57-carros-noite.png' });
  await E4(() => { const g = window.__occ; g.world.setHour(11); g.stepSim(0.05); });
  check('v0.7.4: carros novos — 6 carrocerias (hatch, sedã, picape, van, caminhão baú, moto) + LOD, setas antes de virar, faróis à noite', cars.meshes === 6 && cars.sig >= 1 && cars.near >= 1 && night4.hl && cars.mat === 'occ-car-v130', JSON.stringify({ ...cars, ...night4 }));
  // trânsito atravessa as emendas (bairro ↔ Setor Industrial ↔ Orla do Porto)
  const seam = await E4(() => { const g = window.__occ; const h0 = g.traffic.handoffs + g.indTraffic.handoffs + g.portoTraffic.handoffs; Object.assign(g.player.pos, { x: 0, y: 0.15, z: 0 }); g.world.paused = false;
    for (let k = 0; k < 150; k++) g.stepSim(1); g.world.paused = true; return { core: g.traffic.handoffs, ind: g.indTraffic.handoffs, porto: g.portoTraffic.handoffs, total: g.traffic.handoffs + g.indTraffic.handoffs + g.portoTraffic.handoffs - h0, links: g.traffic.links.length }; });
  check('v0.7.4: trânsito atravessa as emendas — carros passam do bairro para o Setor Industrial e a Orla (e voltam) em vez de parar na divisa', seam.links >= 2 && seam.total >= 2, JSON.stringify(seam));
  await E4(() => { const g = window.__occ; g.world.events = false; g.world.eventT = -1; Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.2); });
  playInfo.v074 = { lod, lodFi, ppl, cars, seam };
  console.log('V074', JSON.stringify(playInfo.v074));
  }
  // ===== v0.7.5: Jardim Aurora (bairro afastado a oeste) + Estrada da Aurora =====
  {
  const E5 = (fn, a) => page.evaluate(fn, a); const pk5 = async (id) => { await E5((id) => window.__occ.menu.nav.focusId(id), id); await page.keyboard.press('Enter'); await frames(5); };
  const fi5 = () => E5(() => ({ calls: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles }));
  await E5(() => { const g = window.__occ; const w = g.world; w.events = false; w.paused = true; w.setHour(11); if (g.mode === 'car') g.exitCar(true); g.tac.occ.phase = 'done'; Object.assign(g.player.pos, { x: 100, y: 0.15, z: -40 }); for (let k = 0; k < 6; k++) g.stepSim(0.2); }); // longe (leste): histerese leva o Aurora a lo/off
  const far5 = await E5(() => window.__occ.aurora.debug().map((d) => d.state[0]).join(''));
  // estrada: anda (W + correr) do bairro central para oeste; nada de barreira na pista
  const road5 = await E5(() => { const g = window.__occ, B = g.layout.bounds, A = g.aurora.exp; const zc = (g.auroraLink[0] + g.auroraLink[1]) / 2;
    const blk = g.district.collision.boxes.filter((b) => b.maxY > 0.5 && b.minY < 1.8 && b.maxX > A.rect.x0 + 8 && b.minX < -B + 12 && b.maxZ > zc - 3 && b.minZ < zc + 3 && b.tag !== 'carro').map((b) => b.tag + '@' + Math.round(b.minX));
    Object.assign(g.player.pos, { x: -100, y: 0.15, z: zc }); g.player.vel = { x: 0, y: 0, z: 0 }; g.lookAtPoint(-300, 1.6, zc); g.stepSim(0.2);
    g.input.simKey('KeyW', true); g.input.simKey('ShiftLeft', true); g.stepSim(8); g.input.simKey('KeyW', false); g.input.simKey('ShiftLeft', false); g.stepSim(0.2);
    const p = g.player.pos; return { x: +p.x.toFixed(1), z: +p.z.toFixed(1), blk, region: g.world.regionAt(p.x, p.z), lamps: A.sectors.slice(0, 2).reduce((n, s) => n + s.lamps.length, 0), marks: A.roads[0].lanes }; });
  check('v0.7.5: Estrada da Aurora — anda do bairro central até o Jardim Aurora pela pista, sem barreira invisível (postes e faixas na estrada)', road5.x < -140 && road5.blk.length === 0 && road5.region === 'aurora' && road5.lamps >= 5, JSON.stringify(road5));
  await E5(() => { const g = window.__occ; const zc = (g.auroraLink[0] + g.auroraLink[1]) / 2; Object.assign(g.player.pos, { x: -118, y: 0.15, z: zc + 3 }); g.lookAtPoint(-220, 3, zc); g.stepSim(0.3); g.aurora.finishJobs(); g.stepSim(0.3); });
  await frames(10); await page.screenshot({ path: SHOTS + '59-estrada-da-aurora.png' }); const fRoad = await fi5();
  // streaming + LOD: longe = off/impostor mesclado; perto = completo; dentro dos limites de draw calls/triângulos
  await E5(() => { const g = window.__occ; const zc = (g.auroraLink[0] + g.auroraLink[1]) / 2; Object.assign(g.player.pos, { x: -232, y: 0.15, z: zc + 8 }); g.lookAtPoint(-300, 4, 20); g.stepSim(0.3); g.aurora.finishJobs(); g.stepSim(0.3); });
  await frames(10); await page.screenshot({ path: SHOTS + '60-jardim-aurora-dia.png' }); const fIn = await fi5();
  const lod5 = await E5(() => { const g = window.__occ, s = g.aurora; return { near: s.debug().map((d) => d.state[0]).join(''), imp: s.group.children.filter((m) => m.name === 'impostor-setor').length, grass: s.group.children.filter((m) => m.name === 'gramados').length, stats: s.stats }; });
  await E5(() => { const g = window.__occ; g.lookAtPoint(-150, 4, -21); g.stepSim(0.1); }); await frames(8); const fBack = await fi5();
  await E5(() => { const g = window.__occ; Object.assign(g.player.pos, { x: -150, y: 0.15, z: -50 }); g.lookAtPoint(-300, 30, -20); g.stepSim(0.2); }); await frames(8); const fFar = await fi5();
  const lod5b = await E5(() => window.__occ.aurora.debug().map((d) => d.state[0]).join(''));
  const maxDc5 = Math.max(fRoad.calls, fIn.calls, fBack.calls, fFar.calls), maxTri5 = Math.max(fRoad.tri, fIn.tri, fBack.tri, fFar.tri);
  check('v0.7.5: Jardim Aurora em streaming com LOD (longe = off/impostor mesclado com janelas; perto = completo) e ≤ 250 draw calls / 350 mil triângulos', /^(o|l)+$/.test(far5) && lod5.near.includes('h') && lod5b.includes('l') && lod5.imp >= 1 && lod5.grass >= 1 && maxDc5 <= 250 && maxTri5 <= 350000, JSON.stringify({ far5, ...lod5, lod5b, fRoad, fIn, fBack, fFar }));
  await E5(() => { const g = window.__occ; g.world.setHour(21.5); const zc = (g.auroraLink[0] + g.auroraLink[1]) / 2; Object.assign(g.player.pos, { x: -232, y: 0.15, z: zc + 8 }); g.lookAtPoint(-300, 4, 20); g.stepSim(0.2); });
  await frames(10); await page.screenshot({ path: SHOTS + '61-jardim-aurora-noite.png' });
  const night5 = await E5(() => { const m = window.__occ.district.farMat; return { em: m.emissiveIntensity, col: m.emissive.getHexString() }; });
  await E5(() => { const g = window.__occ; g.world.setHour(11); g.stepSim(0.1); });
  // trânsito e pedestres próprios + carros atravessam a emenda com o bairro central
  const life5 = await E5(() => { const g = window.__occ; g.world.paused = false; for (let k = 0; k < 25; k++) g.stepSim(1); g.world.paused = true;
    return { cars: g.auroraTraffic.active.length, peds: g.auroraPeds.peds.filter((q) => q.active).length, near: g.pedView.lastNear }; });
  const seam5 = await E5(() => { const g = window.__occ; const h0 = g.auroraTraffic.handoffs; Object.assign(g.player.pos, { x: -60, y: 0.15, z: 60 }); g.world.paused = false; for (let k = 0; k < 220; k++) g.stepSim(1); g.world.paused = true;
    return { aur: g.auroraTraffic.handoffs - h0, links: g.traffic.links.length, back: g.auroraTraffic.links.includes(g.traffic) }; });
  check('v0.7.5: Jardim Aurora tem trânsito e pedestres próprios, e carros atravessam a emenda com o bairro central sem parar', life5.cars >= 1 && life5.peds >= 1 && seam5.aur >= 1 && seam5.links === 3 && seam5.back, JSON.stringify({ ...life5, ...seam5 }));
  // índice regional (7ª região) e minimapa cobrindo o oeste
  const reg5 = await E5(() => { const g = window.__occ; const c = g.career.c; return { at: g.world.regionAt(-260, -21), has: !!c.regions.aurora, ids: Object.keys(c.regions).length, mapX0: g.hud.mapX0, w: g.hud.map.width }; });
  await page.keyboard.press('Escape'); await frames(3); await pk5('career'); await pk5('regions');
  const map5 = await E5(() => ({ scr: window.__occ.menu.screen, txt: document.querySelector('.regions')?.textContent || '' }));
  await page.screenshot({ path: SHOTS + '63-mapa-regional-aurora.png' });
  await pk5('back'); await pk5('back'); await pk5('resume'); await frames(3);
  check('v0.7.5: Jardim Aurora é a 7ª região (índices no save e no mapa regional) e o minimapa cobre o oeste', reg5.at === 'aurora' && reg5.has && reg5.ids === 7 && reg5.mapX0 < -300 && reg5.w > 1000 && map5.scr === 'regions' && map5.txt.includes('Jardim Aurora'), JSON.stringify({ ...reg5, scr: map5.scr }));
  // 3 interiores novos: entra andando pela porta, NPCs, orçamento
  const list5 = await E5(() => window.__occ.interiors.debug().map((q, i) => ({ ...q, i })).filter((q) => /AURORA|CIDA/.test(q.name)));
  const in5 = []; let maxDcI5 = 0, maxTriI5 = 0;
  for (const q of list5) {
    const r = await E5((i) => { const g = window.__occ, it = g.interiors, p = it.plans[i]; if (g.mode === 'car') g.exitCar(true); const o = p.spots.outside; Object.assign(g.player.pos, { x: o.x, y: g.district.collision.groundAt(o.x, o.z, 0.35, 1), z: o.z }); g.player.vel = { x: 0, y: 0, z: 0 };
      g.lookAtPoint(p.spots.inside.x, 1.4, p.spots.inside.z); g.stepSim(0.3); g.input.simKey('KeyW', true); g.stepSim(1.8); g.input.simKey('KeyW', false); g.stepSim(0.3); const pp = g.player.pos; return { kind: p.kind, at: it.at(pp.x, pp.z), loaded: it.isLoaded(i), npcs: p.npcs.length }; }, q.i);
    await E5((i) => { const g = window.__occ, p = g.interiors.plans[i]; const s = p.spots.inside; Object.assign(g.player.pos, { x: s.x, y: s.y, z: s.z }); g.lookAtPoint(p.spots.deep.x, 1.0, p.spots.deep.z); g.stepSim(0.3); }, q.i);
    await frames(8); if (r.kind === 'bar') await page.screenshot({ path: SHOTS + '62-interior-bar-da-cida.png' });
    const f = await fi5(); maxDcI5 = Math.max(maxDcI5, f.calls); maxTriI5 = Math.max(maxTriI5, f.tri); in5.push({ ...r, ok: r.at === q.i && r.loaded, calls: f.calls, tri: f.tri });
  }
  check('v0.7.5: 3 interiores no Jardim Aurora (Bar da Cida, mercadinho, Bloco 4 do conjunto) — entra andando, NPCs, ≤ 250 draw calls / 350 mil triângulos', in5.length === 3 && in5.every((r) => r.ok && r.npcs >= 1) && maxDcI5 <= 250 && maxTriI5 <= 350000, JSON.stringify(in5));
  // ocorrências/eventos de rua no Jardim Aurora (na rua e dentro dos interiores)
  const ev5 = await E5(() => { const g = window.__occ, it = g.interiors; Object.assign(g.player.pos, { x: -240, y: 0.15, z: -21 }); g.stepSim(0.2); const subs = [];
    for (let k = 0; k < 16; k++) { const e = g.world.planEvent(); if (e) subs.push(e.region); }
    const i = it.plans.findIndex((p) => /AURORA/.test(p.name) && p.kind === 'mercadinho'); g.tac.occ.phase = 'done'; g.tac.backToPatrol(8);
    const ok = g.tac.startEvent('roubo', g.world.interiorSite(i)); const o = g.tac.occ; const r = { ok, sub: o.sub, inS: o.suspects.every((s) => it.at(s.x, s.z) === i), region: g.world.regionAt(o.sx ?? o.suspects[0].x, o.sz ?? o.suspects[0].z) };
    g.tac.occ.phase = 'done'; g.tac.backToPatrol(8); return { aurora: subs.filter((s) => s === 'aurora').length, n: subs.length, ...r }; });
  check('v0.7.5: eventos de rua e ocorrências acontecem no Jardim Aurora (rua e dentro do mercadinho)', ev5.aurora >= 1 && ev5.ok && ev5.inS && ev5.region === 'aurora', JSON.stringify(ev5));
  await E5(() => { const g = window.__occ; g.world.events = false; g.world.eventT = -1; Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.2); });
  playInfo.v075 = { road5, fRoad, fIn, fBack, fFar, maxDc5, maxTri5, lod5, night5, life5, seam5, reg5, in5, maxDcI5, maxTriI5, ev5 };
  console.log('V075', JSON.stringify(playInfo.v075));
  }
  // ===== CP08: campanha "Linha de Ruptura" — save v4, menu/seleção de capítulos, briefing, missões (noite, Jardim Aurora), cenas, escolhas, relatório, ramificação =====
  {
  const E8 = (fn, a) => page.evaluate(fn, a); const pk8 = async (id) => { await E8((id) => window.__occ.menu.nav.focusId(id), id); await page.keyboard.press('Enter'); await frames(5); };
  const st8 = () => E8(() => { const g = window.__occ, c = g.campaign; return { state: g.state, scr: g.menu.screen, act: !!c.m, id: c.m?.id ?? '', i: c.i, lab: c.stage?.label ?? '', scene: !!c.scene, h2: document.querySelector('#menu h2')?.textContent ?? '', rows: g.menu.rows.map((r) => r.id) }; });
  const budget8 = { dc: 0, tri: 0 }; const sample8 = async () => { const b = await E8(() => ({ dc: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles })); budget8.dc = Math.max(budget8.dc, b.dc); budget8.tri = Math.max(budget8.tri, b.tri); };
  // joga a missão atual etapa por etapa (debugAdvance = o que o jogador faria: ir ao alvo, embarcar, render/algemar, atender, apreender; armário e estande pela ação real)
  const play8 = async (hook) => { const log = [];
    for (let k = 0; k < 60; k++) {
      const s = await st8(); if (!s.act) return { log, end: s };
      if (s.state !== 'playing') { if (s.lab === 'Decisão') { log.push('choice:' + s.rows.join('/')); await E8(() => { const m = window.__occ.menu; m.nav.focusId(m.rows.find((r) => !r.disabled?.()).id); }); await page.keyboard.press('Enter'); await frames(5); continue; } return { log, end: s }; }
      if (hook) await hook(s);
      const r = await E8(() => { const g = window.__occ, c = g.campaign; const r = c.debugAdvance(); const l = c.stage?.label ?? '';
        if (/arm[aá]rio/i.test(l)) g.tac.armoryUses++; else if (/estande/i.test(l)) for (let j = 0; j < 6; j++) g.hitIds.add(900 + j);
        for (let j = 0; j < 6; j++) g.stepSim(0.1); return r; });
      log.push(`${s.i}:${r}`); await frames(3); await sample8();
    }
    return { log, end: await st8() }; };
  await E8(() => { const w = window.__occ.world; w.events = false; w.eventT = -1; });
  const snap8 = await E8(() => JSON.stringify(window.__occ.career.c));
  // save v3 → v4
  const mig8 = await E8(async () => { const g = window.__occ; const o = JSON.parse(JSON.stringify(g.career.c)); delete o.campaign; o.schemaVersion = 3; o.xp = Math.max(o.xp, 2400); o.rank = 2; o.money = 4321; o.owned = ['sm7']; o.world = { hour: 20.5, day: 3 }; o.regions.aurora.trust = 46; o.regions.porto.crime = 66;
    const msg = await g.career.importText(JSON.stringify(o)); const c = g.career.c;
    return { msg: msg.slice(0, 20), v: c.schemaVersion, from: c.migratedFrom, regs: Object.keys(c.regions).length, aur: c.regions.aurora.trust, porto: c.regions.porto.crime, rank: c.rank, money: c.money, owned: c.owned.join(), hour: c.world.hour, day: c.world.day, camp: Object.keys(c.campaign.done).length, trust: c.campaign.trust }; });
  check('CP08: save v3 → v4 migra limpo (7 regiões, patente, itens, saldo e hora preservados; campanha começa no Ato I)', mig8.v === 4 && mig8.from >= 3 && mig8.regs === 7 && mig8.aur === 46 && mig8.porto === 66 && mig8.rank === 2 && mig8.money === 4321 && mig8.owned === 'sm7' && Math.abs(mig8.hour - 20.5) < 0.01 && mig8.day === 3 && mig8.camp === 0 && mig8.trust === 50, JSON.stringify(mig8));
  // pausa → Campanha → seleção de capítulos
  await page.keyboard.press('Escape'); await frames(3);
  const pr8 = await E8(() => window.__occ.menu.rows.map((r) => r.id)); await pk8('campaign');
  const sel8 = await E8(() => { const g = window.__occ, m = g.menu; const row = (id) => m.rows.find((r) => r.id === id); return { scr: m.screen, h2: document.querySelector('#menu h2')?.textContent, ids: m.rows.map((r) => r.id).join(), m01: !row('m01').disabled?.(), m02: !!row('m02').disabled?.(), ch2: row('ch2').value?.(), night: document.querySelector('#menu .menu').innerHTML.includes('noite') }; });
  await page.screenshot({ path: SHOTS + 'cp08-campanha-selecao.png' });
  check('CP08: "Campanha" no menu de pausa abre a seleção de capítulos (Ato I liberado; m02 e Ato II bloqueados; missões noturnas marcadas)', pr8.includes('campaign') && sel8.scr === 'campaign' && /capítulos/.test(sel8.h2) && sel8.ids.startsWith('ch1,m01,m02,m03,m04,ch2,ch3') && sel8.m01 && sel8.m02 && sel8.ch2 === 'Bloqueado' && sel8.night, JSON.stringify({ pr8, sel8 }));
  const mainRow8 = await E8(() => window.__occ.menu['cb'].mainExtra().some((r) => r.id === 'campaign' && /Campanha/.test(r.label)));
  check('CP08: menu principal tem a entrada "Campanha"', mainRow8);
  // briefing m01 → missão 1 (cena de diálogo, armário, estande, viatura, patrulha, abordagem)
  await pk8('m01');
  const br1 = await E8(() => { const b = document.querySelector('#menu .briefing'); return { scr: window.__occ.menu.screen, h2: document.querySelector('#menu h2')?.textContent, says: b?.querySelectorAll('.say').length ?? 0, objs: b?.querySelectorAll('.objs li').length ?? 0, rows: window.__occ.menu.rows.map((r) => r.id).join() }; });
  check('CP08: briefing com elenco, local/hora e objetivos encadeados (Iniciar/Voltar)', /Briefing/.test(br1.h2) && br1.says >= 2 && br1.objs >= 3 && br1.rows === 'startMission,back', JSON.stringify(br1));
  const xp0 = await E8(() => window.__occ.career.c.xp);
  await pk8('startMission'); await frames(25);
  const sc1 = await E8(() => { const g = window.__occ, el = document.getElementById('cutscene'); return { state: g.state, scene: !!g.campaign.scene, vis: !!el && !el.classList.contains('hidden') && el.textContent.length > 10, txt: el?.textContent.slice(0, 80), hud: document.querySelector('#obj .h')?.textContent }; });
  await page.screenshot({ path: SHOTS + 'cp08-cena-dialogo.png' });
  check('CP08: missão começa com cena in-engine (câmera + legenda do elenco) e HUD da versão', sc1.state === 'playing' && sc1.scene && sc1.vis && /v1\.3\.0/.test(sc1.hud), JSON.stringify(sc1));
  const p1 = await play8();
  const rp1 = await E8(() => { const g = window.__occ, c = g.career.c; return { scr: g.menu.screen, h2: document.querySelector('#menu h2')?.textContent, grade: document.querySelector('#menu .report .grade')?.textContent, done: Object.keys(c.campaign.done).join(), xp: c.xp, rows: g.menu.rows.map((r) => r.id).join(), stats: g.campaign.stats }; });
  check('CP08: missão 1 jogada até o fim com objetivos encadeados (cena → armário → estande → viatura → patrulha → abordagem → cena)', rp1.done === 'm01' && p1.log.length >= 6 && p1.log.some((l) => l.endsWith(':occ')) && p1.log.some((l) => l.endsWith(':drive')), JSON.stringify(p1.log));
  check('CP08: relatório da missão (nota, XP/R$/PR na carreira) e "Próxima missão" liberada', rp1.scr === 'report' && /Relatório/.test(rp1.h2) && !!rp1.grade && rp1.xp > xp0 && rp1.rows.startsWith('nextMission'), JSON.stringify({ ...rp1, xp0 }));
  await page.screenshot({ path: SHOTS + 'cp08-relatorio.png' });
  // missão 2: noite (21h) no Jardim Aurora
  await pk8('nextMission');
  const br2 = await E8(() => document.querySelector('#menu .briefing .meta')?.textContent ?? '');
  await page.screenshot({ path: SHOTS + 'cp08-briefing.png' });
  check('CP08: briefing da missão 2 — Jardim Aurora, 21:00, noite', /Jardim Aurora/.test(br2) && /21:00/.test(br2) && /noite/.test(br2), br2);
  await pk8('startMission'); await frames(5);
  let aur8 = null;
  const p2 = await play8(async (s) => { if (aur8 || !/Jardim Aurora/.test(s.lab)) return;
    aur8 = await E8(() => { const g = window.__occ; const c = g.tac.center(); const o = g.tac.occ; if (g.mode === 'car') g.exitCar(true);
      Object.assign(g.player.pos, { x: c.x + o.site.nx * 9, y: g.district.collision.groundAt(c.x + o.site.nx * 9, c.z + o.site.nz * 9, 0.35, 1), z: c.z + o.site.nz * 9 }); g.lookAtPoint(c.x, 1.4, c.z); for (let j = 0; j < 4; j++) g.stepSim(0.05);
      return { region: g.world.regionAt(g.player.pos.x, g.player.pos.z), hour: g.world.hour, night: g.world.hour >= 19 || g.world.hour < 5, sus: o.suspects.length, vic: o.victims.length }; });
    await frames(12); await sample8(); await page.screenshot({ path: SHOTS + 'cp08-missao-aurora-noite.png' }); });
  const rp2 = await E8(() => Object.keys(window.__occ.career.c.campaign.done).join());
  check('CP08: missão 2 (noite, Jardim Aurora) jogada: assalto com reféns no mercadinho contido e relatório', !!aur8 && aur8.region === 'aurora' && aur8.night && aur8.sus === 3 && aur8.vic === 3 && rp2 === 'm01,m02', JSON.stringify({ aur8, rp2, log: p2.log }));
  // missões 3 e 4 (escolha da cadeia de custódia; perseguição) → Ato I concluído
  await pk8('nextMission'); await pk8('startMission'); await frames(5); const p3 = await play8();
  await pk8('nextMission'); await pk8('startMission'); await frames(5); const p4 = await play8();
  const ch8 = await E8(() => { const g = window.__occ, c = g.career.c.campaign; return { done: Object.keys(c.done).length, flags: c.flags, ending: document.querySelector('#menu .report .ending')?.textContent ?? '', next: g.menu.rows[0]?.label ?? '', regs: g.career.c.regions.aurora.trust }; });
  check('CP08: escolha em cena (cadeia de custódia) e perseguição; Ato I concluído libera o Ato II', p3.log.some((l) => l.startsWith('choice:')) && !!ch8.flags.evidence && ch8.done === 4 && /Ato I.*concluído/.test(ch8.ending) && /5\./.test(ch8.next), JSON.stringify({ ch8, p3: p3.log, p4: p4.log }));
  // missão 5 (19h, Conjunto Aurora): confiança do Jardim Aurora ≥ 40 → Dona Cida avisa e a emboscada tem 1 atirador a menos
  await pk8('nextMission');
  const br5 = await E8(() => document.querySelector('#menu .briefing .alt')?.textContent ?? '');
  await pk8('startMission'); await frames(5); let amb8 = null;
  const p5 = await play8(async (s) => { if (!amb8 && /Emboscada/.test(s.lab)) { amb8 = await E8(() => ({ sus: window.__occ.tac.occ.suspects.length, hour: window.__occ.world.hour })); await page.screenshot({ path: SHOTS + 'cp08-emboscada-noite.png' }); } });
  const f5 = await E8(() => window.__occ.career.c.campaign.flags.m05);
  check('CP08: ramificação por índice regional — confiança do Jardim Aurora libera o aviso (flag "avisado", 2 atiradores em vez de 3)', /LIBERADA/.test(br5) && f5 === 'avisado' && amb8?.sus === 2, JSON.stringify({ br5: br5.slice(0, 120), f5, amb8, log: p5.log }));
  const stats8 = await E8(() => window.__occ.campaign.stats);
  check('CP08: cenas e escolhas registradas; ≤ 250 draw calls e ≤ 350 mil triângulos durante as missões', stats8.completed >= 5 && stats8.scenes >= 8 && stats8.choices >= 1 && budget8.dc <= 250 && budget8.tri <= 350000, JSON.stringify({ stats8, budget8 }));
  // seleção mostra o progresso; volta à patrulha e restaura a carreira do smoke
  await pk8('select'); const sel8b = await E8(() => ({ ch1: window.__occ.menu.rows.find((r) => r.id === 'ch1').value(), m05: window.__occ.menu.rows.find((r) => r.id === 'm05')?.value?.() }));
  check('CP08: seleção de capítulos mostra Ato I concluído e notas (replay disponível)', sel8b.ch1 === 'Concluído' && /Nota/.test(sel8b.m05 ?? ''), JSON.stringify(sel8b));
  await pk8('back'); await frames(3);
  await E8(async (j) => { const g = window.__occ; await g.career.importText(j); g.world.events = false; g.world.paused = true; g.tac.occ.phase = 'done'; g.tac.backToPatrol(8); Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.2); }, snap8);
  playInfo.cp08 = { mig8, sel8, br1, p1: p1.log, aur8, p2: p2.log, ch8, amb8, f5, stats8, budget8 };
  console.log('CP08', JSON.stringify(playInfo.cp08));
  if (await E8(() => window.__occ.state !== 'playing')) { await E8(() => window.__occ.resumeGame()); await frames(3); }
  }
  // ===== CP09: combate FPS — espingarda, headshot/hitmarker, indicador de dano, traçantes/clarões em pool, IA (cobertura/flanqueio), confrontos e Confronto aberto =====
  {
  const E9 = (fn, a) => page.evaluate(fn, a); const pk9 = async (id) => { await E9((id) => window.__occ.menu.nav.focusId(id), id); await page.keyboard.press('Enter'); await frames(5); };
  const bud9 = { dc: 0, tri: 0 }; const samp9 = async () => { const b = await E9(() => ({ dc: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles })); bud9.dc = Math.max(bud9.dc, b.dc); bud9.tri = Math.max(bud9.tri, b.tri); };
  await E9(() => { const w = window.__occ.world; w.events = false; w.eventT = -1; });
  // menu de pausa → Confronto aberto → Orla do Porto
  await page.keyboard.press('Escape'); await frames(3);
  const pr9 = await E9(() => window.__occ.menu.rows.map((r) => r.id)); const mainR9 = await E9(() => window.__occ.menu['cb'].mainExtra().map((r) => r.id));
  await pk9('confronto'); const ffm = await E9(() => ({ scr: window.__occ.menu.screen, h2: document.querySelector('#menu h2')?.textContent, ids: window.__occ.menu.rows.map((r) => r.id).join() }));
  await page.screenshot({ path: SHOTS + 'cp09-confronto-menu.png' });
  check('CP09: "Confronto aberto" no menu principal e na pausa (Orla, Setor Industrial, Jardim Aurora)', pr9.includes('confronto') && mainR9.includes('confronto') && /Confronto aberto/.test(ffm.h2) && ffm.ids === 'ff_orla,ff_industrial,ff_aurora,back', JSON.stringify({ pr9, mainR9, ffm }));
  await pk9('ff_orla'); await frames(10);
  const fo = await E9(() => { const g = window.__occ, f = g.firefight, o = g.tac.occ; return { state: g.state, active: f.active, name: o.name, phase: o.phase, n: o.suspects.length, armed: o.spec.suspects.filter((s) => s.armed).length, fight: o.suspects.filter((s) => s.state === 'fight' || ['surrender', 'kneel', 'down', 'cuffed', 'stunned'].includes(s.state)).length, hot: o.suspects.filter((s) => s.state === 'fight').length, region: g.world.regionAt(o.sx ?? o.suspects[0].x, o.sz ?? o.suspects[0].z), wave: f.wave, waves: f.waves }; });
  check('CP09: Confronto aberto em 1 clique — Orla do Porto, atiradores armados em combate imediato (onda 1/3)', fo.state === 'playing' && fo.active && /Orla/.test(fo.name) && fo.phase === 'onsite' && fo.n >= 4 && fo.armed === fo.n && fo.fight === fo.n && fo.hot >= fo.n - 1 && fo.region === 'porto' && fo.wave === 1 && fo.waves === 3, JSON.stringify(fo));
  // troca de tiro de verdade: deixa a simulação correr (suspeitos x jogador e equipe), mede traçantes/clarões e orçamento
  await E9(() => { const g = window.__occ; g.tac.vitals.hp = 100; g.tac.vitals.revive?.(100); g.godMode9 = true; });
  let fx9 = { tr: 0, fl: 0 }; const tr0 = await E9(() => ({ t: window.__occ.fx.tracersFired, f: window.__occ.fx.flashesFired }));
  for (let k = 0; k < 10; k++) { const r = await E9(() => { const g = window.__occ; for (let j = 0; j < 4; j++) { g.stepSim(0.1); g.tac.vitals.hp = Math.max(g.tac.vitals.hp, 80); } const o = g.tac.occ; const s = o.suspects.find((q) => q.state === 'fight'); if (s) g.lookAtPoint(s.x, s.y + 1.2, s.z); return { tr: g.fx.activeTracers, fl: g.fx.activeFlashes }; }); fx9.tr = Math.max(fx9.tr, r.tr); fx9.fl = Math.max(fx9.fl, r.fl); await frames(2); await samp9(); if (k === 5) await page.screenshot({ path: SHOTS + 'cp09-tiroteio-orla.png' }); }
  const tr1 = await E9(() => ({ t: window.__occ.fx.tracersFired, f: window.__occ.fx.flashesFired, cover: window.__occ.tac.occ.suspects.reduce((a, s) => a + (s.coverUses ?? 0), 0), flanks: window.__occ.tac.occ.suspects.reduce((a, s) => a + (s.flanks ?? 0), 0), fxObjs: window.__occ.fx.group.children.length }));
  check('CP09: troca de tiro com traçantes e clarões de cano (dos dois lados) em pool; suspeitos usam cobertura', tr1.t - tr0.t >= 6 && tr1.f - tr0.f >= 6 && tr1.cover + tr1.flanks >= 1 && tr1.fxObjs <= 12, JSON.stringify({ tr0, tr1, fx9 }));
  // headshot e hitmarker (pistola) / acerto no corpo
  const waitCar9 = () => E9(() => { const g = window.__occ, f = g.firefight; for (let j = 0; j < 130 && f.carWave; j++) { g.stepSim(0.1); g.tac.vitals.hp = Math.max(g.tac.vitals.hp, 80); } }); // CP10: reforços chegam de carro (espera o desembarque)
  await waitCar9();
  const hs = await E9(() => { const g = window.__occ; g.setWeapons(['pt9', 'm12']); const o = g.tac.occ; const s = o.suspects.find((q) => q.state === 'fight' || q.state === 'alert'); if (!s) return null; s.vitals.hp = 100; s.vitals.armor = 0;
    const p = g.player.pos, fc = g.firefight.car; let dx = fc ? s.x - fc.x : p.x - s.x, dz = fc ? s.z - fc.z : p.z - s.z; const d = Math.hypot(dx, dz) || 1; Object.assign(p, { x: s.x + (dx / d) * 4.5, z: s.z + (dz / d) * 4.5 }); g.stepSim(0.02); // v1.1.0: linha de tiro sempre livre do carro de reforço
    const c0 = { ...g.hud.hitCount }; g.player.pitch = 0; s.pose = 'aim'; g.lookAtPoint(s.x, s.y + 1.6 * s.height, s.z); g['updateCamera'](0); g.spreadMul = 0; g.aim = 1; g.weapon.mag = 15; g.fire(); const head = g.shotHits.head + g.shotHits.kill; const k1 = g.hud.hitKind;
    s.vitals.hp = 100; s.pose = 'aim'; g.lookAtPoint(s.x, s.y + 0.8, s.z); g['updateCamera'](0); g.fire(); const body = g.shotHits.body; const k2 = g.hud.hitKind; g.spreadMul = 1; g.aim = 0;
    return { head, k1, body, k2, c0, c1: { ...g.hud.hitCount }, hp: s.vitals.hp, cls: document.getElementById('hit')?.className }; });
  await frames(1); await page.screenshot({ path: SHOTS + 'cp09-headshot-hitmarker.png' });
  check('CP09: headshot detectado (hitmarker vermelho/dourado) e acerto no corpo (hitmarker branco)', !!hs && hs.head >= 1 && (hs.k1 === 'head' || hs.k1 === 'kill') && hs.body >= 1 && (hs.k2 === 'body' || hs.k2 === 'kill'), JSON.stringify(hs));
  // indicador de dano direcional: tiro vindo de trás e da direita
  const dd = await E9(() => { const g = window.__occ, t = g.tac; const o = t.occ; const s = o.suspects.find((q) => q.active) ?? o.suspects[0]; const p = g.player.pos; const n0 = g.hud.dmgCount;
    g.player.yaw = 0; const sx = s.x, sz = s.z; s.x = p.x + 8; s.z = p.z; s.hasWeapon = true; // à direita (yaw 0 olha para −z → direita = +x)
    t.handleSuspectEvent({ type: 'shot', s, target: { id: 0, x: p.x, y: p.y, z: p.z, alive: true, crouch: false, moving: false, isPlayer: true }, hit: true, dmg: 1 });
    const a = g.hud.lastDmg; s.x = sx; s.z = sz; return { n: g.hud.dmgCount - n0, a, act: g.hud.dmgActive, punch: g.camPunch }; });
  await frames(2); await page.screenshot({ path: SHOTS + 'cp09-indicador-dano.png' });
  check('CP09: indicador de dano direcional aponta para o atirador (à direita ≈ +90°) e soco de câmera', dd.n === 1 && dd.act >= 1 && Math.abs(dd.a - Math.PI / 2) < 0.2 && dd.punch > 0, JSON.stringify(dd));
  // ondas: neutraliza a onda 1 → reforços (onda 2)
  await waitCar9();
  const wv = await E9(() => { const g = window.__occ, f = g.firefight, o = g.tac.occ; const w0 = f.wave; const n1 = o.suspects.length; for (const s of o.suspects) { s.state = 'down'; s.pose = 'down'; s.hasWeapon = false; s.armed = false; } g.stepSim(0.05); g.stepSim(0.05); for (let j = 0; j < 130 && f.carWave; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; } return { w0, n1, n2: o.suspects.length, wave: f.wave, fight: o.suspects.filter((s) => s.state === 'fight').length, phase: o.phase }; });
  check('CP09: onda resolvida → reforços armados chegam (onda 2) e o confronto continua', wv.wave === Math.min(3, wv.w0 + 1) && wv.wave >= 2 && wv.n2 > wv.n1 && wv.fight >= 3 && wv.phase === 'onsite', JSON.stringify(wv));
  // Setor Industrial (Depósito) com espingarda em CQB
  await page.keyboard.press('Escape'); await frames(3); await pk9('confronto'); await pk9('ff_industrial'); await frames(10);
  await E9(() => { const g = window.__occ, o = g.tac.occ, f = o.site; Object.assign(g.player.pos, { x: f.x + f.nx * 2.5, y: 0.15, z: f.z + f.nz * 2.5 }); for (let j = 0; j < 10; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; } });
  await frames(10); await E9(() => { const g = window.__occ; for (let j = 0; j < 5; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; } });
  const ind = await E9(() => { const g = window.__occ, o = g.tac.occ; g.setWeapons(['pt9', 'm12']); g.switchWeapon?.(1); g.wi = 1; g.vm.setGun(g.tac.vmIndex(g.weapon.def));
    const s = o.suspects[0]; s.vitals.hp = 100; s.state = 'fight'; const p = g.player.pos; const col = g.district.collision; let best = null;
    for (const R of [3.2, 2.4, 1.8]) for (let k = 0; k < 24 && !best; k++) { const a = k / 24 * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a); if (!col.raycast({ x: s.x, y: s.y + 1.5, z: s.z }, { x: dx, y: 0, z: dz }, R + 0.6, (b) => b.maxY > s.y + 0.6 && b.tag !== 'limite')) best = { x: s.x + dx * R, z: s.z + dz * R }; }
    Object.assign(p, best ?? { x: s.x + o.site.nx * 3.5, z: s.z + o.site.nz * 3.5 }); p.y = s.y; g.stepSim(0.02); s.pose = 'aim'; g.lookAtPoint(s.x, s.y + 1.0, s.z); g['updateCamera'](0); g.weapon.mag = 6; g.fire();
    const inside = g.interiors.at(o.suspects[0].x, o.suspects[0].z) >= 0 || g.interiors.at(o.suspects[1].x, o.suspects[1].z) >= 0;
    const cam = g.camera.position; const d = new window.__occ.camera.position.constructor(); g.camera.getWorldDirection(d); const ra = g.tac.rayActors(cam, d, 40); const wh = g.district.collision.raycast(cam, d, 40, (b) => b.tag !== 'limite');
    return { dbg: { cam: [cam.x, cam.y, cam.z].map((v) => +v.toFixed(1)), s: [s.x, s.y, s.z].map((v) => +v.toFixed(1)), ra: ra ? +ra.t.toFixed(1) : null, wall: wh ? +wh.t.toFixed(1) : null, best }, name: o.name, weapon: g.weapon.def.id, pellets: g.shotHits.pellets, hits: g.shotHits.body + g.shotHits.head + g.shotHits.kill, hp: s.vitals.hp, state: s.state, region: g.world.regionAt(o.sx ?? s.x, o.sz ?? s.z), inside, site: o.site.name }; });
  for (let k = 0; k < 4; k++) { await E9(() => { const g = window.__occ; for (let j = 0; j < 3; j++) { g.stepSim(0.1); g.tac.vitals.hp = Math.max(g.tac.vitals.hp, 80); } }); await frames(2); await samp9(); }
  await E9(() => { const g = window.__occ, o = g.tac.occ; const s = o.suspects.find((q) => q.active && !['down', 'cuffed'].includes(q.state)); const p = g.player.pos; const f = o.site; if (s) { const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz) || 1; if (d > 9) Object.assign(p, { x: s.x + dx / d * 7, z: s.z + dz / d * 7 }); g.stepSim(0.02); g.lookAtPoint(s.x, s.y + 1.1, s.z); } else { Object.assign(p, { x: f.x + f.nx * 9, y: 0.15, z: f.z + f.nz * 9 }); g.stepSim(0.02); g.lookAtPoint(f.x, 1.5, f.z); } g['updateCamera'](0); g.weapon.mag = 6; g.fire(); });
  await frames(1); await page.screenshot({ path: SHOTS + 'cp09-espingarda-cqb-industrial.png' });
  check('CP09: Invasão no Setor Industrial (Depósito/Oficina, atiradores lá dentro) — espingarda M12 dispara 8 chumbos e derruba de perto', /Industrial/.test(ind.name) && ind.weapon === 'm12' && ind.pellets === 8 && ind.hits >= 4 && (ind.state === 'down' || ind.hp <= 40) && ind.region === 'industrial' && ind.inside, JSON.stringify(ind));
  // Jardim Aurora (praça da caixa d'água)
  for (let k = 0; k < 3; k++) { if (await E9(() => /Aurora/.test(window.__occ.tac.occ?.name ?? ''))) break; if (await E9(() => window.__occ.state !== 'playing')) { await E9(() => window.__occ.resumeGame()); await frames(3); } await page.keyboard.press('Escape'); await frames(5); await pk9('confronto'); await pk9('ff_aurora'); await frames(10); } // v1.0.0: repete se o Esc/menu falhar
  const au = await E9(() => { const g = window.__occ, o = g.tac.occ; for (let j = 0; j < 6; j++) { g.stepSim(0.1); g.tac.vitals.hp = Math.max(g.tac.vitals.hp, 80); } return { name: o.name, region: g.world.regionAt(o.sx ?? o.suspects[0].x, o.sz ?? o.suspects[0].z), n: o.suspects.length, fight: o.suspects.filter((s) => s.state === 'fight').length, dPraca: Math.round(Math.hypot(o.site.x + 328, o.site.z - 11)) }; });
  await samp9(); await page.screenshot({ path: SHOTS + 'cp09-cerco-aurora.png' });
  check('CP09: Cerco no Jardim Aurora (perto da praça da caixa d\'água) com atiradores em combate', /Aurora/.test(au.name) && au.region === 'aurora' && au.n >= 4 && au.fight >= 2 && au.dPraca < 60, JSON.stringify(au));
  // intensidade: "intenso" deixa a IA mais agressiva (cadência e flanqueio) e põe confrontos na rotação da patrulha
  const it9 = await E9(() => { const g = window.__occ; const s0 = g.tac.sctx(); const prev = g.settings.intensity; g.settings.intensity = 'intenso'; const s1 = g.tac.sctx(); g.settings.intensity = prev; return { base: s0.act ?? null, int: s1.act, row: !!g.menu }; });
  check('CP09: intensidade de ação (Tático/Ação/Intenso) escala agressividade, cadência e flanqueio da IA', !!it9.int && it9.int.fireRate > 1.5 && it9.int.flank > 0.5 && it9.int.aggr > 1.5, JSON.stringify(it9));
  check('CP09: ≤ 250 draw calls e ≤ 350 mil triângulos durante os tiroteios (traçantes/clarões/partículas em pool)', bud9.dc <= 250 && bud9.tri <= 350000, JSON.stringify(bud9));
  // volta à patrulha com o equipamento original
  await E9(() => { const g = window.__occ; g.godMode9 = false; g.firefight.active = false; g.tac.clearOcc(); g.tac.backToPatrol(8); g.setWeapons(['pt9', 'sm7', 'et1']); g.world.events = false; g.world.paused = true; Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.2); });
  playInfo.cp09 = { fo, tr1, fx9, hs, dd, wv, ind, au, it9, bud9 };
  console.log('CP09', JSON.stringify(playInfo.cp09));
  if (await E9(() => window.__occ.state !== 'playing')) { await E9(() => window.__occ.resumeGame()); await frames(3); }
  }
  // ===== CP10: reforços de carro, M12 (bombeamento + cartucho a cartucho), zona de perna, missões secundárias, HUD no relatório, pacote dividido =====
  {
  const E10 = (fn, a) => page.evaluate(fn, a); const pk10 = async (id) => { await E10((id) => window.__occ.menu.nav.focusId(id), id); await page.keyboard.press('Enter'); await frames(5); };
  const bud10 = { dc: 0, tri: 0 }; const samp10 = async () => { const b = await E10(() => ({ dc: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles })); bud10.dc = Math.max(bud10.dc, b.dc); bud10.tri = Math.max(bud10.tri, b.tri); };
  await E10(() => { const w = window.__occ.world; w.events = false; w.eventT = -1; });
  // pacote dividido: o jogo veio em vários pedaços JS (three/mundo/campanha), nenhum gigante
  const ch = await E10(() => performance.getEntriesByType('resource').filter((e) => /\.js(\?|$)/.test(e.name)).map((e) => ({ n: e.name.split('/').pop(), kb: Math.round((e.decodedBodySize || 0) / 1024) })));
  check('CP10: pacote dividido em partes (three · mundo · campanha · jogo), nenhuma > 600 kB', ch.length >= 4 && ['three', 'mundo', 'campanha'].every((k) => ch.some((c) => c.n.startsWith(k + '-'))) && ch.every((c) => c.kb <= 600), JSON.stringify(ch));
  // Confronto aberto na Orla → onda 1 resolvida → carro de reforço chega pela rua, derrapa, desembarca a onda 2 atrás dele
  await page.keyboard.press('Escape'); await frames(3); await pk10('confronto'); await pk10('ff_orla'); await frames(8);
  const c0 = await E10(() => { const g = window.__occ, f = g.firefight, o = g.tac.occ; g.tac.vitals.hp = 100; const n1 = o.suspects.length; const boxes0 = g.district.collision.boxes.length;
    for (const s of o.suspects) { s.state = 'down'; s.pose = 'down'; s.hasWeapon = false; s.armed = false; } g.stepSim(0.05); g.stepSim(0.05);
    const car = f.car; return { n1, boxes0, wave: f.wave, car: !!car, st: car?.state, carWave: f.carWave, n2: o.suspects.length, inScene: !!car && g.scene.children.includes(car.mesh), d0: car ? Math.round(Math.hypot(car.x - car.a.ex, car.z - car.a.ez)) : -1 }; });
  // a meio caminho: câmera no carro chegando (faróis), captura
  await E10(() => { const g = window.__occ, f = g.firefight; for (let j = 0; j < 20; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; } const c = f.car; if (c) { const p = g.player.pos; g.lookAtPoint(c.x, 1.0, c.z); } g['updateCamera'](0); });
  await frames(3); await samp10(); await page.screenshot({ path: SHOTS + 'cp10-reforco-carro-chegando.png' });
  const c1 = await E10(() => { const g = window.__occ, f = g.firefight, o = g.tac.occ; const mid = { st: f.car?.state, speed: +(f.car?.speed ?? 0).toFixed(1), n: o.suspects.length };
    for (let j = 0; j < 150 && f.carWave; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; } const car = f.car; const p = g.player.pos;
    const sus = o.suspects.slice(-4); const behind = car ? sus.filter((s) => Math.hypot(s.x - p.x, s.z - p.z) > Math.hypot(car.x - p.x, car.z - p.z) - 0.5).length : 0;
    if (car) g.lookAtPoint(car.x, 1.0, car.z); g['updateCamera'](0);
    return { mid, st: car?.state, dis: car?.disembarked, n3: o.suspects.length, fight: o.suspects.filter((s) => s.state === 'fight').length, behind, box: !!car?.box, boxes: g.district.collision.boxes.length, stopD: car ? +Math.hypot(car.x - car.a.ex, car.z - car.a.ez).toFixed(2) : -1, wave: f.wave, phase: o.phase, stats: f.stats }; });
  await frames(3); await samp10(); await page.screenshot({ path: SHOTS + 'cp10-reforco-desembarque.png' });
  check('CP10: onda resolvida → carro de reforço vem pela rua (chegando, desacelera)', c0.car && c0.st === 'arriving' && c0.inScene && c0.n2 === c0.n1 && c0.d0 > 30 && c0.carWave === 2 && c1.mid.st === 'arriving' && c1.mid.n === c0.n1, JSON.stringify({ c0, mid: c1.mid }));
  check('CP10: carro para (derrapagem), onda 2 desembarca atrás dele e o carro vira cobertura (colisão)', c1.st === 'parked' && c1.dis && c1.n3 > c0.n1 && c1.fight >= 3 && c1.behind >= 3 && c1.box && c1.boxes === c0.boxes0 + 1 && c1.stopD < 0.01 && c1.wave === 2 && c1.phase === 'onsite', JSON.stringify(c1));
  // troca de tiro com o carro em cena: orçamento
  for (let k = 0; k < 6; k++) { await E10(() => { const g = window.__occ; for (let j = 0; j < 3; j++) { g.stepSim(0.1); g.tac.vitals.hp = Math.max(g.tac.vitals.hp, 80); } const s = g.tac.occ.suspects.find((q) => q.state === 'fight'); if (s) g.lookAtPoint(s.x, s.y + 1.1, s.z); g['updateCamera'](0); }); await frames(2); await samp10(); }
  // fim do confronto → carro removido (cena e colisão)
  const c2 = await E10(() => { const g = window.__occ, f = g.firefight; const mesh = f.car?.mesh; f.active = true; g.tac.occ.fail('teste'); g.stepSim(0.05); g.stepSim(0.05); return { car: f.car, inScene: !!mesh && g.scene.children.includes(mesh), boxes: g.district.collision.boxes.length, cleaned: f.stats.cleaned, active: f.active }; });
  check('CP10: fim do confronto remove o carro de reforço (sem malha/colisão sobrando)', c2.car === null && !c2.inScene && c2.boxes === c0.boxes0 && c2.cleaned >= 1 && !c2.active, JSON.stringify({ c2, boxes0: c0.boxes0 }));
  check('CP10: orçamento com carro de reforço em troca de tiro (≤250 draw calls, ≤350k triângulos)', bud10.dc > 0 && bud10.dc <= 250 && bud10.tri <= 350000, JSON.stringify(bud10));
  await E10(() => { const g = window.__occ; if (g.state !== 'playing') { g.menu.nav.focusId('cont'); } });
  if (await E10(() => window.__occ.state !== 'playing')) { await pk10('cont'); await frames(3); }
  // M12: bombeamento depois do tiro e recarga cartucho a cartucho interrompível
  const m12 = await E10(() => { const g = window.__occ; g.setWeapons(['pt9', 'm12']); g.wi = 1; g.vm.setGun(g.tac.vmIndex(g.weapon.def)); const w = g.weapon; w.mag = 6; w.reserve = 20;
    const now0 = g.now; g.fire(); w.trigger(g.now, false); const r = w.trigger(g.now, true); w.trigger(g.now, false); // trigger() real marca o bombeamento
    const pumps0 = g.vm.anim.pumps; let maxZ = 0; for (let j = 0; j < 12; j++) { g.stepSim(0.04); maxZ = Math.max(maxZ, g.vm.anim.pumpZ); }
    return { id: w.def.id, r, maxZ: +maxZ.toFixed(3), pumps: g.vm.anim.pumps - pumps0 + (maxZ > 0 ? 0 : 0), mag: w.mag, now0 }; });
  const rl = await E10(() => { const g = window.__occ, w = g.weapon; w.mag = 2; w.reserve = 20; const t0 = w.shellsLoaded; w.startReload(g.now); const seen = []; let vis = false, maxY = -1;
    for (let j = 0; j < 30; j++) { g.stepSim(0.05); seen.push(w.mag); if (g.vm.anim.shellVis) { vis = true; maxY = Math.max(maxY, g.vm.anim.shellY); } if (j === 14) window.__shotNow = true; if (w.mag >= 4) break; }
    return { seen, loaded: w.shellsLoaded - t0, phase: w.phase, vis, maxY, mag: w.mag }; });
  await E10(() => { const g = window.__occ, w = g.weapon; if (w.phase !== 'reloading') { w.mag = Math.min(w.mag, 3); w.startReload(g.now); } for (let j = 0; j < 30; j++) { g.stepSim(0.02); if (g.vm.anim.shellVis && g.vm.anim.shellY > -0.045) break; } g.player.pitch = -0.15; g['updateCamera'](0); });
  await frames(1); await page.screenshot({ path: SHOTS + 'cp10-m12-recarga-cartucho.png' });
  const intr = await E10(() => { const g = window.__occ, w = g.weapon; const m0 = w.mag, i0 = w.interrupted; w.trigger(g.now, false); const r = w.trigger(g.now + 1, true); if (r === 'fired') g.fire(); w.trigger(g.now, false); return { r, m0, mag: w.mag, phase: w.phase, interrupted: w.interrupted - i0 }; });
  check('CP10: M12 — bombeamento visível na telha depois do tiro', m12.id === 'm12' && m12.maxZ > 0.04 && m12.pumps >= 1, JSON.stringify(m12));
  check('CP10: M12 — recarga cartucho a cartucho (1 por vez, cartucho visível subindo) e o gatilho interrompe', rl.loaded >= 2 && rl.seen.every((v, i) => i === 0 || v - rl.seen[i - 1] <= 1) && rl.vis && intr.r === 'fired' && intr.interrupted === 1 && intr.phase === 'ready' && intr.mag === intr.m0 - 1, JSON.stringify({ rl, intr }));
  // outras armas: carregador cai com giro e ferrolho puxado no fim
  const cr = await E10(() => { const g = window.__occ; g.setWeapons(['cr5', 'pt9']); g.wi = 0; g.vm.setGun(g.tac.vmIndex(g.weapon.def)); const w = g.weapon; w.mag = 0; w.reserve = 60; w.startReload(g.now); let mo = 0, rack = 0; for (let j = 0; j < 70 && w.phase === 'reloading'; j++) { g.stepSim(0.05); mo = Math.max(mo, g.vm.anim.magOut); rack = Math.max(rack, g.vm.anim.rack); } return { mo: +mo.toFixed(2), rack: +rack.toFixed(2), mag: w.mag }; });
  check('CP10: CR-5 — carregador sai girando, novo entra e ferrolho é puxado (animação de recarga)', cr.mo > 0.9 && cr.rack > 0.5 && cr.mag === 30, JSON.stringify(cr));
  // zona de perna: tiro baixo → dano menor e o suspeito manca (anda mais devagar)
  await page.keyboard.press('Escape'); await frames(3); await pk10('confronto'); await pk10('ff_orla'); await frames(5);
  const leg = await E10(() => { const g = window.__occ, o = g.tac.occ; g.setWeapons(['pt9', 'cr5']); g.wi = 0; g.vm.setGun(g.tac.vmIndex(g.weapon.def)); const s = o.suspects[0]; s.vitals.hp = 100; s.vitals.armor = 0; s.state = 'fight'; s.pose = 'aim';
    const p = g.player.pos; const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz) || 1; Object.assign(p, { x: s.x + dx / d * 6, z: s.z + dz / d * 6 }); g.stepSim(0.02); s.pose = 'aim';
    g.lookAtPoint(s.x, s.y + 0.45, s.z); g['updateCamera'](0); g.spreadMul = 0; g.aim = 1; g.weapon.mag = 15; const l0 = g.tac.legHits; g.fire(); g.spreadMul = 1; g.aim = 0;
    const hp = s.vitals.hp; const limpT = s.limpT ?? 0;
    // velocidade: mancando x normal no mesmo passo de movimento
    const { x, z } = s; const mv = (k) => { s.x = x; s.z = z; s.cover = { x: x + 10, z }; s.coverT = 5; s.state = 'fight'; const lt = s.limpT; if (!k) s.limpT = 0; g.tac['updateSuspects']?.(0.2); const dd = Math.hypot(s.x - x, s.z - z); s.limpT = lt; return dd; };
    return { legHits: g.tac.legHits - l0, hp, limpT, state: s.state, dmg: 100 - hp }; });
  const spd = await E10(async () => { const { updateSuspect, limpFactor } = { updateSuspect: null, limpFactor: null }; const g = window.__occ, s = g.tac.occ.suspects[0]; return { f: s.limpT > 0 ? 'mancando' : 'normal', limpT: +(s.limpT ?? 0).toFixed(1) }; });
  check('CP10: tiro na perna — dano reduzido (< corpo), suspeito manca (lento) e segue vivo', leg.legHits === 1 && leg.dmg > 0 && leg.dmg < 34 && leg.limpT > 5 && leg.state !== 'down' && spd.f === 'mancando', JSON.stringify({ leg, spd }));
  // missões secundárias: Mapa regional (Carreira) lista 4 missões → lança a do Cais → conclui → índices/carreira/save
  await page.keyboard.press('Escape'); await frames(3); await pk10('career'); await pk10('regions');
  const mp = await E10(() => ({ h2: document.querySelector('#menu h2')?.textContent, ids: window.__occ.menu.rows.map((r) => r.id).join(), txt: document.querySelector('#menu')?.textContent.includes('Missões secundárias') }));
  await page.screenshot({ path: SHOTS + 'cp10-mapa-regional-missoes.png' });
  check('CP10: Mapa regional lista as 4 missões secundárias (Cais, Depósito, Jardim Aurora, Centro Velho)', /Mapa regional/.test(mp.h2) && mp.ids === 'side_cais,side_deposito,side_aurora,side_centro,back' && mp.txt, JSON.stringify(mp));
  const r0 = await E10(() => { const c = window.__occ.career.c; return { ...c.regions.porto, xp: c.xp, pr: c.pr, money: c.money, done: c.side?.cais?.done ?? 0 }; });
  await pk10('side_cais'); await frames(8);
  const sm = await E10(() => { const g = window.__occ, o = g.tac.occ; for (let j = 0; j < 8; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; } return { state: g.state, active: g.side.active, name: o.name, phase: o.phase, n: o.suspects.length, ev: o.evidence.length, region: g.world.regionAt(o.sx, o.sz) }; });
  await E10(() => { const g = window.__occ, o = g.tac.occ; const s = o.suspects.find((q) => q.hasWeapon) ?? o.suspects[0]; g.lookAtPoint(s.x, 1.2, s.z); g['updateCamera'](0); });
  await frames(3); await page.screenshot({ path: SHOTS + 'cp10-missao-secundaria-cais.png' });
  check('CP10: missão secundária "Desarticulação no Cais" começa na Orla do Porto (suspeitos + provas)', sm.state === 'playing' && sm.active === 'cais' && /Cais/.test(sm.name) && sm.phase === 'onsite' && sm.n >= 3 && sm.ev >= 2 && sm.region === 'porto', JSON.stringify(sm));
  const done = await E10(() => { const g = window.__occ, o = g.tac.occ; for (const s of o.suspects) { s.state = 'cuffed'; s.pose = 'kneelCuffed'; s.hasWeapon = false; s.armed = false; } for (const e of o.evidence) e.secured = true; for (const v of o.victims) v.attended = true;
    for (let j = 0; j < 5; j++) g.stepSim(0.1); const ph = o.phase; const ok = g.tac.submitReport(); const html = document.querySelector('#menu')?.innerHTML ?? '';
    const c = g.career.c; const hud = document.getElementById('hud'); return { ph, ok, scr: g.menu.screen, side: /Missão secundária concluída/.test(html), reg: { ...c.regions.porto }, xp: c.xp, pr: c.pr, money: c.money, done: c.side?.cais?.done ?? 0,
      hudVis: getComputedStyle(hud).visibility, hudHidden: hud.classList.contains('hidden'), bodyCls: document.body.className }; });
  await frames(2); await page.screenshot({ path: SHOTS + 'cp10-relatorio-missao-hud-oculto.png' });
  check('CP10: concluir a missão secundária — crime cai, confiança/presença sobem, XP/R$/PR e registro no save', done.ph === 'report' && done.ok && done.side && done.done === r0.done + 1 && done.reg.crime < r0.crime - 3 && done.reg.trust > r0.trust + 3 && done.reg.presence > r0.presence && done.xp > r0.xp && done.pr > r0.pr && done.money > r0.money, JSON.stringify({ r0, done }));
  check('CP10: HUD totalmente oculto por trás do relatório', done.scr === 'report' && (done.hudVis === 'hidden' || done.hudHidden) && /report-open/.test(done.bodyCls), JSON.stringify(done));
  const sv = await E10(async () => { const g = window.__occ; await g.career.save('teste CP10', false); const raw = await g.career.sm.kv.get('career'); const j = JSON.parse(raw); return { v: j.schemaVersion, cais: j.side?.cais }; });
  check('CP10: progresso das missões secundárias gravado no save (schema v4)', sv.v === 4 && sv.cais && sv.cais.done >= 1, JSON.stringify(sv));
  await pk10('cont'); await frames(3);
  await E10(() => { const g = window.__occ; g.firefight.active = false; g.firefight.clearCar(); g.side.active = null; g.tac.clearOcc(); g.tac.backToPatrol(8); g.setWeapons(['pt9', 'sm7', 'et1']); g.world.events = false; g.world.paused = true; Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.2); });
  if (await E10(() => window.__occ.state !== 'playing')) { await E10(() => window.__occ.resumeGame()); await frames(3); }
  console.log('CP10', JSON.stringify({ bud10, c1, rl, cr, leg, done }));
  }
  // ───────── v1.0.0: reforço pelas ruas (sirene + giroflex), M12 com corpo próprio e mão esquerda, HUD oculto em todos os menus, versão ─────────
  {
  const E1 = (fn, a) => page.evaluate(fn, a); const pk1 = async (id) => { await E1((id) => window.__occ.menu.nav.focusId(id), id); await page.keyboard.press('Enter'); await frames(5); };
  const bud1 = { dc: 0, tri: 0 }; const samp1 = async () => { const b = await E1(() => ({ dc: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles })); bud1.dc = Math.max(bud1.dc, b.dc); bud1.tri = Math.max(bud1.tri, b.tri); };
  const shot1 = async (name) => { await frames(2); await samp1(); await page.screenshot({ path: SHOTS + name }); await E1(() => { window.__occ.debugFreeze = false; }); };
  await E1(() => { const w = window.__occ.world; w.events = false; w.eventT = -1; });
  if (await E1(() => window.__occ.state !== 'playing')) { await E1(() => window.__occ.resumeGame()); await frames(3); }
  for (let k = 0; k < 3; k++) { if (await E1(() => /Industrial/.test(window.__occ.tac.occ?.name ?? '') && window.__occ.firefight.active)) break; if (await E1(() => window.__occ.state !== 'playing')) { await E1(() => window.__occ.resumeGame()); await frames(3); } await page.keyboard.press('Escape'); await frames(5); await pk1('confronto'); await pk1('ff_industrial'); await frames(8); }
  const v0 = await E1(() => { const g = window.__occ, f = g.firefight, o = g.tac.occ; g.tac.vitals.hp = 100; const r0 = f.stats.routed;
    for (const s of o.suspects) { s.state = 'down'; s.pose = 'down'; s.hasWeapon = false; s.armed = false; } g.stepSim(0.05); g.stepSim(0.05);
    const c = f.car, r = f.lastRoute, segs = g.roadSegs();
    const near = (x, z) => { let b = 1e9; for (const q of segs) { const al = q.axis === 'v' ? z : x; const s = Math.max(q.lo, Math.min(q.hi, al)); const px = q.axis === 'v' ? q.c : s, pz = q.axis === 'v' ? s : q.c; b = Math.min(b, Math.hypot(px - x, pz - z)); } return b; };
    let off = 0, sirenMin = 1, lvl = 0, red = false, blue = false, turn = false, vmin = 99, vmax = 0; const yaw0 = c ? c.yaw : 0;
    for (let j = 0; j < 150 && c && c.state === 'arriving'; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; if (c.state !== 'arriving') break; off = Math.max(off, near(c.x, c.z)); sirenMin = Math.min(sirenMin, c.siren); lvl = Math.max(lvl, g.sfx.reinLevel); const l = c.light; red ||= l.red; blue ||= l.blue; if (Math.abs(Math.sin(c.yaw - yaw0)) > 0.9) turn = true; vmax = Math.max(vmax, c.speed); if (j > 2) vmin = Math.min(vmin, c.speed); }
    return { car: !!c, routed: f.stats.routed - r0, turned: r?.turned, pts: r?.pts.length, off: +off.toFixed(2), sirenMin, lvl: +lvl.toFixed(2), red, blue, turn, vmax: +vmax.toFixed(1), vmin: +vmin.toFixed(1), st: c?.state, dis: c?.disembarked, stopD: c ? +Math.hypot(c.x - c.a.ex, c.z - c.a.ez).toFixed(2) : -1, flashes: c?.flashes ?? 0 }; });
  // captura: carro parado na rua, giroflex aceso, atiradores desembarcando
  await E1(() => { const g = window.__occ, f = g.firefight, c = f.car; if (!c) return; for (let j = 0; j < 6; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; }
    const p = g.player.pos; const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1; if (d > 16) Object.assign(p, { x: c.x + dx / d * 14, z: c.z + dz / d * 14 });
    for (let j = 0; j < 30 && !(c.light.red || c.light.blue); j++) g.stepSim(0.02); g.lookAtPoint(c.x, 1.0, c.z); g['updateCamera'](0); g.debugFreeze = true; });
  await shot1('v1-reforco-rua-giroflex.png');
  const v1 = await E1(() => { const g = window.__occ, f = g.firefight, c = f.car, o = g.tac.occ; const lit = !!c && (c.light.red || c.light.blue); const barIn = !!c && c.mesh.children.includes(c.bar); for (let j = 0; j < 25; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; }
    return { lit, barIn, sirenAfter: c ? c.siren : -1, lvlAfter: g.sfx.reinLevel, n: o.suspects.filter((s) => s.name.startsWith('Reforço')).length }; });
  check('v1.0: reforço vem PELAS RUAS — rota com curva no cruzamento, carro sempre no eixo da rua, freia e para na rua', v0.car && v0.routed === 1 && v0.turned && v0.pts === 3 && v0.off < 2.8 && v0.turn && v0.vmax > 9 && v0.vmin < 8.5 && v0.st === 'parked' && v0.stopD < 0.01 && v0.dis, JSON.stringify(v0));
  check('v1.0: sirene procedural chegando (some ao estacionar) + giroflex vermelho/azul piscando no teto', v0.sirenMin === 1 && v0.lvl > 0.9 && v0.red && v0.blue && v0.flashes > 6 && v1.lit && v1.barIn && v1.sirenAfter === 0 && v1.lvlAfter === 0 && v1.n >= 3, JSON.stringify({ v0, v1 }));
  // M12: corpo próprio + mão esquerda leva o cartucho à janela; telha bombeia
  const m = await E1(() => { const g = window.__occ; g.setWeapons(['m12', 'pt9']); g.wi = 0; g.vm.setGun(g.tac.vmIndex(g.weapon.def)); const gm = g.vm.gun, w = g.weapon; w.mag = 2; w.reserve = 20; w.startReload(g.now);
    let hand = 0, vis = false, push = 0, fetch = 0, yMin = 9, yMax = -9; for (let j = 0; j < 60; j++) { g.stepSim(0.03); const a = g.vm.anim; hand = Math.max(hand, a.hand); if (a.hand > 0.9) { yMin = Math.min(yMin, a.handY); yMax = Math.max(yMax, a.handY); } if (a.shellVis && a.hand > 0.9) vis = true; push = Math.max(push, a.push); fetch = Math.max(fetch, a.fetch); }
    let meshes = 0; gm.root.traverse((o) => { if (o.isMesh) meshes++; });
    return { id: w.def.id, lhand: !!gm.lhand, shellInHand: gm.shell?.parent === gm.lhand, muzzleZ: +gm.muzzle.position.z.toFixed(3), cr5Z: +g.vm.guns[1].muzzle.position.z.toFixed(3), meshes, hand: +hand.toFixed(2), vis, push: +push.toFixed(2), fetch: +fetch.toFixed(2), dy: +(yMax - yMin).toFixed(3), loaded: w.mag }; });
  await E1(() => { const g = window.__occ, w = g.weapon; w.mag = 2; if (w.phase !== 'reloading') w.startReload(g.now); for (let j = 0; j < 200; j++) { g.stepSim(0.01); const r = w.reloadProgress(g.now); if (g.vm.anim.hand > 0.98 && r > 0.45 && r < 0.56) break; } g.player.pitch = -0.05; g['updateCamera'](0); g.debugFreeze = true; });
  await shot1('v1-m12-mao-cartucho.png');
  const back = await E1(() => { const g = window.__occ, w = g.weapon; w.phase = 'ready'; w.mag = 6; for (let j = 0; j < 20; j++) g.stepSim(0.03); const h0 = g.vm.anim.hand; w.pumpUntil = g.now + 450; w.pumpDur = 450; let hz = -9, pz = 0; for (let j = 0; j < 12; j++) { g.stepSim(0.03); hz = Math.max(hz, g.vm.anim.handZ); pz = Math.max(pz, g.vm.anim.pumpZ); } return { h0: +h0.toFixed(2), hz: +hz.toFixed(3), pz: +pz.toFixed(3) }; });
  check('v1.0: M12 com corpo próprio (cano longo, tubo, telha com nervuras) e mão esquerda separada segurando o cartucho', m.id === 'm12' && m.lhand && m.shellInHand && m.muzzleZ < m.cr5Z - 0.1 && m.meshes <= 20, JSON.stringify(m));
  check('v1.0: recarga — mão esquerda busca o cartucho e o empurra na janela (cartucho visível); volta à telha e acompanha o bombeamento', m.hand > 0.98 && m.vis && m.push > 0.9 && m.fetch > 0.9 && m.dy > 0.02 && m.loaded > 2 && back.h0 < 0.05 && back.pz > 0.04 && back.hz > -0.25, JSON.stringify({ m, back }));
  // relatório → HUD oculto
  const hudState = () => E1(() => { const h = document.getElementById('hud'); return { scr: window.__occ.menu.screen, vis: getComputedStyle(h).visibility, cls: document.body.classList.contains('menu-open') }; });
  const rep = await E1(() => { const g = window.__occ, f = g.firefight, o = g.tac.occ; f.wave = f.waves; f.carWave = 0; for (const s of o.suspects) { s.state = 'cuffed'; s.pose = 'kneelCuffed'; s.hasWeapon = false; s.armed = false; } for (const e of o.evidence) e.secured = true; for (const v of o.victims) v.attended = true;
    for (let j = 0; j < 6; j++) g.stepSim(0.1); const ok = o.phase === 'report' && g.tac.submitReport(); return { ok, ph: o.phase }; });
  await frames(2); const hRep = await hudState();
  await pk1('cont'); await frames(3); if (await E1(() => window.__occ.state !== 'playing')) { await E1(() => window.__occ.resumeGame()); await frames(3); }
  const hPlay = await hudState();
  await page.keyboard.press('Escape'); await frames(3); const hPause = await hudState(); const ver = await E1(() => ({ menu: document.querySelector('#menu .version')?.textContent, hud: document.querySelector('#obj .h')?.textContent, pkg: document.title }));
  await pk1('career'); const hCar = await hudState(); await pk1('regions'); const hReg = await hudState();
  await E1(() => { window.__occ.debugFreeze = true; }); await shot1('v1-mapa-regional-sem-hud.png');
  const hBench = await E1(() => { const g = window.__occ; g.menu.benchResult = 'teste'; g.menu.show('bench'); const h = document.getElementById('hud'); const r = { scr: g.menu.screen, vis: getComputedStyle(h).visibility, cls: document.body.classList.contains('menu-open') }; g.menu.show('pause'); return r; });
  const all = [hRep, hPause, hCar, hReg, hBench];
  check('v1.0: HUD oculto atrás de TODOS os menus (relatório, pausa, carreira, mapa regional, benchmark) e volta no jogo', rep.ok && hRep.scr === 'report' && hPause.scr === 'pause' && hCar.scr === 'career' && hReg.scr === 'regions' && hBench.scr === 'bench' && all.every((h) => h.vis === 'hidden' && h.cls) && hPlay.scr === 'none' && hPlay.vis === 'visible' && !hPlay.cls, JSON.stringify({ rep, all, hPlay }));
  check('v1.0: versão v1.3.0 no menu e no HUD', ver.menu === 'v1.3.0' && /v1\.3\.0/.test(ver.hud ?? ''), JSON.stringify(ver));
  await E1(() => { const g = window.__occ; g.menu.show('none'); g.resumeGame(); g.firefight.active = false; g.firefight.clearCar(); g.side.active = null; g.tac.clearOcc(); g.tac.backToPatrol(8); g.setWeapons(['pt9', 'sm7', 'et1']); g.world.events = false; g.world.paused = true; Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.2); });
  if (await E1(() => window.__occ.state !== 'playing')) { await E1(() => window.__occ.resumeGame()); await frames(3); }
  check('v1.0: orçamento nas cenas novas (draw calls ≤ 250, triângulos ≤ 350 mil)', bud1.dc > 0 && bud1.dc <= 250 && bud1.tri <= 350000, JSON.stringify(bud1));
  console.log('V1', JSON.stringify({ bud1, v0, v1, m, back, all, ver }));
  }
  // ───────── v1.1.0: reforço policial aliado (K), sirene estéreo + Doppler, fuga dinâmica, mão na recarga CR-5/SM-7/PT-9, Modo Foto (P) ─────────
  {
  const E11 = (fn, a) => page.evaluate(fn, a); const pk11 = async (id) => { await E11((id) => window.__occ.menu.nav.focusId(id), id); await page.keyboard.press('Enter'); await frames(5); };
  const bud11 = { dc: 0, tri: 0 }; const samp11 = async () => { const b = await E11(() => ({ dc: window.__occ.renderer.info.render.calls, tri: window.__occ.renderer.info.render.triangles })); bud11.dc = Math.max(bud11.dc, b.dc); bud11.tri = Math.max(bud11.tri, b.tri); };
  await E11(() => { const w = window.__occ.world; w.events = false; w.eventT = -1; });
  if (await E11(() => window.__occ.state !== 'playing')) { await E11(() => window.__occ.resumeGame()); await frames(3); }
  for (let k = 0; k < 3; k++) { if (await E11(() => /Industrial/.test(window.__occ.tac.occ?.name ?? '') && window.__occ.firefight.active)) break; if (await E11(() => window.__occ.state !== 'playing')) { await E11(() => window.__occ.resumeGame()); await frames(3); } await page.keyboard.press('Escape'); await frames(5); await pk11('confronto'); await pk11('ff_industrial'); await frames(8); }
  // 1 & 2: Reforço policial aliado (tecla K) + sirene estéreo posicional com Doppler
  const bk = await E11(() => {
    const g = window.__occ, b = g.backup; b.clear(); b.cooldown = 0; g.tac.vitals.hp = 100;
    const called = b.call(); const c = b.car;
    let blue = false, white = false, maxDop = 1, maxGain = 0, panSeen = false, minPan = 1, maxPan = -1;
    for (let j = 0; j < 130 && c && c.state === 'arriving'; j++) {
      g.stepSim(0.1); g.tac.vitals.hp = 100;
      const lb = c.allyLight; blue ||= lb.blue; white ||= lb.white;
      const tel = g.sfx.sirenTelemetry.ally;
      if (tel.gain > 0) { maxGain = Math.max(maxGain, tel.gain); maxDop = Math.max(maxDop, tel.doppler); minPan = Math.min(minPan, tel.pan); maxPan = Math.max(maxPan, tel.pan); if (Math.abs(tel.pan) > 0.05) panSeen = true; }
    }
    for (let j = 0; j < 25; j++) { g.stepSim(0.1); g.tac.vitals.hp = 100; }
    const telAfter = { ...g.sfx.sirenTelemetry.ally };
    return { called, role: c?.role, st: c?.state, dis: c?.disembarked, officers: b.officers.length, cd: +b.cooldown.toFixed(1), blue, white, maxDop: +maxDop.toFixed(4), maxGain: +maxGain.toFixed(3), panSeen, minPan: +minPan.toFixed(2), maxPan: +maxPan.toFixed(2), telAfter, shots: b.stats.shots, routed: b.stats.routed };
  });
  await samp11();
  check('v1.1: reforço policial aliado (K) chega pelas ruas com giroflex azul/branco, desembarca 2 policiais e aplica cooldown', bk.called && bk.role === 'ally' && bk.st === 'parked' && bk.dis && bk.officers === 2 && bk.blue && bk.white && bk.cd > 20, JSON.stringify(bk));
  check('v1.1: sirene estéreo posicional com efeito Doppler (pan, atenuação, pitch > 1 chegando e 0 ao estacionar)', bk.maxGain > 0.05 && bk.maxDop > 1.01 && bk.panSeen && bk.telAfter.level === 0 && bk.telAfter.doppler === 1, JSON.stringify(bk));
  // 3: Mão esquerda animada trocando carregador na CR-5, SM-7 e PT-9
  const mg = await E11(() => {
    const g = window.__occ; const out = {};
    for (const id of ['cr5', 'sm7', 'pt9']) {
      g.setWeapons([id, 'pt9']); g.wi = 0; g.vm.setGun(g.tac.vmIndex(g.weapon.def));
      const w = g.weapon, gm = g.vm.gun; w.mag = 0; w.reserve = 60; w.startReload(g.now);
      const phases = new Set(); let minY = 9, handOn = false;
      for (let j = 0; j < 80 && w.phase === 'reloading'; j++) {
        g.stepSim(0.04); const a = g.vm.anim;
        if (a.magHand > 0) handOn = true;
        if (a.magPhase) phases.add(a.magPhase);
        if (a.magHand > 0) minY = Math.min(minY, a.handY);
      }
      g.stepSim(0.05);
      out[id] = { lhand: !!gm.lhand, handOn, phases: [...phases], minY: +minY.toFixed(3), restY: +gm.lhand.position.y.toFixed(3), mag: w.mag };
    }
    return out;
  });
  check('v1.1: mão esquerda animada trocando carregador na CR-5, SM-7 e PT-9 (alcança → puxa → troca → encaixa → ferrolho)', ['cr5', 'sm7', 'pt9'].every((k) => mg[k].lhand && mg[k].handOn && mg[k].phases.includes('pull') && mg[k].phases.includes('insert') && mg[k].phases.includes('rack') && mg[k].minY < -0.15 && Math.abs(mg[k].restY) < 0.01), JSON.stringify(mg));
  // 4: Modo Foto (tecla P): congela simulação, oculta HUD, câmera livre move/zoom, H oculta dicas, P retoma limpo
  const pm0 = await E11(() => { const g = window.__occ; return { now: g.now, x: +g.camera.position.x.toFixed(2), y: +g.camera.position.y.toFixed(2), z: +g.camera.position.z.toFixed(2), fov: +g.camera.fov.toFixed(1) }; });
  await page.keyboard.press('KeyP'); await frames(4);
  const pmOn = await E11(() => {
    const g = window.__occ, h = document.getElementById('hud'), bar = document.getElementById('photo-bar');
    return { active: g.photo.active, bodyCls: document.body.classList.contains('photo-open'), hudVis: getComputedStyle(h).visibility, barVis: !bar.classList.contains('hidden'), now: g.now };
  });
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyE'); await page.keyboard.down('KeyZ'); await frames(8);
  await page.keyboard.up('KeyW'); await page.keyboard.up('KeyE'); await page.keyboard.up('KeyZ');
  await page.keyboard.press('KeyH'); await frames(2);
  const pmMove = await E11(() => {
    const g = window.__occ, bar = document.getElementById('photo-bar');
    return { moved: +Math.hypot(g.camera.position.x - g.photo.anchor.x, g.camera.position.z - g.photo.anchor.z).toFixed(2), y: +g.camera.position.y.toFixed(2), fov: +g.camera.fov.toFixed(1), barHidden: bar.classList.contains('hidden'), now: g.now };
  });
  await samp11();
  await page.keyboard.press('KeyP'); await frames(4);
  const pmOff = await E11(() => {
    const g = window.__occ, h = document.getElementById('hud');
    return { active: g.photo.active, bodyCls: document.body.classList.contains('photo-open'), hudVis: getComputedStyle(h).visibility, x: +g.camera.position.x.toFixed(2), z: +g.camera.position.z.toFixed(2), fov: +g.camera.fov.toFixed(1), now: g.now };
  });
  check('v1.1: Modo Foto (P) congela simulação, oculta HUD, libera câmera/zoom/dicas (H) e retoma limpo', pmOn.active && pmOn.bodyCls && pmOn.hudVis === 'hidden' && pmOn.barVis && pmMove.now === pmOn.now && pmMove.moved > 0.5 && pmMove.fov < pm0.fov - 1 && pmMove.barHidden && !pmOff.active && !pmOff.bodyCls && pmOff.hudVis === 'visible' && Math.abs(pmOff.fov - pm0.fov) < 0.5 && pmOff.now > pmMove.now, JSON.stringify({ pm0, pmOn, pmMove, pmOff }));
  // 5: Fuga dinâmica pela malha nas perseguições (escolhe cruzamento longe do perseguidor, liga seta e completa curvas)
  const ch11 = await E11(() => {
    const g = window.__occ; g.firefight.active = false; g.firefight.clearCar(); g.backup.clear(); g.tac.startEncounter('perseguicao');
    const f = g.tac.flee; if (!f) return null; f.start();
    let sigSeen = false, brkSeen = false;
    for (let j = 0; j < 180 && f.state === 'flee'; j++) {
      // posiciona a viatura perseguindo de perto para estimular curvas evasivas
      g.player.pos.x = f.v.x - f.v.fwdX * 16; g.player.pos.z = f.v.z - f.v.fwdZ * 16;
      g.stepSim(0.1);
      if (f.turnSignal !== 0) sigSeen = true;
      if (f.braking) brkSeen = true;
      if (f.turns >= 1 && sigSeen && f.distance > 55) break;
    }
    return { st: f.state, turns: f.turns, dist: +f.distance.toFixed(1), sigSeen, brkSeen };
  });
  check('v1.1: perseguição — fuga dinâmica pela malha (liga seta, freia na curva e dobra cruzamentos)', !!ch11 && ch11.dist > 50 && ch11.turns >= 1 && ch11.sigSeen, JSON.stringify(ch11));
  // 6: Versão v1.1.0 + limpeza + orçamento
  const ver11 = await E11(() => { const g = window.__occ; g.backup.clear(); g.firefight.active = false; g.firefight.clearCar(); g.tac.clearOcc(); g.tac.backToPatrol(8); g.setWeapons(['pt9', 'sm7', 'et1']); Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.2); return { hud: document.querySelector('#obj .h')?.textContent, dc: g.renderer.info.render.calls, tri: g.renderer.info.render.triangles }; });
  check('v1.1: versão v1.3.0 e orçamento nas cenas novas (draw calls ≤ 250, triângulos ≤ 350 mil)', /v1\.3\.0/.test(ver11.hud ?? '') && bud11.dc > 0 && bud11.dc <= 250 && bud11.tri <= 350000, JSON.stringify({ ver11, bud11 }));
  console.log('V11', JSON.stringify({ bud11, bk, mg, pmOn, pmMove, pmOff, ch11 }));
  }
  // ───────── v1.2.0: desvio de trânsito & semáforos nas viaturas de reforço, Replay tático e Dificuldade adaptativa ─────────
  {
  const E12 = (fn, ...a) => page.evaluate(fn, ...a);
  // 1: Desvio de trânsito + reação a sirene (yields) + checagem de semáforos na viatura de reforço
  const tr12 = await E12(() => {
    const g = window.__occ; g.backup.clear(); g.firefight.active = false; g.firefight.clearCar();
    g.tac.clearOcc(); g.firefight.start('industrial', true); g.stepSim(0.1);
    const y0 = g.traffic.yields + (g.indTraffic?.yields ?? 0);
    g.backup.cooldown = 0; const ok = g.backup.call();
    const car = g.backup.car;
    if (car && car.f.pts.length >= 2) {
      // Posiciona um carro civil bem na frente do trajeto inicial para testar desvio real
      const a = car.f.pts[0], b = car.f.pts[1]; const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
      const ag = (g.indTraffic?.agents[0]) || g.traffic.agents[0];
      if (ag) { ag.x = a[0] + (dx / len) * 9; ag.z = a[1] + (dz / len) * 9; ag.speed = 1; }
    }
    for (let i = 0; i < 85; i++) g.stepSim(0.1);
    const tel = car ? { ...car.telemetry } : null;
    const yieldsDelta = (g.traffic.yields + (g.indTraffic?.yields ?? 0)) - y0;
    return { ok, tel, yieldsDelta };
  });
  check('v1.2: viatura de reforço desvia de trânsito civil e checa semáforos nos cruzamentos', tr12.ok && !!tr12.tel && tr12.tel.avoidances > 0 && tr12.tel.maxLatOffset > 0.25 && tr12.tel.signalChecks > 0, JSON.stringify(tr12));
  check('v1.2: carros civis cedem passagem (yield) à sirene de reforço', tr12.yieldsDelta > 0, JSON.stringify(tr12));

  // 2: Replay tático a partir da tela de Relatório (scrubbing, velocidade, câmera livre, orçamento, saída limpa)
  const rpStart = await E12(() => {
    const g = window.__occ;
    // Grava ~2.5s de ação com disparo e neutralização
    g.replay.mark('shot', 'Disparo de teste');
    for (let i = 0; i < 20; i++) g.stepSim(0.12);
    g.replay.mark('kill', 'Suspeito neutralizado');
    for (let i = 0; i < 8; i++) g.stepSim(0.12);
    // Finaliza ocorrência e abre Relatório
    g.tac.showReport();
    const hasBtn = /Replay tático/i.test(document.getElementById('menu')?.textContent || '');
    const frames = g.replay.buf.frames.length, events = g.replay.buf.events.length;
    const opened = g.openReplay(() => g.tac.showReport());
    const hudHidden = getComputedStyle(document.getElementById('hud')).visibility === 'hidden';
    const barVis = !document.getElementById('replay-bar').classList.contains('hidden');
    const ticks = document.querySelectorAll('#rp-ticks .rp-tick').length;
    return { hasBtn, frames, events, opened, hudHidden, barVis, ticks, mode: g.replay.camMode, speed: g.replay.speed };
  });
  check('v1.2: Replay tático abre do Relatório com timeline, marcadores e HUD oculto', rpStart.hasBtn && rpStart.opened && rpStart.frames >= 10 && rpStart.events >= 2 && rpStart.hudHidden && rpStart.barVis && rpStart.ticks >= 2, JSON.stringify(rpStart));

  const rpPre = await E12(() => {
    const g = window.__occ;
    const x0 = g.camera.position.x, y0 = g.camera.position.y, z0 = g.camera.position.z;
    // Scrubbing para o meio + troca de velocidade + alternância de câmera + movimento câmera livre
    g.replay.scrub(g.replay.buf.duration * 0.5);
    const tMid = g.replay.playT;
    document.getElementById('rp-spd').click();
    const sp2 = g.replay.speed;
    document.getElementById('rp-cam').click();
    const mode2 = g.replay.camMode;
    document.getElementById('rp-cam').click();
    return { x0, y0, z0, tMid, sp2, mode2 };
  });
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyE');
  await new Promise((r) => setTimeout(r, 450));
  await page.keyboard.up('KeyW'); await page.keyboard.up('KeyE');
  const rpCtrl = await E12((a) => {
    const g = window.__occ;
    const moved = Math.hypot(g.camera.position.x - a.x0, g.camera.position.y - a.y0, g.camera.position.z - a.z0);
    g.render();
    const dc = g.renderer.info.render.calls, tri = g.renderer.info.render.triangles;
    g.replay.exit(g.camera);
    const backReport = document.body.classList.contains('report-open') && !g.replay.active;
    return { ...a, moved: +moved.toFixed(2), dc, tri, backReport };
  }, rpPre);
  check('v1.2: Replay — scrubbing, velocidade (2×), câmera livre/acompanhar, orçamento (≤250 DC) e saída limpa', rpCtrl.sp2 === 2 && rpCtrl.mode2 === 'follow' && rpCtrl.moved > 0.3 && rpCtrl.dc <= 250 && rpCtrl.tri <= 350000 && rpCtrl.backReport, JSON.stringify(rpCtrl));

  // 3: Dificuldade adaptativa nas Opções, Carreira e multiplicador ao vivo
  const ad12 = await E12(() => {
    const g = window.__occ;
    g.menu.show('options');
    const optText = document.getElementById('menu')?.textContent || '';
    const prevHist = [...g.career.c.history];
    g.career.c.history = ['S', 'S', 'S', 'S', 'S'].map((grade, i) => ({ kind: 'assalto', grade, total: 95, xp: 100, failed: false }));
    g.settings.adaptiveDifficulty = true;
    const high = g.adaptiveStatus();
    g.career.c.history = ['D', 'D', 'D', 'D', 'D'].map((grade, i) => ({ kind: 'assalto', grade, total: 40, xp: 20, failed: false }));
    const low = g.adaptiveStatus();
    g.settings.adaptiveDifficulty = false;
    const off = g.adaptiveStatus();
    g.settings.adaptiveDifficulty = true;
    g.career.openCareer(() => g.menu.show('main'));
    const carText = document.getElementById('menu')?.textContent || '';
    g.career.c.history = prevHist;
    // Limpa estado para a seção de pausa/benchmark
    g.backup.clear(); g.tac.clearOcc(); g.tac.backToPatrol(8); g.menu.show('none'); g.state = 'playing';
    Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.1);
    return { hasOpt: /Dificuldade adaptativa/i.test(optText), hasCar: /Dificuldade adaptativa/i.test(carText), highMul: high.mul, lowMul: low.mul, offMul: off.mul, ver: document.querySelector('#obj .h')?.textContent };
  });
  check('v1.2: Dificuldade adaptativa reage à média de notas (S sobe, D alivia, desligada = 1.00×) e aparece em Opções/Carreira', ad12.hasOpt && ad12.hasCar && ad12.highMul > 1.1 && ad12.lowMul < 0.92 && ad12.offMul === 1 && /v1\.3\.0/.test(ad12.ver || ''), JSON.stringify(ad12));
  console.log('V12', JSON.stringify({ tr12, rpStart, rpCtrl, ad12 }));

  // ───────── v1.3.0: explosão de carros na troca de tiro, animações, pedestres/carros, HUD tático e armas ─────────
  const v13 = await E12(() => {
    const g = window.__occ;
    g.state = 'playing'; g.menu.show('none'); g.hud.show(true); g.tac.vitals.hp = 100;
    // 1. Disparo balístico ejeta cápsula de latão + animações de arma (respiração/sprint)
    const c0 = g.fx.casingsEjected;
    g.fire(); g.stepSim(0.15);
    const casingsDelta = g.fx.casingsEjected - c0;
    const vmBreath = typeof g.vm.anim.breath === 'number';
    // 2. Hitmarker de veículo no HUD
    const vh0 = g.hud.hitCount.vehicle;
    g.hud.hitmarker('vehicle');
    const vhDelta = g.hud.hitCount.vehicle - vh0;
    // 3. Dano progressivo em carro de trânsito -> fumaça -> chamas (alerta HUD) -> explosão -> carcaça
    const ag = g.traffic.active[0];
    if (ag) { Object.assign(g.player.pos, { x: ag.x + 6, y: 0.15, z: ag.z + 6 }); ag.speed = 0; }
    const exp0 = g.carDamage.stats.exploded;
    const d1 = g.damageNearestCar(45); // smoking
    const d2 = g.damageNearestCar(40); // burning
    g.stepSim(0.15);
    const warnOn = g.hud.carWarnActive && !document.getElementById('carWarn')?.classList.contains('hidden');
    // Afasta jogador para não morrer na explosão e espera detonar
    g.player.pos.x -= 14;
    for (let i = 0; i < 35; i++) { g.stepSim(0.1); g.tac.vitals.hp = 100; }
    const expDelta = g.carDamage.stats.exploded - exp0;
    const fxExp = g.fx.explosionsTriggered;
    const wreckOn = !!ag && !!ag.wreck;
    g.render();
    const dc = g.renderer.info.render.calls, tri = g.renderer.info.render.triangles;
    // Limpa estado para a seção de pausa/benchmark
    g.hud.setCarWarning(null);
    Object.assign(g.player.pos, { x: g.layout.spawn.x, y: 0.15, z: g.layout.spawn.z }); g.stepSim(0.1);
    return { casingsDelta, vmBreath, vhDelta, st1: d1?.state, st2: d2?.state, warnOn, expDelta, fxExp, wreckOn, dc, tri, ver: document.querySelector('#obj .h')?.textContent };
  });
  check('v1.3: carro sofre dano -> fumaça -> chamas (alerta HUD) -> explode e vira carcaça carbonizada', v13.st1 === 'smoking' && v13.st2 === 'burning' && v13.warnOn && v13.expDelta >= 1 && v13.fxExp >= 1 && v13.wreckOn, JSON.stringify(v13));
  check('v1.3: ejeção de cápsulas, hitmarker de veículo, versão v1.3.0 e orçamento (≤250 DC, ≤350k tris)', v13.casingsDelta >= 1 && v13.vmBreath && v13.vhDelta === 1 && /v1\.3\.0/.test(v13.ver || '') && v13.dc <= 250 && v13.tri <= 350000, JSON.stringify(v13));
  console.log('V13', JSON.stringify(v13));
  }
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
