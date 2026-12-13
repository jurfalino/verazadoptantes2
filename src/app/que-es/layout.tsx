import type { Metadata } from 'next';

// /que-es is the link we share (WhatsApp referral banner, Instagram bio,
// reels), so its link preview is a newcomer's first impression. Setting
// `openGraph`/`twitter` here REPLACES the root layout's objects wholesale —
// images included — so the preview image must be declared again here.
const SHARE_TITLE = 'Qué es BuenAdoptante';
const SHARE_DESCRIPTION =
    'El registro de adoptantes de la comunidad rescatista. Para detectar a tiempo a quien no debería adoptar.';
const SHARE_IMAGE = {
    url: '/images/landing/og.png',
    width: 1200,
    height: 630,
    alt: 'BuenAdoptante: el registro de adoptantes de la comunidad rescatista',
};

export const metadata: Metadata = {
    // absolute: the root template would make the tab «Qué es BuenAdoptante | BuenAdoptante».
    title: { absolute: SHARE_TITLE },
    description: SHARE_DESCRIPTION,
    openGraph: {
        title: SHARE_TITLE,
        description: SHARE_DESCRIPTION,
        type: 'website',
        siteName: 'BuenAdoptante',
        locale: 'es_AR',
        url: 'https://buenadoptante.org/que-es',
        images: [SHARE_IMAGE],
    },
    twitter: {
        card: 'summary_large_image',
        title: SHARE_TITLE,
        description: SHARE_DESCRIPTION,
        images: [SHARE_IMAGE],
    },
    alternates: {
        canonical: 'https://buenadoptante.org/que-es',
    },
};

export default function QueEsLayout({ children }: { children: React.ReactNode }) {
    return children;
}
