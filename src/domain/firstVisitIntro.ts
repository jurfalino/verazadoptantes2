/**
 * The home's «¿Primera vez en BuenAdoptante?» card (option B, Jon 2026-12-17):
 * when a signed-out first-time visitor sees it, and when it is over for good.
 *
 * - Only signed out, and not when the visit arrived to do something else: with
 *   a search already in the link (?q=) or to sign in (?callbackUrl= / ?authRequired=).
 * - Closing it, or opening /que-es (from it or from anywhere), ends it in that
 *   browser — `done`.
 * - Ignored, it comes back on later visits and gives up after the third. A
 *   visit is a browser session (sessionStorage), so reloads and coming back to
 *   the home within one visit don't use up a turn.
 *
 * Pure: the component reads and writes the storage, this decides.
 */

/** localStorage: 'done', or how many visits it has been shown on. */
export const FIRST_VISIT_INTRO_KEY = 'first-visit-intro';
/** sessionStorage: set once this visit has been counted. */
export const FIRST_VISIT_INTRO_SESSION_KEY = 'first-visit-intro-counted';
export const FIRST_VISIT_INTRO_MAX_VISITS = 3;
const DONE = 'done';

export interface FirstVisitIntroState {
    done: boolean;
    /** Visits it has been shown on so far. */
    visits: number;
}

export function parseFirstVisitIntro(raw: string | null): FirstVisitIntroState {
    if (raw === DONE) return { done: true, visits: 0 };
    const n = raw === null ? 0 : Number.parseInt(raw, 10);
    return { done: false, visits: Number.isFinite(n) && n > 0 ? n : 0 };
}

export function serializeFirstVisitIntro(state: FirstVisitIntroState): string {
    return state.done ? DONE : String(state.visits);
}

export function shouldShowFirstVisitIntro({ state, countedThisVisit, signedIn, search }: {
    state: FirstVisitIntroState;
    /** This visit already counted (a reload, or back to the home within the visit). */
    countedThisVisit: boolean;
    signedIn: boolean;
    /** The home's query string, as in `location.search`. */
    search: string;
}): boolean {
    if (signedIn || state.done) return false;
    const params = new URLSearchParams(search);
    if ((params.get('q') ?? '').trim() !== '') return false;
    if (params.has('callbackUrl') || params.has('authRequired')) return false;
    return countedThisVisit
        ? state.visits <= FIRST_VISIT_INTRO_MAX_VISITS
        : state.visits < FIRST_VISIT_INTRO_MAX_VISITS;
}

/** After it shows: this visit counts once. */
export function afterFirstVisitIntroShown(state: FirstVisitIntroState, countedThisVisit: boolean): FirstVisitIntroState {
    return countedThisVisit ? state : { ...state, visits: state.visits + 1 };
}

export const FIRST_VISIT_INTRO_DONE: FirstVisitIntroState = { done: true, visits: 0 };
