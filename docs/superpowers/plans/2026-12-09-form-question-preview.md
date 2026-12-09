# Form question preview — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the adoption-form editor, every question gets «Ver», which shows that question's real applicant screen (with the unsaved settings) right under the row.

**Architecture:** The public form app (`contract-app/`, Vite) gains a preview path, `/form/preview`, that renders exactly one screen of the real form, inert, from settings passed in the URL, and reports its height to the parent. The Next editor (`FormStepsEditor`) embeds it in one scaled iframe under the open row and shows notes computed from the same domain rules.

**Tech Stack:** Next.js 15 (App Router, Cloudflare Pages), Vite + React 19 (contract-app), Vitest in both, Playwright (Next app only).

**Spec:** `docs/superpowers/specs/2026-12-09-form-question-preview-design.md` (approved by Jon 2026-12-09, copy and auto-open included). Prototype for look & behaviour: branch `prototype/form-question-preview` (worktree `../verazadoptantes2-formpreview`, `scratchpad/proto/editor.html` in the session that wrote this).

## Global Constraints

- Work in worktree `/Users/jurfalino/Developer/Personal/verazadoptantes2-formq`, branch `feature/form-question-preview`. Node 20 (`PATH=/opt/homebrew/opt/node@20/bin:$PATH`); run `npm ci` in the root and in `contract-app/` first.
- Never `git add -A` / `-u` — explicit paths only (tracked sqlite / local.db are the e2e seed).
- `cfg` from a URL is honoured **only** on `/form/preview`. `/form` keeps using only the stored settings from `GET /api/form/[userId]`.
- Preview mode has **no code path** to `POST …/submit`, and never reads or writes `localStorage` drafts.
- Every new i18n key goes in **es, en and pt** (`src/i18n/locales/{es,en,pt}.ts`). Default locale is `es`.
- Tap targets ≥ 44 px; SVG icons with `currentColor`, no emoji; themed Tailwind colours only (stone/teal); existing button/text-button styles.
- Catch blocks log with context and show an `errorId` (`resolveErrorId(e, source)` on the client).
- Lint warnings must not exceed the ratchet (125). `npx tsc --noEmit` clean. `npm run build` before pushing.
- Deploy only via the documented workflow (`.agents/workflows/deploy.md`): version bump above `origin/staging`, CHANGELOG, push to `staging` — never master.

## Review Focus

1. **A question whose host is switched off** (`petsCare` with «Mascotas actuales» off, `sterilizeHow` with the castration commitment off): show no screen, only «No se pregunta porque…». Tests: Task 1 (`previewTarget` → null) and Task 3 (`previewInfo` → `screen: false`).
2. **The settings change while a preview is loading** (rescuer taps «Texto libre» twice fast): the shown screen must match the last settings, and a height message from the previous load must not resize the new one. Test: Task 4 step «stale height ignored».
3. **The form host is unreachable / old form build without preview mode** (it falls through to the home page and never posts a height): the placeholder must turn into the failure message with an errorId within the timeout, and never spin forever. Test: Task 4 timeout test.
4. **A forged message from another frame or origin** sizing the iframe: ignore anything whose `origin` isn't the form host or whose `source` isn't our iframe. Test: Task 4.
5. **Long question labels at 390 px** colliding with «Ver»/«Ocultar»: label never overlaps «Ver»; nothing scrolls sideways. Test: Task 5 e2e measurement.

---

### Task 1: Form app — which screen previews a question (pure)

**Files:**
- Create: `contract-app/src/lib/formPreview.ts`
- Test: `contract-app/src/lib/formPreview.test.ts`

