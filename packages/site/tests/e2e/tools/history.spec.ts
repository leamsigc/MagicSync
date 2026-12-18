import { test, expect } from '@playwright/test';

test.describe('History Plugin (Undo/Redo)', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
        await page.waitForSelector('[data-testid="tab-elements"]', { timeout: 10000 });
    });

    test('should undo shape addition with Ctrl+Z', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="tab-layers"]');
        await expect(page.locator('[data-layer-id]')).toHaveCount(1);

        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+z');

        await expect(page.locator('[data-layer-id]')).toHaveCount(0);
    });

    test('should redo with Ctrl+Shift+Z', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-circle"]');
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+z');

        await page.keyboard.press('Control+Shift+Z');

        await page.click('[data-testid="tab-layers"]');
        await expect(page.locator('[data-layer-id]', { hasText: 'circle' })).toHaveCount(1);
    });

    test('should support multiple undo steps', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');

        await page.click('[data-testid="add-rect"]');
        await page.waitForTimeout(150);
        await page.click('[data-testid="add-circle"]');
        await page.waitForTimeout(150);
        await page.click('[data-testid="add-triangle"]');
        await page.waitForTimeout(150);

        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(400);
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(400);

        await page.click('[data-testid="tab-layers"]');
        await expect(page.locator('[data-layer-id]')).toHaveCount(1);
        await expect(page.locator('[data-layer-id]').first()).toContainText('rect');
    });

    test('should track property changes', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        const fillTrigger = page.locator('[data-testid="input-fill"]');
        const original = await fillTrigger.getAttribute('data-color');
        await fillTrigger.click();
        await page.locator('button[aria-label="#ef4444"]').click();
        await expect(fillTrigger).toHaveAttribute('data-color', /ef4444/i);

        await page.keyboard.press('Escape');
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+z');

        await expect(fillTrigger).toHaveAttribute('data-color', original ?? '');
    });
});
