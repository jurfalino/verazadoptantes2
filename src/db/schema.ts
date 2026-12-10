import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const adopters = sqliteTable("adopters", {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    // Free text blobs for flexible contact info and addresses
    contactInfo: text("contact_info"), // Stores phones, emails, socials, etc.
    // Structured, categorized contact methods. JSON: ContactEntry[] (see
    // src/lib/contactEntries.ts). contactInfo above is derived from this for
    // every new/edited row; null on rows last saved before this column existed.
    contactEntries: text("contact_entries"),
    addressInfo: text("address_info"), // Stores physical addresses
    familyMembers: text("family_members"), // Legacy free-text household members (deprecated; kept for read + manual "Convertir")
    householdMembers: text("household_members"), // JSON: HouseholdMember[] — structured people w/ own contactEntries (src/lib/householdMembers.ts)
    notes: text("notes"), // Free-text observations, age, behavior, etc.

    // Metadata
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    status: text("status").default("5"), // Rating: 1-5 (1=Dangerous, 5=Excellent)
    // v2.19.9 + migration 0048: column is NOT NULL with the existing
    // 'anonymous' default sentinel. The structural guarantee replaces the
    // v2.19.8 client-side defensive check on the Created-by column. Before
    // the constraint, anyone with raw D1 write access (wrangler, a future
    // Drizzle update that passes explicit `null`) could land a NULL row;
    // the schema now enforces. The other two `added_by` columns (adoptions,
    // adopterImages) are intentionally NOT touched in this migration —
    // narrower blast radius; can be tightened in a follow-up if needed.
    addedBy: text("added_by").notNull().default("anonymous"),
    sourceUrl: text("source_url"), // Link to original post/source
    country: text("country"), // ISO 3166-1 alpha-2 country code (e.g. AR, US, MX)

    // Duplicate detection
    tokenHash: text("token_hash"), // Hash of tokenizable fields, null = needs tokenization
    deletedAt: integer("deleted_at", { mode: "timestamp" }), // Soft-delete for merged profiles

    // Provenance (added in migration 0042): how was this adopter record created?
    // 'manual' = rescuer typed it. 'form' = adopter submitted the application
    // form. 'contract' = adopter signed the contract on the open legacy path.
    // 'imported' = bulk-imported via ImportWizard. Default 'manual' so every
    // pre-migration row stays valid; the backfill upgrades known form-sourced
    // rows automatically.
    source: text("source").notNull().default("manual"),

    // Public profile flag (added in migration 0046, gated by
    // ENABLE_PUBLIC_PROFILES). Admin override that bypasses PII gating on the
    // whole record for any authenticated viewer — name renders fully, all
    // contact entries unmasked, addressInfo unmasked. Per-entry `isPublic`
    // (inside the contactEntries JSON) is the finer-grained primitive; this
    // column is the "the admin has confirmed the whole record is publicly
    // known" override that wins over a contributor's later-added private
    // contact entries too. 0 = private (default), 1 = public.
    isPublic: integer("is_public").notNull().default(0),

    // Walkthrough demo rows (added in migration 0052). 1 = a seeded record used
    // ONLY by the guided walkthrough demo. These rows are also soft-deleted
    // (deletedAt SET) so every `deleted_at IS NULL` query excludes them for
    // free; the walkthrough + the /admin/walkthrough panel fetch them by this
    // marker (ignoring deletedAt). Never tokenized, never in real search.
    isDemo: integer("is_demo").notNull().default(0),

    // Age lives on the profile (drizzle/0096, households as profiles): the age
    // as given on `ageAsOf` (YYYY-MM-DD); show currentAge(), never this raw.
    // isMinor: the «Es menor de edad» checkbox — see isMinor() in
    // src/domain/households.ts for the rule (a known age decides).
    age: integer("age"),
    ageAsOf: text("age_as_of"),
    isMinor: integer("is_minor").notNull().default(0),
}, (table) => ({
    nameIdx: index("name_idx").on(table.name),
}));

