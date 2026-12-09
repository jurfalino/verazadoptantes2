'use client';

import { useLanguage } from '@/context/LanguageContext';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { ShieldPawIcon } from '@/components/Logo';

type StepDetail = {
    textEs: string;
    textEn: string;
    textPt: string;
    linkUrl?: string;
    linkTextEs?: string;
    linkTextEn?: string;
    linkTextPt?: string;
    children?: StepDetail[];
};

/**
 * Renders `**bold**` inside guide copy. That copy lives in guide-data.ts and is
 * written by us, never submitted by anyone, so splitting on the markers is safe
 * and beats pulling in a markdown renderer for two emphasised phrases.
 */
function withEmphasis(text: string) {
    return text.split(/\*\*(.+?)\*\*/g).map((part, i) =>
        i % 2 === 1
            ? <strong key={i} className="font-semibold text-stone-900">{part}</strong>
            : part
    );
}

type GuideStep = {
    slug: string;
    entry: {
        title: string;
        titleEs: string;
        titleEn: string;
        titlePt: string;
        descriptionEs: string;
        descriptionEn: string;
        descriptionPt: string;
        icon: string;
        order: number;
        details?: StepDetail[];
    };
};

type BenefitItem = {
    slug: string;
    entry: {
        icon: string;
        textEs: string;
        textEn: string;
        textPt: string;
        order: number;
    };
};

type HeroData = {
    titleEs: string;
    titleEn: string;
    titlePt: string;
    subtitleEs: string;
    subtitleEn: string;
    subtitlePt: string;
    ctaTextEs: string;
    ctaTextEn: string;
    ctaTextPt: string;
    ctaUrl: string;
};

type LabelsData = {
    processHeaderEs: string;
    processHeaderEn: string;
    processHeaderPt: string;
    stepPrefixEs: string;
    stepPrefixEn: string;
    stepPrefixPt: string;
    whyVetEs: string;
    whyVetEn: string;
    whyVetPt: string;
    faqHeaderEs: string;
    faqHeaderEn: string;
    faqHeaderPt: string;
    ctaButtonEs: string;
    ctaButtonEn: string;
    ctaButtonPt: string;
};

// Phase color scheme — each phase gets its own accent
const PHASE_COLORS = [
    { bg: 'bg-teal-50', border: 'border-teal-200', accent: 'bg-teal-500', text: 'text-teal-700', badge: 'bg-teal-100 text-teal-800', ring: 'ring-teal-200', iconBg: 'bg-teal-100' },
    { bg: 'bg-amber-50', border: 'border-amber-200', accent: 'bg-amber-500', text: 'text-amber-700', badge: 'bg-amber-100 text-amber-800', ring: 'ring-amber-200', iconBg: 'bg-amber-100' },
    { bg: 'bg-violet-50', border: 'border-violet-200', accent: 'bg-violet-500', text: 'text-violet-700', badge: 'bg-violet-100 text-violet-800', ring: 'ring-violet-200', iconBg: 'bg-violet-100' },
    { bg: 'bg-rose-50', border: 'border-rose-200', accent: 'bg-rose-500', text: 'text-rose-700', badge: 'bg-rose-100 text-rose-800', ring: 'ring-rose-200', iconBg: 'bg-rose-100' },
    { bg: 'bg-blue-50', border: 'border-blue-200', accent: 'bg-blue-500', text: 'text-blue-700', badge: 'bg-blue-100 text-blue-800', ring: 'ring-blue-200', iconBg: 'bg-blue-100' },
    { bg: 'bg-teal-50', border: 'border-teal-200', accent: 'bg-teal-500', text: 'text-teal-700', badge: 'bg-teal-100 text-teal-800', ring: 'ring-teal-200', iconBg: 'bg-teal-100' },
];

