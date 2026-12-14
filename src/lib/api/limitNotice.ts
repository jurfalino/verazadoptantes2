/**
 * Tell the admins (bell + email) that an API key ran into a daily limit — once
 * per key, per UTC day, per limit (src/domain/apiLimitNotice.ts). Called by
 * handleApiCall after a 429 is logged, inside runAfterResponse: it never delays
 * or changes the refusal, and never throws.
 *
 * Admins only for now. Whether the key's owner (the partner) is told too is
 * an open product decision.
 */
import { and, count, eq, gte } from 'drizzle-orm';
import { apiRequests } from '@/db/schema';
import { logger } from '@/lib/logger';
import { limitKindOf, limitNoticeId, shouldTryLimitNotice, utcDay, type LimitRefusalCode } from '@/domain/apiLimitNotice';
import { startOfUtcDay } from './handler';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;

export async function noticeLimitReached(db: Db, opts: {
    key: { id: string; name: string; ownerEmail: string };
    code: LimitRefusalCode;
    mode: string | null | undefined;
    /** The limit the refusal hit (its number, as the 429 said it). */
    limit: number;
    requestId: string;
}): Promise<void> {
    const { key, code, requestId } = opts;
    const kind = limitKindOf(code, opts.mode);
    try {
        // Cheap filter first: deep into the day's refusals, the notice went out already.
        const row = await db.select({ n: count() }).from(apiRequests).where(and(
            eq(apiRequests.keyId, key.id), eq(apiRequests.errorCode, code), gte(apiRequests.createdAt, startOfUtcDay()),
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
        const day = utcDay();
        // ifAbsent + a fixed id: the other calls of the same burst write (and email) nothing.
        const written = await Promise.all([...admins].map(email => createNotification({
            id: limitNoticeId(key.id, day, kind, email),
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
