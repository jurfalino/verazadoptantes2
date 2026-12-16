'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/context/LanguageContext';
import { posthogTrack } from '@/lib/zaraz';
import { RatingBadge } from '@/components/RatingBadge';

/**
 * «Qué es BuenAdoptante» (/que-es): the glimpse page we share — the WhatsApp
 * referral banner, the Instagram bio, the reels. Someone who has never heard
 * of BuenAdoptante should get it from the video and a handful of lines; every
 * action goes to the homepage. /funcionalidades stays as the detailed page.
 * Design: docs/superpowers/specs/2026-12-12-landing-que-es-design.md.
 *
 * Videos are static files on the Pages CDN (public/videos/landing/), all silent
 * with captions burned in. The hero is its own clip (brand/social/landing-hero:
 * search → repeat-adopter alert → protected contact → share the form); the tour
 * clips are cut from the reels.
 * Only the hero loads up front; the rest load and play only while on screen.
 * The people and contact details shown are fictional.
 *
 * Theme-safe classes only (globals.css remaps the palette). Reduced motion: no
 * clip starts by itself, the posters show with the player's own controls.
 */

const VIDEO = '/videos/landing';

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

/**
 * Steps a small story once it comes on screen: 0 = nothing yet, `at.length` = the end.
 * `at[i]` is when step i+1 starts (ms). Reduced motion jumps straight to the end.
 */
function useStory(box: RefObject<Element | null>, at: readonly number[]) {
    const on = useOnScreen(box);
    const reduce = usePrefersReducedMotion();
    const [step, setStep] = useState(0);
    const played = useRef(false);
    const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
    const last = at.length;
    const replay = useCallback(() => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        if (reduce) { setStep(last); return; }
        setStep(0);
        at.forEach((ms, i) => timers.current.push(setTimeout(() => setStep(i + 1), ms)));
    }, [reduce, last, at]);
    useEffect(() => {
        if (on && reduce !== null && !played.current) { played.current = true; replay(); }
    }, [on, reduce, replay]);
    useEffect(() => () => timers.current.forEach(clearTimeout), []);
    return { step, replay };
}

/** Jon's case (2026-12-15): three cats in one month, each from a different rescuer, all rated well. */
const WHY_ADOPTIONS = [
    { letter: 'A', date: '3 nov', day: 3, rating: 5 },
    { letter: 'B', date: '14 nov', day: 14, rating: 4 },
    { letter: 'C', date: '29 nov', day: 29, rating: 5 },
] as const;
const WHY_AVG = 4.7;

/** One adoption as a profile's activity shows it: date, animal, rating, who recorded it. */
function RecordRow({ a, hidden, warn }: { a: (typeof WHY_ADOPTIONS)[number]; hidden?: boolean; warn?: boolean }) {
    const { t } = useLanguage();
    return (
        <li className={`flex items-center gap-3 rounded-xl border px-3 py-2 transition-all duration-500 ${warn ? 'border-amber-300 bg-amber-50' : 'border-stone-200 bg-stone-50'} ${hidden ? 'opacity-30 blur-[3px]' : ''}`}>
            <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-stone-900">{t('landing.why_cat')} <span className="font-semibold text-stone-500 tabular-nums">· {a.date}</span></span>
                <span className="block text-xs text-stone-500">{t('common.added_by')} {t('landing.why_rescue').replace('{letter}', a.letter)}</span>
            </span>
            <RatingBadge rating={a.rating} />
        </li>
    );
}

function Avatar() {
    return <span className={`${ICON_BOX} font-bold`}>JP</span>;
}

function StoryLabel({ children }: { children: ReactNode }) {
    return <p className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-2 min-h-4">{children}</p>;
}

/**
 * Variant A — «La entrevista»: the real order of a vetting. Juan says it would be
 * his first; you search him; three well-rated cats in November appear.
 * 1 question · 2 answer · 3 search typed · 4 result · 5 his adoptions · 6 doesn't add up.
 */
