import { test, expect } from '@playwright/test';

// Signed out, a recoverable sign-in failure still shows the recovery page
// (and AccessDenied the stonewall) — the send-back only applies with a session.
test.describe('Sign-in error page, signed out', () => {
    test('Configuration shows the recovery page', async ({ page }) => {
        await page.goto('/auth-error?error=Configuration');
        await expect(page).toHaveURL(/\/auth-error\?error=Configuration/);
        await expect(page.getByRole('heading', { name: 'No pudimos iniciar tu sesión' })).toBeVisible();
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
