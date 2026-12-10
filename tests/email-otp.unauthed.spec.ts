import { test, expect, Page } from '@playwright/test';
import { execSync } from 'child_process';
import { createHmac } from 'crypto';
import fs from 'fs';
import path from 'path';
import { dismissCountryBanner } from './helpers';

/**
 * Email OTP login flow (ENABLE_EMAIL_OTP is seeded 'true' in tests/seed.sql).
 *
 * The test env has no RESEND_API_KEY, so requestEmailOtp's dev fallback skips
 * the actual send but still inserts the code row (with a random code). Codes
 * are stored as HMAC-SHA-256(AUTH_SECRET) — the same AUTH_SECRET the JWT
 * setup already requires — so the test overwrites the stored hash with the
 * hash of a KNOWN code and types that. No prod-facing test hooks needed.
 *
 * DB writes go to BOTH local DBs: next dev serves miniflare D1 (.wrangler
 * state) when the dev platform is up and falls back to local.db otherwise —
 * the two drift independently. They use better-sqlite3 (what CI's Node 20 has;
 * the Playwright CI container ships no sqlite3 CLI) and fall back to the
 * sqlite3 CLI where better-sqlite3 won't load (it doesn't build on Node 26).
 */

const KNOWN_CODE = '123456';

// Each run uses fresh emails: the issuance rate limit is per-email (60s min
// gap), and dedicated fixtures keep seed data untouched for other specs.
const uid = Date.now().toString(36);