const STORY_A = [300, 1100, 2100, 3100, 3900, 5400] as const;
function WhyInterview() {
    const { t } = useLanguage();
    const box = useRef<HTMLDivElement>(null);
    const { step, replay } = useStory(box, STORY_A);
    const caught = step >= 6;
    const query = 'Juan Pérez';
    const typed = step >= 3 ? query : '';
    return (
        <div ref={box} className="max-w-md w-full mx-auto" data-testid="landing-why" data-variant="interview">
            <p className="sr-only">{t('landing.whyA_sr')}</p>
            <div aria-hidden className="space-y-3">
                <div className="rounded-2xl bg-white border border-stone-200 p-4 shadow-sm">
                    <StoryLabel>{t('landing.whyA_interview')}</StoryLabel>
                    <p className={`lp-pop ${step >= 1 ? 'lp-pop-on' : ''} w-fit max-w-[85%] rounded-2xl rounded-tl-sm bg-stone-100 px-3 py-2 text-sm text-stone-700`}>{t('landing.why_q')}</p>
                    <p className={`lp-pop ${step >= 2 ? 'lp-pop-on' : ''} mt-2 ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-sm px-3 py-2 text-sm font-semibold transition-colors duration-500 ${caught ? 'bg-amber-100 text-amber-900 ring-2 ring-amber-400' : 'bg-teal-50 text-teal-900'}`}>{t('landing.why_a')}</p>
                </div>
                <div className={`lp-pop ${step >= 3 ? 'lp-pop-on' : ''} rounded-2xl bg-white border border-stone-200 p-4 shadow-xl`}>
                    <StoryLabel>{t('landing.whyA_search')}</StoryLabel>
                    <div className="flex items-center gap-2 h-11 px-3 rounded-xl border border-stone-300 bg-stone-50 text-sm">
                        <Icon d={ICONS.search} className="w-4 h-4 text-stone-500 shrink-0" strokeWidth={2} />
                        <span className="text-stone-900">{typed}</span>
                    </div>
                    <div className={`lp-pop ${step >= 4 ? 'lp-pop-on' : ''} mt-3 flex items-center gap-3`}>
                        <Avatar />
                        <div className="flex-1 min-w-0">
                            <p className="font-bold text-stone-900">Juan Pérez</p>
                            <p className="text-xs text-stone-500">{t('landing.why_counts_short')}</p>
                        </div>
                        <RatingBadge rating={WHY_AVG} />
                    </div>
                    <ul className={`lp-pop ${step >= 5 ? 'lp-pop-on' : ''} mt-3 space-y-2`}>
                        {WHY_ADOPTIONS.map(a => <RecordRow key={a.letter} a={a} warn={caught} />)}
                    </ul>
                </div>
                <p className={`lp-pop ${caught ? 'lp-pop-on' : ''} text-sm font-bold text-amber-800 text-center`}>
                    <span className="inline-block align-[-3px] mr-1.5"><Icon d={ICONS.warning} className="w-4 h-4" strokeWidth={2} /></span>
                    {t('landing.whyA_flag')}
                </p>
            </div>
            <div className="text-center">
                <button type="button" onClick={replay} className={`min-h-[44px] px-4 text-xs font-semibold text-teal-700 rounded-xl ${FOCUS}`}>{t('landing.why_replay')}</button>
            </div>
        </div>
    );
}

/**
 * Variant B — «Cada uno, solo»: each rescuer sees only their own good adoption;
 * together, three cats in 26 days; the cases in the news are the tip of the iceberg.
 * 1–3 = rescuer A, B, C alone · 4 = everyone together · 5 = the iceberg.
 */
