import { describe, expect, it } from 'vitest';
import { refusedLimit, remainingFrom } from './handler';
import type { ApiKeyRow } from './keys';

describe('remainingFrom — RateLimit headers from the counts read before the call', () => {
    it('counts this call when it ran', () => {
        expect(remainingFrom({ mode: 'exact', byKey: 9, byPerson: 9, personCap: 100 }, 100, true)).toEqual({ limit: 100, remaining: 90 });
    });
    it('does not count a refused call or a replay', () => {
        expect(remainingFrom({ mode: 'exact', byKey: 9, byPerson: 9, personCap: 100 }, 100, false)).toEqual({ limit: 100, remaining: 91 });
    });
    it('reports the person\'s limit when their other keys used it up', () => {
        // Self-created key (cap 50, unused) + a partner key that used 1000 of the person's 1000.
        expect(remainingFrom({ mode: 'exact', byKey: 0, byPerson: 1000, personCap: 1000 }, 50, false)).toEqual({ limit: 1000, remaining: 0 });
    });
    it('never goes below zero', () => {
        expect(remainingFrom({ mode: 'fuzzy', byKey: 60, byPerson: 60, personCap: 50 }, 50, true).remaining).toBe(0);
    });
});

describe('importModeOn — import mode ends by itself', () => {
    it('is on until the stored second, off at 0 and after it', async () => {
        const { importModeOn } = await import('./keys');
        const now = Date.UTC(2026, 9, 19, 12);
        expect(importModeOn({ importMode: now / 1000 + 60 }, now)).toBe(true);
        expect(importModeOn({ importMode: now / 1000 - 1 }, now)).toBe(false);
        expect(importModeOn({ importMode: 0 }, now)).toBe(false);
        expect(importModeOn({ importMode: 1 }, now)).toBe(false); // the old boolean "on" is off
    });
});

describe('withPendingCaps — a key before approval', () => {
    it('lowers the caps to 25 exact / 10 fuzzy, never raises them', async () => {
        const { withPendingCaps, PENDING_APPROVAL_CAPS } = await import('./access');
        expect(PENDING_APPROVAL_CAPS).toEqual({ exact: 25, fuzzy: 10 });
        expect(withPendingCaps({ id: 'k', dailyCapExact: 100, dailyCapFuzzy: 50 })).toEqual({ id: 'k', dailyCapExact: 25, dailyCapFuzzy: 10 });
        expect(withPendingCaps({ dailyCapExact: 5, dailyCapFuzzy: 0 })).toEqual({ dailyCapExact: 5, dailyCapFuzzy: 0 });
    });
});

describe('clientInfoOf — who sent a call (never the IP)', () => {
    it('reads user agent (capped), ray and country', async () => {
        const { clientInfoOf } = await import('./handler');
        const req = new Request('https://x.test/api/v1/me', { headers: { 'user-agent': 'a'.repeat(300), 'cf-ray': 'abc-EZE', 'cf-ipcountry': 'AR', 'cf-connecting-ip': '1.2.3.4' } });
        const c = clientInfoOf(req);
        expect(c.userAgent).toHaveLength(200);
        expect(c).toMatchObject({ cfRay: 'abc-EZE', country: 'AR' });
        expect(JSON.stringify(c)).not.toContain('1.2.3.4');
    });
});

describe('refusedLimit — the number the admins\' limit notice reports', () => {
    const key = { dailyCapExact: 150, dailyCapFuzzy: 70, importMode: 0 } as unknown as ApiKeyRow;
    it('the key\'s own cap when the key used it up (Catpuccino, 2026-12-13)', () => {
        expect(refusedLimit(key, 'daily_cap_reached', 'exact', { mode: 'exact', byKey: 150, byPerson: 150, personCap: 150 })).toBe(150);
        expect(refusedLimit(key, 'daily_cap_reached', 'fuzzy', { mode: 'fuzzy', byKey: 70, byPerson: 70, personCap: 70 })).toBe(70);
    });
    it('the person\'s limit when the key still had room (their other keys used it)', () => {
        expect(refusedLimit(key, 'daily_cap_reached', 'exact', { mode: 'exact', byKey: 10, byPerson: 1000, personCap: 1000 })).toBe(1000);
    });
    it('the call ceiling: the floor of 1000, or twice the caps when higher', () => {
        expect(refusedLimit(key, 'daily_call_ceiling_reached', null, undefined)).toBe(1000);
        const big = { dailyCapExact: 1000, dailyCapFuzzy: 70, importMode: 0 } as unknown as ApiKeyRow;
        expect(refusedLimit(big, 'daily_call_ceiling_reached', null, undefined)).toBe(2140);
    });
});
