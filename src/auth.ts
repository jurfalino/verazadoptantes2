import NextAuth from "next-auth"
import { authConfig } from "./auth.config"
import { REQUIRED_SESSION_VERSION } from "./auth.config";
import { SESSION_MAX_AGE_SECONDS, ADOPTER_GATE_RECHECK_MS } from "./config/constants";
import { getDb } from "@/lib/db";
import { users, userProfiles } from "@/db/schema";
import { eq } from "drizzle-orm";
import { logger } from "@/lib/logger";
import { activeViewAs, VIEW_AS_MAX_MS, type ViewAsClaim } from "@/domain/viewAs";
import { markRequestReadOnly } from "@/lib/readOnlyGuard";
import { sessionGateAction } from "@/domain/sessionGate";
import { runAfterResponse } from "@/lib/background";
import { recheckSessionGate } from "@/lib/sessionGate";

export const { handlers, signIn, signOut, auth, unstable_update } = NextAuth({
    ...authConfig,
    callbacks: {
        ...authConfig.callbacks,
        jwt: async ({ token, trigger, session }) => {
            if (trigger === 'signIn') {
                token.sessionVersion = REQUIRED_SESSION_VERSION;
            }
            // Always resolve canonical user ID and admin role from DB when we have email,
            // so every request (including form-results, client nav, etc.) gets correct isAdmin
            // and sub, even if the JWT was issued before we added this or claims were missing.
            if (token.email) {
                type Row = { id: string; role: string | null; gateCheckedAt: number | null; gateBlocked: boolean };
                let row: Row | undefined;
                const email = token.email as string;
                const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
                const IDENTITY_SQL = `SELECT u.id, COALESCE(up.role, 'viewer') as role FROM user u
                     LEFT JOIN user_profiles up ON up.user_id = u.id WHERE u.email = ? LIMIT 1`;

                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                let d1: any;
                try {
                    const { getRequestContext } = await import('@/lib/requestContext');
                    d1 = getRequestContext().env?.DB;
                } catch {
                    // Edge context unavailable (e.g., local dev) — use getDb() and Drizzle
                }
                if (d1) {
                    try {
                        const r = await d1.prepare(
                            `SELECT u.id, COALESCE(up.role, 'viewer') as role,
                                    up.gate_checked_at as gateCheckedAt, up.gate_blocked as gateBlocked
                             FROM user u
                             LEFT JOIN user_profiles up ON up.user_id = u.id
                             WHERE u.email = ? LIMIT 1`
                        ).bind(email).first() as { id: string; role: string; gateCheckedAt: number | null; gateBlocked: number | null } | null;
                        row = r ? { id: r.id, role: r.role, gateCheckedAt: r.gateCheckedAt ?? null, gateBlocked: r.gateBlocked === 1 } : undefined;
                    } catch (e) {
                        // Migration 0111 not on this DB: identity must still resolve
                        // (sub/isAdmin); only the live-session gate is off.
                        logger.warn('jwt: gate columns unreadable, identity only', { error: errMsg(e) });
                        try {
                            const r = await d1.prepare(IDENTITY_SQL).bind(email).first() as { id: string; role: string } | null;
                            row = r ? { id: r.id, role: r.role, gateCheckedAt: null, gateBlocked: false } : undefined;
                        } catch (e2) {
                            logger.warn('jwt: identity lookup failed (D1), trying Drizzle', { error: errMsg(e2) });
                        }
                    }
                }

                if (!row) {
                    try {
                        const db = await getDb();
                        if (db) {
                            const base = { id: users.id, role: userProfiles.role };
                            const lookup = <T extends Record<string, unknown>>(cols: T) => db
                                .select(cols)
                                .from(users)
                                .leftJoin(userProfiles, eq(users.id, userProfiles.userId))
                                .where(eq(users.email, email))
                                .limit(1);
                            try {
                                const u = (await lookup({ ...base, gateCheckedAt: userProfiles.gateCheckedAt, gateBlocked: userProfiles.gateBlocked }))[0] as
                                    { id: string; role: string | null; gateCheckedAt: Date | null; gateBlocked: number | null } | undefined;
                                if (u) row = { id: u.id, role: u.role ?? 'viewer', gateCheckedAt: u.gateCheckedAt ? u.gateCheckedAt.getTime() : null, gateBlocked: u.gateBlocked === 1 };
                            } catch (e) {
                                logger.warn('jwt: gate columns unreadable, identity only', { error: errMsg(e) });
                                const u = (await lookup(base))[0] as { id: string; role: string | null } | undefined;
                                if (u) row = { id: u.id, role: u.role ?? 'viewer', gateCheckedAt: null, gateBlocked: false };
                            }
                        }
                    } catch (e) {
                        logger.warn('jwt: identity lookup failed (Drizzle)', { error: errMsg(e) });
                    }
                }

                if (row) {
                    token.sub = row.id;
                    token.isAdmin = row.role === 'admin';

                    // Adopter-login gate on a live session (src/lib/sessionGate.ts):
                    // a person the gate blocked since signing in loses the session
                    // here — null ends it (the next /api/auth/session clears the cookie).
                    const gateAction = sessionGateAction(
                        { isAdmin: !!token.isAdmin, gateBlocked: row.gateBlocked, gateCheckedAt: row.gateCheckedAt },
                        Date.now(),
                        ADOPTER_GATE_RECHECK_MS,
                    );
                    // Not on the sign-in itself: the gate just let this person
                    // through (and reset the block), so a stale row must not loop them out.
                    if (gateAction === 'revoke' && trigger !== 'signIn' && trigger !== 'signUp') return null;
                    if (gateAction === 'recheck') {
                        const userId = row.id;
                        await runAfterResponse('sessionGateRecheck', () => recheckSessionGate(userId, email, new Date()), { userId });
                    }

                    // One-time geo backfill: capture CF location headers for existing sessions
                    // that never triggered ensureUserProfile since we added geo columns.
                    // Runs once per session lifetime via the geoBackfilled flag.
                    if (!token.geoBackfilled) {
                        try {
                            const { headers: getHeaders } = await import('next/headers');
                            const h = await getHeaders();
                            const province = h.get('cf-region') || null;
                            const provinceCode = h.get('cf-region-code') || null;
                            const city = h.get('cf-ipcity') || null;
                            const tz = h.get('cf-timezone') || null;

                            if (province || city || tz) {
                                try {
                                    const { getRequestContext: grc } = await import('@/lib/requestContext');
                                    const { env: e } = grc();
                                    if (e?.DB) {
                                        await e.DB.prepare(
                                            `UPDATE user_profiles SET
                                                province = COALESCE(province, ?),
                                                province_code = COALESCE(province_code, ?),
                                                city = COALESCE(city, ?),
                                                timezone = COALESCE(timezone, ?)
                                             WHERE user_id = ?`
                                        ).bind(province, provinceCode, city, tz, row.id).run();
                                    }
                                } catch { /* D1 unavailable */ }
                            }
                            token.geoBackfilled = true;
                        } catch { /* headers() unavailable */ }
                    }
                }
            }

            // "View as" (src/domain/viewAs.ts): an admin's token may carry a
            // claim to another user. The token itself stays the admin's (email,
            // sub, isAdmin); only the session callback below reports the viewed
            // user. A claim in force marks the request read-only, so nothing
            // saves under the viewed user's name (src/lib/readOnlyGuard.ts).
            let viewAs: ViewAsClaim | null = null;
            if (trigger === 'update' || token.viewAs !== undefined) {
                try {
                    const { resolveViewAs, viewAsDeps } = await import('@/lib/viewAsSession');
                    viewAs = await resolveViewAs(token, trigger, session, await viewAsDeps());
                } catch (e) {
                    // Throwing here would sign the admin out; being themselves is the safe fallback.
                    logger.error('viewAs: resolution failed, dropping claim', e, { actorEmail: token.email });
                    delete token.viewAs;
                }
            }
            if (viewAs) markRequestReadOnly();
            return token;
        },
        session: async ({ session, token }) => {
            // Expose sessionVersion so the authorized middleware callback can check it
            (session as unknown as { sessionVersion: number }).sessionVersion = (token.sessionVersion as number) || 0;
            // Always expose user.id and isAdmin when session.user exists (so layout + SessionProvider + useSession get them)
            // session.user is frozen by NextAuth v5 — must spread, not mutate
            if (session.user) {
                (session as any).user = {
                    ...session.user,
                    id: token.sub ?? (session.user as { id?: string }).id,
                    isAdmin: !!(token.isAdmin),
                };
            }
            // While viewing as someone, every reader of the session sees them.
            const viewAs = activeViewAs(token.viewAs, Date.now());
            if (viewAs && session.user) {
                (session as any).user = { id: viewAs.userId, email: viewAs.email, name: viewAs.name, image: viewAs.image, isAdmin: false };
                (session as any).viewingAs = {
                    adminEmail: token.email ?? null,
                    adminName: token.name ?? null,
                    expiresAt: viewAs.startedAt + VIEW_AS_MAX_MS,
                };
            }
            return session;
        },
    },
    session: {
        strategy: "jwt",
        maxAge: SESSION_MAX_AGE_SECONDS,
    },
    // v2.19.60: wire NextAuth's internal logger into our structured logger so
    // the actual cause of `Configuration` / `OAuthCallbackError` / etc. lands
    // in Axiom alongside the `auth-error page hit` breadcrumb. Without this,
    // the underlying error message goes to `console.error` (visible only via
    // `wrangler tail`) and the Axiom warn entry only carries the NextAuth
    // error CODE (e.g. "Configuration"), not the cause.
    //
    // NextAuth v5 errors carry `.type` (AuthError type discriminator) and
    // often a `.cause` chain — surface both explicitly. Debug is intentionally
    // skipped; it's high-volume and our `logger.debug` is local-only anyway.
    logger: {
        error(error) {
            const err = error as Error & { type?: string; cause?: unknown };
            const cause = err.cause instanceof Error
                ? { name: err.cause.name, message: err.cause.message }
                : err.cause ?? null;
            logger.error('next-auth error', err, {
                authType: err.type ?? null,
                authCause: cause,
            });
        },
        warn(code: string) {
            logger.warn('next-auth warn', { code });
        },
    },
})
