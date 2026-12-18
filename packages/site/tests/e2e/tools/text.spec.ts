import { test, expect } from '@playwright/test';

test.describe('Text and Font Plugin', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/tools/image-editor');
        await page.waitForSelector('canvas.upper-canvas', { timeout: 10000 });
        await page.waitForSelector('[data-testid="tab-text"]', { timeout: 10000 });
    });

    test('should add heading text', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a heading")');

        await expect(page.locator('h3:has-text("Text")')).toBeVisible();
    });

    test('should add body text', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a subheading")');

        await expect(page.locator('h3:has-text("Text")')).toBeVisible();
    });

    test('should change font family', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a heading")');

        await page.locator('button[data-testid="select-font-family"]').click();
        await page.getByRole('option', { name: 'Roboto' }).click();

        await expect(page.locator('button[data-testid="select-font-family"]')).toContainText('Roboto');
    });

    test('should change font size', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a heading")');

        const sizeInput = page.locator('[data-testid="input-font-size"]');
        await sizeInput.fill('48');
        await sizeInput.blur();

        await expect(sizeInput).toHaveValue('48');
    });

    test('should apply bold formatting', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a heading")');

        const boldBtn = page.locator('[data-testid="btn-bold"]');
        await expect(boldBtn).toHaveClass(/bg-inverted/);
        await boldBtn.click();
        await expect(boldBtn).not.toHaveClass(/bg-inverted/);
        await boldBtn.click();
        await expect(boldBtn).toHaveClass(/bg-inverted/);
    });

    test('should apply italic formatting', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a heading")');

        const italicBtn = page.locator('[data-testid="btn-italic"]');
        await expect(italicBtn).not.toHaveClass(/bg-inverted/);
        await italicBtn.click();
        await expect(italicBtn).toHaveClass(/bg-inverted/);
    });

    test('should apply underline formatting', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a heading")');

        const underlineBtn = page.locator('[data-testid="btn-underline"]');
        await expect(underlineBtn).not.toHaveClass(/bg-inverted/);
        await underlineBtn.click();
        await expect(underlineBtn).toHaveClass(/bg-inverted/);
    });

    test('should change text alignment', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a heading")');

        const alignRow = page
            .locator('[data-testid="btn-underline"]')
            .locator('xpath=../following-sibling::div[1]');
        const leftAlignBtn = alignRow.locator('button').nth(0);
        const centerAlignBtn = alignRow.locator('button').nth(1);
        await expect(leftAlignBtn).toHaveClass(/bg-inverted/);
        await centerAlignBtn.click();
        await expect(centerAlignBtn).toHaveClass(/bg-inverted/);
        await expect(leftAlignBtn).not.toHaveClass(/bg-inverted/);
    });

    test('should change text color', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a heading")');

        const textFill = page.locator('[data-testid="input-text-fill"]');
        await textFill.click();
        await page.getByLabel('Hex value').fill('#00ff00');

        await expect(textFill).toHaveAttribute('data-color', /00ff00/i);
        await page.keyboard.press('Escape');
    });

    test('should apply multiple text styles', async ({ page }) => {
        await page.click('[data-testid="tab-text"]');
        await page.click('button:has-text("Add a heading")');

        await page.locator('button[data-testid="select-font-family"]').click();
        await page.getByRole('option', { name: 'Helvetica' }).click();

        const sizeInput = page.locator('[data-testid="input-font-size"]');
        await sizeInput.fill('36');
        await sizeInput.blur();

        await page.click('[data-testid="btn-italic"]');

        await expect(page.locator('button[data-testid="select-font-family"]')).toContainText('Helvetica');
        await expect(sizeInput).toHaveValue('36');
        await expect(page.locator('[data-testid="btn-bold"]')).toHaveClass(/bg-inverted/);
        await expect(page.locator('[data-testid="btn-italic"]')).toHaveClass(/bg-inverted/);
    });
});
