import { test, expect, type Locator, type Page } from '@playwright/test';

const PNG_1PX = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
);

// USlider renders a role="slider" span, not an input; each arrow press moves
// 1 unit on the -100..100 scale.
async function nudgeSlider(slider: Locator, target: number): Promise<void> {
    const current = Number(await slider.getAttribute('aria-valuenow'));
    const step = target >= current ? 1 : -1;
    for (let value = current; value !== target; value += step) {
        await slider.press(step > 0 ? 'ArrowRight' : 'ArrowLeft');
    }
    await expect(slider).toHaveAttribute('aria-valuenow', String(target));
}

function adjustmentSlider(page: Page, label: string) {
    const labelLoc = page.locator('label', { hasText: new RegExp(`^${label}$`) });
    return {
        slider: labelLoc.locator('xpath=../..').getByRole('slider'),
        valueText: labelLoc.locator('xpath=..').locator('span'),
    };
}

test.describe('Image Filters', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });

        await page.click('[data-testid="tab-uploads"]');
        await page.locator('input[type="file"][accept="image/*"]').setInputFiles({
            name: 'sample.png', mimeType: 'image/png', buffer: PNG_1PX,
        });
        await expect(page.locator('h3:has-text("Filters")')).toBeVisible({ timeout: 10000 });
    });

    test('should apply preset filters', async ({ page }) => {
        const presetSelect = page.getByRole('combobox');
        await presetSelect.click();
        await page.getByRole('option', { name: 'Grayscale' }).click();

        await expect(presetSelect).toContainText('Grayscale');
    });

    test('should adjust brightness filter', async ({ page }) => {
        const { slider, valueText } = adjustmentSlider(page, 'Brightness');

        await nudgeSlider(slider, 50);

        await expect(valueText).toHaveText('50');
    });

    test('should adjust contrast filter', async ({ page }) => {
        const { slider, valueText } = adjustmentSlider(page, 'Contrast');

        await nudgeSlider(slider, -30);

        await expect(valueText).toHaveText('-30');
    });

    test('should adjust saturation filter', async ({ page }) => {
        const { slider, valueText } = adjustmentSlider(page, 'Saturation');

        await nudgeSlider(slider, 75);

        await expect(valueText).toHaveText('75');
    });

    test('should combine multiple filters', async ({ page }) => {
        const brightness = adjustmentSlider(page, 'Brightness');
        const contrast = adjustmentSlider(page, 'Contrast');
        const saturation = adjustmentSlider(page, 'Saturation');

        await nudgeSlider(brightness.slider, 25);
        await nudgeSlider(contrast.slider, 15);
        await nudgeSlider(saturation.slider, -10);

        await expect(brightness.valueText).toHaveText('25');
        await expect(contrast.valueText).toHaveText('15');
        await expect(saturation.valueText).toHaveText('-10');
    });
});
