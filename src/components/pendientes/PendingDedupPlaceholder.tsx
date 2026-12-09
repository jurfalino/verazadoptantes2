'use client';

import { HeldBlock } from '@/components/skeletons/HeldBlock';

/**
 * «Pendientes de revisar» while it loads. Also painted by /my-adopters/loading.tsx (before the page's code
 * arrives), so the hand-off to the real section keeps this block exactly where it was. Its own small module:
 * the route skeleton must not wait for the whole PendingDedup chunk (EM review M1).
 *
 * `remembered` (Mis adoptantes): holds the height the section had on this viewer's last visit, from the first
 * paint of a full load AND of an in-app navigation (UX review S5; v2.59.20 review I-4 / EM I1). The home's
 * copy never does — it is a different layout.
 */
export function PendingDedupPlaceholder({ remembered = false }: { remembered?: boolean }) {
    return (
        <HeldBlock name={remembered ? 'pendientes' : null} as="section" ariaHidden testId="pending-dedup-loading"
            className="mb-8 animate-pulse motion-reduce:animate-none">
            <div className="min-h-[44px] flex items-center gap-2"><div className="h-5 w-64 rounded bg-stone-200" /></div>
            <div className="h-4 w-80 max-w-full mt-1 mb-3 ml-6 rounded bg-stone-100" />
        </HeldBlock>
    );
}
