/**
 * Which screen previews a form question, from unsaved editor settings
 * (spec 2026-12-09 form-question-preview, §1). Pure — no React, DOM or network.
 */
import { FORM_STEP_IDS, formStepsToAsk } from './adoptionDocs'
import { DEFAULT_OFF_FORM_STEPS, FOLLOW_UP_HOSTS, SPECIES_ONLY_STEPS, followUpHost, followUpVisible } from './formQuestions'

/**
 * One phone screen, in CSS px. A preview's screen is at least this tall instead
 * of `100vh`, so its height never depends on the frame it sits in (the editor
 * sizes the frame from it). The editor's placeholder uses the same number.
 */
export const PREVIEW_SCREEN_HEIGHT = 760

/** The message a preview posts to the editor with its height (the editor's PREVIEW_HEIGHT_MESSAGE). */
export const PREVIEW_HEIGHT_MESSAGE = 'buenadoptante:form-preview-height'

export type PreviewTarget = { stepId: string; answers: Record<string, unknown>; species: 'cat' | 'dog' | null; stored: string[] }
export type PreviewQuery = { row: string; stored: string[]; userId: string | null; groupHint: string | null }

const NOT_ROWS = new Set<string>(['giftRecipient', 'household', 'lastAnimal', 'movingIfNoPets'])
const OFF = new Set<string>(DEFAULT_OFF_FORM_STEPS)
const IDS = new Set<string>(FORM_STEP_IDS)
const SPECIES = SPECIES_ONLY_STEPS as Record<string, 'cat' | 'dog'>

/** The least an answer set needs for the follow-up to show under its host. */
const MIN_ANSWERS: Record<string, Record<string, unknown>> = {
    carer: { intent: 'self' },
    petsCare: { existingPets: { dogs: 1 } },
    sterilizeHow: { willingToSterilize: 'yes' },
    allergy: {},
}

export function previewTarget(row: string, stored: readonly string[]): PreviewTarget | null {
    if (!IDS.has(row) || NOT_ROWS.has(row)) return null
    const forced = OFF.has(row)
        ? (stored.includes(`on:${row}`) ? [...stored] : [...stored, `on:${row}`])
        : stored.filter(t => t !== row)
    const species = SPECIES[row] ?? null
    const done = (stepId: string, answers: Record<string, unknown> = {}): PreviewTarget => ({ stepId, answers, species, stored: forced })

    if (row === 'petExperience') return done(forced.includes('way:petExperience:old') ? 'petExperience' : 'lastAnimal')
    if (row === 'movingPlans') return done(forced.includes('way:movingPlans:old') ? 'movingPlans' : 'movingIfNoPets')
    if (row === 'children') return done(forced.includes('household') ? 'household' : 'children')

    if (row in FOLLOW_UP_HOSTS) {
        const asked = new Set(formStepsToAsk(FORM_STEP_IDS.map(id => ({ id })), forced).map(s => s.id))
        const host = followUpHost(row, asked)
        if (host) {
            const answers = MIN_ANSWERS[row] ?? {}
            return followUpVisible(row, answers) ? done(host, answers) : null
        }
        return row === 'carer' || row === 'allergy' ? done(row) : null
    }
    return done(row)
}

export function parsePreviewQuery(search: string): PreviewQuery | null {
    const p = new URLSearchParams(search)
    const row = p.get('q')
    if (!row) return null
    const cfg = p.get('cfg') ?? ''
    return { row, stored: cfg ? cfg.split(',').filter(Boolean) : [], userId: p.get('u') || null, groupHint: p.get('g') || null }
}
