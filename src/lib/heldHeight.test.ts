import { describe, it, expect } from 'vitest';
import { heldHeightKey, heldHeightScript, type HeldMode } from './heldHeight';

// The inline script that applies a held height before the first paint (full loads): the same rules as
// src/domain/heldHeight.ts, run against a fake sibling element.
const run = (stored: string | null, width: number, mode: HeldMode = 'height', blocked = false) => {
    const el = { style: {} as Record<string, string> };
    const document = { currentScript: { previousElementSibling: el } };
    const localStorage = {
        getItem: (k: string) => {
            if (blocked) throw new Error('blocked');
            return k === 'held-height:v1:pendientes' ? stored : null;
        },
    };
    new Function('document', 'localStorage', 'innerWidth', heldHeightScript('pendientes', mode))(document, localStorage, width);
    return el.style;
};

describe('heldHeightScript — the pre-paint script of a full load', () => {
    it('applies a height stored at this width; caps absurd values; 0 hides the block', () => {
        expect(run('312@390', 390)).toEqual({ height: '312px' });
        expect(run('99999@390', 390)).toEqual({ height: '1600px' });
        expect(run('0@390', 390)).toEqual({ display: 'none' });
    });

    it('min-height mode: holds at least that much; 0 leaves the block alone', () => {
        expect(run('88@390', 390, 'minHeight')).toEqual({ minHeight: '88px' });
        expect(run('0@390', 390, 'minHeight')).toEqual({});
    });

    it('leaves the default when stored at another width, nothing stored, garbage, or storage blocked — never throws', () => {
        expect(run('312@390', 1280)).toEqual({});
        expect(run(null, 390)).toEqual({});
        expect(run('312', 390)).toEqual({});
        expect(run('abc@390', 390)).toEqual({});
        expect(run('312@390', 390, 'height', true)).toEqual({});
    });
});

describe('the Mis adoptantes toolbar holds a separate height for a filtered address', () => {
    const run = (store: Record<string, string>, search: string) => {
        const el = { style: {} as Record<string, string> };
        const document = { currentScript: { previousElementSibling: el } };
        const localStorage = { getItem: (k: string) => store[k] ?? null };
        new Function('document', 'localStorage', 'innerWidth', 'location', heldHeightScript('my-adopters-toolbar', 'height'))(document, localStorage, 390, { search });
        return el.style;
    };
    const store = { 'held-height:v1:my-adopters-toolbar': '108@390', 'held-height:v1:my-adopters-toolbar:filtered': '160@390' };

    it('the script picks the key the same way heldHeightKey does', () => {
        expect(run(store, '')).toEqual({ height: '108px' });
        expect(run(store, '?orden=viejos')).toEqual({ height: '108px' });
        expect(run(store, '?filtro=posts')).toEqual({ height: '160px' });
        expect(heldHeightKey('my-adopters-toolbar', '?filtro=posts')).toBe('held-height:v1:my-adopters-toolbar:filtered');
        expect(heldHeightKey('my-adopters-toolbar', '?orden=viejos')).toBe('held-height:v1:my-adopters-toolbar');
        // Other blocks never vary by address.
        expect(heldHeightKey('pendientes', '?filtro=posts')).toBe('held-height:v1:pendientes');
    });
});
