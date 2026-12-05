// usage: node render.js <svgdir> <outdir> name.svg:WxH:out.png ...
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const [dir, out, ...jobs] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const j of jobs) {
    const [name, size, png] = j.split(':');
    const [w, h] = size.split('x').map(Number);
    const svg = fs.readFileSync(path.join(dir, name), 'utf8');
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg style="display:block;width:${w}px;height:${h}px" `)}</body></html>`);
    await p.screenshot({ path: path.join(out, png), omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
  }
  await b.close();
})();
