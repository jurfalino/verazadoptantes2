/**
 * Which first-run screen a signed-in rescuer gets (CountryConfirmBanner).
 *
 * - `welcome`: never accepted any terms, or has no country — name, terms,
 *   country. The IP fills the country at first sign-in, so "no country" alone
 *   almost never happens; testing only that sent every new rescuer to
 *   «Actualizamos nuestros Términos» instead (fixed 2026-12-09, same rule as
 *   the 11-30 ?variant=country prototype).
 * - `terms_update`: onboarded before, but accepted an older terms version.
 * - `none`: nothing to ask.
 */
export type OnboardingMode = 'welcome' | 'terms_update' | 'none';

export function onboardingMode(
    settings: { country: string | null; termsVersion: number | null } | null,
    currentTermsVersion: number,
): OnboardingMode {
    if (!settings) return 'none'; // no profile row yet (or DB error): never guess
    if (!settings.country || settings.termsVersion == null) return 'welcome';
    if (settings.termsVersion < currentTermsVersion) return 'terms_update';
    return 'none';
}
