/**
 * When an API key runs into a daily limit, the admins are told — once per key,
 * per UTC day, per limit (2026-12-14: Catpuccino was refused ~2,000 times over a
 * day and nobody knew). Pure; no `@/` imports.
 *
 * Refusals arrive in bursts (a partner's retry batch is 20–25 calls in the same
 * minute), so "is this the first refusal?" can't be answered exactly from the
 * log: several calls of the burst are logged before any of them looks. The
 * count is only a cheap filter — the notification's fixed id (`limitNoticeId`,
 * written with ifAbsent) is what makes it exactly once.
 */

export const LIMIT_REFUSAL_CODES = ['daily_cap_reached', 'daily_call_ceiling_reached'] as const;
export type LimitRefusalCode = typeof LIMIT_REFUSAL_CODES[number];

/** Which limit: exact / fuzzy searches, or the ceiling on calls of any kind. */
export type LimitKind = 'exact' | 'fuzzy' | 'calls';

/**
 * Past this many refusals of one code today, the notice was already sent (or
 * is being sent by an earlier call): stop without reading anything else.
 * Generous on purpose — a whole retry burst can be logged before its first call
 * checks, and missing the window means no notice at all that day.
 */
export const NOTICE_CHECK_WINDOW = 50;

export function isLimitRefusal(status: number, code: string | null | undefined): code is LimitRefusalCode {
    return status === 429 && (LIMIT_REFUSAL_CODES as readonly string[]).includes(code ?? '');
}

/** Whether this refusal should try to send the day's notice (`refusalsToday` includes this one). */
export function shouldTryLimitNotice(refusalsToday: number): boolean {
    return refusalsToday <= NOTICE_CHECK_WINDOW;
}

export function limitKindOf(code: LimitRefusalCode, mode: string | null | undefined): LimitKind {
    if (code === 'daily_call_ceiling_reached') return 'calls';
    return mode === 'fuzzy' ? 'fuzzy' : 'exact';
}

/** YYYY-MM-DD of the UTC day — the day the limits count (they reset at 00:00 UTC). */
export function utcDay(now: Date = new Date()): string {
    return now.toISOString().slice(0, 10);
}

/**
 * What the notification's id is a hash of: one per recipient, key, UTC day and
 * limit. Written with ifAbsent, so a second call of the same burst writes (and
 * emails) nothing. Hashed by the caller (src/lib/api/limitNotice.ts) because the
 * id travels in the email's link, which only takes `[A-Za-z0-9_-]{1,64}` and must
 * never carry an address (src/domain/notificationTracking.ts).
 */
export function limitNoticeSeed(keyId: string, day: string, kind: LimitKind, recipient: string): string {
    return `api-limit:${keyId}|${day}|${kind}|${recipient.trim().toLowerCase()}`;
}

export type LimitNoticeAudience = 'admin' | 'owner';

/**
 * Who hears about it: every admin, plus the key's owner (Jon 2026-12-21) with
 * their own copy — unless the owner is an admin, who then gets the admin copy only.
 */
export function limitNoticeRecipients(admins: Iterable<string>, ownerEmail: string): Array<{ email: string; audience: LimitNoticeAudience }> {
    const norm = (e: string) => e.trim().toLowerCase();
    const out = new Map<string, { email: string; audience: LimitNoticeAudience }>();
    for (const a of admins) if (a.trim()) out.set(norm(a), { email: a, audience: 'admin' });
    if (ownerEmail.trim() && !out.has(norm(ownerEmail))) out.set(norm(ownerEmail), { email: ownerEmail, audience: 'owner' });
    return [...out.values()];
}
