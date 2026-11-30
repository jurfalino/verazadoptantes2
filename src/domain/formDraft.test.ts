import { describe, it, expect } from 'vitest';
import { FORM_DRAFT_TTL_MS, draftFields, formDraftKey, isDraftFresh, isUntouched, safeReturnPath } from './formDraft';

const EMPTY = { name: '', species: 'cat', unit: 'months' as 'months' | 'years' };

describe('formDraftKey', () => {
    it('separates accounts and contexts', () => {
        expect(formDraftKey('animal-new', 'u1', null)).not.toBe(formDraftKey('animal-new', 'u2', null));
        expect(formDraftKey('animal-new', 'u1', null)).not.toBe(formDraftKey('animal-new', 'u1', 'req-9'));
    });
});

describe('isDraftFresh', () => {
    const now = 1_000_000_000_000;
    it('keeps a draft for 7 days', () => {
        expect(isDraftFresh(now - 1000, now)).toBe(true);
        expect(isDraftFresh(now - FORM_DRAFT_TTL_MS, now)).toBe(true);
        expect(isDraftFresh(now - FORM_DRAFT_TTL_MS - 1, now)).toBe(false);
    });
    it('rejects missing, garbage and future timestamps', () => {
        expect(isDraftFresh(undefined, now)).toBe(false);
        expect(isDraftFresh('123', now)).toBe(false);
        expect(isDraftFresh(NaN, now)).toBe(false);
        expect(isDraftFresh(now + 60_000, now)).toBe(false);
    });
});

describe('isUntouched', () => {
    it('is true only for the empty form', () => {
        expect(isUntouched({ ...EMPTY }, EMPTY)).toBe(true);
        expect(isUntouched({ ...EMPTY, name: 'Michi' }, EMPTY)).toBe(false);
        expect(isUntouched({ ...EMPTY, species: 'dog' }, EMPTY)).toBe(false);
    });
});

describe('draftFields', () => {
    it('restores matching keys and types', () => {
        expect(draftFields({ name: 'Michi', species: 'dog', unit: 'years' }, EMPTY)).toEqual({ name: 'Michi', species: 'dog', unit: 'years' });
    });
    it('ignores unknown keys and wrong types, and survives garbage', () => {
        expect(draftFields({ name: 42, extra: 'x' }, EMPTY)).toEqual(EMPTY);
        expect(draftFields(null, EMPTY)).toEqual(EMPTY);
        expect(draftFields('nope', EMPTY)).toEqual(EMPTY);
    });
});

describe('safeReturnPath', () => {
    const host = 'buenadoptante.org';
    it('takes the path from a same-site absolute URL (the Auth.js cookie)', () => {
        expect(safeReturnPath('https://buenadoptante.org/my-animals/new', host)).toBe('/my-animals/new');
        expect(safeReturnPath('https://buenadoptante.org/my-animals/new?proponer=abc', host)).toBe('/my-animals/new?proponer=abc');
    });
    it('accepts a plain path', () => {
        expect(safeReturnPath('/my-adopters', host)).toBe('/my-adopters');
    });
    it('never leaves the site', () => {
        expect(safeReturnPath('https://evil.com/x', host)).toBe('/');
        expect(safeReturnPath('//evil.com/x', host)).toBe('/');
        expect(safeReturnPath('/\\evil.com', host)).toBe('/');
        expect(safeReturnPath('https://buenadoptante.org.evil.com/x', host)).toBe('/');
        expect(safeReturnPath('https://buenadoptante.org/x', null)).toBe('/');
        expect(safeReturnPath('javascript:alert(1)', host)).toBe('/');
    });
    it('never loops back into the auth pages', () => {
        expect(safeReturnPath('/auth-error?error=Configuration', host)).toBe('/');
        expect(safeReturnPath('https://buenadoptante.org/api/auth/callback/google', host)).toBe('/');
        expect(safeReturnPath('/login', host)).toBe('/');
    });
    it('falls back to home when empty', () => {
        expect(safeReturnPath('', host)).toBe('/');
        expect(safeReturnPath(null, host)).toBe('/');
    });
});
