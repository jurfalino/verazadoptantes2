'use client';

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useLanguage } from '@/context/LanguageContext';
import { zarazTrack } from '@/lib/zaraz';

export default function ReferralBanner() {
    const { t } = useLanguage();
    const { data: session } = useSession();
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        if (!session?.user) return;
        const dismissed = localStorage.getItem('referral_banner_dismissed');
        if (dismissed && Date.now() - parseInt(dismissed) < 30 * 86400000) return;
        setVisible(true);
    }, [session]);

    if (!visible) return null;

    const dismiss = () => {
        setVisible(false);
        localStorage.setItem('referral_banner_dismissed', Date.now().toString());
    };

    // /que-es is the glimpse page meant for newcomers (/funcionalidades is the
    // detailed one). UTM-tagged: WhatsApp hides the referrer, so without these the invited
    // colleague's visit is indistinguishable from direct traffic.
    const shareUrl = 'https://buenadoptante.org/que-es?utm_source=whatsapp&utm_medium=referral&utm_campaign=invite';
    const shareText = t('referral.message');
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`;

    const handleShare = () => {
        zarazTrack('referral_shared', { method: 'whatsapp' });
        window.open(whatsappUrl, '_blank');
    };

    return (
        <div className="referral-banner animate-slideDown">
            <button
                onClick={dismiss}
                className="referral-dismiss"
                aria-label={t('nav.dismiss')}
            >
                ✕
            </button>
            <p style={{ fontSize: '1.125rem', marginBottom: '0.25rem' }}>📲</p>
            <p className="referral-title">{t('referral.title')}</p>
            <button onClick={handleShare} className="referral-cta">
                <svg viewBox="0 0 24 24" style={{ width: 16, height: 16 }} fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                {t('referral.cta')}
            </button>

            <style>{`
                .referral-banner {
                    background: var(--accent-subtle-bg);
                    border: 1px solid var(--border-accent);
                    border-radius: 0.75rem;
                    padding: 1.25rem;
                    text-align: center;
                    position: relative;
                }
                .referral-dismiss {
                    position: absolute;
                    top: 0.5rem;
                    right: 0.75rem;
                    color: var(--text-faint);
                    font-size: 0.875rem;
                    background: none;
                    border: none;
                    cursor: pointer;
                    transition: color 0.2s;
                }
                .referral-dismiss:hover { color: var(--text-secondary); }
                .referral-title {
                    font-size: 0.875rem;
                    font-weight: 600;
                    color: var(--accent-heading);
                    margin-bottom: 0.25rem;
                }
                .referral-cta {
                    margin-top: 0.5rem;
                    display: inline-flex;
                    align-items: center;
                    gap: 0.5rem;
                    padding: 0.5rem 1rem;
                    background: var(--btn-primary-bg);
                    color: var(--btn-primary-text);
                    font-size: 0.875rem;
                    font-weight: 500;
                    border-radius: 0.5rem;
                    border: none;
                    cursor: pointer;
                    transition: background 0.2s;
                }
                .referral-cta:hover { background: var(--btn-primary-hover); }
            `}</style>
        </div>
    );
}
