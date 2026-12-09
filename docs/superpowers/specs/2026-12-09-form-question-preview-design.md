# Preview each form question in the editor — design

Date: 2026-12-09 · Status: draft for Jon's approval · Prototype: branch
`prototype/form-question-preview` (worktree `verazadoptantes2-formpreview`,
uncommitted; prototype page built from staging CSS + real form captures).

## Intent

Rescuers can customise the adoption form (Configuración → «Formulario y
contrato» → `/settings/adoption-docs`, tab «Formulario»), but they don't
understand what each option changes — «Opciones» vs «Texto libre», the
«recomendado» vs «simple» wording, «¿Hay niños?» vs «Personas del hogar»,
protection photos, an optional phone. They need to **see each question the
way the applicant will see it, at the moment they are deciding**, before they
save.

Today the only way is to save, open their own share link and click through
~29 screens — and saving puts the experiment in front of real applicants.

## Goals

- Every row of the «Formulario» tab gets a «Ver» control. It opens that
  question's applicant screen directly below the row (and below the row's own
  choices). One preview open at a time; «Ver» on another row moves it.
- The preview reflects the **unsaved** settings on screen. Changing how a
  question is asked (options/free text, recomendado/simple/free text,
  children/people list, photos on/required, phone required) opens that row's
  preview automatically and shows the result. Turning a question on/off does
  not auto-open.
- Locked rows (terms, name, email, phone, address) and switched-off rows can
  be previewed too. A switched-off row is previewed as if it were on, with a
  note saying it isn't asked today — that is the moment a rescuer decides
  whether to turn it on.
- A short note above the screen says when the question appears, computed from
  the current settings (see «Notes»).
- Works the same on a phone and a desktop (Jon chose option A over a desktop
  side panel, 2026-12-09).
- es, en and pt.

## Non-goals

- A full click-through of the whole form.
- Previewing the contract (the «Contrato» tab already previews its sections).
- Editing question wording or options — the catalogue stays fixed.
- Changing who can embed the public form (`/form`) on other sites — see
  «Open questions».

## Anti-goals (failure even if it "works")

- **The preview differs from what applicants get.** It must be the real form
  code, at real phone width, not a redrawn copy.
- **A preview link becomes a way to serve applicants a form the rescuer never
  saved, or to submit an application.** Preview mode must be unable to submit,
  and unable to read or write form drafts.
- The editor gets heavier for everyone: nothing preview-related loads until
  the first «Ver».

## Constraints and facts found

- The public form is the separate Vite app (`contract-app/`, `/form?u=…`), on
  its own host: `CONTRACT_BASE_URL` (`getContractBaseUrl()` in
  `src/lib/contractUrl.ts`) — `staging.enadopcion.org` on staging,
  `adoptions.pages.dev` in production until the enadopcion.org switch-over.
  It deploys through its own workflow (`contract-app.yml`), separately from
  the Next app.
- The form builds its screens from one input: the stored settings list
  (`hiddenSteps`, fetched from `GET /api/form/[userId]`), via
  `formStepsToAsk` / `withPhoneRequirement` / `withOpenSteps` and
  `stepsForAnswers`. Follow-ups render under a host screen
  (`FOLLOW_UP_HOSTS`, `followUpVisible`, `followUpHost` in
  `contract-app/src/lib/formQuestions.ts`); cat/dog-only questions depend on
  the species (`SPECIES_ONLY_STEPS`).
- `POST /api/form/[userId]/submit` re-reads the **stored** settings
  (`resolveDocsForRescuer`) — it never trusts the client's list. Good, but
  preview mode must still never reach submit.
- `GET /api/form/[userId]` has no side effects (no writes, no counters).
- The form app has no analytics scripts.
- Framing today (checked 2026-12-09 with `curl -I`): `staging.enadopcion.org`,
  `enadopcion.org` and `adoptions.pages.dev` send **no** `X-Frame-Options` and
  no `frame-ancestors` — any site can frame the form. The Next app's CSP lists
  `frame-src 'self' accounts.google.com www.openstreetmap.org`; that CSP is
  not served on pages today (memory: CSP not on pages), but must not silently
  break the preview if it ever is.
- The `es` default locale; the form app reads `?lang=`.

## Approaches

**Where the preview sits** (Jon picked A after the prototype):

- **A — under each question (chosen).** «Ver» opens the screen inline below
  the row. Same behaviour on phone and desktop, nothing added until opened.
- B — sticky side panel on desktop, centred modal on phones. Good on a wide
  screen; on a phone it collapses into a modal anyway, so two behaviours.
- Click-through of the whole form with the draft settings. Rejected: to see
  one question the rescuer has to answer their way to it.

**How the screen is rendered** (technical call, mine):

- **Real form in an iframe, in a preview mode (chosen).** Always identical to
  what applicants get, including branding and the language; the logic that
  decides screens stays in one place (the form app).
- Pre-rendered screenshots per question × variant × locale. Rejected: ~60
  images × 3 locales that drift with every form change, no branding.
- Sharing the form's React components with the Next app. Rejected: two
  separate builds and styling systems; a large refactor for a preview.

## Design

### 1. Form app: preview mode

- A **new path**, `/form/preview` (builder may pick the exact path), not a
  parameter on `/form`. An old form build does not route that path to a live
  form, so if the editor ships first the preview shows nothing harmful.
- Inputs (query string): `q` = the editor row id (e.g. `petExperience`,
  `children`, `identity-phone`), `cfg` = the unsaved settings tokens
  (comma-separated, same vocabulary as `hidden_steps`), `lang`, and optionally
  `brand` = the owner (user id or org) used **only** to fetch branding.