export const adopterImages = sqliteTable("adopter_images", {
    id: text("id").primaryKey(),
    adopterId: text("adopter_id").notNull(),
    adoptionId: text("adoption_id"), // Optional: link to specific adoption record
    url: text("url").notNull(), // Base64 or URL
    caption: text("caption"),
    uploadedAt: integer("uploaded_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    addedBy: text("added_by").default("anonymous"),
    isProfilePicture: integer("is_profile_picture").default(0), // 1 if this is the profile picture
    isPrimary: integer("is_primary").default(0), // v2.56.86: lead photo for adoption_id (an ANIMAL, not an adopter)
    /** v2.56.124: what the photo is OF, because `adoption_id` cannot say.
     *  Full table of who writes each value and where it is shown:
     *  docs/photo-scopes.md
     *  'animal'    — the animal's own gallery (create form, "Editar" on the
     *                animal page). Public: showcase + shared health record.
     *  'placement' — attached while recording an adoption/tránsito from the
     *                adopter's side. The handover, a document, the family.
     *                Never public.
     *  NULL        — written before this column existed, or a photo keyed to
     *                an EVENT (seguimientos, care events), which the public
     *                reads never look up. Treated as not-public. */
    scope: text("scope"),
    mediaType: text("media_type").default("image"), // 'image' or 'video'
    thumbnailUrl: text("thumbnail_url"), // Video thumbnail URL (R2)
}, (table) => ({
    adopterIdx: index("idx_adopter_images_adopter").on(table.adopterId),
}));

export const adopterFlags = sqliteTable("adopter_flags", {
    id: text("id").primaryKey(),
    adopterId: text("adopter_id").notNull(), // The profile being flagged
    flaggedBy: text("flagged_by").default("anonymous"),
    reason: text("reason").default("duplicate"), // duplicate, inaccurate_information
    targetAdopterId: text("target_adopter_id"), // If duplicate, which one is the original?
    details: text("details"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    adopterIdx: index("idx_adopter_flags_adopter").on(table.adopterId),
}));

export const adopterHistory = sqliteTable("adopter_history", {
    id: text("id").primaryKey(),
    adopterId: text("adopter_id").notNull(),
    changedBy: text("changed_by").default("anonymous"),
    changes: text("changes"), // JSON string of what changed
    changedAt: integer("changed_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    // 'edit' (a write by someone privileged on the profile: owner, org-mate,
    // admin, moderator) | 'contribution' (anyone else: open paths such as
    // addContactEntry, household adds, flags, activity records). Writers pick it
    // with src/lib/profilePrivilege.ts. An 'edit' row alone grants nothing
    // (loadApprovers re-checks privilege); old builds still trust it, so a
    // non-privileged write must never default to 'edit'.
    kind: text("kind").notNull().default('edit'),
}, (table) => ({
    // Migration 0100: the per-person rename rate limit counts a person's recent rows.
    changedByIdx: index("idx_adopter_history_changed_by").on(table.changedBy, table.changedAt),
}));

export const searches = sqliteTable("searches", {
    id: text("id").primaryKey(),
    query: text("query").notNull().unique(),
    type: text("type").default("general"), // name, phone, etc
    count: integer("count").default(1),
    lastSearchedAt: integer("last_searched_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
});

/**
 * Searches a signed-in rescuer made that never turned into a record, so the
 * homepage can ask "¿qué pasó?" on their next visit. A row is closed when they
 * answer it, dismiss it, or record anything about that adopter elsewhere.
 * Searches that refine one another are collapsed into one ask at read time
 * (`src/domain/pendingSearches.ts`), not here — the raw searches stay.
 */
export const pendingSearches = sqliteTable("pending_searches", {
    id: text("id").primaryKey(),
    userEmail: text("user_email").notNull(),
    query: text("query").notNull(),
    /** Set when the search matched exactly one adopter, so the ask can name them. */
    adopterId: text("adopter_id"),
    /**
     * Relevance % of that single match. The deck only names the adopter, and
     * only offers to open their profile, above HIGH_CONFIDENCE_PERCENT — a weak
     * single match is a coincidence, not an identification.
     */
    matchConfidence: integer("match_confidence"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    resolvedAt: integer("resolved_at", { mode: "timestamp" }),
    /** 'recorded' | 'dismissed' — null while the ask is still open. */
    resolution: text("resolution"),
}, (table) => ({
    openIdx: index("idx_pending_searches_open").on(table.userEmail, table.resolvedAt),
    adopterIdx: index("idx_pending_searches_adopter").on(table.adopterId),
}));

/**
 * "Calificaciones vs. notas" rows a moderator/admin judged correct as they are
 * ("Está bien así"). Keyed by the adoptions-view record id (event or animal id).
 * Content-bound: `fingerprint` hashes the rating + note at review time, so any
 * later edit to either re-surfaces the row. Undo = delete the row.
 */
export const ratingsAuditReviews = sqliteTable("ratings_audit_reviews", {
    recordId: text("record_id").primaryKey(),
    fingerprint: text("fingerprint").notNull(),
    reviewedBy: text("reviewed_by").notNull(),
    reviewedAt: integer("reviewed_at", { mode: "timestamp" }).notNull(),
});

// Interview guide (ENABLE_INTERVIEW_GUIDE). prep_json = { prep, leadCandidateId,
// confirmedAdopterId }; answers_json = { answers, visited, custom }. The question
// queue is NOT stored: it is buildQueue() of this state. See
// .agents/plans/interview-guide.md §5.
export const interviews = sqliteTable("interviews", {
    id: text("id").primaryKey(),
    conductedBy: text("conducted_by").notNull(),
    /** 'draft' | 'completed' | 'discarded' */
    status: text("status").notNull().default('draft'),
    /** 'standalone' | 'profile' (Phase 2: 'form' | 'animal') */
    sourceKind: text("source_kind").notNull(),
    sourceId: text("source_id"),
    prepJson: text("prep_json"),
    answersJson: text("answers_json"),
    candidateIdsJson: text("candidate_ids_json"),
    adopterId: text("adopter_id"),
    eventId: text("event_id"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    completedAt: integer("completed_at", { mode: "timestamp" }),
    /** JSON Record<`${candidateId}:${fact}`, number>: verify calls spent (budget in interviews.ts). */
    verifyCountsJson: text("verify_counts_json"),
}, (table) => ({
    oneProfileDraftIdx: uniqueIndex("idx_interviews_one_profile_draft").on(table.conductedBy, table.sourceId).where(sql`status = 'draft' AND source_kind = 'profile'`),
    draftsIdx: index("idx_interviews_drafts").on(table.conductedBy, table.status),
    adopterIdx: index("idx_interviews_adopter").on(table.adopterId),
    eventIdx: index("idx_interviews_event").on(table.eventId),
}));

export const adoptions = sqliteTable("adoptions", {
    id: text("id").primaryKey(),
    adopterId: text("adopter_id"), // Nullable for "Available" animals not yet linked
    animalName: text("animal_name"),
    species: text("species"), // cat, dog, etc
    details: text("details"),
    status: text("status"), // completed, failed, etc
    rating: integer("rating"),
    comments: text("comments"),
    date: integer("date", { mode: "timestamp" }),
    addedBy: text("added_by").default("anonymous"),
    onBehalfOf: text("on_behalf_of"), // Name of person this was recorded for
    recordType: text("record_type").default("adoption"), // adoption, adoption_request, observation, follow_up, returned_pet, available, foster
    deliveredToHome: integer("delivered_to_home"), // 1 if pet was delivered to adopter's home
    verifiedAddress: text("verified_address"), // Snapshot of verified address at time of adoption
    identityVerified: integer("identity_verified"), // 1 if adopter identity was verified during this adoption
    sourceUrl: text("source_url"), // Link to original post/source for this specific record
    age: text("age"), // Approximate age (e.g., "2 años", "3 meses") — DEPRECATED, prefer estimatedBirthDate
    estimatedBirthDate: integer("estimated_birth_date", { mode: "timestamp" }), // Computed from age input
    neutered: integer("neutered"), // 1 if neutered/spayed, 0 or null if not
    sex: text("sex"), // macho, hembra
    color: text("color"), // Color/markings description
    microchip: text("microchip"), // Microchip number if available
    /** v2.56.128: projected from `animals.listed`. NULL for adopter-event rows,
     *  which are not animals and are never in the catalogue. */
    listed: integer("listed"),
    /** 0085: 1 when the active placement has a signed contract in private storage (the key itself is never projected). */
    hasContract: integer("has_contract"),
});

// ============================================================================
// NORMALIZED MODEL (replaces the overloaded `adoptions` table)
// See .agents/plans/animals-placements-normalization.md. `adoptions` conflated
// three concepts; these split them cleanly:
//   - animals        : physical identity + inventory status
//   - placements     : custody spans (animal↔adopter, foster/adoption, start/end)
//   - adopterEvents  : adopter-scoped activity (observation, request, follow-up, return)
// Migration preserves ids: each old adoptions.id becomes an animals.id (for
// available/foster/adoption rows) OR an adopter_events.id (for the 4 event types),
// so existing refs (contractInvitations.animalId, adopterImages.adoptionId,
// formSubmissions.selectedAnimalId, piiAccessRequests.activityId) keep resolving.
// ============================================================================

// Physical animal identity + inventory status. One row per animal.
// Current placement is DERIVED (placements WHERE animalId=? AND endedAt IS NULL) —
// no denormalized pointer (avoids a mutable-sync obligation).
export const animals = sqliteTable("animals", {
    id: text("id").primaryKey(), // Preserves the originating adoptions.id
    name: text("name"), // was animal_name
    species: text("species"),
    details: text("details"),
    age: text("age"), // legacy free-text; prefer estimatedBirthDate
    estimatedBirthDate: integer("estimated_birth_date", { mode: "timestamp" }),
    neutered: integer("neutered"),
    sex: text("sex"),
    color: text("color"),
    microchip: text("microchip"),
    sourceUrl: text("source_url"), // Original post/source for the animal
    /** v2.56.128: the rescuer's switch for the PUBLIC catalogue. NULL = listed
     *  (every animal that existed before the switch), 0 = the rescuer took it
     *  out — under treatment, already promised, not ready. It is not a state
     *  of the animal: adopting it out is what ends a listing, this only hides
     *  one. See docs/photo-scopes.md for the other half of "who can see it". */
    listed: integer("listed"),
    addedBy: text("added_by").default("anonymous"), // Rescuer who owns it
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    updatedBy: text("updated_by"), // v2.56.16: actor of the last ficha edit (NULL = never edited)
    deletedAt: integer("deleted_at", { mode: "timestamp" }), // Soft delete
}, (table) => ({
    addedByIdx: index("idx_animals_added_by").on(table.addedBy),
}));

// Custody spans: an animal held by an adopter as foster or adoption. Active
// placement has endedAt IS NULL; ended rows ARE the custody history (subsumes the
// interim animal_placements ledger). A move closes the prior span (set endedAt)
// and inserts a new active one.
export const placements = sqliteTable("placements", {
    id: text("id").primaryKey(), // NEW id (not preserved from adoptions)
    animalId: text("animal_id").notNull(), // → animals.id
    adopterId: text("adopter_id").notNull(), // → adopters.id (the foster home / adopter)
    recordType: text("record_type").notNull(), // 'foster' | 'adoption'
    startedAt: integer("started_at", { mode: "timestamp" }), // was adoptions.date
    endedAt: integer("ended_at", { mode: "timestamp" }), // NULL = active/current
    rating: integer("rating"),
    status: text("status"),
    deliveredToHome: integer("delivered_to_home"),
    verifiedAddress: text("verified_address"),
    identityVerified: integer("identity_verified"),
    onBehalfOf: text("on_behalf_of"),
    comments: text("comments"), // contract screenshot JSON etc.
    // 0085: private-storage key of the signed contract (src/lib/contractStorage.ts). Server-written only — never from `comments`.
    contractKey: text("contract_key"),
    contractSha256: text("contract_sha256"),
    sourceUrl: text("source_url"),
    recordedBy: text("recorded_by").default("anonymous"),
    /** v2.56.126: the address of this adoption's shared health record. Random
     *  and per-placement, so a later adoption of the same animal mints a new
     *  one and the previous family's link stays dead. Never derived from the
     *  animal id — that id is public, and 60 of the placement ids are. */
    healthToken: text("health_token"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    animalIdx: index("idx_placements_animal").on(table.animalId),
    adopterIdx: index("idx_placements_adopter").on(table.adopterId),
    activeIdx: index("idx_placements_active").on(table.animalId, table.endedAt),
    // At most ONE active placement per animal (drizzle/0078). Two people
    // assigning the same animal at once: the second insert fails here, and
    // the app maps it to «… ya tiene una adopción o tránsito activo».
    oneActiveIdx: uniqueIndex("idx_placements_one_active").on(table.animalId).where(sql`ended_at IS NULL`),
}));

// Adopter-scoped activity that is NOT a custody placement: observations and
// adoption requests (no specific animal) + follow-ups / returns (reference a prior
// placement/animal). Preserves the originating adoptions.id.
export const adopterEvents = sqliteTable("adopter_events", {
    id: text("id").primaryKey(), // Preserves the originating adoptions.id
    adopterId: text("adopter_id").notNull(),
    eventType: text("event_type").notNull(), // 'observation' | 'adoption_request' | 'follow_up' | 'returned_pet'
    animalId: text("animal_id"), // NULL for observation/adoption_request
    placementId: text("placement_id"), // NULL unless follow_up/returned_pet references a placement
    animalName: text("animal_name"), // denormalized name for follow_up/returned_pet (references an animal, possibly not in inventory)
    species: text("species"), // for adoption_request
    status: text("status"), // legacy free-text status carried from adoptions (vestigial, never filtered)
    rating: integer("rating"),
    details: text("details"),
    date: integer("date", { mode: "timestamp" }),
    onBehalfOf: text("on_behalf_of"),
    sourceUrl: text("source_url"),
    recordedBy: text("recorded_by").default("anonymous"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    // v2.55.16 (followups): the projected slot this event satisfies (exact-match
    // pass) + the follow-up's classification (adaptation | vaccination | neuter |
    // vet_visit — FOLLOWUP_SUBTYPES; same set for adoption and transit; NULL on
    // legacy rows and non-follow_up events).
    followupKey: text("followup_key"),
    followupSubtype: text("followup_subtype"),
    // Moderation: when set, this note was reviewed as a FALSE POSITIVE in the
    // "Contacto en notas" data-quality report and is excluded from it. Cleared
    // when the note is edited so a materially changed note is re-reviewed. See
    // src/app/actions/dataQuality.ts.
    piiDismissedAt: integer("pii_dismissed_at", { mode: "timestamp" }),
    // Content hash (notePii.noteHash) of the note AT dismissal — the report
    // suppresses the row only while the current note still hashes to this, so any
    // later edit through any write path auto-re-surfaces it. Content-bound, not
    // event-id-bound (fixes hiding PII added after a dismissal).
    piiDismissedHash: text("pii_dismissed_hash"),
}, (table) => ({
    adopterIdx: index("idx_events_adopter").on(table.adopterId),
    animalIdx: index("idx_events_animal").on(table.animalId),
}));

// Animal-scoped care log (v2.55.15): vaccinations, dewormings, vet visits,
// neuter, free notes. Adopter-less by design — care happens in rescue, transit
// AND adoption, so these can't live in adopter_events (adopterId NOT NULL and
// every read path assumes adopter scope). The animal timeline unions these with
// placements + animal-linked adopter_events. `followup_key` links a record to
// the projected follow-up slot it satisfies (populated from v2.55.16).
export const animalEvents = sqliteTable("animal_events", {
    id: text("id").primaryKey(),
    animalId: text("animal_id").notNull(), // → animals.id
    eventType: text("event_type").notNull(), // ANIMAL_EVENT_TYPES: 'vaccination' | 'deworming' | 'vet_visit' | 'neuter' | 'note'
    date: integer("date", { mode: "timestamp" }),
    details: text("details"),
    followupKey: text("followup_key"), // projected-slot key this satisfies (nullable)
    placementId: text("placement_id"), // optional placement context when logged from a slot
    recordedBy: text("recorded_by").default("anonymous"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    animalIdx: index("idx_animal_events_animal").on(table.animalId, table.date),
}));

// Adopter Stats - Track analytics events (search hits, profile views)
// Note: adoption/request counts come from the adoptions table, not from stats events
export const adopterStats = sqliteTable("adopter_stats", {
    id: text("id").primaryKey(),
    adopterId: text("adopter_id").notNull(),
    eventType: text("event_type").notNull(), // search_hit, profile_view
    userId: text("user_id"), // Actor email — null for anonymous/legacy events
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    adopterIdx: index("idx_stats_adopter").on(table.adopterId),
    createdIdx: index("idx_stats_created").on(table.createdAt),
    userIdx: index("idx_stats_user").on(table.userId),
}));

// App Config - Admin-configurable settings
export const appConfig = sqliteTable("app_config", {
    key: text("key").primaryKey(),
    value: text("value").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    updatedBy: text("updated_by"),
});

// Duplicate Detection - Token index for finding duplicate adopters
export const duplicateTokens = sqliteTable("duplicate_tokens", {
    id: text("id").primaryKey(),
    adopterId: text("adopter_id").notNull(),
    tokenType: text("token_type").notNull(), // name_full, name_word, phone, phone_suffix, email, social, address_word, source_url
    tokenValue: text("token_value").notNull(),
}, (table) => ({
    tokenIdx: index("idx_dup_token").on(table.tokenType, table.tokenValue),
    adopterIdx: index("idx_dup_adopter").on(table.adopterId),
}));

// Duplicate Detection - Pre-computed candidate pairs
export const duplicateCandidates = sqliteTable("duplicate_candidates", {
    id: text("id").primaryKey(),
    adopter1Id: text("adopter1_id").notNull(),
    adopter2Id: text("adopter2_id").notNull(),
    matchTypes: text("match_types").notNull(), // JSON array: ["phone","name_word"]
    matchValues: text("match_values"),          // JSON: {"phone":"1155234567","name_word":["garcia"]}
    score: integer("score").notNull(),
    confidence: text("confidence").notNull(),   // high, medium, low
    status: text("status").default("pending"),  // pending, dismissed, merged
    detectedAt: integer("detected_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    resolvedAt: integer("resolved_at", { mode: "timestamp" }),
    resolvedBy: text("resolved_by"),
}, (table) => ({
    pairIdx: index("idx_dup_candidates_pair").on(table.adopter1Id, table.adopter2Id),
    secondIdx: index("idx_dup_candidates_second").on(table.adopter2Id),
}));

// Data Requests - Track ARCO rights requests and inaccuracy reports
export const dataRequests = sqliteTable("data_requests", {
    id: text("id").primaryKey(),
    adopterId: text("adopter_id"), // Nullable — may be a general request
    requesterName: text("requester_name").notNull(),
    requesterEmail: text("requester_email"),
    requestType: text("request_type").notNull().default("inaccuracy"), // inaccuracy, access, rectification, deletion
    details: text("details"),
    status: text("status").notNull().default("pending"), // pending, resolved, rejected
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    resolvedAt: integer("resolved_at", { mode: "timestamp" }),
    resolvedBy: text("resolved_by"),
});

// ── PII Access Gating ────────────────────────────────────────────
// Behind the ENABLE_PII_ACCESS_GATING flag. Both tables are additive and
// unused until the flag is enabled. A non-owner viewer who needs an adopter's
// contact details files a request; the record owner / an editor / an admin
// approves or denies it.

// pii_access_requests — a viewer's request to see an adopter's contact info.
export const piiAccessRequests = sqliteTable("pii_access_requests", {
    id: text("id").primaryKey(),
    adopterId: text("adopter_id").notNull(),
    requesterEmail: text("requester_email").notNull(),
    justification: text("justification"),
    // The adoptions row that triggered the request, when activity-driven.
    activityId: text("activity_id"),
    status: text("status").notNull().default("pending"), // pending, approved, denied
    resolvedByEmail: text("resolved_by_email"),
    resolvedAt: integer("resolved_at", { mode: "timestamp" }),
    resolutionNote: text("resolution_note"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    adopterStatusIdx: index("idx_pii_req_adopter_status").on(table.adopterId, table.status),
    requesterStatusIdx: index("idx_pii_req_requester_status").on(table.requesterEmail, table.status),
}));

// merge_requests — a rescuer asks the owner of a duplicate profile to merge two
// adopters. `primaryId` (older) survives; `secondaryId` (newer) is absorbed.
// `ownerEmail` NULL = no real owner, so admins decide.
export const mergeRequests = sqliteTable("merge_requests", {
    id: text("id").primaryKey(),
    primaryId: text("primary_id").notNull(),
    secondaryId: text("secondary_id").notNull(),
    candidateId: text("candidate_id"),
    flagId: text("flag_id"),
    requesterEmail: text("requester_email").notNull(),
    ownerEmail: text("owner_email"),
    status: text("status").notNull().default("pending"), // pending, accepted, declined, cancelled, admin_approved, admin_declined, closed
    resolvedByEmail: text("resolved_by_email"),
    resolvedAt: integer("resolved_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    // 1 = a request to the admins after the owner rejected the pair (D49, drizzle/0095).
    dispute: integer("dispute").notNull().default(0),
}, (table) => ({
    statusCreatedIdx: index("idx_merge_req_status_created").on(table.status, table.createdAt),
    requesterIdx: index("idx_merge_req_requester").on(table.requesterEmail, table.status),
    ownerIdx: index("idx_merge_req_owner").on(table.ownerEmail, table.status),
    pairIdx: index("idx_merge_req_pair").on(table.primaryId, table.secondaryId, table.status),
}));

// merge_disputes — «No es la misma persona» on a merge that already happened
// (D50, drizzle/0095). `audit_id` is the merge's audit_log row (the handle
// unmergeAdopters takes). status: open | kept | undone; one open per merge.
export const mergeDisputes = sqliteTable("merge_disputes", {
    id: text("id").primaryKey(),
    auditId: text("audit_id").notNull(),
    survivorId: text("survivor_id").notNull(),
    absorbedId: text("absorbed_id").notNull(),
    raisedBy: text("raised_by").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    status: text("status").notNull().default("open"),
    resolvedBy: text("resolved_by"),
    resolvedAt: integer("resolved_at", { mode: "timestamp" }),
}, (table) => ({
    openAuditIdx: uniqueIndex("idx_merge_disputes_open_audit").on(table.auditId).where(sql`status = 'open'`),
    auditIdx: index("idx_merge_disputes_audit").on(table.auditId),
    statusCreatedIdx: index("idx_merge_disputes_status_created").on(table.status, table.createdAt),
}));

// pending_pair_hidden — a viewer hid a duplicate pair from their «Pendientes de revisar»
// list (D27). `pair_key` is pairKey(aId, bId) from src/domain/dedupPair.ts.
export const pendingPairHidden = sqliteTable("pending_pair_hidden", {
    viewerEmail: text("viewer_email").notNull(),
    pairKey: text("pair_key").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    pk: primaryKey({ columns: [table.viewerEmail, table.pairKey] }),
}));

// pair_unsure — «No sé» on a form's «¿Es la misma persona?» (Jon 2026-11-12, drizzle/0109). One row per
// pair (pairKey: sorted ids, so it survives the Scan rebuilding duplicate_candidates) and per rescuer who
// answered it. The pair stays pending; the answer counts for the asker's group only. `withdrawn` = 1 after
// «Cambiar mi respuesta» (the row stays, so answering again doesn't ask the other side again at once);
// `askedAt` = when the other side was last asked. Rows go once the pair is settled as two people.
export const pairUnsure = sqliteTable("pair_unsure", {
    pairKey: text("pair_key").notNull(),
    askerEmail: text("asker_email").notNull(),
    answeredAt: integer("answered_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    askedAt: integer("asked_at", { mode: "timestamp" }),
    withdrawn: integer("withdrawn").notNull().default(0),
    /** Who on the other side answered «Sí» (a join request or a join): the asker was told. */
    sameBy: text("same_by"),
}, (table) => ({
    pk: primaryKey({ columns: [table.pairKey, table.askerEmail] }),
}));

// household_links — a household member with their own profile (D44, drizzle/0094).
// The reverse index behind «Convive con»; the host's household_members JSON stays
// the source of truth (a row shows only while the member still points here).
// hidden_at/hidden_by: written by the withdrawn D47 («Quitar de mi perfil» forked
// the fact per side); no longer read or written — a row hidden then reads as live.
export const householdLinks = sqliteTable("household_links", {
    id: text("id").primaryKey(),
    hostAdopterId: text("host_adopter_id").notNull(),
    linkedAdopterId: text("linked_adopter_id").notNull(),
    memberId: text("member_id").notNull(),
    createdBy: text("created_by"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    hiddenAt: integer("hidden_at", { mode: "timestamp" }),
    hiddenBy: text("hidden_by"),
}, (table) => ({
    hostMemberIdx: uniqueIndex("idx_household_links_host_member").on(table.hostAdopterId, table.memberId),
    hostIdx: index("idx_household_links_host").on(table.hostAdopterId),
    linkedIdx: index("idx_household_links_linked").on(table.linkedAdopterId),
}));

// household_link_corrections — «No convive» (D48, drizzle/0095): the linked
// profile's owner team (or an admin) said the person does not live with the
// host; the member and its link were removed. Re-adding the same person to
// the same host afterwards is a dispute (admins are told). Follows merges like
// the links. member_snapshot: the removed member's JSON, for an admin to put
// back if the correction was wrong (PII — never logged).
export const householdLinkCorrections = sqliteTable("household_link_corrections", {
    id: text("id").primaryKey(),
    hostAdopterId: text("host_adopter_id").notNull(),
    linkedAdopterId: text("linked_adopter_id").notNull(),
    memberId: text("member_id"),
    memberSnapshot: text("member_snapshot"),
    correctedBy: text("corrected_by").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    pairIdx: index("idx_household_link_corrections_pair").on(table.hostAdopterId, table.linkedAdopterId),
    linkedIdx: index("idx_household_link_corrections_linked").on(table.linkedAdopterId),
}));

// households / household_memberships / household_corrections — households as
// profiles (drizzle/0096). A household is a group of adopter profiles; the
// memberships are the only record of who lives with whom. relationship is
// relative to relativeToAdopterId; giftRecipient marks a gift household;
// sourceKey names where the membership came from (inline:{hostId}:{memberId},
// link:{linkId}, form-{submissionId}-{i}, interview:{id}:{i},
// import:{batch}:{row}). A correction («No vive acá», D48) is remembered per
// (household, person); snapshot is the removed membership row (JSON).
// Reads and writes: src/lib/households.ts. Rules: src/domain/households.ts.
export const households = sqliteTable("households", {
    id: text("id").primaryKey(),
    createdBy: text("created_by"),
    createdAt: integer("created_at", { mode: "timestamp" }),
});

export const householdMemberships = sqliteTable("household_memberships", {
    id: text("id").primaryKey(),
    householdId: text("household_id").notNull(),
    adopterId: text("adopter_id").notNull(),
    relationship: text("relationship").notNull().default("unknown"),
    relativeToAdopterId: text("relative_to_adopter_id"),
    giftRecipient: integer("gift_recipient").notNull().default(0),
    addedBy: text("added_by"),
    addedAt: integer("added_at", { mode: "timestamp" }).notNull(),
    sourceKey: text("source_key"),
    /** When the add's record (history, notices, dispute check) was claimed — compare-and-set (0097). */
    recordedAt: integer("recorded_at", { mode: "timestamp" }),
}, (table) => ({
    pairIdx: uniqueIndex("idx_household_memberships_pair").on(table.householdId, table.adopterId),
    adopterIdx: index("idx_household_memberships_adopter").on(table.adopterId),
    householdIdx: index("idx_household_memberships_household").on(table.householdId),
    // 0098: unique when set — two runs of one source can never place a person twice.
    sourceKeyIdx: uniqueIndex("idx_household_memberships_source_key").on(table.sourceKey).where(sql`source_key IS NOT NULL`),
}));

export const householdCorrections = sqliteTable("household_corrections", {
    id: text("id").primaryKey(),
    householdId: text("household_id").notNull(),
    adopterId: text("adopter_id").notNull(),
    correctedBy: text("corrected_by").notNull(),
    correctedAt: integer("corrected_at", { mode: "timestamp" }).notNull(),
    snapshot: text("snapshot"),
}, (table) => ({
    pairIdx: index("idx_household_corrections_pair").on(table.householdId, table.adopterId),
    adopterIdx: index("idx_household_corrections_adopter").on(table.adopterId),
}));

// household_conversions — the conversion ledger (drizzle/0099, Task 7): one row
// per inline member (inline:{hostId}:{memberId}), household_links row
// (link:{linkId}) or «No convive» correction (correction:{id}) the conversion
// handled, written with the membership it produced and never deleted — a row
// here is what "converted" means (a membership removed since must not come
// back from the old JSON). src/lib/householdConversion.ts. No PII.
export const householdConversions = sqliteTable("household_conversions", {
    sourceKey: text("source_key").primaryKey(),
    hostAdopterId: text("host_adopter_id").notNull(),
    memberId: text("member_id"),
    linkId: text("link_id"),
    outcome: text("outcome").notNull(), // 'converted' | 'skipped'
    reason: text("reason"),
    fingerprint: text("fingerprint"),
    contactRefs: text("contact_refs"), // JSON string[]: entry refs of the member's contacts carried over
    householdId: text("household_id"),
    membershipId: text("membership_id"),
    profileId: text("profile_id"),
    createdProfile: integer("created_profile").notNull().default(0),
    ownerEmail: text("owner_email"),
    actor: text("actor"),
    convertedAt: integer("converted_at", { mode: "timestamp" }).notNull(),
}, (table) => ({
    hostIdx: index("idx_household_conversions_host").on(table.hostAdopterId),
    profileIdx: index("idx_household_conversions_profile").on(table.profileId),
}));

// pii_access_grants — the access facts. A live (non-revoked) row means
// `grantee_email` can see some/all of `adopter_id`'s contact info.
//   scope='entry'       — one entry, unlocked by a search match.
//   scope='all_contact' — every contact field, unlocked by an approved request.
export const piiAccessGrants = sqliteTable("pii_access_grants", {
    id: text("id").primaryKey(),
    adopterId: text("adopter_id").notNull(),
    granteeEmail: text("grantee_email").notNull(),
    scope: text("scope").notNull(), // all_contact, entry
    // For scope='entry': hash of the normalized matched value (never raw PII).
    entryRef: text("entry_ref"),
    origin: text("origin").notNull(), // search_match, request
    requestId: text("request_id"), // links the pii_access_requests row, when origin='request'
    grantedByEmail: text("granted_by_email").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    revokedAt: integer("revoked_at", { mode: "timestamp" }),
    revokedByEmail: text("revoked_by_email"),
}, (table) => ({
    granteeAdopterIdx: index("idx_pii_grant_grantee_adopter").on(table.granteeEmail, table.adopterId),
}));



// Auth.js Tables
import type { AdapterAccount } from "next-auth/adapters";
import { primaryKey } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("user", {
    id: text("id")
        .primaryKey()
        .$defaultFn(() => crypto.randomUUID()),
    name: text("name"),
    email: text("email").notNull(),
    emailVerified: integer("emailVerified", { mode: "timestamp_ms" }),
    image: text("image"),
    // The Google OAuth-provided display name, kept in sync on every sign-in
    // (v2.18.6). Separate from `name` so the admin oversight UI can show
    // both "display name" (customizable via /settings) AND "Google account
    // name" when they differ. See lib/audit.ts:ensureUserProfile and
    // migration 0047.
    googleName: text("google_name"),
}, (table) => ({
    // Both login methods (Google OAuth, email OTP) resolve accounts by
    // email with LIMIT 1 — a duplicate row would split one person across
    // providers (migration 0066).
    emailUnique: uniqueIndex("idx_user_email_unique").on(table.email),
}));

export const accounts = sqliteTable(
    "account",
    {
        userId: text("userId")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        type: text("type").$type<AdapterAccount["type"]>().notNull(),
        provider: text("provider").notNull(),
        providerAccountId: text("providerAccountId").notNull(),
        refresh_token: text("refresh_token"),
        access_token: text("access_token"),
        expires_at: integer("expires_at"),
        token_type: text("token_type"),
        scope: text("scope"),
        id_token: text("id_token"),
        session_state: text("session_state"),
    },
    (account) => ({
        compoundKey: primaryKey({
            columns: [account.provider, account.providerAccountId],
        }),
    })
);

export const sessions = sqliteTable("session", {
    sessionToken: text("sessionToken").primaryKey(),
    userId: text("userId")
        .notNull()
        .references(() => users.id, { onDelete: "cascade" }),
    expires: integer("expires", { mode: "timestamp_ms" }).notNull(),
});

export const verificationTokens = sqliteTable(
    "verificationToken",
    {
        identifier: text("identifier").notNull(),
        token: text("token").notNull(),
        expires: integer("expires", { mode: "timestamp_ms" }).notNull(),
    },
    (vt) => ({
        compoundKey: primaryKey({ columns: [vt.identifier, vt.token] }),
    })
);

// Email OTP login codes (migration 0065). Single-use 6-digit codes for the
// `email-otp` Credentials provider; codeHash is HMAC-SHA-256 keyed with
// AUTH_SECRET (never the plaintext code). Rows are short-lived: retired
// (consumedAt set) on success or when a newer code is requested, and purged
// after 24h opportunistically by requestEmailOtp. requestIp exists only for
// per-IP rate limiting and leaves with the row. NOT the Auth.js
// verificationToken table above — that one has no attempts counter and stays
// unused.
export const emailOtpCodes = sqliteTable("email_otp_codes", {
    id: text("id").primaryKey(),
    email: text("email").notNull(), // normalized: trim + lowercase
    codeHash: text("code_hash").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
    requestIp: text("request_ip"),
}, (table) => ({
    emailCreatedIdx: index("idx_email_otp_email_created").on(table.email, table.createdAt),
    ipCreatedIdx: index("idx_email_otp_ip_created").on(table.requestIp, table.createdAt),
}));

export const userProfiles = sqliteTable("user_profiles", {
    userId: text("user_id").primaryKey(),
    // organization: text("organization") — DEPRECATED & DROPPED in v2.12.1-34 (migration 0037).
    // Real org membership lives in `organizations` + `org_members` tables. The legacy
    // column was a free-text annotation only the admin form ever wrote to and was never
    // synced with the user-facing /organizations system.
    role: text("role").default("viewer"), // viewer, contributor, admin
    notes: text("notes"),
    commsOptIn: integer("comms_opt_in").default(0),
    country: text("country"), // ISO 3166-1 alpha-2 (e.g. AR, US, MX) — auto-detected via CF-IPCountry
    countryConfirmed: integer("country_confirmed").default(0), // 1 if user has confirmed their country
    province: text("province"), // Region/state name (e.g. "Buenos Aires") — auto-detected via cf-region
    provinceCode: text("province_code"), // ISO subdivision code (e.g. "B") — auto-detected via cf-region-code
    city: text("city"), // City name (e.g. "La Plata") — auto-detected via cf-ipcity
    timezone: text("timezone"), // IANA timezone (e.g. "America/Argentina/Buenos_Aires") — via cf-timezone
    lastActiveAt: integer("last_active_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    // v2.55.16 (followups): per-user schedule + message-template overrides —
    // FollowupSettings JSON (src/domain/followups.ts), NULL = defaults. Read
    // whole, never queried by field (the reminder Worker joins user→profile).
    followupSettings: text("followup_settings"),
    // Email notification preferences — EmailPrefs JSON, NULL = defaults.
    emailPrefs: text("email_prefs"),
    // «Avisame de cambios hechos por:» (src/domain/teamChangeAudience.ts):
    // NULL/'outside' = other rescuers only (default), 'team' = also my team. Bell and email.
    profileChangesFrom: text("profile_changes_from"),
    // «Formularios, contratos y controles de:» (src/domain/animalNotices.ts): NULL/'team' = the
    // whole team's animals (default), 'mine' = only the animals I added. Bell and email. Migration 0107.
    animalsScope: text("animals_scope"),
    // Adopter-login gate re-run on live sessions (migration 0111, src/lib/sessionGate.ts):
    // when it last ran for this person, and whether it said «blocked» (1 = signed out on the next request).
    gateCheckedAt: integer("gate_checked_at", { mode: "timestamp_ms" }),
    gateBlocked: integer("gate_blocked").notNull().default(0),
    // Mis adoptantes: the filters this person pinned onto the main screen — JSON array of
    // FilterKey (src/domain/adopterListView.ts), at most PIN_MAX. NULL = the defaults.
    adopterListPins: text("adopter_list_pins"),
    // Homepage modules: what the person hid (the «Para empezar» card) —
    // Unused since 2.58.28 (the homepage «Ocultar» was removed). Kept: migration 0102 already ran on staging.
    homePrefs: text("home_prefs"),
    // UI language the person chose (es | en | pt); NULL = unknown -> emails go out in es.
    locale: text("locale"),
    // Legal
    termsAcceptedAt: integer("terms_accepted_at", { mode: "timestamp" }), // Unix timestamp when T&C were accepted
    termsVersion: integer("terms_version"), // Version of T&C accepted (matches CURRENT_TERMS_VERSION)
    // v2.14.10: shareable handle for the public /user/[handle] showcase URL.
    // Kebab-cased, integer suffix on collision (no hash). Auto-assigned by
    // ensureUserProfile() on first sign-in via generateUniqueSlug(); stable thereafter.
    handle: text("handle").unique(),
    // Custom adoption docs (2026-09): which owner's settings this user's public
    // form/contract read from. NULL|'self' = own adoption_doc_settings row;
    // 'org:<orgId>' = the named organization's row. See
    // docs/superpowers/specs/2026-09-29-custom-adoption-docs-design.md §1.3.
    adoptionDocsSource: text("adoption_docs_source"),
});

export const auditLog = sqliteTable("audit_log", {
    id: text("id").primaryKey(),
    userId: text("user_id"),
    userEmail: text("user_email"),
    action: text("action").notNull(),
    target: text("target"),
    details: text("details"), // JSON string
    device: text("device"),
    isPWA: integer("is_pwa").default(0),
    ipAddress: text("ip_address"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    userIdx: index("idx_audit_user").on(table.userId),
    actionIdx: index("idx_audit_action").on(table.action),
    createdIdx: index("idx_audit_created").on(table.createdAt),
}));

// Spreadsheet-import audit — a run header (written when the import starts, so an
// abandoned run is still visible) plus its per-row items (written at the end).
// Admin-only view at /admin/imports.
export const importRuns = sqliteTable("import_runs", {
    id: text("id").primaryKey(),                 // runId (client-generated)
    actorEmail: text("actor_email"),             // resolved server-side, not trusted from the client
    source: text("source"),                      // spreadsheet filename
    total: integer("total").default(0),          // rows the run set out to import
    createdCount: integer("created_count").default(0),
    updatedCount: integer("updated_count").default(0),
    skippedCount: integer("skipped_count").default(0),
    failedCount: integer("failed_count").default(0),
    status: text("status").notNull().default("running"), // 'running' | 'completed'
    startedAt: integer("started_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    finishedAt: integer("finished_at", { mode: "timestamp" }),
}, (table) => ({
    actorIdx: index("idx_import_runs_actor").on(table.actorEmail),
    startedIdx: index("idx_import_runs_started").on(table.startedAt),
}));

export const importRunItems = sqliteTable("import_run_items", {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    rowIndex: integer("row_index"),              // source-row number (1-based, for the admin view)
    adopterId: text("adopter_id"),               // the created/updated record (null for skip/fail)
    adopterName: text("adopter_name"),
    action: text("action"),                      // 'create' | 'upsert' | 'skip'
    status: text("status"),                      // 'created' | 'updated' | 'skipped' | 'failed'
    matchedAdopterId: text("matched_adopter_id"),        // the existing record it matched (null if none)
    matchedAdopterName: text("matched_adopter_name"),
    matchConfidence: integer("match_confidence"),        // relevancePercent 0–100
    message: text("message"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    runIdx: index("idx_import_run_items_run").on(table.runId),
}));

// In-App Notifications
export const notifications = sqliteTable("notifications", {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(), // recipient email
    type: text("type").notNull().default("contract_result"), // contract_result, system, etc.
    title: text("title").notNull(),
    body: text("body").notNull(),
    url: text("url"), // link to results page
    icon: text("icon").default("📋"),
    read: integer("read").default(0), // 0=unread, 1=read
    dismissed: integer("dismissed").default(0), // 0=active, 1=dismissed/archived
    metadata: text("metadata"), // JSON blob (match count, animal name, etc.)
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    expiresAt: integer("expires_at", { mode: "timestamp" }),
    emailedAt: integer("emailed_at", { mode: "timestamp" }), // NULL = not (yet) emailed
}, (table) => ({
    userIdx: index("idx_notif_user").on(table.userId, table.read, table.createdAt),
    typeIdx: index("idx_notif_type").on(table.type, table.createdAt),
}));

// «Te escribió» on the pair (2026-11-11, migration 0108): one row per message sent
// with «Escribirle a …» on a merge request. Shown in the open pair in «Pendientes de
// revisar» to everyone who sees that pair; the body is never logged.
export const pairMessages = sqliteTable("pair_messages", {
    id: text("id").primaryKey(),
    requestId: text("request_id").notNull(), // merge_requests.id
    senderEmail: text("sender_email").notNull(),
    senderName: text("sender_name"), // display name at send time
    body: text("body").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    requestIdx: index("idx_pair_messages_request").on(table.requestId, table.createdAt),
}));

// User-submitted error reports from /auth-error (v2.14.9-14). The page hides
// the real reason behind "Ocurrió un error inesperado" and includes a
// "Report this problem" form — real apps have those, so the form makes the
// deception more credible. Admins read what blocked users said via the same
// /admin/blocked-logins page (separate table, correlated by time + IP).
//
// No FK to user/session because the user is unauthenticated at this point.
// Correlation to a specific blocked attempt is manual (admin eyeballs the
// timestamp).
export const errorReports = sqliteTable("error_reports", {
    id: text("id").primaryKey(),
    email: text("email"),       // optional — user may or may not fill it
    message: text("message"),   // optional — user may submit empty
    userAgent: text("user_agent"),
    ipHash: text("ip_hash"),    // truncated/hashed CF-Connecting-IP (privacy)
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`).notNull(),
}, (table) => ({
    createdIdx: index("idx_error_reports_created").on(table.createdAt),
}));

// Blocked sign-in attempts — written when an OAuth login is rejected by the
// adopter-login gate (v2.14.9-14). Admins view historical attempts at
// /admin/blocked-logins. We deliberately keep this separate from notifications
// because notifications are dismissable/read-state per-admin; blocked-logins
// is the immutable audit trail of "someone tried, here's why we said no."
export const blockedLogins = sqliteTable("blocked_logins", {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    attemptedAt: integer("attempted_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`).notNull(),
    matchedAdopterIds: text("matched_adopter_ids").notNull(), // JSON array of adopter IDs
    reason: text("reason").notNull(), // 'low_rating' | 'too_many_adoptions' | 'too_many_requests' | composite
    matchedSummary: text("matched_summary"), // JSON snapshot: name, avgRating, addedBy, lastChangedBy per match
}, (table) => ({
    attemptedIdx: index("idx_blocked_attempted").on(table.attemptedAt),
    emailIdx: index("idx_blocked_email").on(table.email),
}));

// PetShield Form Submissions
export const formSubmissions = sqliteTable("form_submissions", {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),          // Who shared the form (rescuer email)
    // Step 2: Identity
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    address: text("address"),
    // Step 3: Geolocation
    latitude: text("latitude"),
    longitude: text("longitude"),
    // Step 4: Selfie
    selfieUrl: text("selfie_url"),              // R2 URL after upload
    selfieKey: text("selfie_key"),              // 0086: private-storage key (src/lib/contractStorage.ts); server-written only
    photoKeys: text("photo_keys"),              // 0087: JSON [{ kind, key }] form photos in private storage; server-written only
    // Step 5: Species & Life Stage
    species: text("species"),                    // dog, cat, both, other
    lifeStage: text("life_stage"),               // puppy, young, senior, none
    specialNeeds: integer("special_needs").default(0),
    // Step 6: Intent
    intent: text("intent"),                      // self, gift
    // Step 7: Household
    household: text("household"),                // JSON array: ["children","pets","outdoor","presence"]
    // All answers as JSON (future-proof)
    answersJson: text("answers_json"),           // Full JSON blob of all form answers
    // Metadata
    status: text("status").default("pending"),   // pending, reviewed, linked
    linkedAdopterId: text("linked_adopter_id"),  // Set when rescuer links to profile
    // v2.56.129: the profile auto-created from this submission. Never
    // re-pointed, so linkedAdopterId === autoAdopterId means "still on the new
    // profile" and anything else means the rescuer chose an existing one
    // (src/domain/formLink.ts). Null when auto-create failed or predates it.
    autoAdopterId: text("auto_adopter_id"),
    notificationId: text("notification_id"),     // Back-reference to notification
    // v2.14.10: when the form was launched from the public showcase
    // (`/animal/[id]` → "Adoptar"), this captures which animal the
    // applicant selected. Lets the rescuer's notification + UI show
    // "X aplicó para Luna" instead of the generic "X completó el formulario".
    // Null when the form was shared generically (no animal pre-selected).
    selectedAnimalId: text("selected_animal_id"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    // Custom adoption docs (2026-09): the form-step ids this submission actually
    // showed (JSON string[]), so the rescuer's dashboard can render legacy and
    // hidden-step rows correctly. NULL for legacy rows / old SPA clients.
    shownSteps: text("shown_steps"),
}, (table) => ({
    userIdx: index("idx_form_user").on(table.userId),
    statusIdx: index("idx_form_status").on(table.status),
    // 0081: the per-animal applicant scope (src/lib/applicantScope.ts).
    selectedAnimalIdx: index("idx_form_selected_animal").on(table.selectedAnimalId),
}));

// ── Contract Invitations ─────────────────────────────────────────
// Per-adopter contract token. Issued by createContractInvitation()
// when a rescuer picks an applicant for an animal. Locks the contract
// flow to one specific adopter so it's no longer "whoever signs first
// wins". One outstanding invite per animal: issuing a new token retires
// prior unused ones via server-action logic (no DB constraint needed).

export const contractInvitations = sqliteTable("contract_invitations", {
    token: text("token").primaryKey(),
    animalId: text("animal_id").notNull(),
    adopterId: text("adopter_id").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
    usedAt: integer("used_at"),
    expiresAt: integer("expires_at"),
    // Language the sharing rescuer was using when they issued the invite.
    // Drives the contract-app's whole-screen language (chrome + contract body).
    // Nullable for legacy rows; the contract-app falls back to 'es'.
    locale: text("locale"),
}, (table) => ({
    animalIdx: index("idx_contract_inv_animal").on(table.animalId),
}));

// ── Evaluar solicitudes (2026-11) ───────────────────────────────
// One row per (form, animal) application. The adopter is
// form_submissions.linked_adopter_id through submissionId — no adopter_id here.
// Values of state / origin / closeReason: APPLICATION_* in src/domain/constants.ts.
// Hand-written migration: drizzle/0106_applications.sql.
export const applications = sqliteTable("applications", {
    id: text("id").primaryKey(),
    submissionId: text("submission_id").notNull(),
    animalId: text("animal_id"),
    origin: text("origin").notNull().default("form"),
    askedAnimalId: text("asked_animal_id"),
    state: text("state").notNull().default("open"),
    closeReason: text("close_reason"),
    declineRecordId: text("decline_record_id"),
    proposedApplicationId: text("proposed_application_id"),
    replacedByApplicationId: text("replaced_by_application_id"),
    offerDoneAt: integer("offer_done_at"),
    closedAt: integer("closed_at"),
    closedBy: text("closed_by"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    animalStateIdx: index("idx_applications_animal_state").on(table.animalId, table.state),
    submissionIdx: index("idx_applications_submission").on(table.submissionId),
    onePerFormIdx: uniqueIndex("idx_applications_one_per_form").on(table.submissionId).where(sql`origin <> 'proposed'`),
    oneProposalIdx: uniqueIndex("idx_applications_one_proposal").on(table.submissionId, table.animalId).where(sql`origin = 'proposed'`),
}));

// ── Custom Adoption Docs (2026-09) ──────────────────────────────
// Per-owner (user or org) customization of the public form's steps and the
// contract's editable sections. See
// docs/superpowers/specs/2026-09-29-custom-adoption-docs-design.md §1.

export const adoptionDocSettings = sqliteTable('adoption_doc_settings', {
    id: text('id').primaryKey(),
    ownerType: text('owner_type').notNull(),       // 'user' | 'org'
    ownerId: text('owner_id').notNull(),           // lower-cased email | organizations.id
    hiddenSteps: text('hidden_steps'),             // JSON string[]
    contractVersionId: text('contract_version_id'),
    updatedAt: integer('updated_at').notNull(),    // unix seconds
    updatedBy: text('updated_by').notNull(),
}, (t) => ({ ownerIdx: uniqueIndex('idx_adoption_doc_settings_owner').on(t.ownerType, t.ownerId) }));

// Append-only while signed: a save while an adopter has the contract open
// inserts a new row and sets replacedAt on the old one rather than mutating
// it in place, so their signature still records the version they saw.
export const contractVersions = sqliteTable('contract_versions', {
    id: text('id').primaryKey(),
    ownerType: text('owner_type').notNull(),
    ownerId: text('owner_id').notNull(),
    sectionsJson: text('sections_json').notNull(), // {"2"?: RichDoc, "3"?: RichDoc, "4"?: RichDoc}; absent key = standard text
    contentHash: text('content_hash').notNull(),   // sha256 hex of canonical sectionsJson
    createdAt: integer('created_at').notNull(),
    createdBy: text('created_by').notNull(),
    firstSignedAt: integer('first_signed_at'),     // NULL until first signature; once set, row is immutable & never deleted
    replacedAt: integer('replaced_at'),            // set when a newer version becomes current
}, (t) => ({ ownerIdx: index('idx_contract_versions_owner').on(t.ownerType, t.ownerId) }));

export const signedContracts = sqliteTable('signed_contracts', {
    id: text('id').primaryKey(),
    animalId: text('animal_id').notNull(),
    adopterId: text('adopter_id'),                 // adopter the signature was attached to
    contractVersionId: text('contract_version_id'), // NULL = standard contract
    standardVersion: text('standard_version'),     // STANDARD_CONTRACT_VERSION the page reported (NULL if an old SPA sent nothing)
    locale: text('locale'),
    contentHash: text('content_hash'),             // contractVersions.contentHash when custom; NULL for standard
    fileKey: text('file_key'),                     // R2 key of the uploaded PDF/image
    via: text('via').notNull(),                    // 'token' | 'open'
    signedAt: integer('signed_at').notNull(),
    // H1: the contract result lives with the signature, not only in the notice
    // (/contract-results/[id] opens either id). JSON {name, phone, email, dni, address, socialNetworks}.
    submittedJson: text('submitted_json'),
    matchCount: integer('match_count'),
    placementId: text('placement_id'),             // the placement the signing opened
}, (t) => ({ animalIdx: index('idx_signed_contracts_animal').on(t.animalId) }));

// ── Organizations ────────────────────────────────────────────────

export const organizations = sqliteTable("organizations", {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    // v2.14.10: shareable slug for the public /org/[slug] showcase URL.
    // Kebab-cased, integer suffix on collision (no hash). Nullable for legacy
    // rows; backfilled in migration 0041. Set by createOrganization / rename
    // via generateUniqueSlug().
    slug: text("slug").unique(),
    // Group branding (migration 0110; spec 2026-11-13-group-branding-design.md).
    // All nullable; NULL theme/accent = the default look (dark / violeta).
    logoUrl: text("logo_url"),
    bannerUrl: text("banner_url"),
    brandTheme: text("brand_theme"),
    brandAccent: text("brand_accent"),
    instagramUrl: text("instagram_url"),
    facebookUrl: text("facebook_url"),
    websiteUrl: text("website_url"),
    brandingUpdatedAt: integer("branding_updated_at", { mode: "timestamp" }),
    brandingUpdatedBy: text("branding_updated_by"), // email
});

export const orgMembers = sqliteTable("org_members", {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull(),
    userEmail: text("user_email").notNull(),
    role: text("role").default("member"),
    joinedAt: integer("joined_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    uniqueMember: index("idx_org_member_unique").on(table.orgId, table.userEmail),
    emailIdx: index("idx_org_member_email").on(table.userEmail),
}));

export const orgInvites = sqliteTable("org_invites", {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull(),
    createdBy: text("created_by").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
}, (table) => ({
    orgIdx: index("idx_org_invite_org").on(table.orgId),
}));

// ── Support Chat ─────────────────────────────────────────────────
// Floating chat widget routed to admin via Telegram bot.
// `id` doubles as the conversationId held in the user's localStorage; the
// first 8 hex chars are embedded in every Telegram-forwarded message so the
// admin's reply (via Telegram's Reply gesture) can be attributed back to the
// right conversation in the webhook handler.

export const chatConversations = sqliteTable("chat_conversations", {
    id: text("id").primaryKey(),
    userEmail: text("user_email"),                          // null for anonymous visitors
    userLabel: text("user_label"),                          // human label shown to the admin in Telegram
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    lastMessageAt: integer("last_message_at", { mode: "timestamp" }),
    blocked: integer("blocked").default(0),                 // admin can mute a conversation via /block
    hourCount: integer("hour_count").default(0),            // rolling per-hour message counter (rate limit)
    hourWindowStart: integer("hour_window_start", { mode: "timestamp" }),
}, (table) => ({
    lastMessageIdx: index("idx_chat_conv_last").on(table.lastMessageAt),
}));

export const chatMessages = sqliteTable("chat_messages", {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    direction: text("direction").notNull(),                 // 'user' | 'admin'
    body: text("body").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    telegramMessageId: integer("telegram_message_id"),      // Telegram message_id for the bot's forwarded message — admin reply-to anchor
}, (table) => ({
    convIdx: index("idx_chat_msgs_conv").on(table.conversationId),
    convCreatedIdx: index("idx_chat_msgs_conv_created").on(table.conversationId, table.createdAt),
}));

// ── Third-party API v1 (drizzle/0082, .agents/plans/2026-10-09-third-party-api.md) ──
// A key belongs to one rescuer (owner_email = addedBy of everything it writes).
// Only the SHA-256 of the secret is stored.
export const apiKeys = sqliteTable("api_keys", {
    id: text("id").primaryKey(),
    ownerEmail: text("owner_email").notNull(),
    orgId: text("org_id"),
    name: text("name").notNull(),
    keyHash: text("key_hash").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    environment: text("environment").notNull().default("live"), // 'live' | 'test'
    scopes: text("scopes").notNull(),                            // JSON: ApiScope[]
    dailyCapExact: integer("daily_cap_exact").notNull().default(500),
    dailyCapFuzzy: integer("daily_cap_fuzzy").notNull().default(50),
    importMode: integer("import_mode").notNull().default(0), // bulk import until this unix second (0 = off): see importModeOn in src/lib/api/keys.ts
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
    revokedAt: integer("revoked_at", { mode: "timestamp" }),
    revokedBy: text("revoked_by"),
}, (table) => ({
    hashIdx: uniqueIndex("idx_api_keys_hash").on(table.keyHash),
    ownerIdx: index("idx_api_keys_owner").on(table.ownerEmail),
}));

// API access by admin approval (Jon, 2026-10-17): requested at /developers, decided in Admin → API.
export const apiAccess = sqliteTable("api_access", {
    userEmail: text("user_email").primaryKey(),
    status: text("status").notNull(), // requested | approved | denied | blocked
    tool: text("tool"),
    purpose: text("purpose"),
    requestedAt: integer("requested_at", { mode: "timestamp" }),
    decidedAt: integer("decided_at", { mode: "timestamp" }),
    decidedBy: text("decided_by"),
    note: text("note"),
});

// /developers: who accepted which version of the API terms (needed before a self-created key).
export const apiTermsAcceptances = sqliteTable("api_terms_acceptances", {
    userEmail: text("user_email").notNull(),
    version: integer("version").notNull(),
    acceptedAt: integer("accepted_at", { mode: "timestamp" }).notNull(),
}, (table) => ({
    pk: primaryKey({ columns: [table.userEmail, table.version] }),
}));

// Form answers sent with an API adoption request (activity.formContent), as sent.
// Keyed by the activity (adopter_events.id) so a profile merge never strands it.
export const activityForms = sqliteTable("activity_forms", {
    activityId: text("activity_id").primaryKey(),
    formContent: text("form_content").notNull(),
    source: text("source").notNull().default("api"),
    addedBy: text("added_by"),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
});

// Every API call. request_body (PII the client sent) is purged after 90 days.
export const apiRequests = sqliteTable("api_requests", {
    id: text("id").primaryKey(),                 // = requestId returned to the client
    keyId: text("key_id").notNull(),
    ownerEmail: text("owner_email").notNull(),
    endpoint: text("endpoint").notNull(),        // 'search' | 'me' | 'void'
    mode: text("mode"),                          // 'exact' | 'fuzzy'
    context: text("context"),                    // record type
    outcome: text("outcome"),                    // found | not_found | ambiguous | results | voided | error
    httpStatus: integer("http_status").notNull(),
    errorId: text("error_id"),
    requestBody: text("request_body"),
    responseBody: text("response_body"),
    profileIds: text("profile_ids"),             // JSON string[]
    recordId: text("record_id"),
    profileCreated: integer("profile_created").notNull().default(0),
    idempotencyKey: text("idempotency_key"),
    externalId: text("external_id"),
    dryRun: integer("dry_run").notNull().default(0), // 1 = admin read-only test call: nothing was saved
    contactsAdded: text("contacts_added"), // JSON [{ entryId, field }]: contacts this call added to a known profile (void takes them back)
    voidedAt: integer("voided_at", { mode: "timestamp" }),
    voidedBy: text("voided_by"),
    durationMs: integer("duration_ms"),
    errorCode: text("error_code"),             // a refused call's error.code (kept after the body purge)
    userAgent: text("user_agent"),             // which client / tool sent the call (≤200 chars; never the IP)
    cfRay: text("cf_ray"),                     // Cloudflare's id of the edge request
    clientCountry: text("client_country"),     // CF-IPCountry
    decision: text("decision"),                // JSON: how an exact match was decided (ids, field names, verdicts — no values)
    degraded: integer("degraded").notNull().default(0), // 1 = a D1 fallback shrank this call's search results
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
}, (table) => ({
    keyTimeIdx: index("idx_api_requests_key_time").on(table.keyId, table.createdAt),
    ownerTimeIdx: index("idx_api_requests_owner_time").on(table.ownerEmail, table.createdAt),
    timeIdx: index("idx_api_requests_time").on(table.createdAt),
    recordIdx: index("idx_api_requests_record").on(table.recordId),
    externalIdx: index("idx_api_requests_external").on(table.keyId, table.externalId),
    // Idempotent saves depend on this (src/lib/api/handler.ts claimIdempotencyKey).
    idempotencyIdx: uniqueIndex("idx_api_requests_idempotency").on(table.keyId, table.idempotencyKey).where(sql`idempotency_key IS NOT NULL`),
}));
