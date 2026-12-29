import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

// The built add-on on a bare terminal, without the demo.
const files: Record<string, string> = {
  '/bare/index.js': '../dist/index.js',
  '/bare/settle.js': '../dist/settle.js',
  '/bare/xterm.mjs': '../node_modules/@xterm/xterm/lib/xterm.mjs',
};

async function bare(page: Page, options: object, order: 'before open' | 'after open') {
  await page.route('**/bare/*', (route) => {
    const file = files[new URL(route.request().url()).pathname];
    return route.fulfill({ path: fileURLToPath(new URL(file, import.meta.url)), contentType: 'text/javascript' });
  });
  await page.goto('/');
  await page.evaluate(
    async ({ options, order, addon, xterm }) => {
      const [{ Readout }, { Terminal }] = await Promise.all([import(addon), import(xterm)]);
      document.body.innerHTML = '<div id="bare"></div>';
      const term = new Terminal({ cols: 80, rows: 24 });
      const readout = new Readout(options);
      if (order === 'before open') term.loadAddon(readout);
      term.open(document.querySelector('#bare'));
      if (order === 'after open') term.loadAddon(readout);
      Object.assign(window, { term, readout });
    },
    { options, order, addon: '/bare/index.js', xterm: '/bare/xterm.mjs' },
  );
}
const write = (page: Page, data: string) => page.evaluate((data) => (window as any).term.write(data), data);
const region = (page: Page) => page.locator('.readout-live');

for (const order of ['before open', 'after open'] as const) {
  test(`one call works ${order}`, async ({ page }) => {
    await bare(page, {}, order);
    await expect(region(page)).toHaveAttribute('aria-live', 'polite');
    await write(page, 'hello\r\n');
    await expect(region(page)).toHaveText('hello');
  });
}

test('a flood is cut to the last lines, and says so', async ({ page }) => {
  await bare(page, { maxLines: 3 }, 'after open');
  await write(page, Array.from({ length: 50 }, (_, i) => `line ${i}\r\n`).join(''));
  await expect(region(page)).toHaveText('47 earlier lines not read line 47 line 48 line 49');
});

test('the key can be changed', async ({ page }) => {
  await bare(page, { key: 'Control+Shift+O' }, 'after open');
  const input = page.locator('.xterm-helper-textarea');
  await expect(input).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+O');
  await input.press('Alt+F2');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await input.press('Control+Shift+O');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('dispose removes everything it added', async ({ page }) => {
  await bare(page, {}, 'after open');
  await page.evaluate(() => (window as any).readout.dispose());
  await expect(region(page)).toHaveCount(0);
  await page.locator('.xterm-helper-textarea').press('Alt+F2');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
