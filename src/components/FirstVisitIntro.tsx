'use client';

/**
 * «¿Primera vez en BuenAdoptante?» — the card that rises at the bottom of the
 * home for a signed-out first-time visitor and leads to /que-es (option B, Jon
 * 2026-12-17; A was a centred dialog, C a line above the title).
 *
 * - Non-blocking: no backdrop, no focus taken; the visitor can search with it
 *   up. It rises 1.2 s after the page settles, so it reads as an offer and not
 *   as part of the load; reduced motion skips the slide.
 * - When it shows and when it is over: src/domain/firstVisitIntro.ts. Closing
 *   it or opening /que-es ends it; it hides for the rest of the page view as
 *   soon as the visitor searches or starts the guided search tour (results,
 *   their prompts and the tour's spotlight come first).
 * - The chat bubble rises above it: it publishes the room it takes at the
 *   bottom as --first-visit-pinned-h (ChatWidget), like the profile's pinned
 *   visit card, and pads the page's end by the same amount so the footer can
 *   still scroll clear of it.
 * - Portalled to <body>: inside the home, «bottom: 0» landed 24px short of the
 *   screen's edge (an ancestor makes its own containing block).
 */
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { buttonClasses } from '@/components/ui/Button';
import { useWalkthrough } from '@/components/walkthrough/WalkthroughProvider';
import { posthogTrack } from '@/lib/zaraz';
import { afterFirstVisitIntroShown, shouldShowFirstVisitIntro } from '@/domain/firstVisitIntro';
import { markFirstVisitIntroDone, readFirstVisitIntro, writeFirstVisitIntro } from '@/lib/firstVisitIntro';

const CLIP_POSTER = '/videos/landing/v2/hero.jpg';
const RISE_DELAY_MS = 1200;
const SOURCE = 'FirstVisitIntro';

type Stage = 'waiting' | 'mounted' | 'risen' | 'closed';

export default function FirstVisitIntro() {
    const { t } = useLanguage();
    const titleId = useId();
    const [stage, setStage] = useState<Stage>('waiting');
    const asideRef = useRef<HTMLElement>(null);

    // Searching, or starting the guided search tour («Mostrame cómo buscar»), hides it for the
    // rest of this page view — not «done»: it may come back next visit.
    const searched = (useSearchParams().get('q') ?? '').trim() !== '';
    const { demoActive } = useWalkthrough();
    const busy = searched || demoActive;
    const busyRef = useRef(busy);
    useEffect(() => {
        busyRef.current = busy;
        if (busy) setStage(s => (s === 'waiting' ? s : 'closed'));
    }, [busy]);

    useEffect(() => {
        const { state, countedThisVisit } = readFirstVisitIntro();
        if (!shouldShowFirstVisitIntro({ state, countedThisVisit, signedIn: false, search: window.location.search })) return;
        let frame = 0;
        const id = window.setTimeout(() => {
            // A search or the tour started before it rose: stay away.
            if (busyRef.current || (new URLSearchParams(window.location.search).get('q') ?? '').trim() !== '') return;
            writeFirstVisitIntro(afterFirstVisitIntroShown(state, countedThisVisit), SOURCE);
            posthogTrack('first_visit_intro', { action: 'shown', visit: countedThisVisit ? state.visits : state.visits + 1 });
            setStage('mounted');
            // A frame later, so the slide-up transition has a start to run from.
            frame = requestAnimationFrame(() => requestAnimationFrame(() => setStage(s => (s === 'mounted' ? 'risen' : s))));
        }, RISE_DELAY_MS);
        return () => { window.clearTimeout(id); cancelAnimationFrame(frame); };
    }, []);

    const pinned = stage === 'risen';
    useEffect(() => {
        const root = document.documentElement;
        const el = asideRef.current;
        if (!pinned || !el) return;
        // Measured to the card itself, not to the 12px gutter around it on a phone.
        const card = el.firstElementChild as HTMLElement | null;
        const publish = () => {
            const room = Math.round(el.offsetHeight - (card?.offsetTop ?? 0) + (parseFloat(getComputedStyle(el).bottom) || 0));
            root.style.setProperty('--first-visit-pinned-h', `${room}px`);
            document.body.style.paddingBottom = `${room}px`;
        };
        publish();
        const ro = new ResizeObserver(publish);
        ro.observe(el);
        window.addEventListener('resize', publish);
        return () => {
            ro.disconnect();
            window.removeEventListener('resize', publish);
            root.style.setProperty('--first-visit-pinned-h', '0px');
            document.body.style.paddingBottom = '';
        };
    }, [pinned]);

    if (stage === 'waiting' || stage === 'closed') return null;

    const close = () => {
        markFirstVisitIntroDone(SOURCE);
        posthogTrack('first_visit_intro', { action: 'dismissed' });
        setStage('closed');
    };
    const open = () => {
        markFirstVisitIntroDone(SOURCE);
        posthogTrack('first_visit_intro', { action: 'open' });
    };

    return createPortal(
        <aside ref={asideRef} aria-labelledby={titleId} data-testid="first-visit-intro"
            className={`fixed z-50 inset-x-0 bottom-0 p-3 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:p-0 sm:w-[360px] transition-all duration-300 ease-out motion-reduce:transition-none ${pinned ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0 pointer-events-none'}`}>
            <div className="relative bg-white rounded-2xl border border-stone-200 p-4 pr-12 shadow-xl">
                <div className="flex items-start gap-3">
                    {/* The clip's first frame with a play mark: something to watch, not to read. Same link as the button. */}
                    <Link href="/que-es" onClick={open} tabIndex={-1} aria-hidden="true"
                        className="relative w-12 shrink-0 aspect-[9/16] rounded-lg overflow-hidden border border-stone-200 bg-stone-100">
                        <img src={CLIP_POSTER} alt="" className="w-full h-full object-cover" />
                        <span className="absolute inset-0 flex items-center justify-center">
                            <span className="w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center">
                                <svg className="w-3.5 h-3.5 ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                            </span>
                        </span>
                    </Link>
                    <div className="flex-1 min-w-0">
                        <h2 id={titleId} className="text-base font-bold text-stone-900">{t('firstVisit.title')}</h2>
                        <p className="mt-1 text-xs text-stone-500 leading-snug">{t('firstVisit.body')}</p>
                        <Link href="/que-es" onClick={open} data-testid="first-visit-intro-open" className={`mt-3 ${buttonClasses({ size: 'compact' })}`}>
                            {t('firstVisit.cta')} · {t('firstVisit.cta_hint')}
                        </Link>
                    </div>
                </div>
                <button type="button" onClick={close} aria-label={t('common.close')} data-testid="first-visit-intro-close"
                    className="absolute top-1 right-1 w-11 h-11 flex items-center justify-center rounded-xl text-stone-500 hover:bg-[var(--accent-subtle-bg)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                        <path d="M18 6L6 18M6 6l12 12" />
                    </svg>
                </button>
            </div>
        </aside>,
        document.body,
    );
}