function localDbPaths(): string[] {
    const paths = [path.resolve(__dirname, '../local.db')];
    const wranglerDir = path.resolve(__dirname, '../.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
    if (fs.existsSync(wranglerDir)) {
        for (const f of fs.readdirSync(wranglerDir)) {
            if (f.endsWith('.sqlite')) paths.push(path.join(wranglerDir, f));
        }
    }
    return paths.filter(p => fs.existsSync(p));
}

async function overwriteCodeHash(email: string, code: string) {
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error('AUTH_SECRET env var is required (see auth.setup.ts)');
    const hash = createHmac('sha256', secret).update(code).digest('hex');
    let Database: typeof import('better-sqlite3') | null = null;
    try {
        const mod = await import('better-sqlite3');
        Database = ((mod as unknown as { default?: typeof import('better-sqlite3') }).default ?? mod) as typeof import('better-sqlite3');
    } catch { Database = null; }
    for (const db of localDbPaths()) {
        if (Database) {
            const conn = new Database(db);
            try {
                conn.prepare('UPDATE email_otp_codes SET code_hash = ? WHERE email = ?').run(hash, email);
            } finally {
                conn.close();
            }
        } else {
            execSync(`sqlite3 "${db}" "UPDATE email_otp_codes SET code_hash='${hash}' WHERE email='${email}';"`);
        }
    }
}

/** Runs one UPDATE on the code row(s) for `email` in both local DBs. */
async function updateCodeRow(email: string, setClause: string) {
    let Database: typeof import('better-sqlite3') | null = null;
    try {
        const mod = await import('better-sqlite3');
        Database = ((mod as unknown as { default?: typeof import('better-sqlite3') }).default ?? mod) as typeof import('better-sqlite3');
    } catch { Database = null; }
    for (const db of localDbPaths()) {
        if (Database) {
            const conn = new Database(db);
            try { conn.prepare(`UPDATE email_otp_codes SET ${setClause} WHERE email = ?`).run(email); } finally { conn.close(); }
        } else {
            execSync(`sqlite3 "${db}" "UPDATE email_otp_codes SET ${setClause} WHERE email='${email}';"`);
        }
    }
}

/** Marks a signed-in test account as blocked by the live-session gate (src/lib/sessionGate.ts). */
async function markSessionBlocked(email: string) {
    const stmt = `UPDATE user_profiles SET gate_blocked = 1 WHERE user_id = (SELECT id FROM user WHERE email = '${email}')`;
    let Database: typeof import('better-sqlite3') | null = null;
    try {
        const mod = await import('better-sqlite3');
        Database = ((mod as unknown as { default?: typeof import('better-sqlite3') }).default ?? mod) as typeof import('better-sqlite3');
    } catch { Database = null; }
    for (const db of localDbPaths()) {
        if (Database) {
            const conn = new Database(db);
            try { conn.prepare(stmt).run(); } finally { conn.close(); }
        } else {
            execSync(`sqlite3 "${db}" "${stmt}"`);
        }
    }
}

async function openLoginModal(page: Page) {
    await page.goto('/');
    await dismissCountryBanner(page);
    // A click that lands before hydration does nothing: retry until the box opens.
    await expect(async () => {
        await page.getByRole('button', { name: /sign in|iniciar sesión|ingresar/i }).first().click();
        await expect(page.getByTestId('otp-email-input')).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 30000 });

    // Both ways in are on show from the start (Jon 2026-12-09): Google, then
    // the email field right below it — no reveal step.
    await expect(page.getByRole('button', { name: /continue with google|continuar con google/i })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('otp-email-input')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('otp-reveal-btn')).toHaveCount(0);
}

async function requestCode(page: Page, email: string) {
    await page.getByTestId('otp-email-input').fill(email);
    await page.getByTestId('otp-send-btn').click();
    // Step switch = the server action succeeded and the code row exists.
    await expect(page.getByTestId('otp-code-input')).toBeVisible({ timeout: 15000 });
}

test.describe('Email OTP login', () => {
    test.setTimeout(60000);

    test('signs in with the emailed code and creates a session', async ({ page }) => {
        const email = `otp-e2e-${uid}-ok@example.com`;
        await openLoginModal(page);
        await requestCode(page, email);

        await overwriteCodeHash(email, KNOWN_CODE);
        // The 6th digit signs in by itself (codes are pasted / autofilled
        // whole) — no click on «Ingresar».
        await page.getByTestId('otp-code-input').fill(KNOWN_CODE);

        // signIn(redirect: false) sets the cookie from a fetch, then the form
        // reloads via location.assign — navigating before that reload lands
        // aborts the goto. The nav sign-in button disappearing is the signal
        // that the reload rendered with a session. 30s: the first /api/auth
        // hit after a fresh boot pays next dev's on-demand route compile.
        await expect(page.getByRole('button', { name: /sign in|iniciar sesión|ingresar/i }))
            .toHaveCount(0, { timeout: 30000 });

        // A protected route now loads instead of bouncing home.
        await page.goto('/settings');
        await expect(page).toHaveURL(/\/settings/, { timeout: 30000 });
    });

    test('rejects a wrong code and stays signed out', async ({ page }) => {
        const email = `otp-e2e-${uid}-bad@example.com`;
        await openLoginModal(page);
        await requestCode(page, email);

        await overwriteCodeHash(email, KNOWN_CODE);
        await page.getByTestId('otp-code-input').fill('654321');

        // Filtered: Next's route announcer is a second (empty) alert on the page.
        await expect(page.getByRole('alert').filter({ hasText: /incorrec|incorret|wrong/i })).toBeVisible({ timeout: 15000 });

        // Still unauthenticated: the protected route bounces home (middleware
        // adds ?authRequired=true, which HomeClient strips after opening the
        // modal — so assert the path, not the transient query).
        await page.goto('/settings');
        await page.waitForURL(u => !u.pathname.startsWith('/settings'), { timeout: 30000 });
    });

    test('says so when the code has used up its tries', async ({ page }) => {
        const email = `otp-e2e-${uid}-spent@example.com`;
        await openLoginModal(page);
        await requestCode(page, email);

        await overwriteCodeHash(email, KNOWN_CODE);
        await updateCodeRow(email, 'attempts = 5'); // OTP_MAX_ATTEMPTS
        await page.getByTestId('otp-code-input').fill(KNOWN_CODE);

        // Even the right code is refused now, and the message says why.
        // Filtered: Next's route announcer is a second (empty) alert on the page.
        await expect(page.getByRole('alert').filter({ hasText: /demasiados|too many|tentativas/i })).toBeVisible({ timeout: 15000 });
    });

    test('an email out of guesses for the hour is told to wait, even with a fresh code', async ({ page }) => {
        const email = `otp-e2e-${uid}-locked@example.com`;
        await openLoginModal(page);
        await requestCode(page, email);

        await overwriteCodeHash(email, KNOWN_CODE);
        // OTP_EMAIL_HOURLY_GUESSES spent (on this row; in real life across
        // several codes) — the right code is still refused, with «wait».
        await updateCodeRow(email, 'attempts = 10');
        await page.getByTestId('otp-code-input').fill(KNOWN_CODE);
        await expect(page.getByRole('alert').filter({ hasText: /en un rato|in a bit|instantes/i })).toBeVisible({ timeout: 15000 });
    });

    test('says so when the code has expired', async ({ page }) => {
        const email = `otp-e2e-${uid}-late@example.com`;
        await openLoginModal(page);
        await requestCode(page, email);

        await overwriteCodeHash(email, KNOWN_CODE);
        await updateCodeRow(email, 'expires_at = 1000');
        await page.getByTestId('otp-code-input').fill(KNOWN_CODE);

        // Filtered: Next's route announcer is a second (empty) alert on the page.
        await expect(page.getByRole('alert').filter({ hasText: /venció|expired|expirou/i })).toBeVisible({ timeout: 15000 });
    });

    test('5 digits never submit; typing the 6th signs in', async ({ page }) => {
        const email = `otp-e2e-${uid}-click@example.com`;
        await openLoginModal(page);
        await requestCode(page, email);

        await overwriteCodeHash(email, KNOWN_CODE);
        // 5 digits: nothing submits, the button stays disabled.
        await page.getByTestId('otp-code-input').fill(KNOWN_CODE.slice(0, 5));
        await expect(page.getByTestId('otp-verify-btn')).toBeDisabled();
        // The 6th by keyboard auto-submits; the session is the proof.
        await page.getByTestId('otp-code-input').press(KNOWN_CODE[5]);
        await expect(page.getByRole('button', { name: /sign in|iniciar sesión|ingresar/i }))
            .toHaveCount(0, { timeout: 30000 });
    });

    test('on a short 320px screen the whole box is reachable and Google stays on one line', async ({ page }) => {
        await openLoginModal(page);
        // Instagram's bar or an open keyboard leave ~470px: the box (Google + the
        // open email form) is taller than that. Narrow after opening (the header
        // button moves at phone width).
        await page.setViewportSize({ width: 320, height: 470 });
        const close = page.getByRole('button', { name: /close|cerrar|fechar/i }).first();
        await close.scrollIntoViewIfNeeded();
        await expect(close).toBeInViewport();
        const google = await page.getByRole('button', { name: /continue with google|continuar con google/i }).boundingBox();
        expect(google!.height).toBeLessThan(60); // one line (two lines measured 74px)
    });

    test('the email field is as wide as the box (the whole address shows on a phone)', async ({ page }) => {
        await openLoginModal(page);
        // Narrow after opening: at phone width the header's sign-in button
        // moves, and the modal reflows in place.
        await page.setViewportSize({ width: 390, height: 844 });
        const input = await page.getByTestId('otp-email-input').boundingBox();
        const button = await page.getByTestId('otp-send-btn').boundingBox();
        expect(input && button).toBeTruthy();
        // Stacked: same width, input above the button.
        expect(Math.abs(input!.width - button!.width)).toBeLessThan(2);
        expect(input!.y).toBeLessThan(button!.y);
        expect(input!.width).toBeGreaterThan(250);
    });

    test('a session the adopter gate blocks after sign-in ends on the next page; signing in again clears it', async ({ page }) => {
        // Room for one wait on the 60s per-email resend gap.
        test.setTimeout(150000);
        const email = `otp-e2e-${uid}-revoked@example.com`;
        const signInButton = page.getByRole('button', { name: /sign in|iniciar sesión|ingresar/i });

        await openLoginModal(page);
        await requestCode(page, email);
        await overwriteCodeHash(email, KNOWN_CODE);
        await page.getByTestId('otp-code-input').fill(KNOWN_CODE);
        await expect(signInButton).toHaveCount(0, { timeout: 30000 });

        // The gate's verdict lands on the profile (as recheckSessionGate would write it).
        await markSessionBlocked(email);
        await page.goto('/settings');
        await page.waitForURL(u => !u.pathname.startsWith('/settings'), { timeout: 30000 });

        // Not actually flagged, so a fresh sign-in passes the gate and resets the block.
        await openLoginModal(page);
        await requestCode(page, email).catch(async () => {
            // The 60s per-email gap may still be running from the first code; wait it out once.
            await page.waitForTimeout(61_000);
            await page.getByTestId('otp-send-btn').click();
            await expect(page.getByTestId('otp-code-input')).toBeVisible({ timeout: 15000 });
        });
        await overwriteCodeHash(email, KNOWN_CODE);
        await page.getByTestId('otp-code-input').fill(KNOWN_CODE);
        await expect(signInButton).toHaveCount(0, { timeout: 30000 });
        await page.goto('/settings');
        await expect(page).toHaveURL(/\/settings/, { timeout: 30000 });
    });
});

