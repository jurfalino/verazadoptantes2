import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react'
import './petshield.css'
import { useT } from './i18n/LocaleContext'
import {
    FORM_STEP_IDS, formStepsToAsk, withPhoneRequirement, stepsForAnswers, stepAfter, photosOn, photosRequired, isAskedOpen, draftKey, LEGACY_DRAFT_KEY, restoreStepIndex, resolveDraft, buildSubmitBody, childrenAnswer,
} from './lib/adoptionDocs'
import GiftRecipient, { type Recipient } from './components/GiftRecipient'
import { adaptStepForGift, isGift, recipientFirstName, giftRecipientProblem, settleGiftAnswers } from './lib/giftFlow'
import HouseholdPeople, { type Person } from './components/HouseholdPeople'
import { canLeaveHouseholdStep, householdStepTitleKey, type DraftPerson } from './lib/householdPeopleForm'
import { followUpsUnder, FOLLOW_UP_HOSTS } from './lib/formQuestions'
import FollowUps, { type ChoiceQuestion } from './components/FollowUps'
import PhotoPicker from './components/PhotoPicker'
import { withOpenSteps, isAnswered, openText, type OpenTextStep } from './lib/openAnswers'
import { draftAnswers, photosMissing, missingPhotosStep, MAX_PROTECTION_PHOTOS } from './lib/formPhotos'
import { shrinkImage } from './lib/imageShrink'
import { formAnimalFromConfig, type FormAnimal } from './lib/formAnimal'
import { PawIcon } from './components/Icons'
import { applyBranding, parseBranding, type PublicBranding } from './lib/branding'
import { BrandBar, BrandLinks, BrandLogo, brandLinkList } from './components/BrandHeader'
import { httpsOnly } from './lib/brandLinks'
import { PREVIEW_SCREEN_HEIGHT, type PreviewTarget } from './lib/formPreview'

// ══════════════════════════════════════════════
// TYPES — JSON Schema
// ══════════════════════════════════════════════

interface ConsentStep {
    id: string; type: 'consent'; title: string; body: string;
    legalRef?: string; linkUrl?: string; linkLabel?: string;
}
interface TextFieldsStep {
    id: string; type: 'text-fields'; title: string; subtitle?: string;
    fields: Array<{ name: string; label: string; placeholder?: string; required?: boolean; validation?: 'email' | 'phone-ar' }>;
}
interface GeolocationStep {
    id: string; type: 'geolocation'; question: string;
    yesLabel?: string; noLabel?: string;
}
interface CameraUploadStep {
    id: string; type: 'camera-upload'; title: string; instructions?: string;
}
interface IconCardsStep {
    id: string; type: 'icon-cards'; title: string;
    options: Array<{ value: string; label: string; icon: string }>;
    warning?: { triggerValue: string; message: string };
}
interface SegmentedCardsStep {
    id: string; type: 'segmented-cards'; title: string;
    options: Array<{ value: string; label: string }>;
}
interface ToggleStep {
    id: string; type: 'toggle'; label: string; description?: string;
}
interface ChecklistStep {
    id: string; type: 'checklist'; title: string;
    options: Array<{ value: string; label: string; icon: string }>;
}

interface PetCounterStep {
    id: string; type: 'pet-counter'; title: string; subtitle?: string;
    petTypes: Array<{ value: string; label: string; icon: string }>;
}

/** A closed question whose answers are too long for cards: one full-width button per option (spec 2026-10-14). */
interface ChoiceListStep {
    id: string; type: 'choice-list'; title: string;
    options: Array<{ value: string; label: string; withText?: { key: string; label: string } }>;
}

/** "¿Para quién es?" — asked only after "Es un regalo" (spec Part 2 §7). */
interface GiftRecipientStep {
    id: string; type: 'gift-recipient'; title: string; subtitle?: string;
}

/** "¿Quiénes viven en la casa?" — the people list, an alternative to 'children' (spec 2026-10-04). */
interface HouseholdPeopleStep {
    id: string; type: 'household-people'; title: string; subtitle?: string;
}

type FormStep = ConsentStep | TextFieldsStep | GeolocationStep | CameraUploadStep
    | IconCardsStep | SegmentedCardsStep | ToggleStep | ChecklistStep | PetCounterStep | HouseholdPeopleStep | GiftRecipientStep | ChoiceListStep | OpenTextStep;

// ══════════════════════════════════════════════
// SVG ICONS
// ══════════════════════════════════════════════

