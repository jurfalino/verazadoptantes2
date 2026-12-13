import { OTP_SIGNIN_CODES } from './constants';

/**
 * What the email-code form does with a refused signIn('email-otp') result.
 *
 * - `AccessDenied` = the code was valid but the adopter-login gate refused the
 *   person: send them to the same neutral /auth-error page a Google sign-in
 *   gets. Never «Código incorrecto» — a new code would fail the same way.
 * - Otherwise the CredentialsSignin `code` (OTP_SIGNIN_CODES) picks the message.
 */
export type OtpRefusal =
    | { kind: 'blocked'; redirectTo: string }
    | { kind: 'message'; key: 'login.code_exhausted' | 'login.code_expired' | 'login.code_invalid' | 'login.rate_limited' };

export function otpRefusal(res: { error?: string; code?: string }): OtpRefusal {
    if (res.error === 'AccessDenied') return { kind: 'blocked', redirectTo: '/auth-error?error=AccessDenied' };
    if (res.code === OTP_SIGNIN_CODES.locked) return { kind: 'message', key: 'login.rate_limited' };
    if (res.code === OTP_SIGNIN_CODES.exhausted) return { kind: 'message', key: 'login.code_exhausted' };
    if (res.code === OTP_SIGNIN_CODES.expired) return { kind: 'message', key: 'login.code_expired' };
    return { kind: 'message', key: 'login.code_invalid' };
}
