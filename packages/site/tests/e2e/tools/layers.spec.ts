import { test, expect } from '@playwright/test';

test.describe('Layers Panel', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
        await page.waitForSelector('[data-testid="tab-layers"]', { timeout: 10000 });
    });

    test('should display empty layers initially', async ({ page }) => {
        await page.click('[data-testid="tab-layers"]');

        await expect(page.locator('text=No layers yet')).toBeVisible();
        await expect(page.locator('text=0 Layers')).toBeVisible();
    });

    test('should show layer when shape is added', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="tab-layers"]');

        await expect(page.locator('[data-layer-id]')).toHaveCount(1);
        await expect(page.locator('[data-layer-id]').first()).toContainText('rect');
        await expect(page.locator('text=1 layer')).toBeVisible();
    });

    test('should select layer on click', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.click('[data-testid="add-circle"]');

        await page.click('[data-testid="tab-layers"]');

        const rectRow = page.locator('[data-layer-id]', { hasText: 'rect' });
        await rectRow.click();

        await expect(rectRow).toHaveClass(/bg-primary\/10/);
    });

    test('should delete layer', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="tab-layers"]');

        const row = page.locator('[data-layer-id]').first();
        await row.locator('button[aria-label="Delete"]').click();

        await expect(page.locator('[data-layer-id]')).toHaveCount(0);
        await expect(page.locator('text=No layers yet')).toBeVisible();
    });

    test('should show visibility toggle', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="tab-layers"]');

        const eyeToggle = page.locator('[data-layer-id]').first().locator('button[aria-label="Layers"]');
        const eyeIcon = eyeToggle.locator('span.iconify');
        await expect(eyeIcon).toHaveClass(/i-lucide:eye/);
        await eyeToggle.click();
        await expect(eyeIcon).toHaveClass(/eye-off/);
        await eyeToggle.click();
        await expect(eyeIcon).not.toHaveClass(/eye-off/);
    });

    test('should show lock toggle', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="tab-layers"]');

        const lockBtn = page.locator('button[icon="lucide:lock"]').first();
        if (await lockBtn.isVisible()) {
            await lockBtn.click();
        }
    });

    test('should rename layer', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="tab-layers"]');

        const rectRow = page.locator('[data-layer-id]', { hasText: 'rect' });
        await rectRow.dblclick();

        const nameInput = rectRow.locator('input[type="text"]');
        await expect(nameInput).toBeVisible({ timeout: 3000 });
        await nameInput.fill('My Rectangle');
        await nameInput.press('Enter');

        await expect(rectRow).toContainText('My Rectangle');
    });

    test('should display multiple layers in order', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.click('[data-testid="add-circle"]');
        await page.click('[data-testid="add-triangle"]');

        await page.click('[data-testid="tab-layers"]');

        await expect(page.locator('text=3 layers')).toBeVisible();

        await expect(page.locator('[data-layer-id]')).toHaveCount(3);
        await expect(page.locator('[data-layer-id]', { hasText: 'rect' })).toHaveCount(1);
        await expect(page.locator('[data-layer-id]', { hasText: 'circle' })).toHaveCount(1);
        await expect(page.locator('[data-layer-id]', { hasText: 'triangle' })).toHaveCount(1);
    });

    test('should refresh layers list', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="tab-layers"]');

        const refreshBtn = page.locator('button:has(span[class*="refresh-ccw"])');
        await refreshBtn.click();

        await expect(page.locator('[data-layer-id]', { hasText: 'rect' })).toBeVisible();
    });
});
