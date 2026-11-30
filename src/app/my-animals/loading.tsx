/**
 * Route-level loading skeleton for /my-animals — painted before the page's code
 * arrives. Same defect and same cure as the /my-adoptions and /my-adopters
 * skeletons; see src/app/my-adoptions/loading.tsx for what this does NOT cover
 * (a tab older than the running deployment navigates via `location.replace()`,
 * where React is not running and no Suspense fallback can paint).
 *
 * It must look like the page's own loading state, which follows it: same
 * container (`py-12 px-4`, `max-w-6xl`), header row (back arrow, title, action
 * buttons), the form-vs-contract hint, the tab bar, the search row and the card
 * grid — all shared with the page (the header, hint and tabs are the real
 * components, every count «...»). Before 2026-11-11 it had no hint, tabs or
 * search, so the page grew under the reader as it arrived.
 *
 * Theme-safe: themed base classes only, no `dark:` variants (this app themes via
 * [data-theme] — see memory project_theming).
 */
import { AnimalGridSkeleton, RouteSearchSkeleton } from '@/components/skeletons/ListSkeletons';
import { MyAnimalsTopLoading } from '@/components/myAnimals/MyAnimalsTop';

export default function MyAnimalsLoading() {
    return (
        <div className="min-h-screen bg-stone-50 py-12 px-4">
            <div className="max-w-6xl mx-auto">
                {/* The real header, hint and tab bar (shared with the page), so their heights can't differ. */}
                <MyAnimalsTopLoading />
                <RouteSearchSkeleton />
                <AnimalGridSkeleton testId="animal-grid-skeleton-route" />
            </div>
        </div>
    );
}
