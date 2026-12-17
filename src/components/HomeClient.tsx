'use client';

import SearchSection from '@/components/SearchSection';
import QuickAccessStrip from '@/components/QuickAccessStrip';
import { useLanguage } from '@/context/LanguageContext';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useAuthContext } from '@/context/AuthContext';
import HomeModules, { GuestFirstSteps } from '@/components/home/HomeModules';
import HomeShareFormRow from '@/components/home/HomeShareFormRow';
import PendingSearchesDeck from '@/components/PendingSearchesDeck';
import ContactPickerLauncher, { useContactPickerSupported } from '@/components/ContactPickerLauncher';
import GoogleContactsPickerLauncher from '@/components/GoogleContactsPickerLauncher';
import { Suspense, useEffect } from 'react';
import InstallCTA from '@/components/InstallCTA';
import SocialProofBanner from '@/components/SocialProofBanner';
import MilestoneBadge from '@/components/MilestoneBadge';
import ReferralBanner from '@/components/ReferralBanner';
import FirstVisitIntro from '@/components/FirstVisitIntro';
import { useShowToast } from '@/components/ui/Toast';
import { WalkthroughProvider } from '@/components/walkthrough/WalkthroughProvider';

/**
 * Client-side homepage logic. The outer `src/app/page.tsx` is now a server
 * component that fetches the public config server-side and passes it in as
 * `initialConfig` — so by the time HTML reaches the browser, the
 * flag-gated UI (Import card, MilestoneBadge, SocialProofBanner) is already
 * in its final shape. Previously this component owned a useEffect that
 * fetched `/api/config` after hydration, which delayed LCP by ~2s on
 * cold-start workers + slow networks (v2.14.9-13 fix).
 *
 * The remaining client work here is: auth-redirect handling (callbackUrl
 * URL param), wizard-card navigation, and toast notifications — all of
 * which legitimately need to run client-side.
 */
