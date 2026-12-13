import { describe, it, expect } from 'vitest';
import { onboardingMode } from './onboarding';

describe('onboardingMode', () => {
    it('welcomes a brand-new rescuer whose country came from the IP', () => {
        expect(onboardingMode({ country: 'AR', termsVersion: null }, 1)).toBe('welcome');
    });
    it('welcomes when no country was detected', () => {
        expect(onboardingMode({ country: null, termsVersion: null }, 1)).toBe('welcome');
        expect(onboardingMode({ country: null, termsVersion: 1 }, 1)).toBe('welcome');
    });
    it('asks a returning rescuer to re-accept only when the terms moved on', () => {
        expect(onboardingMode({ country: 'AR', termsVersion: 1 }, 2)).toBe('terms_update');
        expect(onboardingMode({ country: 'AR', termsVersion: 0 }, 1)).toBe('terms_update');
    });
    it('asks nothing of an up-to-date rescuer', () => {
        expect(onboardingMode({ country: 'UY', termsVersion: 1 }, 1)).toBe('none');
    });
    it('shows nothing without a profile row', () => {
        expect(onboardingMode(null, 1)).toBe('none');
    });
});
