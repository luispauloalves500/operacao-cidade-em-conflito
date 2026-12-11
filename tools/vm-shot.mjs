import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
p.on('console', (m) => console.log('console:', m.text())); p.on('pageerror', (e) => console.log('err', e.message));
for (const [name, qs] of [['pistol-hip', 'g=0'], ['pistol-ads', 'g=0&aim=1'], ['carb-hip', 'g=1'], ['carb-ads', 'g=1&aim=1'], ['pistol-side', 'g=0&side=r'], ['carb-side', 'g=1&side=r'], ['pistol-l', 'g=0&side=l'], ['carb-l', 'g=1&side=l'], ['pistol-b', 'g=0&side=b'], ['carb-b', 'g=1&side=b']]) {
  await p.goto(`http://localhost:5199/tools/vm-preview.html?${qs}`); await p.waitForFunction('window.done', { timeout: 60000 });
  await p.screenshot({ path: `/tmp/vm-${name}.png` });
}
await b.close();
