/**
 * /my-adopters and /my-animals load in ONE shape: the list area shows its skeleton under the real header
 * (never a full-page «Cargando…»), and nothing moves when the data lands — measured where the user looks:
 * the FIRST row / card (skeleton or real), sampled every frame from the first paint until the real list has
 * been on screen for a while. On a full load AND on an in-app navigation (a home card's link: route
 * skeleton → page skeleton → data), at 390 and 1280, and on a /my-animals tab switch.
 *
 * Each test opens the page once first: the duplicates section, the adopters toolbar and the animals tab bar
 * hold the heights they had on the viewer's LAST visit (HeldBlock), so a returning visit is what is measured.
 * A first visit ever on a device starts from default sizes and may still settle once (v2.59.20 review M-7).
 *
 * The list request (and, on the in-app navigation, the page's code) is held back so the loading state lasts.
 */
import { test, expect, type Page } from '@playwright/test';
import { dismissCountryBanner } from './helpers';

type Sample = { kind: 'skeleton' | 'real'; top: number };
type Rows = { skeleton: string; real: string };

const ADOPTER_ROWS: Rows = {
    skeleton: '[data-testid="adopter-skeleton-row-wide"], [data-testid="adopter-skeleton-row-phone"]',
    real: '[data-testid="my-adopters-row"]',
};
const ANIMAL_CARDS: Rows = { skeleton: '[data-testid="animal-skeleton-card"]', real: '[data-testid^="animal-card-"]' };

