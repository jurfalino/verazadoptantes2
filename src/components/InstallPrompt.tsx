'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { useInstallPrompt } from '@/hooks/useInstallPrompt';
import { reportClientError } from '@/lib/clientErrorReporter';
import { INSTALL_DISMISSED_KEY, isAlreadyUsedPromptError, takeInstallPrompt } from '@/lib/installPrompt';
import { isInstallSnoozed, parseDismissedAt } from '@/domain/installCard';

/**
 * The floating install bar (ENABLE_PWA_INSTALL_PROMPT, admin toggle, default off). It shares the one install
 * offer with the home card (src/lib/installPrompt.ts — whichever is used first takes it, so the other just
 * goes) and the card's dismissal (one key, 30 days). Never on the home, where the card is (UX review M-1).
 */
export default function InstallPrompt() {
    const { t } = useLanguage();
    const pathname = usePathname();
    const { prompt: installPrompt, installed } = useInstallPrompt();
    const [snoozed, setSnoozed] = useState(true);
    const [isStandalone, setIsStandalone] = useState(false);
    // ENABLE_PWA_INSTALL_PROMPT (admin-togglable, default off). Unknown until
    // /api/config answers, and treated as off if it can't be read.
    const [flagOn, setFlagOn] = useState(false);

    useEffect(() => {
        fetch('/api/config')
            .then(res => res.json())
            .then((data) => {
                const cfg = data as { config?: Record<string, string> };
                setFlagOn(cfg.config?.ENABLE_PWA_INSTALL_PROMPT === 'true');
            })
            .catch((e) => {
                console.warn('InstallPrompt: /api/config read failed, install bar stays hidden', e instanceof Error ? e.message : String(e));
            });
    }, []);

    useEffect(() => {
        if (window.matchMedia('(display-mode: standalone)').matches) {
            setIsStandalone(true);
            return;
        }
        let stored: string | null = null;
        // SSR-safe storage read: blocked storage just means «never dismissed».
        try { stored = window.localStorage.getItem(INSTALL_DISMISSED_KEY); } catch { /* storage unavailable */ }
        setSnoozed(isInstallSnoozed(parseDismissedAt(stored), Date.now()));
    }, []);

    const handleInstall = async () => {
        const offer = takeInstallPrompt();
        if (!offer) return;
        try {
            await offer.prompt();
            await offer.userChoice;
        } catch (e) {
            // The bar has no toast of its own; the offer is gone either way, and so is the bar.
            void reportClientError({
                message: isAlreadyUsedPromptError(e) ? 'install bar: install offer already used' : 'install bar: prompt failed',
                source: 'InstallPrompt',
                level: 'warn',
                extra: { error: e instanceof Error ? e.message : String(e) },
            });
        }
    };

    const handleDismiss = () => {
        setSnoozed(true);
        try {
            window.localStorage.setItem(INSTALL_DISMISSED_KEY, Date.now().toString());
        } catch (e) {
            void reportClientError({ message: 'install bar: dismissal not saved', source: 'InstallPrompt', level: 'warn', extra: { error: e instanceof Error ? e.message : String(e) } });
        }
    };

    const isVisible = !!installPrompt && !snoozed && pathname !== '/';
    const isInstalled = installed || isStandalone;

    if (!flagOn || !isVisible || isInstalled) return null;

    return (
        <div className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-md animate-slide-up">
            <div className="rounded-2xl p-4 flex items-center gap-3 elevation-overlay" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-default)' }}>
                <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0" style={{ background: 'var(--surface-elevated)' }}>
                    🐾
                </div>
                <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
                        {t('pwa.installTitle') || 'Install BuenAdoptante'}
                    </p>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {t('pwa.installMessage') || 'Quick access from your home screen'}
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        onClick={handleDismiss}
                        className="text-xs px-2 py-1 transition-colors"
                        style={{ color: 'var(--text-faint)' }}
                    >
                        {t('pwa.dismiss') || 'Later'}
                    </button>
                    <button
                        onClick={handleInstall}
                        className="font-semibold text-xs px-3 py-1.5 rounded-lg transition-colors"
                        style={{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
                    >
                        {t('pwa.installButton') || 'Install'}
                    </button>
                </div>
            </div>
        </div>
    );
}
