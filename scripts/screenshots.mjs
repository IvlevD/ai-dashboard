// Usage: node scripts/screenshots.mjs [baseUrl]  — needs a running preview server (npm run preview)
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const base = process.argv[2] || 'http://127.0.0.1:4173/';
const exe = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const sizes = [
  ['ultrawide-3440x1440', 3440, 1440, 1, false],
  ['superultrawide-5120x1440', 5120, 1440, 1, false],
  ['iphone-promax-landscape-932x430', 932, 430, 3, true],
  ['ipad-mini-portrait-744x1133', 744, 1133, 2, true],
  ['ipad-mini-landscape-1133x744', 1133, 744, 2, true],
];
fs.mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true });
for (const [name, w, h, dpr, mobile] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await page.goto(base + '?static', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `screenshots/${name}.png` });                 // first screen (what you see without scrolling)
  await page.screenshot({ path: `screenshots/${name}-full.png`, fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log(name, 'pageHeight', await page.evaluate(() => document.documentElement.scrollHeight), 'hOverflow', overflow, errs.length ? 'ERRORS: ' + errs.join(' | ') : '');
  await ctx.close();
}
await browser.close();
