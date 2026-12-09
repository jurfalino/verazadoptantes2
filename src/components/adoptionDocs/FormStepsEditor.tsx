'use client';

/**
 * «Formulario» tab: one switch per adoption-form question, grouped as the
 * form asks them. Terms consent and the identity steps are locked — they feed
 * the adopter record and duplicate detection (LOCKED_FORM_STEPS).
 *
 * «Ver» on every row opens, under it, the applicant's real screen for that
 * question with the unsaved settings, plus when it shows up (previewInfo).
 */

import { Fragment, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import {
    FORM_STEP_GROUPS, FORM_STEP_IDS, LOCKED_FORM_STEPS, DERIVED_FORM_STEPS, VARIANT_FORM_STEPS, DEFAULT_OFF_FORM_STEPS, SPECIES_ONLY_STEPS,
    householdQuestion, isStepAsked, isPhoneRequired, photosOn, photosRequired, answerStyle, setAnswerStyle, OPEN_CAPABLE_STEPS, inFormOrder, isQuestionOn, toggleQuestion, questionWay, setQuestionWay, settingKeyQuestion, settingChange, type SettingChange,
    previewInfo, type PreviewNote,
} from '@/domain/adoptionDocs';
import { QuestionPreview } from './QuestionPreview';

const LOCKED = new Set<string>(LOCKED_FORM_STEPS);

/** Steps without a petshield.fields label of their own. */
const OWN_LABEL_KEYS: Record<string, string> = {
    'identity-name': 'adoptionDocs.step_identity_name',
    'identity-email': 'adoptionDocs.step_identity_email',
    'identity-phone': 'adoptionDocs.step_identity_phone',
    'identity-address': 'adoptionDocs.step_identity_address',
    selfie: 'adoptionDocs.step_selfie',
};

function LockIcon() {
    return (
        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
    );
}

function EyeIcon() {
    return (
        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
        </svg>
    );
}

/** The «Ver» button's look (the text-button style of «Quedarme con la de…»). */
const VER_CLASS = 'inline-flex items-center gap-1 min-h-11 px-2 text-xs font-semibold';

/** The switch's track + thumb; the button around it carries role and state. */
function SwitchTrack({ on }: { on: boolean }) {
    return (
        <span
            aria-hidden="true"
            className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors duration-200 ease-in-out ${on ? 'bg-teal-600' : 'bg-stone-300'}`}
        >
            {/* 4px: half-grid exception (toggle thumb offset) */}
            <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform duration-200 ease-in-out ${on ? 'translate-x-5' : 'translate-x-1'}`} />
        </span>
    );
}

/** "…: {state}" for each kind of change a teammate can make (settingChange). */
const CHANGE_KEY: Record<SettingChange, string> = {
    asked: 'adoptionDocs.step_state_shown',
    notAsked: 'adoptionDocs.step_state_hidden',
    // The phone is always asked; this option only says whether it must be answered.
    phoneOptional: 'adoptionDocs.phone_state_optional',
    phoneRequired: 'adoptionDocs.phone_state_required',
    photosRequired: 'adoptionDocs.photos_state_required',
    photosOptional: 'adoptionDocs.photos_state_optional',
    openWording: 'adoptionDocs.way_state_open',
    closedWording: 'adoptionDocs.way_state_closed',
    oldWording: 'adoptionDocs.way_state_old',
    newWording: 'adoptionDocs.way_state_new',
};

/** «otra persona del grupo» can open a sentence. */
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export type StepConflictView = { by: string; theirs: 'hidden' | 'shown' };

type Props = {
    hidden: string[];
    onChange: (h: string[]) => void;
    /** A teammate saved this question while it was being edited. */
    conflicts?: Record<string, StepConflictView>;
    /** A teammate's choice was pulled in on the last save. */
    updatedBy?: Record<string, string>;
    saving?: boolean;
    onKeepMine?: (id: string) => void;
    onKeepTheirs?: (id: string) => void;
    /** The form app's preview URL for a row with these (unsaved) settings; null until the app's address is known. */
    previewSrc?: (row: string) => string | null;
};

