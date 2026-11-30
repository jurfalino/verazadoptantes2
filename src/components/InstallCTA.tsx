'use client';

import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { Modal } from '@/components/ui/Modal';
import { Button, buttonClasses } from '@/components/ui/Button';
import { useShowToast } from '@/components/ui/Toast';
import { reportClientError, resolveErrorId } from '@/lib/clientErrorReporter';
import { posthogTrack } from '@/lib/zaraz';
import { interpolate } from '@/lib/interpolate';
import { FOCUSABLE } from '@/lib/dialogFocus';
import { INSTALL_DISMISSED_KEY, isAlreadyUsedPromptError, takeInstallPrompt } from '@/lib/installPrompt';
import { useInstallPrompt } from '@/hooks/useInstallPrompt';
import { inAppDisplayName } from '@/domain/inAppBrowser';
import {
    installCardEventPlatform, installCardVariant, parseDismissedAt, shouldShowInstallCard, type InstallCardDecision,
} from '@/domain/installCard';

/**
 * The home «Instalá la app» card (option C, Jon 2026-11-12): icon, title, one line, a button + «Ahora no»,
 * and a ✕. Which card, if any: domain/installCard (phones and tablets only — Jon 2026-11-14).
 *
 * - Android (a captured `beforeinstallprompt`, src/lib/installPrompt.ts — caught in <head>, so an offer made
 *   before this card mounted, even on another page, still counts): «Instalar» opens the browser's install
 *   dialog; once accepted the card is gone.
 * - Safari on iPhone / iPad: no install API — «Instalar» opens the «Agregar a inicio» steps. The line never
 *   promises WhatsApp sharing there (iOS can't receive shares).
 * - iPhone / iPad outside Safari (an app's browser, Chrome / Firefox / Edge): the steps don't exist there, so
 *   the line says to open the page in Safari and the button copies the link to paste there.
 * - «Ahora no» and ✕ hide it on this device for 30 days.
 *
 * Everything is decided after mount (standalone, platform, the stored dismissal): the server and the first
 * client render both render nothing, so no storage read can leave a stale hydration attribute behind.
 */

type CardAction = 'shown' | 'install_tap' | 'accepted' | 'prompt_dismissed' | 'dismissed' | 'ios_steps_shown' | 'copy_link';

const ICON_INLINE = 'inline-block w-[18px] h-[18px] -mt-1 mx-0.5 align-middle text-teal-700';

function PhoneDownIcon() {
    return (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="6" y="2" width="12" height="20" rx="2" />
            <path d="M12 7v7M9 11l3 3 3-3" />
        </svg>
    );
}

/** Safari's Share icon; the word «Compartir» follows it in the text, so it is decorative. */
function ShareIcon() {
    return (
        <svg className={ICON_INLINE} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7M16 6l-4-4-4 4M12 2v13" />
        </svg>
    );
}

/** Safari's «⋯» button (where recent iOS can tuck Share). */
function MoreIcon({ label }: { label: string }) {
    return (
        <svg className={ICON_INLINE} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} role="img" aria-label={label}>
            <circle cx="12" cy="12" r="10" />
            <circle cx="7.5" cy="12" r="0.75" fill="currentColor" />
            <circle cx="12" cy="12" r="0.75" fill="currentColor" />
            <circle cx="16.5" cy="12" r="0.75" fill="currentColor" />
        </svg>
    );
}

/** A step's text with its {share} / {more} placeholders drawn as icons. */
function withIcons(text: string, moreLabel: string) {
    return text.split(/(\{share\}|\{more\})/).map((part, i) =>
        part === '{share}' ? <ShareIcon key={i} /> : part === '{more}' ? <MoreIcon key={i} label={moreLabel} /> : <span key={i}>{part}</span>);
}

/**
 * «Instalar» / «Copiar enlace»: the matrix compact primary, in `--brand-dark` (#0f766e in both themes, 5.47:1
 * with white; hover teal-800, 7.58:1). The shared primary (bg-teal-600, remapped) measures 3.74:1 light /
 * 2.49:1 dark — under AA for this 13px label (see app/funcionalidades/page.tsx).
 */
