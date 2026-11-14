/**
 * «Held heights»: a block that fills in after its data arrives (the «Pendientes de revisar» section, the
 * Mis adoptantes toolbar, the Mis animales tab bar) holds, while it loads, the height it had on this viewer's
 * last visit — so nothing under it moves when the data lands (UX review S5, review of v2.59.20 I-1/I-2/I-4).
 *
 * The height is stored together with the window width it was measured at (`312@390`): wrapping depends on
 * the width, so a value measured at another width (a resized window, a rotated phone) is not used.
 *
 * Pure rules only; storage and the pre-paint script live in src/lib/heldHeight.ts.
 */

/** The tallest height ever held: anything above is a corrupt or absurd value. */
export const HELD_HEIGHT_MAX = 1600;

/** What is stored: `<height>@<width>`, both whole CSS pixels. */
export function formatHeldHeight(height: number, width: number): string {
    return `${Math.max(0, Math.round(height))}@${Math.max(0, Math.round(width))}`;
}

/**
 * The height to hold now, from what was stored and the current window width; null = nothing usable
 * (never stored, garbage, or measured at another width) — the block keeps its default size.
 * 0 is a real answer: last time there was nothing there, so hold nothing.
 */
export function parseHeldHeight(raw: string | null | undefined, width: number): number | null {
    const m = /^(\d+)@(\d+)$/.exec(raw ?? '');
    if (!m) return null;
    if (Number(m[2]) !== Math.round(width)) return null;
    return Math.min(HELD_HEIGHT_MAX, Number(m[1]));
}
