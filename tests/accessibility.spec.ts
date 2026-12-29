import { writeFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const play = async (page: Page, name: string) => {
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.locator('.shell')).toHaveAttribute('data-state', 'done', { timeout: 20_000 });
};
const input = (page: Page) => page.locator('.xterm-helper-textarea');

test('axe finds no serious issues', async ({ page }) => {
  const scans: object[] = [];
  const scan = async (state: string) => {
    const { violations, incomplete, passes, testEngine } = await new AxeBuilder({ page }).analyze();
    const brief = (rules: typeof violations) =>
      rules.map(({ id, impact, help, nodes }) => ({ id, impact, help, targets: nodes.map((node) => node.target.join(' ')) }));
    scans.push({ state, axe: testEngine.version, rulesPassed: passes.length, violations: brief(violations), needsReview: brief(incomplete) });
    expect.soft(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical'), state).toEqual([]);
  };
  await page.goto('/');
  await scan('before playing');
  await play(page, 'git clone');
  await scan('after git clone');
  await input(page).press('Alt+F2');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.waitForTimeout(500);
  await scan('text view open');
  if (process.env.SAVE_RESULTS) {
    const saved = { measured: new Date().toISOString(), scans };
    writeFileSync(new URL('../docs/results/axe.json', import.meta.url), JSON.stringify(saved, null, 2) + '\n');
  }
});

// axe cannot judge contrast through translucent panels, so measure the real pixels:
// hide the text, photograph what is behind it, and take the worst pixel.
test('text contrast is 4.5 to 1 or better', async ({ page }) => {
  await page.goto('/');
  const measured: { state: string; checked: number; lowest: number; at: string }[] = [];
  const measure = async (state: string, scope: string) => {
    await page.waitForTimeout(1000); // let entry animations end
    const texts = await page.evaluate((scope) => {
      const found: { text: string; color: string; rects: number[][] }[] = [];
      const walker = document.createTreeWalker(document.querySelector(scope)!, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement!;
        if (!node.textContent!.trim() || parent.closest('.readout-live, .xterm-helpers, legend, script')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rects = [...range.getClientRects()].map((r) => [r.x, r.y, r.width, r.height]);
        found.push({ text: node.textContent!.trim().slice(0, 40), color: getComputedStyle(parent).color, rects });
      }
      for (const area of document.querySelectorAll<HTMLTextAreaElement>(`${scope} textarea[readonly]`)) {
        const r = area.getBoundingClientRect();
        found.push({ text: 'text view', color: getComputedStyle(area).color, rects: [[r.x + 4, r.y + 4, r.width - 8, r.height - 8]] });
      }
      return found;
    }, scope);
    const hide = await page.addStyleTag({ content: '* { color: transparent !important; caret-color: transparent !important; transition: none !important; }' });
    const shot = (await page.screenshot({ fullPage: false })).toString('base64');
    await hide.evaluate((style) => (style as HTMLElement).remove());
    const result = await page.evaluate(async ({ texts, shot }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
      context.drawImage(image, 0, 0);
      const light = (rgb: ArrayLike<number>) => {
        const [r, g, b] = [0, 1, 2].map((i) => rgb[i] / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      let [checked, lowest, at] = [0, Infinity, ''];
      for (const { text, color, rects } of texts) {
        const front = light(color.match(/[\d.]+/g)!.map(Number));
        for (const [x, y, w, h] of rects) {
          if (w < 1 || h < 1 || x < 0 || y < 0 || x + w > image.width || y + h > image.height) continue;
          const { data } = context.getImageData(x, y, w, h);
          checked++;
          for (let i = 0; i < data.length; i += 4) {
            const back = light([data[i], data[i + 1], data[i + 2]]);
            const ratio = (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
            if (ratio < lowest) [lowest, at] = [ratio, text];
          }
        }
      }
      return { checked, lowest: Math.floor(lowest * 100) / 100, at };
    }, { texts, shot });
    measured.push({ state, ...result });
  };

  await page.setViewportSize({ width: 1280, height: 1000 });
  await measure('before playing', 'main');
  await play(page, 'pip install');
  await measure('after pip install', 'main');
  await input(page).press('Alt+F2');
  await measure('text view open', 'dialog');
  console.table(measured);
  if (process.env.SAVE_RESULTS) {
    const saved = { measured: new Date().toISOString(), method: 'worst pixel behind each piece of text', states: measured };
    writeFileSync(new URL('../docs/results/contrast.json', import.meta.url), JSON.stringify(saved, null, 2) + '\n');
  }
  for (const { state, checked, lowest } of measured) {
    expect(checked, state).toBeGreaterThan(0);
    expect(lowest, state).toBeGreaterThanOrEqual(4.5);
  }
});

test('everything works from the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'npm install' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('.shell')).toHaveAttribute('data-state', 'done', { timeout: 20_000 });

  await page.keyboard.press('Tab');
  await expect(input(page)).toBeFocused();
  await page.keyboard.press('Alt+F2');
  const text = page.getByRole('textbox', { name: 'Terminal text, read only' });
  await expect(text).toBeFocused();
  await expect(text).toHaveValue(/Resolving deltas: 100% \(19424\/19424\), done\./);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(input(page)).toBeFocused();

  // The terminal does not trap Tab.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open as text' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'Readout' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'screenReaderMode' })).toBeChecked();
});

test('nothing scrolls sideways at 320 pixels wide', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  await play(page, 'git clone');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`motion with prefers-reduced-motion: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/');
    await page.evaluate(() => {
      (window as any).started = 0;
      for (const type of ['animationstart', 'transitionrun']) document.addEventListener(type, () => (window as any).started++, true);
    });
    await play(page, 'git clone');
    await page.getByRole('button', { name: 'Open as text' }).click();
    await page.waitForTimeout(500);
    const started = await page.evaluate(() => (window as any).started);
    if (reducedMotion === 'reduce') expect(started).toBe(0);
    else expect(started).toBeGreaterThan(0);
  });
}
