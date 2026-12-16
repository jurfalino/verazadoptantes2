/**
 * Domain constants — single source of truth for magic strings.
 * Used by both server actions (data access) and components (presentation).
 * 
 * ⚠️  If you need a new constant, add it HERE. Do NOT hardcode strings in server actions or components.
 */

export const FLAG_REASONS = {
    INACCURATE: 'inaccurate_information',
    DUPLICATE: 'duplicate',
    VERIFIED_IDENTITY: 'verified_identity',
    VERIFIED_ADDRESS: 'verified_address',
} as const;

export const RECORD_TYPES = {
    ADOPTION: 'adoption',
    REQUEST: 'adoption_request',
    OBSERVATION: 'observation',
    FOLLOW_UP: 'follow_up',
    RETURNED: 'returned_pet',
    AVAILABLE: 'available',
    FOSTER: 'foster',
} as const;

export const EVENT_TYPES = {
    SEARCH_HIT: 'search_hit',
    PROFILE_VIEW: 'profile_view',
} as const;

// Animal-scoped care events (animal_events.event_type). NOT named EVENT_TYPES —
// that name is taken above for adopter_stats analytics.
export const ANIMAL_EVENT_TYPES = ['vaccination', 'deworming', 'vet_visit', 'neuter', 'note'] as const;
export type AnimalEventType = typeof ANIMAL_EVENT_TYPES[number];

/**
 * v2.56.123: the clinical subset of ANIMAL_EVENT_TYPES — the only events a
 * shared health record may show. `note` is deliberately excluded: it is
 * unconstrained free text the rescuer wrote for themselves, so it can name the
 * foster home or the adopter, and the shared page must carry no person at all.
 */
export const VET_EVENT_TYPES = ['vaccination', 'deworming', 'vet_visit', 'neuter'] as const;
export type VetEventType = typeof VET_EVENT_TYPES[number];
export const isVetEventType = (t: string | null | undefined): t is VetEventType =>
    !!t && (VET_EVENT_TYPES as readonly string[]).includes(t);

// User roles (user_profiles.role). Source of truth for the /admin/users role
// selects + the PUT validation. Order is ascending privilege.
export const USER_ROLES = ['viewer', 'contributor', 'moderator', 'admin'] as const;
export type UserRole = typeof USER_ROLES[number];

// Flag reasons stamped on adopters created via the import wizard, by the AI
// extraction's confidence band. Stored in adopter_flags.reason.
export const IMPORT_FLAGS = {
    high: 'import_high',
    medium: 'import_medium',
    low: 'import_low',
} as const;

/**
 * Every `notifications.type` the app writes (createNotification / notifyAdmins / notifyOrgMembers / the
 * follow-up cron). The bell and /notificaciones label and draw each one (components/NotificationTypeIcon,
 * `notifications.types.<type>` in es/en/pt) — a type missing here shows a generic bell and the raw key
 * (audit B4: «household_contribution», «merge_request»… had no label).
 *
 * Retired (no writer): `system`, `household_link_removed`, `household_link_disputed`,
 * `profile_age_changed` (notifications cleanup Phase 1). Old rows of a retired type
 * still show their stored text with the generic bell and no label.
 */
export const NOTIFICATION_TYPES = [
    'contract_result', 'contract_attached', 'form_submission', 'form_attached',
    'api_record', 'api_access', 'api_access_requested', 'api_limit_reached',
    'profile_renamed', 'profile_rename_undone', 'profile_content_added',
    'pii_access_request', 'pii_access_approved', 'pii_access_denied', 'pii_access_revoked',
    'contact_entry_added', 'follow_up_due', 'ownership_transferred', 'adopter_flagged', 'duplicate_flagged', 'inaccuracy_reported', 'deletion_request', 'member_joined', 'member_removed',
    'adopter_login_blocked',
    'adopter_merged', 'merge_request', 'merge_request_resolved', 'merge_disputed', 'merge_dispute_resolved', 'pair_message', 'same_person_question', 'same_person_answered',
    'household_linked', 'household_contribution',
    'household_also_lives_with', 'household_relationship_changed', 'household_member_removed', 'household_member_disputed',
] as const;
export type NotificationType = typeof NOTIFICATION_TYPES[number];

/** Lifecycle of an adoption application (an `applications` row). */
export const APPLICATION_STATES = {
    OPEN: 'open',
    DECLINED: 'declined',
    CLOSED: 'closed',
    ADOPTED: 'adopted',
    PROPOSED: 'proposed',
    REPLACED: 'replaced',
    ALSO_APPLIED: 'also_applied',
} as const;
export type ApplicationState = typeof APPLICATION_STATES[keyof typeof APPLICATION_STATES];

/** How an application came to exist. */
export const APPLICATION_ORIGINS = { FORM: 'form', PROPOSED: 'proposed', ADOPTED_ANIMAL: 'adopted_animal' } as const;
export type ApplicationOrigin = typeof APPLICATION_ORIGINS[keyof typeof APPLICATION_ORIGINS];

/** Why a `closed` application closed. */
/** ANIMAL_DELETED: the animal was deleted (softDeleteAnimal) — nobody can evaluate for it any more. */
export const APPLICATION_CLOSE_REASONS = { ADOPTED_OTHER: 'adopted_other', ADOPTED_OPEN_LINK: 'adopted_open_link', ANIMAL_DELETED: 'animal_deleted' } as const;
export type ApplicationCloseReason = typeof APPLICATION_CLOSE_REASONS[keyof typeof APPLICATION_CLOSE_REASONS];

/** «No avanzar»: the editable first line and the required reason (spec: neither may be blank). The dialog caps its fields at these; the action refuses longer. */
export const DECLINE_TEXT_MAX = 500;
export const DECLINE_REASON_MAX = 2000;

/** Days a contract link stays valid. Moved from contract.ts (a sync export from a 'use server' file fails the build). */
export const INVITATION_TTL_DAYS = 30;

/** adopter_history.changed_by / applications.closed_by for automatic closes. */
export const APPLICATION_AUTO_ACTOR = 'application-auto';

/** «Prefiere» life stage from an animal's estimated birth date (my call — no rule existed). */
export const LIFE_STAGE_YEARS = { PUPPY_UNDER: 1, SENIOR_FROM: 8 } as const;

/**
 * Why a code was refused, carried to the client as the Auth.js
 * `CredentialsSignin.code` (it lands in the redirect URL, so it must never
 * say anything about the account). A wrong guess keeps Auth.js's default
 * `credentials` code. Shared by auth.config.ts and EmailOtpForm (lives here, not in
 * lib/otp, so the client form doesn't bundle the server request context).
 */
export const OTP_SIGNIN_CODES = {
    /** The newest unused code for this email is past OTP_TTL_MS. (No code at all
     *  stays the generic `credentials`, so this never reveals who asked for one.) */
    expired: 'otp_expired',
    /** OTP_MAX_ATTEMPTS wrong guesses — the code is retired. */
    exhausted: 'otp_exhausted',
    /** OTP_EMAIL_HOURLY_GUESSES spent across this email's codes — wait, a new code won't help yet. */
    locked: 'otp_locked',
} as const;
