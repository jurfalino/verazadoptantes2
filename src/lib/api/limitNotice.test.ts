import { describe, it, expect } from 'vitest';
import { limitNoticeId } from './limitNotice';

describe('limitNoticeId', () => {
    it('fits the email link\'s id shape and carries no address', async () => {
        const id = await limitNoticeId('568eb31f-d451-4d65-915e-1fd1f039cd9c', '2026-12-14', 'exact', 'a.very.long.admin.address+tag@some-domain.example.org');
        expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
        expect(id).not.toContain('@');
        expect(id.length).toBeLessThanOrEqual(100); // the admin delete route's limit
    });
    it('is stable for the same key, day, limit and recipient, and differs otherwise', async () => {
        const a = await limitNoticeId('k1', '2026-12-14', 'exact', 'Admin@Example.com');
        expect(a).toBe(await limitNoticeId('k1', '2026-12-14', 'exact', 'admin@example.com'));
        expect(a).not.toBe(await limitNoticeId('k1', '2026-12-14', 'fuzzy', 'admin@example.com'));
        expect(a).not.toBe(await limitNoticeId('k1', '2026-12-15', 'exact', 'admin@example.com'));
    });
});
