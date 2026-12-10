import { describe, it, expect } from 'vitest';
import { containsEmailAddress } from './emailMatch';

describe('containsEmailAddress', () => {
    it('finds the address alone or among other text', () => {
        expect(containsEmailAddress('ana@gmail.com', 'ana@gmail.com')).toBe(true);
        expect(containsEmailAddress('Tel 1155, mail: Ana@Gmail.com (casa)', 'ana@gmail.com')).toBe(true);
        expect(containsEmailAddress('{"email":"ana@gmail.com"}', 'ana@gmail.com')).toBe(true);
        expect(containsEmailAddress('escribile a ana@gmail.com.', 'ana@gmail.com')).toBe(true);
    });
    it('never matches inside a longer address', () => {
        expect(containsEmailAddress('mariana@gmail.com', 'ana@gmail.com')).toBe(false);
        expect(containsEmailAddress('ana.paz@gmail.com', 'paz@gmail.com')).toBe(false);
        expect(containsEmailAddress('ana@gmail.com.ar', 'ana@gmail.com')).toBe(false);
        expect(containsEmailAddress('ana@gmail.community', 'ana@gmail.com')).toBe(false);
    });
    it('finds a later whole match after a partial one', () => {
        expect(containsEmailAddress('mariana@gmail.com / ana@gmail.com', 'ana@gmail.com')).toBe(true);
    });
    it('empty input never matches', () => {
        expect(containsEmailAddress(null, 'ana@gmail.com')).toBe(false);
        expect(containsEmailAddress('ana@gmail.com', '')).toBe(false);
    });
});
