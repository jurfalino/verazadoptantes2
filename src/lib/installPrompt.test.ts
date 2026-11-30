import { describe, it, expect } from 'vitest';
import { INSTALL_PROMPT_CAPTURE_SCRIPT, INSTALL_PROMPT_CHANGED } from './installPrompt';

// The <head> script that catches the browser's install offer before React runs.
function fakeWindow() {
    const listeners: Record<string, Array<(e: unknown) => void>> = {};
    const fired: string[] = [];
    const w = {
        __baInstallPrompt: undefined as unknown,
        __baInstalled: undefined as unknown,
        addEventListener: (type: string, fn: (e: unknown) => void) => { (listeners[type] ||= []).push(fn); },
        dispatchEvent: (e: { type: string }) => { fired.push(e.type); return true; },
        emit: (type: string, e: unknown) => (listeners[type] || []).forEach(fn => fn(e)),
        listeners,
        fired,
    };
    return w;
}
class FakeEvent { constructor(public type: string) {} }

describe('INSTALL_PROMPT_CAPTURE_SCRIPT', () => {
    const run = (w: ReturnType<typeof fakeWindow>) => new Function('window', 'Event', INSTALL_PROMPT_CAPTURE_SCRIPT)(w, FakeEvent);

    it('keeps the offer (and stops the browser\'s own banner), announcing it', () => {
        const w = fakeWindow();
        run(w);
        expect(w.__baInstallPrompt).toBeNull();
        let prevented = false;
        const offer = { preventDefault: () => { prevented = true; } };
        w.emit('beforeinstallprompt', offer);
        expect(prevented).toBe(true);
        expect(w.__baInstallPrompt).toBe(offer);
        expect(w.fired).toEqual([INSTALL_PROMPT_CHANGED]);
    });

    it('an install empties the offer and is remembered for the visit', () => {
        const w = fakeWindow();
        run(w);
        w.emit('beforeinstallprompt', { preventDefault() {} });
        w.emit('appinstalled', {});
        expect(w.__baInstallPrompt).toBeNull();
        expect(w.__baInstalled).toBe(true);
    });

    it('runs its listeners once even if included twice', () => {
        const w = fakeWindow();
        run(w);
        run(w);
        expect(w.listeners.beforeinstallprompt).toHaveLength(1);
    });
});