**Interfaces:**
- Consumes: `FOLLOW_UP_HOSTS`, `SPECIES_ONLY_STEPS`, `DEFAULT_OFF_FORM_STEPS`, `followUpHost`, `followUpVisible` (`contract-app/src/lib/formQuestions.ts`); `FORM_STEP_IDS`, `formStepsToAsk` (`contract-app/src/lib/adoptionDocs.ts`).
- Produces:
  - `type PreviewTarget = { stepId: string; answers: Record<string, unknown>; species: 'cat' | 'dog' | null; stored: string[] }`
  - `previewTarget(row: string, stored: readonly string[]): PreviewTarget | null`
  - `type PreviewQuery = { row: string; stored: string[]; userId: string | null; groupHint: string | null }`
  - `parsePreviewQuery(search: string): PreviewQuery | null` — `q` (required, else null), `cfg` (comma list, empty → `[]`), `u`, `g`.

Rules `previewTarget` implements (from the spec, §1):
- `row` is an editor row id: any `FORM_STEP_IDS` entry except `giftRecipient`, `household`, `lastAnimal`, `movingIfNoPets`. Anything else → `null`.
- Force the row on in the returned `stored`: default-off rows get `on:<row>`; others lose `<row>`.
- Screen: `petExperience` → `lastAnimal` unless `way:petExperience:old` (then `petExperience`); `movingPlans` → `movingIfNoPets` unless `way:movingPlans:old`; `children` → `household` when `household` is in `stored`.
- Follow-ups: compute which steps are asked (`formStepsToAsk` over `FORM_STEP_IDS`), then `followUpHost(row, asked)`. With a host: `stepId` = host, `answers` = the minimum that makes `followUpVisible(row, answers)` true (`carer` → `{ intent: 'self' }`, `petsCare` → `{ existingPets: { dogs: 1 } }`, `sterilizeHow` → `{ willingToSterilize: 'yes' }`, `allergy` → `{}`). Without a host: `carer` and `allergy` are their own screen; `petsCare`/`sterilizeHow` → `null`.
- `species` = `SPECIES_ONLY_STEPS[row]` or `null`.

- [ ] **Step 1: Write the failing tests** — one `it` per case, asserting `stepId`, `answers`, `species` and membership in `stored`:

```ts
expect(previewTarget('petExperience', [])).toMatchObject({ stepId: 'lastAnimal', answers: {}, species: null })
expect(previewTarget('petExperience', ['way:petExperience:old'])?.stepId).toBe('petExperience')
expect(previewTarget('petExperience', ['way:petExperience:open'])).toMatchObject({ stepId: 'lastAnimal', stored: ['way:petExperience:open'] })
expect(previewTarget('movingPlans', [])?.stepId).toBe('movingIfNoPets')
expect(previewTarget('children', ['household'])?.stepId).toBe('household')
expect(previewTarget('children', ['children'])).toMatchObject({ stepId: 'children', stored: [] })
expect(previewTarget('carer', [])).toMatchObject({ stepId: 'intent', answers: { intent: 'self' } })
expect(previewTarget('carer', ['intent'])).toMatchObject({ stepId: 'carer', answers: {} })
expect(previewTarget('allergy', ['household'])?.stepId).toBe('household')
expect(previewTarget('allergy', ['children'])?.stepId).toBe('allergy')
expect(previewTarget('petsCare', [])).toMatchObject({ stepId: 'existingPets', answers: { existingPets: { dogs: 1 } } })
expect(previewTarget('petsCare', ['existingPets'])).toBeNull()
expect(previewTarget('sterilizeHow', [])).toMatchObject({ stepId: 'willingToSterilize', answers: { willingToSterilize: 'yes' } })
expect(previewTarget('sterilizeHow', ['willingToSterilize'])).toBeNull()
expect(previewTarget('dogWalks', [])).toMatchObject({ stepId: 'dogWalks', species: 'dog', stored: ['on:dogWalks'] })
expect(previewTarget('social', [])?.stored).toContain('on:social')
expect(previewTarget('identity-phone', ['phone-optional'])).toMatchObject({ stepId: 'identity-phone', stored: ['phone-optional'] })
expect(previewTarget('isSafe', ['isSafe', 'on:photos'])).toMatchObject({ stepId: 'isSafe', stored: ['on:photos'] })
expect(previewTarget('legal', [])?.stepId).toBe('legal')
expect(previewTarget('nope', [])).toBeNull()
expect(previewTarget('lastAnimal', [])).toBeNull()
expect(parsePreviewQuery('?q=carer&cfg=intent,on:social&u=abc&g=gatitos')).toEqual({ row: 'carer', stored: ['intent', 'on:social'], userId: 'abc', groupHint: 'gatitos' })
expect(parsePreviewQuery('?q=carer&cfg=')).toEqual({ row: 'carer', stored: [], userId: null, groupHint: null })
expect(parsePreviewQuery('?cfg=intent')).toBeNull()
```

