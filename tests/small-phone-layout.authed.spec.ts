import { test, expect, type Page } from '@playwright/test';
import { dismissCountryBanner } from './helpers';

/**
 * Small phones (320 and 360px wide): no page scrolls sideways and nothing runs
 * past the screen — checked on the screens that did at 320–375px (2026-12-09).
 * In Spanish, like most rescuers. Read-only: nothing is saved.
 */

const WIDTHS = [320, 360];

/** The page's width vs the screen's, and the visible elements that end past its right edge. */
async function overflow(page: Page) {
    return page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const past = [...document.querySelectorAll('main *')].filter((e) => {
            const r = e.getBoundingClientRect();
            if (r.width === 0 || r.height === 0 || r.right <= vw + 1) return false;
            // A row that scrolls sideways on purpose (chips) clips its children.
            for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
                const ox = getComputedStyle(p).overflowX;
                if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') return false;
            }
            return true;
        });
        return {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: vw,
            past: past.slice(0, 3).map((e) => `${e.tagName.toLowerCase()} «${(e.textContent ?? '').trim().slice(0, 30)}»`),
        };
    });
}

async function expectFits(page: Page, what: string) {
    const m = await overflow(page);
    expect(m.scrollWidth, `${what}: the page scrolls sideways`).toBeLessThanOrEqual(m.clientWidth);
    expect(m.past, `${what}: runs past the screen`).toEqual([]);
}

for (const width of WIDTHS) {
    test.describe(`small phone ${width}px`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width, height: 740 });
            // Spanish, the default and the longest: the test browser would otherwise
            // render English, where «My adopters» fits and the overflow never shows.
            await page.addInitScript(() => localStorage.setItem('app-locale', 'es'));
        });

        test('Grupos: the create-group form fits', async ({ page }) => {
            await page.goto('/organizations');
            await dismissCountryBanner(page);
            await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
            const input = page.getByTestId('org-create-name');
            const open = page.getByTestId('org-create-open');
            if (await open.isVisible()) await open.click();
            await expect(input).toBeVisible();
            await expectFits(page, 'create-group form');
            // Every control of the form is a full tap target.
            for (const el of [input, page.getByTestId('org-create-submit')]) {
                expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
            }
        });

        test('Grupos: group cards — full tap targets, member names never cut to a few letters', async ({ page }) => {
            await page.goto('/organizations');
            await dismissCountryBanner(page);
            const card = page.getByTestId('org-card').first();
            await expect(card).toBeVisible({ timeout: 30_000 });
            await expectFits(page, 'group card');
            const m = await card.evaluate((el) => ({
                smallButtons: [...el.querySelectorAll('button')]
                    .filter((b) => b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().height < 43.5)
                    .map((b) => `«${(b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 20)}» ${Math.round(b.getBoundingClientRect().height)}px`),
                // The member's name: the first span of each row.
                nameWidths: [...el.querySelectorAll('li > span:first-child')].map((n) => Math.round(n.getBoundingClientRect().width)),
            }));
            expect(m.smallButtons, 'buttons under 44px').toEqual([]);
            expect(m.nameWidths.length).toBeGreaterThan(0);
            for (const w of m.nameWidths) expect(w, 'a member name is squeezed').toBeGreaterThanOrEqual(144);
        });

        test('Notificaciones fits', async ({ page }) => {
            await page.goto('/notificaciones');
            await dismissCountryBanner(page);
            await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
            await expectFits(page, 'notifications');
        });

        test('Importar planilla fits', async ({ page }) => {
            await page.goto('/import/sheet');
            await dismissCountryBanner(page);
            await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
            await expectFits(page, 'sheet import');
        });

        test('home cards fit, titles never under «+ Agregar»', async ({ page }) => {
            await page.goto('/');
            await dismissCountryBanner(page);
            const header = page.getByTestId('home-adopters-header');
            await expect(header).toBeVisible({ timeout: 30_000 });
            await expectFits(page, 'home');
            for (const card of ['home-adopters', 'home-animals']) {
                const title = page.getByTestId(`${card}-header`).locator('span.font-bold');
                const add = page.getByTestId(`${card}-add`);
                if (!(await add.count())) continue;
                const m = await title.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
                expect(m.sw, `${card}: its title runs out of its space`).toBeLessThanOrEqual(m.cw);
            }
        });

        test('form editor with a preview open fits', async ({ page }) => {
            await page.goto('/settings/adoption-docs');
            await dismissCountryBanner(page);
            await expect(page.getByTestId('form-steps-counter')).toBeVisible({ timeout: 30_000 });
            await dismissCountryBanner(page);
            await expectFits(page, 'form editor');
            await page.getByTestId('form-step-petExperience-preview-toggle').click();
            await expect(page.getByTestId('form-step-petExperience-preview-frame')).toBeVisible();
            await expectFits(page, 'form editor with a preview');
        });
    });
}
