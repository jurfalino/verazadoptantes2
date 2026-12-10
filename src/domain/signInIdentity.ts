/**
 * May this sign-in claim its email address?
 *
 * Accounts are merged by email: a Google sign-in and an email-code sign-in
 * with the same address are one account. That is only safe when both routes
 * prove the person owns the inbox. The email code does by construction;
 * Google says so in its `email_verified` claim. A Google account opened with
 * a non-Gmail address can exist before that address is confirmed — without
 * this check, such an account could sign into the real owner's account here.
 */
export function signInEmailConfirmed(provider: string | undefined, profile: unknown): boolean {
    if (provider !== 'google') return true;
    const verified = (profile as { email_verified?: unknown } | null | undefined)?.email_verified;
    return verified === true || verified === 'true';
}
