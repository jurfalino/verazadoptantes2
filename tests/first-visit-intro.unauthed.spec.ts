import { test, expect } from '@playwright/test';

/**
 * The home's «¿Primera vez en BuenAdoptante?» card (FirstVisitIntro). The
 * unauthed project marks it as seen for every other spec; these start from an
 * empty browser, as a real first visit does. Rules: src/domain/firstVisitIntro.ts.
 * Selectors are test ids, never translated copy.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const card = 'first-visit-intro';

test.describe('first-visit card', () => {
    test('rises on a first visit and opens /que-es; then never again', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByTestId(card)).toBeVisible({ timeout: 30000 });
        await expect(page.getByTestId(`${card}-open`)).toHaveAttribute('href', '/que-es');
        await page.getByTestId(`${card}-open`).click();
        await expect(page).toHaveURL(/\/que-es$/, { timeout: 30000 });

        await page.goto('/');
        await expect(page.getByTestId('home-what-is')).toBeVisible({ timeout: 30000 });
        await page.waitForTimeout(2500); // past the 1.2 s it waits before rising
        await expect(page.getByTestId(card)).toHaveCount(0);
    });

    test('closing it ends it for good', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByTestId(card)).toBeVisible({ timeout: 30000 });
        await page.getByTestId(`${card}-close`).click();
        await expect(page.getByTestId(card)).toHaveCount(0);
        // The page no longer keeps room for it at the bottom.
        expect(await page.evaluate(() => document.body.style.paddingBottom)).toBe('');

        await page.reload();
        await expect(page.getByTestId('home-what-is')).toBeVisible({ timeout: 30000 });
        await page.waitForTimeout(2500);
        await expect(page.getByTestId(card)).toHaveCount(0);
    });

    test('stays out of the way of a link that already carries a search', async ({ page }) => {
        await page.goto('/?q=Juan');
        await expect(page.getByTestId('home-what-is')).toBeVisible({ timeout: 30000 });
        await page.waitForTimeout(2500);
        await expect(page.getByTestId(card)).toHaveCount(0);
    });

    test('a search hides it, so results and their prompts come first', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByTestId(card)).toBeVisible({ timeout: 30000 });
        await page.locator('#search-section input').first().fill('Juan');
        await page.locator('#search-section input').first().press('Enter');
        await expect(page).toHaveURL(/[?&]q=Juan/, { timeout: 30000 });
        await expect(page.getByTestId(card)).toHaveCount(0);
        // The chat bubble and the page's end are back where they were.
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--first-visit-pinned-h').trim())).toBe('0px');
        expect(await page.evaluate(() => document.body.style.paddingBottom)).toBe('');
    });

    test('on a phone it fits the screen without sideways scroll', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 667 });
        await page.goto('/');
        const box = page.getByTestId(card);
        await expect(box).toBeVisible({ timeout: 30000 });
        await expect.poll(async () => (await box.boundingBox())?.y ?? 0).toBeLessThan(667);
        const { overflow, bottom } = await page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            bottom: document.querySelector('[data-testid="first-visit-intro"]')!.getBoundingClientRect().bottom,
        }));
        expect(overflow).toBe(0);
        expect(bottom).toBe(667);
    });
});
