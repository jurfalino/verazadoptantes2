import { describe, it, expect } from 'vitest';
import { isCurrentSession, safeReturnPath } from './authReturnPath';

const host = 'buenadoptante.org';

describe('safeReturnPath', () => {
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
        expect(safeReturnPath('/\t/evil.com', host)).toBe('/');
        expect(safeReturnPath('/\n/evil.com', host)).toBe('/');
        expect(safeReturnPath('https://buenadoptante.org.evil.com/x', host)).toBe('/');
        expect(safeReturnPath('javascript:alert(1)', host)).toBe('/');
        expect(safeReturnPath('https://buenadoptante.org/x', null)).toBe('/');
    });
    it('never loops back into the auth pages, however the path is spelled', () => {
        expect(safeReturnPath('/auth-error?error=Configuration', host)).toBe('/');
        expect(safeReturnPath('/./auth-error?error=Configuration', host)).toBe('/');
        expect(safeReturnPath('/x/../auth-error', host)).toBe('/');
        expect(safeReturnPath('https://buenadoptante.org/api/auth/callback/google', host)).toBe('/');
        expect(safeReturnPath('/login', host)).toBe('/');
    });
    it('falls back to home when empty', () => {
        expect(safeReturnPath('', host)).toBe('/');
        expect(safeReturnPath(null, host)).toBe('/');
    });
});

describe('isCurrentSession', () => {
    it('matches the middleware: missing or older than required = signed out', () => {
        expect(isCurrentSession(3, 3)).toBe(true);
        expect(isCurrentSession(4, 3)).toBe(true);
        expect(isCurrentSession(2, 3)).toBe(false);
        expect(isCurrentSession(undefined, 3)).toBe(false);
        expect(isCurrentSession('3', 3)).toBe(false);
    });
});