const ICONS: Record<string, React.ReactNode> = {
    dog: (
        <svg viewBox="0 0 64 64" fill="none">
            {/* Floppy ears */}
            <ellipse cx="16" cy="28" rx="8" ry="14" fill="#6366f1" transform="rotate(-15 16 28)" />
            <ellipse cx="48" cy="28" rx="8" ry="14" fill="#6366f1" transform="rotate(15 48 28)" />
            {/* Head */}
            <ellipse cx="32" cy="32" rx="18" ry="17" fill="#818cf8" />
            {/* Inner ears */}
            <ellipse cx="16" cy="27" rx="5" ry="10" fill="#a5b4fc" transform="rotate(-15 16 27)" />
            <ellipse cx="48" cy="27" rx="5" ry="10" fill="#a5b4fc" transform="rotate(15 48 27)" />
            {/* Muzzle */}
            <ellipse cx="32" cy="38" rx="10" ry="8" fill="#c7d2fe" />
            {/* Eyes */}
            <circle cx="24" cy="29" r="3.5" fill="#1e1b4b" />
            <circle cx="40" cy="29" r="3.5" fill="#1e1b4b" />
            <circle cx="25.5" cy="27.5" r="1.2" fill="white" />
            <circle cx="41.5" cy="27.5" r="1.2" fill="white" />
            {/* Nose */}
            <ellipse cx="32" cy="35" rx="3.5" ry="2.5" fill="#1e1b4b" />
            <ellipse cx="32" cy="34.5" rx="1.5" ry="0.8" fill="#4338ca" opacity="0.4" />
            {/* Tongue */}
            <path d="M30 38c0 0 1 5 2 5s2-5 2-5" fill="#f472b6" />
            {/* Mouth */}
            <path d="M28 37.5c2 1.5 6 1.5 8 0" stroke="#1e1b4b" strokeWidth="1" strokeLinecap="round" fill="none" />
        </svg>
    ),
    sadDog: (
        <svg viewBox="0 0 64 64" fill="none">
            {/* Droopy ears */}
            <ellipse cx="14" cy="32" rx="9" ry="12" fill="#6366f1" transform="rotate(-25 14 32)" />
            <ellipse cx="50" cy="32" rx="9" ry="12" fill="#6366f1" transform="rotate(25 50 32)" />
            {/* Head */}
            <ellipse cx="32" cy="34" rx="18" ry="17" fill="#818cf8" />
            {/* Inner ears */}
            <ellipse cx="14" cy="31" rx="5" ry="8" fill="#a5b4fc" transform="rotate(-25 14 31)" />
            <ellipse cx="50" cy="31" rx="5" ry="8" fill="#a5b4fc" transform="rotate(25 50 31)" />
            {/* Muzzle */}
            <ellipse cx="32" cy="40" rx="10" ry="8" fill="#c7d2fe" />
            {/* Sad eyes (downward curves) */}
            <path d="M22 30c2 2 4 2 5 0" stroke="#1e1b4b" strokeWidth="1.5" strokeLinecap="round" fill="none" />
            <path d="M38 30c2 2 4 2 5 0" stroke="#1e1b4b" strokeWidth="1.5" strokeLinecap="round" fill="none" />
            <circle cx="24" cy="28" r="1" fill="#1e1b4b" opacity="0.6" />
            <circle cx="40" cy="28" r="1" fill="#1e1b4b" opacity="0.6" />
            {/* Nose */}
            <ellipse cx="32" cy="37" rx="3.5" ry="2.5" fill="#1e1b4b" />
            {/* Sad mouth (downturned) */}
            <path d="M26 42c2-1.5 6-1.5 8 0" stroke="#1e1b4b" strokeWidth="1.2" strokeLinecap="round" fill="none" />
        </svg>
    ),
    cat: (
        <svg viewBox="0 0 64 64" fill="none">
            {/* Ears */}
            <path d="M14 12l-2 20 14-8z" fill="#818cf8" />
            <path d="M50 12l2 20-14-8z" fill="#818cf8" />
            <path d="M16 15l-1 15 10-6z" fill="#c7d2fe" />
            <path d="M48 15l1 15-10-6z" fill="#c7d2fe" />
            {/* Head */}
            <ellipse cx="32" cy="36" rx="18" ry="16" fill="#818cf8" />
            {/* Inner face */}
            <ellipse cx="32" cy="38" rx="12" ry="10" fill="#a5b4fc" opacity="0.5" />
            {/* Eyes */}
            <ellipse cx="24" cy="33" rx="3.5" ry="4" fill="#1e1b4b" />
            <ellipse cx="40" cy="33" rx="3.5" ry="4" fill="#1e1b4b" />
            <ellipse cx="24" cy="33" rx="2" ry="3.5" fill="#4f46e5" />
            <ellipse cx="40" cy="33" rx="2" ry="3.5" fill="#4f46e5" />
            <circle cx="23" cy="31.5" r="1" fill="white" />
            <circle cx="39" cy="31.5" r="1" fill="white" />
            {/* Nose */}
            <path d="M30.5 39l1.5 1.5 1.5-1.5z" fill="#f472b6" />
            {/* Mouth */}
            <path d="M32 40.5c-2 2-4 2-5 1.5" stroke="#1e1b4b" strokeWidth="1" strokeLinecap="round" fill="none" />
            <path d="M32 40.5c2 2 4 2 5 1.5" stroke="#1e1b4b" strokeWidth="1" strokeLinecap="round" fill="none" />
            {/* Whiskers */}
            <line x1="19" y1="37" x2="8" y2="35" stroke="#a5b4fc" strokeWidth="1.2" strokeLinecap="round" />
            <line x1="19" y1="40" x2="7" y2="41" stroke="#a5b4fc" strokeWidth="1.2" strokeLinecap="round" />
            <line x1="19" y1="43" x2="9" y2="46" stroke="#a5b4fc" strokeWidth="1.2" strokeLinecap="round" />
            <line x1="45" y1="37" x2="56" y2="35" stroke="#a5b4fc" strokeWidth="1.2" strokeLinecap="round" />
            <line x1="45" y1="40" x2="57" y2="41" stroke="#a5b4fc" strokeWidth="1.2" strokeLinecap="round" />
            <line x1="45" y1="43" x2="55" y2="46" stroke="#a5b4fc" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
    ),
    bird: (
        <svg viewBox="0 0 64 64" fill="none">
            {/* Tail feathers */}
            <path d="M8 28c-2-4-3-10 0-12s6 4 8 8" fill="#6366f1" opacity="0.6" />
            <path d="M10 30c-3-2-6-8-4-11s7 2 9 6" fill="#818cf8" opacity="0.5" />
            {/* Body */}
            <ellipse cx="30" cy="32" rx="18" ry="13" fill="#818cf8" />
            <ellipse cx="30" cy="34" rx="14" ry="9" fill="#a5b4fc" opacity="0.4" />
            {/* Wing */}
            <path d="M20 26c4-6 14-8 20-4-2 2-8 6-14 6s-6-2-6-2z" fill="#6366f1" opacity="0.5" />
            {/* Head */}
            <circle cx="46" cy="24" r="9" fill="#818cf8" />
            <circle cx="46" cy="24" r="6" fill="#a5b4fc" opacity="0.3" />
            {/* Eye */}
            <circle cx="49" cy="22" r="2.5" fill="#1e1b4b" />
            <circle cx="50" cy="21" r="0.8" fill="white" />
            {/* Beak */}
            <path d="M55 25l8-2-3 4z" fill="#fbbf24" />
            <path d="M55 25l8-2-4 1z" fill="#f59e0b" />
            {/* Legs */}
            <path d="M25 44l-2 8m0 0l-3-1m3 1l3-1" stroke="#f59e0b" strokeWidth="1.5" strokeLinecap="round" fill="none" />
            <path d="M33 44l1 8m0 0l-3-1m3 1l3-1" stroke="#f59e0b" strokeWidth="1.5" strokeLinecap="round" fill="none" />
            {/* Cheek blush */}
            <circle cx="43" cy="27" r="2" fill="#f472b6" opacity="0.3" />
        </svg>
    ),
    other: (
        <svg viewBox="0 0 64 64" fill="none">
            {/* Main pad */}
            <ellipse cx="32" cy="40" rx="14" ry="11" fill="#818cf8" />
            <ellipse cx="32" cy="39" rx="10" ry="7" fill="#a5b4fc" opacity="0.4" />
            {/* Toe pads */}
            <ellipse cx="18" cy="24" rx="6" ry="8" fill="#818cf8" transform="rotate(-15 18 24)" />
            <ellipse cx="28" cy="18" rx="5.5" ry="7.5" fill="#818cf8" transform="rotate(-5 28 18)" />
            <ellipse cx="38" cy="18" rx="5.5" ry="7.5" fill="#818cf8" transform="rotate(5 38 18)" />
            <ellipse cx="46" cy="24" rx="6" ry="8" fill="#818cf8" transform="rotate(15 46 24)" />
            {/* Toe highlights */}
            <ellipse cx="18" cy="22" rx="3" ry="4.5" fill="#a5b4fc" opacity="0.4" transform="rotate(-15 18 22)" />
            <ellipse cx="28" cy="16" rx="3" ry="4" fill="#a5b4fc" opacity="0.4" transform="rotate(-5 28 16)" />
            <ellipse cx="38" cy="16" rx="3" ry="4" fill="#a5b4fc" opacity="0.4" transform="rotate(5 38 16)" />
            <ellipse cx="46" cy="22" rx="3" ry="4.5" fill="#a5b4fc" opacity="0.4" transform="rotate(15 46 22)" />
        </svg>
    ),
    self: (
        <svg viewBox="0 0 64 64" fill="none">
            <circle cx="32" cy="20" r="10" fill="#818cf8" />
            <circle cx="32" cy="18" r="6" fill="#a5b4fc" opacity="0.3" />
            <path d="M16 54c0-12 7-18 16-18s16 6 16 18" fill="#a5b4fc" opacity="0.6" />
            <circle cx="29" cy="18" r="1.5" fill="#1e1b4b" /><circle cx="35" cy="18" r="1.5" fill="#1e1b4b" />
            <path d="M29 23c1.5 1.5 4.5 1.5 6 0" stroke="#1e1b4b" strokeWidth="1" strokeLinecap="round" fill="none" />
        </svg>
    ),
    gift: (
        <svg viewBox="0 0 64 64" fill="none">
            <rect x="14" y="30" width="36" height="22" rx="4" fill="#818cf8" />
            <rect x="14" y="24" width="36" height="10" rx="4" fill="#a5b4fc" />
            <rect x="29" y="24" width="6" height="28" fill="#6366f1" opacity="0.4" />
            <path d="M32 24c-3-6-8-10-12-8s-2 6 2 8h10z" fill="#c7d2fe" />
            <path d="M32 24c3-6 8-10 12-8s2 6-2 8H32z" fill="#e0e7ff" />
            <circle cx="32" cy="24" r="3" fill="#6366f1" />
        </svg>
    ),
    children: (
        <svg viewBox="0 0 48 48" fill="none">
            <circle cx="20" cy="14" r="7" fill="#818cf8" />
            <path d="M10 42c0-8 5-14 10-14s10 6 10 14" fill="#a5b4fc" opacity="0.5" />
            <circle cx="17.5" cy="13" r="1.2" fill="#1e1b4b" /><circle cx="22.5" cy="13" r="1.2" fill="#1e1b4b" />
            <circle cx="36" cy="18" r="5" fill="#a5b4fc" />
            <path d="M28 42c0-6 4-10 8-10s8 4 8 10" fill="#c7d2fe" opacity="0.5" />
            <circle cx="34.5" cy="17" r="1" fill="#1e1b4b" /><circle cx="37.5" cy="17" r="1" fill="#1e1b4b" />
        </svg>
    ),
    pets: (
        <svg viewBox="0 0 48 48" fill="none">
            <ellipse cx="24" cy="30" rx="10" ry="8" fill="#a5b4fc" />
            <ellipse cx="12" cy="18" rx="5" ry="6.5" fill="#818cf8" transform="rotate(-10 12 18)" />
            <ellipse cx="22" cy="13" rx="4.5" ry="6" fill="#818cf8" />
            <ellipse cx="32" cy="13" rx="4.5" ry="6" fill="#818cf8" />
            <ellipse cx="40" cy="18" rx="5" ry="6.5" fill="#818cf8" transform="rotate(10 40 18)" />
        </svg>
    ),
    outdoor: (
        <svg viewBox="0 0 48 48" fill="none">
            <rect x="8" y="24" width="32" height="16" rx="2" fill="#818cf8" opacity="0.3" />
            <path d="M8 24l16-14 16 14z" fill="#818cf8" />
            <path d="M12 24l12-10 12 10z" fill="#a5b4fc" opacity="0.3" />
            <rect x="20" y="30" width="8" height="10" rx="1.5" fill="#a5b4fc" />
            <circle cx="26" cy="35" r="1" fill="#6366f1" />
            <rect x="12" y="28" width="5" height="4" rx="0.5" fill="#c7d2fe" opacity="0.5" />
            <rect x="31" y="28" width="5" height="4" rx="0.5" fill="#c7d2fe" opacity="0.5" />
            <rect x="30" y="10" width="3" height="8" rx="1" fill="#818cf8" opacity="0.6" />
            <circle cx="40" cy="10" r="4" fill="#fbbf24" opacity="0.5" />
        </svg>
    ),
    presence: (
        <svg viewBox="0 0 48 48" fill="none">
            <rect x="8" y="12" width="32" height="24" rx="3" fill="#818cf8" opacity="0.3" />
            <rect x="12" y="16" width="24" height="16" rx="2" fill="#a5b4fc" opacity="0.3" />
            <rect x="8" y="36" width="32" height="4" rx="1" fill="#818cf8" opacity="0.4" />
            <circle cx="24" cy="24" r="6" fill="#818cf8" opacity="0.5" />
            <circle cx="24" cy="22" r="3" fill="#a5b4fc" />
            <path d="M19 29c0-3 2-5 5-5s5 2 5 5" fill="#a5b4fc" opacity="0.6" />
        </svg>
    ),
    apartment: (
        <svg viewBox="0 0 48 48" fill="none">
            <rect x="6" y="18" width="36" height="24" rx="2" fill="#818cf8" />
            <rect x="6" y="18" width="36" height="8" fill="#a5b4fc" opacity="0.5" />
            <line x1="6" y1="26" x2="42" y2="26" stroke="#6366f1" strokeWidth="1" opacity="0.5" />
            <line x1="6" y1="34" x2="42" y2="34" stroke="#6366f1" strokeWidth="1" opacity="0.5" />
            <rect x="12" y="22" width="5" height="4" rx="0.5" fill="#c7d2fe" />
            <rect x="22" y="22" width="5" height="4" rx="0.5" fill="#c7d2fe" />
            <rect x="32" y="22" width="5" height="4" rx="0.5" fill="#c7d2fe" />
            <rect x="12" y="30" width="5" height="4" rx="0.5" fill="#c7d2fe" />
            <rect x="22" y="30" width="5" height="4" rx="0.5" fill="#c7d2fe" />
            <rect x="32" y="30" width="5" height="4" rx="0.5" fill="#c7d2fe" />
        </svg>
    ),
    indoor: (
        <svg viewBox="0 0 48 48" fill="none">
            <rect x="8" y="8" width="32" height="28" rx="2" fill="#818cf8" opacity="0.4" />
            <rect x="14" y="14" width="20" height="16" rx="1" fill="#a5b4fc" opacity="0.5" />
            <path d="M22 14v16M26 14v16M14 22h20" stroke="#6366f1" strokeWidth="1.2" opacity="0.6" />
            <rect x="8" y="36" width="32" height="4" rx="1" fill="#818cf8" opacity="0.5" />
        </svg>
    ),
    patio: (
        <svg viewBox="0 0 48 48" fill="none">
            <rect x="6" y="28" width="36" height="14" rx="6" fill="#22c55e" opacity="0.95" />
            <circle cx="24" cy="14" r="10" fill="#fbbf24" opacity="0.95" />
            <circle cx="24" cy="12" r="6" fill="#fde68a" opacity="0.7" />
        </svg>
    ),
    noPatio: (
        <svg viewBox="0 0 48 48" fill="none">
            <rect x="10" y="14" width="28" height="24" rx="2" fill="#818cf8" opacity="0.5" />
            <rect x="10" y="14" width="28" height="6" fill="#a5b4fc" opacity="0.6" />
            <line x1="10" y1="26" x2="38" y2="26" stroke="#6366f1" strokeWidth="1" opacity="0.5" />
            <line x1="10" y1="34" x2="38" y2="34" stroke="#6366f1" strokeWidth="1" opacity="0.5" />
            <rect x="16" y="18" width="5" height="4" rx="0.5" fill="#c7d2fe" />
            <rect x="27" y="18" width="5" height="4" rx="0.5" fill="#c7d2fe" />
            <rect x="10" y="38" width="28" height="4" rx="1" fill="#64748b" opacity="0.4" />
        </svg>
    ),
    unfenced: (
        <svg viewBox="0 0 48 48" fill="none">
            <path d="M8 38V18l16-10 16 10v20" stroke="#818cf8" strokeWidth="2" fill="none" strokeLinejoin="round" />
            <path d="M8 38V18l16-10 16 10v20" stroke="#a5b4fc" strokeWidth="1" fill="none" strokeLinejoin="round" opacity="0.5" />
            <line x1="8" y1="24" x2="40" y2="24" stroke="#818cf8" strokeWidth="1.5" strokeDasharray="3 2" opacity="0.7" />
        </svg>
    ),
    decline: (
        <svg viewBox="0 0 48 48" fill="none">
            <circle cx="24" cy="24" r="16" fill="#818cf8" opacity="0.3" />
            <circle cx="24" cy="24" r="12" fill="#a5b4fc" opacity="0.4" />
            <path d="M16 24h16" stroke="#6366f1" strokeWidth="3" strokeLinecap="round" />
        </svg>
    ),
    maybe: (
        <svg viewBox="0 0 48 48" fill="none">
            <circle cx="24" cy="24" r="14" fill="#818cf8" opacity="0.3" />
            <path d="M24 18v4M24 28v2" stroke="#6366f1" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="24" cy="34" r="2.5" fill="#6366f1" />
        </svg>
    ),
    sitter: (
        <svg viewBox="0 0 48 48" fill="none">
            <circle cx="24" cy="14" r="8" fill="#818cf8" />
            <path d="M10 42c0-10 6-16 14-16s14 6 14 16" fill="#a5b4fc" opacity="0.6" />
            <path d="M20 28l4 4 8-10" stroke="#34d399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
    ),
}

