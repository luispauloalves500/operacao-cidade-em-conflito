import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const PORT = 4192;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((res) => server.stdout.on('data', (d) => { if (String(d).includes(String(PORT))) res(); }));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
const frames = async (n = 3) => { const f0 = await page.evaluate(() => window.__occ?.frameCount ?? 0); await page.waitForFunction((t) => (window.__occ?.frameCount ?? 0) >= t, { timeout: 120000, polling: 50 }, f0 + n); };
await page.goto(`http://localhost:${PORT}/?preset=medio`); await page.waitForFunction(() => window.__occ?.state === 'menu', { timeout: 120000 });
await page.evaluate(() => window.__occ['startPlay']()); await frames(10);
const P = () => page.evaluate(() => { const g = window.__occ; const p = g.player; return JSON.stringify({ st: g.state, x: +p.pos.x.toFixed(2), z: +p.pos.z.toFixed(2), sp: +p.horizontalSpeed.toFixed(2), sprint: p.sprinting, stam: p.stamina, bots: g.tac.squad.bots.map((b) => [+b.x.toFixed(1), +b.z.toFixed(1)]) }); });
await page.evaluate(() => window.__occ.input.simKey('KeyW', true));
for (let i = 0; i < 4; i++) { await frames(10); console.log('W', await P()); }
await page.evaluate(() => window.__occ.input.simKey('ShiftLeft', true));
for (let i = 0; i < 6; i++) { await frames(10); console.log('S', await P()); }
await page.screenshot({ path: '/workspace/occ-cp03-shots/explore/sprint.png' });
await browser.close(); server.kill();
