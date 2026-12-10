// Renders the PNG icons the manifest and iOS need from public/icon.svg.
// Run with: node scripts/make-icons.cjs   (uses the Chromium that Playwright provides)
const { chromium } = require('playwright');
const { readFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..', 'public');
const svg = readFileSync(join(root, 'icon.svg'), 'utf8');
const outputs = [
  ['icons/icon-192.png', 192],
  ['icons/icon-512.png', 512],
  ['icons/apple-touch-icon.png', 180],
];

(async () => {
  mkdirSync(join(root, 'icons'), { recursive: true });
  const browser = await chromium.launch();
  for (const [file, size] of outputs) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    await page.screenshot({ path: join(root, file), omitBackground: false });
    await page.close();
    console.log('wrote', file);
  }
  await browser.close();
})();
