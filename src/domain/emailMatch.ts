/**
 * Does `text` contain `email` as a whole address (case-insensitive)?
 *
 * The adopter-login gate's fallback finds candidates with
 * `LIKE '%email%'`, which also matches inside a longer address:
 * «ana@gmail.com» is a substring of «mariana@gmail.com». Since the gate re-runs
 * on every live session (src/lib/sessionGate.ts), such a false match would sign
 * a rescuer out. A whole address has no address character right before it and
 * no domain character (or «.» + more domain) right after it.
 */
const LOCAL_CHAR = /[a-z0-9._%+-]/i;
const DOMAIN_CHAR = /[a-z0-9-]/i;

export function containsEmailAddress(text: string | null | undefined, email: string): boolean {
    if (!text || !email) return false;
    const hay = text.toLowerCase();
    const needle = email.toLowerCase();
    let from = 0;
    for (;;) {
        const i = hay.indexOf(needle, from);
        if (i < 0) return false;
        const before = i > 0 ? hay[i - 1] : '';
        const after = hay.slice(i + needle.length, i + needle.length + 2);
        const startsClean = !before || !LOCAL_CHAR.test(before);
        const endsClean = !after || (!DOMAIN_CHAR.test(after[0]) && !(after[0] === '.' && after[1] && DOMAIN_CHAR.test(after[1])));
        if (startsClean && endsClean) return true;
        from = i + 1;
    }
}
