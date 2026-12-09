import { test, expect } from '@playwright/test';

test.setTimeout(120000);

// /auth-error for someone who is STILL signed in (2026-11-24: Back after signing
// in replayed Google's page; the used one-time check failed as `Configuration`
// although the session was fine). Recoverable codes send them on; the
// blocked-adopter stonewall (AccessDenied & co.) must not change.

async function setCallbackCookie(context: import('@playwright/test').BrowserContext, value: string) {
    await context.addCookies([{ name: 'authjs.callback-url', value, domain: 'localhost', path: '/' }]);
}

test.describe('Sign-in error page, signed in', () => {
    test('Configuration: sent back to where they were going', async ({ page, context, baseURL }) => {
        await setCallbackCookie(context, `${baseURL}/my-animals/new`);
        await page.goto('/auth-error?error=Configuration');
        await page.waitForURL(/\/my-animals\/new$/, { timeout: 30000 });
    });

    test('Configuration with no known destination: home', async ({ page, context }) => {
        await context.clearCookies({ name: 'authjs.callback-url' });
        await page.goto('/auth-error?error=Configuration');
        await expect(page).toHaveURL(/\/$/, { timeout: 30000 });
    });

    test('a destination on another site is never followed', async ({ page, context }) => {
        await setCallbackCookie(context, 'https://evil.example.com/steal');
        await page.goto('/auth-error?error=Configuration');
        await expect(page).toHaveURL(/^http:\/\/localhost:\d+\/$/, { timeout: 30000 });
    });

    // The replayed Google callback itself (Back into Google's page → InvalidCheck →
    // ?error=Configuration) can't run here: local and CI have no Google client id,
    // so the callback fails earlier, as a 500. Verified on staging instead.

    test('AccessDenied keeps the stonewall even when signed in', async ({ page }) => {
        await page.goto('/auth-error?error=AccessDenied');
        await expect(page).toHaveURL(/\/auth-error\?error=AccessDenied/);
        await expect(page.getByRole('heading', { name: 'Ocurrió un error inesperado' })).toBeVisible();
    });
});
