'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { startGoogleSignIn } from '@/lib/googleSignIn';
import { resolveErrorId, reportClientError } from '@/lib/clientErrorReporter';
import { handledAsStale } from '@/lib/errorMessage';
import { useLanguage } from '@/context/LanguageContext';
import EmailOtpForm from '@/components/EmailOtpForm';

/**
 * Recovery UI for LEGITIMATE auth failures (as opposed to the adopter-login
 * gate's deliberate stonewall). Shown by /auth-error only for the pre-callback
 * OAuth error codes that a real user can hit — `Configuration` (Auth.js v5's
 * mapping for the `InvalidCheck` / pkce-code-verifier failure), `Verification`,
 * `OAuthCallbackError`, `OAuthSignin`, `OAuthCallback`. None of these can be
 * produced by the login gate, which runs AFTER OAuth succeeds — so routing them
 * here never exposes a blocked adopter (see auth-error/page.tsx).
 *
 * Unlike the deceptive page, this one is honest and gives a working way back in:
 * most of these failures are a stale / dropped OAuth cookie and clear on a fresh
 * sign-in. We deliberately do NOT auto-retry — some mobile cookie failures are
 * systematic and would just loop; one explicit click is the robust behaviour.
 */
export default function AuthErrorRecovery({ returnTo = '/' }: { returnTo?: string }) {
    const [loading, setLoading] = useState(false);
    const [errorId, setErrorId] = useState<string | null>(null);
    // Google just failed (often a dropped cookie on Android, or an in-app
    // browser), so offer the way in that doesn't depend on it.
    const [emailOtpEnabled, setEmailOtpEnabled] = useState(false);
    const { t } = useLanguage();

    useEffect(() => {
        fetch('/api/config')
            .then(res => res.json())
            .then((data) => {
                const cfg = data as { config?: Record<string, string> };
                setEmailOtpEnabled(cfg.config?.ENABLE_EMAIL_OTP === 'true');
            })
            .catch((e) => {
                reportClientError({
                    level: 'warn',
                    message: `auth-error config fetch failed: ${e instanceof Error ? e.message : String(e)}`,
                    source: 'AuthErrorRecovery.config',
                });
            });
    }, []);

    const retry = async () => {
        setLoading(true);
        setErrorId(null);
        try {
            // In an Android in-app browser this reopens the page in Chrome
            // first; if that fails the copy below already says what to do.
            // Back to where they were going (a same-site path, checked by the page).
            const outcome = await startGoogleSignIn(returnTo, 'AuthErrorRecovery');
            if (outcome !== 'redirecting') setLoading(false);
        } catch (e) {
            if (!handledAsStale(e)) setErrorId(resolveErrorId(e, 'AuthErrorRecovery'));
            setLoading(false);
        }
    };

    return (
        <main className="min-h-screen bg-stone-50 flex items-center justify-center px-4 py-8">
            <div className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-stone-200 p-8 text-center">
                <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-teal-50 flex items-center justify-center text-teal-700">
                    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                        <path d="M21 12a9 9 0 1 1-3-6.7" strokeLinecap="round" />
                        <path d="M21 4v5h-5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                </div>
                <h1 className="text-xl font-semibold text-stone-900 mb-2">
                    No pudimos iniciar tu sesión
                </h1>
                <p className="text-stone-600 text-sm leading-relaxed mb-6">
                    Puede que el enlace de acceso haya expirado. Volvé a intentarlo —
                    normalmente se resuelve al reintentar. Si sigue fallando, probá desde
                    tu navegador principal (no dentro de otra app) o borrá las cookies del sitio.
                </p>
                <button
                    onClick={retry}
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 disabled:opacity-60 transition-colors"
                >
                    {loading ? 'Redirigiendo…' : 'Iniciar sesión con Google'}
                </button>
                {errorId && (
                    <p className="mt-2 text-xs text-rose-600" role="alert">
                        No pudimos abrir Google. Probá de nuevo. (Código: {errorId})
                    </p>
                )}
                {emailOtpEnabled && (
                    <div className="mt-6 text-left" data-testid="auth-error-email-otp">
                        <div className="flex items-center gap-3 mb-3">
                            <div className="flex-1 h-px bg-stone-200" />
                            <span className="text-xs font-medium text-teal-700">{t('login.email_label')}</span>
                            <div className="flex-1 h-px bg-stone-200" />
                        </div>
                        <EmailOtpForm redirectPath={returnTo} />
                    </div>
                )}
                <Link href="/" className="block mt-3 text-sm text-stone-500 hover:text-stone-700">
                    Volver al inicio
                </Link>
            </div>
        </main>
    );
}
