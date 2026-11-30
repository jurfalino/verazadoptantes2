/**
 * Held heights in this browser (rules: src/domain/heldHeight.ts). A per-viewer convenience in localStorage:
 * a missing or blocked store just means the block keeps its default size.
 *
 * Two ways the stored height reaches the screen before the first paint:
 * - a full load: the server HTML carries an inline script right after the block (`heldHeightScript`), which
 *   runs as the parser reaches it — before React hydrates;
 * - an in-app navigation: React builds the block on the client and reads the store while rendering
 *   (`useHeldHeight`). Scripts React creates on the client never run, so it renders the script only on the
 *   server and while hydrating (`useServerOrHydrating`).
 */
import { formatHeldHeight, HELD_HEIGHT_MAX, parseHeldHeight } from '@/domain/heldHeight';
import { FILTERED_LIST_SEARCH } from '@/domain/adopterListView';

export type HeldBlockName = 'pendientes' | 'my-adopters-toolbar' | 'my-animals-tabs';
/** `height`: the block is exactly that tall (0 hides it). `minHeight`: it may grow, never starts shorter. */
export type HeldMode = 'height' | 'minHeight';

const BASE = 'held-height:v1:';
/**
 * Blocks whose height depends on the address: the Mis adoptantes toolbar is taller with a filter applied, so
 * a filtered and an unfiltered opening each hold their own height.
 */
const BY_SEARCH: Partial<Record<HeldBlockName, RegExp>> = { 'my-adopters-toolbar': FILTERED_LIST_SEARCH };

/** The storage key for this block on this address (`search` = location.search). */
export function heldHeightKey(name: HeldBlockName, search: string): string {
    return `${BASE}${name}${BY_SEARCH[name]?.test(search) ? ':filtered' : ''}`;
}

/** `search`: the address being opened — pass the router's (during an in-app navigation, `location` still shows the old page while the new one renders). */
export function readHeldHeight(name: HeldBlockName, search: string = window.location.search): number | null {
    try { return parseHeldHeight(window.localStorage.getItem(heldHeightKey(name, search)), window.innerWidth); } catch { return null; } // storage blocked: SSR-safe read
}

/** `search`: the address the block was measured on (defaults to the current one). */
export function saveHeldHeight(name: HeldBlockName, px: number, search: string = window.location.search): void {
    try { window.localStorage.setItem(heldHeightKey(name, search), formatHeldHeight(px, window.innerWidth)); } catch { /* storage blocked: the default size next time */ }
}

/**
 * The inline script placed right after the block in the server HTML: the same rules as parseHeldHeight,
 * applied to its previous sibling. Built from constants only (no user input).
 */
export function heldHeightScript(name: HeldBlockName, mode: HeldMode): string {
    const apply = mode === 'height'
        ? `if(v===0)e.style.display='none';else e.style.height=v+'px'`
        : `if(v>0)e.style.minHeight=v+'px'`;
    const re = BY_SEARCH[name];
    const k = re
        ? `${JSON.stringify(`${BASE}${name}`)}+(${re.toString()}.test(location.search)?':filtered':'')`
        : JSON.stringify(`${BASE}${name}`);
    return `try{var e=document.currentScript.previousElementSibling,m=/^(\\d+)@(\\d+)$/.exec(localStorage.getItem(${k})||'');` +
        `if(e&&m&&+m[2]===Math.round(innerWidth)){var v=Math.min(${HELD_HEIGHT_MAX},+m[1]);${apply}}}catch(_){}`;
}
