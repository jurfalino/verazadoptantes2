/**
 * Client read of the public ENABLE_ANIMAL_IMPORT flag (default off), shared by
 * /my-animals/new (the «¿Ya lo publicaste?» box) and /import (the phone-share
 * question). Zero imports, like groupBrandingFlag.ts.
 *
 * Throws when /api/config can't be read, so each caller decides how loudly
 * to fail; a flag that is merely absent reads as off.
 */
export async function fetchAnimalImportFlag(): Promise<boolean> {
    const res = await fetch('/api/config');
    if (!res.ok) throw new Error(`/api/config responded ${res.status}`);
    const cfg = await res.json() as { config?: Record<string, unknown> };
    const v = cfg.config?.ENABLE_ANIMAL_IMPORT;
    return v === true || v === 'true';
}
