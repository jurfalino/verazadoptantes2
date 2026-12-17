'use client';

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/context/LanguageContext';
import { posthogTrack } from '@/lib/zaraz';
import { markFirstVisitIntroDone } from '@/lib/firstVisitIntro';
import { Bell, Globe, Home, Lock, UserRound } from 'lucide-react';
import { useDateFormat } from '@/context/TimezoneContext';
import { RatingBadge } from '@/components/RatingBadge';
import { AdopterResultCard } from '@/components/AdopterResultCard';
import ContactEntriesDisplay from '@/components/ContactEntriesDisplay';
import { ActivityCountsLine } from '@/components/ActivityCountsLine';
import { ShieldPawIcon } from '@/components/Logo';
import { getRecordTypeColors } from '@/lib/recordTypeColors';
import { buildDemoMatch, demoAdopterRow, type DemoFixture } from '@/lib/walkthroughDemo';
import { deserializeContactEntries, joinedAddressValue } from '@/lib/contactEntries';

/**
 * «Qué es BuenAdoptante» (/que-es): the glimpse page we share — the WhatsApp
 * referral banner, the Instagram bio, the reels. Someone who has never heard
 * of BuenAdoptante should get it from the video and a handful of lines; every
 * action goes to the homepage. /funcionalidades stays as the detailed page.
 * Design: docs/superpowers/specs/2026-12-12-landing-que-es-design.md.
 *
 * Videos are static, silent files on the Pages CDN (public/videos/landing/v2/).
 * The hero is its own captioned clip (brand/social/landing-hero: search →
 * repeat-adopter alert → protected contact → share the form). The form clip and
 * the six tour clips (2.59.38) are recorded from the app on the local demo world
 * with no captions: the text beside each one says what it shows. Every motion is
 * on a 30 fps clock, screens change with a crossfade, and the looping clips (hero,
 * form) end on their first frame. Recipe: scripts/reels/landing/ on
 * feature/demo-reels. The tour fades between clips.
 * Only the hero loads up front; the rest load and play only while on screen.
 * The people and contact details shown are fictional.
 *
 * Theme-safe classes only (globals.css remaps the palette). Reduced motion: no
 * clip starts by itself, the posters show with the player's own controls.
 */

// v2 (2.59.38): new file names, so the 4-hour browser cache can't serve a visitor the old
// clips. The old files in /videos/landing/ stay one release for tabs opened before it.
const VIDEO = '/videos/landing/v2';

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';

/**
 * Primary CTA: the button-matrix shape with `.lp-primary` colours (page <style>),
 * as /funcionalidades does — the shared primary (white on --btn-primary-bg)
 * measures 3.74:1 light / 2.49:1 dark, under AA; #0f766e with white is 5.47:1.
 */
const PRIMARY = `inline-flex items-center justify-center gap-2 rounded-xl font-bold py-3 px-6 text-sm min-h-[44px] transition-colors lp-primary ${FOCUS}`;

const ICON_BOX = 'w-11 h-11 shrink-0 rounded-xl bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center';

function Icon({ d, className = 'w-5 h-5', strokeWidth = 1.75 }: { d: string; className?: string; strokeWidth?: number }) {
    return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d={d} />
        </svg>
    );
}

const ICONS = {
    lock: 'M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z',
    share: 'M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z',
    addUser: 'M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z',
    warning: 'M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z',
    image: 'M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z',
    bell: 'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9',
    clipboard: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4',
    home: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
    team: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
    search: 'M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z',
    phone: 'M3 5a2 2 0 012-2h3.28a1 1 0 01.95.68l1.5 4.49a1 1 0 01-.5 1.21l-2.26 1.13a11.04 11.04 0 005.52 5.52l1.13-2.26a1 1 0 011.21-.5l4.49 1.5a1 1 0 01.68.95V19a2 2 0 01-2 2h-1C9.72 21 3 14.28 3 6V5z',
    mail: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
    pin: 'M17.657 16.657L13.414 20.9a2 2 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0zM15 11a3 3 0 11-6 0 3 3 0 016 0z',
    arrowDown: 'M12 5v14m0 0l-6-6m6 6l6-6',
    padlockOpen: 'M5 11h14a2 2 0 012 2v7a2 2 0 01-2 2H5a2 2 0 01-2-2v-7a2 2 0 012-2zm2 0V7a5 5 0 019.9-1',
    padlockClosed: 'M5 11h14a2 2 0 012 2v7a2 2 0 01-2 2H5a2 2 0 01-2-2v-7a2 2 0 012-2zm2 0V7a5 5 0 0110 0v4',
} as const;

/** True while at least `threshold` of the element is on screen. */
function useOnScreen(ref: RefObject<Element | null>, threshold = 0.4) {
    const [on, setOn] = useState(false);
    useEffect(() => {
        const el = ref.current;
        if (!el || typeof IntersectionObserver === 'undefined') return;
        const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold });
        io.observe(el);
        return () => io.disconnect();
    }, [ref, threshold]);
    return on;
}

