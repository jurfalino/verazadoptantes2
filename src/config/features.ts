/**
 * Feature Flags System
 * 
 * Flags can be:
 * 1. DB-backed (stored in appConfig table, toggleable via Admin UI)
 * 2. Env-backed (set in environment variables)
 * 
 * DB flags take precedence over env flags.
 * Uses dynamic import for getDb to avoid Edge runtime issues in local dev.
 */

import { appConfig } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { logger } from '@/lib/logger';

// Define all feature flags with their defaults
export const FEATURE_FLAGS = {
    ENABLE_CONTENT_IMPORT: false,
    ENABLE_ANIMALS_FOR_ADOPTION: false,
    // v2.55.16 (animal-timeline PR3): projected follow-ups — the future
    // timeline + banner on the animal page, the per-user schedule section in
    // /settings, the /my-animals pendientes badges, and (PR4) the reminder
    // cron Worker's run gate. Client-visible → also in PUBLIC_FLAG_KEYS.
    // v2.56.8: defaults ON — the feature is the product, not an experiment.
    // This stays a flag only as a one-click kill switch if reminders misbehave;
    // the cron additionally honors NOTIF_ENABLED_follow_up_due.
    ENABLE_FOLLOWUPS: true,
    ENABLE_SEARCH_CARD_METADATA: true,
    ENABLE_CHAT_WIDGET: false,
    // PostHog session replay + product analytics (v2.49.0). Runs in PARALLEL
    // with Clarity and Amplitude — it replaces neither yet. Unlike those two
    // (loaded by Zaraz), PostHog is an app-code dependency: Zaraz's PostHog
    // component is server-side only and cannot do session replay.
    // Recording is UNMASKED by explicit decision — see the privacy note in
    // .agents/plans/2026-09-01-posthog-integration.md (D1).
    // Default off — server-side only, deliberately NOT in PUBLIC_FLAG_KEYS.
    ENABLE_POSTHOG: false,
    ENABLE_MILESTONE_BADGE: true,
    /** «Mis Adopciones» in the user menu and quick-access strip. Off until the
     *  page earns its place beside /my-animals — see the 2026-09-28 review. */
    ENABLE_MY_ADOPTIONS: false,
    ENABLE_QUICK_ACCESS_STRIP: true,
    // Paste box in the adopter contact editor (bulk paste + auto-categorize).
    // When off, contact info is entered only via the manual typed fields.
    ENABLE_CONTACT_PASTE: true,
    // PII access gating (phase 2). When on: non-owner viewers see only the
    // contact info they searched/matched, the rest is masked behind approvable
    // access requests, and core-record edits are restricted to owner+admin.
    // Default off — server-side only, deliberately NOT in PUBLIC_FLAG_KEYS.
    ENABLE_PII_ACCESS_GATING: false,
    // Public-mode profiles (v2.16.0-12). When on:
    //  - Contact entries with `isPublic=true` (stamped by the ImportWizard
    //    write path on entries derived from public social posts) are NOT
    //    masked for any authenticated viewer.
    //  - Adopters with `is_public=1` (admin override via /admin/adopters
    //    pill toggle) have their whole record bypass PII masking — name
    //    renders fully, every contact entry unmasked, addressInfo unmasked.
    //    The admin override exposes even contributor-added entries that
    //    don't carry their own isPublic flag.
    // When off: both signals are completely ignored; existing PII gating
    // behavior is unchanged and the admin toggle is hidden.
    // Default off — server-side only, deliberately NOT in PUBLIC_FLAG_KEYS.
    ENABLE_PUBLIC_PROFILES: false,
    // Clean-homepage mode (v2.16.0-16). When on: the two activity cards
    // ("Registrar una adopción" + "Dejar una observación") are hidden and
    // the surviving import affordance is rendered as a small secondary
    // link-pill below the search instead of a peer card. Search becomes
    // unambiguously the homepage's primary action; import stays
    // discoverable for power users. Default off.
    ENABLE_CLEAN_HOMEPAGE: false,
    // Contact-import path (v2.16.0-33). Gates the homepage CTA that opens the
    // OS contact picker / .vcf upload and pre-fills the ImportWizard with the
    // chosen contact. The PWA share-target route handles arriving vCards
    // regardless of this flag (the manifest is static and can't be gated) —
    // only the homepage entry point is conditional. Default off.
    ENABLE_CONTACT_IMPORT: false,
    // Google Contacts import (v2.18.0). Separate from ENABLE_CONTACT_IMPORT
    // because the People-API path requires Google's OAuth verification
    // process — independent rollout cadence. When on, the homepage import
    // card surfaces a third "Desde Google Contacts" button alongside the
    // post + device-contacts options. Default off.
    ENABLE_GOOGLE_CONTACTS_IMPORT: false,
    // v2.14.10-1: three flags gate visibility of the public-showcase URL chips
    // on /my-animals. Each defaults FALSE so the URLs stay hidden until an
    // admin enables them explicitly per the staged rollout plan.
    SHOWCASE_GLOBAL_VISIBLE: false,
    SHOWCASE_ORG_VISIBLE: false,
    SHOWCASE_USER_VISIBLE: false,
    // v2.22.0: first-run click-Next demo modal teaching how to search an adopter,
    // over three mocked records. Public + admin-togglable. Default off.
    ENABLE_GUIDED_WALKTHROUGH: false,
    // Structured household/family members (name+relationship+own contacts) —
    // replaces the free-text family section. Household redesign (2026-08).
    ENABLE_HOUSEHOLD_MEMBERS: false,
    ENABLE_PENDING_SEARCHES: false,
    // Pins the "¿Qué pasó con X?" visit-intent card to the bottom of the screen on
    // adopter profiles, so recording activity is one tap from anywhere instead of
    // below the whole adopter card. Read server-side by the profile page, so it
    // needs no public-config entry. Admin-togglable. Default off.
    ENABLE_PINNED_VISIT_INTENT: false,
    // Email OTP login (6-digit code) as an alternative to Google OAuth.
    // Requires Resend to be configured (RESEND_API_KEY secret + verified
    // sending domain) before enabling anywhere real. Client-visible (login
    // modal) → also in PUBLIC_FLAG_KEYS. Default off.
    ENABLE_EMAIL_OTP: false,
    // The "Instalar BuenAdoptante" bar pinned to the bottom of every page when
    // the browser offers a home-screen install. Client-visible (InstallPrompt)
    // → also in PUBLIC_FLAG_KEYS. Default off. The homepage's inline install
    // section (InstallCTA) is not gated by this.
    ENABLE_PWA_INSTALL_PROMPT: false,
    // Logged-out search: names in the results are masked on the server (the
    // typed words stay, the rest "R••••"), the same words are masked in the
    // contact line, and the login box is pinned over the list. Read server-side
    // by findAdopters / findWeakNameMatches, which tell the page via
    // `guestNameMasked`, so it needs no public-config entry. Default off.
    ENABLE_GUEST_NAME_MASK: false,
    // Custom adoption form + contract per user/group (2026-09). Off = no
    // settings UI AND public form/contract always serve the standard docs,
    // even when customizations exist. Client-visible (settings card, editor,
    // /organizations button) → also in PUBLIC_FLAG_KEYS. Default off.
    ENABLE_CUSTOM_ADOPTION_DOCS: false,
    // Group branding (2026-11): logo, cover, colours and socials per group on
    // the public form + catalogue. Off = every public response and screen is
    // unchanged. Client-visible (/organizations, /settings) → also in
    // PUBLIC_FLAG_KEYS. Default off.
    ENABLE_GROUP_BRANDING: false,
    // "Importar planilla" link on /my-adopters → /import/sheet. Gates only the
    // entry point; the page itself stays reachable by URL. Client-visible →
    // also in PUBLIC_FLAG_KEYS. Default off.
    ENABLE_SHEET_IMPORT: false,
    // «Cargar un animal desde un post» (v2.59.23): the «¿Ya lo publicaste?»
    // box on /my-animals/new, the «¿Qué hay en este post?» question when a
    // post is shared from the phone, and /api/ai/extract-animals. Off = the
    // form and the phone share behave as before 2.59.18. Client-visible →
    // also in PUBLIC_FLAG_KEYS. Default off.
    ENABLE_ANIMAL_IMPORT: false,
    // Where a profile / activity came from (import, form, contract, API · tool)
    // as a small tag on the profile (Mis Adoptantes already shows the profile's
    // origin, unflagged). Read server-side; listed public for parity →
    // also in PUBLIC_FLAG_KEYS. Default off.
    ENABLE_ORIGIN_LABELS: false,
    // Phone-interview guide (/interview + «Entrevistar» on profiles): prepare,
    // learn the three-stage technique, run an adaptive question list, save to
    // the confirmed profile. Spec: .agents/plans/interview-guide.md.
    // Client-visible (user menu) → also in PUBLIC_FLAG_KEYS. Default off.
    ENABLE_INTERVIEW_GUIDE: false,
    // /que-es «why» section (2026-12-15, Jon liked both): off = «La entrevista»
    // (Juan says it'd be his first; you search him; three cats in November),
    // on = «Cada uno, solo» (each rescuer sees only their own good adoption,
    // then all together, then the tip of the iceberg). Read on the server by
    // the page, so NOT in PUBLIC_FLAG_KEYS. Default off.
    ENABLE_LANDING_WHY_ALONE: false,
    // Third-party API v1 (/api/v1/*, the key admin page, Settings → API).
    // Plan: .agents/plans/2026-10-09-third-party-api.md. Off = every /api/v1
    // call answers 404 api_disabled. Client-visible (Settings) → also in
    // PUBLIC_FLAG_KEYS. Default off.
    ENABLE_PUBLIC_API: false,
    // Email twin of every bell notification (src/lib/notificationEmail.ts),
    // governed per user by the «Avisos» rows (src/domain/noticeRows.ts). Defaults ON (spec
    // D20): this flag is only an emergency off switch — notification email
    // shares Resend with OTP login, so it can be stopped without touching
    // login. Server-side only, deliberately NOT in PUBLIC_FLAG_KEYS.
    ENABLE_NOTIFICATION_EMAIL: true,
} as const;

