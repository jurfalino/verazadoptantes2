export const runtime = 'edge';
import AuthErrorReportForm from '@/components/AuthErrorReportForm';
import AuthErrorRecovery from '@/components/AuthErrorRecovery';
import { logger } from '@/lib/logger';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { isCurrentSession, safeReturnPath } from '@/domain/authReturnPath';

/**
 * Error codes that a LEGITIMATE user can hit — all pre-callback OAuth failures
 * (stale/dropped PKCE cookie, provider round-trip issues). The adopter-login
 * gate can NOT produce these: it runs in the signIn callback, AFTER OAuth has
 * succeeded, so its rejection surfaces as AccessDenied/Default — never as
 * Configuration/Verification/OAuth*. Allowlisting (rather than
 * "AccessDenied → deceptive, else → recovery") is deliberate and safe-by-default:
 * any unknown or gate-emitted code falls through to the deceptive stonewall, so
 * a blocked adopter can never be routed to the helpful recovery page — even if
 * Auth.js changes what code the gate emits. `Configuration` is Auth.js v5's
 * mapping for the `InvalidCheck` / pkceCodeVerifier failure (the real-user case
 * that motivated this split — ~13 legit users/month were seeing the deceptive
 * "app looks broken" page meant only for flagged adopters).
 */
const RECOVERABLE_ERROR_CODES = new Set([
    'Configuration',
    'Verification',
    'OAuthCallbackError',
    'OAuthSignin',
    'OAuthCallback',
]);

/**
 * Generic auth-error page. NextAuth redirects here whenever the signIn
 * callback returns false or an unhandled auth error occurs. The adopter-
 * login gate (v2.14.9-14) explicitly routes blocked attempts to this page.
 *
 * Copy is intentionally vague — "ocurrió un error inesperado" — and gives no
 * hint that the user was blocked. From the rejected user's perspective the
 * app looks broken; that's the desired outcome since the registry is
 * supposed to be invisible to flagged adopters.
 *
 * The "report this problem" form is real: submissions land in the
 * `error_reports` table and surface on /admin/blocked-logins so the
 * operator can see what blocked users said. Adding the form also makes the
 * deception more credible — real apps have error-report flows.
 *
 * v2.19.36: server-side diagnostic logging of NextAuth's `?error=` query
 * param. Doesn't change anything the user sees; surfaces the actual error
 * code (OAuthCallbackError / Configuration / Verification / AccessDenied /
 * etc.) in Axiom so we can debug intermittent account-switch failures
 * without exposing the reason to the user. `AccessDenied` is the
 * blocked-adopter path and is already audited via `recordBlockedLogin` —
 * still logged here too so a single Axiom query catches every landing on
 * this page. Includes the cf-ray header so a single failed attempt can be
 * cross-referenced with the NextAuth core handler logs that produced it.
 */
export default async function AuthErrorPage({
    searchParams,
}: {
    searchParams: Promise<{ error?: string; code?: string }>;
}) {
    const { error, code } = await searchParams;
    const recoverable = !!error && RECOVERABLE_ERROR_CODES.has(error);

    // Recoverable codes only (never AccessDenied & co. — the stonewall below must
    // stay exactly as it is for a blocked adopter): where the person was going,
    // and whether they are in fact still signed in. Pressing Back after signing in
    // replays Google's page with a used one-time check, which lands here with
    // `Configuration` while the session is perfectly valid (2026-11-24, an Android
    // rescuer bounced out of /my-animals/new). A blocked adopter never has a
    // session, so sending signed-in people on exposes nothing.
    let returnTo = '/';
    let signedIn = false;
    if (recoverable) {
        try {
            const [h, jar] = await Promise.all([headers(), cookies()]);
            const host = h.get('x-forwarded-host') ?? h.get('host');
            const target = jar.get('__Secure-authjs.callback-url')?.value ?? jar.get('authjs.callback-url')?.value;
            returnTo = safeReturnPath(target, host);
            const [{ auth }, { REQUIRED_SESSION_VERSION }] = await Promise.all([import('@/auth'), import('@/auth.config')]);
            const session = await auth();
            // Same rule as the middleware: a session from before the last forced
            // re-sign-in counts as signed out (else the middleware would just bounce
            // them to the home and they'd never see the recovery page).
            const ver = (session as unknown as { sessionVersion?: number } | null)?.sessionVersion;
            signedIn = !!session?.user && isCurrentSession(ver, REQUIRED_SESSION_VERSION);
        } catch (e) {
            // Can't tell: show the recovery page, which always works.
            logger.warn('auth-error: session check failed, showing recovery', {
                error: error ?? null,
                reason: e instanceof Error ? e.message : String(e),
            });
        }
    }

    try {
        const h = await headers();
        logger.warn('auth-error page hit', {
            // The NextAuth v5 error code: 'OAuthCallbackError', 'Configuration',
            // 'Verification', 'AccessDenied', 'Default', etc. Null when the
            // user landed here without a NextAuth redirect.
            error: error ?? null,
            code: code ?? null,
            cfRay: h.get('cf-ray') ?? null,
            userAgent: h.get('user-agent')?.slice(0, 200) ?? null,
            referer: h.get('referer') ?? null,
            // 'sent-back' = still signed in, sent on without seeing anything.
            outcome: !recoverable ? 'stonewall' : signedIn ? 'sent-back' : 'recovery',
            returnTo: recoverable ? returnTo : null,
        });
    } catch {
        // Headers / logger unavailable — page still renders. Diagnostic only.
    }

    // Route legitimate OAuth failures (pre-callback, e.g. pkce/Configuration) to
    // the honest recovery page. Everything else — AccessDenied, Default, null, or
    // any code the login gate might emit — falls through to the intentional
    // "looks broken" stonewall below (safe-by-default; see RECOVERABLE_ERROR_CODES).
    // Outside any try/catch: redirect() works by throwing.
    if (recoverable && signedIn) redirect(returnTo);
    if (recoverable) {
        return <AuthErrorRecovery returnTo={returnTo} />;
    }

    return (
        <main className="min-h-screen bg-stone-50 flex items-center justify-center px-4 py-8">
            <div className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-stone-200 p-8 text-center">
                <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-stone-100 flex items-center justify-center text-stone-500">
                    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" strokeLinecap="round" />
                        <line x1="12" y1="16" x2="12.01" y2="16" strokeLinecap="round" />
                    </svg>
                </div>
                <h1 className="text-xl font-semibold text-stone-900 mb-2">
                    Ocurrió un error inesperado
                </h1>
                <p className="text-stone-600 text-sm leading-relaxed">
                    Por favor intentá nuevamente más tarde.
                </p>
                <AuthErrorReportForm />
            </div>
        </main>
    );
}