export default function HomeClient({ initialConfig, userEmail }: { initialConfig: Record<string, string>; userEmail: string | null }) {
    const { t, locale } = useLanguage();
    const router = useRouter();
    const { data: session } = useSession();
    const { openLogin } = useAuthContext();
    const toast = useShowToast();

    // Config is fully populated on first render — no more `useState({})` +
    // `useEffect(fetch)` pattern. Derived flags read directly off the prop.
    const appConfig = initialConfig;
    const contentImportEnabled = appConfig.ENABLE_CONTENT_IMPORT === 'true';
    const contactImportEnabled = appConfig.ENABLE_CONTACT_IMPORT === 'true';
    const googleContactsImportEnabled = appConfig.ENABLE_GOOGLE_CONTACTS_IMPORT === 'true';
    const contactPickerSupported = useContactPickerSupported();
    // True when ANY import path is on — drives whether the parent "Importar
    // perfil" card renders at all and whether the 3-card grid stays 3-col.
    /**
     * The phone-contacts entry point is offered only where the OS contacts sheet
     * actually opens, which is Chromium on Android. Gating here rather than
     * inside the launcher keeps the separator pills in step: a launcher that
     * returned null on its own would leave a dangling "·" behind it.
     */
    const contactImportAvailable = contactImportEnabled && contactPickerSupported;
    const anyImportEnabled = contentImportEnabled || contactImportAvailable || googleContactsImportEnabled;

    // Auto-open LoginModal when redirected (session expired or auth required)
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const callbackUrl = params.get('callbackUrl');
        const authRequired = params.get('authRequired');
        // authRequired means the middleware refused the session — including one
        // with a stale REQUIRED_SESSION_VERSION, which still carries a user. Open the
        // sign-in prompt then too, or a shared post lands on a bare home page.
        if (callbackUrl && (!session?.user || authRequired)) {
            try {
                const url = new URL(callbackUrl, window.location.origin);
                const fullPath = url.pathname === '/' && url.search === ''
                    ? '/'
                    : url.pathname + url.search;
                openLogin(fullPath);
            } catch {
                openLogin(callbackUrl);
            }
            if (authRequired) {
                toast.info(
                    t('auth.auth_required_title'),
                    t('auth.auth_required_desc')
                );
            } else {
                toast.info(
                    t('auth.session_expired_title'),
                    t('auth.session_expired_desc')
                );
            }
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete('callbackUrl');
            cleanUrl.searchParams.delete('error');
            cleanUrl.searchParams.delete('authRequired');
            window.history.replaceState({}, '', cleanUrl.toString());
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleAuthNavigation = (url: string) => {
        if (!session?.user) {
            openLogin(url);
            return;
        }
        try {
            router.push(url);
            setTimeout(() => {
                if (window.location.pathname === '/') {
                    window.location.href = url;
                }
            }, 500);
        } catch (e) {
            window.location.href = url;
        }
    };

    return (
        <WalkthroughProvider flagEnabled={appConfig.ENABLE_GUIDED_WALKTHROUGH === 'true'} userEmail={userEmail}>
        <main className="min-h-screen bg-stone-50 py-6 px-4 relative">
            <div className="max-w-3xl mx-auto space-y-6">
                <h1 className="sr-only">{t('home.h1')}</h1>
                {/* «¿Primera vez en BuenAdoptante?» (option B, Jon 2026-12-17): signed out only; it decides the rest itself. */}
                {!userEmail && !session?.user && <Suspense fallback={null}><FirstVisitIntro /></Suspense>}
                {/* "Quedó pendiente": the searches that never became a record.
                    Signed-in only — it is that rescuer's own search history. */}
                {session?.user && appConfig.ENABLE_PENDING_SEARCHES === 'true' && <PendingSearchesDeck />}

                <div id="search-section">
                    <SearchSection locale={locale} showCardMetadata={appConfig.ENABLE_SEARCH_CARD_METADATA !== 'false'} />
                </div>

                {/* «Compartir formulario» right under the search (Jon 2026-11-13, option B), signed in only. */}
                {session?.user?.id && <HomeShareFormRow userId={session.user.id} />}

                {/* Social proof + milestone — below search for mobile-first.
                    MilestoneBadge gated by ENABLE_MILESTONE_BADGE (admin-toggleable, default ON). */}
                <SocialProofBanner config={appConfig} />
                {session?.user && appConfig.ENABLE_MILESTONE_BADGE !== 'false' && <MilestoneBadge />}

                {/* Action cards. Two modes:
                    – Default: 3-card peer-equal grid (or 2-col when no import path
                      is enabled). Order: Adoption · Report · Import-perfil.
                      The Import card hosts two sub-buttons ("Desde un post" +
                      "Desde contactos") so the 3-col grid stays intact and the
                      two import modalities sit under one mental model.
                    – ENABLE_CLEAN_HOMEPAGE: the two activity cards are hidden;
                      the surviving import affordance demotes to paired link-pills
                      below the search so search remains visually primary
                      (v2.16.0-16, two-pill variant in v2.16.0-33).
                    – Flag off + signed in: the homepage modules (Mis adoptantes,
                      Mis animales, Posts de redes) replace the cards
                      (.agents/plans/2026-11-04-home-modules.md); signed out: the
                      «Para empezar» card (Jon 2026-11-11). */}
                {/* userEmail comes from the server render, so a signed-in visit never flashes the guest cards while the session loads. */}
                {appConfig.ENABLE_CLEAN_HOMEPAGE !== 'true' && (userEmail || session?.user) ? (
                    <HomeModules contactImportAvailable={contactImportAvailable} googleContactsImportEnabled={googleContactsImportEnabled} />
                ) : appConfig.ENABLE_CLEAN_HOMEPAGE === 'true' ? (
                    anyImportEnabled && (
                        <div id="action-cards" className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-2">
                            {contentImportEnabled && (
                                <button
                                    type="button"
                                    data-testid="import-content-btn"
                                    onClick={() => handleAuthNavigation('/import')}
                                    className="inline-flex items-center gap-2 text-sm text-stone-600 hover:text-teal-800 hover:underline underline-offset-4 decoration-teal-400 transition-colors px-3 py-1.5 rounded-full"
                                >
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                                    </svg>
                                    <span>{t('home.action_import_post_secondary') || t('home.action_import_secondary') || t('home.action_import_title')}</span>
                                    <span aria-hidden="true">→</span>
                                </button>
                            )}
                            {/* Divider — render between any two adjacent enabled pills. */}
                            {contentImportEnabled && (contactImportAvailable || googleContactsImportEnabled) && (
                                <span aria-hidden="true" className="text-stone-300 hidden sm:inline">·</span>
                            )}
                            {contactImportAvailable && (
                                <ContactPickerLauncher
                                    testId="import-contacts-btn"
                                    onPicked={() => handleAuthNavigation('/import?contact_import=1')}
                                    className="inline-flex items-center gap-2 text-sm text-stone-600 hover:text-teal-800 hover:underline underline-offset-4 decoration-teal-400 transition-colors px-3 py-1.5 rounded-full"
                                >
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                    </svg>
                                    <span>{t('home.action_import_contacts_secondary')}</span>
                                    <span aria-hidden="true">→</span>
                                </ContactPickerLauncher>
                            )}
                            {contactImportAvailable && googleContactsImportEnabled && (
                                <span aria-hidden="true" className="text-stone-300 hidden sm:inline">·</span>
                            )}
                            {googleContactsImportEnabled && (
                                <GoogleContactsPickerLauncher
                                    testId="import-google-contacts-btn"
                                    onPicked={() => handleAuthNavigation('/import?contact_import=1')}
                                    className="inline-flex items-center gap-2 text-sm text-stone-600 hover:text-teal-800 hover:underline underline-offset-4 decoration-teal-400 transition-colors px-3 py-1.5 rounded-full"
                                >
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5zm9 4a3 3 0 100 6 3 3 0 000-6zm-4.5 9.5h9a4.5 4.5 0 00-9 0z" />
                                    </svg>
                                    <span>{t('home.action_import_google_contacts_secondary')}</span>
                                    <span aria-hidden="true">→</span>
                                </GoogleContactsPickerLauncher>
                            )}
                        </div>
                    )
                ) : (
                    /* Signed out (Jon 2026-11-11): the same «Para empezar» card a
                       brand-new rescuer sees — every step asks to sign in first and
                       continues there afterwards. Replaces the old action cards. */
                    <div id="guest-first-steps" className="mt-6">
                        <GuestFirstSteps
                            animals={appConfig.ENABLE_ANIMALS_FOR_ADOPTION === 'true'}
                            posts={contentImportEnabled}
                            onStep={handleAuthNavigation}
                            t={t}
                        />
                    </div>
                )}

                {/* Quick Access Dashboard Strip — moved below cards (v2.14.8-5).
                    Cards = create intent (primary); pills = navigate-to-existing-data
                    (secondary). Gated by ENABLE_QUICK_ACCESS_STRIP (default ON, admin
                    toggle); when OFF, the same counters are still surfaced inside
                    UserMenu so the data path doesn't disappear. */}
                {appConfig.ENABLE_QUICK_ACCESS_STRIP !== 'false' && <QuickAccessStrip />}

                {/* «Instalá la app» (option C, Jon 2026-11-12) — signed in or out; hides itself
                    in the installed app, where nothing can be installed, and for 30 days after «Ahora no». */}
                <InstallCTA />

                {/* Referral banner — logged-in users only */}
                <ReferralBanner />
            </div>
        </main>
        </WalkthroughProvider>
    );
}
