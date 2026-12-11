// Exploração visual do CP03 (não faz parte do CI): spawn/armário/equipe e a ocorrência.
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const PORT = 4191; const OUT = process.env.OUT || '/workspace/occ-cp03-shots/explore/';
import { mkdirSync } from 'node:fs'; mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((res) => server.stdout.on('data', (d) => { if (String(d).includes(String(PORT))) res(); }));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
const frames = async (n = 3) => { const f0 = await page.evaluate(() => window.__occ?.frameCount ?? 0); await page.waitForFunction((t) => (window.__occ?.frameCount ?? 0) >= t, { timeout: 120000, polling: 50 }, f0 + n); };
try {
  await page.goto(`http://localhost:${PORT}/?preset=medio`); await page.waitForFunction(() => window.__occ?.state === 'menu', { timeout: 120000 });
  await page.evaluate(() => window.__occ.startPlay ? window.__occ['startPlay']() : null); await frames(10);
  const scene = process.argv[2] || 'all';
  const dbg = () => page.evaluate(() => JSON.stringify(window.__occ.tac.debug()));
  if (scene === 'all' || scene === 'spawn') {
    await page.evaluate(() => { const g = window.__occ; g.player.yaw = Math.PI; g.player.pitch = -0.1; }); await frames(30);
    await page.screenshot({ path: OUT + 'spawn-back.png' }); console.log('spawn', await dbg());
  }
  if (scene === 'all' || scene === 'site') {
    await page.evaluate(() => { const g = window.__occ; const o = g.tac.occ; const x = o.site.x + o.site.nx * 16, z = o.site.z + o.site.nz * 16; Object.assign(g.player.pos, { x, y: 0.2, z }); g.lookAtPoint(o.sx, 1.2, o.sz); g.tac.squad.resetTrail(x, z); for (const b of g.tac.squad.bots) { b.x = x + 1 + b.slot; b.z = z + 1; } });
    await frames(5); await page.screenshot({ path: OUT + 'site-0.png' });
    for (let i = 0; i < 4; i++) { await frames(25); console.log('t', i, await dbg()); }
    await page.screenshot({ path: OUT + 'site-1.png' });
  }
  console.log('errors', errs.slice(0, 5));
} catch (e) { console.log('ERR', e, errs.slice(0, 5)); }
await browser.close(); server.kill();
