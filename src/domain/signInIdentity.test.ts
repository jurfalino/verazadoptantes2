import { describe, it, expect } from 'vitest';
import { signInEmailConfirmed } from './signInIdentity';

describe('signInEmailConfirmed', () => {
    it('Google: only a confirmed address may sign in (and merge by email)', () => {
        expect(signInEmailConfirmed('google', { email_verified: true })).toBe(true);
        expect(signInEmailConfirmed('google', { email_verified: 'true' })).toBe(true);
        expect(signInEmailConfirmed('google', { email_verified: false })).toBe(false);
        expect(signInEmailConfirmed('google', {})).toBe(false);
        expect(signInEmailConfirmed('google', undefined)).toBe(false);
    });
    it('the email code proves the inbox itself', () => {
        expect(signInEmailConfirmed('email-otp', undefined)).toBe(true);
    });
});
