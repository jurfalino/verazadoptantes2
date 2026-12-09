import { test, expect, type Page } from '@playwright/test';
import { dismissCountryBanner } from './helpers';

/**
 * «Ver» on every question row of Ajustes → Formulario y contrato → «Formulario»:
 * it opens, under the row, the applicant's real screen for that question with
 * the unsaved settings (the form app's /form/preview in an iframe) plus notes.
 *
 * Read-only: no test saves the form, so nothing is written and nothing needs
 * cleaning up. Runs under `authed` (gatitosolivos@gmail.com); it relies on the
 * default form (petExperience, rental and existingPets asked) and asserts that
 * first, so a leftover settings row fails readably. Locally the form app's base
 * falls back to https://adoptions.pages.dev — only the iframe `src` is asserted.
 */

async function openEditor(page: Page) {
    await page.goto('/settings/adoption-docs');
    await dismissCountryBanner(page);
    await expect(page.getByTestId('form-steps-counter')).toBeVisible({ timeout: 30_000 });
    // The seeded admin's T&C modal can open after load and cover the page.
    await dismissCountryBanner(page);
}

const frameOf = (page: Page, row: string) => page.getByTestId(`form-step-${row}-preview`).locator('iframe');

test.describe('form question preview («Ver»)', () => {
    test('«Ver» opens one preview at a time and follows unsaved changes', async ({ page }) => {
        await openEditor(page);
        await expect(page.getByTestId('form-step-petExperience')).toHaveAttribute('aria-checked', 'true');

        const toggle = page.getByTestId('form-step-petExperience-preview-toggle');
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(page.getByTestId('form-step-petExperience-preview')).toBeVisible();
        await expect(frameOf(page, 'petExperience')).toHaveAttribute('src', /\/form\/preview\?q=petExperience/, { timeout: 15_000 });

        // An unsaved change shows up in the preview at once.
        await page.getByTestId('way-petExperience-open').click();
        await expect(frameOf(page, 'petExperience')).toHaveAttribute('src', /cfg=[^&]*way%3ApetExperience%3Aopen/);

        // One open row at a time.
        await page.getByTestId('form-step-carer-preview-toggle').click();
        await expect(page.getByTestId('form-step-carer-preview')).toBeVisible();
        await expect(page.getByTestId('form-step-petExperience-preview')).toHaveCount(0);
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    });

    test('changing how a question is asked opens its preview', async ({ page }) => {
        await openEditor(page);
        await expect(page.getByTestId('form-step-rental')).toHaveAttribute('aria-checked', 'true');
        await expect(page.getByTestId('form-step-rental-preview')).toHaveCount(0);

        await page.getByTestId('style-rental-open').click();
        await expect(page.getByTestId('form-step-rental-preview')).toBeVisible();
        await expect(page.getByTestId('form-step-rental-preview-toggle')).toHaveAttribute('aria-expanded', 'true');
    });

    test('a follow-up whose host is off shows only the note', async ({ page }) => {
        await openEditor(page);
        const host = page.getByTestId('form-step-existingPets');
        await expect(host).toHaveAttribute('aria-checked', 'true');

        // Host on: the follow-up has a screen, and the form app's address has loaded.
        await page.getByTestId('form-step-petsCare-preview-toggle').click();
        const preview = page.getByTestId('form-step-petsCare-preview');
        await expect(preview.locator('iframe')).toHaveCount(1, { timeout: 15_000 });

        await host.click();
        await expect(host).toHaveAttribute('aria-checked', 'false');
        // The main switch opens no preview of its own.
        await expect(page.getByTestId('form-step-existingPets-preview')).toHaveCount(0);

        // Host off: only the note — no frame, and no loading or failed preview either.
        await expect(preview).toBeVisible();
        await expect(page.getByTestId('form-step-petsCare-preview-note').locator('p')).toHaveCount(1);
        await expect(preview.locator('iframe')).toHaveCount(0);
        await expect(preview.locator('[data-state]')).toHaveCount(0);
        await expect(preview.getByRole('status')).toHaveCount(0);
    });

    test('an unknown form app address ends in a message with an error code, not a spinner', async ({ page }) => {
        await page.route('**/api/contract-base', (route) => route.abort());
        await openEditor(page);

        const reported = page.waitForRequest((r) => r.url().endsWith('/api/log-client-error')
            && r.method() === 'POST' && r.postDataJSON()?.source === 'QuestionPreview', { timeout: 20_000 });
        await page.getByTestId('form-step-petExperience-preview-toggle').click();
        const frame = page.getByTestId('form-step-petExperience-preview-frame');
        await expect(frame).toHaveAttribute('data-state', 'loading');
        await expect(frame.getByRole('status')).toBeVisible();
        await expect(frame.locator('iframe')).toHaveCount(0);

        const body = (await reported).postDataJSON();
        expect(body.extra).toEqual({ row: 'petExperience', formOrigin: null });
        await expect(frame).toHaveAttribute('data-state', 'failed', { timeout: 15_000 });
        await expect(frame).toHaveAttribute('role', 'alert');
        await expect(frame).toContainText(body.errorId);
    });

    test('the frame keeps its height while the next option loads', async ({ page }) => {
        // A stand-in form app: reports a screen 1200px tall, a moment after it loads.
        await page.route('**/form/preview?**', (route) => route.fulfill({
            contentType: 'text/html',
            body: `<!doctype html><body><script>
                setTimeout(() => parent.postMessage({ type: 'buenadoptante:form-preview-height', height: 1200 }, '*'), 1500);
            </script></body>`,
        }));
        await openEditor(page);
        await page.getByTestId('form-step-petExperience-preview-toggle').click();
        const frame = page.getByTestId('form-step-petExperience-preview-frame');
        const look = () => frame.evaluate((el) => `${el.getAttribute('data-state')}:${getComputedStyle(el).height}`);
        // 1200px at the 260/390 scale = 800px.
        await expect.poll(look, { timeout: 15_000 }).toBe('shown:800px');

        await page.getByTestId('way-petExperience-open').click();
        // A new frame loads, at the last height — not collapsed to one phone screen.
        await expect.poll(look, { intervals: [50] }).toBe('loading:800px');
        await expect.poll(look).toBe('shown:800px');
    });

    test('nothing scrolls sideways and labels never sit under «Ver» at 390px', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await openEditor(page);

        const toggles = page.locator('[data-testid$="-preview-toggle"]');
        const count = await toggles.count();
        expect(count).toBeGreaterThan(10);

        /** The row's label must end before «Ver» starts, and nothing may scroll sideways. */
        const check = async (row: string, state: string) => {
            const m = await page.evaluate((r) => {
                const label = document.querySelector(`[data-testid="form-step-${r}"] > span`);
                const btn = document.querySelector(`[data-testid="form-step-${r}-preview-toggle"]`);
                return {
                    scrollWidth: document.documentElement.scrollWidth,
                    clientWidth: document.documentElement.clientWidth,
                    labelRight: label ? label.getBoundingClientRect().right : null,
                    toggleLeft: btn ? btn.getBoundingClientRect().left : null,
                };
            }, row);
            expect(m.scrollWidth, `${row} (${state}): page scrolls sideways`).toBeLessThanOrEqual(m.clientWidth);
            expect(m.labelRight, `${row}: label not found`).not.toBeNull();
            expect(m.labelRight!, `${row} (${state}): label runs under the toggle`).toBeLessThanOrEqual(m.toggleLeft!);
        };

        for (let i = 0; i < count; i++) {
            const toggle = toggles.nth(i);
            const testId = (await toggle.getAttribute('data-testid'))!;
            const row = testId.replace(/^form-step-/, '').replace(/-preview-toggle$/, '');
            await toggle.scrollIntoViewIfNeeded();
            // Both words are measured: which is wider depends on the locale («View» > «Hide» in English).
            await expect(toggle).toHaveAttribute('aria-expanded', 'false');
            await check(row, 'closed');
            await toggle.click();
            await expect(toggle).toHaveAttribute('aria-expanded', 'true');
            await check(row, 'open');
        }
    });
});
