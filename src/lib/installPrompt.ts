/**
 * The browser's install offer (`beforeinstallprompt`), caught as early as possible and kept for whoever
 * shows an install button (the home card InstallCTA; the floating InstallPrompt bar behind
 * ENABLE_PWA_INSTALL_PROMPT).
 *
 * Chrome fires the event once per page load, often before React has hydrated — and on whatever page the
 * visitor landed on, not necessarily the home (EM review I2: the card's own listener, attached after
 * hydration, missed it). So the root layout carries `INSTALL_PROMPT_CAPTURE_SCRIPT` in <head>: it takes the
 * event (preventDefault: no browser mini-infobar of its own, as the floating bar already did on every page),
 * keeps it on `window`, and announces it. Components read it with `useInstallPrompt`.
 *
 * An offer can be used once: `takeInstallPrompt` hands it to exactly one caller and empties the store, so
 * two buttons can never `prompt()` the same event (EM M2).
 */

export interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
    interface Window {
        /** The pending install offer; null once used or installed; undefined = the capture never ran. */
        __baInstallPrompt?: BeforeInstallPromptEvent | null;
        /** `appinstalled` fired in this page load. */
        __baInstalled?: boolean;
    }
}

/**
 * When «Ahora no» / ✕ was last tapped on this device (ms since epoch) — ONE dismissal for every install
 * button (the home card and the floating bar), with the card's 30-day rule (domain/installCard).
 */
export const INSTALL_DISMISSED_KEY = 'install-card-dismissed-at';

/** Fired on `window` whenever the stored offer changes (caught, used, or the app got installed). */
export const INSTALL_PROMPT_CHANGED = 'ba:installprompt';

/** The capture itself — inline in <head> (built from constants only), and the fallback below. */
export const INSTALL_PROMPT_CAPTURE_SCRIPT =
    `(function(w){if(w.__baInstallPrompt!==undefined)return;w.__baInstallPrompt=null;` +
    `function n(){w.dispatchEvent(new Event(${JSON.stringify(INSTALL_PROMPT_CHANGED)}))}` +
    `w.addEventListener('beforeinstallprompt',function(e){e.preventDefault();w.__baInstallPrompt=e;n()});` +
    `w.addEventListener('appinstalled',function(){w.__baInstallPrompt=null;w.__baInstalled=true;n()})})(window);`;

/** Should the inline script be missing (an old cached page), start catching from here on — the same steps. */
function ensureCapture(): void {
    const w = window;
    if (w.__baInstallPrompt !== undefined) return;
    w.__baInstallPrompt = null;
    const changed = () => w.dispatchEvent(new Event(INSTALL_PROMPT_CHANGED));
    w.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); w.__baInstallPrompt = e as BeforeInstallPromptEvent; changed(); });
    w.addEventListener('appinstalled', () => { w.__baInstallPrompt = null; w.__baInstalled = true; changed(); });
}

export function subscribeInstallPrompt(onChange: () => void): () => void {
    ensureCapture();
    window.addEventListener(INSTALL_PROMPT_CHANGED, onChange);
    return () => window.removeEventListener(INSTALL_PROMPT_CHANGED, onChange);
}

export function peekInstallPrompt(): BeforeInstallPromptEvent | null {
    return typeof window === 'undefined' ? null : window.__baInstallPrompt ?? null;
}

export function appInstalledThisVisit(): boolean {
    return typeof window !== 'undefined' && window.__baInstalled === true;
}

/** The offer, for one caller only: the store is emptied (and everyone told) before it is returned. */
export function takeInstallPrompt(): BeforeInstallPromptEvent | null {
    const e = peekInstallPrompt();
    if (!e) return null;
    window.__baInstallPrompt = null;
    window.dispatchEvent(new Event(INSTALL_PROMPT_CHANGED));
    return e;
}

/** Calling `prompt()` on an offer that was already used throws this; nothing to tell the user then. */
export function isAlreadyUsedPromptError(e: unknown): boolean {
    return typeof DOMException !== 'undefined' && e instanceof DOMException && e.name === 'InvalidStateError';
}
