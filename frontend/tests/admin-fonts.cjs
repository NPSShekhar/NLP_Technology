// Requires Playwright on NODE_PATH. Run after npm run build; no real APIs are called.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

(async () => {
  const root = path.resolve(__dirname, '..');
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', '5191', '--strictPort'], { cwd: root, stdio: 'pipe' });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Preview startup timed out')), 15000);
      server.stdout.on('data', data => {
        if (data.toString().includes('5191')) { clearTimeout(timeout); resolve(); }
      });
      server.once('error', error => { clearTimeout(timeout); reject(error); });
      server.once('exit', code => { clearTimeout(timeout); reject(Error(`Preview exited: ${code}`)); });
    });
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.route('https://fonts.googleapis.com/**', route => route.abort());
    await page.route('https://fonts.gstatic.com/**', route => route.abort());
    await page.route('https://www.google.com/recaptcha/**', route => route.abort());
    await page.route('**/api/**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ popups: [], banners: [], services: [], links: [] }) }));
    await page.addInitScript(() => sessionStorage.setItem('nlp.admin.authorization', 'Basic test-only'));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    const loadedFonts = [];
    page.on('response', response => {
      if (response.url().endsWith('.woff2')) loadedFonts.push({ url: response.url(), status: response.status() });
    });
    await page.goto('http://127.0.0.1:5191/admin');
    async function typography() {
      await page.getByRole('heading', { name: 'Content Management' }).waitFor();
      return page.evaluate(async () => {
        await Promise.all(['DM Sans', 'Space Grotesk', 'Sora'].map(family => document.fonts.load(`700 20px "${family}"`)));
        await document.fonts.ready;
        const heading = document.querySelector('h1');
        const tab = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Banner');
        return {
          heading: getComputedStyle(heading).fontFamily,
          body: getComputedStyle(tab).fontFamily,
          widths: [heading.getBoundingClientRect().width, tab.getBoundingClientRect().width],
          faces: ['DM Sans', 'Space Grotesk', 'Sora'].map(family => ({ family, loaded: document.fonts.check(`700 20px "${family}"`) })),
        };
      });
    }
    const before = await typography();
    assert.match(before.heading, /Space Grotesk/);
    assert.match(before.body, /DM Sans/);
    assert.ok(before.faces.every(face => face.loaded), JSON.stringify({ before, loadedFonts }));
    assert.equal(loadedFonts.length, 3);
    await cdp.send('Network.clearBrowserCache');
    await page.reload();
    assert.deepEqual(await typography(), before);
    assert.equal(loadedFonts.length, 6);
    assert.ok(loadedFonts.every(font => font.status === 200 && font.url.startsWith('http://127.0.0.1:5191/assets/')));
    console.log('PASS: all three local fonts load with Google Fonts blocked; cache-disabled reload preserves admin typography and element widths.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