const STORY_B = [300, 1500, 2700, 4000, 5600] as const;
function WhyAlone() {
    const { t } = useLanguage();
    const box = useRef<HTMLDivElement>(null);
    const { step, replay } = useStory(box, STORY_B);
    const together = step >= 4;
    const solo = !together && step >= 1 ? step - 1 : -1;
    const label = together ? t('landing.whyB_together')
        : solo >= 0 ? t('landing.whyB_alone').replace('{letter}', WHY_ADOPTIONS[solo].letter)
        : '\u00a0';
    return (
        <div ref={box} className="max-w-md w-full mx-auto" data-testid="landing-why" data-variant="alone">
            <p className="sr-only">{t('landing.whyB_sr')}</p>
            <div aria-hidden className="space-y-4">
                <div className="rounded-2xl bg-white border border-stone-200 p-4 shadow-xl">
                    <StoryLabel>{label}</StoryLabel>
                    <div className="flex items-center gap-3 mb-3">
                        <Avatar />
                        <div className="flex-1 min-w-0">
                            <p className="font-bold text-stone-900">Juan Pérez</p>
                            <p className={`text-xs transition-colors ${together ? 'text-amber-800 font-semibold' : 'text-stone-500'}`}>
                                {together ? t('landing.whyB_count') : t('landing.whyB_one')}
                            </p>
                        </div>
                    </div>
                    <ul className="space-y-2">
                        {WHY_ADOPTIONS.map((a, i) => <RecordRow key={a.letter} a={a} hidden={!together && i !== solo} warn={together} />)}
                    </ul>
                    {/* November as a strip: the three adoptions bunched into one month */}
                    <div className={`lp-pop ${together ? 'lp-pop-on' : ''} mt-4`}>
                        <div className="relative h-6">
                            <div className="absolute inset-x-0 top-1/2 h-px bg-stone-300" />
                            {WHY_ADOPTIONS.map(a => (
                                <span key={a.letter} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-amber-500 ring-4 ring-amber-100" style={{ left: `${((a.day - 1) / 29) * 100}%` }} />
                            ))}
                        </div>
                        <div className="flex justify-between text-[11px] text-stone-500 tabular-nums"><span>1 nov</span><span>30 nov</span></div>
                    </div>
                </div>
                <div className={`lp-pop ${step >= 5 ? 'lp-pop-on' : ''} flex items-center gap-4 rounded-2xl bg-stone-900 text-white p-4`}>
                    {/* An iceberg: a small tip above the waterline, most of it below. */}
                    <svg viewBox="0 0 80 72" className="w-16 h-14 shrink-0" aria-hidden>
                        <path d="M33 20 L39 6 L43 12 L48 20 Z" fill="#fafaf9" />
                        <path d="M0 21 Q10 18 20 21 T40 21 T60 21 T80 21" fill="none" stroke="#5eead4" strokeWidth="1.5" />
                        <path d="M31 23 L50 23 L63 38 L58 58 L42 69 L24 62 L14 44 Z" fill="#99f6e4" opacity=".28" />
                        <path d="M31 23 L50 23 L63 38 L58 58 L42 69 L24 62 L14 44 Z" fill="none" stroke="#99f6e4" strokeOpacity=".5" strokeDasharray="2 3" />
                    </svg>
                    <p className="text-sm font-semibold leading-snug">{t('landing.whyB_iceberg')}</p>
                </div>
            </div>
            <div className="text-center">
                <button type="button" onClick={replay} className={`min-h-[44px] px-4 text-xs font-semibold text-teal-700 rounded-xl ${FOCUS}`}>{t('landing.why_replay')}</button>
            </div>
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
                    <p className="mt-4 text-base md:text-lg leading-relaxed text-stone-600">{t(variant === 'interview' ? 'landing.whyA_body' : 'landing.why_body')}</p>
                </div>
                {variant === 'interview' ? <WhyInterview /> : <WhyAlone />}
            </div>
        </section>
    );
}

function ContactLine({ icon, value, masked }: { icon: string; value: string; masked?: boolean }) {
    return (
        <div className={`flex items-center gap-2 py-2 text-sm ${masked ? 'text-stone-500' : 'text-stone-800'}`}>
            <Icon d={masked ? ICONS.padlockClosed : icon} className={`w-4 h-4 shrink-0 ${masked ? '' : 'text-teal-700'}`} strokeWidth={1.5} />
            <span className={`min-w-0 truncate ${masked ? 'tracking-wide' : ''}`}>{value}</span>
        </div>
    );
}

/** The same (fictional) profile, seen by the rescuer who added it and by anyone else. */
/** Juan's contact lines, as you see them and as another rescuer does. */
const PRIVACY_LINES = [
    { icon: ICONS.phone, value: '+54 11 5555-0103', masked: '+54 11 ••••-••••' },
    { icon: ICONS.mail, value: 'juan.perez@example.com', masked: 'j•••@example.com' },
    { icon: ICONS.pin, value: 'Av. Rivadavia 5120, CABA', masked: '•••••, CABA' },
] as const;