- [ ] **Step 2: Run** `cd contract-app && npx vitest run src/lib/formPreview.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `previewTarget` and `parsePreviewQuery` in `contract-app/src/lib/formPreview.ts` (pure, no React, header comment pointing at the spec).
- [ ] **Step 4: Run** the same command — Expected: PASS. Then `npm test` in `contract-app/` — all pass.
- [ ] **Step 5: Commit** `git add contract-app/src/lib/formPreview.ts contract-app/src/lib/formPreview.test.ts && git commit -m "contract-app: which screen previews each form question"`

---

### Task 2: Form app — `/form/preview` renders one inert screen and reports its height

**Files:**
- Modify: `contract-app/src/App.tsx` (route, before the `path === 'form'` branch)
- Modify: `contract-app/src/PetShieldForm.tsx` (optional `preview` prop)
- Modify: `contract-app/public/_headers`
- Create: `contract-app/scripts/preview-smoke.mjs` (dev-only check, Playwright from the root `node_modules`)

**Interfaces:**
- Consumes: `previewTarget`, `parsePreviewQuery`, `PreviewTarget` (Task 1).
- Produces:
  - `PetShieldForm` prop `preview?: PreviewTarget`.
  - Message to the parent window, posted on load and on every content-height change: `{ type: 'buenadoptante:form-preview-height', height: number }` (CSS px of `document.documentElement.scrollHeight`), via `window.parent.postMessage(msg, '*')` — it carries only a number.
  - Route `/form/preview?q=&cfg=&lang=&u=&g=`. `q` unknown or `previewTarget` null → render nothing but still post height `0`.

Behaviour of `PetShieldForm` when `preview` is set:
- `hiddenSteps` = `preview.stored`; `answers` initial = `preview.answers`; `animalSpecies` = `preview.species`; opens on `preview.stepId` (index in `stepsForAnswers(configSchema, answers, ctx)`).
- Still fetches `GET /api/form/{userId}?g=` when `userId` is given, but uses **only** `branding` from it (ignores `formConfig`, `animalSpecies`, `animal`); no `userId` → standard look, no fetch, no «Enlace inválido».
- Skips draft hydration and `persist`; `goNext`, `goBack`, submit, geolocation and camera handlers return immediately; the root element gets `inert`.
- `ResizeObserver` on the document element posts the height message.
- `/form` without `preview` is byte-for-byte the same behaviour as today.

`_headers` addition:

```
/form/preview
  Content-Security-Policy: frame-ancestors https://buenadoptante.org https://www.buenadoptante.org https://staging.buenadoptante.org https://verazadoptantes2.pages.dev https://*.verazadoptantes2.pages.dev http://localhost:3000
