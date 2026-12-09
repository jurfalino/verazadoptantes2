/**
 * Where /auth-error may send someone back to after a sign-in hiccup. Pure.
 *
 * The input is the Auth.js callback-url cookie (normally an absolute URL on our
 * own host) — but a cookie can be planted, so the value is treated as hostile:
 * it is resolved the way a browser would resolve a Location header (tabs and
 * newlines stripped, `./` and `../` collapsed, `//x` read as another host),
 * and only a same-host result that isn't an auth page survives. Anything
 * doubtful → `/`.
 */
export function safeReturnPath(raw: string | null | undefined, host: string | null | undefined): string {
    if (!raw || !host) return '/';
    let u: URL;
    try {
        u = new URL(raw, `https://${host}`);
    } catch {
        return '/';
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '/';
    if (u.host !== host) return '/';
    const path = u.pathname;
    // A path the browser could still read as another host.
    if (path.startsWith('//') || path.includes('\\')) return '/';
    // Never back into the auth pages: that would loop.
    if (path === '/auth-error' || path.startsWith('/auth-error/')) return '/';
    if (path === '/api/auth' || path.startsWith('/api/auth/')) return '/';
    if (path === '/login' || path.startsWith('/login/')) return '/';
    return path + u.search;
}

/**
 * Whether a session counts as signed in — the same rule as the middleware: a
 * session minted before the last forced re-sign-in (`REQUIRED_SESSION_VERSION`)
 * is treated as signed out.
 */
export function isCurrentSession(sessionVersion: unknown, required: number): boolean {
    return typeof sessionVersion === 'number' && sessionVersion >= required;
}
