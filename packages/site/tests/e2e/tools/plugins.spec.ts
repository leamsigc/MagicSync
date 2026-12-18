import { test, expect } from '@playwright/test';

test.describe('Draw Plugin (Pencil/Brush)', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
        await page.waitForSelector('[data-testid="tab-elements"]', { timeout: 10000 });
    });

    test('should activate pencil tool', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');

        await page.locator('button:has-text("Draw")').click();
    });

    test('should draw on canvas with mouse', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.locator('button:has-text("Draw")').click();

        const canvas = page.locator('canvas.upper-canvas').first();
        await canvas.hover();

        await canvas.click({ position: { x: 100, y: 100 } });
        await page.mouse.move(200, 200);
        await page.mouse.up();

        await page.click('[data-testid="tab-layers"]');
    });

    test('should stop drawing mode when switching tools', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.locator('button:has-text("Draw")').click();

        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="tab-layers"]');
        await expect(page.locator('[data-layer-id]', { hasText: 'rect' })).toHaveCount(1);
    });
});

test.describe('Shadow Plugin', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
    });

    test('should toggle shadow on shape', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="add-shadow"]');

        await expect(page.locator('input[placeholder="Blur"]')).toBeVisible();
    });

    test('should adjust shadow offset X', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.click('[data-testid="add-shadow"]');

        const shadowPanel = page.locator('div.bg-elevated').filter({ has: page.getByPlaceholder('Blur') });
        const offsetXInput = shadowPanel.getByLabel('X');
        await offsetXInput.fill('15');
        await offsetXInput.blur();

        await expect(offsetXInput).toHaveValue('15');
    });

    test('should adjust shadow offset Y', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.click('[data-testid="add-shadow"]');

        const shadowPanel = page.locator('div.bg-elevated').filter({ has: page.getByPlaceholder('Blur') });
        const offsetYInput = shadowPanel.getByLabel('Y');
        await offsetYInput.fill('20');
        await offsetYInput.blur();

        await expect(offsetYInput).toHaveValue('20');
    });

    test('should adjust shadow blur', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.click('[data-testid="add-shadow"]');

        const blurInput = page.locator('input[placeholder="Blur"]');
        await blurInput.fill('25');
        await blurInput.blur();

        await expect(blurInput).toHaveValue('25');
    });

    test('should change shadow color', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.click('[data-testid="add-shadow"]');

        const colorTrigger = page.locator('[data-testid="input-shadow-color"]');
        await colorTrigger.click();
        await page.getByLabel('Hex value').fill('#ff0000');

        await expect(colorTrigger).toHaveAttribute('data-color', /ff0000/i);
        await page.keyboard.press('Escape');
    });

    test('should disable shadow with toggle', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.click('[data-testid="add-shadow"]');

        const shadowPanel = page.locator('div.bg-elevated').filter({ has: page.getByPlaceholder('Blur') });
        await shadowPanel.getByRole('switch').click();

        await expect(shadowPanel).toHaveCount(0);
        await expect(page.getByPlaceholder('Blur')).toHaveCount(0);
    });
});

test.describe('Export Plugin', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
    });

    test('should switch to export tab', async ({ page }) => {
        await page.click('button:has-text("Export")');

        await expect(page.locator('text=Export your creation')).toBeVisible();
    });

    test('should show download PNG button', async ({ page }) => {
        await page.click('button:has-text("Export")');

        const downloadBtn = page.locator('button:has-text("Download PNG")');
        await expect(downloadBtn).toBeVisible();
    });

    test('should trigger PNG download', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('button:has-text("Export")');

        const downloadPromise = page.waitForEvent('download');
        await page.click('button:has-text("Download PNG")');

        const download = await downloadPromise;
        expect(download.suggestedFilename()).toContain('.png');
    });
});
