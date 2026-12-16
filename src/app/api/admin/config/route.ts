export const runtime = 'edge';
import { auth } from "@/auth";
import { isAdminAsync } from "@/config/admins";
import { getDb } from "@/app/actions/_db";
import { appConfig, adopterStats } from "@/db/schema";
import { sql, asc } from "drizzle-orm";
import { NextResponse } from "next/server";

export async function GET() {
    const session = await auth();
    if (!session?.user?.email || !await isAdminAsync(session.user.email)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const db = await getDb();
    if (!db) return NextResponse.json({ error: "Database unavailable" }, { status: 500 });

    // Fetch current config
    const configRows = await db.select().from(appConfig).all();
    const config: Record<string, string> = {};
    for (const row of configRows) {
        config[row.key] = row.value;
    }

    // Fetch stats info
    const statsCountResult = await db.select({ count: sql<number>`count(*)` }).from(adopterStats);
    const statsCount = statsCountResult[0]?.count ?? 0;

    // Oldest stat
    const oldestResult = await db.select({ createdAt: adopterStats.createdAt })
        .from(adopterStats)
        .orderBy(asc(adopterStats.createdAt))
        .limit(1);
    const oldestStat = oldestResult[0]?.createdAt?.toISOString() ?? null;

    return NextResponse.json({
        config: {
            // Threshold defaults
            too_many_adoptions_threshold: config['too_many_adoptions_threshold'] || '5',
            too_many_adoptions_period_days: config['too_many_adoptions_period_days'] || '90',
            too_many_requests_threshold: config['too_many_requests_threshold'] || '3',
            too_many_requests_period_days: config['too_many_requests_period_days'] || '30',
            // Feature flags (from DB). Adding a new flag here requires also
            // updating src/config/features.ts (FEATURE_FLAGS const + default in
            // getAllFeatureFlags) and src/app/admin/config/page.tsx (useState
            // initializer + fetch hydration + admin toggle list). The four-place
            // duplication is a known wart — see CHANGELOG v2.14.3.
            ENABLE_CONTENT_IMPORT: config['ENABLE_CONTENT_IMPORT'] || 'false',
            ENABLE_ANIMALS_FOR_ADOPTION: config['ENABLE_ANIMALS_FOR_ADOPTION'] || 'false',
            ENABLE_SEARCH_CARD_METADATA: config['ENABLE_SEARCH_CARD_METADATA'] || 'true',
            ENABLE_CHAT_WIDGET: config['ENABLE_CHAT_WIDGET'] || 'false',
            ENABLE_POSTHOG: config['ENABLE_POSTHOG'] || 'false',
            ENABLE_MILESTONE_BADGE: config['ENABLE_MILESTONE_BADGE'] || 'true',
            ENABLE_MY_ADOPTIONS: config['ENABLE_MY_ADOPTIONS'] || 'false',
            ENABLE_QUICK_ACCESS_STRIP: config['ENABLE_QUICK_ACCESS_STRIP'] || 'true',
            ENABLE_CONTACT_PASTE: config['ENABLE_CONTACT_PASTE'] || 'true',
            ENABLE_PII_ACCESS_GATING: config['ENABLE_PII_ACCESS_GATING'] || 'false',
            // v2.19.48: ENABLE_PUBLIC_PROFILES and ENABLE_CLEAN_HOMEPAGE were
            // declared in the admin UI's expected `data.config` shape and in its
            // useState initializer (`src/app/admin/config/page.tsx:38-39, 99-100`)
            // but were never populated in this GET response. The admin UI then
            // hydrated both flags as `undefined === 'true'` → false, so the
            // toggles always rendered OFF regardless of the actual DB state.
            // Worse, the POST handler from that toggle then sent `true` (because
            // `!false` = `true`) on first click, then `false` on next click —
            // admins could silently flip a feature off while believing they were
            // enabling it. Added here. The four-place duplication noted below is
            // still a wart — long-term, the API should iterate `FEATURE_FLAGS`
            // and echo every key automatically. Out of scope for this patch.
            ENABLE_PUBLIC_PROFILES: config['ENABLE_PUBLIC_PROFILES'] || 'false',
            ENABLE_CLEAN_HOMEPAGE: config['ENABLE_CLEAN_HOMEPAGE'] || 'false',
            ENABLE_CONTACT_IMPORT: config['ENABLE_CONTACT_IMPORT'] || 'false',
            ENABLE_GOOGLE_CONTACTS_IMPORT: config['ENABLE_GOOGLE_CONTACTS_IMPORT'] || 'false',
            // v2.16.0-41: admin-overridable Gemini model. Empty string means
            // "use the baked-in default in lib/gemini.ts", which keeps the
            // admin UI's empty-input state meaningful.
            GEMINI_DEFAULT_MODEL: config['GEMINI_DEFAULT_MODEL'] || '',
            // v2.14.10-1: showcase URL-chip visibility flags + Instagram URL for
            // the empty-state CTA. All three SHOWCASE_*_VISIBLE default OFF.
            SHOWCASE_GLOBAL_VISIBLE: config['SHOWCASE_GLOBAL_VISIBLE'] || 'false',
            SHOWCASE_ORG_VISIBLE: config['SHOWCASE_ORG_VISIBLE'] || 'false',
            SHOWCASE_USER_VISIBLE: config['SHOWCASE_USER_VISIBLE'] || 'false',
            INSTAGRAM_URL: config['INSTAGRAM_URL'] || '',
            ENABLE_GUIDED_WALKTHROUGH: config['ENABLE_GUIDED_WALKTHROUGH'] || 'false',
            // Missing here since 2.48.0 — the toggle rendered OFF regardless of
            // the DB value and clicks alternated true/false instead of setting
            // it, so enabling the feature could silently disable it. Third
            // instance of this bug; see the v2.19.48 note above.
            ENABLE_HOUSEHOLD_MEMBERS: config['ENABLE_HOUSEHOLD_MEMBERS'] || 'false',
            ENABLE_PENDING_SEARCHES: config['ENABLE_PENDING_SEARCHES'] || 'false',
            ENABLE_PINNED_VISIT_INTENT: config['ENABLE_PINNED_VISIT_INTENT'] || 'false',
            ENABLE_EMAIL_OTP: config['ENABLE_EMAIL_OTP'] || 'false',
            ENABLE_PWA_INSTALL_PROMPT: config['ENABLE_PWA_INSTALL_PROMPT'] || 'false',
            ENABLE_GUEST_NAME_MASK: config['ENABLE_GUEST_NAME_MASK'] || 'false',
            ENABLE_FOLLOWUPS: config['ENABLE_FOLLOWUPS'] || 'true',
            ENABLE_CUSTOM_ADOPTION_DOCS: config['ENABLE_CUSTOM_ADOPTION_DOCS'] || 'false',
            ENABLE_GROUP_BRANDING: config['ENABLE_GROUP_BRANDING'] || 'false',
            ENABLE_SHEET_IMPORT: config['ENABLE_SHEET_IMPORT'] || 'false',
            ENABLE_ANIMAL_IMPORT: config['ENABLE_ANIMAL_IMPORT'] || 'false',
            ENABLE_ORIGIN_LABELS: config['ENABLE_ORIGIN_LABELS'] || 'false',
            ENABLE_INTERVIEW_GUIDE: config['ENABLE_INTERVIEW_GUIDE'] || 'false',
            ENABLE_LANDING_WHY_ALONE: config['ENABLE_LANDING_WHY_ALONE'] || 'false',
            ENABLE_PUBLIC_API: config['ENABLE_PUBLIC_API'] || 'false',
            // Default ON (features.ts): an absent row means emails go out.
            ENABLE_NOTIFICATION_EMAIL: config['ENABLE_NOTIFICATION_EMAIL'] || 'true',
            // Telegram support chat — chat_id is non-sensitive and returned
            // verbatim. The bot token and webhook secret are sensitive: never
            // returned to the client. Instead we expose a *_SET indicator so
            // the UI can show "(configured)" without leaking the value.
            TELEGRAM_ADMIN_CHAT_ID: config['TELEGRAM_ADMIN_CHAT_ID'] || '',
            TELEGRAM_BOT_TOKEN_SET: config['TELEGRAM_BOT_TOKEN'] ? 'true' : 'false',
            TELEGRAM_WEBHOOK_SECRET_SET: config['TELEGRAM_WEBHOOK_SECRET'] ? 'true' : 'false',
            // Social proof banner
            SOCIAL_PROOF_ENABLED: config['SOCIAL_PROOF_ENABLED'] || 'false',
            SOCIAL_PROOF_MESSAGES: config['SOCIAL_PROOF_MESSAGES'] || '[]',
        },
        statsCount,
        oldestStat
    });
}

export async function POST(request: Request) {
    const session = await auth();
    if (!session?.user?.email || !await isAdminAsync(session.user.email)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const db = await getDb();
    if (!db) return NextResponse.json({ error: "Database unavailable" }, { status: 500 });

    const body = await request.json() as Record<string, unknown>;

    // Upsert config values
    for (const [key, value] of Object.entries(body)) {
        if (typeof value === 'string') {
            await db.insert(appConfig)
                .values({
                    key,
                    value,
                    updatedAt: new Date(),
                    updatedBy: session.user.email
                })
                .onConflictDoUpdate({
                    target: appConfig.key,
                    set: {
                        value,
                        updatedAt: new Date(),
                        updatedBy: session.user.email
                    }
                });
        }
    }

    return NextResponse.json({ success: true });
}