// ══════════════════════════════════════════════
// VALIDATION
// ══════════════════════════════════════════════

const VALIDATORS: Record<string, (v: string) => boolean> = {
    email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    'phone-ar': (v) => /^[\d+\s()-]{7,}$/.test(v),
}

const API_URL = import.meta.env.VITE_API_URL || ''

// ══════════════════════════════════════════════
// COMPONENT
// ══════════════════════════════════════════════

// `preview` (/form/preview, spec 2026-12-09): one screen from the editor's unsaved
// settings — inert, no draft, no navigation, nothing sent; only the group's look is fetched.
export default function PetShieldForm({ userId, animalId, groupHint, preview, onPreviewReady }: { userId: string | null; animalId?: string | null; groupHint?: string | null; preview?: PreviewTarget; onPreviewReady?: () => void }) {
    const { t } = useT()

    // Schema lives inside the component so option/title text can resolve through
    // t(). Shape is identical to the former module-level const — only the
    // user-visible strings became translation keys; ids/values/validation/icons
    // are unchanged. The explicit <FormStep[]> generic preserves the
    // discriminated-union narrowing the renderers rely on.
    const DEFAULT_SCHEMA = useMemo<FormStep[]>(() => [
        {
            id: 'legal', type: 'consent', title: t('form.legal_title'),
            body: t('form.legal_body'),
        },
        // Preferences & situation first (honesty-friendly order)
        {
            id: 'species', type: 'icon-cards', title: t('form.q_species_title'),
            options: [
                { value: 'dog', label: t('form.opt_dog'), icon: 'dog' },
                { value: 'cat', label: t('form.opt_cat'), icon: 'cat' },
                { value: 'other', label: t('form.opt_other'), icon: 'other' },
            ],
        },
        {
            id: 'lifeStage', type: 'segmented-cards', title: t('form.q_lifestage_title'),
            options: [
                { value: 'puppy', label: t('form.opt_puppy') },
                { value: 'young', label: t('form.opt_young') },
                { value: 'senior', label: t('form.opt_senior') },
                { value: 'none', label: t('form.opt_no_preference') },
            ],
        },
        {
            id: 'specialNeeds', type: 'toggle',
            label: t('form.q_special_needs_label'),
            description: t('form.q_special_needs_desc'),
        },
        {
            id: 'intent', type: 'icon-cards', title: t('form.q_intent_title'),
            options: [
                { value: 'self', label: t('form.opt_intent_self'), icon: 'self' },
                { value: 'gift', label: t('form.opt_intent_gift'), icon: 'gift' },
            ],
        },
        {
            id: 'carer', type: 'choice-list', title: t('form.q_carer_title'),
            options: [
                { value: 'me', label: t('form.opt_carer_me') },
                { value: 'otherAdult', label: t('form.opt_carer_otherAdult') },
                { value: 'minor', label: t('form.opt_carer_minor') },
            ],
        },
        {
            id: 'giftRecipient', type: 'gift-recipient', title: t('form.q_gift_recipient_title'), subtitle: t('form.q_gift_recipient_subtitle'),
        },
        {
            id: 'children', type: 'segmented-cards', title: t('form.q_children_title'),
            options: [
                { value: 'none', label: t('form.opt_no') },
                { value: '1', label: '1' },
                { value: '2', label: '2' },
                { value: '3+', label: '3+' },
            ],
        },
        {
            id: 'allergy', type: 'choice-list', title: t('form.q_allergy_title'),
            options: [
                { value: 'no', label: t('form.opt_no') },
                { value: 'yes', label: t('form.opt_yes') },
                { value: 'unknown', label: t('form.opt_unknown') },
            ],
        },
        {
            id: 'existingPets', type: 'pet-counter', title: t('form.q_existing_pets_title'),
            subtitle: t('form.q_existing_pets_subtitle'),
            petTypes: [
                { value: 'dogs', label: t('form.opt_dogs'), icon: 'dog' },
                { value: 'cats', label: t('form.opt_cats'), icon: 'cat' },
                { value: 'birds', label: t('form.opt_birds'), icon: 'bird' },
                { value: 'other', label: t('form.opt_other'), icon: 'other' },
            ],
        },
        {
            id: 'petsCare', type: 'choice-list', title: t('form.q_petsCare_title'),
            options: [
                { value: 'yes', label: t('form.opt_yes') },
                { value: 'some', label: t('form.opt_some') },
                { value: 'no', label: t('form.opt_no') },
            ],
        },
        {
            id: 'housingType', type: 'icon-cards', title: t('form.q_housing_title'),
            options: [
                { value: 'house', label: t('form.opt_house'), icon: 'outdoor' },
                { value: 'apartment', label: t('form.opt_apartment'), icon: 'apartment' },
            ],
        },
        {
            id: 'rental', type: 'choice-list', title: t('form.q_rental_title'),
            options: [
                { value: 'own', label: t('form.opt_rental_own') },
                { value: 'rentAllowed', label: t('form.opt_rental_rentAllowed') },
                { value: 'rentNotAllowed', label: t('form.opt_rental_rentNotAllowed') },
                { value: 'rentUnsure', label: t('form.opt_rental_rentUnsure') },
            ],
        },
        {
            // Title follows the housing answer at render time (Task 4).
            id: 'household', type: 'household-people', title: '', subtitle: t('form.q_household_subtitle'),
        },
        {
            id: 'hasOutdoor', type: 'icon-cards', title: t('form.q_outdoor_title'),
            options: [
                { value: 'yes', label: t('form.opt_yes'), icon: 'patio' },
                { value: 'no', label: t('form.opt_no'), icon: 'noPatio' },
            ],
        },
        {
            id: 'isSafe', type: 'icon-cards', title: t('form.q_is_safe_title'),
            options: [
                { value: 'yes', label: t('form.opt_safe_yes'), icon: 'outdoor' },
                { value: 'no', label: t('form.opt_safe_no'), icon: 'unfenced' },
                { value: 'na', label: t('form.opt_na'), icon: 'other' },
            ],
        },
        {
            id: 'catOutdoor', type: 'choice-list', title: t('form.q_catOutdoor_title'),
            options: [
                { value: 'no', label: t('form.opt_no') },
                { value: 'sometimes', label: t('form.opt_sometimes') },
                { value: 'yes', label: t('form.opt_yes') },
            ],
        },
        {
            id: 'sleepPlace', type: 'choice-list', title: t('form.q_sleepPlace_title'),
            options: [
                { value: 'inside', label: t('form.opt_sleep_inside') },
                { value: 'outside', label: t('form.opt_sleep_outside') },
            ],
        },
        {
            id: 'hoursAlone', type: 'segmented-cards', title: t('form.q_hours_alone_title'),
            options: [
                { value: '0-2', label: '0–2' },
                { value: '3-5', label: '3–5' },
                { value: '6-8', label: '6–8' },
                { value: '8+', label: '8+' },
            ],
        },
        {
            id: 'dogWalks', type: 'choice-list', title: t('form.q_dogWalks_title'),
            options: [
                { value: 'twicePlus', label: t('form.opt_walks_twicePlus') },
                { value: 'once', label: t('form.opt_walks_once') },
                { value: 'walker', label: t('form.opt_walks_walker') },
                { value: 'none', label: t('form.opt_walks_none') },
            ],
        },
        {
            id: 'dogTied', type: 'choice-list', title: t('form.q_dogTied_title'),
            options: [
                { value: 'no', label: t('form.opt_no') },
                { value: 'sometimes', label: t('form.opt_sometimes') },
                { value: 'yes', label: t('form.opt_yes') },
            ],
        },
        {
            id: 'petExperience', type: 'icon-cards', title: t('form.q_pet_experience_title'),
            options: [
                { value: 'no', label: t('form.opt_exp_none'), icon: 'other' },
                { value: 'cat', label: t('form.opt_exp_cat'), icon: 'cat' },
                { value: 'dog', label: t('form.opt_exp_dog'), icon: 'dog' },
                { value: 'other', label: t('form.opt_exp_other'), icon: 'bird' },
            ],
        },
        {
            id: 'lastAnimal', type: 'choice-list', title: t('form.q_lastAnimal_title'),
            options: [
                { value: 'withMe', label: t('form.opt_last_withMe') },
                { value: 'oldAge', label: t('form.opt_last_oldAge') },
                { value: 'lost', label: t('form.opt_last_lost') },
                { value: 'street', label: t('form.opt_last_street') },
                { value: 'gave', label: t('form.opt_last_gave') },
                { value: 'first', label: t('form.opt_last_first') },
            ],
        },
        {
            id: 'gaveAway', type: 'choice-list', title: t('form.q_gaveAway_title'),
            options: [
                { value: 'no', label: t('form.opt_no') },
                { value: 'yes', label: t('form.opt_yes'), withText: { key: 'gaveAwayWhy', label: t('form.gaveAway_why') } },
            ],
        },
        {
            id: 'willingToSterilize', type: 'icon-cards', title: t('form.q_sterilize_title'),
            options: [
                { value: 'yes', label: t('form.opt_yes'), icon: 'self' },
                { value: 'no', label: t('form.opt_no'), icon: 'sadDog' },
            ],
        },
        {
            id: 'sterilizeHow', type: 'choice-list', title: t('form.q_sterilizeHow_title'),
            options: [
                { value: 'done', label: t('form.opt_sterilize_done') },
                { value: 'vet', label: t('form.opt_sterilize_vet') },
                { value: 'campaign', label: t('form.opt_sterilize_campaign') },
            ],
        },
        {
            id: 'vetCommitment', type: 'toggle',
            label: t('form.q_vet_label'),
            description: t('form.q_vet_desc'),
        },
        {
            id: 'movingPlans', type: 'icon-cards', title: t('form.q_moving_title'),
            options: [
                { value: 'no', label: t('form.opt_no'), icon: 'outdoor' },
                { value: 'maybe', label: t('form.opt_moving_maybe'), icon: 'maybe' },
                { value: 'yes', label: t('form.opt_yes'), icon: 'gift' },
            ],
        },
        {
            id: 'movingIfNoPets', type: 'choice-list', title: t('form.q_movingIfNoPets_title'),
            options: [
                { value: 'find', label: t('form.opt_moving_find') },
                { value: 'family', label: t('form.opt_moving_family') },
                { value: 'return', label: t('form.opt_moving_return') },
                { value: 'unsure', label: t('form.opt_unknown') },
            ],
        },
        {
            id: 'vacationPlan', type: 'icon-cards', title: t('form.q_vacation_title'),
            options: [
                { value: 'take', label: t('form.opt_vac_take'), icon: 'self' },
                { value: 'family', label: t('form.opt_vac_family'), icon: 'children' },
                { value: 'sitter', label: t('form.opt_vac_sitter'), icon: 'sitter' },
                { value: 'unsure', label: t('form.opt_vac_unsure'), icon: 'other' },
            ],
        },
        {
            id: 'returnReasons', type: 'choice-list', title: t('form.q_returnReasons_title'),
            options: [
                { value: 'no', label: t('form.opt_return_no') },
                { value: 'allergy', label: t('form.opt_return_allergy') },
                { value: 'baby', label: t('form.opt_return_baby') },
                { value: 'behaviour', label: t('form.opt_return_behaviour') },
                { value: 'other', label: t('form.opt_return_other') },
            ],
        },
        {
            id: 'adaptPlan', type: 'choice-list', title: t('form.q_adaptPlan_title'),
            options: [
                { value: 'patience', label: t('form.opt_adapt_patience') },
                { value: 'askRescue', label: t('form.opt_adapt_askRescue') },
                { value: 'return', label: t('form.opt_adapt_return') },
            ],
        },
        {
            id: 'visitConsent', type: 'choice-list', title: t('form.q_visitConsent_title'),
            options: [
                { value: 'yes', label: t('form.opt_yes') },
                { value: 'videoOnly', label: t('form.opt_visit_videoOnly') },
                { value: 'no', label: t('form.opt_no') },
            ],
        },
        // Identity & verification last
        {
            id: 'identity-name', type: 'text-fields', title: t('form.q_name_title'),
            fields: [
                { name: 'name', label: t('form.field_name_label'), placeholder: t('form.field_name_placeholder'), required: true },
            ],
        },
        {
            id: 'identity-email', type: 'text-fields', title: t('form.q_email_title'),
            fields: [
                { name: 'email', label: t('form.field_email_label'), placeholder: t('form.field_email_placeholder'), required: true, validation: 'email' },
            ],
        },
        {
            id: 'identity-phone', type: 'text-fields', title: t('form.q_phone_title'),
            fields: [
                { name: 'phone', label: t('form.field_phone_label'), placeholder: t('form.field_phone_placeholder'), validation: 'phone-ar' },
            ],
        },
        {
            id: 'identity-address', type: 'text-fields', title: t('form.q_address_title'),
            fields: [
                { name: 'address', label: t('form.field_address_label'), placeholder: t('form.field_address_placeholder'), required: true },
            ],
        },
        {
            id: 'social', type: 'text-fields', title: t('form.q_social_title'), subtitle: t('form.q_social_subtitle'),
            fields: [
                { name: 'instagram', label: t('form.field_instagram'), placeholder: t('form.field_social_placeholder') },
                { name: 'facebook', label: t('form.field_facebook'), placeholder: t('form.field_social_placeholder') },
            ],
        },
        {
            id: 'ageRange', type: 'segmented-cards', title: t('form.q_age_title'),
            options: [
                { value: '18-25', label: '18–25' },
                { value: '26-35', label: '26–35' },
                { value: '36-45', label: '36–45' },
                { value: '46-55', label: '46–55' },
                { value: '56+', label: '56+' },
            ],
        },
        {
            id: 'vetReference', type: 'text-fields', title: t('form.q_vetReference_title'),
            fields: [
                { name: 'vetReference', label: t('form.field_vetReference') },
            ],
        },
        {
            id: 'motivation', type: 'text-fields', title: t('form.q_motivation_title'),
            fields: [
                { name: 'motivation', label: t('form.field_motivation') },
                { name: 'howHeard', label: t('form.field_howHeard') },
            ],
        },
        {
            id: 'geo', type: 'geolocation',
            question: t('form.q_geo_question'),
            yesLabel: t('form.geo_yes'), noLabel: t('form.opt_no'),
        },
        {
            id: 'selfie', type: 'camera-upload',
            title: t('form.q_selfie_title'),
            instructions: t('form.q_selfie_instructions'),
        },
    ], [t])

    // ── Rescuer's saved form config (which steps to hide) + group branding ──
    // The form waits behind a neutral loading screen until this settles, so it
    // never flashes the default look before the group's (spec 2026-11-13). The
    // wait is capped by the 3s abort: on failure/timeout the standard schema and
    // today's look apply — the safe default — and the adopter is never blocked longer.
    const [configSettled, setConfigSettled] = useState(!userId)
    const [branding, setBranding] = useState<PublicBranding | null>(null)
    // Leaving the form never leaves its theme behind.
    useEffect(() => () => applyBranding(null), [])
    const [hiddenSteps, setHiddenSteps] = useState<string[] | null>(preview ? preview.stored : null)
    // The animal's species when the form is for one (its species question is
    // skipped): cat-only / dog-only questions follow it (spec 2026-10-14).
    const [animalSpecies, setAnimalSpecies] = useState<string | null>(preview ? preview.species : null)
    // The animal this link was opened for, named at the top of the first step (Jon 2026-11-13).
    // undefined = still reading (its place is held, so the title doesn't jump), null = none.
    const [formAnimal, setFormAnimal] = useState<FormAnimal | null | undefined>(animalId ? undefined : null)
    useEffect(() => {
        if (!userId) return
        // Set by cleanup (unmount / StrictMode's re-run): that run's abort must
        // not release the loading screen before the live request answers.
        let stale = false
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 3000)
        const params = new URLSearchParams()
        if (animalId) params.set('animalId', animalId)
        // The catalogue's group (`?g=`): only a hint, the server re-checks membership.
        if (groupHint) params.set('g', groupHint)
        const query = params.toString() ? `?${params}` : ''
        fetch(`${API_URL}/api/form/${encodeURIComponent(userId)}${query}`, { signal: ctrl.signal })
            .then(r => (r.ok ? r.json() : null))
            .then((data: { formConfig?: { hiddenSteps?: unknown } | null; animalSpecies?: unknown; animal?: unknown; branding?: unknown } | null) => {
                if (stale) return
                // A preview shows the editor's unsaved settings: only the look comes from here.
                if (!preview) {
                    const hs = data?.formConfig?.hiddenSteps
                    if (Array.isArray(hs)) setHiddenSteps(hs.filter((x): x is string => typeof x === 'string'))
                    setAnimalSpecies(typeof data?.animalSpecies === 'string' ? data.animalSpecies : null)
                    setFormAnimal(animalId ? formAnimalFromConfig(data) : null)
                }
                // Before the form is released, so its first paint is already branded.
                const b = parseBranding(data?.branding)
                applyBranding(b)
                setBranding(b)
            })
            // Standard form + today's look is the safe fallback.
            .catch(err => {
                if (stale) return
                setFormAnimal(null)
                console.warn('[PetShield] form config unavailable, using standard form', err)
            })
            .finally(() => {
                clearTimeout(timer)
                if (!stale) setConfigSettled(true)
            })
        return () => { stale = true; clearTimeout(timer); ctrl.abort() }
    }, [userId, animalId, groupHint])

    // When the form was launched from the public showcase (animalId present),
    // skip the three steps that ask about the desired animal — the choice is
    // already made. The animalId travels with the submission so the rescuer's
    // notification can name the specific animal applied for.
    //
    // Step ids to drop come from the recon: 'species' (step 2), 'lifeStage'
    // (step 3), 'specialNeeds' (step 4). They're contiguous but we filter by
    // id rather than index so future schema reordering doesn't silently
    // skip the wrong steps.
    const ANIMAL_QUESTION_STEPS = ['species', 'lifeStage', 'specialNeeds'] as const
    const baseSchema = animalId
        ? DEFAULT_SCHEMA.filter(s => !ANIMAL_QUESTION_STEPS.includes(s.id as typeof ANIMAL_QUESTION_STEPS[number]))
        : DEFAULT_SCHEMA
    // Never removes a locked step even if the server sends a bad/forged one.
    // The phone is required unless the rescuer made it optional (null → required).
    // Release 3: a question the rescuer switched to free text is asked as a text box.
    const configSchema = withOpenSteps(withPhoneRequirement(formStepsToAsk(baseSchema, hiddenSteps), hiddenSteps), hiddenSteps) as FormStep[]
    const DRAFT_KEY = draftKey(userId, animalId)

    // ── State ──
    // A preview opens on its screen (the re-map effect below keeps it there by id);
    // -1 = the screen isn't in the form, and nothing is shown (see below).
    const [step, setStep] = useState(() => {
        if (!preview) return 0
        const i = stepsForAnswers(configSchema, preview.answers, { animalSpecies: preview.species }).findIndex(s => s.id === preview.stepId)
        if (i === -1) console.warn('[PetShield] preview step not found', { stepId: preview.stepId })
        return i
    })
    // A preview is ready once its real screen is drawn (or it has none) — never
    // while it still waits behind the loading screen for the rescuer's look.
    useEffect(() => {
        if (preview && (configSettled || step === -1)) onPreviewReady?.()
    }, [preview, configSettled, step, onPreviewReady])
    // The household card being edited, if any — Continue waits for it.
    const [householdEditing, setHouseholdEditing] = useState<DraftPerson | null>(null)
    const [answers, setAnswers] = useState<Record<string, any>>(preview ? preview.answers : {})
    // Answer-dependent steps ("¿Para quién es?" only after "Es un regalo").
    const formCtx = { animalSpecies }
    const schema = stepsForAnswers(configSchema, answers, formCtx)
    // "Para mí" after a gift → its "No sé" answers go, so those questions are
    // asked again; "Intención" no longer asked → an old gift draft isn't a gift.
    const intentAsked = configSchema.some(s => s.id === 'intent')
    useEffect(() => {
        const settled = settleGiftAnswers(answers, intentAsked)
        if (settled !== answers) setAnswers(settled)
    }, [answers, intentAsked])
    const totalSteps = schema.length
    const [errors, setErrors] = useState<Record<string, string>>({})
    const [toast, setToast] = useState<{ message: string; id?: string } | null>(null)
    const [submitted, setSubmitted] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [animationKey, setAnimationKey] = useState(0)

    // File upload
    const fileInputRef = useRef<HTMLInputElement>(null)
    const [dragOver, setDragOver] = useState(false)

    // The step a resumed draft was saved on, held until the rescuer's config
    // arrives. Config used to only HIDE steps, so mapping the draft onto the
    // default schema was always right; the people list ('household') is the
    // first step config ADDS — without this, a draft saved there resumed one
    // step later and silently skipped the question. Cleared by navigation.
    const draftStepIdRef = useRef<string | undefined>(undefined)

    // ── Hydrate from localStorage ──
    // Runs once the draft key (userId + animalId) is known. `schema` is read
    // here but intentionally left out of the dependency array: hydration
    // should happen once per draft key, not re-run on every hiddenSteps
    // update — the effect below re-maps `step` by id once config arrives.
    useEffect(() => {
        if (preview) return
        try {
            const resolved = resolveDraft(localStorage.getItem(DRAFT_KEY), localStorage.getItem(LEGACY_DRAFT_KEY))
            if (!resolved) return
            if (resolved.migrated) {
                // Write the migrated draft under the scoped key immediately —
                // otherwise it lives only in memory and a reload before the
                // adopter finishes a single step loses it. `stepId` is the
                // first step (`legal`, locked); restoreStepIndex sends a
                // draft with no stepId there too, this just makes the write
                // explicit so a re-run of this effect (e.g. StrictMode) is a
                // no-op the second time (scopedRaw would already be set).
                try {
                    localStorage.setItem(DRAFT_KEY, JSON.stringify({ answers: resolved.draft.answers, stepId: schema[0].id }))
                    localStorage.removeItem(LEGACY_DRAFT_KEY)
                } catch (e) {
                    console.warn('[PetShield] legacy draft migration failed', e)
                }
            }
            if (resolved.draft.answers) setAnswers(resolved.draft.answers)
            draftStepIdRef.current = resolved.draft.stepId
            // Index against the steps the DRAFT's answers produce: "¿Para quién
            // es?" exists only once intent='gift' is restored, and the current
            // `schema` still reflects the empty pre-hydration answers. Settled
            // first, as the answers will be once the effect above runs.
            setStep(restoreStepIndex(stepsForAnswers(configSchema, settleGiftAnswers(resolved.draft.answers ?? {}, intentAsked), formCtx), resolved.draft, FORM_STEP_IDS))
        } catch (e) {
            console.warn('[PetShield] draft restore failed', e)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [DRAFT_KEY])

    // ── Persist to localStorage ──
    const persist = useCallback((stepId: string, currentAnswers: Record<string, any>) => {
        if (preview) return
        try {
            // No photos in drafts: localStorage would overflow and the whole draft be lost.
            localStorage.setItem(DRAFT_KEY, JSON.stringify({ answers: draftAnswers(currentAnswers), stepId }))
        } catch (e) {
            console.warn('[PetShield] draft persist failed', e)
        }
    }, [DRAFT_KEY])

    // ── Toast auto-dismiss ──
    useEffect(() => {
        if (!toast) return
        const t = setTimeout(() => setToast(null), 6000)
        return () => clearTimeout(t)
    }, [toast])



    // ── Current step ──
    // Gift flow: the home questions talk about the recipient (spec Part 2 §8).
    const rawStep = schema[step]
    const currentStep = (rawStep && 'title' in rawStep
        ? adaptStepForGift(rawStep as FormStep & { title: string }, answers, t)
        : rawStep) as FormStep | undefined
    const giftName = recipientFirstName(answers)
    // Follow-up questions shown under this screen (spec 2026-10-14 §4.2), worded for a gift.
    const followUpQuestions: Record<string, ChoiceQuestion> = Object.fromEntries(
        DEFAULT_SCHEMA
            .filter((s): s is ChoiceListStep => s.type === 'choice-list' && s.id in FOLLOW_UP_HOSTS)
            .map(s => { const g = adaptStepForGift(s, answers, t); return [s.id, { title: g.title, options: g.options }] }),
    )
    const underThis = currentStep ? followUpsUnder(currentStep.id, configSchema, answers) : []
    // Photos under "¿El espacio está protegido?" / "¿Dónde va a dormir?" (release 2).
    const photoStep = currentStep && photosOn(hiddenSteps) && (currentStep.id === 'isSafe' || currentStep.id === 'sleepPlace') ? currentStep.id : null
    const isLastStep = step === totalSteps - 1
    const progress = ((step + 1) / totalSteps) * 100

    // ── Track the step id the adopter is on ──
    // Updated only when `step` itself changes, so while hiddenSteps is still
    // arriving this ref keeps the id from whichever schema was current the
    // last time the adopter navigated — exactly what the re-map effect below
    // needs to resolve the equivalent position in the new schema.
    const currentStepIdRef = useRef<string | undefined>(currentStep?.id)
    useEffect(() => {
        currentStepIdRef.current = currentStep?.id
    }, [step])

    // ── Re-map the current step when hidden-step config arrives late ──
    // Config normally arrives while the adopter is still on step 0 (`legal`,
    // locked and always first in both schemas), so this is a no-op in the
    // common case. If they've already advanced, keep them on the same
    // question by id (or the nearest surviving one) instead of a now-wrong
    // index. useLayoutEffect (not useEffect) so the corrected step commits
    // before paint — otherwise one frame briefly renders the stale index
    // against the new (possibly shorter) schema.
    useLayoutEffect(() => {
        const stepId = draftStepIdRef.current ?? currentStepIdRef.current
        draftStepIdRef.current = undefined
        if (step > 0 || stepId) {
            // Settled: hiding "Intención" removes "¿Para quién es?" ahead of them.
            setStep(restoreStepIndex(stepsForAnswers(configSchema, settleGiftAnswers(answers, intentAsked), formCtx), { answers, stepId }, FORM_STEP_IDS))
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hiddenSteps, animalSpecies])

    // ── Answer helpers ──
    function setAnswer(key: string, value: any) {
        setAnswers(prev => ({ ...prev, [key]: value }))
        // Clear error
        if (errors[key]) setErrors(prev => { const n = { ...prev }; delete n[key]; return n })
    }

    // ── Validation (takes answers to support auto-advance with not-yet-flushed state) ──
    function validateWithAnswers(answersToCheck: Record<string, any>): boolean {
        if (!currentStep) return false
        const newErrors: Record<string, string> = {}

        if (currentStep.type === 'consent') {
            if (!answersToCheck[currentStep.id]) {
                newErrors[currentStep.id] = t('form.err_must_accept')
            }
        }

        if (currentStep.type === 'text-fields') {
            for (const field of currentStep.fields) {
                const val = (answersToCheck[field.name] || '').trim()
                if (field.required && !val) {
                    newErrors[field.name] = t('form.err_required')
                } else if (val && field.validation && VALIDATORS[field.validation] && !VALIDATORS[field.validation](val)) {
                    newErrors[field.name] = field.validation === 'email' ? t('form.err_email') : t('form.err_format')
                }
            }
        }

        if (currentStep.type === 'open-text' && !isAnswered(answersToCheck[currentStep.id])) {
            newErrors[currentStep.id] = t('form.err_required')
        }

        if (currentStep.type === 'icon-cards' || currentStep.type === 'choice-list') {
            if (!answersToCheck[currentStep.id]) {
                newErrors[currentStep.id] = t('form.err_select_option')
            }
        }

        for (const id of followUpsUnder(currentStep.id, configSchema, answersToCheck)) {
            const open = isAskedOpen(id, hiddenSteps)
            if (open ? !isAnswered(answersToCheck[id]) : !answersToCheck[id]) newErrors[id] = t(open ? 'form.err_required' : 'form.err_select_option')
        }

        if (currentStep.type === 'gift-recipient') {
            const problem = giftRecipientProblem((answersToCheck.giftRecipient as Recipient | undefined) ?? {})
            if (problem) newErrors.giftRecipient = t(problem === 'phone' ? 'form.err_gift_phone' : 'form.err_gift_recipient')
        }

        if (currentStep.type === 'household-people') {
            if (!canLeaveHouseholdStep({
                livesAlone: !!answersToCheck.livesAlone,
                people: (answersToCheck.householdPeople as Person[] | undefined) ?? [],
                editing: householdEditing,
            })) {
                newErrors.household = t('form.err_household')
            }
        }

        setErrors(newErrors)
        return Object.keys(newErrors).length === 0
    }

    // ── Can advance ──
    function canAdvance(): boolean {
        if (!currentStep) return false
        if (underThis.some(id => (isAskedOpen(id, hiddenSteps) ? !isAnswered(answers[id]) : !answers[id]))) return false
        if (photoStep === 'isSafe' && photosMissing(answers, hiddenSteps)) return false
        switch (currentStep.type) {
            case 'consent': return !!answers[currentStep.id]
            case 'text-fields':
                return currentStep.fields.filter(f => f.required).every(f => (answers[f.name] || '').trim())
            case 'icon-cards': return !!answers[currentStep.id]
            case 'choice-list': return !!answers[currentStep.id]
            case 'open-text': return isAnswered(answers[currentStep.id])
            case 'geolocation': return answers[currentStep.id] !== undefined
            case 'camera-upload': return true // optional
            case 'segmented-cards': return true // optional, has default
            case 'toggle': return true // optional
            case 'checklist': return true // optional
            case 'gift-recipient': {
                const r = (answers.giftRecipient as Recipient | undefined) ?? {}
                return !!r.relationship && !!r.firstName?.trim()
            }
            case 'household-people': return canLeaveHouseholdStep({
                livesAlone: !!answers.livesAlone,
                people: (answers.householdPeople as Person[] | undefined) ?? [],
                editing: householdEditing,
            })
            default: return true
        }
    }

    // ── Navigation ──
    /** If overrides is provided (e.g. from auto-advance), use it for validation and for building next answers so we don't rely on state having flushed yet. Ignore if caller passed a DOM event by mistake. */
    function goNext(overrides?: Record<string, any>) {
        if (preview) return
        draftStepIdRef.current = undefined
        const isEvent = overrides && typeof overrides === 'object' && 'target' in overrides && (overrides as any).target?.nodeType !== undefined
        const safeOverrides = isEvent ? undefined : overrides
        const effectiveAnswers = safeOverrides ? { ...answers, ...safeOverrides } : answers
        if (!validateWithAnswers(effectiveAnswers)) return
        const nextStep = step + 1
        const nextAnswers = safeOverrides ? { ...answers, ...safeOverrides } : { ...answers }
        setAnimationKey(k => k + 1)
        if (safeOverrides) setAnswers(prev => ({ ...prev, ...safeOverrides }))

        const target = stepAfter(configSchema, step, nextAnswers, formCtx)
        if (target === 'submit') {
            handleSubmit(nextAnswers)
        } else {
            setStep(nextStep)
            persist(target.id, nextAnswers)
        }
    }

    /** Tap-to-advance, unless the tap reveals follow-up questions under this screen. */
    function advanceUnlessFollowUps(overrides: Record<string, any>) {
        if (currentStep && followUpsUnder(currentStep.id, configSchema, { ...answers, ...overrides }).length) return
        if (photoStep) return // the photos sit under this answer
        goNext(overrides)
    }

    function goBack() {
        if (preview) return
        draftStepIdRef.current = undefined
        if (step > 0) {
            setAnimationKey(k => k + 1)
            setStep(step - 1)
        }
    }

    // ── Submit ──
    async function handleSubmit(finalAnswers: Record<string, any>) {
        if (preview) return
        if (!userId) {
            setToast({ message: t('form.err_invalid_link_user'), id: 'ERR-FORM-001' })
            return
        }
        // Required photos are checked again here: a reopened draft has none.
        const shown = stepsForAnswers(configSchema, settleGiftAnswers(finalAnswers, intentAsked), formCtx)
        const redo = missingPhotosStep(finalAnswers, hiddenSteps, shown)
        if (redo) {
            setAnimationKey(k => k + 1)
            setStep(shown.findIndex(s => s.id === redo))
            persist(redo, finalAnswers)
            setToast({ message: t('form.err_photos_missing') })
            return
        }
        setSubmitting(true)
        try {
            // When the form was launched from the showcase, attach the
            // animalId so the backend can store it in form_submissions and
            // the rescuer's notification can name the specific animal.
            // Hidden-step answers are stripped in case a stale draft carried
            // them, and shownSteps records what the adopter actually saw.
            const submitBody = buildSubmitBody(finalAnswers, hiddenSteps, animalId, configSchema, formCtx)
            const res = await fetch(`${API_URL}/api/form/${encodeURIComponent(userId)}/submit`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(submitBody),
            })
            if (!res.ok) {
                const data = await res.json().catch(() => ({ error: t('form.err_unknown') })) as { error?: string }
                const errIdMatch = data.error?.match(/Error ID:\s*([a-zA-Z0-9-]+)/)
                setToast({ message: data.error || t('form.err_submit'), id: errIdMatch?.[1] })
                return
            }
            // Success. The form is saved even if its photo wasn't: say so, so the
            // applicant can send it another way.
            const ok = await res.json().catch(() => ({})) as { selfieSaved?: boolean; photosSaved?: boolean }
            if (ok.selfieSaved === false) setToast({ message: t('form.err_selfie_not_saved'), id: 'ERR-FILE-303' })
            else if (ok.photosSaved === false) setToast({ message: t('form.err_photos_not_saved'), id: 'ERR-FILE-305' })
            localStorage.removeItem(DRAFT_KEY)
            setSubmitted(true)
        } catch (err) {
            console.error('[PetShield submit]', err)
            setToast({ message: t('form.err_network'), id: 'ERR-NET-001' })
        } finally {
            setSubmitting(false)
        }
    }

    // ── Keyboard navigation ──
    useEffect(() => {
        function handleKeyDown(e: KeyboardEvent) {
            if (submitted || submitting || !configSettled) return
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (canAdvance()) goNext()
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    })

    // ── Geolocation handler ──
    function handleGeo(accept: boolean) {
        if (preview) return
        setAnswer(currentStep!.id, accept ? 'yes' : 'no')
        if (accept) {
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    setAnswer('latitude', String(pos.coords.latitude))
                    setAnswer('longitude', String(pos.coords.longitude))
                },
                () => {
                    setToast({ message: t('form.err_geo'), id: 'ERR-GEO-102' })
                },
                { enableHighAccuracy: true, timeout: 10000 }
            )
        }
    }

    // ── Camera handlers removed — using native capture="user" instead ──

    function handleFileSelect(file: File | null) {
        if (preview || !file) return
        // Shrunk and re-encoded as JPEG (src/lib/imageShrink.ts): the server only
        // keeps PNG / JPEG / WebP up to 5 MB, and phones hand over 10 MB photos and HEIC files.
        shrinkImage(file)
            .then(dataUrl => setAnswer('selfie', dataUrl))
            .catch(e => setToast(e instanceof Error && e.message === 'not-image'
                ? { message: t('form.err_images_only'), id: 'ERR-FILE-301' }
                : { message: t('form.err_selfie_read'), id: 'ERR-FILE-302' }))
    }

    // ── Completion screen ──
    if (submitted) {
        return (
            <div className="ps-form">
                <div className="ps-step-container">
                    <div className="ps-complete">
                        <div className="ps-complete__icon">🎉</div>
                        <h2 className="ps-complete__title">{t('form.complete_title')}</h2>
                        <p className="ps-complete__desc">
                            {t('form.complete_desc')}
                        </p>
                        {/* The moment adopters are most likely to follow the rescue —
                            only when there is something to follow. */}
                        {branding && brandLinkList(branding).length > 0 && (
                            <div className="pb-follow">
                                {httpsOnly(branding.logoUrl) && <div className="pb-follow__logo"><BrandLogo b={branding} size={56} /></div>}
                                <p className="pb-follow__title">{t('form.follow_title', { name: branding.orgName })}</p>
                                <BrandLinks b={branding} labelled />
                            </div>
                        )}
                    </div>
                </div>
            </div>
        )
    }

    // ── No userId ── (a preview needs none: it shows the standard look)
    if (!userId && !preview) {
        return (
            <div className="ps-form">
                <div className="ps-step-container">
                    <div className="ps-complete">
                        <div className="ps-complete__icon">🔗</div>
                        <h2 className="ps-complete__title">{t('form.invalid_link_title')}</h2>
                        <p className="ps-complete__desc">
                            {t('form.invalid_link_desc')}
                        </p>
                    </div>
                </div>
            </div>
        )
    }

    // A preview of a screen the form doesn't have shows nothing (height 0), not empty buttons.
    if (preview && step === -1) return null

    // A preview's root: inert, and one phone screen tall instead of the frame's 100vh.
    const previewRoot = preview ? { inert: true, 'data-preview': '', style: { minHeight: PREVIEW_SCREEN_HEIGHT } } : {}

    // ── Waiting for the rescuer's config (≤ 3s): neutral, unbranded ──
    if (!configSettled) {
        return (
            <div className="ps-form" {...previewRoot}>
                <div className="ps-showcase-loading" aria-busy="true" data-testid="form-config-loading">{t('common.loading')}</div>
            </div>
        )
    }

    // ══════════════════════════════════════════════
    // RENDERERS
    // ══════════════════════════════════════════════

    function renderStep() {
        if (!currentStep) return null
        const key = `step-${step}-${animationKey}`

        switch (currentStep.type) {
            case 'consent': return (
                <div className="ps-step" key={key}>
                    {currentStep.id === 'legal' && formAnimal === undefined && (
                        <div className="ps-form-animal ps-form-animal--loading" aria-busy="true" data-testid="form-animal-loading">
                            <span className="ps-form-animal__photo ps-form-animal__photo--empty" aria-hidden><PawIcon size={28} /></span>
                            <div className="ps-form-animal__text">
                                <div className="ps-form-animal__label">{t('form.animal_for')}</div>
                                <div className="ps-form-animal__name-skeleton" />
                            </div>
                        </div>
                    )}
                    {currentStep.id === 'legal' && formAnimal && (
                        <div className="ps-form-animal" data-testid="form-animal">
                            {formAnimal.photo
                                ? <img className="ps-form-animal__photo" src={formAnimal.photo} alt="" />
                                : <span className="ps-form-animal__photo ps-form-animal__photo--empty" aria-hidden><PawIcon size={28} /></span>}
                            <div className="ps-form-animal__text">
                                <div className="ps-form-animal__label">{t('form.animal_for')}</div>
                                <div className="ps-form-animal__name">{formAnimal.name}</div>
                            </div>
                        </div>
                    )}
                    <h1 className="ps-title">{currentStep.title}</h1>
                    <div className="ps-consent-body">
                        <p>{currentStep.body}</p>
                    </div>
                    <div
                        className={`ps-toggle-row ${answers[currentStep.id] ? 'ps-toggle-row--active' : ''}`}
                        onClick={() => setAnswer(currentStep.id, !answers[currentStep.id])}
                        role="checkbox"
                        aria-checked={!!answers[currentStep.id]}
                        tabIndex={0}
                        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setAnswer(currentStep.id, !answers[currentStep.id]) } }}
                    >
                        <div>
                            <div className="ps-toggle__label">
                                {t('form.consent_accept_prefix')}{' '}
                                <a
                                    href="/terms"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    style={{ color: 'var(--ps-accent)', textDecoration: 'underline' }}
                                >
                                    {t('form.consent_terms_link')}
                                </a>
                            </div>
                            {currentStep.legalRef && (
                                <div className="ps-toggle__desc">{t('form.consent_conforms', { ref: currentStep.legalRef })}</div>
                            )}
                        </div>
                        <div className={`ps-toggle__track ${answers[currentStep.id] ? 'ps-toggle__track--on' : ''}`}>
                            <div className="ps-toggle__thumb" />
                        </div>
                    </div>
                    {errors[currentStep.id] && <div className="ps-field__error">{errors[currentStep.id]}</div>}
                </div>
            )

            case 'text-fields': return (
                <div className="ps-step" key={key}>
                    <h1 className="ps-title">{currentStep.title}</h1>
                    {currentStep.subtitle && <p className="ps-subtitle">{currentStep.subtitle}</p>}
                    <div className="ps-input-group">
                        {currentStep.fields.map((field, i) => (
                            <div className="ps-field" key={field.name}>
                                <label className="ps-field__label">
                                    {field.label} {field.required && <span style={{ color: 'var(--ps-accent)' }}>*</span>}
                                </label>
                                <input
                                    className={`ps-input ${errors[field.name] ? 'ps-input--error' : ''}`}
                                    type={field.validation === 'email' ? 'email' : field.validation === 'phone-ar' ? 'tel' : 'text'}
                                    placeholder={field.placeholder || ''}
                                    value={answers[field.name] || ''}
                                    onChange={(e) => setAnswer(field.name, e.target.value)}
                                    autoFocus={i === 0}
                                />
                                {errors[field.name] && <div className="ps-field__error">{errors[field.name]}</div>}
                            </div>
                        ))}
                    </div>
                    <div className="ps-kbd-hint">
                        {t('form.kbd_hint_prefix')} <kbd>Enter</kbd> {t('form.kbd_hint_suffix')}
                    </div>
                </div>
            )

            case 'geolocation': return (
                <div className="ps-step" key={key}>
                    <h1 className="ps-title">{currentStep.question}</h1>
                    <p className="ps-subtitle">{t('form.geo_subtitle')}</p>
                    <div className="ps-card-grid ps-card-grid--2">
                        {[
                            { value: 'yes', label: currentStep.yesLabel || t('form.opt_yes'), icon: '📍' },
                            { value: 'no', label: currentStep.noLabel || t('form.opt_no'), icon: '🚶' },
                        ].map(opt => (
                            <button
                                key={opt.value}
                                className={`ps-card ${answers[currentStep.id] === opt.value ? 'ps-card--selected' : ''}`}
                                onClick={() => handleGeo(opt.value === 'yes')}
                                tabIndex={0}
                            >
                                <span style={{ fontSize: 32 }}>{opt.icon}</span>
                                <span className="ps-card__label">{opt.label}</span>
                                <span className="ps-card__check">
                                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" strokeWidth="2" style={{ stroke: 'var(--ps-on-accent)' }} strokeLinecap="round" strokeLinejoin="round" /></svg>
                                </span>
                            </button>
                        ))}
                    </div>
                    {answers.latitude && (
                        <div className="ps-geo-status">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" fill="#34d399" /><path d="M5 8l2 2 4-4" stroke="white" strokeWidth="1.5" strokeLinecap="round" /></svg>
                            {t('form.geo_obtained')}
                        </div>
                    )}
                </div>
            )

            case 'camera-upload': return (
                <div className="ps-step" key={key}>
                    <h1 className="ps-title">{currentStep.title}</h1>
                    {currentStep.instructions && <p className="ps-subtitle">{currentStep.instructions}</p>}

                    {answers.selfie ? (
                        <div style={{ textAlign: 'center' }}>
                            <img src={answers.selfie} alt={t('form.selfie_alt')} className="ps-upload-zone__preview" />
                            <button
                                className="ps-btn ps-btn--ghost"
                                onClick={() => setAnswer('selfie', null)}
                                style={{ marginTop: 'var(--ps-2)' }}
                            >
                                {t('form.change_photo')}
                            </button>
                        </div>
                    ) : (
                        <>
                            {/* Native camera capture — works reliably on mobile */}
                            <label className="ps-btn ps-btn--primary" style={{ width: '100%', marginBottom: 'var(--ps-2)', justifyContent: 'center', cursor: 'pointer' }}>
                                {t('form.take_selfie')}
                                <input
                                    type="file"
                                    accept="image/*"
                                    capture="user"
                                    style={{ display: 'none' }}
                                    onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
                                />
                            </label>
                            {/* File picker / drag-and-drop for gallery */}
                            <div
                                className={`ps-upload-zone ${dragOver ? 'ps-upload-zone--dragover' : ''}`}
                                onClick={() => fileInputRef.current?.click()}
                                onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                                onDragLeave={() => setDragOver(false)}
                                onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFileSelect(e.dataTransfer.files[0]) }}
                            >
                                <div style={{ fontSize: 40, marginBottom: 'var(--ps-1)' }}>📁</div>
                                <p style={{ color: 'var(--ps-text-secondary)', fontSize: 14, fontWeight: 600 }}>
                                    {t('form.gallery_pick')}
                                </p>
                                <p style={{ color: 'var(--ps-text-muted)', fontSize: 12, marginTop: 4 }}>
                                    {t('form.file_hint')}
                                </p>
                            </div>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                style={{ display: 'none' }}
                                onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
                            />
                        </>
                    )}
                    <p className="ps-kbd-hint" style={{ marginTop: 'var(--ps-3)' }}>
                        {t('form.selfie_optional')}
                    </p>
                </div>
            )

            case 'icon-cards': return (
                <div className="ps-step" key={key}>
                    <h1 className="ps-title">{currentStep.title}</h1>
                    <div className={`ps-card-grid ${currentStep.options.length <= 2 ? 'ps-card-grid--2' : 'ps-card-grid--4'}`}>
                        {currentStep.options.map(opt => (
                            <button
                                key={opt.value}
                                className={`ps-card ${answers[currentStep.id] === opt.value ? 'ps-card--selected' : ''}`}
                                onClick={() => {
                                    setAnswer(currentStep.id, opt.value)
                                    // Auto-advance for simple single choice; skip when species "other" (has follow-up input)
                                    const isSpeciesOther = currentStep.id === 'species' && opt.value === 'other'
                                    if (!isSpeciesOther) {
                                        // No tap-to-submit: on the last step, tapping only selects — "Enviar" submits.
                                        if (isLastStep) setAnswer(currentStep.id, opt.value)
                                        else advanceUnlessFollowUps({ [currentStep.id]: opt.value })
                                    }
                                }}
                                tabIndex={0}
                            >
                                <div className="ps-card__icon">
                                    {ICONS[opt.icon] || <span style={{ fontSize: 32 }}>🐾</span>}
                                </div>
                                <span className="ps-card__label">{opt.label}</span>
                                <span className="ps-card__check">
                                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" strokeWidth="2" style={{ stroke: 'var(--ps-on-accent)' }} strokeLinecap="round" strokeLinejoin="round" /></svg>
                                </span>
                            </button>
                        ))}
                    </div>
                    {currentStep.warning && answers[currentStep.id] === currentStep.warning.triggerValue && (
                        <div className="ps-warning-banner">
                            <span style={{ fontSize: 16, flexShrink: 0 }}>⚠️</span>
                            <span className="ps-warning-banner__text">{currentStep.warning.message}</span>
                        </div>
                    )}
                    {errors[currentStep.id] && <div className="ps-field__error">{errors[currentStep.id]}</div>}
                    {/* Show text input when 'other' is selected on species step */}
                    {currentStep.id === 'species' && answers[currentStep.id] === 'other' && (
                        <div style={{ marginTop: 'var(--ps-3)' }}>
                            <input
                                className="ps-input"
                                placeholder={t('form.q_species_title')}
                                value={answers.speciesOther || ''}
                                onChange={(e) => setAnswer('speciesOther', e.target.value)}
                                autoFocus
                            />
                        </div>
                    )}
                </div>
            )

            case 'segmented-cards': return (
                <div className="ps-step" key={key}>
                    <h1 className="ps-title">{currentStep.title}</h1>
                    <div className="ps-segmented">
                        {currentStep.options.map(opt => (
                            <button
                                key={opt.value}
                                className={`ps-segmented__item ${answers[currentStep.id] === opt.value ? 'ps-segmented__item--selected' : ''}`}
                                onClick={() => {
                                    setAnswer(currentStep.id, opt.value)
                                    // No tap-to-submit: on the last step, tapping only selects — "Enviar" submits.
                                    if (isLastStep) setAnswer(currentStep.id, opt.value)
                                    else advanceUnlessFollowUps({ [currentStep.id]: opt.value })
                                }}
                                tabIndex={0}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                    {errors[currentStep.id] && <div className="ps-field__error">{errors[currentStep.id]}</div>}
                </div>
            )

            case 'open-text': return (
                <div className="ps-step" key={key}>
                    <h1 className="ps-title">{currentStep.title}</h1>
                    <textarea
                        className="ps-input ps-textarea"
                        aria-label={currentStep.title}
                        placeholder={t('form.open_placeholder')}
                        maxLength={500}
                        value={openText(answers[currentStep.id])}
                        onChange={e => setAnswer(currentStep.id, { open: e.target.value })}
                        autoFocus
                    />
                    {errors[currentStep.id] && <div className="ps-field__error">{errors[currentStep.id]}</div>}
                </div>
            )
            case 'choice-list': {
                const chosen = currentStep.options.find(o => o.value === answers[currentStep.id])
                return (
                    <div className="ps-step" key={key}>
                        <h1 className="ps-title">{currentStep.title}</h1>
                        <div className="ps-choice-list" role="radiogroup" aria-label={currentStep.title}>
                            {currentStep.options.map(opt => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={answers[currentStep.id] === opt.value}
                                    className={`ps-choice ${answers[currentStep.id] === opt.value ? 'ps-choice--selected' : ''}`}
                                    onClick={() => {
                                        setAnswer(currentStep.id, opt.value)
                                        // An option with its own text box waits for it; the last step waits for "Enviar".
                                        if (!opt.withText && !isLastStep) advanceUnlessFollowUps({ [currentStep.id]: opt.value })
                                    }}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                        {chosen?.withText && (
                            <div className="ps-field" style={{ marginTop: 'var(--ps-3)' }}>
                                <label className="ps-field__label" htmlFor={`ps-${chosen.withText.key}`}>{chosen.withText.label}</label>
                                <input
                                    id={`ps-${chosen.withText.key}`}
                                    className="ps-input"
                                    value={answers[chosen.withText.key] || ''}
                                    onChange={e => setAnswer(chosen.withText!.key, e.target.value)}
                                    autoFocus
                                />
                            </div>
                        )}
                        {errors[currentStep.id] && <div className="ps-field__error">{errors[currentStep.id]}</div>}
                    </div>
                )
            }
            case 'gift-recipient': return (
                <div className="ps-step" key={key}>
                    <h1 className="ps-title">{currentStep.title}</h1>
                    {currentStep.subtitle && <p className="ps-subtitle">{currentStep.subtitle}</p>}
                    <GiftRecipient
                        value={(answers.giftRecipient as Recipient | undefined) ?? {}}
                        onChange={r => setAnswer('giftRecipient', r)}
                    />
                    {errors.giftRecipient && <p className="ps-field__error">{errors.giftRecipient}</p>}
                </div>
            )
            case 'household-people': {
                const people = (answers.householdPeople as Person[] | undefined) ?? []
                return (
                    <div className="ps-step" key={key}>
                        <h1 className="ps-title">{t(householdStepTitleKey(answers.housingType, isGift(answers))).replace('{n}', giftName)}</h1>
                        <p className="ps-subtitle">{isGift(answers) ? t('form.q_household_subtitle_gift').replace('{n}', giftName) : currentStep.subtitle}</p>
                        <HouseholdPeople
                            people={people}
                            livesAlone={!!answers.livesAlone}
                            aloneLabel={isGift(answers) ? t('form.household_alone_gift') : undefined}
                            onChange={(next, alone) => {
                                setAnswer('householdPeople', next)
                                setAnswer('livesAlone', alone)
                                // Legacy answer, derived (the server recomputes it).
                                setAnswer('children', childrenAnswer(next))
                            }}
                            onAlone={() => {
                                const o = { householdPeople: [], livesAlone: true, children: 'none' }
                                setAnswer('householdPeople', o.householdPeople)
                                setAnswer('livesAlone', true)
                                setAnswer('children', 'none')
                                if (!isLastStep) advanceUnlessFollowUps(o)
                            }}
                            onEditingChange={setHouseholdEditing}
                        />
                        {errors.household && <p className="ps-field__error">{errors.household}</p>}
                    </div>
                )
            }
            case 'pet-counter': {
                const counts = (answers[currentStep.id] as Record<string, number>) || {};
                const total = Object.values(counts).reduce((s, n) => s + n, 0);
                return (
                    <div className="ps-step" key={key}>
                        <h1 className="ps-title">{currentStep.title}</h1>
                        {currentStep.subtitle && <p className="ps-subtitle">{currentStep.subtitle}</p>}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 'var(--ps-2)', marginTop: 'var(--ps-3)' }}>
                            {currentStep.petTypes.map(pt => {
                                const count = counts[pt.value] || 0;
                                return (
                                    <div key={pt.value} style={{ textAlign: 'center' }}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const updated = { ...counts, [pt.value]: count + 1 };
                                                setAnswer(currentStep.id, updated);
                                            }}
                                            style={{
                                                position: 'relative',
                                                width: 72,
                                                height: 72,
                                                borderRadius: 16,
                                                border: count > 0 ? '2px solid var(--ps-accent)' : '2px solid rgba(255,255,255,0.1)',
                                                background: count > 0 ? 'rgba(99,102,241,0.15)' : 'rgba(255,255,255,0.05)',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                transition: 'all 0.15s',
                                                padding: 14,
                                            }}
                                        >
                                            {ICONS[pt.icon] || <span style={{ fontSize: 32 }}>🐾</span>}
                                            {count > 0 && (
                                                <span
                                                    style={{
                                                        position: 'absolute',
                                                        top: -6,
                                                        right: -6,
                                                        width: 24,
                                                        height: 24,
                                                        borderRadius: '50%',
                                                        background: 'var(--ps-accent)',
                                                        color: '#fff',
                                                        fontSize: 13,
                                                        fontWeight: 700,
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                    }}
                                                    aria-hidden="true"
                                                >
                                                    {count}
                                                </span>
                                            )}
                                        </button>
                                        <div style={{ fontSize: 12, color: 'var(--ps-text-secondary)', marginTop: 6, fontWeight: 500 }}>
                                            {pt.label}
                                        </div>
                                        {count > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const updated = { ...counts, [pt.value]: Math.max(0, count - 1) };
                                                    if (updated[pt.value] === 0) delete updated[pt.value];
                                                    setAnswer(currentStep.id, updated);
                                                }}
                                                style={{
                                                    marginTop: 4, /* 4px: half-grid exception */
                                                    fontSize: 12,
                                                    fontWeight: 500,
                                                    color: 'var(--ps-accent)',
                                                    background: 'none',
                                                    border: 'none',
                                                    padding: 0,
                                                    cursor: 'pointer',
                                                    textDecoration: 'underline',
                                                }}
                                            >
                                                {t('form.counter_subtract')}
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        {total === 0 && (
                            <p style={{ textAlign: 'center', color: 'var(--ps-text-muted)', fontSize: 13, marginTop: 'var(--ps-3)' }}>
                                {t('form.counter_none')}
                            </p>
                        )}
                        {errors[currentStep.id] && <div className="ps-field__error">{errors[currentStep.id]}</div>}
                    </div>
                );
            }

            case 'toggle': return (
                <div className="ps-step" key={key}>
                    <div
                        className={`ps-toggle-row ${answers[currentStep.id] ? 'ps-toggle-row--active' : ''}`}
                        onClick={() => setAnswer(currentStep.id, !answers[currentStep.id])}
                        role="switch"
                        aria-checked={!!answers[currentStep.id]}
                        tabIndex={0}
                        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setAnswer(currentStep.id, !answers[currentStep.id]) } }}
                    >
                        <div>
                            <div className="ps-toggle__label">{currentStep.label}</div>
                            {currentStep.description && <div className="ps-toggle__desc">{currentStep.description}</div>}
                        </div>
                        <div className={`ps-toggle__track ${answers[currentStep.id] ? 'ps-toggle__track--on' : ''}`}>
                            <div className="ps-toggle__thumb" />
                        </div>
                    </div>
                </div>
            )

            case 'checklist': return (
                <div className="ps-step" key={key}>
                    <h1 className="ps-title">{currentStep.title}</h1>
                    <div className="ps-checklist">
                        {currentStep.options.map(opt => {
                            const sel = (answers[currentStep.id] || []) as string[]
                            const isSelected = sel.includes(opt.value)
                            return (
                                <button
                                    key={opt.value}
                                    className={`ps-check-item ${isSelected ? 'ps-check-item--selected' : ''}`}
                                    onClick={() => {
                                        const updated = isSelected ? sel.filter(v => v !== opt.value) : [...sel, opt.value]
                                        setAnswer(currentStep.id, updated)
                                    }}
                                    tabIndex={0}
                                >
                                    <div className="ps-check-item__box">
                                        {isSelected && (
                                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                        )}
                                    </div>
                                    <div className="ps-check-item__icon">
                                        {ICONS[opt.icon] || <span>🐾</span>}
                                    </div>
                                    <span className="ps-check-item__label">{opt.label}</span>
                                </button>
                            )
                        })}
                    </div>
                </div>
            )

            default: return null
        }
    }

    return (
        <div className="ps-form" {...previewRoot}>
            {/* Progress */}
            <div className="ps-progress-track">
                <div className="ps-progress-fill" style={{ width: `${progress}%` }} />
            </div>

            {/* Toast */}
            {toast && (
                <div className="ps-toast ps-toast--error">
                    <span>⚠️ {toast.message}</span>
                    {toast.id && <span className="ps-toast__id">{toast.id}</span>}
                    <button onClick={() => setToast(null)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: '0 0 0 8px', fontSize: 16 }}>×</button>
                </div>
            )}

            {branding && <BrandBar b={branding} />}

            {/* Step Content */}
            <div className="ps-step-container">
                <div className="ps-step-counter" style={{ marginBottom: 'var(--ps-3)' }}>
                    {t('form.step_of', { n: step + 1, total: totalSteps })}
                </div>
                {renderStep()}
                <FollowUps ids={underThis} answers={answers} onAnswer={setAnswer} questions={followUpQuestions}
                    openIds={underThis.filter(id => isAskedOpen(id, hiddenSteps))} placeholder={t('form.open_placeholder')} />
                {photoStep === 'isSafe' && (
                    <PhotoPicker
                        testId="photos-protection"
                        title={isGift(answers) ? t('form.photos_protection_title_gift').replace('{n}', giftName) : t('form.photos_protection_title')}
                        photos={(answers.protectionPhotos as string[] | undefined) ?? []}
                        max={MAX_PROTECTION_PHOTOS}
                        required={photosRequired(hiddenSteps) && !isGift(answers)}
                        onChange={next => setAnswer('protectionPhotos', next)}
                        onError={r => setToast({ message: t(r === 'not-image' ? 'form.err_images_only' : 'form.err_photo_read'), id: r === 'not-image' ? 'ERR-FILE-301' : 'ERR-FILE-304' })}
                    />
                )}
                {photoStep === 'sleepPlace' && (
                    <PhotoPicker
                        testId="photos-sleep"
                        title={isGift(answers) ? t('form.photos_sleep_title_gift').replace('{n}', giftName) : t('form.photos_sleep_title')}
                        photos={answers.sleepPhoto ? [answers.sleepPhoto as string] : []}
                        max={1}
                        onChange={next => setAnswer('sleepPhoto', next[0] ?? undefined)}
                        onError={r => setToast({ message: t(r === 'not-image' ? 'form.err_images_only' : 'form.err_photo_read'), id: r === 'not-image' ? 'ERR-FILE-301' : 'ERR-FILE-304' })}
                    />
                )}
            </div>

            {/* Navigation */}
            <div className="ps-nav">
                {step > 0 && (
                    <button
                        className="ps-btn ps-btn--ghost"
                        onClick={goBack}
                    >
                        {t('form.back')}
                    </button>
                )}
                {step === 0 && <div />}
                <button
                    className="ps-btn ps-btn--primary"
                    onClick={() => goNext()}
                    disabled={!canAdvance() || submitting}
                >
                    {submitting ? (
                        <><svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ animation: 'spin 1s linear infinite' }}><circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.3" /><path d="M14 8a6 6 0 00-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg> {t('form.submitting')}</>
                    ) : isLastStep ? (
                        <><svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M1 8.5l2.5-7 12 6.5-12 6.5 2.5-7h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg> {t('form.submit')}</>
                    ) : t('form.continue')}
                </button>
            </div>
        </div>
    )
}
