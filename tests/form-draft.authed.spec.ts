import { test, expect, type Page } from '@playwright/test';

test.setTimeout(120000);

// The new-animal form keeps a draft (2026-11-24: an Android rescuer lost the
// whole form when the phone closed the tab while the camera was open; Chrome
// reloaded the page on return). A reload stands in for the tab being discarded.
test.use({ serviceWorkers: 'block' });

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const photo = (name: string) => ({ name, mimeType: 'image/png', buffer: PIXEL });

const newPhotos = (page: Page) => page.locator('img[alt^="New photo"]');
const photoInput = (page: Page) => page.locator('form input[type="file"]');

async function openForm(page: Page) {
    await page.goto('/my-animals/new');
    await expect(page.locator('#animalName')).toBeVisible({ timeout: 30000 });
}

test.describe('New-animal form draft', () => {
    test.beforeEach(async ({ page }) => {
        // Every test starts with no draft from an earlier run.
        await page.goto('/my-animals/new');
        await page.evaluate(async () => {
            for (const k of Object.keys(localStorage)) if (k.startsWith('form-draft:')) localStorage.removeItem(k);
            await new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase('form-drafts'); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
        });
    });

    test('typing and photos come back after the page reloads, and the form still works', async ({ page }) => {
        const name = `Fixture Draft ${Date.now()}`;
        await openForm(page);
        await page.locator('#animalName').fill(name);
        await page.locator('#details').fill('Muy cariñoso');
        await photoInput(page).setInputFiles(photo('a.png'));
        await expect(newPhotos(page)).toHaveCount(1);
        await photoInput(page).setInputFiles(photo('b.png'));
        await expect(newPhotos(page)).toHaveCount(2);

        await page.reload();

        await expect(page.getByTestId('draft-restored')).toBeVisible({ timeout: 30000 });
        await expect(page.locator('#animalName')).toHaveValue(name);
        await expect(page.locator('#details')).toHaveValue('Muy cariñoso');
        await expect(newPhotos(page)).toHaveCount(2);
        // Hydration trap (2026-10-22): a restored form whose button stays disabled.
        await expect(page.locator('form button[type="submit"]')).toBeEnabled();

        // Saving publishes the animal and forgets the draft.
        await page.locator('form button[type="submit"]').click();
        await page.waitForURL(/\/my-animals$/, { timeout: 60000 });
        await expect(page.locator('h3', { hasText: name })).toBeVisible({ timeout: 30000 });

        await openForm(page);
        await expect(page.locator('#animalName')).toHaveValue('');
        await expect(newPhotos(page)).toHaveCount(0);
        await expect(page.getByTestId('draft-restored')).toHaveCount(0);
    });

    test('«start over» empties the form and the draft', async ({ page }) => {
        await openForm(page);
        await page.locator('#animalName').fill('Fixture Draft discard');
        await page.reload();
        await expect(page.getByTestId('draft-restored')).toBeVisible({ timeout: 30000 });

        page.once('dialog', d => d.accept());
        await page.getByTestId('draft-start-over').click();
        await expect(page.locator('#animalName')).toHaveValue('');
        await expect(page.getByTestId('draft-restored')).toHaveCount(0);

        await page.reload();
        await expect(page.locator('#animalName')).toBeVisible({ timeout: 30000 });
        // Give the restore step time to run before asserting nothing came back.
        await page.waitForTimeout(1500);
        await expect(page.locator('#animalName')).toHaveValue('');
        await expect(page.getByTestId('draft-restored')).toHaveCount(0);
    });

    test('an untouched visit stores nothing and announces nothing', async ({ page }) => {
        await openForm(page);
        await page.reload();
        await expect(page.locator('#animalName')).toBeVisible({ timeout: 30000 });
        await page.waitForTimeout(1500);
        await expect(page.getByTestId('draft-restored')).toHaveCount(0);
        const keys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('form-draft:')));
        expect(keys).toEqual([]);
    });

    test('opening the form from the share sheet neither restores nor erases the draft', async ({ page }) => {
        const name = `Fixture Draft kept ${Date.now()}`;
        await openForm(page);
        await page.locator('#animalName').fill(name);
        await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('form-draft:')).length)).toBe(1);

        // A post shared from the phone (read stubbed, as in animal-import.authed.spec.ts).
        const link = `https://www.instagram.com/p/FIXTUREDRAFTSHARE${Date.now()}/`;
        const PX = PIXEL.toString('base64');
        await page.route('**/api/import/fetch-content', route => route.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ success: true, data: { text: 'post', images: [], sourceUrl: link, sourceType: 'instagram' } }) }));
        await page.route('**/api/ai/extract-animals', route => route.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ success: true, data: { animals: [{ name: 'Fixture Shared', species: 'cat', sex: '', neutered: '', ageValue: '', ageUnit: 'months', color: '', details: '', photos: [] }], postDate: null },
                processedImages: [{ data: PX, mimeType: 'image/png' }], missingImages: 0 }) }));
        await page.goto(`/import?shared=true&shared_url=${encodeURIComponent(link)}`);
        await page.getByTestId('share-kind-animal').click({ timeout: 30000 });
        await expect(page.locator('#animalName')).toHaveValue('Fixture Shared', { timeout: 30000 });
        await expect(page.getByTestId('draft-restored')).toHaveCount(0);
        await page.unrouteAll();

        // The earlier draft is still there for the plain form.
        await openForm(page);
        await expect(page.getByTestId('draft-restored')).toBeVisible({ timeout: 30000 });
        await expect(page.locator('#animalName')).toHaveValue(name);
    });

    test('drafts older than 7 days are swept, whoever they belong to', async ({ page }) => {
        await page.evaluate(() => {
            localStorage.setItem('form-draft:animal-new:someone-else:-', JSON.stringify({ savedAt: Date.now() - 8 * 24 * 3600 * 1000, fields: { animalName: 'old' } }));
            localStorage.setItem('form-draft:animal-new:someone-else:req-1', JSON.stringify({ savedAt: Date.now() - 3600 * 1000, fields: { animalName: 'recent' } }));
        });
        await openForm(page);
        await expect.poll(() => page.evaluate(() => localStorage.getItem('form-draft:animal-new:someone-else:-'))).toBeNull();
        expect(await page.evaluate(() => localStorage.getItem('form-draft:animal-new:someone-else:req-1'))).not.toBeNull();
    });
});
