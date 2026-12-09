import { auth } from "@/auth";
import { logger } from "@/lib/logger";
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { LanguageProvider } from "@/context/LanguageContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { TimezoneProvider } from "@/context/TimezoneContext";
import { resolveViewerTimezone } from "@/lib/viewerTimezone";
import { NavBar } from "@/components/NavBar";
import { EditActionsProvider } from "@/context/EditActionsContext";
import { SessionProvider } from 'next-auth/react';
import { AuthProvider } from '@/context/AuthContext';
import LoginModal from '@/components/LoginModal';
import LoginHandoffReceiver from '@/components/LoginHandoffReceiver';
import { ToastProvider } from '@/components/ui/Toast';
import ClientErrorReporter from '@/components/ClientErrorReporter';
import StaleDeployWatcher from '@/components/StaleDeployWatcher';
import InstallPrompt from '@/components/InstallPrompt';
import { INSTALL_PROMPT_CAPTURE_SCRIPT } from '@/lib/installPrompt';
import SplashScreen from '@/components/SplashScreen';
import AppleSplashLinks from '@/components/AppleSplashLinks';
import Footer from '@/components/Footer';
import { CountryConfirmBanner } from '@/components/CountryConfirmBanner';
import ZarazIdentify from '@/components/ZarazIdentify';
import ClarityScript from '@/components/ClarityScript';
import PostHogProvider from '@/components/PostHogProvider';
import NotificationEmailLanding from '@/components/NotificationEmailLanding';
import { WebApplicationJsonLd, OrganizationJsonLd } from '@/components/JsonLd';
import ChatWidget from '@/components/ChatWidget';
import { ViewAsBanner } from '@/components/ViewAsBanner';
import { isViewingAs } from '@/lib/viewAsClient';
import { getFeatureFlag } from '@/config/features';

