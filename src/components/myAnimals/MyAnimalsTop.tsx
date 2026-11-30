'use client';

/**
 * Mis animales: the header, the form-vs-contract hint and the tab bar — ONE component for the page and the route
 * skeleton (src/app/my-animals/loading.tsx), so the hand-off from one to the other can't move anything
 * (v2.59.20 review I-3: the skeleton's two-line hint was ~50px shorter than the real 4–5 lines on a phone,
 * and its three tab pills fit on one row where the real labels wrap to two).
 *
 * «Con controles pendientes» and «Con solicitudes por evaluar» only show while there is one, which is known
 * once the first list answers. Until then the bar holds the height it had on the last visit at this width
 * (HeldBlock, min-height), so a tab that pops in fills space already kept for it instead of pushing the
 * search and the cards down (review I-2).
 */
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { FileText } from 'lucide-react';
import type { Ref } from 'react';
import { useSession } from 'next-auth/react';
import { useLanguage } from '@/context/LanguageContext';
import ShareFormMenu from '@/components/ShareFormMenu';
import ShowcaseUrlChips from '@/components/ShowcaseUrlChips';
import { HeldBlock } from '@/components/skeletons/HeldBlock';
import { myAnimalsTabCount, type MyAnimalsTab, type MyAnimalsTabCounts } from '@/lib/myAnimalsTabCount';

/**
 * Back arrow, title and the action buttons. On a phone the buttons wrap to a second row in Spanish
 * («Compartir formulario» + «+ Agregar animal» don't fit 390px) — skeleton bars could not know that.
 * `showcase`: the public-catalogue chips (they read flags and links); the route skeleton leaves them out —
 * they render nothing until those reads answer anyway.
 */
export function MyAnimalsHeader({ showcase = true }: { showcase?: boolean }) {
    const { t } = useLanguage();
    const { data: session } = useSession();
    const userId = session?.user?.id || '';
    return (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div className="flex items-center gap-4">
                <Link href="/" className="text-stone-500 hover:text-stone-700 transition-colors" aria-label={t('common.back') || 'Back'}>
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                </Link>
                <h1 className="text-3xl font-extrabold text-stone-900 tracking-tight">
                    🐾 {t('dashboard.my_animals') || 'My Animals'}
                </h1>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
                {showcase && <ShowcaseUrlChips />}
                {userId && <ShareFormMenu userId={userId} />}
                <Link
                    href="/my-animals/new"
                    className="px-5 py-2.5 bg-teal-700 text-white font-semibold rounded-xl hover:bg-teal-600 transition-colors shadow-lg shadow-teal-700/20 whitespace-nowrap"
                >
                    + {t('dashboard.add_animal') || 'Add Animal'}
                </Link>
            </div>
        </div>
    );
}

export function MyAnimalsHint() {
    const { t } = useLanguage();
    return (
        <div
            className="mb-4 flex gap-3 rounded-xl px-4 py-3 max-w-2xl"
            role="status"
            style={{ backgroundColor: 'var(--surface-muted)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}
        >
            <span className="flex-shrink-0 text-base opacity-70" aria-hidden>💡</span>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                {String(t('dashboard.share_buttons_hint') || '').trim() || 'Share the form with people interested in adopting; when they complete it the system will notify you. On each animal, share the contract when you have an adopter.'}
            </p>
        </div>
    );
}

const TAB = 'px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors';
const tabState = (on: boolean) => (on ? 'bg-stone-800 text-white shadow-sm' : 'text-stone-500 hover:text-stone-700 hover:bg-stone-100');

export function MyAnimalsTabs({ view, loadedView, listLength, counts, pendingCount, solicitudesCount, settled, barRef }: {
    view: string;
    /** Which tab the list on screen belongs to (null before the first list). */
    loadedView: string | null;
    listLength: number;
    counts: MyAnimalsTabCounts | null;
    pendingCount: number | null;
    solicitudesCount: number | null;
    /** The first list has answered: the tab set is final and nothing is held any more. */
    settled: boolean;
    barRef?: Ref<HTMLDivElement>;
}) {
    const { t } = useLanguage();
    const n = (tab: MyAnimalsTab) => myAnimalsTabCount(tab, view, loadedView, listLength, counts);
    return (
        <HeldBlock name={settled ? null : 'my-animals-tabs'} mode="minHeight" className="mb-4" testId="my-animals-tabs">
            <div ref={barRef} className="bg-white p-1.5 rounded-xl border border-stone-200 inline-flex flex-wrap gap-1 align-top">
                <Link href="/my-animals?view=available" className={`${TAB} ${tabState(view === 'available')}`}>
                    🏠 {t('dashboard.available') || 'Available'} ({n('available')})
                </Link>
                <Link href="/my-animals?view=adopted" className={`${TAB} ${tabState(view === 'adopted')}`}>
                    ✅ {t('dashboard.already_adopted') || 'Already Adopted'} ({n('adopted')})
                </Link>
                {/* «Todos»: both tabs, newest activity first — where the homepage's «Ver los N animales» lands. */}
                <Link href="/my-animals?view=todos" data-testid="tab-todos" className={`${TAB} ${tabState(view === 'todos')}`}>
                    {t('dashboard.all_animals_tab') || 'Todos'} ({n('todos')})
                </Link>
                {/* «Con controles pendientes»: where the homepage's «N animales más con controles pendientes»
                    lands — those animals are otherwise split between the two tabs above. Only while there is
                    one (or you are on it). */}
                {(view === 'pendientes' || (pendingCount ?? 0) > 0) && (
                    <Link href="/my-animals?view=pendientes" data-testid="tab-pendientes" className={`inline-flex items-center gap-1.5 ${TAB} ${tabState(view === 'pendientes')}`}>
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        {t('dashboard.pending_followups_tab') || 'Con controles pendientes'} ({n('pendientes')})
                    </Link>
                )}
                {/* «Con solicitudes por evaluar»: where the homepage's «N animales más con solicitudes» lands —
                    the animals with applications to evaluate. Only while there is one (or you are on it). */}
                {(view === 'solicitudes' || (solicitudesCount ?? 0) > 0) && (
                    <Link href="/my-animals?view=solicitudes" data-testid="tab-solicitudes" className={`inline-flex items-center gap-1.5 ${TAB} ${tabState(view === 'solicitudes')}`}>
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('evaluation.tab')} ({n('solicitudes')})
                    </Link>
                )}
            </div>
        </HeldBlock>
    );
}

/** The route skeleton's copy: header, hint, and the tab from the address being opened, every count «...». */
export function MyAnimalsTopLoading() {
    const view = useSearchParams()?.get('view') || 'available';
    return (
        <>
            <MyAnimalsHeader showcase={false} />
            <MyAnimalsHint />
            <MyAnimalsTabs view={view} loadedView={null} listLength={0} counts={null} pendingCount={null} solicitudesCount={null} settled={false} />
        </>
    );
}
