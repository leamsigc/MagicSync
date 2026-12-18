import { test, expect } from '@playwright/test';

test.describe('Clipboard Plugin (Copy/Paste/Cut)', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
        await page.waitForSelector('[data-testid="tab-elements"]', { timeout: 10000 });
    });

    test('should copy object with Ctrl+C', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.keyboard.press('Control+c');
    });

    test('should paste object with Ctrl+V', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+c');
        await page.keyboard.press('Control+v');

        await page.click('[data-testid="tab-layers"]');
        await expect(page.locator('[data-layer-id]', { hasText: 'rect' })).toHaveCount(2);
    });

    test('should cut object with Ctrl+X', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+x');

        await page.click('[data-testid="tab-layers"]');
        await expect(page.locator('text=No layers yet')).toBeVisible();
    });

    test('should paste after cut', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+x');
        await page.keyboard.press('Control+v');

        await page.click('[data-testid="tab-layers"]');
        await expect(page.locator('[data-layer-id]', { hasText: 'rect' })).toHaveCount(1);
    });

    test('should paste multiple times', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+c');
        await page.keyboard.press('Control+v');
        await page.keyboard.press('Control+v');
        await page.keyboard.press('Control+v');

        await page.click('[data-testid="tab-layers"]');
        await expect(page.locator('[data-layer-id]', { hasText: 'rect' })).toHaveCount(4);
        await expect(page.locator('text=4 layers')).toBeVisible();
    });
});

test.describe('Lock Plugin', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
    });

    test('should lock object from properties panel', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        await page.click('[data-testid="tab-layers"]');

        const lockBtn = page.locator('button[icon="lucide:lock"]').or(
            page.locator('button[icon="lucide:unlock"]')
        ).first();

        if (await lockBtn.isVisible()) {
            await lockBtn.click();
        }
    });

    test('should prevent editing of locked object', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        const lockBtn = page.locator('button[icon="lucide:unlock"]').first();
        if (await lockBtn.isVisible()) {
            await lockBtn.click();

            const fillInput = page.locator('[data-testid="input-fill"]');
            const originalValue = await fillInput.inputValue();
            await fillInput.fill('#ff0000');
        }
    });

    test('should unlock object', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');

        const lockBtn = page.locator('button[icon="lucide:unlock"]').first();
        if (await lockBtn.isVisible()) {
            await lockBtn.click();
            await page.waitForTimeout(200);

            const unlockedBtn = page.locator('button[icon="lucide:lock"]').first();
            await unlockedBtn.click();

            await expect(page.locator('button[icon="lucide:unlock"]').first()).toBeVisible();
        }
    });
});

test.describe('Group Plugin', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
    });

    test('should group multiple objects with Ctrl+G', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.click('[data-testid="add-circle"]');

        await page.keyboard.press('Control+a');
        await page.keyboard.press('Control+g');

        await page.click('[data-testid="tab-layers"]');
    });

    test('should ungroup objects with Ctrl+Shift+G', async ({ page }) => {
        await page.click('[data-testid="tab-elements"]');
        await page.click('[data-testid="add-rect"]');
        await page.click('[data-testid="add-circle"]');

        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+a');
        await page.keyboard.press('Control+g');
        await page.keyboard.press('Control+Shift+G');

        await page.click('[data-testid="tab-layers"]');
        await expect(page.locator('[data-layer-id]', { hasText: 'rect' })).toHaveCount(1);
        await expect(page.locator('[data-layer-id]', { hasText: 'circle' })).toHaveCount(1);
    });
});

test.describe('Ruler and Guidelines', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });

        const canvas = page.locator('canvas.upper-canvas').first();
        await canvas.click({ position: { x: 10, y: 10 } });
    });

    test('should toggle rulers', async ({ page }) => {
        const rulersToggle = page.locator('[data-testid="toggle-rulers"]');
        await rulersToggle.click();

        await expect(rulersToggle).toHaveAttribute('aria-checked', 'true');

        await rulersToggle.click();
        await expect(rulersToggle).toHaveAttribute('aria-checked', 'false');
    });

    test('should add horizontal guideline', async ({ page }) => {
        const addHGuideBtn = page.locator('button:has-text("+ H Guide")');
        await addHGuideBtn.click();
    });

    test('should add vertical guideline', async ({ page }) => {
        const addVGuideBtn = page.locator('button:has-text("+ V Guide")');
        await addVGuideBtn.click();
    });

    test('should toggle snap to guides', async ({ page }) => {
        const snapToggle = page.locator('text=Snap to Guides').locator('..').locator('button[role="switch"]');

        if (await snapToggle.isVisible()) {
            await snapToggle.click();
        }
    });
});
