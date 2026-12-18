import { test, expect } from '@playwright/test';

test.describe('Shape Tools', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
        await page.locator('button[data-testid="tab-elements"]').click();
    });

    test('should add a rectangle', async ({ page }) => {
        await page.locator('button[data-testid="add-rect"]').click();

        await page.locator('button[data-testid="tab-layers"]').click();
        await expect(page.locator('[data-layer-id]')).toHaveCount(1);
        await expect(page.locator('[data-layer-id]').first()).toContainText('rect');
    });

    test('should add a circle', async ({ page }) => {
        await page.locator('button[data-testid="add-circle"]').click();

        await page.locator('button[data-testid="tab-layers"]').click();
        await expect(page.locator('[data-layer-id]')).toHaveCount(1);
        await expect(page.locator('[data-layer-id]').first()).toContainText('circle');
    });

    test('should add a triangle', async ({ page }) => {
        await page.locator('button[data-testid="add-triangle"]').click();

        await page.locator('button[data-testid="tab-layers"]').click();
        await expect(page.locator('[data-layer-id]')).toHaveCount(1);
        await expect(page.locator('[data-layer-id]').first()).toContainText('triangle');
    });
});
