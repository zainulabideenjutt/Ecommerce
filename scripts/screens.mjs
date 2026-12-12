// Fast look at pages without clicking through a browser: screenshots at phone, tablet and desktop
// sizes in light and dark, plus a one-line text report per screen (HTTP status, sideways scroll,
// console errors). Runs against the server on :3000 (set BASE_URL to change it), best on a
// production build (npm run build && npm run start), where pages answer at once.
// Usage: npm run screens -- /account/login /shop [--sizes=375,768,1280] [--themes=light,dark]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const paths = args.filter((a) => !a.startsWith('--'));
if (paths.length === 0) {
  console.error('Usage: npm run screens -- /path [/path ...] [--sizes=375,768,1280] [--themes=light,dark]');
  process.exit(1);
}
const base = process.env.BASE_URL ?? 'http://localhost:3000';
const sizes = option('sizes', '375,768,1280').split(',').map(Number);
const themes = option('themes', 'light,dark').split(',');
const heights = { 375: 812, 768: 1024, 1280: 800 };
const outDir = 'test-results/screens';
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
let problems = 0;
for (const path of paths) {
  for (const width of sizes) {
    for (const theme of themes) {
      const context = await browser.newContext({
        viewport: { width, height: heights[width] ?? 900 },
        isMobile: width < 768,
        hasTouch: width < 1024,
        colorScheme: theme,
      });
      await context.addInitScript((t) => localStorage.setItem('theme', t), theme);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      const response = await page.goto(base + path, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const name = path.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home';
      const file = `${outDir}/${name}-${theme}-${width}.png`;
      await page.screenshot({ path: file });
      const bad = !response?.ok() || overflow !== 0 || errors.length > 0;
      if (bad) problems++;
      const errorText = errors.length ? ` (${errors.join(' | ')})` : '';
      console.log(
        `${bad ? 'FAIL' : 'ok  '} ${path} ${width}px ${theme}: status ${response?.status()}, sideways scroll ${overflow}px, console errors ${errors.length}${errorText} -> ${file}`,
      );
      await context.close();
    }
  }
}
await browser.close();
process.exit(problems ? 1 : 0);
