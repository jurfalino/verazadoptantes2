/**
 * Tell the admins (bell + email) that an API key ran into a daily limit — once
 * per key, per UTC day, per limit (src/domain/apiLimitNotice.ts). Called by
 * handleApiCall after a 429 is logged, inside runAfterResponse: it never delays
 * or changes the refusal, and never throws.
 *
 * Admins only for now. Whether the key's owner (the partner) is told too is
 * an open product decision.
 */
import { and, count, eq, gte, lt } from 'drizzle-orm';
import { apiRequests } from '@/db/schema';
import { logger } from '@/lib/logger';
import { limitKindOf, limitNoticeSeed, shouldTryLimitNotice, utcDay, type LimitKind, type LimitRefusalCode } from '@/domain/apiLimitNotice';
import { startOfUtcDay } from './handler';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;

/** `apl-` + 32 hex: fits the email link's id shape and carries no address (as profileAdditionNotices' `pca-`). */
export async function limitNoticeId(keyId: string, day: string, kind: LimitKind, recipient: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(limitNoticeSeed(keyId, day, kind, recipient)));
    return `apl-${[...new Uint8Array(digest).slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('')}`;
}

function nextUtcDay(t: Date): Date {
    return new Date(startOfUtcDay(t).getTime() + 86_400_000);
}

export async function noticeLimitReached(db: Db, opts: {
    key: { id: string; name: string; ownerEmail: string };
    code: LimitRefusalCode;
    mode: string | null | undefined;
    /** The limit the refusal hit (its number, as the 429 said it). */
    limit: number;
    /** When the call was refused: the day is ITS day, not the day this background task runs (a 23:59:59 refusal). */
    refusedAt: Date;
    requestId: string;
}): Promise<void> {
    const { key, code, requestId } = opts;
    const kind = limitKindOf(code, opts.mode);
    try {
        // Cheap filter first: deep into the day's refusals, the notice went out already.
        // Per limit: exact and fuzzy share daily_cap_reached, so a busy exact morning must not hide the fuzzy notice.
        const sameMode = code === 'daily_cap_reached' ? [eq(apiRequests.mode, kind)] : [];
        const row = await db.select({ n: count() }).from(apiRequests).where(and(
            eq(apiRequests.keyId, key.id), eq(apiRequests.errorCode, code), ...sameMode,
            gte(apiRequests.createdAt, startOfUtcDay(opts.refusedAt)), lt(apiRequests.createdAt, nextUtcDay(opts.refusedAt)),
        )).get() as { n: number } | undefined;
        if (!shouldTryLimitNotice(Number(row?.n ?? 0))) return;

        const [{ adminRecipientEmails, createNotification }, { notificationContent }] = await Promise.all([
            import('@/app/actions/notifications'),
            import('@/domain/notificationTemplates'),
        ]);
        const admins = await adminRecipientEmails({ keyId: key.id, type: 'api_limit_reached' });
        const content = notificationContent({
            key: 'api_limit_reached',
            params: { keyName: key.name, ownerEmail: key.ownerEmail, kind, limit: String(opts.limit) },
        });
        const day = utcDay(opts.refusedAt);
        // ifAbsent + a fixed id: the other calls of the same burst write (and email) nothing.
        const written = await Promise.all([...admins].map(async email => createNotification({
            id: await limitNoticeId(key.id, day, kind, email),
            ifAbsent: true,
            userId: email,
            type: 'api_limit_reached',
            ...content,
            url: '/admin/api?tab=keys',
        })));
        const sent = written.filter(Boolean).length;
        if (sent > 0) logger.info('api: limit reached, admins told', { requestId, keyId: key.id, code, kind, limit: opts.limit, admins: sent });
    } catch (e) {
        logger.warn('api: limit notice failed', { requestId, keyId: key.id, code, kind, error: e instanceof Error ? e.message : String(e) });
    }
}