```

- [ ] **Step 1: Write the smoke check** `contract-app/scripts/preview-smoke.mjs` (args: base URL). For each case, load the page at 390×844, collect `request` events, and record height messages with a `message` listener added in `page.addInitScript` (unframed, `window.parent === window`, so the page receives its own posts). Assert:
  - `?q=petExperience&cfg=way:petExperience:open` → heading «¿Qué pasó con tu último animal?», a `textarea` visible.
  - `?q=carer` → headings «¿Es para vos o es un regalo?» and «¿Quién lo va a cuidar día a día?» both visible.
  - `?q=petsCare&cfg=existingPets` → no `.ps-title`; a height message with `height` ≥ 0 was posted.
  - Clicking «Continuar» (force: true) does nothing: same heading; no request to `/submit`; `localStorage.length === 0`.
  - Every case posted at least one height message with a number > 0 (except the null case).
  - Exit code 1 on any failure, printing the case.
- [ ] **Step 2: Run** `cd contract-app && (npx vite --port 5191 --strictPort &) && node scripts/preview-smoke.mjs http://localhost:5191` — Expected: FAIL (route renders the home page).
- [ ] **Step 3: Implement** the route in `App.tsx` (parse with `parsePreviewQuery(window.location.search)`, compute `previewTarget`, render `<ErrorBoundary><PetShieldForm userId={q.userId} groupHint={q.groupHint} preview={target} /></ErrorBoundary>`) and the `preview` behaviour in `PetShieldForm.tsx`. Add the `_headers` block.
- [ ] **Step 4: Run** the smoke check again — Expected: all cases PASS. Also `npm test` and `npx tsc --noEmit -p .` in `contract-app/` — pass. Load `http://localhost:5191/form?u=x` and confirm the normal form still shows step 1.
- [ ] **Step 5: Commit** `git add contract-app/src/App.tsx contract-app/src/PetShieldForm.tsx contract-app/public/_headers contract-app/scripts/preview-smoke.mjs && git commit -m "contract-app: /form/preview renders one inert screen and reports its height"`

---

### Task 3: Editor domain — notes for a preview, and the preview URL

**Files:**
- Modify: `src/domain/adoptionDocs.ts`
- Test: `src/domain/adoptionDocs.test.ts`
- Create: `src/lib/formPreviewUrl.ts`
- Test: `src/lib/formPreviewUrl.test.ts`

**Interfaces:**
- Consumes: `LOCKED_FORM_STEPS`, `isQuestionOn`, `householdQuestion`, `FOLLOW_UP_HOSTS`, `SPECIES_ONLY_STEPS` (same file).
- Produces:
  - ```ts
    export type PreviewNote =
      | { kind: 'always' } | { kind: 'off' }
      | { kind: 'hostOff'; host: 'existingPets' | 'willingToSterilize' }
      | { kind: 'under'; row: 'carer' | 'petsCare' | 'sterilizeHow' }
      | { kind: 'underHousehold'; host: 'children' | 'household' }
      | { kind: 'species'; species: 'cat' | 'dog' }
      | { kind: 'animalLink' };
    export function previewInfo(row: string, hidden: readonly string[]): { screen: boolean; notes: PreviewNote[] };
    ```
  - `formPreviewUrl(base: string, p: { row: string; hidden: readonly string[]; lang: string; userId: string | null; orgSlug: string | null }): string` → `${base}/form/preview?q=…&cfg=…&lang=…[&u=…][&g=…]` built with `URLSearchParams`, `cfg` = `hidden.join(',')`.

Rules (`previewInfo`, in this order, notes accumulate):
- Locked → `[always]`, screen true.
- `petsCare` with `existingPets` hidden / `sterilizeHow` with `willingToSterilize` hidden → `{ screen: false, notes: [hostOff] }` and nothing else.
- Not on (`!isQuestionOn`) → `off`.
- `carer` with `intent` on → `under carer`; `petsCare` / `sterilizeHow` → `under <row>`.
- `allergy` with `children` row on → `underHousehold` with host `householdQuestion(hidden) === 'people' ? 'household' : 'children'`.
- Species-only → `species`. `species` / `lifeStage` / `specialNeeds` → `animalLink`.

- [ ] **Step 1: Write the failing tests**