- **The form app decides which screen to show and what to pre-fill**, from the
  same rules the live form uses: the row's own screen, or its host screen with
  the host answer that makes it visible (`carer` → `intent: self`; `petsCare`
  → a pet on `existingPets`; `sterilizeHow` → `willingToSterilize: yes`;
  `allergy` under `children` or `household`, whichever is asked; species-only
  questions with that species; the variant screen for
  `petExperience`/`movingPlans`). Derive this from `FOLLOW_UP_HOSTS`,
  `followUpVisible`, `followUpHost`, `SPECIES_ONLY_STEPS` — no hand-written
  table (the prototype's table must not be ported). Unit-tested.
- The previewed row is forced on for the preview (`on:<id>` added / `<id>`
  removed) so a switched-off question can be shown.
- In preview mode the form: renders that one screen; has no working
  navigation, submit, draft read/write, geolocation or camera prompts; never
  calls the submit endpoint (no code path). `cfg` is honoured **only** here —
  `/form` keeps ignoring anything but the stored settings.
- Branding: fetch `GET /api/form/{editorUserId}` — with `?g={orgSlug}` when
  editing a group's form — for its branding only, and ignore its
  `hiddenSteps`, so a branded group sees its own look. This endpoint already
  checks membership (`resolveBrandingForRescuer`); no new endpoint. Group
  branding is still off in production, so this changes nothing there yet.
- Posts its content height to the parent window (see §2); nothing else is
  sent to the parent.
- Response headers for the preview path: `Content-Security-Policy:
  frame-ancestors` limited to the Next app's origins (prod + staging), set in
  `contract-app/public/_headers`.

### 2. Editor (`FormStepsEditor` + `/settings/adoption-docs`)

- «Ver» on every row, between the label and the switch (and before «Siempre se
  pregunta» on locked rows): labelled text + eye SVG, ≥44px, `aria-expanded`,
  same text-button style as the existing «Quedarme con la de…» buttons. Reads
  «Ocultar» while open. The switch keeps its full-row tap area.
- The preview block sits under the row's choices: title «Así lo ve el
  adoptante», the note, then the screen.
- The screen is an iframe of the preview URL rendered at **390px wide** and
  scaled down (≈260px shown) so the form lays out exactly as on a phone.
  `inert`/no tab focus, `title` set.
- **The whole screen is always visible — never cropped** (as in the approved
  prototype, which showed full screens). Follow-ups, protection photos, the
  terms and the people list sit below the host question's options, so a
  cropped frame would hide exactly what the rescuer asked to see. The form
  app reports its content height to the editor (`postMessage`, checked against
  the form host's origin) on load and whenever it changes; the editor sizes the
  iframe to it. Before the first height arrives the placeholder holds a
  typical phone-screen height (my call); the list moving once when the real
  height arrives is accepted.
- One iframe, created on the first «Ver» and reused (its URL/settings updated
  when the row or settings change); nothing loads before that.
- Loading: a placeholder of the same size. Failure/timeout: a short message in
  place of the screen; logged with operation context and an `errorId`
  (logging conventions).
- When a row's question isn't asked at all under the current settings (e.g.
  `petsCare` while «Mascotas actuales» is off), no screen — only the note.

### 3. Notes (computed, shown above the screen)

- Locked: «Siempre se pregunta.»
- Switched off: «Hoy no se pregunta. Si la activás, se ve así.»
- Not asked because its host is off: «No se pregunta porque “{host}” está
  desactivada.»
- Follow-up: «Aparece debajo de “{host question}” cuando elige “{answer}”.»
  (allergy: under whichever household question is asked).
- Species-only: «Solo se pregunta si el animal es un gato / un perro.»
- `species`/`lifeStage`/`specialNeeds`: «No se pregunta cuando compartís el
  link de un animal.»

Computed from the editor's domain rules (`src/domain/adoptionDocs.ts`), not
fixed strings per row. All copy in es/en/pt.

### 4. Host and CSP

- Add the form host (`CONTRACT_BASE_URL`'s origin) to the Next app's
  `frame-src`, for both environments.
- The staging editor must frame the staging form host, never production's.

### 5. Release order

1. contract-app with preview mode → staging, verify; then production.
2. Next app with «Ver» → staging; verify on staging that the preview loads
   from `staging.enadopcion.org` and that `/form` behaves as before.
3. Independent review before production (framing headers + a new public
   path).

No feature flag: `ENABLE_CUSTOM_ADOPTION_DOCS` is already on in production and
the release order keeps the editor from pointing at a form build without
preview mode.

## Left to the builder

- Exact preview path and parameter names; how the single iframe is updated
  (new URL vs `postMessage`).
- Whether a wrong/unknown `q` renders an empty state or the first screen.
- Placeholder/error visuals within the design system.
- Tests: unit (screen-and-answers derivation; notes; `cfg` ignored on `/form`),
  e2e (editor «Ver» opens/updates/closes; preview path has no submit),
  locale-agnostic selectors.

## Calls made in writing this (for Jon to check while reading)

- Full screen always shown, the frame grows to fit (from the approved
  prototype); the list may move once when a preview finishes loading.
- No feature flag — release order instead.
- The preview path only (not `/form`) is limited to being framed by our own
  app; whether third-party sites may keep embedding `/form` is a separate
  question.
- Branding in the preview comes from the existing form endpoint.

## For Jon to check

- The copy: «Ver», «Ocultar», «Así lo ve el adoptante», and the notes above.
- Auto-opening the preview when changing how a question is asked.