export type FeatureFlag = keyof typeof FEATURE_FLAGS;

// Cache for feature flag values (refreshed on each request in Edge)
const _flagCache: Map<FeatureFlag, boolean> | null = null;

/**
 * Get a feature flag value
 * Priority: DB > ENV > Default
 * 
 * Note: On local dev, DB may not be available, so we gracefully fall back to env/default
 *
 * `onReadError`: the value to return when the DB read THROWS (as opposed to
 * "no row", which still means the code default). Defaults to the code default.
 * A safety flag passes the safe value — ENABLE_PII_ACCESS_GATING passes `true`
 * (see isPiiGatingEnabled) so a D1 blip masks contact data instead of
 * unmasking it for everyone.
 */
export async function getFeatureFlag(flag: FeatureFlag, opts: { onReadError?: boolean } = {}): Promise<boolean> {
    const read = await readFlagRaw(flag);
    if (typeof read === 'boolean') return read;
    const fallback = opts.onReadError ?? FEATURE_FLAGS[flag];
    logger.warn('getFeatureFlag: DB read failed, using fallback', { flag, fallback, error: read.error });
    return fallback;
}

/**
 * The flag's value, or 'unreadable' when the DB read THREW (logged) — for a
 * caller that must not mistake a D1 blip for "off" (the public API answered a
 * blip with 404 «not enabled», 2026-11-04 audit).
 */
