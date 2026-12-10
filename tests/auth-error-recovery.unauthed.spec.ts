import { test, expect } from '@playwright/test';

// Signed out, a recoverable sign-in failure still shows the recovery page
// (and AccessDenied the stonewall) — the send-back only applies with a session.
test.describe('Sign-in error page, signed out', () => {
    test('Configuration shows the recovery page', async ({ page }) => {
        await page.goto('/auth-error?error=Configuration');
        await expect(page).toHaveURL(/\/auth-error\?error=Configuration/);
        await expect(page.getByRole('heading', { name: 'No pudimos iniciar tu sesión' })).toBeVisible();
    });

    test('Configuration also offers the email code (Google is what just failed)', async ({ page }) => {
        await page.goto('/auth-error?error=Configuration');
        // ENABLE_EMAIL_OTP is seeded 'true' (tests/seed.sql).
        await expect(page.getByTestId('auth-error-email-otp')).toBeVisible({ timeout: 15000 });
        await expect(page.getByTestId('otp-email-input')).toBeVisible();
    });

    test('the stonewall never offers a way in', async ({ page }) => {
        // Wait for the flag fetch the recovery page would use: asserting
        // "no form" before it lands would pass even if the form appeared later.
        const config = page.waitForResponse(r => r.url().includes('/api/config'), { timeout: 15000 }).catch(() => null);
        await page.goto('/auth-error?error=AccessDenied');
        await config;
        await page.waitForLoadState('networkidle');
        await expect(page.getByRole('heading', { name: 'Ocurrió un error inesperado' })).toBeVisible();
        await expect(page.getByTestId('otp-email-input')).toHaveCount(0);
    });

    test('AccessDenied shows the stonewall', async ({ page }) => {
        await page.goto('/auth-error?error=AccessDenied');
        await expect(page.getByRole('heading', { name: 'Ocurrió un error inesperado' })).toBeVisible();
    });

    test('«Iniciar sesión con Google» returns to where they were going', async ({ page, context, baseURL }) => {
        await context.addCookies([{ name: 'authjs.callback-url', value: `${baseURL}/my-animals/new`, domain: 'localhost', path: '/' }]);
        await page.goto('/auth-error?error=Configuration');
        const signIn = page.waitForRequest(r => r.method() === 'POST' && r.url().includes('/api/auth/signin/google'));
        await page.route('**/api/auth/signin/google**', route => route.abort());
        await page.getByRole('button', { name: 'Iniciar sesión con Google' }).click();
        const body = decodeURIComponent((await signIn).postData() ?? '');
        expect(body).toContain('/my-animals/new');
    });
});
