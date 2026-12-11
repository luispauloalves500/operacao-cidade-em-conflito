// Ferramenta de desenvolvimento: abre o build e tira screenshots de câmeras livres (VIEWS=json) + perf.
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const PORT = 4197; const OUT = process.env.OUT || '/tmp/occview/';
import { mkdirSync } from 'node:fs'; mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { stdio: 'pipe' });
await new Promise((res) => server.stdout.on('data', (d) => { if (String(d).includes(String(PORT))) res(); }));
const views = JSON.parse(process.env.VIEWS || '[]');
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'] });
try {
  const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[v]')) errs.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/?preset=${process.env.PRESET || 'medio'}`);
  await page.waitForFunction(() => window.__occ?.state === 'menu', { timeout: 180000 });
  if (process.env.EVAL) console.log(await page.evaluate(process.env.EVAL));
  for (const [i, v] of views.entries()) {
    await page.evaluate((v) => window.__occ.freeCam(...v), v);
    const f0 = await page.evaluate(() => window.__occ.frameCount); await page.waitForFunction((t) => window.__occ.frameCount >= t, { timeout: 60000 }, f0 + 4);
    const info = await page.evaluate(() => ({ ...window.__occ.frameInfo, far: window.__occ.morro.farMode }));
    await page.screenshot({ path: `${OUT}v${i}.png` }); console.log(i, JSON.stringify(v), JSON.stringify(info));
  }
  console.log('errors', errs.slice(0, 10));
} finally { await browser.close(); server.kill(); }
