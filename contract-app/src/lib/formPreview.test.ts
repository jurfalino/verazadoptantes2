import { describe, it, expect } from 'vitest'
import { previewTarget, parsePreviewQuery } from './formPreview'

describe('previewTarget', () => {
    it('petExperience defaults to the lastAnimal screen', () => {
        expect(previewTarget('petExperience', [])).toMatchObject({ stepId: 'lastAnimal', answers: {}, species: null })
    })
    it('petExperience old way shows petExperience', () => {
        expect(previewTarget('petExperience', ['way:petExperience:old'])?.stepId).toBe('petExperience')
    })
    it('keeps unrelated option tokens', () => {
        expect(previewTarget('petExperience', ['way:petExperience:open'])).toMatchObject({ stepId: 'lastAnimal', stored: ['way:petExperience:open'] })
    })
    it('movingPlans maps to movingIfNoPets', () => {
        expect(previewTarget('movingPlans', [])?.stepId).toBe('movingIfNoPets')
    })
    it('children maps to household when household is stored', () => {
        expect(previewTarget('children', ['household'])?.stepId).toBe('household')
    })
    it('forces a hidden row on', () => {
        expect(previewTarget('children', ['children'])).toMatchObject({ stepId: 'children', stored: [] })
    })
    it('carer shows under intent', () => {
        expect(previewTarget('carer', [])).toMatchObject({ stepId: 'intent', answers: { intent: 'self' } })
    })
    it('carer is its own screen without host', () => {
        expect(previewTarget('carer', ['intent'])).toMatchObject({ stepId: 'carer', answers: {} })
    })
    it('allergy shows under household when people mode', () => {
        expect(previewTarget('allergy', ['household'])?.stepId).toBe('household')
    })
    it('allergy is its own screen without host', () => {
        expect(previewTarget('allergy', ['children'])?.stepId).toBe('allergy')
    })
    it('petsCare under existingPets', () => {
        expect(previewTarget('petsCare', [])).toMatchObject({ stepId: 'existingPets', answers: { existingPets: { dogs: 1 } } })
    })
    it('petsCare without host is null', () => {
        expect(previewTarget('petsCare', ['existingPets'])).toBeNull()
    })
    it('sterilizeHow under willingToSterilize', () => {
        expect(previewTarget('sterilizeHow', [])).toMatchObject({ stepId: 'willingToSterilize', answers: { willingToSterilize: 'yes' } })
    })
    it('sterilizeHow without host is null', () => {
        expect(previewTarget('sterilizeHow', ['willingToSterilize'])).toBeNull()
    })
    it('default-off species row turns on', () => {
        expect(previewTarget('dogWalks', [])).toMatchObject({ stepId: 'dogWalks', species: 'dog', stored: ['on:dogWalks'] })
    })
    it('social turns on', () => {
        expect(previewTarget('social', [])?.stored).toContain('on:social')
    })
    it('options are preserved', () => {
        expect(previewTarget('identity-phone', ['phone-optional'])).toMatchObject({ stepId: 'identity-phone', stored: ['phone-optional'] })
    })
    it('removes own hidden token, keeps on:photos', () => {
        expect(previewTarget('isSafe', ['isSafe', 'on:photos'])).toMatchObject({ stepId: 'isSafe', stored: ['on:photos'] })
    })
    it('legal previews itself', () => {
        expect(previewTarget('legal', [])?.stepId).toBe('legal')
    })
    it('unknown row is null', () => {
        expect(previewTarget('nope', [])).toBeNull()
    })
    it('excluded rows are null', () => {
        expect(previewTarget('lastAnimal', [])).toBeNull()
        expect(previewTarget('giftRecipient', [])).toBeNull()
        expect(previewTarget('household', [])).toBeNull()
        expect(previewTarget('movingIfNoPets', [])).toBeNull()
    })
})

describe('parsePreviewQuery', () => {
    it('parses all params', () => {
        expect(parsePreviewQuery('?q=carer&cfg=intent,on:social&u=abc&g=gatitos')).toEqual({ row: 'carer', stored: ['intent', 'on:social'], userId: 'abc', groupHint: 'gatitos' })
    })
    it('empty cfg is []', () => {
        expect(parsePreviewQuery('?q=carer&cfg=')).toEqual({ row: 'carer', stored: [], userId: null, groupHint: null })
    })
    it('requires q', () => {
        expect(parsePreviewQuery('?cfg=intent')).toBeNull()
    })
})