function VisibilityChip({ masked }: { masked: boolean }) {
    const { t } = useLanguage();
    return (
        <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded ${masked ? 'bg-stone-100 text-stone-500' : 'bg-teal-50 text-teal-700'}`}>
            <Icon d={masked ? ICONS.padlockClosed : ICONS.padlockOpen} className="w-3 h-3" strokeWidth={2} />
            {t(masked ? 'search.protected_label' : 'search.protected_unlocked_label')}
        </span>
    );
}

/** The box a protected profile really shows another rescuer: no contact, «Solicitar acceso». */
function RequestBox({ show }: { show: boolean }) {
    const { t } = useLanguage();
    return (
        <div className={`lp-pop ${show ? 'lp-pop-on' : ''} mt-3 rounded-xl border border-stone-200 bg-stone-50 p-3`}>
            <p className="flex items-center gap-2 text-xs font-semibold text-stone-700">
                <Icon d={ICONS.lock} className="w-4 h-4 text-stone-500" strokeWidth={1.75} />
                {t('adopter.pii_protected_title')}
            </p>
            <span className="mt-2 inline-flex items-center justify-center w-full min-h-10 rounded-xl border border-stone-300 bg-white text-sm font-bold text-stone-700">
                {t('adopter.pii_request_cta')}
            </span>
            <p className="mt-2 text-center text-xs text-stone-500">{t('landing.privacy_request_note')}</p>
        </div>
    );
}

/**
 * Today's two cards (Jon prefers them, 2026-12-15): yours in full; another
 * rescuer's with every contact line locking one after another, then the real
 * «Solicitar acceso» box: they have to ask you.
 */
const PRIVACY_P1 = [500, 900, 1300, 2000] as const;
function PrivacyCards() {
    const { t } = useLanguage();
    const box = useRef<HTMLDivElement>(null);
    const { step, replay } = useStory(box, PRIVACY_P1);
    return (
        <div ref={box} className="lg:order-1 max-w-xl w-full mx-auto" data-testid="landing-privacy">
            <div className="grid sm:grid-cols-2 gap-4">
                <div>
                    <p className="text-xs font-semibold text-stone-500 mb-2">{t('landing.privacy_you')}</p>
                    <div className="bg-white rounded-xl p-4 shadow-sm border border-stone-200">
                        <div className="flex flex-wrap items-center gap-2 mb-2"><span className="font-semibold text-stone-900">Juan Pérez</span><VisibilityChip masked={false} /></div>
                        {PRIVACY_LINES.map(l => <ContactLine key={l.icon} icon={l.icon} value={l.value} />)}
                    </div>
                </div>
                <div>
                    <p className="text-xs font-semibold text-stone-500 mb-2">{t('landing.privacy_other')}</p>
                    <div className="bg-white rounded-xl p-4 shadow-xl border border-stone-200">
                        <div className="flex flex-wrap items-center gap-2 mb-2"><span className="font-semibold text-stone-900">Juan Pérez</span><VisibilityChip masked /></div>
                        {PRIVACY_LINES.map((l, i) => (
                            <div key={l.icon} className={`transition-opacity duration-300 ${step > i ? 'opacity-100' : 'opacity-0'}`}>
                                <ContactLine icon={l.icon} value={l.masked} masked />
                            </div>
                        ))}
                        <RequestBox show={step >= 4} />
                    </div>
                </div>
            </div>
            <div className="text-center">
                <button type="button" onClick={replay} className={`min-h-[44px] px-4 text-xs font-semibold text-teal-700 rounded-xl ${FOCUS}`}>{t('landing.why_replay')}</button>
            </div>
        </div>
    );
}

/** Privacy: two cards, P1 (Jon 2026-12-16); copy «Anotá a tus adoptantes sin exponerlos» (2.59.37). */
function Privacy() {
    const { t } = useLanguage();
    return (
        <section className="max-w-6xl mx-auto px-4 py-16 md:py-24 grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-20 items-center">
            <div className="max-w-lg lg:order-2 lg:justify-self-start">
                <div className={`${ICON_BOX} mb-6`}><Icon d={ICONS.lock} /></div>
                <h2 className="text-2xl md:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight text-stone-900">{t('landing.privacy_title')}</h2>
                <p className="mt-4 text-base md:text-lg leading-relaxed text-stone-600">{t('landing.privacy_body')}</p>
            </div>
            <PrivacyCards />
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
    const item = TOUR[cur];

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
        setCur(i);
        setProgress(0);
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
                <Phone className="mx-auto w-full max-w-[260px] lg:max-w-[300px]">
                    <video
                        id="landing-tour-panel"
                        role="tabpanel"
                        aria-labelledby={`landing-tab-${item.key}`}
                        ref={video}
                        data-testid="landing-tour-video"
                        className="absolute inset-0 w-full h-full object-cover"
                        src={`${VIDEO}/${item.clip}.mp4`}
                        poster={`${VIDEO}/${item.clip}.jpg`}
                        muted
                        playsInline
                        preload="none"
                        controls={reduce === true}
                        onTimeUpdate={e => { const v = e.currentTarget; if (v.duration) setProgress(v.currentTime / v.duration); }}
                        onEnded={() => { if (reduce) return; setCur(c => (c + 1) % TOUR.length); setProgress(0); }}
                    />
                </Phone>
            </div>
        </section>
    );
}

export default function QueEsClient({ whyVariant }: { whyVariant: WhyVariant }) {
    const { t } = useLanguage();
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