/** Every frame: the top of the first VISIBLE row (desktop table and phone cards both exist; one is hidden). */
function sampler(rows: Rows) {
    const w = window as unknown as { __samples: Sample[]; __realFrames: number };
    w.__samples = [];
    w.__realFrames = 0;
    const tick = () => {
        const first = Array.from(document.querySelectorAll<HTMLElement>(`${rows.skeleton}, ${rows.real}`))
            .find(el => el.getClientRects().length > 0 && el.offsetParent !== null);
        if (first) {
            const kind = first.matches(rows.real) ? 'real' : 'skeleton';
            w.__samples.push({ kind, top: Math.round(first.getBoundingClientRect().top + window.scrollY) });
            if (kind === 'real') w.__realFrames++;
        }
        // Keep watching ~30 frames after the real list appears: a late jump (a toolbar, a tab) must be seen.
        if (w.__realFrames < 30) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

async function samples(page: Page): Promise<Sample[]> {
    await expect.poll(() => page.evaluate(() => (window as unknown as { __realFrames: number }).__realFrames ?? 0), { timeout: 60000 })
        .toBeGreaterThanOrEqual(30);
    return page.evaluate(() => (window as unknown as { __samples: Sample[] }).__samples);
}

/** Nothing moved: every sampled first-row top is the same (±1px), and both the skeleton and the list were seen. */
function expectStill(s: Sample[], label: string) {
    const sk = s.filter(x => x.kind === 'skeleton').map(x => x.top);
    const real = s.filter(x => x.kind === 'real').map(x => x.top);
    // Where it changed, if it did: frame index, kind and y.
    const moves = s.filter((x, i) => i === 0 || x.top !== s[i - 1].top || x.kind !== s[i - 1].kind).map(x => `#${s.indexOf(x)} ${x.kind} ${x.top}`);
    const summary = `${label}: skeleton first-row y ∈ [${Math.min(...sk)}, ${Math.max(...sk)}] over ${sk.length} frames; real first-row y ∈ [${Math.min(...real)}, ${Math.max(...real)}] — ${moves.join(' → ')}`;
    console.log(summary);
    expect(sk.length, `${label}: the skeleton was never on screen`).toBeGreaterThan(0);
    expect(real.length).toBeGreaterThan(0);
    const all = s.map(x => x.top);
    expect(Math.max(...all) - Math.min(...all), summary).toBeLessThanOrEqual(1);
}

/** Hydration problems the held heights could cause (a mismatch, a script React built on the client). */
// The production build (e2e-cf) logs hydration failures only as minified React errors.
const HYDRATION = /hydrat|did not match|server rendered|Encountered a script tag|Minified React error #(418|419|421|422|423|425)/i;
function watchHydration(page: Page): string[] {
    const errors: string[] = [];
    page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && HYDRATION.test(m.text())) errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', e => { if (HYDRATION.test(e.message)) errors.push(e.message.slice(0, 300)); });
    return errors;
}

/** Hold every request matching `url` for `ms`. */
async function delay(page: Page, url: string | RegExp, ms: number) {
    await page.route(url, async route => { await new Promise(r => setTimeout(r, ms)); await route.continue(); });
}

for (const vp of [{ w: 1280, h: 900 }, { w: 390, h: 844 }]) {
    test.describe(`@${vp.w}`, () => {
        // serviceWorkers 'block': on the production build (e2e-cf) sw.js would answer the held-back reads itself.
        test.use({ viewport: { width: vp.w, height: vp.h }, serviceWorkers: 'block' });
        // In Spanish, like the rescuers (the saved session carries «en»): the server always renders Spanish, and
        // another language re-renders every text right after hydration (LanguageContext) — on every page,
        // skeletons or not — which on a phone reflows the header and the hint. Spanish also wraps the
        // /my-animals buttons to a second row at 390px, which the route skeleton must match.
        test.beforeEach(async ({ page }) => {
            await page.addInitScript(() => { try { localStorage.setItem('app-locale', 'es'); } catch { /* storage blocked: default es */ } });
        });

        test(`my-adopters: the first row never moves — full load and from the home card`, async ({ page }) => {
            test.setTimeout(240_000);
            const hydrationErrors = watchHydration(page);
            // Last visit (stores the held heights).
            await page.goto('/my-adopters');
            await dismissCountryBanner(page);
            await expect(page.getByTestId('adopter-list-toolbar')).toBeVisible({ timeout: 60000 });
            await expect(page.getByTestId('pending-dedup-loading')).toHaveCount(0, { timeout: 30000 });
            await page.waitForTimeout(500);

            // Full load. No full-page «Cargando…» (the visually hidden status for screen readers aside).
            await delay(page, '**/api/my-adopters', 2000);
            await page.addInitScript(sampler, ADOPTER_ROWS);
            await page.goto('/my-adopters');
            await expect(page.getByTestId('adopter-list-skeleton')).toBeVisible();
            await expect(page.getByText(/^(Cargando|Loading|Carregando)…?\.{0,3}$/).and(page.locator(':not(.sr-only)'))).toHaveCount(0);
            expectStill(await samples(page), `my-adopters @${vp.w} full load`);
            expect(hydrationErrors, 'hydration errors on a full load').toEqual([]);

            // In-app navigation from the home card: route skeleton → page skeleton → list.
            await page.goto('/');
            await expect(page.getByTestId('home-adopters-header')).toBeVisible({ timeout: 60000 });
            await delay(page, /\/_next\/static\/chunks\/app\/my-adopters\/page[^/]*\.js/, 1500);
            await page.evaluate(sampler, ADOPTER_ROWS);
            await page.getByTestId('home-adopters-header').click();
            await expect(page).toHaveURL(/\/my-adopters$/);
            expectStill(await samples(page), `my-adopters @${vp.w} from the home card`);
            expect(hydrationErrors, 'hydration / client-script errors').toEqual([]);
        });

        test(`my-animals: the first card never moves — full load, from the home card, and on a tab switch`, async ({ page }) => {
            test.setTimeout(240_000);
            const hydrationErrors = watchHydration(page);
            await page.goto('/my-animals');
            await dismissCountryBanner(page);
            await expect(page.getByTestId('animal-grid-skeleton')).toHaveCount(0, { timeout: 60000 });
            const hasCards = await page.locator(ANIMAL_CARDS.real).count() > 0;
            test.skip(!hasCards, 'the seed account has no animals on «Disponibles»');
            await page.waitForTimeout(500);

            // Full load.
            await delay(page, '**/api/my-animals?view=*', 2000);
            await page.addInitScript(sampler, ANIMAL_CARDS);
            await page.goto('/my-animals');
            await expect(page.getByTestId('animal-grid-skeleton')).toBeVisible();
            await expect(page.getByText(/^(Cargando|Loading|Carregando)…?\.{0,3}$/).and(page.locator(':not(.sr-only)'))).toHaveCount(0);
            expectStill(await samples(page), `my-animals @${vp.w} full load`);
            expect(hydrationErrors, 'hydration errors on a full load').toEqual([]);

            // Tab switch: header and tabs stay; the cards become skeletons in place and come back in place.
            const tabsTop = await page.locator('a[href="/my-animals?view=adopted"]').evaluate(el => Math.round(el.getBoundingClientRect().top + window.scrollY));
            await page.evaluate(sampler, ANIMAL_CARDS);
            await page.locator('a[href="/my-animals?view=todos"]').click();
            await expect(page.getByTestId('animal-grid-skeleton')).toBeVisible();
            expect(await page.locator('a[href="/my-animals?view=adopted"]').evaluate(el => Math.round(el.getBoundingClientRect().top + window.scrollY))).toBe(tabsTop);
            expectStill(await samples(page), `my-animals @${vp.w} tab switch`);

            // In-app navigation from the home card: route skeleton → page skeleton → cards.
            await page.goto('/');
            const homeLink = page.getByTestId('home-animals-header');
            await expect(homeLink).toBeVisible({ timeout: 60000 });
            await delay(page, /\/_next\/static\/chunks\/app\/my-animals\/page[^/]*\.js/, 1500);
            await page.evaluate(sampler, ANIMAL_CARDS);
            await homeLink.click();
            await expect(page).toHaveURL(/\/my-animals/);
            expectStill(await samples(page), `my-animals @${vp.w} from the home card`);
            expect(hydrationErrors, 'hydration / client-script errors').toEqual([]);
        });
    });
}
