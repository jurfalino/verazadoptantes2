'use client';

/**
 * Browser storage for the home's first-visit card (rules in
 * src/domain/firstVisitIntro.ts). Reads that fail (private mode, blocked
 * storage) read as a first visit; writes that fail are reported, and the card
 * simply comes back on the next visit.
 */
import {
    FIRST_VISIT_INTRO_DONE,
    FIRST_VISIT_INTRO_KEY,
    FIRST_VISIT_INTRO_SESSION_KEY,
    parseFirstVisitIntro,
    serializeFirstVisitIntro,
    type FirstVisitIntroState,
} from '@/domain/firstVisitIntro';
import { reportClientError } from '@/lib/clientErrorReporter';

export function readFirstVisitIntro(): { state: FirstVisitIntroState; countedThisVisit: boolean } {
    let raw: string | null = null;
    let counted = false;
    // SSR-safe storage reads: unavailable storage just means «first visit».
    try { raw = window.localStorage.getItem(FIRST_VISIT_INTRO_KEY); } catch { /* storage unavailable */ }
    try { counted = window.sessionStorage.getItem(FIRST_VISIT_INTRO_SESSION_KEY) === '1'; } catch { /* storage unavailable */ }
    return { state: parseFirstVisitIntro(raw), countedThisVisit: counted };
}

export function writeFirstVisitIntro(state: FirstVisitIntroState, source: string): void {
    try {
        window.localStorage.setItem(FIRST_VISIT_INTRO_KEY, serializeFirstVisitIntro(state));
        if (!state.done) window.sessionStorage.setItem(FIRST_VISIT_INTRO_SESSION_KEY, '1');
    } catch (err) {
        void reportClientError({
            message: 'first-visit intro: state not saved',
            source,
            level: 'warn',
            extra: { done: state.done, visits: state.visits, error: err instanceof Error ? err.message : String(err) },
        });
    }
}

/** Closed, or /que-es opened: never again in this browser. */
export function markFirstVisitIntroDone(source: string): void {
    writeFirstVisitIntro(FIRST_VISIT_INTRO_DONE, source);
}