export default function GuiaPage() {
    const { locale, t } = useLanguage();
    const { data: session } = useSession();

    const isEnglish = locale === 'en';
    const isPortuguese = locale === 'pt';

    const [steps, setSteps] = useState<GuideStep[]>([]);
    const [benefits, setBenefits] = useState<BenefitItem[]>([]);
    const [hero, setHero] = useState<HeroData | null>(null);
    const [labels, setLabels] = useState<LabelsData | null>(null);

    // Fetch all content from API
    useEffect(() => {
        fetch('/api/guide-content')
            .then((res) => res.json() as Promise<{ steps?: GuideStep[]; benefits?: BenefitItem[]; hero?: HeroData; labels?: LabelsData }>)
            .then((data) => {
                setSteps(data.steps || []);
                setBenefits(data.benefits || []);
                setHero(data.hero || null);
                setLabels(data.labels || null);
            })
            .catch((err) => console.error('[Guide] Failed to load content:', err));
    }, [session]);

    // pt falls back to es when a Portuguese value is absent (mirrors the t() fallback).
    const pick = <T,>(es: T, en: T, pt?: T) => (isEnglish ? en : isPortuguese ? (pt ?? es) : es);

    const label = (esKey: keyof LabelsData, enKey: keyof LabelsData, ptKey: keyof LabelsData, fallbackEs: string, fallbackEn: string, fallbackPt: string) =>
        labels
            ? pick(labels[esKey] as string, labels[enKey] as string, labels[ptKey] as string)
            : pick(fallbackEs, fallbackEn, fallbackPt);

    const sortedSteps = steps.sort((a, b) => a.entry.order - b.entry.order);

    return (
        <main className="min-h-screen bg-stone-50">
            {/* Hero Section — full-width gradient header */}
            <header className="relative overflow-hidden bg-gradient-to-br from-teal-600 via-teal-700 to-teal-800 text-white py-16 md:py-24 px-4">
                <div className="absolute inset-0 opacity-10" style={{
                    backgroundImage: 'radial-gradient(circle at 25% 25%, white 1px, transparent 1px), radial-gradient(circle at 75% 75%, white 1px, transparent 1px)',
                    backgroundSize: '40px 40px',
                }} />
                <div className="relative max-w-3xl mx-auto text-center space-y-5">
                    <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-white/15 backdrop-blur-sm mb-2">
                        <ShieldPawIcon className="w-10 h-10" />
                    </div>
                    <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight leading-tight">
                        {hero ? pick(hero.titleEs, hero.titleEn, hero.titlePt) : pick('Guía de Adopción Responsable', 'Responsible Adoption Guide', 'Guia de Adoção Responsável')}
                    </h1>
                    <p className="text-teal-100 text-lg md:text-xl max-w-2xl mx-auto font-medium leading-relaxed">
                        {hero ? pick(hero.subtitleEs, hero.subtitleEn, hero.subtitlePt) : pick(
                            '6 fases para garantizar que cada animal llegue al hogar correcto — y se quede ahí',
                            '6 phases to ensure every animal reaches the right home — and stays there',
                            '6 fases para garantir que cada animal chegue ao lar certo — e permaneça nele'
                        )}
                    </p>
                </div>
            </header>

            <div className="max-w-3xl mx-auto px-4 py-12 space-y-16">
                {/* Phase Timeline — All phases expanded with full details */}
                {sortedSteps.length > 0 && (
                    <section className="space-y-2">
                        <h2 className="text-sm font-semibold text-stone-500 uppercase tracking-widest text-center mb-8">
                            {label('processHeaderEs', 'processHeaderEn', 'processHeaderPt', 'Las 6 Fases', 'The 6 Phases', 'As 6 Fases')}
                        </h2>
                        <div className="relative">
                            {/* Vertical timeline connector */}
                            <div className="absolute left-5 md:left-7 top-0 bottom-0 w-0.5 bg-gradient-to-b from-teal-300 via-violet-300 to-teal-300 rounded-full" />

                            <div className="space-y-6">
                                {sortedSteps.map((step, i) => {
                                    const colors = PHASE_COLORS[i % PHASE_COLORS.length];
                                    const details = step.entry.details || [];

                                    return (
                                        <div key={step.slug} id={`phase-${i}`} className="relative scroll-mt-20">
                                            {/* Timeline dot */}
                                            <div className={`absolute left-3 md:left-5 top-6 w-5 h-5 rounded-full ${colors.accent} ring-4 ${colors.ring} ring-offset-2 ring-offset-stone-50 z-10 shadow-sm`} />

                                            {/* Phase card — always expanded */}
                                            <div className={`ml-14 md:ml-16 rounded-2xl border ${colors.border} bg-white shadow-sm overflow-hidden`}>
                                                {/* Header */}
                                                <div className="px-5 py-5 md:px-6 md:py-6 flex items-start gap-4">
                                                    <div className={`flex-shrink-0 w-12 h-12 rounded-xl ${colors.iconBg} flex items-center justify-center text-2xl shadow-sm`}>
                                                        {step.entry.icon}
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2 mb-1">
                                                            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${colors.badge}`}>
                                                                {label('stepPrefixEs', 'stepPrefixEn', 'stepPrefixPt', 'Fase', 'Phase', 'Fase')} {i + 1}
                                                            </span>
                                                        </div>
                                                        <h3 className="text-lg font-semibold text-stone-900 mb-1 leading-snug hyphens-auto break-words">
                                                            {pick(step.entry.titleEs, step.entry.titleEn, step.entry.titlePt)}
                                                        </h3>
                                                        {pick(step.entry.descriptionEs, step.entry.descriptionEn, step.entry.descriptionPt).trim() && (
                                                            <p className="text-stone-500 text-sm leading-relaxed">
                                                                {pick(step.entry.descriptionEs, step.entry.descriptionEn, step.entry.descriptionPt)}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Details — always visible */}
                                                {details.length > 0 && (
                                                    <div className={`px-5 pb-5 md:px-6 md:pb-6 border-t ${colors.border}`}>
                                                        <ul className="space-y-3 pt-4">
                                                            {details.map((detail, j) => (
                                                                <li key={j} className="flex items-start gap-3">
                                                                    <span className={`flex-shrink-0 w-6 h-6 rounded-full ${colors.bg} ${colors.text} flex items-center justify-center text-xs font-semibold mt-0.5`}>
                                                                        {j + 1}
                                                                    </span>
                                                                    <div className="flex-1 min-w-0">
                                                                        <p className="text-stone-700 text-sm leading-relaxed">
                                                                            {withEmphasis(pick(detail.textEs, detail.textEn, detail.textPt))}
                                                                        </p>
                                                                        {/* One level deep, no further — the sub-points explain
                                                                            the instruction above them rather than adding new ones,
                                                                            so they read as prose with a marker, not as more steps. */}
                                                                        {detail.children && detail.children.length > 0 && (
                                                                            <ul className="mt-2 space-y-1.5">
                                                                                {detail.children.map((child, k) => (
                                                                                    <li key={k} className="flex items-start gap-2">
                                                                                        <span aria-hidden="true" className={`flex-shrink-0 w-1.5 h-1.5 rounded-full ${colors.accent} mt-[7px]`} />
                                                                                        <div className="min-w-0">
                                                                                            <p className="text-stone-600 text-sm leading-relaxed">
                                                                                                {withEmphasis(pick(child.textEs, child.textEn, child.textPt))}
                                                                                            </p>
                                                                                            {child.linkUrl && (
                                                                                                <Link
                                                                                                    href={child.linkUrl}
                                                                                                    className={`inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 rounded-lg text-xs font-semibold ${colors.badge} hover:opacity-80 transition-opacity shadow-sm`}
                                                                                                >
                                                                                                    {pick(child.linkTextEs || child.linkUrl, child.linkTextEn || child.linkUrl, child.linkTextPt || child.linkUrl)}
                                                                                                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                                                                                                </Link>
                                                                                            )}
                                                                                        </div>
                                                                                    </li>
                                                                                ))}
                                                                            </ul>
                                                                        )}
                                                                        {detail.linkUrl && (
                                                                            <Link
                                                                                href={detail.linkUrl}
                                                                                className={`inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 rounded-lg text-xs font-semibold ${colors.badge} hover:opacity-80 transition-opacity shadow-sm`}
                                                                            >
                                                                                {pick(detail.linkTextEs || detail.linkUrl, detail.linkTextEn || detail.linkUrl, detail.linkTextPt || detail.linkUrl)}
                                                                                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                                                                            </Link>
                                                                        )}
                                                                    </div>
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </section>
                )}

                {/* Why Vetting Matters */}
                <section className="bg-white rounded-2xl border border-stone-200 shadow-sm p-6 md:p-8">
                    <h2 className="text-xl font-semibold text-stone-900 mb-6 text-center">
                        {label('whyVetEs', 'whyVetEn', 'whyVetPt', '¿Por qué verificar adoptantes?', 'Why Vet Adopters?', 'Por que verificar adotantes?')}
                    </h2>
                    <div className="grid gap-4 md:grid-cols-2">
                        {benefits.length > 0
                            ? benefits
                                .sort((a, b) => a.entry.order - b.entry.order)
                                .map((item) => (
                                    <div key={item.slug} className="flex gap-3 items-start p-3 rounded-xl bg-stone-50 hover:bg-teal-50 transition-colors group">
                                        <span className="text-xl flex-shrink-0 group-hover:scale-110 transition-transform">{item.entry.icon}</span>
                                        <p className="text-stone-600 text-sm font-medium">{pick(item.entry.textEs, item.entry.textEn, item.entry.textPt)}</p>
                                    </div>
                                ))
                            : [
                                { icon: '🛡️', es: 'Protege a los animales de adopciones irresponsables', en: 'Protect animals from irresponsible adoptions', pt: 'Protege os animais de adoções irresponsáveis' },
                                { icon: '🤝', es: 'Construye confianza en la comunidad de rescate', en: 'Build trust in the rescue community', pt: 'Constrói confiança na comunidade de resgate' },
                                { icon: '📋', es: 'Mantiene un historial compartido entre refugios', en: 'Maintain shared history across shelters', pt: 'Mantém um histórico compartilhado entre abrigos' },
                                { icon: '⚠️', es: 'Alerta sobre adoptantes con advertencias previas', en: 'Flag adopters with previous warnings', pt: 'Alerta sobre adotantes com advertências anteriores' },
                            ].map((item, i) => (
                                <div key={i} className="flex gap-3 items-start p-3 rounded-xl bg-stone-50">
                                    <span className="text-xl flex-shrink-0">{item.icon}</span>
                                    <p className="text-stone-600 text-sm font-medium">{pick(item.es, item.en, item.pt)}</p>
                                </div>
                            ))
                        }
                    </div>
                </section>

                {/* CTA + FAQ link */}
                <section className="text-center space-y-5 py-8">
                    <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-teal-50 mb-1">
                        <span className="text-3xl">🐾</span>
                    </div>
                    <h2 className="text-2xl md:text-3xl font-semibold text-stone-900">
                        {hero ? pick(hero.ctaTextEs, hero.ctaTextEn, hero.ctaTextPt) : pick('¿Listo para empezar?', 'Ready to start?', 'Pronto para começar?')}
                    </h2>
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                        <Link
                            href={hero?.ctaUrl || '/'}
                            className="inline-flex items-center gap-2 bg-teal-600 text-white px-8 py-3.5 rounded-xl font-semibold hover:bg-teal-700 transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5 transform"
                        >
                            {label('ctaButtonEs', 'ctaButtonEn', 'ctaButtonPt', 'Empezar a Verificar', 'Start Vetting', 'Começar a Verificar')} →
                        </Link>
                        <Link
                            href="/faq"
                            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-stone-600 bg-stone-100 hover:bg-stone-200 transition-all"
                        >
                            {label('faqHeaderEs', 'faqHeaderEn', 'faqHeaderPt', 'Preguntas Frecuentes', 'FAQ', 'Perguntas Frequentes')} →
                        </Link>
                    </div>
                </section>

                {/* Back link */}
                <div className="text-center pb-8">
                    <Link
                        href="/"
                        className="text-stone-500 hover:text-stone-600 text-sm underline underline-offset-2 transition-colors"
                    >
                        ← {t('nav.back_to_search')}
                    </Link>
                </div>
            </div>
        </main>
    );
}
