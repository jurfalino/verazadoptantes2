import { describe, expect, it } from 'vitest';
import {
    FIRST_VISIT_INTRO_DONE,
    FIRST_VISIT_INTRO_MAX_VISITS,
    afterFirstVisitIntroShown,
    parseFirstVisitIntro,
    serializeFirstVisitIntro,
    shouldShowFirstVisitIntro,
} from './firstVisitIntro';

const fresh = parseFirstVisitIntro(null);
const show = (over: Partial<Parameters<typeof shouldShowFirstVisitIntro>[0]> = {}) =>
    shouldShowFirstVisitIntro({ state: fresh, countedThisVisit: false, signedIn: false, search: '', ...over });

describe('parseFirstVisitIntro / serializeFirstVisitIntro', () => {
    it('reads nothing stored as a first visit', () => {
        expect(fresh).toEqual({ done: false, visits: 0 });
    });
    it('round-trips done and a count', () => {
        expect(parseFirstVisitIntro(serializeFirstVisitIntro(FIRST_VISIT_INTRO_DONE))).toEqual(FIRST_VISIT_INTRO_DONE);
        expect(parseFirstVisitIntro(serializeFirstVisitIntro({ done: false, visits: 2 }))).toEqual({ done: false, visits: 2 });
    });
    it('treats garbage as a first visit', () => {
        expect(parseFirstVisitIntro('banana')).toEqual(fresh);
        expect(parseFirstVisitIntro('-4')).toEqual(fresh);
    });
});

describe('shouldShowFirstVisitIntro', () => {
    it('shows on a signed-out first visit', () => {
        expect(show()).toBe(true);
    });
    it('never shows signed in', () => {
        expect(show({ signedIn: true })).toBe(false);
    });
    it('never shows once done (closed, or /que-es opened)', () => {
        expect(show({ state: FIRST_VISIT_INTRO_DONE })).toBe(false);
    });
    it('stays out of the way of a link that carries a search', () => {
        expect(show({ search: '?q=Juan' })).toBe(false);
        expect(show({ search: '?q=%20' })).toBe(true);
    });
    it('stays out of the way of a sign-in redirect', () => {
        expect(show({ search: '?callbackUrl=%2Fmy-adopters' })).toBe(false);
        expect(show({ search: '?authRequired=1' })).toBe(false);
    });
    it('gives up after the third visit it was ignored on', () => {
        let state = fresh;
        for (let visit = 1; visit <= FIRST_VISIT_INTRO_MAX_VISITS; visit++) {
            expect(show({ state })).toBe(true);
            state = afterFirstVisitIntroShown(state, false);
        }
        expect(show({ state })).toBe(false);
    });
    it('a reload within a visit does not use up a turn', () => {
        const third = { done: false, visits: FIRST_VISIT_INTRO_MAX_VISITS };
        expect(show({ state: third, countedThisVisit: true })).toBe(true);
        expect(afterFirstVisitIntroShown(third, true)).toEqual(third);
    });
});