```ts
expect(previewInfo('legal', [])).toEqual({ screen: true, notes: [{ kind: 'always' }] });
expect(previewInfo('petsCare', ['existingPets'])).toEqual({ screen: false, notes: [{ kind: 'hostOff', host: 'existingPets' }] });
expect(previewInfo('sterilizeHow', ['willingToSterilize']).screen).toBe(false);
expect(previewInfo('social', [])).toEqual({ screen: true, notes: [{ kind: 'off' }] });
expect(previewInfo('social', ['on:social']).notes).toEqual([]);
expect(previewInfo('carer', []).notes).toEqual([{ kind: 'under', row: 'carer' }]);
expect(previewInfo('carer', ['intent']).notes).toEqual([]);
expect(previewInfo('allergy', ['household']).notes).toEqual([{ kind: 'underHousehold', host: 'household' }]);
expect(previewInfo('allergy', ['children']).notes).toEqual([]);
expect(previewInfo('dogWalks', []).notes).toEqual([{ kind: 'off' }, { kind: 'species', species: 'dog' }]);
expect(previewInfo('lifeStage', []).notes).toEqual([{ kind: 'animalLink' }]);
expect(formPreviewUrl('https://f.example', { row: 'carer', hidden: ['intent', 'on:social'], lang: 'es', userId: 'u1', orgSlug: null }))
  .toBe('https://f.example/form/preview?q=carer&cfg=intent%2Con%3Asocial&lang=es&u=u1');
expect(formPreviewUrl('https://f.example', { row: 'legal', hidden: [], lang: 'pt', userId: null, orgSlug: 'gatitos' }))
  .toBe('https://f.example/form/preview?q=legal&cfg=&lang=pt&g=gatitos');
```

- [ ] **Step 2: Run** `npx vitest run src/domain/adoptionDocs.test.ts src/lib/formPreviewUrl.test.ts` (Homebrew node@20) — Expected: FAIL.
- [ ] **Step 3: Implement** `previewInfo` (+ `PreviewNote`) in `src/domain/adoptionDocs.ts` and `formPreviewUrl` in `src/lib/formPreviewUrl.ts`. Note: `URLSearchParams` encodes `,` and `:`; Task 1's `parsePreviewQuery` reads them back decoded — keep both sides on `URLSearchParams`.
- [ ] **Step 4: Run** the same — Expected: PASS; `npx vitest run src/domain` — all pass (incl. `adoptionDocs.mirror.test.ts`).
- [ ] **Step 5: Commit** `git add src/domain/adoptionDocs.ts src/domain/adoptionDocs.test.ts src/lib/formPreviewUrl.ts src/lib/formPreviewUrl.test.ts && git commit -m "adoption docs: preview notes and preview URL"`

---

### Task 4: Editor — `QuestionPreview` (scaled iframe, height, loading, failure) + copy

**Files:**
- Create: `src/components/adoptionDocs/QuestionPreview.tsx`
- Create: `src/components/adoptionDocs/questionPreviewSize.ts` (pure size/message logic)
- Test: `src/components/adoptionDocs/questionPreviewSize.test.ts`
- Modify: `src/i18n/locales/es.ts`, `en.ts`, `pt.ts` (`adoptionDocs` block)

**Interfaces:**
- Consumes: `PreviewNote`, `previewInfo` (Task 3); message shape (Task 2).
- Produces:
  - `<QuestionPreview src: string; label: string; testId?: string />`
  - In `questionPreviewSize.ts`: `FRAME_WIDTH = 390`, `SHOWN_WIDTH = 260`, `PLACEHOLDER_HEIGHT = 760`, `PREVIEW_TIMEOUT_MS = 10_000`, `scaledHeight(height: number): number` (= `Math.round(height * SHOWN_WIDTH / FRAME_WIDTH)`), and `readPreviewHeight(e: { origin: string; source: unknown; data: unknown }, expectedOrigin: string, expectedSource: unknown): number | null` (null unless origin and source match, `data.type === 'buenadoptante:form-preview-height'` and `height` is a finite number ≥ 0).
  - i18n keys (es copy fixed below; en/pt translate it — follow-up question texts must match `contract-app/src/i18n/catalogs/form.ts` titles in that locale: `q_intent_title`, `q_existing_pets_title`, `q_sterilize_title`, `q_children_title`, `q_household_title`, and the options `opt_intent_self`, `opt_yes`).

