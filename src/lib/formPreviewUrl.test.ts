import { describe, it, expect } from 'vitest';
import { formPreviewUrl } from './formPreviewUrl';

describe('formPreviewUrl', () => {
    it('includes the user id when given', () => {
        expect(formPreviewUrl('https://f.example', { row: 'carer', hidden: ['intent', 'on:social'], lang: 'es', userId: 'u1', orgSlug: null }))
            .toBe('https://f.example/form/preview?q=carer&cfg=intent%2Con%3Asocial&lang=es&u=u1');
    });
    it('includes the group slug when given', () => {
        expect(formPreviewUrl('https://f.example', { row: 'legal', hidden: [], lang: 'pt', userId: null, orgSlug: 'gatitos' }))
            .toBe('https://f.example/form/preview?q=legal&cfg=&lang=pt&g=gatitos');
    });
});
