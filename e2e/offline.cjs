// Airplane-mode test for the production build.
// Serves dist/ under /arrows/ (as GitHub Pages does), lets the service worker install,
// cuts the network and checks the game still loads and plays. Then simulates a new
// deploy and checks the old cache is dropped. Exits non-zero on the first failure.
//
//   npm run e2e        (builds first)
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SUBPATH = '/arrows/';
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

function serve(root) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!p.startsWith(SUBPATH)) return res.writeHead(404).end();
    p = p.slice(SUBPATH.length) || 'index.html';
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, () => resolve(server)));
}

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
  if (!ok) failures++;
}

(async () => {
  const dist = path.join(__dirname, '..', 'dist');
  if (!fs.existsSync(path.join(dist, 'sw.js'))) throw new Error('dist/sw.js missing: run the build first');
  // Work on a copy: the redeploy step edits sw.js.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flechas-e2e-'));
  fs.cpSync(dist, root, { recursive: true });
  const server = await serve(root);
  const base = `http://localhost:${server.address().port}${SUBPATH}`;

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()}`));

  try {
    await page.goto(base);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    check('service worker controls the page', await page.evaluate(() => !!navigator.serviceWorker.controller));

    const cdp = await ctx.newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    check('installable as an app', installabilityErrors.length === 0, JSON.stringify(installabilityErrors));

    await ctx.setOffline(true);
    await page.reload();
    await page.waitForTimeout(300);
    const where = async () => `${await page.textContent('#where')} · ${await page.textContent('#count')}`;
    const context = await where();
    check('loads with no network', /^Nivel \d+ · \d+ flechas/.test(context), context);

    const before = await where();
    await page.click('#hint');
    await page.focus('#board');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    const after = await where();
    check('plays a move offline', before !== after, `${before} -> ${after}`);

    await page.click('#mode');
    await page.waitForTimeout(300);
    const daily = await where();
    check('daily challenge builds offline', /^Reto del /.test(daily), daily);

    await page.goto(`${base}?seed=5`);
    check('any URL under the app opens offline', !!(await page.textContent('#where')));

    // New deploy: a changed worker must replace the cache, not add to it.
    await ctx.setOffline(false);
    const swFile = path.join(root, 'sw.js');
    fs.writeFileSync(swFile, fs.readFileSync(swFile, 'utf8').replace(/const VERSION = "[0-9a-f]+"/, 'const VERSION = "e2eredeploy0"'));
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
    // Install, activate and cache cleanup happen in the background: poll for up to 5s.
    let keys = [];
    for (let i = 0; i < 50; i++) {
      keys = await page.evaluate(() => caches.keys());
      if (keys.length === 1 && keys[0] === 'flechas-e2eredeploy0') break;
      await page.waitForTimeout(100);
    }
    check('a new deploy replaces the old cache', keys.length === 1 && keys[0] === 'flechas-e2eredeploy0', JSON.stringify(keys));

    check('no errors or failed requests', problems.length === 0, problems.join(' | '));
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