export async function readFeatureFlag(flag: FeatureFlag): Promise<boolean | 'unreadable'> {
    const read = await readFlagRaw(flag);
    if (typeof read === 'boolean') return read;
    logger.warn('getFeatureFlag: DB read failed, no fallback', { flag, error: read.error });
    return 'unreadable';
}

async function readFlagRaw(flag: FeatureFlag): Promise<boolean | { error: string }> {
    // Try environment variable first (fastest, works everywhere)
    const envValue = process.env[flag];
    if (envValue !== undefined) {
        return envValue === 'true' || envValue === '1';
    }

    // Try DB (only works in production/Cloudflare environment)
    try {
        // Dynamic import to avoid Edge runtime issues in local dev
        const { getDb } = await import('@/lib/db');
        const db = await getDb();
        if (db) {
            const row = await db.select()
                .from(appConfig)
                .where(eq(appConfig.key, flag))
                .get();

            if (row) {
                return row.value === 'true' || row.value === '1';
            }
        }
    } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
    }

    // Return default
    return FEATURE_FLAGS[flag];
}

/**
 * Set a feature flag in the database
 */
export async function setFeatureFlag(flag: FeatureFlag, value: boolean, updatedBy?: string): Promise<boolean> {
    try {
        const { getDb } = await import('@/lib/db');
        const db = await getDb();
        if (!db) return false;

        await db.insert(appConfig)
            .values({
                key: flag,
                value: value ? 'true' : 'false',
                updatedBy: updatedBy || 'system',
            })
            .onConflictDoUpdate({
                target: appConfig.key,
                set: {
                    value: value ? 'true' : 'false',
                    updatedBy: updatedBy || 'system',
                },
            });

        return true;
    } catch {
        return false;
    }
}

