import { test, expect, type Page } from '@playwright/test';
import { dismissCountryBanner } from './helpers';

/**
 * The home «Instalá la app» card (option C, Jon 2026-11-12; phones and tablets only, Jon 2026-11-14).
 * Selectors are test ids / data attributes only: the copy is translated. Which card a browser gets, the
 * 30-day rule and the event's `platform` are unit-tested in src/domain/installCard.test.ts.
 *
 * Android: the test server never offers an install, so the page gets a synthetic `beforeinstallprompt` —
 * sent ONCE, like Chrome does, never re-sent until the card appears: the <head> capture
 * (src/lib/installPrompt.ts) has to keep it for a card that mounts later (EM review I2).
 */

const DISMISSED_KEY = 'install-card-dismissed-at';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const IPHONE_SAFARI_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_SAFARI_UA = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPHONE_INSTAGRAM_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 326.0.3.30.91 (iPhone14,5; iOS 17_4; es_AR; es; scale=3.00; 1170x2532; 584311426)';
const IPHONE_CHROME_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1';

/** An error toast (every toast is role=alert; an error one carries its «Error ID»). */
const errorToast = (page: Page) => page.locator('[role="alert"]').filter({ hasText: 'Error ID' });

/** Fire ONE fake install offer whose dialog answers `outcome`; `window.__prompted` counts prompt() calls. */
async function offerInstall(page: Page, outcome: 'accepted' | 'dismissed' = 'dismissed') {
    await page.evaluate((o) => {
        const w = window as unknown as { __prompted: number };
        w.__prompted = 0;
        const e = new Event('beforeinstallprompt', { cancelable: true });
        Object.assign(e, {
            prompt: () => { w.__prompted++; return new Promise(r => setTimeout(r, 300)); },
            userChoice: new Promise(r => setTimeout(() => r({ outcome: o }), 600)),
        });
        window.dispatchEvent(e);
    }, outcome);
}

async function homeWithOffer(page: Page, outcome: 'accepted' | 'dismissed' = 'dismissed') {
    await page.goto('/');
    await dismissCountryBanner(page);
    await offerInstall(page, outcome);
    const card = page.getByTestId('install-card');
    await expect(card).toBeVisible({ timeout: 30000 });
    await expect(card).toHaveAttribute('data-variant', 'android');
    return card;
}

test.describe('home install card — computer', () => {
    test('no card on a computer, even when the browser offers an install (decision A)', async ({ page }) => {
        await page.goto('/');
        await expect(page.locator('input#search')).toBeVisible({ timeout: 30000 });
        await offerInstall(page);
        await page.waitForTimeout(1500);
        await expect(page.getByTestId('install-card')).toHaveCount(0);
        // The offer was still caught (no browser banner of its own), just not shown as a card.
        expect(await page.evaluate(() => !!(window as unknown as { __baInstallPrompt: unknown }).__baInstallPrompt)).toBe(true);
    });
});

test.describe('home install card — Android', () => {
    test.use({ userAgent: ANDROID_UA, viewport: { width: 412, height: 915 } });

    test('an offer made while the page was still loading — before the card existed — shows it', async ({ page }) => {
        // Sent once, as soon as the document is parsed (the <head> capture has run; the home has not mounted
        // the card yet), and never again.
        await page.addInitScript(() => {
            document.addEventListener('DOMContentLoaded', () => {
                const w = window as unknown as { __offeredBeforeCard: boolean };
                w.__offeredBeforeCard = !document.querySelector('[data-testid="install-card"]');
                const e = new Event('beforeinstallprompt', { cancelable: true });
                Object.assign(e, { prompt: () => Promise.resolve(), userChoice: Promise.resolve({ outcome: 'dismissed' }) });
                window.dispatchEvent(e);
            });
        });
        await page.goto('/');
        await expect(page.getByTestId('install-card')).toBeVisible({ timeout: 30000 });
        expect(await page.evaluate(() => (window as unknown as { __offeredBeforeCard: boolean }).__offeredBeforeCard)).toBe(true);
    });

    test('an offer made on another page still shows the card after an in-app link home', async ({ page }) => {
        await page.goto('/funcionalidades');
        await dismissCountryBanner(page);
        await offerInstall(page);
        await expect(page.getByTestId('install-card')).toHaveCount(0);
        await page.getByTestId('nav-home').click();
        await expect(page).toHaveURL(/\/$/);
        await expect(page.getByTestId('install-card')).toBeVisible({ timeout: 30000 });
    });

    test('«Not now» hides it and remembers it on this device', async ({ page }) => {
        const card = await homeWithOffer(page);
        await card.getByTestId('install-card-not-now').click();
        await expect(card).toHaveCount(0);
        const stored = await page.evaluate((k) => window.localStorage.getItem(k), DISMISSED_KEY);
        expect(Number(stored)).toBeGreaterThan(0);

        // Offered again after a reload: still hidden.
        await page.reload();
        await expect(page.locator('input#search')).toBeVisible({ timeout: 30000 });
        await offerInstall(page);
        await page.waitForTimeout(1500);
        await expect(page.getByTestId('install-card')).toHaveCount(0);
    });

    test('the ✕ hides it too; from the keyboard, the focus moves on past the card', async ({ page }) => {
        const card = await homeWithOffer(page);
        await card.getByTestId('install-card-close').focus();
        await page.keyboard.press('Enter');
        await expect(card).toHaveCount(0);
        expect(await page.evaluate((k) => window.localStorage.getItem(k), DISMISSED_KEY)).not.toBeNull();
        expect(await page.evaluate(() => document.activeElement !== null && document.activeElement !== document.body)).toBe(true);
    });

    test('accepting the browser install removes the card; a double tap opens the dialog once', async ({ page }) => {
        const card = await homeWithOffer(page, 'accepted');
        const install = card.getByTestId('install-card-install');
        // Two taps in a row, faster than the dialog answers.
        await install.evaluate((el: HTMLElement) => { el.click(); el.click(); });
        await expect(card).toHaveCount(0, { timeout: 15000 });
        expect(await page.evaluate(() => (window as unknown as { __prompted: number }).__prompted)).toBe(1);
        await expect(errorToast(page)).toHaveCount(0);
        // Accepting is not a dismissal: nothing stored.
        expect(await page.evaluate((k) => window.localStorage.getItem(k), DISMISSED_KEY)).toBeNull();
    });
});

