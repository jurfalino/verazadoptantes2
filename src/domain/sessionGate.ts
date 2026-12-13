/**
 * What a request does about the adopter-login gate for an already signed-in
 * person (Jon 2026-12-09: a flagged adopter who signed in before being flagged
 * must lose access too, not only be refused at the next sign-in).
 *
 * - `revoke`: the last check said blocked → the session ends on this request.
 * - `recheck`: no check yet, or the last one is older than `recheckMs` → run
 *   the gate in the background; a «blocked» result takes effect next request.
 * - `none`: nothing to do. Admins are never gated (same as sign-in).
 */
export type SessionGateAction = 'revoke' | 'recheck' | 'none';

export function sessionGateAction(
    profile: { isAdmin: boolean; gateBlocked: boolean; gateCheckedAt: number | null },
    now: number,
    recheckMs: number,
): SessionGateAction {
    if (profile.isAdmin) return 'none';
    if (profile.gateBlocked) return 'revoke';
    if (profile.gateCheckedAt == null || now - profile.gateCheckedAt >= recheckMs) return 'recheck';
    return 'none';
}
