// Ferramenta de desenvolvimento: abre o build e roda um roteiro (módulo passado como argumento) com helpers.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
const PORT = 4198; const OUT = process.env.OUT || '/tmp/occplay/'; mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock', ...(process.env.OUTDIR ? ['--outDir', process.env.OUTDIR] : [])], { stdio: 'pipe' });
await new Promise((res) => server.stdout.on('data', (d) => { if (String(d).includes(String(PORT))) res(); }));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'] });
try {
  const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); else if (m.text().startsWith('[p]')) console.log(m.text()); });
  await page.goto(`http://localhost:${PORT}/?preset=${process.env.PRESET || 'medio'}`);
  await page.waitForFunction(() => window.__occ?.state === 'menu', { timeout: 180000 });
  const frames = async (n = 3) => { const f0 = await page.evaluate(() => window.__occ.frameCount); await page.waitForFunction((t) => window.__occ.frameCount >= t, { timeout: 60000, polling: 50 }, f0 + n); };
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  const shot = async (name) => { await frames(3); await page.screenshot({ path: OUT + name + '.png' }); };
  const mod = await import(pathToFileURL(process.argv[2]).href);
  await mod.default({ page, frames, ev, shot });
  console.log('errors', errs.slice(0, 10));
} catch (e) { console.log('FAIL', e); } finally { await browser.close(); server.kill(); }