export const runtime = "edge";
export const dynamic = 'force-dynamic';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  metadataBase: new URL('https://buenadoptante.org'),
  title: {
    default: 'BuenAdoptante — Registro de Adopciones',
    template: '%s | BuenAdoptante',
  },
  description:
    'Buscá, verificá y reportá adoptantes para asegurar que cada mascota llegue al hogar que merece. Plataforma colaborativa de la comunidad rescatista.',
  keywords: [
    'adopción responsable',
    'verificar adoptantes',
    'bienestar animal',
    'rescate animal',
    'adoptar mascotas',
    'pet adoption vetting',
    'animal rescue community',
    'BuenAdoptante',
  ],
  authors: [{ name: 'BuenAdoptante', url: 'https://buenadoptante.org' }],
  creator: 'BuenAdoptante',
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    alternateLocale: 'en_US',
    url: 'https://buenadoptante.org',
    siteName: 'BuenAdoptante',
    title: 'BuenAdoptante — Registro de Adopciones',
    description:
      'Buscá, verificá y reportá adoptantes para asegurar que cada mascota llegue al hogar que merece.',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'BuenAdoptante — Registro de Adopciones Responsables',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BuenAdoptante — Registro de Adopciones',
    description:
      'Buscá, verificá y reportá adoptantes para asegurar que cada mascota llegue al hogar que merece.',
    images: ['/og-image.png'],
  },
  alternates: {
    canonical: 'https://buenadoptante.org',
  },
  category: 'lifestyle',
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let session: any = null;

  try {
    session = await auth();
  } catch (e) {
    logger.warn('Layout auth check failed', { error: e instanceof Error ? e.message : String(e) });
  }

  // The zone every date on the page is formatted in — resolved here, once, so
  // the SSR pass and the hydration pass format from the same value. Reading the
  // browser's own zone on the client instead is what produced React #418
  // (errorId 43d67f9e). Anonymous visitors cost no query; the helper never
  // throws and falls back to DEFAULT_TIMEZONE.
  const viewerTimezone = await resolveViewerTimezone(session?.user?.email);

  // Feature flag for the floating support chat. Reads DB → env → default.
  // Falls open to false if the flag lookup fails so the widget can't
  // accidentally appear on misconfigured deployments.
  let chatEnabled = false;
  try {
    chatEnabled = await getFeatureFlag('ENABLE_CHAT_WIDGET');
  } catch (e) {
    logger.warn('Layout chat-flag lookup failed', { error: e instanceof Error ? e.message : String(e) });
  }

  // PostHog session replay + analytics. Same DB → env → default resolution as
  // the chat flag. Falls closed to false: telemetry off is the correct
  // degraded state, and a D1 hiccup must not take down every page render.
  let posthogEnabled = false;
  try {
    posthogEnabled = await getFeatureFlag('ENABLE_POSTHOG');
  } catch (e) {
    logger.warn('Layout posthog-flag lookup failed', { error: e instanceof Error ? e.message : String(e) });
  }


  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Early theme injection to prevent FOUC and ensure theme loads before React */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var theme = localStorage.getItem('theme');
                  if (theme === 'apple') { theme = 'light'; localStorage.setItem('theme', 'light'); }
                  if (theme && ['light', 'dark'].includes(theme)) {
                    document.documentElement.setAttribute('data-theme', theme);
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
        {/* The browser's install offer fires once per page load, often before React hydrates — catch it here
            and keep it for the home card / install bar (src/lib/installPrompt.ts; EM review I2). */}
        <script dangerouslySetInnerHTML={{ __html: INSTALL_PROMPT_CAPTURE_SCRIPT }} />
        {/* PWA */}
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <meta name="theme-color" content="#292524" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        {/* iOS PWA launch images (brand-teal + white logo) */}
        <AppleSplashLinks />
        {/* Structured Data — JSON-LD for SEO and AI citability */}
        <WebApplicationJsonLd />
        <OrganizationJsonLd />
      </head>
      <body className={inter.className}>
        {/* Brand first-paint splash — covers the pre-hydration flash in a browser
            tab, matches the iOS launch image, fades out on hydration. */}
        <SplashScreen />
        <SessionProvider session={session ?? undefined} refetchOnWindowFocus={true} refetchInterval={5 * 60}>
          <ZarazIdentify />
          <ClarityScript />
          <PostHogProvider
            enabled={posthogEnabled}
            projectKey={process.env.POSTHOG_PROJECT_KEY ?? null}
          />
          <NotificationEmailLanding />
          <LanguageProvider>
            <TimezoneProvider timezone={viewerTimezone}>
            <ThemeProvider>
              <ToastProvider>
                <ClientErrorReporter />
                <StaleDeployWatcher />
                <AuthProvider>
                  <EditActionsProvider>
                  <div className="min-h-screen flex flex-col bg-stone-50">
                    <nav className="bg-white/80 border-b border-stone-200 sticky top-0 z-50 backdrop-blur-md">
                      <NavBar user={session?.user} isAdmin={(session?.user as { isAdmin?: boolean } | undefined)?.isAdmin} />
                      <ViewAsBanner />
                    </nav>
                    {/* The viewed user's own country prompt would block the page and can't be saved. */}
                    {!isViewingAs(session) && (
                      <CountryConfirmBanner key={session?.user?.email || 'anon'} userEmail={session?.user?.email || null} />
                    )}
                    <LoginModal />
                    <LoginHandoffReceiver />
                    <InstallPrompt />
                    {children}
                    <Footer />
                  </div>
                  {chatEnabled && <ChatWidget />}
                  </EditActionsProvider>
                </AuthProvider>
              </ToastProvider>
            </ThemeProvider>
            </TimezoneProvider>
          </LanguageProvider>
        </SessionProvider>
        {/* Service Worker Registration.
            The .catch is load-bearing: register() can reject for reasons we
            don't control (browser denies, extension-shimmed wrapper, PWA
            permission gate, transient install race). Without it, the
            rejection becomes an unhandled-rejection caught by
            ClientErrorReporter and surfaces as a generic "Algo salió mal"
            toast to the user (v2.16.0-35) — SW is an offline-cache nicety
            and should never user-visibly fail. Console.warn keeps the
            signal for debugging without polluting the UX.

            Not in `next dev`: dev chunk URLs are not content-hashed, so the
            worker's cache-first static route kept serving the first build of a
            page forever, and a refresh couldn't get past it. There, remove any
            worker a dev browser already has, clear its caches, and reload once
            if it was controlling this page. Pages are network-first, so this
            script always arrives fresh even when the chunks don't. */}
        <script
          dangerouslySetInnerHTML={{
            __html: process.env.NODE_ENV === 'development' ? `
              if ('serviceWorker' in navigator) {
                var hadWorker = !!navigator.serviceWorker.controller;
                navigator.serviceWorker.getRegistrations().then(function(regs) {
                  return Promise.all(regs.map(function(r) { return r.unregister(); }));
                }).then(function() {
                  return window.caches ? caches.keys().then(function(keys) {
                    return Promise.all(keys.map(function(k) { return caches.delete(k); }));
                  }) : null;
                }).then(function() {
                  if (hadWorker) location.reload();
                }).catch(function(err) {
                  console.warn('[sw] dev cleanup failed:', err);
                });
              }
            ` : `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').catch(function(err) {
                    console.warn('[sw] registration failed:', err);
                  });
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