test.describe('home install card — iPhone Safari', () => {
    test.use({ userAgent: IPHONE_SAFARI_UA });

    test('«Install» opens the home-screen steps; Escape closes them', async ({ page }) => {
        await page.goto('/');
        await dismissCountryBanner(page);
        const card = page.getByTestId('install-card');
        await expect(card).toBeVisible({ timeout: 30000 });
        await expect(card).toHaveAttribute('data-variant', 'ios_steps');
        await expect(card).toHaveAttribute('data-device', 'phone');
        await card.getByTestId('install-card-install').click();
        const steps = page.getByTestId('install-card-ios-steps');
        await expect(steps).toBeVisible();
        await expect(steps.locator('li')).toHaveCount(2);
        await expect(steps.getByTestId('install-card-ios-ok')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(steps).toHaveCount(0);
        // Reading the steps is not a dismissal: the card stays.
        await expect(card).toBeVisible();
    });

    test('at phone width: nothing overflows, the buttons share a row, ✕ is 44px, the steps sit on the bottom edge', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/');
        await dismissCountryBanner(page);
        const card = page.getByTestId('install-card');
        await expect(card).toBeVisible({ timeout: 30000 });
        const m = await card.evaluate((el) => {
            const box = (id: string) => el.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
            return {
                cardOverflow: el.scrollWidth - el.clientWidth,
                pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
                installTop: box('install-card-install').top,
                notNowTop: box('install-card-not-now').top,
                installHeight: box('install-card-install').height,
                notNowHeight: box('install-card-not-now').height,
                close: { w: box('install-card-close').width, h: box('install-card-close').height },
            };
        });
        expect(m.cardOverflow).toBeLessThanOrEqual(0);
        expect(m.pageOverflow).toBeLessThanOrEqual(0);
        expect(m.installTop).toBe(m.notNowTop);
        expect(m.installHeight).toBeGreaterThanOrEqual(44);
        expect(m.notNowHeight).toBeGreaterThanOrEqual(44);
        expect(m.close).toEqual({ w: 44, h: 44 });

        await card.getByTestId('install-card-install').click();
        const steps = page.getByTestId('install-card-ios-steps');
        await expect(steps).toBeVisible();
        const sheet = await steps.boundingBox();
        expect(Math.round(sheet!.y + sheet!.height)).toBe(844);
        expect(Math.round(sheet!.width)).toBe(390);
    });
});

test.describe('home install card — iPad Safari', () => {
    test.use({ userAgent: IPAD_SAFARI_UA, viewport: { width: 820, height: 1180 } });

    test('gets the steps, worded for the iPad (Share is not at the bottom there)', async ({ page }) => {
        await page.goto('/');
        await dismissCountryBanner(page);
        const card = page.getByTestId('install-card');
        await expect(card).toBeVisible({ timeout: 30000 });
        await expect(card).toHaveAttribute('data-variant', 'ios_steps');
        await expect(card).toHaveAttribute('data-device', 'tablet');
    });
});

for (const [label, ua, inApp] of [['Instagram', IPHONE_INSTAGRAM_UA, true], ['Chrome', IPHONE_CHROME_UA, false]] as const) {
    test.describe(`home install card — iPhone, ${label} (not Safari)`, () => {
        test.use({ userAgent: ua, viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });

        test('says to open the page in Safari — no Safari steps — and its button copies the link', async ({ page }) => {
            await page.goto('/');
            await dismissCountryBanner(page);
            const card = page.getByTestId('install-card');
            await expect(card).toBeVisible({ timeout: 30000 });
            await expect(card).toHaveAttribute('data-variant', 'ios_open_safari');
            await expect(card.getByTestId('install-card-install')).toHaveCount(0);
            if (inApp) await expect(card.getByTestId('install-card-desc')).toContainText('Instagram');
            await card.getByTestId('install-card-copy-link').click();
            await expect(page.getByTestId('install-card-ios-steps')).toHaveCount(0);
            await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
            await expect(errorToast(page)).toHaveCount(0);
            // Copying is not a dismissal: the card stays until «Ahora no».
            await expect(card).toBeVisible();
        });
    });
}
