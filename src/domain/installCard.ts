/**
 * The home «Instalá la app» card (option C, Jon 2026-11-12): which card, if any, this browser gets.
 *
 * Only phones and tablets (Jon 2026-11-14, decision A — no card on computers):
 * - `android`: Android with a captured `beforeinstallprompt` — «Instalar» opens the browser's install dialog.
 * - `ios_steps`: Safari on iPhone / iPad — no install API; «Instalar» opens the «Agregar a inicio» steps.
 * - `ios_open_safari` (Jon 2026-11-14): iPhone / iPad outside Safari — an app's in-app browser (Instagram,
 *   Facebook, TikTok…) or Chrome / Firefox / Edge on iOS. The Safari steps can't be followed there, so the
 *   card says to open the page in Safari, and its button copies the link.
 * - `none`: computers (even when Chrome / Edge offer an install), Android without an install prompt.
 *
 * «Ahora no» and ✕ hide it on this device for 30 days.
 */
import { detectBrowserEnv, type InAppApp } from '@/domain/inAppBrowser';

export type InstallCardVariant = 'android' | 'ios_steps' | 'ios_open_safari' | 'none';
export type InstallDevice = 'phone' | 'tablet';

export interface InstallCardDecision {
    variant: InstallCardVariant;
    /** iPad vs iPhone (Safari's Share button sits elsewhere); Android is always `phone` here. */
    device: InstallDevice;
    /** The app whose in-app browser this is (iOS), for «Desde Instagram…»; null otherwise. */
    inApp: InAppApp | null;
}

/** iOS browsers that are not Safari: Chrome, Firefox, Edge, Opera, the Google app, DuckDuckGo, Yandex. */
const IOS_OTHER_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|YaBrowser/;

export function installCardVariant({ userAgent, navigatorPlatform, maxTouchPoints, hasPrompt }: {
    userAgent: string;
    /** `navigator.platform` — iPadOS asks for desktop sites with a Mac user agent; this tells it apart. */
    navigatorPlatform: string;
    maxTouchPoints: number;
    /** The browser handed over a `beforeinstallprompt`. */
    hasPrompt: boolean;
}): InstallCardDecision {
    const env = detectBrowserEnv(userAgent);
    // iPadOS «desktop website» mode: a Mac user agent, but a touch screen no Mac has.
    const iPadAsMac = navigatorPlatform === 'MacIntel' && maxTouchPoints > 1;
    if (env.os === 'ios' || iPadAsMac) {
        const device: InstallDevice = iPadAsMac || /iPad/.test(userAgent) ? 'tablet' : 'phone';
        // Safari: its own `Version/… Safari/` tokens, and no in-app or other-browser marker.
        const safari = env.inApp === null && /Version\/\d/.test(userAgent) && /Safari\//.test(userAgent)
            && !IOS_OTHER_BROWSER.test(userAgent);
        return { variant: safari ? 'ios_steps' : 'ios_open_safari', device, inApp: env.inApp };
    }
    if (env.os === 'android' && hasPrompt) return { variant: 'android', device: 'phone', inApp: null };
    return { variant: 'none', device: 'phone', inApp: null };
}

/** How long «Ahora no» / ✕ hide the card. */
export const INSTALL_CARD_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

export function shouldShowInstallCard({ isStandalone, variant, dismissedAt, now }: {
    isStandalone: boolean;
    variant: InstallCardVariant;
    /** When «Ahora no» / ✕ was last tapped on this device (ms), or null. */
    dismissedAt: number | null;
    now: number;
}): boolean {
    if (isStandalone || variant === 'none') return false;
    return !isInstallSnoozed(dismissedAt, now);
}

/**
 * Within 30 days of «Ahora no» / ✕ — the card's, and the floating install bar's too (one dismissal for both).
 * A stamp in the future (the device clock moved back) must not hide it for good.
 */
export function isInstallSnoozed(dismissedAt: number | null, now: number): boolean {
    if (dismissedAt === null) return false;
    const elapsed = now - dismissedAt;
    return elapsed >= 0 && elapsed < INSTALL_CARD_SNOOZE_MS;
}

/** The stored dismissal: a positive whole number of ms, anything else is «never dismissed». */
export function parseDismissedAt(raw: string | null): number | null {
    if (!raw || !/^\d+$/.test(raw)) return null;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export type InstallEventPlatform = 'android' | 'ios' | 'ios_inapp' | 'ios_other_browser';

/** The `platform` property of `install_card_action` (no event where there is no card). */
export function installCardEventPlatform({ variant, inApp }: Pick<InstallCardDecision, 'variant' | 'inApp'>): InstallEventPlatform | null {
    switch (variant) {
        case 'android': return 'android';
        case 'ios_steps': return 'ios';
        case 'ios_open_safari': return inApp ? 'ios_inapp' : 'ios_other_browser';
        default: return null;
    }
}
