import { describe, it, expect } from 'vitest';
import { otpRefusal } from './otpSignIn';
import { es } from '@/i18n/locales/es';
import { en } from '@/i18n/locales/en';
import { pt } from '@/i18n/locales/pt';

describe('otpRefusal', () => {
    it('a blocked adopter goes to the neutral error page, never «wrong code»', () => {
        expect(otpRefusal({ error: 'AccessDenied' })).toEqual({ kind: 'blocked', redirectTo: '/auth-error?error=AccessDenied' });
    });
    it('names a used-up code', () => {
        expect(otpRefusal({ error: 'CredentialsSignin', code: 'otp_exhausted' })).toEqual({ kind: 'message', key: 'login.code_exhausted' });
    });
    it('an email out of guesses for the hour is told to wait (a new code would not help)', () => {
        expect(otpRefusal({ error: 'CredentialsSignin', code: 'otp_locked' })).toEqual({ kind: 'message', key: 'login.rate_limited' });
    });
    it('names an expired or already-used code', () => {
        expect(otpRefusal({ error: 'CredentialsSignin', code: 'otp_expired' })).toEqual({ kind: 'message', key: 'login.code_expired' });
    });
    it('a wrong guess keeps the generic message', () => {
        expect(otpRefusal({ error: 'CredentialsSignin', code: 'credentials' })).toEqual({ kind: 'message', key: 'login.code_invalid' });
        expect(otpRefusal({ error: 'Configuration' })).toEqual({ kind: 'message', key: 'login.code_invalid' });
    });
    it('every message exists in all three locales', () => {
        for (const dict of [es, en, pt]) {
            const login = (dict as unknown as { login: Record<string, string> }).login;
            for (const k of ['code_exhausted', 'code_expired', 'code_invalid', 'rate_limited']) expect(login[k]).toBeTruthy();
        }
    });
});