```ts
preview_show: 'Ver',
preview_hide: 'Ocultar',
preview_title: 'Así lo ve el adoptante',
preview_note_always: 'Siempre se pregunta.',
preview_note_off: 'Hoy no se pregunta. Si la activás, se ve así.',
preview_note_host_off: 'No se pregunta porque «{host}» está desactivada.',
preview_note_under_carer: 'Aparece debajo de «¿Es para vos o es un regalo?» cuando elige «Para mí».',
preview_note_under_petsCare: 'Aparece debajo de «¿Tenés mascotas actualmente?» si tiene alguna.',
preview_note_under_sterilizeHow: 'Aparece debajo de «¿Estás dispuesto/a a castrar o esterilizar?» cuando responde «Sí».',
preview_note_under_children: 'Aparece debajo de «¿Hay niños en el hogar?».',
preview_note_under_household: 'Aparece debajo de «¿Quiénes viven en tu hogar?».',
preview_note_cat: 'Solo se pregunta si el animal es un gato.',
preview_note_dog: 'Solo se pregunta si el animal es un perro.',
preview_note_animal_link: 'No se pregunta cuando compartís el link de un animal.',
preview_loading: 'Cargando la vista previa…',
preview_failed: 'No pudimos mostrar la vista previa. Probá de nuevo en un rato.',
```

Component behaviour: a box `SHOWN_WIDTH` wide (centred, `rounded-2xl`, themed border) containing the iframe at `FRAME_WIDTH` × measured height, `transform: scale(SHOWN_WIDTH / FRAME_WIDTH)`, `transform-origin: 0 0`, attributes `inert`, `tabIndex={-1}`, `title={label}`. Until the first valid height: a placeholder of `scaledHeight(PLACEHOLDER_HEIGHT)` with `preview_loading`. A new `src` resets to the placeholder and ignores heights until the new document posts (compare `event.source` to the current `contentWindow` captured after `load`). No valid height within `PREVIEW_TIMEOUT_MS` → replace with `preview_failed` + `errorId` from `resolveErrorId(new Error('form preview: no height from form app'), 'QuestionPreview')`, and `console`-free (the reporter logs).

- [ ] **Step 1: Write the failing tests** for `questionPreviewSize.ts`:

```ts
expect(scaledHeight(390)).toBe(260);
const src = {}; const other = {};
expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: 'buenadoptante:form-preview-height', height: 900 } }, 'https://f', src)).toBe(900);
expect(readPreviewHeight({ origin: 'https://evil', source: src, data: { type: 'buenadoptante:form-preview-height', height: 900 } }, 'https://f', src)).toBeNull();
expect(readPreviewHeight({ origin: 'https://f', source: other, data: { type: 'buenadoptante:form-preview-height', height: 900 } }, 'https://f', src)).toBeNull(); // stale / foreign frame
expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: 'x', height: 900 } }, 'https://f', src)).toBeNull();
expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: 'buenadoptante:form-preview-height', height: 'NaN' } }, 'https://f', src)).toBeNull();
```

