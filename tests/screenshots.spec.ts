import { expect, test, type Page } from '@playwright/test';

// Real pages playing the real recordings. `npm run shots` writes docs/screenshots,
// and a plain test run checks that the app still matches them.
test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 1000 } });

const play = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const finished = (page: Page) => expect(page.locator('.shell')).toHaveAttribute('data-state', 'done', { timeout: 60_000 });

test.beforeEach(({ page }) => page.goto('/'));

test('hero', async ({ page }) => {
  await play(page, 'git clone');
  await finished(page);
  await expect(page).toHaveScreenshot('hero.png');
});

test('settled lines', async ({ page }) => {
  await play(page, 'pip install');
  // pip's spinner rests here for almost a second in the recording.
  await expect(page.locator('.xterm-rows')).toContainText('Installing build dependencies ... \\');
  await expect(page.locator('.stage')).toHaveScreenshot('settled-lines.png');
});

test('exit code', async ({ page }) => {
  await play(page, 'pip install');
  await finished(page);
  await expect(page.locator('.said')).toHaveScreenshot('exit-code.png');
});

test('text view', async ({ page }) => {
  await play(page, 'git clone');
  await finished(page);
  await page.locator('.xterm-helper-textarea').press('Alt+F2');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveScreenshot('text-view.png');
});

test('comparison', async ({ page }) => {
  await page.getByRole('radio', { name: 'screenReaderMode' }).check();
  await play(page, 'npm install');
  await finished(page);
  await page.waitForTimeout(1500);
  await expect(page.locator('.stage')).toHaveScreenshot('screen-reader-mode.png');
});
