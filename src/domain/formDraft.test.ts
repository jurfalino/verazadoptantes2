import { describe, it, expect } from 'vitest';
import { FORM_DRAFT_TTL_MS, draftFields, formDraftKey, isDraftFresh, isUntouched } from './formDraft';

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
    it('drops values outside a field\'s allowed set', () => {
        const allowed = { unit: ['months', 'years'] as const };
        expect(draftFields({ name: 'Michi', unit: 'weeks' }, EMPTY, allowed)).toEqual({ ...EMPTY, name: 'Michi' });
        expect(draftFields({ unit: 'years' }, EMPTY, allowed)).toEqual({ ...EMPTY, unit: 'years' });
    });
});
