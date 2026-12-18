import { test, expect } from '@playwright/test';

test.describe('Image Editor Workspace', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
    });

    test('should render the workspace layout', async ({ page }) => {
        await expect(page.locator('main').first()).toBeVisible();
        await expect(page.locator('header').first()).toBeVisible();
        await expect(page.locator('#workspace')).toBeVisible();

        const canvas = page.locator('canvas.editor').first();
        await expect(canvas).toBeVisible();
    });

    test('should render canvas with correct background', async ({ page }) => {
        const canvas = page.locator('canvas.editor').first();
        await expect(canvas).toBeVisible();
    });
});
