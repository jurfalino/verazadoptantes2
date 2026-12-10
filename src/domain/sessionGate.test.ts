import { describe, it, expect } from 'vitest';
import { sessionGateAction } from './sessionGate';

const H = 30 * 60_000;
const now = 1_800_000_000_000;

describe('sessionGateAction', () => {
    it('ends the session of someone the last check blocked', () => {
        expect(sessionGateAction({ isAdmin: false, gateBlocked: true, gateCheckedAt: now - 1000 }, now, H)).toBe('revoke');
    });
    it('checks someone never checked', () => {
        expect(sessionGateAction({ isAdmin: false, gateBlocked: false, gateCheckedAt: null }, now, H)).toBe('recheck');
    });
    it('re-checks once the last check is older than the interval', () => {
        expect(sessionGateAction({ isAdmin: false, gateBlocked: false, gateCheckedAt: now - H }, now, H)).toBe('recheck');
        expect(sessionGateAction({ isAdmin: false, gateBlocked: false, gateCheckedAt: now - H + 1 }, now, H)).toBe('none');
    });
    it('never gates an admin, even one wrongly marked blocked', () => {
        expect(sessionGateAction({ isAdmin: true, gateBlocked: true, gateCheckedAt: null }, now, H)).toBe('none');
    });
});
