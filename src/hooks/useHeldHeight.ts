'use client';

import { useSyncExternalStore } from 'react';
import { readHeldHeight, type HeldBlockName } from '@/lib/heldHeight';

const noSubscription = () => () => {};

/**
 * Last visit's height for this block at this window width (src/lib/heldHeight.ts), read while rendering —
 * so a block React builds on the client (an in-app navigation) has it from its first paint. The server and
 * the hydration pass say null (no storage there; the inline script covers a full load), so hydration matches.
 * `null` name: never held (e.g. the home's copy of «Pendientes de revisar»). `search`: the address being opened,
 * for blocks whose height depends on it (see heldHeightKey).
 */
export function useHeldHeight(name: HeldBlockName | null, search?: string): number | null {
    return useSyncExternalStore(noSubscription, () => (name ? readHeldHeight(name, search) : null), () => null);
}

/** True on the server and during hydration, false for anything React renders on the client afterwards. */
export function useServerOrHydrating(): boolean {
    return useSyncExternalStore(noSubscription, () => false, () => true);
}