/**
 * The user's reduced-motion setting: null until known (it can only be read after
 * hydration), so nothing starts moving before we know it is allowed to.
 */
function usePrefersReducedMotion() {
    const [reduce, setReduce] = useState<boolean | null>(null);
    useEffect(() => {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        setReduce(mq.matches);
        const onChange = () => setReduce(mq.matches);
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, []);
    return reduce;
}

/** A phone outline holding a 9:16 video. */
function Phone({ children, className = '' }: { children: ReactNode; className?: string }) {
    return (
        <div className={`rounded-[40px] bg-white border border-stone-200 p-2 shadow-xl ${className}`}>
            <div className="relative aspect-[9/16] rounded-[32px] overflow-hidden bg-stone-100">{children}</div>
        </div>
    );
}

/**
 * A silent looping clip that loads and plays only while on screen. With reduced
 * motion it never starts by itself: the poster shows, with the player's controls.
 */
function OnScreenVideo({ name, label }: { name: string; label: string }) {
    const ref = useRef<HTMLVideoElement>(null);
    const on = useOnScreen(ref);
    const reduce = usePrefersReducedMotion();
    useEffect(() => {
        const v = ref.current;
        if (!v) return;
        if (on && reduce === false) v.play().catch(() => { /* autoplay refused: the poster stays, nothing to report */ });
        else v.pause();
    }, [on, reduce]);
    return (
        <video
            ref={ref}
            className="absolute inset-0 w-full h-full object-cover"
            src={`${VIDEO}/${name}.mp4`}
            poster={`${VIDEO}/${name}.jpg`}
            muted
            loop
            playsInline
            preload="none"
            controls={reduce === true}
            aria-label={label}
        />
    );
}

function Cta({ position }: { position: 'hero' | 'close' }) {
    const { t } = useLanguage();
    return (
        <Link href="/" data-testid={`landing-cta-${position}`} onClick={() => posthogTrack('landing_cta_clicked', { position })} className={PRIMARY}>
            {t('landing.cta')}
        </Link>
    );
}

function Hero() {
    const { t } = useLanguage();
    const ref = useRef<HTMLVideoElement>(null);
    // Plays only while on screen and once we know motion is allowed — no `autoPlay`
    // attribute, which would start it before hydration even under reduced motion.
    const on = useOnScreen(ref, 0.25);
    const reduce = usePrefersReducedMotion();
    useEffect(() => {
        const v = ref.current;
        if (!v) return;
        if (on && reduce === false) v.play().catch(() => { /* autoplay refused: the poster stays, nothing to report */ });
        else v.pause();
    }, [on, reduce]);
    return (
        <header className="max-w-6xl mx-auto px-4 pt-12 pb-16 md:pt-24 md:pb-24 grid lg:grid-cols-[1.1fr_0.9fr] gap-12 lg:gap-16 items-center">
            <div className="max-w-xl">
                <h1 className="text-[2rem] leading-[1.1] md:text-5xl lg:text-[3.5rem] font-extrabold tracking-tight text-stone-900">
                    {t('landing.hero_title')}
                </h1>
                <p className="mt-6 text-base md:text-xl leading-relaxed text-stone-600">{t('landing.hero_subtitle')}</p>
                <div className="mt-8"><Cta position="hero" /></div>
            </div>
            <Phone className="lp-rise mx-auto w-full max-w-[300px]">
                <video
                    ref={ref}
                    data-testid="landing-hero-video"
                    className="absolute inset-0 w-full h-full object-cover"
                    src={`${VIDEO}/hero.mp4`}
                    poster={`${VIDEO}/hero.jpg`}
                    controls={reduce === true}
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    aria-label={t('landing.hero_video_label')}
                />
            </Phone>
        </header>
    );
}

/** Jon's case (2026-12-15): three cats in one month, each from a different rescuer, all rated well. */
const WHY_ADOPTIONS = [
    { letter: 'A', name: 'Mora', when: new Date('2026-11-03T15:00:00Z'), rating: 5 },
    { letter: 'B', name: 'Tom', when: new Date('2026-11-14T15:00:00Z'), rating: 4 },
    { letter: 'C', name: 'Nala', when: new Date('2026-11-29T15:00:00Z'), rating: 5 },
] as const;
const WHY_AVG = 4.7;

/*
 * The «why» and «privacy» stories play inside the same phone as the hero and
 * «Cómo empezar» clips (Jon, 2026-12-16: videos in some sections and flat cards
 * in others looked like two pages). The screens are the app's own: the real
 * search card (AdopterResultCard), the real contact list (ContactEntriesDisplay)
 * masked by the real masking (buildDemoMatch, as the guided tour does), and the
 * activity rows copied from AdoptionHistory. Captions look like the hero clip's.
 * Each story loops while on screen with a fade between rounds; reduced motion
 * shows its last frame, still.
 */

/** Juan, fictional. His contact is masked by the same code real search uses. */
const JUAN: DemoFixture = {
    id: 'landing-juan',
    name: 'Juan Pérez',
    contactEntries: [
        { type: 'phone', value: '+54 11 5555-0103' },
        { type: 'email', value: 'juan.perez@example.com' },
        { type: 'address', value: joinedAddressValue('Av. Rivadavia 5120', 'Caballito, CABA'), streetAndNumber: 'Av. Rivadavia 5120', locality: 'Caballito, CABA' },
    ],
    addressInfo: null,
    isPublic: false,
    source: 'manual',
    sourceUrl: null,
    country: 'AR',
    gated: true,
    overlay: {
        avgRating: WHY_AVG,
        flags: { inaccurate: false, duplicate: false, systemDuplicate: false, verified_identity: false, verified_address: false, tooManyAdoptions: null, tooManyRequests: null },
        stats: { searchHits: 12, profileViews: 9, requests: 0, adoptions: 3 },
        thumbnail: null,
    },
};
const JUAN_ROW = { ...demoAdopterRow(JUAN), createdAt: WHY_ADOPTIONS[0].when, updatedAt: WHY_ADOPTIONS[2].when };
const JUAN_MATCH = buildDemoMatch(JUAN_ROW, JUAN.overlay, true);
const JUAN_FULL = deserializeContactEntries(JUAN_ROW.contactEntries);
const JUAN_MASKED = deserializeContactEntries(JUAN_MATCH.adopter.contactEntries);

/** The width the app is laid out at inside the phone (an iPhone's), then scaled to fit. */
const APP_W = 390;

/**
 * Plays `at` (ms per step) once on screen, holds the last step `hold` ms, fades,
 * and starts again — like the looping clips. Off screen it stops; reduced motion
 * shows the last step and never moves.
 */
function useLoopStory(box: RefObject<Element | null>, at: readonly number[], hold = 3500) {
    const on = useOnScreen(box, 0.35);
    const reduce = usePrefersReducedMotion();
    const [step, setStep] = useState(0);
    const [fade, setFade] = useState(false);
    useEffect(() => {
        if (reduce) { setStep(at.length); setFade(false); return; }
        if (!on || reduce === null) return;
        const timers: ReturnType<typeof setTimeout>[] = [];
        // While faded out, PhoneScreen switches its transitions off, so the reset to
        // step 0 lands at once, unseen; only then does the screen fade back in.
        const run = () => {
            setStep(0);
            timers.push(setTimeout(() => setFade(false), 60));
            at.forEach((ms, i) => timers.push(setTimeout(() => setStep(i + 1), ms)));
            const end = at[at.length - 1] + hold;
            timers.push(setTimeout(() => setFade(true), end));
            timers.push(setTimeout(run, end + 500));
        };
        run();
        return () => timers.forEach(clearTimeout);
    }, [on, reduce, at, hold]);
    return { step, fade };
}

/** The app at phone width, scaled into the Phone frame, with its top bar. */
function PhoneScreen({ children, fade }: { children: ReactNode; fade: boolean }) {
    const box = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(0.72);
    useEffect(() => {
        const el = box.current;
        if (!el) return;
        const fit = () => setScale(el.clientWidth / APP_W);
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    return (
        <div ref={box} className={`absolute inset-0 overflow-hidden bg-stone-50 transition-opacity duration-[450ms] ${fade ? 'opacity-0 [&_*]:!transition-none' : 'opacity-100'}`}>
            <div className="relative origin-top-left pointer-events-none select-none" style={{ width: APP_W, height: `${100 / scale}%`, transform: `scale(${scale})` }}>
                <div className="relative z-20 h-14 px-4 flex items-center justify-between bg-white border-b border-stone-200">
                    <ShieldPawIcon className="w-8 h-8" />
                    <div className="flex items-center gap-4 text-stone-600">
                        <Bell className="w-5 h-5" aria-hidden />
                        <span className="inline-flex items-center gap-1 text-sm font-semibold"><Globe className="w-4 h-4" aria-hidden />ES</span>
                        <span className="w-8 h-8 rounded-full bg-teal-100 text-teal-800 text-sm font-semibold flex items-center justify-center">C</span>
                    </div>
                </div>
                <div className="absolute inset-x-0 top-14 bottom-0 overflow-hidden">{children}</div>
            </div>
        </div>
    );
}

/** A caption card, in the hero clip's style; `kicker` is the small line above. */
function Caption({ show, kicker, text, top = false }: { show: boolean; kicker?: string; text: string; top?: boolean }) {
    return (
        <div className={`absolute inset-x-4 z-30 rounded-2xl bg-teal-900 px-4 py-3 text-center shadow-xl transition-all duration-500 ease-out ${top ? 'top-4' : 'bottom-6'} ${show ? 'opacity-100 translate-y-0' : `opacity-0 ${top ? '-translate-y-3' : 'translate-y-3'}`}`}>
            {kicker && <p className="text-[13px] font-semibold text-teal-200">{kicker}</p>}
            <p className="text-[22px] leading-tight font-extrabold text-white">{text}</p>
        </div>
    );
}

/** One adoption as AdoptionHistory draws it: beacon, verb + animal, date, rating, «Agregado por». */
function ActivityRow({ a, show, warn }: { a: (typeof WHY_ADOPTIONS)[number]; show: boolean; warn: boolean }) {
    const { t } = useLanguage();
    const { formatShortDate } = useDateFormat();
    const colors = getRecordTypeColors('adoption');
    return (
        // A hidden row collapses (grid rows 0fr ↔ 1fr), so a lone record sits at the top, not mid-air.
        <div data-record={a.letter} className={`grid transition-[grid-template-rows,opacity] duration-500 ease-out ${show ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className="overflow-hidden -mx-1.5 px-1.5 pt-1.5">
        <div className="relative pb-5">
            <div className={`absolute left-[-4px] top-3 w-6 h-6 rounded-full ${colors.dot} text-white flex items-center justify-center ring-2 ${colors.ring} ring-offset-2 ring-offset-white z-10 shadow-sm`}>
                <Home className="w-3.5 h-3.5" aria-hidden />
            </div>
            <div className={`relative ml-6 rounded-2xl border ${colors.border} border-l-4 border-l-teal-500 bg-white shadow-sm transition-shadow duration-500 ${warn ? 'ring-2 ring-amber-400 ring-offset-2' : ''}`}>
                <div className="p-3">
                    <div className="flex items-start gap-2">
                        <p className="flex-1 min-w-0 text-sm font-semibold text-stone-800 leading-snug">{t('adoption.verb_adopted')} {a.name} ({t('species.cat')})</p>
                        <span className="flex-shrink-0 text-xs text-stone-500 font-medium pt-0.5 whitespace-nowrap">{formatShortDate(a.when)}</span>
                    </div>
                    <div className="mt-1.5"><RatingBadge rating={a.rating} /></div>
                    <div className="mt-2.5 pt-2 border-t border-stone-100 flex items-center gap-1 text-[11px] text-stone-500">
                        <UserRound className="w-3 h-3" aria-hidden />
                        {t('common.added_by')} <strong className="font-medium text-stone-700">{t('landing.why_rescue').replace('{letter}', a.letter)}</strong>
                    </div>
                </div>
            </div>
        </div>
        </div>
        </div>
    );
}

/** The profile's header card, as AdopterForm draws it, with the real contact list. */
function ProfileHeader({ masked, revealed = 3 }: { masked: boolean; revealed?: number }) {
    const { t } = useLanguage();
    // Lines lock one after another: the first `revealed` are masked.
    const entries = masked ? JUAN_FULL.map((e, i) => (i < revealed ? JUAN_MASKED[i] ?? e : e)) : JUAN_FULL;
    const locked = masked && revealed > 0;
    return (
        <div className="bg-white rounded-2xl shadow-sm border border-stone-200 p-4">
            <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-teal-400 to-teal-500 flex items-center justify-center shadow-sm flex-shrink-0">
                    <span className="text-white font-semibold text-sm">JP</span>
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xl font-extrabold text-teal-950 tracking-tight">Juan Pérez</h3>
                        <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded transition-colors duration-300 ${locked ? 'bg-stone-100 text-stone-500' : 'bg-teal-50 text-teal-700'}`}>
                            <Lock className="w-3 h-3" aria-hidden />{t(locked ? 'search.protected_label' : 'search.protected_unlocked_label')}
                        </span>
                    </div>
                    <div className="mt-1"><RatingBadge rating={WHY_AVG} /></div>
                </div>
            </div>
            <p className="mt-4 mb-3 flex items-start gap-2 text-xs text-stone-500"><Lock className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />{t('adopter.ce_visibility_microcopy')}</p>
            {/* A no-op click handler gives masked lines the profile's own lock look. */}
            <ContactEntriesDisplay entries={entries} onMaskedClick={locked ? () => undefined : undefined} />
        </div>
    );
}

/** The activity section (CollapsibleSection + AdoptionHistory), `shown` rows visible. */
function ActivitySection({ shown, warn, count }: { shown: readonly boolean[]; warn: boolean; count: number }) {
    const { t } = useLanguage();
    return (
        <div className="bg-white rounded-2xl shadow-sm border border-teal-100">
            <div className="p-5 flex items-center gap-3">
                <h3 className="text-xl font-semibold text-teal-900 tracking-tight">{t('adoption.title')}</h3>
                <span className="bg-teal-100 text-teal-700 text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums">{count}</span>
            </div>
            <div className="px-5 pb-5 border-t border-teal-100 pt-5">
                <div className={`mb-4 flex items-center gap-x-3 text-xs text-stone-600 rounded-lg transition-colors duration-500 ${warn ? 'bg-amber-50 -mx-2 px-2 py-1' : ''}`}>
                    <ActivityCountsLine counts={{ adoption: count }} />
                    <span className="ml-auto"><RatingBadge rating={count === 3 ? WHY_AVG : WHY_ADOPTIONS[shown.indexOf(true)]?.rating ?? WHY_AVG} /></span>
                </div>
                <div className="relative">
                    <div className="absolute left-[7px] top-4 bottom-8 w-0.5 bg-stone-200 rounded-full" />
                    {WHY_ADOPTIONS.map((a, i) => <ActivityRow key={a.letter} a={a} show={shown[i]} warn={warn} />)}
                </div>
            </div>
        </div>
    );
}

/**
 * A — «La entrevista», in the phone. 1 Juan's answer · 2 the search is typed ·
 * 3 his card · 4 tapped · 5 his profile · 6 scrolled to his adoptions · 7 «algo no cierra».
 */
const PHONE_A = [400, 2600, 3500, 4500, 5000, 6000, 7000] as const;
function WhyInterview() {
    const { t } = useLanguage();
    const box = useRef<HTMLDivElement>(null);
    const { step, fade } = useLoopStory(box, PHONE_A, 4000);
    const query = 'Juan Pérez';
    const [typed, setTyped] = useState('');
    useEffect(() => {
        if (step < 2) { setTyped(''); return; }
        if (step > 2) { setTyped(query); return; }
        let n = 0;
        const id = setInterval(() => { n += 1; setTyped(query.slice(0, n)); if (n >= query.length) clearInterval(id); }, 70);
        return () => clearInterval(id);
    }, [step]);
    const onProfile = step >= 5;
    const caught = step >= 7;
    return (
        <div ref={box} className="w-full" data-testid="landing-why" data-variant="interview">
            <p className="sr-only">{t('landing.whyA_sr')}</p>
            <Phone className="mx-auto w-full max-w-[300px]">
                <div aria-hidden>
                    <PhoneScreen fade={fade}>
                        {/* Two screens side by side; the profile slides in like a navigation. */}
                        <div className="absolute inset-0 flex transition-transform duration-700 ease-[cubic-bezier(0.65,0,0.35,1)]" style={{ width: APP_W * 2, transform: `translateX(${onProfile ? -APP_W : 0}px)` }}>
                            <div className="relative h-full p-4 space-y-4" style={{ width: APP_W }}>
                                <div className="bg-white rounded-2xl p-4 shadow-sm border border-stone-200">
                                    <p className="font-bold text-stone-900 mb-3">{t('landing.whyA_search')}</p>
                                    <div className={`w-full px-4 py-3 rounded-xl border bg-stone-50 text-base font-medium transition-all ${step >= 2 && step < 4 ? 'border-teal-400 ring-4 ring-teal-100' : 'border-stone-200'}`}>
                                        {typed ? <span className="text-stone-900">{typed}</span> : <span className="text-stone-500">{t('search.placeholder')}</span>}
                                        {step === 2 && <span className="inline-block w-px h-5 align-middle bg-stone-900 ml-px animate-pulse" />}
                                    </div>
                                </div>
                                <div className={`transition-all duration-500 ease-out ${step >= 3 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'} ${step >= 4 ? 'scale-[0.98]' : ''}`}>
                                    <div className={`rounded-xl transition-shadow duration-300 ${step >= 4 ? 'ring-2 ring-teal-500 ring-offset-2' : ''}`}>
                                        <AdopterResultCard match={JUAN_MATCH} isAuthenticated query={query} />
                                    </div>
                                </div>
                            </div>
                            <div className="relative h-full overflow-hidden" style={{ width: APP_W }}>
                                <div className="p-4 space-y-4 transition-transform duration-[900ms] ease-[cubic-bezier(0.65,0,0.35,1)]" style={{ transform: `translateY(${step >= 6 ? -250 : 0}px)` }}>
                                    <ProfileHeader masked />
                                    <ActivitySection shown={[true, true, true]} warn={caught} count={3} />
                                </div>
                            </div>
                        </div>
                        <Caption show={step >= 1 && step < 2} kicker={t('landing.phone_interview_kicker')} text={`«${t('landing.why_a')}»`} />
                        <Caption show={caught} text={t('landing.whyA_flag')} />
                    </PhoneScreen>
                </div>
            </Phone>
        </div>
    );
}

/**
 * B — «Cada uno, solo», in the phone: Juan's activity as each rescuer alone would
 * see it (one good adoption), then all three together, then the iceberg.
 */
const PHONE_B = [400, 2300, 4200, 6100, 8300] as const;
function WhyAlone() {
    const { t } = useLanguage();
    const box = useRef<HTMLDivElement>(null);
    const { step, fade } = useLoopStory(box, PHONE_B, 4000);
    const together = step >= 4;
    const solo = !together && step >= 1 ? step - 1 : -1;
    const shown = WHY_ADOPTIONS.map((_, i) => together || i === solo);
    return (
        <div ref={box} className="w-full" data-testid="landing-why" data-variant="alone">
            <p className="sr-only">{t('landing.whyB_sr')}</p>
            <Phone className="mx-auto w-full max-w-[300px]">
                <div aria-hidden>
                    <PhoneScreen fade={fade}>
                        <div className="p-4">
                            <ActivitySection shown={shown} warn={together} count={together ? 3 : 1} />
                        </div>
                        {WHY_ADOPTIONS.map((a, i) => (
                            <Caption key={a.letter} show={solo === i} kicker={t('landing.whyB_alone').replace('{letter}', a.letter)} text={t('landing.phone_alone_one')} />
                        ))}
                        <Caption show={together && step < 5} kicker={t('landing.whyB_together')} text={t('landing.whyB_count')} />
                        <Caption show={step >= 5} text={t('landing.whyB_iceberg')} />
                    </PhoneScreen>
                </div>
            </Phone>
        </div>
    );
}

export type WhyVariant = 'interview' | 'alone';

/** The «why» section: «La entrevista» or «Cada uno, solo», chosen by ENABLE_LANDING_WHY_ALONE (read by page.tsx). */
function Why({ variant }: { variant: WhyVariant }) {
    const { t } = useLanguage();
    return (
        <section className="bg-white border-y border-stone-200">
            <div className="max-w-6xl mx-auto px-4 py-16 md:py-24 grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-20 items-center">
                <div className="max-w-lg lg:justify-self-end">
                    <h2 className="text-2xl md:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight text-stone-900">{t('landing.why_title')}</h2>
                    <p className="mt-4 text-base md:text-lg leading-relaxed text-stone-600">{t('landing.why_body')}</p>
                </div>
                {variant === 'interview' ? <WhyInterview /> : <WhyAlone />}
            </div>
        </section>
    );
}

/**
 * Privacy, in the phone: Juan's profile as you see it; then each contact line
 * locks, as another rescuer sees it; then the real «Datos de contacto
 * protegidos» sheet: they can only check a detail they already have, or ask you.
 */
const PHONE_P = [400, 2400, 2800, 3200, 3700, 6000] as const;
function PrivacyPhone() {
    const { t } = useLanguage();
    const box = useRef<HTMLDivElement>(null);
    const { step, fade } = useLoopStory(box, PHONE_P, 4000);
    const revealed = step >= 2 ? Math.min(step - 1, 3) : 0;
    const sheet = step >= 6;
    return (
        <div ref={box} className="lg:order-1 w-full" data-testid="landing-privacy">
            <Phone className="mx-auto w-full max-w-[300px]">
                <div aria-hidden>
                    <PhoneScreen fade={fade}>
                        <div className="p-4 space-y-4">
                            <ProfileHeader masked={step >= 2} revealed={revealed} />
                            <ActivitySection shown={[true, true, true]} warn={false} count={3} />
                        </div>
                        <Caption show={step >= 1 && step < 2} kicker={t('landing.privacy_you')} text={t('landing.phone_privacy_you')} />
                        <Caption show={step >= 5 && !sheet} kicker={t('landing.privacy_other')} text={t('landing.phone_privacy_other')} />
                        {/* PiiVerifyPopover's phone sheet */}
                        <div className={`absolute inset-0 z-20 bg-black/40 transition-opacity duration-300 ${sheet ? 'opacity-100' : 'opacity-0'}`} />
                        <div className={`absolute inset-x-0 bottom-0 z-30 rounded-t-2xl bg-white border border-stone-200 shadow-2xl transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${sheet ? 'translate-y-0' : 'translate-y-full'}`}>
                            <div className="flex justify-center pt-2 pb-1"><div className="h-1.5 w-12 rounded-full bg-stone-200" /></div>
                            <div className="p-4 space-y-3">
                                <div className="space-y-1.5">
                                    <p className="text-sm font-semibold text-teal-900">{t('adopter.pii_protected_title')}</p>
                                    <p className="text-sm text-teal-800">{t('adopter.pii_protected_body')}</p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="flex-1 min-w-0 rounded-lg border border-teal-300 bg-white text-stone-500 text-sm px-3 py-1.5">{t('adopter.pii_verify_prompt_ph')}</span>
                                    <span className="px-4 py-1.5 rounded-lg text-sm font-semibold bg-teal-600 text-white">{t('adopter.pii_verify_check')}</span>
                                </div>
                                <p className="pt-1 pb-3 text-sm text-stone-600">{t('adopter.pii_request_cta_fallback')}</p>
                            </div>
                        </div>
                        <Caption top show={sheet} text={t('landing.phone_privacy_verify')} />
                    </PhoneScreen>
                </div>
            </Phone>
        </div>
    );
}

/** Privacy: «Anotá a tus adoptantes sin exponerlos» (2.59.37), the story in the phone. */
function Privacy() {
    const { t } = useLanguage();
    return (
        <section className="max-w-6xl mx-auto px-4 py-16 md:py-24 grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-20 items-center">
            <div className="max-w-lg lg:order-2 lg:justify-self-start">
                <div className={`${ICON_BOX} mb-6`}><Icon d={ICONS.lock} /></div>
                <h2 className="text-2xl md:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight text-stone-900">{t('landing.privacy_title')}</h2>
                <p className="mt-4 text-base md:text-lg leading-relaxed text-stone-600">{t('landing.privacy_body')}</p>
            </div>
            <PrivacyPhone />
        </section>
    );
}

function Start() {
    const { t } = useLanguage();
    const steps = [
        { key: 'form', icon: ICONS.share },
        { key: 'manual', icon: ICONS.addUser },
        { key: 'bad', icon: ICONS.warning },
    ] as const;
    return (
        <section className="bg-white border-y border-stone-200">
            <div className="max-w-6xl mx-auto px-4 py-16 md:py-24 grid lg:grid-cols-2 gap-10 lg:gap-20 items-center">
                <div className="max-w-lg lg:justify-self-end">
                    <h2 className="text-2xl md:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight text-stone-900">{t('landing.start_title')}</h2>
                    <ul className="mt-8 space-y-6">
                        {steps.map(s => (
                            <li key={s.key} className="flex gap-4">
                                <span className={ICON_BOX}><Icon d={s.icon} /></span>
                                <div>
                                    <p className="font-bold text-stone-900">{t(`landing.start_${s.key}_title`)}</p>
                                    <p className="mt-1 text-sm leading-relaxed text-stone-600">{t(`landing.start_${s.key}_desc`)}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>
                <Phone className="mx-auto w-full max-w-[300px]">
                    <OnScreenVideo name="form" label={t('landing.start_video_label')} />
                </Phone>
            </div>
        </section>
    );
}

const TOUR = [
    { key: 'animals', clip: 'animales', icon: ICONS.image },
    { key: 'followups', clip: 'seguimientos', icon: ICONS.bell },
    { key: 'contract', clip: 'contrato', icon: ICONS.clipboard },
    { key: 'catalog', clip: 'catalogo', icon: ICONS.home },
    { key: 'team', clip: 'equipo', icon: ICONS.team },
    { key: 'search', clip: 'busqueda', icon: ICONS.search },
] as const;

/**
 * One phone, six features: each tab plays its clip, a bar shows how far it has
 * run, and the next tab takes over when it ends. Tapping a tab jumps to it. On a
 * phone the tabs are a row of chips above the video; on desktop, a list beside it.
 * The video only loads and plays while the section is on screen.
 */
function Tour() {
    const { t } = useLanguage();
    const section = useRef<HTMLDivElement>(null);
    const strip = useRef<HTMLDivElement>(null);
    const video = useRef<HTMLVideoElement>(null);
    const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
    const on = useOnScreen(section, 0.3);
    const reduce = usePrefersReducedMotion();
    const [cur, setCur] = useState(0);
    const [progress, setProgress] = useState(0);
    // Changing clips fades the phone's screen out and the next clip in, instead of a hard cut.
    const [fading, setFading] = useState(false);
    const swap = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (swap.current) clearTimeout(swap.current); }, []);
    const item = TOUR[cur];
    const go = (next: (c: number) => number) => {
        if (swap.current) clearTimeout(swap.current);
        if (reduce) { setCur(next); setProgress(0); return; }
        setFading(true);
        swap.current = setTimeout(() => { setCur(next); setProgress(0); setFading(false); }, 250);
    };

    useEffect(() => {
        const v = video.current;
        if (!v) return;
        if (on && reduce === false) v.play().catch(() => { /* autoplay refused: the poster stays */ });
        else v.pause();
    }, [on, cur, reduce]);

    // Keep the selected chip in view inside the strip (never scrolls the page).
    useEffect(() => {
        const s = strip.current, tab = tabRefs.current[cur];
        if (!s || !tab || s.scrollWidth <= s.clientWidth) return;
        s.scrollTo({ left: tab.offsetLeft - 16, behavior: reduce ? 'auto' : 'smooth' });
    }, [cur, reduce]);

    const select = (i: number) => {
        go(() => i);
        posthogTrack('landing_tour_selected', { feature: TOUR[i].key });
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const next = (cur + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : TOUR.length - 1)) % TOUR.length;
        select(next);
        tabRefs.current[next]?.focus();
    };

    return (
        <section className="max-w-5xl mx-auto px-4 py-16 md:py-24">
            <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight text-stone-900 mb-8">{t('landing.tour_title')}</h2>
            <div ref={section} className="grid gap-6 lg:grid-cols-[1fr_300px] lg:gap-16 lg:items-center">
                <div
                    ref={strip}
                    role="tablist"
                    aria-label={t('landing.tour_label')}
                    onKeyDown={onKeyDown}
                    className="lp-strip relative flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 lg:flex-col lg:overflow-visible lg:mx-0 lg:px-0 lg:pb-0"
                >
                    {TOUR.map((f, i) => {
                        const selected = i === cur;
                        return (
                            <button
                                key={f.key}
                                ref={el => { tabRefs.current[i] = el; }}
                                type="button"
                                role="tab"
                                id={`landing-tab-${f.key}`}
                                aria-selected={selected}
                                aria-controls="landing-tour-panel"
                                tabIndex={selected ? 0 : -1}
                                data-feature={f.key}
                                onClick={() => select(i)}
                                className={`relative shrink-0 overflow-hidden flex items-center gap-2 lg:gap-4 text-left min-h-[44px] px-4 py-2 lg:p-4 rounded-full lg:rounded-2xl border text-sm font-bold transition-colors ${FOCUS} ${selected ? 'lp-tab-on' : 'bg-white border-stone-200 text-stone-900'}`}
                            >
                                <span className={`${ICON_BOX} hidden lg:flex`}><Icon d={f.icon} /></span>
                                <span>
                                    <span className="block">{t(`landing.tour_${f.key}`)}</span>
                                    <span className="hidden lg:block mt-1 text-sm font-medium text-stone-600">{t(`landing.tour_${f.key}_desc`)}</span>
                                </span>
                                {selected && (
                                    <span className="lp-bar absolute left-0 bottom-0 h-[3px] w-full origin-left" style={{ transform: `scaleX(${progress})` }} aria-hidden />
                                )}
                            </button>
                        );
                    })}
                </div>
                {/* On a phone the chips show only titles: the selected one's line sits under them. */}
                <p className="lg:hidden -mt-2 text-sm text-stone-600" aria-hidden>{t(`landing.tour_${item.key}_desc`)}</p>
                <Phone className="mx-auto w-full max-w-[260px] lg:max-w-[300px]">
                    <video
                        id="landing-tour-panel"
                        role="tabpanel"
                        aria-labelledby={`landing-tab-${item.key}`}
                        ref={video}
                        data-testid="landing-tour-video"
                        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-[250ms] ${fading ? 'opacity-0' : 'opacity-100'}`}
                        src={`${VIDEO}/${item.clip}.mp4`}
                        poster={`${VIDEO}/${item.clip}.jpg`}
                        muted
                        playsInline
                        preload="none"
                        controls={reduce === true}
                        onTimeUpdate={e => { const v = e.currentTarget; if (v.duration) setProgress(v.currentTime / v.duration); }}
                        onEnded={() => { if (reduce) return; go(c => (c + 1) % TOUR.length); }}
                    />
                </Phone>
            </div>
        </section>
    );
}

export default function QueEsClient({ whyVariant }: { whyVariant: WhyVariant }) {
    const { t } = useLanguage();
    // Seen what BuenAdoptante is: the home's «¿Primera vez?» card has done its job, however they got here.
    useEffect(() => { markFirstVisitIntroDone('QueEsClient'); }, []);
    return (
        <main className="min-h-screen bg-stone-50">
            <style>{`
                .lp-primary { background-color: #0f766e; color: #fff; }
                .lp-primary:hover { background-color: #115e59; }
                .lp-rise { animation: lpRise 0.9s cubic-bezier(0.16,1,0.3,1) 0.15s both; }
                @keyframes lpRise { from { opacity: 0; transform: translateY(32px); } to { opacity: 1; transform: none; } }
                .lp-rescue { transition: border-color 200ms ease-in-out, background-color 200ms ease-in-out, transform 400ms cubic-bezier(0.16,1,0.3,1); }
                .lp-rescue-on { border-color: var(--accent); background: var(--accent-subtle-bg); transform: translateY(-4px); }
                .lp-pop { opacity: 0; transform: scale(0.9); transition: opacity 300ms cubic-bezier(0.16,1,0.3,1), transform 300ms cubic-bezier(0.16,1,0.3,1); }
                .lp-pop-on { opacity: 1; transform: none; }
                .lp-tab-on { background: var(--accent-subtle-bg); border-color: var(--accent); color: var(--accent); }
                .lp-bar { background: var(--accent); }
                .lp-strip { scrollbar-width: none; }
                .lp-strip::-webkit-scrollbar { display: none; }
                @media (prefers-reduced-motion: reduce) {
                    .lp-rise { animation: none; }
                    .lp-rescue, .lp-pop { transition: none; }
                }
            `}</style>
            <Hero />
            <Why variant={whyVariant} />
            <Privacy />
            <Start />
            <Tour />
            <section className="bg-white border-t border-stone-200">
                <div className="max-w-2xl mx-auto px-4 py-16 md:py-24 text-center">
                    <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight text-stone-900">{t('landing.close_title')}</h2>
                    <div className="mt-8"><Cta position="close" /></div>
                </div>
            </section>
        </main>
    );
}