const INSTALL_PRIMARY = buttonClasses({ size: 'compact' })
    .replace('bg-teal-600', 'bg-[var(--brand-dark)]')
    .replace('hover:bg-teal-700', 'hover:bg-teal-800');

export default function InstallCTA() {
    const { t } = useLanguage();
    const toast = useShowToast();
    const titleId = useId();
    const sectionRef = useRef<HTMLElement>(null);
    const { prompt: offer, installed: installedEvent } = useInstallPrompt();
    const [mounted, setMounted] = useState(false);
    const [isStandalone, setIsStandalone] = useState(false);
    const [device, setDevice] = useState({ userAgent: '', navigatorPlatform: '', maxTouchPoints: 0 });
    const [dismissedAt, setDismissedAt] = useState<number | null>(null);
    const [accepted, setAccepted] = useState(false);
    const [stepsOpen, setStepsOpen] = useState(false);
    /** The browser's install dialog is open: one tap only, and the card stays put behind it. */
    const [prompting, setPrompting] = useState(false);
    const promptingRef = useRef(false);

    useEffect(() => {
        setMounted(true);
        const standalone = window.matchMedia('(display-mode: standalone)').matches
            || (navigator as Navigator & { standalone?: boolean }).standalone === true;
        if (standalone) {
            setIsStandalone(true);
            return;
        }
        let stored: string | null = null;
        // SSR-safe storage read: blocked storage / private mode just means «never dismissed».
        try { stored = window.localStorage.getItem(INSTALL_DISMISSED_KEY); } catch { /* storage unavailable */ }
        setDismissedAt(parseDismissedAt(stored));
        setDevice({ userAgent: navigator.userAgent, navigatorPlatform: navigator.platform ?? '', maxTouchPoints: navigator.maxTouchPoints ?? 0 });
    }, []);

    const decision: InstallCardDecision = installCardVariant({ ...device, hasPrompt: !!offer || prompting });
    const { variant } = decision;
    const showCard = mounted && !accepted && !installedEvent
        && shouldShowInstallCard({ isStandalone, variant, dismissedAt, now: Date.now() });

    const track = (action: CardAction) => {
        const platform = installCardEventPlatform(decision);
        if (platform) posthogTrack('install_card_action', { action, platform });
    };

    // An impression, once per visit to the home, so taps can be read as a rate (EM review M3).
    const shownTracked = useRef(false);
    useEffect(() => {
        if (!showCard || shownTracked.current) return;
        shownTracked.current = true;
        track('shown');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showCard]);

    /** Keyboard users: the focus goes on to what follows the card, not back to the top of the page (UX M-9). */
    const focusPastCard = () => {
        const card = sectionRef.current;
        if (!card) return;
        const next = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE)).find(el =>
            !card.contains(el) && (card.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) && el.getClientRects().length > 0);
        next?.focus();
    };

    const dismiss = (e: MouseEvent<HTMLButtonElement>) => {
        // detail 0: activated from the keyboard (a tap or a click counts ≥ 1) — only then does the focus move.
        if (e.detail === 0) focusPastCard();
        const at = Date.now();
        setDismissedAt(at);
        track('dismissed');
        try {
            window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(at));
        } catch (err) {
            // The card still goes away for this visit; it just comes back on the next one.
            void reportClientError({
                message: 'install card: dismissal not saved',
                source: 'InstallCTA',
                level: 'warn',
                extra: { variant, error: err instanceof Error ? err.message : String(err) },
            });
        }
    };

    const install = async () => {
        if (variant === 'ios_steps') {
            track('install_tap');
            setStepsOpen(true);
            track('ios_steps_shown');
            return;
        }
        if (promptingRef.current) return;
        // Taken from the store: no second tap, and no other install button, can reuse it (EM review M2).
        const event = takeInstallPrompt();
        if (!event) return;
        track('install_tap');
        promptingRef.current = true;
        setPrompting(true);
        try {
            await event.prompt();
            const { outcome } = await event.userChoice;
            if (outcome === 'accepted') {
                track('accepted');
                setAccepted(true);
            } else {
                // The browser's own «Cancelar»: the card goes until the browser offers again (EM review M3).
                track('prompt_dismissed');
            }
        } catch (err) {
            if (isAlreadyUsedPromptError(err)) {
                // The offer was already shown: the browser's dialog is (or was) up — nothing to tell the user.
                void reportClientError({ message: 'install card: install offer already used', source: 'InstallCTA', level: 'warn' });
            } else {
                toast.error(t('installCard.install_failed'), undefined, resolveErrorId(err, 'InstallCTA'));
            }
        } finally {
            promptingRef.current = false;
            setPrompting(false);
        }
    };

    const copyLink = async () => {
        track('copy_link');
        try {
            await navigator.clipboard.writeText(window.location.href);
            toast.success(t('installCard.link_copied'), t('installCard.link_copied_hint'));
        } catch (err) {
            toast.error(t('installCard.copy_failed'), undefined, resolveErrorId(err, 'InstallCTA.copyLink'));
        }
    };

    const appName = inAppDisplayName(decision.inApp);
    const desc = variant === 'ios_steps' ? t('installCard.desc_ios')
        : variant === 'ios_open_safari'
            ? (appName ? interpolate(t('installCard.desc_open_safari_app'), { app: appName }) : t('installCard.desc_open_safari'))
            : t('installCard.desc_installable');
    const moreLabel = t('installCard.ios_more');

    return (
        <>
            {showCard && (
                <section ref={sectionRef} data-testid="install-card" data-variant={variant} data-device={decision.device} aria-labelledby={titleId}
                    className="relative bg-white rounded-2xl border border-stone-200 p-4 pr-12 shadow-sm">
                    <div className="flex items-start gap-4">
                        <span className="w-10 h-10 shrink-0 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
                            <PhoneDownIcon />
                        </span>
                        <div className="flex-1 min-w-0">
                            <h2 id={titleId} className="text-base font-bold text-stone-900">{t('installCard.title')}</h2>
                            <p data-testid="install-card-desc" className="mt-1 text-xs text-stone-500 leading-snug">{desc}</p>
                        </div>
                    </div>
                    {/* pl-14 = the 40px icon tile + the 16px gap: the buttons line up with the text. */}
                    <div className="mt-3 pl-14 flex flex-wrap gap-2">
                        {variant === 'ios_open_safari' ? (
                            <button type="button" data-testid="install-card-copy-link" onClick={copyLink} className={INSTALL_PRIMARY}>
                                {t('installCard.copy_link')}
                            </button>
                        ) : (
                            <button type="button" data-testid="install-card-install" onClick={install} disabled={prompting} className={INSTALL_PRIMARY}>
                                {t('installCard.install')}
                            </button>
                        )}
                        <button type="button" data-testid="install-card-not-now" onClick={dismiss} className={buttonClasses({ variant: 'secondary', size: 'compact' })}>
                            {t('installCard.not_now')}
                        </button>
                    </div>
                    <button type="button" data-testid="install-card-close" onClick={dismiss} aria-label={t('common.close')}
                        className="absolute top-1 right-1 w-11 h-11 flex items-center justify-center rounded-xl text-stone-500 hover:bg-[var(--accent-subtle-bg)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500">
                        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                            <path d="M18 6L6 18M6 6l12 12" />
                        </svg>
                    </button>
                </section>
            )}
            {stepsOpen && (
                <Modal title={t('installCard.ios_title')} onClose={() => setStepsOpen(false)} placement="sheet" testId="install-card-ios-steps">
                    <ol className="space-y-3">
                        {[
                            withIcons(t(decision.device === 'tablet' ? 'installCard.ios_step1_ipad' : 'installCard.ios_step1'), moreLabel),
                            t('installCard.ios_step2'),
                        ].map((text, i) => (
                            <li key={i} data-testid={`install-card-ios-step-${i + 1}`} className="flex items-start gap-3 text-sm leading-snug text-stone-900">
                                <span className="w-7 h-7 shrink-0 rounded-full bg-teal-50 text-teal-700 text-xs font-bold flex items-center justify-center">{i + 1}</span>
                                <span className="pt-1">{text}</span>
                            </li>
                        ))}
                    </ol>
                    <p className="text-xs text-stone-500 leading-snug">{t('installCard.ios_note')}</p>
                    <Button data-autofocus="" data-testid="install-card-ios-ok" onClick={() => setStepsOpen(false)} fullWidth>
                        {t('installCard.ios_ok')}
                    </Button>
                </Modal>
            )}
        </>
    );
}