export default function FormStepsEditor({ hidden, onChange, conflicts = {}, updatedBy = {}, saving = false, onKeepMine, onKeepTheirs, previewSrc }: Props) {
    const { t } = useLanguage();
    /** The row whose preview is open: one at a time. */
    const [openRow, setOpenRow] = useState<string | null>(null);
    /** Bumped when changing how a question is asked opens its preview: it scrolls into view once drawn. */
    const [reveal, setReveal] = useState<{ row: string; n: number } | null>(null);
    /** A change to how a question is asked shows its result: open the row's preview and bring it into view. */
    const showChange = (id: string) => {
        setOpenRow(id);
        setReveal(r => ({ row: id, n: (r?.n ?? 0) + 1 }));
    };
    const name = (by: string) => by || t('adoptionDocs.someone');
    const hiddenSet = new Set(hidden);
    // 'household' is not a question of its own here: it is the "detailed"
    // choice on the children row (spec 2026-10-04 §2), so it never counts.
    // …nor is a derived step ("¿Para quién es?", asked only after "Es un regalo").
    // …nor the new wording of a topic (it is the "Cómo preguntar" choice on its row), nor a
    // follow-up of a question already counted (spec 2026-10-14 §6).
    const questions = FORM_STEP_IDS.filter(id => id !== 'household'
        && !(DERIVED_FORM_STEPS as readonly string[]).includes(id)
        && !(VARIANT_FORM_STEPS as readonly string[]).includes(id)
        && id !== 'petsCare' && id !== 'sterilizeHow');
    const total = questions.length;
    const shown = questions.filter(id => LOCKED.has(id) || isQuestionOn(id, hidden) || (id === 'children' && isStepAsked('household', hidden))).length;
    const choice = householdQuestion(hidden);

    const label = (id: string) => t(OWN_LABEL_KEYS[id] ?? `petshield.fields.${settingKeyQuestion(id)}`);
    /**
     * A row's label as shown: may break after a slash (<wbr>, so copied text has no
     * hidden character). «castración/esterilización» is
     * one word to the browser (no break after «/»), too wide for a 320px phone, and
     * pushed the switch off the screen.
     */
    const rowLabel = (id: string) => label(id).split('/').map((part, i) => (
        <Fragment key={i}>{i > 0 && <>/<wbr /></>}{part}</Fragment>
    ));
    /** Row labels shrink (and break a word that still doesn't fit) instead of pushing «Ver» and the switch out. */
    const LABEL_FIT = 'min-w-0 break-words';
    /**
     * A row's aside («Siempre se pregunta», «solo perros»): after « · » beside the name
     * from sm up; its own line under the name on a phone, where the « · » was left
     * dangling at the end of a wrapped line.
     */
    const rowNote = (text: string) => (
        <>
            <span className="hidden sm:inline text-xs font-normal text-stone-500"> · </span>
            <span className="block sm:inline text-xs font-normal text-stone-500">{text}</span>
        </>
    );
    /** The stored key a row's switch writes: `on:<id>` for default-off questions. */
    const rowKey = (id: string) => ((DEFAULT_OFF_FORM_STEPS as readonly string[]).includes(id) ? `on:${id}` : id);

    const toggle = (id: string) => {
        const next = new Set(hiddenSet);
        if (next.has(id)) next.delete(id); else next.add(id);
        // Keep form order (options last) so the saved list is stable.
        onChange(inFormOrder(next));
    };

    const choose = (people: boolean) => {
        const next = new Set(hiddenSet);
        if (people) next.add('household'); else next.delete('household');
        onChange(inFormOrder(next));
        showChange('children');
    };

    /** One note under a preview: when (or whether) the question shows up. */
    const noteText = (note: PreviewNote): string => {
        switch (note.kind) {
            case 'off': return t('adoptionDocs.preview_note_off');
            case 'hostOff': return t('adoptionDocs.preview_note_host_off').replace('{host}', label(note.host));
            case 'under': return t(`adoptionDocs.preview_note_under_${note.row}`);
            case 'underHousehold': return t(`adoptionDocs.preview_note_under_${note.host}`);
            case 'species': return t(`adoptionDocs.preview_note_${note.species}`);
            case 'animalLink': return t('adoptionDocs.preview_note_animal_link');
        }
    };

    /** «Ver» / «Ocultar»: opens this row's preview under it. */
    const verButton = (id: string) => {
        const expanded = openRow === id;
        const text = t(expanded ? 'adoptionDocs.preview_hide' : 'adoptionDocs.preview_show');
        return (
            <button
                type="button"
                aria-expanded={expanded}
                aria-label={`${text}: ${label(id)}`}
                onClick={() => { setOpenRow(expanded ? null : id); setReveal(null); }}
                className={`${VER_CLASS} text-teal-700 hover:underline rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600`}
                data-testid={`form-step-${id}-preview-toggle`}
            >
                <EyeIcon />
                {text}
            </button>
        );
    };

    /**
     * Inside a switch row, the room «Ver» sits over: as wide as its wider word
     * (both stacked in one grid cell), so a label never runs under it in any locale.
     */
    const verSpace = () => (
        <span aria-hidden="true" className={`${VER_CLASS} invisible mr-2`}>
            <EyeIcon />
            <span className="grid">
                <span className="col-start-1 row-start-1">{t('adoptionDocs.preview_show')}</span>
                <span className="col-start-1 row-start-1">{t('adoptionDocs.preview_hide')}</span>
            </span>
        </span>
    );

    /** Under an open row: the title, the notes, then the applicant's screen. */
    const previewBlock = (id: string) => {
        const info = previewInfo(id, hidden);
        return (
            <div className="mx-1 mb-3 mt-1 rounded-2xl bg-stone-100 p-3 sm:mx-2 sm:p-4 space-y-3" data-testid={`form-step-${id}-preview`}>
                <p className="text-xs font-semibold text-stone-700">{t('adoptionDocs.preview_title')}</p>
                {info.notes.length > 0 && (
                    <div className="space-y-1" data-testid={`form-step-${id}-preview-note`}>
                        {info.notes.map((note, i) => <p key={i} className="text-xs text-stone-500">{noteText(note)}</p>)}
                    </div>
                )}
                {info.screen && previewSrc && (
                    <QuestionPreview
                        src={previewSrc(id)}
                        row={id}
                        label={`${t('adoptionDocs.preview_title')}: ${label(id)}`}
                        testId={`form-step-${id}-preview-frame`}
                        reveal={reveal?.row === id ? reveal.n : null}
                    />
                )}
            </div>
        );
    };

    const phoneRequired = isPhoneRequired(hidden);

    const conflictBanner = (key: string, conflict: StepConflictView) => (
        <div role="alert" className="mx-2 mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 space-y-1" data-testid={`form-step-${key}-conflict`}>
            <p className="text-xs text-amber-900">
                {capitalize(t('adoptionDocs.step_conflict')
                    .replace('{name}', name(conflict.by))
                    .replace('{state}', t(CHANGE_KEY[settingChange(key, conflict.theirs === 'hidden')])))}
                {key === 'household' && <> ({label('household')})</>}
                {key.startsWith('way:') && <> ({label(key)})</>}
                {key === 'phone-optional' && <> ({t('adoptionDocs.phone_required_question')})</>}
                {(key === 'on:photos' || key === 'photos-required') && <> ({t('adoptionDocs.photos_ask')})</>}
            </p>
            <div className="flex flex-wrap gap-2">
                <button type="button" disabled={saving} onClick={() => onKeepTheirs?.(key)} className="min-h-11 px-2 text-xs font-semibold text-teal-700 hover:underline disabled:opacity-40" data-testid={`form-step-${key}-keep-theirs`}>
                    {t('adoptionDocs.step_keep_theirs').replace('{name}', name(conflict.by))}
                </button>
                <button type="button" disabled={saving} onClick={() => onKeepMine?.(key)} className="min-h-11 px-2 text-xs font-semibold text-teal-700 hover:underline disabled:opacity-40" data-testid={`form-step-${key}-keep-mine`}>
                    {t('adoptionDocs.step_keep_mine')}
                </button>
            </div>
        </div>
    );

    /** Under the children row: ask it simply, or as the people list. */
    const householdChoice = () => (
        <div role="radiogroup" aria-label={t('adoptionDocs.household_choice_label')} className="flex flex-wrap gap-2 px-4 pb-3">
            {([['children', 'adoptionDocs.household_choice_children'], ['people', 'adoptionDocs.household_choice_people']] as const).map(([value, key]) => (
                <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={choice === value}
                    onClick={() => choose(value === 'people')}
                    data-testid={`household-choice-${value}`}
                    className={`min-h-11 px-4 py-2 rounded-xl text-[13px] font-bold border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${choice === value
                        ? 'bg-teal-600 text-white border-transparent'
                        : 'bg-white text-stone-700 border-stone-200 hover:bg-[var(--accent-subtle-bg)]'}`}
                >
                    {t(key)}
                </button>
            ))}
        </div>
    );

    /** Under the phone row: always asked, but answering it can be optional (spec Part 3). */
    const phoneRequirement = () => (
        <>
            {conflicts['phone-optional'] && conflictBanner('phone-optional', conflicts['phone-optional'])}
            {updatedBy['phone-optional'] !== undefined && !conflicts['phone-optional'] && (
                <p className="px-4 pt-2 text-xs font-semibold text-teal-700" data-testid="form-step-phone-optional-updated-by">
                    {t('adoptionDocs.updated_by').replace('{name}', name(updatedBy['phone-optional']))}
                </p>
            )}
            <button
                type="button"
                role="switch"
                aria-checked={phoneRequired}
                onClick={() => { toggle('phone-optional'); showChange('identity-phone'); }}
                className="w-full flex items-center justify-between gap-4 min-h-11 pl-8 pr-4 py-2 text-left rounded-xl hover:bg-stone-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors"
                data-testid="form-step-phone-required"
            >
                <span className={`text-sm ${phoneRequired ? 'text-stone-900' : 'text-stone-500'}`}>{t('adoptionDocs.phone_required')}</span>
                <SwitchTrack on={phoneRequired} />
            </button>
        </>
    );

    /** Release 3: options or free text, for a question in OPEN_CAPABLE_STEPS. */
    const styleChoice = (id: string) => {
        const style = answerStyle(id, hidden);
        return (
            <div role="radiogroup" aria-label={t('adoptionDocs.household_choice_label')} className="flex flex-wrap gap-2 px-4 pb-3">
                {(['closed', 'open'] as const).map(value => (
                    <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={style === value}
                        onClick={() => { onChange(setAnswerStyle(id, value, hidden)); showChange(id); }}
                        data-testid={`style-${id}-${value}`}
                        className={`min-h-11 px-4 py-2 rounded-xl text-[13px] font-bold border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${style === value
                            ? 'bg-teal-600 text-white border-transparent'
                            : 'bg-white text-stone-700 border-stone-200 hover:bg-[var(--accent-subtle-bg)]'}`}
                    >
                        {t(value === 'open' ? 'adoptionDocs.way_open' : 'adoptionDocs.way_closed')}
                    </button>
                ))}
            </div>
        );
    };

    /** A sub-switch under a question row: its own key, banners and indent (photos, release 2). */
    const subSwitch = (key: string, on: boolean, labelKey: string, testId: string, indent: string, row: string) => (
        <>
            {conflicts[key] && conflictBanner(key, conflicts[key])}
            {updatedBy[key] !== undefined && !conflicts[key] && (
                <p className="px-4 pt-2 text-xs font-semibold text-teal-700" data-testid={`${testId}-updated-by`}>
                    {t('adoptionDocs.updated_by').replace('{name}', name(updatedBy[key]))}
                </p>
            )}
            <button
                type="button"
                role="switch"
                aria-checked={on}
                onClick={() => { toggle(key); showChange(row); }}
                className={`w-full flex items-center justify-between gap-4 min-h-11 ${indent} pr-4 py-2 text-left rounded-xl hover:bg-stone-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors`}
                data-testid={testId}
            >
                <span className={`text-sm ${on ? 'text-stone-900' : 'text-stone-500'}`}>{t(labelKey)}</span>
                <SwitchTrack on={on} />
            </button>
        </>
    );

    /** Under "Espacios protegidos": ask for photos, and whether they're required (release 2). */
    const photoSwitches = () => (
        <>
            {subSwitch('on:photos', photosOn(hidden), 'adoptionDocs.photos_ask', 'form-step-photos', 'pl-8', 'isSafe')}
            {photosOn(hidden) && subSwitch('photos-required', photosRequired(hidden), 'adoptionDocs.photos_required', 'form-step-photos-required', 'pl-12', 'isSafe')}
        </>
    );

    /** Under "mascotas previas" and "mudanza": the new question or the old one (spec 2026-10-14 §2.3). */
    const wayChoice = (id: 'petExperience' | 'movingPlans') => {
        const way = questionWay(id, hidden);
        return (
            <div role="radiogroup" aria-label={t('adoptionDocs.household_choice_label')} className="flex flex-wrap gap-2 px-4 pb-3">
                {(['new', 'old', 'open'] as const).map(value => (
                    <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={way === value}
                        onClick={() => { onChange(setQuestionWay(id, value, hidden)); showChange(id); }}
                        data-testid={`way-${id}-${value}`}
                        className={`min-h-11 px-4 py-2 rounded-xl text-[13px] font-bold border text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${way === value
                            ? 'bg-teal-600 text-white border-transparent'
                            : 'bg-white text-stone-700 border-stone-200 hover:bg-[var(--accent-subtle-bg)]'}`}
                    >
                        {t(value === 'open' ? 'adoptionDocs.way_open' : `adoptionDocs.way_${id}_${value}`)}
                    </button>
                ))}
            </div>
        );
    };

    const row = (id: string) => {
        if (LOCKED.has(id)) {
            // Same columns as a switch row: «Ver» over the same space, the lock where the
            // switch sits, and «Siempre se pregunta» beside the name like «solo perros».
            const locked = (
                <div className="relative">
                    <div className="flex items-center justify-between gap-4 min-h-11 px-4 py-2" data-testid={`form-step-${id}`}>
                        <span className={`${LABEL_FIT} text-sm font-medium text-stone-700`}>
                            {rowLabel(id)}
                            {rowNote(t('adoptionDocs.always_asked'))}
                        </span>
                        <span className="flex items-center shrink-0">
                            {verSpace()}
                            <span className="inline-flex w-10 justify-center text-stone-500"><LockIcon /></span>
                        </span>
                    </div>
                    <span className="absolute right-16 top-1/2 z-10 -translate-y-1/2">{verButton(id)}</span>
                </div>
            );
            return (
                <li key={id}>
                    {locked}
                    {id === 'identity-phone' && phoneRequirement()}
                    {openRow === id && previewBlock(id)}
                </li>
            );
        }
        const on = isQuestionOn(id, hidden);
        const key = rowKey(id);
        const conflict = conflicts[key];
        const wayKey = `way:${id}:old`;
        const openKey = `way:${id}:open`;
        const openCapable = (OPEN_CAPABLE_STEPS as readonly string[]).includes(id);
        const threeWays = id === 'petExperience' || id === 'movingPlans';
        const species = (SPECIES_ONLY_STEPS as Record<string, string>)[id];
        return (
            <li key={id}>
                {conflict && conflictBanner(key, conflict)}
                {id === 'children' && conflicts.household && conflictBanner('household', conflicts.household)}
                {conflicts[wayKey] && conflictBanner(wayKey, conflicts[wayKey])}
                {conflicts[openKey] && conflictBanner(openKey, conflicts[openKey])}
                {updatedBy[key] !== undefined && !conflict && (
                    <p className="px-4 pt-2 text-xs font-semibold text-teal-700" data-testid={`form-step-${id}-updated-by`}>
                        {t('adoptionDocs.updated_by').replace('{name}', name(updatedBy[key]))}
                    </p>
                )}
                {updatedBy[wayKey] !== undefined && !conflicts[wayKey] && (
                    <p className="px-4 pt-2 text-xs font-semibold text-teal-700" data-testid={`form-step-${id}-way-updated-by`}>
                        {t('adoptionDocs.updated_by').replace('{name}', name(updatedBy[wayKey]))}
                    </p>
                )}
                {id === 'children' && updatedBy.household !== undefined && !conflicts.household && (
                    <p className="px-4 pt-2 text-xs font-semibold text-teal-700" data-testid="form-step-household-updated-by">
                        {t('adoptionDocs.updated_by').replace('{name}', name(updatedBy.household))}
                    </p>
                )}
                {/* «Ver» sits over the switch row (a button can't nest in one); the switch keeps the rest of the row. */}
                <div className="relative">
                    <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        onClick={() => onChange(toggleQuestion(id, hidden))}
                        className="w-full flex items-center justify-between gap-4 min-h-11 px-4 py-2 text-left rounded-xl hover:bg-stone-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors"
                        data-testid={`form-step-${id}`}
                    >
                        <span className={`${LABEL_FIT} text-sm font-medium ${on ? 'text-stone-900' : 'text-stone-500'}`}>
                            {rowLabel(id)}
                            {species && rowNote(t(`adoptionDocs.only_${species}`))}
                        </span>
                        <span className="flex items-center shrink-0">
                            {verSpace()}
                            <SwitchTrack on={on} />
                        </span>
                    </button>
                    {/* right-16 = the row's 16px padding + the 40px track + the space's 8px margin. */}
                    <span className="absolute right-16 top-1/2 z-10 -translate-y-1/2">{verButton(id)}</span>
                </div>
                {id === 'children' && on && householdChoice()}
                {id === 'isSafe' && on && photoSwitches()}
                {threeWays && on && wayChoice(id as 'petExperience' | 'movingPlans')}
                {openCapable && !threeWays && on && styleChoice(id)}
                {openRow === id && previewBlock(id)}
            </li>
        );
    };

    return (
        <div className="space-y-4">
            <p className="text-sm font-semibold text-stone-700" aria-live="polite" data-testid="form-steps-counter">
                {t('adoptionDocs.form_counter').replace('{shown}', String(shown)).replace('{total}', String(total))}
            </p>

            <ul className="rounded-2xl border border-stone-200 bg-white p-1">
                {row('legal')}
            </ul>

            {FORM_STEP_GROUPS.map(group => (
                <section key={group.key}>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-2">
                        {t(`adoptionDocs.group_${group.key}`)}
                    </h3>
                    <ul className="rounded-2xl border border-stone-200 bg-white divide-y divide-stone-100 p-1">
                        {group.steps.filter(id => id !== 'household').map(id => row(id))}
                    </ul>
                </section>
            ))}
        </div>
    );
}
