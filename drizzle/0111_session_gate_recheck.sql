-- 0111: re-run the adopter-login gate on live sessions (additive).
-- Why: sessions last for years and the gate only ran at sign-in, so an adopter
-- flagged AFTER signing in kept access (Jon 2026-12-09: cut them off). The jwt
-- callback reads user_profiles on every request already; these two columns let
-- it re-check at most every ADOPTER_GATE_RECHECK_MS (src/config/constants.ts)
-- and sign a blocked person out on their next page, at no per-request cost.
-- NULL gate_checked_at = never checked (checked on the next request).
ALTER TABLE user_profiles ADD COLUMN gate_checked_at INTEGER;
ALTER TABLE user_profiles ADD COLUMN gate_blocked INTEGER NOT NULL DEFAULT 0;
