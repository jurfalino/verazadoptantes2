/**
 * Form drafts: what a half-filled form keeps when the phone closes the tab.
 *
 * Why (2026-11-24, PostHog session 01a20ea4): on a low-end Android phone,
 * opening the camera from «+ Agregar Foto» let the OS discard the browser tab;
 * Chrome reloaded /my-animals/new on return and the rescuer's typing was gone.
 * They had to fill the whole form again.
 *
 * Pure rules only — storage lives in `src/lib/formDraft.ts`.
 */

/** How long a draft waits for its owner. Same window as the adoption wizard's draft. */
export const FORM_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * One draft per form, per signed-in account, per context (e.g. the request a
 * new animal is being loaded for). A shared phone never shows one account's
 * draft to another, and a plain «Agregar animal» draft never fills the form
 * opened from a request.
 */
export function formDraftKey(form: string, userId: string, context: string | null): string {
    return `form-draft:${form}:${userId}:${context ?? '-'}`;
}

export function isDraftFresh(savedAt: unknown, now: number, ttlMs: number = FORM_DRAFT_TTL_MS): boolean {
    return typeof savedAt === 'number' && Number.isFinite(savedAt) && savedAt <= now && now - savedAt <= ttlMs;
}

/**
 * True when nothing the person typed differs from the empty form — such a
 * "draft" is never stored, so an untouched visit never announces a restore.
 */
export function isUntouched<T extends object>(value: T, empty: T): boolean {
    return (Object.keys(empty) as Array<keyof T>).every(k => value[k] === empty[k]);
}

/**
 * Reads a stored draft back into the form's shape: only the form's own keys,
 * only values of the same type as the empty form's. Anything else (an older
 * draft shape, a hand-edited value) falls back to the empty value, so a bad
 * draft can never break the form.
 */
export function draftFields<T extends object>(stored: unknown, empty: T): T {
    const out = { ...empty };
    if (!stored || typeof stored !== 'object') return out;
    const s = stored as Record<string, unknown>;
    for (const k of Object.keys(empty) as Array<keyof T & string>) {
        if (typeof s[k] === typeof empty[k]) out[k] = s[k] as T[typeof k];
    }
    return out;
}

/**
 * Where to send someone back to after a sign-in hiccup: a same-site path, never
 * another site (`//evil.com`, `https://…` on another host) and never the auth
 * pages themselves (that would loop). Accepts the absolute URL Auth.js keeps in
 * its callback-url cookie or a plain path. Anything doubtful → `/`.
 */
export function safeReturnPath(raw: string | null | undefined, host: string | null | undefined): string {
    if (!raw) return '/';
    let path: string;
    try {
        if (raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/\\')) {
            path = raw;
        } else {
            const u = new URL(raw);
            if (!host || u.host !== host) return '/';
            path = u.pathname + u.search;
        }
    } catch {
        return '/';
    }
    if (path.startsWith('//') || path.startsWith('/\\')) return '/';
    if (path === '/auth-error' || path.startsWith('/auth-error?') || path.startsWith('/auth-error/')) return '/';
    if (path.startsWith('/api/auth')) return '/';
    if (path === '/login' || path.startsWith('/login?')) return '/';
    return path;
}
