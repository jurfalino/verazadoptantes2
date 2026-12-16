import { test, expect } from '@playwright/test';
import { dismissCountryBanner } from './helpers';

/**
 * /que-es is the glimpse page we share with newcomers (referral banner,
 * Instagram bio, reels): every action goes to the homepage, its link preview
 * carries its own image, and the feature tour switches the one phone's clip.
 * Selectors are test ids / data attributes, never translated copy.
 */
test.describe('que-es landing', () => {
    test('both calls to action go to the homepage', async ({ page }) => {
        await page.goto('/que-es');
        await dismissCountryBanner(page);
        await expect(page.getByTestId('landing-cta-hero')).toHaveAttribute('href', '/');
        await expect(page.getByTestId('landing-cta-close')).toHaveAttribute('href', '/');
        await page.getByTestId('landing-cta-hero').click();
        await expect(page).toHaveURL(/\/$/, { timeout: 30000 });
    });

    test('the hero video and every tour clip exist', async ({ page }) => {
        await page.goto('/que-es');
        const hero = await page.getByTestId('landing-hero-video').getAttribute('src');
        expect((await page.request.get(hero!)).ok()).toBe(true);
        const tourVideo = page.getByTestId('landing-tour-video');
        for (const feature of ['animals', 'followups', 'contract', 'catalog', 'team', 'search']) {
            await page.locator(`[role="tab"][data-feature="${feature}"]`).click();
            await expect(page.locator(`[role="tab"][data-feature="${feature}"]`)).toHaveAttribute('aria-selected', 'true');
            const src = await tourVideo.getAttribute('src');
            expect(src, feature).toMatch(/^\/videos\/landing\/.+\.mp4$/);
            expect((await page.request.get(src!)).ok(), src!).toBe(true);
        }
    });

    test('the shared link has its own preview image', async ({ page }) => {
        await page.goto('/que-es');
        await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/images\/landing\/og\.png$/);
        const res = await page.request.get('/images/landing/og.png');
        expect(res.ok()).toBe(true);
    });

    test('with reduced motion the hero does not play by itself and shows controls', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('/que-es');
        const hero = page.getByTestId('landing-hero-video');
        await expect(hero).toHaveAttribute('controls', '');
        await expect.poll(() => hero.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    });

    test('the hero plays on screen and pauses once scrolled away', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.goto('/que-es');
        const hero = page.getByTestId('landing-hero-video');
        await expect(hero).not.toHaveAttribute('autoplay', /.*/);
        await expect.poll(() => hero.evaluate((v: HTMLVideoElement) => v.paused), { timeout: 15000 }).toBe(false);
        await page.getByTestId('landing-cta-close').scrollIntoViewIfNeeded();
        await expect.poll(() => hero.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    });

    test('the tab title is not doubled', async ({ page }) => {
        await page.goto('/que-es');
        await expect(page).toHaveTitle('Qué es BuenAdoptante');
    });

    test('the why section tells the interview story by default (ENABLE_LANDING_WHY_ALONE off)', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('/que-es');
        const why = page.getByTestId('landing-why');
        await expect(why).toHaveAttribute('data-variant', 'interview');
        // Reduced motion shows the end of the story, still: Juan's profile with three adoptions, each rated.
        await why.scrollIntoViewIfNeeded();
        await expect(why.locator('[data-record]')).toHaveCount(3);
        await expect(why.locator('[data-record] [class*="rounded-full"][class*="text-"]')).not.toHaveCount(0);
    });

    test('the privacy story ends on what another rescuer sees: no contact details', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('/que-es');
        const privacy = page.getByTestId('landing-privacy');
        await privacy.scrollIntoViewIfNeeded();
        // Juan's phone in full (+54 11 5555-0103) is only in the «you» frame, never in the last one.
        await expect(privacy).toContainText('••••');
        await expect(privacy).not.toContainText('5555-0103');
    });

    test('the home\'s intro line links to /que-es («Ver más»)', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByTestId('home-what-is')).toHaveAttribute('href', '/que-es');
    });

    test('no horizontal scroll on a phone', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await page.goto('/que-es');
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBe(0);
    });
});
