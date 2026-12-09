import { describe, it, expect } from 'vitest';
import {
    INSTALL_CARD_SNOOZE_MS, installCardEventPlatform, installCardVariant, isInstallSnoozed, parseDismissedAt,
    shouldShowInstallCard,
} from './installCard';

const NOW = Date.UTC(2026, 10, 12, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

// Real user agents.
const UA = {
    iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    ipadSafari: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    // iPadOS «desktop website» (the default on iPad): a Mac Safari user agent.
    ipadAsMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 326.0.3.30.91 (iPhone14,5; iOS 17_4; es_AR; es; scale=3.00; 1170x2532; 584311426)',
    iphoneFacebook: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219 [FBAN/FBIOS;FBAV/456.0.0.38.109;FBBV/583948592;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.4;FBSS/3;FBID/phone;FBLC/es_LA;FBOP/5]',
    iphoneTiktok: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_33.8.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/es Region/AR',
    iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1',
    iphoneFirefox: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/125.0 Mobile/15E148 Safari/605.1.15',
    iphoneEdge: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/124.0.2478.89 Mobile/15E148 Safari/605.1.15',
    ipadChrome: 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1',
    androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    androidTablet: 'Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    desktopChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    desktopEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
    macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    chromeOS: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
};

const decide = (userAgent: string, o: { hasPrompt?: boolean; navigatorPlatform?: string; maxTouchPoints?: number } = {}) =>
    installCardVariant({ userAgent, hasPrompt: o.hasPrompt ?? false, navigatorPlatform: o.navigatorPlatform ?? '', maxTouchPoints: o.maxTouchPoints ?? 0 });

describe('installCardVariant — which card a browser gets (phones and tablets only)', () => {
    it('Safari on iPhone and iPad gets the «Agregar a inicio» steps, told apart for where Share sits', () => {
        expect(decide(UA.iphoneSafari, { navigatorPlatform: 'iPhone', maxTouchPoints: 5 })).toEqual({ variant: 'ios_steps', device: 'phone', inApp: null });
        expect(decide(UA.ipadSafari, { navigatorPlatform: 'iPad', maxTouchPoints: 5 })).toEqual({ variant: 'ios_steps', device: 'tablet', inApp: null });
        // iPadOS asking for the desktop site: a Mac user agent with a touch screen.
        expect(decide(UA.ipadAsMac, { navigatorPlatform: 'MacIntel', maxTouchPoints: 5 })).toEqual({ variant: 'ios_steps', device: 'tablet', inApp: null });
    });

    it('an app\'s in-app browser on iPhone: «open this page in Safari», naming the app', () => {
        expect(decide(UA.iphoneInstagram)).toEqual({ variant: 'ios_open_safari', device: 'phone', inApp: 'instagram' });
        expect(decide(UA.iphoneFacebook)).toEqual({ variant: 'ios_open_safari', device: 'phone', inApp: 'facebook' });
        expect(decide(UA.iphoneTiktok)).toEqual({ variant: 'ios_open_safari', device: 'phone', inApp: 'tiktok' });
    });

    it('Chrome, Firefox and Edge on iPhone / iPad: «open this page in Safari» (no Safari steps there)', () => {
        for (const ua of [UA.iphoneChrome, UA.iphoneFirefox, UA.iphoneEdge]) {
            expect(decide(ua)).toEqual({ variant: 'ios_open_safari', device: 'phone', inApp: null });
        }
        expect(decide(UA.ipadChrome)).toEqual({ variant: 'ios_open_safari', device: 'tablet', inApp: null });
    });

    it('Android gets the card only when the browser offers an install (phone or tablet)', () => {
        expect(decide(UA.androidChrome, { hasPrompt: true }).variant).toBe('android');
        expect(decide(UA.androidTablet, { hasPrompt: true }).variant).toBe('android');
        expect(decide(UA.androidChrome, { hasPrompt: false }).variant).toBe('none');
    });

    it('computers never get it — even when Chrome / Edge offer an install (decision A)', () => {
        expect(decide(UA.desktopChrome, { hasPrompt: true, navigatorPlatform: 'Win32' }).variant).toBe('none');
        expect(decide(UA.desktopEdge, { hasPrompt: true, navigatorPlatform: 'Win32' }).variant).toBe('none');
        expect(decide(UA.chromeOS, { hasPrompt: true, navigatorPlatform: 'Linux x86_64' }).variant).toBe('none');
        // A real Mac: Mac user agent, no touch screen.
        expect(decide(UA.macSafari, { navigatorPlatform: 'MacIntel', maxTouchPoints: 0 }).variant).toBe('none');
    });
});

describe('installCardEventPlatform — the `platform` sent with install_card_action', () => {
    it('one value per card; a computer sends nothing (it never gets a card), never «android»', () => {
        expect(installCardEventPlatform(decide(UA.androidChrome, { hasPrompt: true }))).toBe('android');
        expect(installCardEventPlatform(decide(UA.iphoneSafari))).toBe('ios');
        expect(installCardEventPlatform(decide(UA.iphoneInstagram))).toBe('ios_inapp');
        expect(installCardEventPlatform(decide(UA.iphoneChrome))).toBe('ios_other_browser');
        expect(installCardEventPlatform(decide(UA.desktopChrome, { hasPrompt: true }))).toBeNull();
    });
});

describe('INSTALL_CARD_SNOOZE_MS — «Ahora no» / ✕ hide the card for 30 days', () => {
    it('is exactly 30 days', () => {
        expect(INSTALL_CARD_SNOOZE_MS).toBe(30 * 24 * 60 * 60 * 1000);
    });
});

describe('shouldShowInstallCard — the home «Instalá la app» card', () => {
    const base = { isStandalone: false, dismissedAt: null, now: NOW } as const;

    it('shows for every card variant', () => {
        expect(shouldShowInstallCard({ ...base, variant: 'ios_steps' })).toBe(true);
        expect(shouldShowInstallCard({ ...base, variant: 'ios_open_safari' })).toBe(true);
        expect(shouldShowInstallCard({ ...base, variant: 'android' })).toBe(true);
    });

    it('never shows where there is no card (computers, Android without an install prompt)', () => {
        expect(shouldShowInstallCard({ ...base, variant: 'none' })).toBe(false);
    });

    it('never shows inside the installed app', () => {
        expect(shouldShowInstallCard({ ...base, isStandalone: true, variant: 'ios_steps' })).toBe(false);
        expect(shouldShowInstallCard({ ...base, isStandalone: true, variant: 'android' })).toBe(false);
    });

    it('stays hidden for 30 days after «Ahora no» / ✕', () => {
        expect(shouldShowInstallCard({ ...base, variant: 'ios_steps', dismissedAt: NOW })).toBe(false);
        expect(shouldShowInstallCard({ ...base, variant: 'android', dismissedAt: NOW - 29 * DAY })).toBe(false);
        expect(shouldShowInstallCard({ ...base, variant: 'android', dismissedAt: NOW - INSTALL_CARD_SNOOZE_MS + 1 })).toBe(false);
    });

    it('comes back once the 30 days are up', () => {
        expect(shouldShowInstallCard({ ...base, variant: 'android', dismissedAt: NOW - INSTALL_CARD_SNOOZE_MS })).toBe(true);
        expect(shouldShowInstallCard({ ...base, variant: 'ios_steps', dismissedAt: NOW - 90 * DAY })).toBe(true);
    });

    it('a dismissal stamped in the future (the clock moved back) does not hide it indefinitely', () => {
        expect(shouldShowInstallCard({ ...base, variant: 'ios_steps', dismissedAt: NOW + 365 * DAY })).toBe(true);
        expect(isInstallSnoozed(NOW + DAY, NOW)).toBe(false);
    });

    it('a dismissal does not make it show where it otherwise would not', () => {
        expect(shouldShowInstallCard({ ...base, variant: 'none', dismissedAt: NOW - 90 * DAY })).toBe(false);
        expect(shouldShowInstallCard({ ...base, isStandalone: true, variant: 'ios_steps', dismissedAt: NOW - 90 * DAY })).toBe(false);
    });
});

describe('parseDismissedAt — the stored «Ahora no» timestamp', () => {
    it('reads a stored millisecond timestamp', () => {
        expect(parseDismissedAt(String(NOW))).toBe(NOW);
    });

    it('nothing stored, or anything that is not a positive whole number, is «never dismissed»', () => {
        expect(parseDismissedAt(null)).toBeNull();
        expect(parseDismissedAt('')).toBeNull();
        expect(parseDismissedAt('abc')).toBeNull();
        expect(parseDismissedAt('12abc')).toBeNull();
        expect(parseDismissedAt('-5')).toBeNull();
        expect(parseDismissedAt('0')).toBeNull();
        expect(parseDismissedAt('1.5')).toBeNull();
        expect(parseDismissedAt('Infinity')).toBeNull();
    });
});