- [ ] **Step 2: Run** `npx vitest run src/components/adoptionDocs/questionPreviewSize.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `questionPreviewSize.ts`, `QuestionPreview.tsx`, and the 16 keys in all three locale files.
- [ ] **Step 4: Run** the test — PASS; `npx tsc --noEmit` — clean; `grep -c "preview_note_under_household" src/i18n/locales/{es,en,pt}.ts` — `1` each.
- [ ] **Step 5: Commit** `git add src/components/adoptionDocs/QuestionPreview.tsx src/components/adoptionDocs/questionPreviewSize.ts src/components/adoptionDocs/questionPreviewSize.test.ts src/i18n/locales/es.ts src/i18n/locales/en.ts src/i18n/locales/pt.ts && git commit -m "adoption docs: QuestionPreview frame + copy"`

---

### Task 5: Editor — «Ver» on every row, wiring, CSP, e2e

**Files:**
- Modify: `src/components/adoptionDocs/FormStepsEditor.tsx`
- Modify: `src/app/settings/adoption-docs/page.tsx`
- Modify: `src/app/actions/adoptionDocs.ts` (`getAdoptionDocs` data gains `orgSlug: string | null`)
- Modify: `next.config.ts` (`frame-src`)
- Test: `tests/form-question-preview.authed.spec.ts`

**Interfaces:**
- Consumes: `previewInfo`, `PreviewNote` (Task 3), `formPreviewUrl` (Task 3), `QuestionPreview` (Task 4), `useContractBase` (`src/hooks/useContractBase.ts`), `useLocale` (`src/context/LanguageContext.tsx`), `useSession` (`next-auth/react`, `session.user.id`).
- Produces: `FormStepsEditor` new optional prop `previewSrc?: (row: string) => string | null` (null = base URL not known yet → «Ver» still toggles, the block shows notes and the loading placeholder). Test ids: `form-step-<row>-preview-toggle`, `form-step-<row>-preview`, `form-step-<row>-preview-note`.

Behaviour (spec §2, prototype `editor.html` for the look):
- «Ver» (eye SVG + text, `aria-expanded`, `aria-label` = «Ver: <label>»), text-button style of the existing «Quedarme con la de…» buttons (`min-h-11 px-2 text-xs font-semibold text-teal-700 hover:underline`). On toggleable rows it sits between the label and the switch (the switch keeps the rest of the row as its tap area); on locked rows before «Siempre se pregunta». Reads «Ocultar» while open.
- One open row at a time (`openRow` state in `FormStepsEditor`). The block renders after the row's own choices: `preview_title`, the notes (each `PreviewNote` → its key; `hostOff` uses `label(host)`), then `<QuestionPreview>` when `previewInfo(...).screen` and `previewSrc(row)` is non-null.
- Changing how a question is asked — household choice, `wayChoice`, `styleChoice`, photos sub-switches, phone «Obligatorio» — sets `openRow` to that row. Turning a row's main switch on/off does not.
- `page.tsx`: `previewSrc = row => base ? formPreviewUrl(base, { row, hidden, lang: locale, userId: session?.user?.id ?? null, orgSlug: meta.orgSlug }) : null`.
- `getAdoptionDocs`: for `owner.type === 'org'`, read the org's `slug` (same guarded-fallback style as `resolveOrgName`, logging `adoptionDocs.resolveOrgSlug: D1 fallback hit` with `{ orgId, error }`); `null` for self.
- `next.config.ts` `frame-src` adds: `https://enadopcion.org https://www.enadopcion.org https://staging.enadopcion.org https://adoptions.pages.dev https://*.adoptions.pages.dev https://adoptions-staging.pages.dev https://*.adoptions-staging.pages.dev http://localhost:5173`.

