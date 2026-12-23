import { describe, it, expect } from 'vitest';
import { isLimitRefusal, limitKindOf, limitNoticeRecipients, limitNoticeSeed, NOTICE_CHECK_WINDOW, shouldTryLimitNotice, utcDay } from './apiLimitNotice';

describe('apiLimitNotice — when a key that hit a daily limit tells the admins', () => {
    it('only a 429 for a daily limit counts', () => {
        expect(isLimitRefusal(429, 'daily_cap_reached')).toBe(true);
        expect(isLimitRefusal(429, 'daily_call_ceiling_reached')).toBe(true);
        expect(isLimitRefusal(429, 'something_else')).toBe(false);
        expect(isLimitRefusal(400, 'daily_cap_reached')).toBe(false);
        expect(isLimitRefusal(429, null)).toBe(false);
    });

    it('tries within the first refusals of the day, then stops reading', () => {
        expect(shouldTryLimitNotice(1)).toBe(true);
        // A whole retry burst (20–25 calls in one minute) can be logged before the first one checks.
        expect(shouldTryLimitNotice(25)).toBe(true);
        expect(shouldTryLimitNotice(NOTICE_CHECK_WINDOW)).toBe(true);
        expect(shouldTryLimitNotice(NOTICE_CHECK_WINDOW + 1)).toBe(false);
        expect(shouldTryLimitNotice(2000)).toBe(false);
    });

    it('names the limit: exact, fuzzy, or calls of any kind', () => {
        expect(limitKindOf('daily_cap_reached', 'exact')).toBe('exact');
        expect(limitKindOf('daily_cap_reached', 'fuzzy')).toBe('fuzzy');
        expect(limitKindOf('daily_cap_reached', null)).toBe('exact');
        expect(limitKindOf('daily_call_ceiling_reached', 'exact')).toBe('calls');
    });

    it('the day is the UTC day the limits reset on, not the local one', () => {
        // 21:30 in Argentina on the 13th is already the 14th in UTC.
        expect(utcDay(new Date('2026-12-14T00:30:00Z'))).toBe('2026-12-14');
        expect(utcDay(new Date('2026-12-13T23:59:59Z'))).toBe('2026-12-13');
    });

    it('one id per recipient, key, day and limit — so a burst writes it once', () => {
        const a = limitNoticeSeed('k1', '2026-12-14', 'exact', 'Admin@Example.com');
        expect(a).toBe(limitNoticeSeed('k1', '2026-12-14', 'exact', ' admin@example.com '));
        expect(a).not.toBe(limitNoticeSeed('k1', '2026-12-14', 'calls', 'admin@example.com'));
        expect(a).not.toBe(limitNoticeSeed('k1', '2026-12-15', 'exact', 'admin@example.com'));
        expect(a).not.toBe(limitNoticeSeed('k2', '2026-12-14', 'exact', 'admin@example.com'));
        expect(a).not.toBe(limitNoticeSeed('k1', '2026-12-14', 'exact', 'other@example.com'));
    });

    it('admins and the key owner hear about it; an owner who is an admin gets the admin copy only', () => {
        expect(limitNoticeRecipients(['admin@example.com'], 'dev@partner.org')).toEqual([
            { email: 'admin@example.com', audience: 'admin' },
            { email: 'dev@partner.org', audience: 'owner' },
        ]);
        expect(limitNoticeRecipients(['Admin@Example.com'], ' admin@example.com')).toEqual([{ email: 'Admin@Example.com', audience: 'admin' }]);
        expect(limitNoticeRecipients([], 'dev@partner.org')).toEqual([{ email: 'dev@partner.org', audience: 'owner' }]);
    });
});