/**
 * Get all feature flags with their current values
 */
export async function getAllFeatureFlags(): Promise<Record<FeatureFlag, boolean>> {
    const result: Record<FeatureFlag, boolean> = {
        ENABLE_CONTENT_IMPORT: false,
        ENABLE_ANIMALS_FOR_ADOPTION: false,
        ENABLE_FOLLOWUPS: true,
        ENABLE_EMAIL_OTP: false,
        ENABLE_PWA_INSTALL_PROMPT: false,
        ENABLE_GUEST_NAME_MASK: false,
        ENABLE_CUSTOM_ADOPTION_DOCS: false,
        ENABLE_GROUP_BRANDING: false,
        ENABLE_SHEET_IMPORT: false,
        ENABLE_ANIMAL_IMPORT: false,
        ENABLE_ORIGIN_LABELS: false,
        ENABLE_INTERVIEW_GUIDE: false,
        ENABLE_LANDING_WHY_ALONE: false,
        ENABLE_PUBLIC_API: false,
        ENABLE_NOTIFICATION_EMAIL: true,
        ENABLE_SEARCH_CARD_METADATA: true,
        ENABLE_CHAT_WIDGET: false,
        ENABLE_POSTHOG: false,
        ENABLE_MILESTONE_BADGE: true,
    /** «Mis Adopciones» in the user menu and quick-access strip. Off until the
     *  page earns its place beside /my-animals — see the 2026-09-28 review. */
    ENABLE_MY_ADOPTIONS: false,
        ENABLE_QUICK_ACCESS_STRIP: true,
        ENABLE_CONTACT_PASTE: true,
        ENABLE_PII_ACCESS_GATING: false,
        ENABLE_PUBLIC_PROFILES: false,
        ENABLE_CLEAN_HOMEPAGE: false,
        ENABLE_CONTACT_IMPORT: false,
        ENABLE_GOOGLE_CONTACTS_IMPORT: false,
        SHOWCASE_GLOBAL_VISIBLE: false,
        SHOWCASE_ORG_VISIBLE: false,
        SHOWCASE_USER_VISIBLE: false,
        ENABLE_GUIDED_WALKTHROUGH: false,
        ENABLE_HOUSEHOLD_MEMBERS: false,
    ENABLE_PENDING_SEARCHES: false,
        ENABLE_PINNED_VISIT_INTENT: false,
    };

    for (const flag of Object.keys(FEATURE_FLAGS) as FeatureFlag[]) {
        result[flag] = await getFeatureFlag(flag);
    }

    return result;
}
