/**
 * The adopter-login gate, re-run on live sessions (Jon 2026-12-09).
 *
 * Sessions last for years (SESSION_MAX_AGE_SECONDS) and the gate used to run
 * only at sign-in, so an adopter flagged after signing in kept access. The jwt
 * callback (src/auth.ts) already reads user_profiles on every request; it asks
 * src/domain/sessionGate.ts what to do, and this module does the work:
 *
 * - recheckSessionGate: at most once per ADOPTER_GATE_RECHECK_MS per person
 *   (an atomic claim, so a burst of requests runs it once), in the background.
 *   A «blocked» result sets gate_blocked = 1; the NEXT request ends the session.
 * - resetSessionGate: a sign-in the gate just let through clears an old block
 *   (someone unflagged since), or they'd be signed straight back out.
 *
 * Fails open like the gate itself: errors are logged, nobody is signed out.
 */
import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { userProfiles, users } from '@/db/schema';
import { getDb } from '@/lib/db';
import { logger } from '@/lib/logger';
import { maskEmail } from '@/lib/dates';
import { isAdminAsync } from '@/config/admins';
import { checkAdopterLoginGate } from '@/lib/adopterLoginGate';
import { recordBlockedLogin } from '@/lib/blockedLoginRecorder';
import { ADOPTER_GATE_RECHECK_MS } from '@/config/constants';

function changesOf(res: unknown): number {
    if (res && typeof res === 'object') {
        const r = res as { meta?: { changes?: number }; changes?: number };
        if (typeof r.meta?.changes === 'number') return r.meta.changes;
        if (typeof r.changes === 'number') return r.changes;
    }
    return 0;
}

export async function recheckSessionGate(userId: string, email: string, now: Date): Promise<void> {
    const db = await getDb();
    if (!db) {
        logger.warn('sessionGate: DB unavailable, recheck skipped', { userId, email: maskEmail(email) });
        return;
    }
    // Claim this interval's check: only the request whose UPDATE lands runs the gate.
    const due = new Date(now.getTime() - ADOPTER_GATE_RECHECK_MS);
    const claim = await db
        .update(userProfiles)
        .set({ gateCheckedAt: now })
        .where(and(
            eq(userProfiles.userId, userId),
            or(isNull(userProfiles.gateCheckedAt), lte(userProfiles.gateCheckedAt, due)),
        ));
    if (changesOf(claim) === 0) return;

    if (await isAdminAsync(email)) return;

    const gate = await checkAdopterLoginGate(email);
    if (!gate.blocked) return;

    // Only if our claim still stands: a sign-in the gate let through meanwhile
    // (resetSessionGate rewrites gate_checked_at) wins over this older verdict.
    const marked = await db
        .update(userProfiles)
        .set({ gateBlocked: 1 })
        .where(and(eq(userProfiles.userId, userId), eq(userProfiles.gateCheckedAt, now)));
    if (changesOf(marked) === 0) return;
    logger.warn('adopter-login gate: signed-in session revoked', {
        userId,
        email: maskEmail(email),
        reason: gate.reason,
    });
    // Same audit row + admin notification as a refused sign-in.
    await recordBlockedLogin(email, gate).catch((e) => {
        logger.error('sessionGate: recordBlockedLogin failed (session still revoked)', e, { userId, email: maskEmail(email) });
    });
}

export async function resetSessionGate(email: string, now: Date): Promise<void> {
    const db = await getDb();
    if (!db) {
        logger.warn('sessionGate: DB unavailable, reset skipped', { email: maskEmail(email) });
        return;
    }
    await db
        .update(userProfiles)
        .set({ gateBlocked: 0, gateCheckedAt: now })
        .where(eq(userProfiles.userId, sql`(SELECT ${users.id} FROM ${users} WHERE ${users.email} = ${email} LIMIT 1)`));
}
