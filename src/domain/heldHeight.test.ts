import { describe, it, expect } from 'vitest';
import { formatHeldHeight, HELD_HEIGHT_MAX, parseHeldHeight } from './heldHeight';

describe('held heights — a loading block holds last visit\'s height at the same window width', () => {
    it('stores the height with the width it was measured at, in whole pixels', () => {
        expect(formatHeldHeight(312.4, 390)).toBe('312@390');
        expect(formatHeldHeight(0, 1280)).toBe('0@1280');
        expect(formatHeldHeight(-3, 390)).toBe('0@390');
    });

    it('a height stored at this width is held; 0 is held too (nothing was there)', () => {
        expect(parseHeldHeight('312@390', 390)).toBe(312);
        expect(parseHeldHeight('0@1280', 1280)).toBe(0);
    });

    it('a height measured at another width is not used (wrapping changes with the width)', () => {
        expect(parseHeldHeight('312@390', 1280)).toBeNull();
        expect(parseHeldHeight('312@390', 391)).toBeNull();
    });

    it('nothing stored, garbage, or the old width-less format → null (the default size)', () => {
        expect(parseHeldHeight(null, 390)).toBeNull();
        expect(parseHeldHeight(undefined, 390)).toBeNull();
        expect(parseHeldHeight('', 390)).toBeNull();
        expect(parseHeldHeight('312', 390)).toBeNull();
        expect(parseHeldHeight('abc@390', 390)).toBeNull();
        expect(parseHeldHeight('-5@390', 390)).toBeNull();
        expect(parseHeldHeight('1.5@390', 390)).toBeNull();
    });

    it('an absurd height is capped', () => {
        expect(parseHeldHeight('99999@390', 390)).toBe(HELD_HEIGHT_MAX);
    });
});