- [ ] **Step 1: Write the failing e2e** `tests/form-question-preview.authed.spec.ts` (pattern: `tests/household-question.authed.spec.ts`; locale-agnostic selectors, test ids only):
  - `'«Ver» opens one preview at a time and follows unsaved changes'`: goto `/settings/adoption-docs`; click `form-step-petExperience-preview-toggle` → `form-step-petExperience-preview` visible and its `iframe` `src` contains `/form/preview?q=petExperience`; click `way-petExperience-open` → iframe `src` contains `cfg=` with `way%3ApetExperience%3Aopen`; click `form-step-carer-preview-toggle` → carer preview visible, petExperience preview gone.
  - `'changing how a question is asked opens its preview'`: click `style-rental-open` → `form-step-rental-preview` visible.
  - `'a follow-up whose host is off shows only the note'`: switch off `form-step-existingPets`; open `form-step-petsCare-preview-toggle` → note visible, no `iframe` inside.
  - `'nothing scrolls sideways and labels never sit under «Ver» at 390px'`: `page.setViewportSize({ width: 390, height: 844 })`; for every `[data-testid$="-preview-toggle"]` open it, then assert `document.documentElement.scrollWidth <= clientWidth` and that the row's label `getBoundingClientRect().right <= toggle.left`.
  - No test saves the form (nothing to clean up).
- [ ] **Step 2: Run** `npx playwright test tests/form-question-preview.authed.spec.ts --project=authed` — Expected: FAIL (no toggles).
- [ ] **Step 3: Implement** the editor, page wiring, `getAdoptionDocs.orgSlug`, and `frame-src`.
- [ ] **Step 4: Run** the e2e again — PASS; then `npx playwright test tests/household-question.authed.spec.ts tests/adoption-docs-collab.authed.spec.ts --project=authed` — still PASS; `npx vitest run src/app/actions/adoptionDocs.collab.test.ts` — PASS; `npx tsc --noEmit`; `npm run lint` — warnings ≤ 125.
- [ ] **Step 5: Commit** `git add src/components/adoptionDocs/FormStepsEditor.tsx src/app/settings/adoption-docs/page.tsx src/app/actions/adoptionDocs.ts next.config.ts tests/form-question-preview.authed.spec.ts && git commit -m "adoption docs: «Ver» previews each question under its row"`

---

### Task 6: Release to staging and verify there

**Files:**
- Modify: `package.json` (version), `CHANGELOG.md`, `public/sw.js` (`CACHE_VERSION`)

- [ ] **Step 1:** `git fetch origin && git log --oneline origin/staging..HEAD` — only this feature's commits; rebase on `origin/staging` if behind. Read the version on `origin/staging`; `npm version <next patch above it> --no-git-tag-version`; CHANGELOG entry in Spanish user terms («En el editor del formulario, “Ver” muestra cada pregunta como la ve el adoptante»); bump `CACHE_VERSION`.
- [ ] **Step 2:** `npm run build` and `cd contract-app && npm run build` — both succeed.
- [ ] **Step 3:** Commit `git add package.json package-lock.json CHANGELOG.md public/sw.js && git commit -m "v<version>: preview each form question in the editor"`. **Ask Jon before pushing** (deploy rule), then `git push origin HEAD:staging`. Both apps deploy from this one push (`ci.yml` for the Next app, `contract-app.yml` for the form app); either finishing first is safe (an old form build shows its home page at `/form/preview`; a new form build is unused until the editor ships).
- [ ] **Step 4:** Watch: `gh auth switch -u jurfalino && gh run list --branch staging --limit 4`; both runs green.
- [ ] **Step 5: Verify on staging, not locally:**
  - `curl -sI https://staging.enadopcion.org/form/preview | grep -i content-security-policy` → contains `frame-ancestors`.
  - `curl -sI https://staging.enadopcion.org/form | grep -ci frame-ancestors` → `0` (the public form unchanged).
  - `node contract-app/scripts/preview-smoke.mjs https://staging.enadopcion.org` → PASS.
  - In Chrome on `https://staging.buenadoptante.org/settings/adoption-docs` (Jon's session or a test account): open «Ver» on Mascotas previas, switch to «Texto libre», check the screen updates and shows in full; same at 390 px.
- [ ] **Step 6:** Independent review of the branch (security-adjacent: new public path, framing headers, `postMessage`) before any production release; production only on Jon's «push to prod».
