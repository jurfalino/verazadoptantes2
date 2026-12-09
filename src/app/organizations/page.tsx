'use client';

import { useState, useEffect, useCallback } from 'react';
import { emailHandle } from '@/lib/userDisplay';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { useShowToast } from '@/components/ui/Toast';
import {
    getMyOrganizations,
    createOrganization,
    updateOrganizationName,
    leaveOrganization,
    getInviteLink,
    regenerateInviteLink,
    removeOrganizationMember,
    type Organization,
    type OrgMember,
} from '@/app/actions/organizations';
import OrgActivityFeed from '@/components/OrgActivityFeed';
import Link from 'next/link';
import { resolveErrorId } from '@/lib/clientErrorReporter';
import { handledAsStale } from '@/lib/errorMessage';
import { fetchCustomAdoptionDocsFlag } from '@/lib/adoptionDocsFlag';
import { fetchGroupBrandingFlag } from '@/lib/groupBrandingFlag';
import GroupBrandingSection from '@/components/GroupBrandingSection';
import DocsSourceDialog from '@/components/DocsSourceDialog';


/** The create-group name field: its own line on a phone, sharing the row from sm up. */
const CREATE_INPUT = 'min-w-0 basis-full sm:basis-0 flex-1 min-h-11 px-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none';
/** «Crear Organización»: fills its line on a phone, sized to its text from sm up. */
const CREATE_BUTTON = 'flex-1 sm:flex-none min-h-11 px-4 py-2 bg-teal-600 text-white rounded-lg text-sm font-medium hover:bg-teal-700 disabled:opacity-50 transition-colors';

export default function OrganizationsPage() {
    const { data: session, status } = useSession();
    const router = useRouter();
    const { t } = useLanguage();
    const toast = useShowToast();

    const [orgs, setOrgs] = useState<Organization[]>([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [newName, setNewName] = useState('');
    const [showCreateForm, setShowCreateForm] = useState(false);
    // ENABLE_CUSTOM_ADOPTION_DOCS: shows the per-group "Formulario y contrato" button.
    const [docsEnabled, setDocsEnabled] = useState(false);
    // ENABLE_GROUP_BRANDING: shows the «Personalizar» section on each group card.
    const [brandingEnabled, setBrandingEnabled] = useState(false);
    // «Al cambiar de grupos»: the server says when to ask which form/contract her links use.
    const [askDocsSource, setAskDocsSource] = useState(false);

    // A join from the invite page arrives as ?askSource=1: open the dialog once and drop the param.
    useEffect(() => {
        const url = new URL(window.location.href);
        if (url.searchParams.get('askSource') !== '1') return;
        setAskDocsSource(true);
        url.searchParams.delete('askSource');
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchCustomAdoptionDocsFlag()
            .then(on => { if (!cancelled) setDocsEnabled(on); })
            // Unreadable flag → button stays hidden (the default); report it.
            .catch(error => { resolveErrorId(error, 'OrganizationsPage.docsFlag'); });
        fetchGroupBrandingFlag()
            .then(on => { if (!cancelled) setBrandingEnabled(on); })
            // Unreadable flag → section stays hidden (the default); report it.
            .catch(error => { resolveErrorId(error, 'OrganizationsPage.brandingFlag'); });
        return () => { cancelled = true; };
    }, []);

    const loadOrgs = useCallback(async () => {
        try {
            const result = await getMyOrganizations();
            setOrgs(result);
        } catch {
            // not authenticated
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (status === 'unauthenticated') {
            router.push('/?authRequired=1&callbackUrl=/organizations');
            return;
        }
        if (status === 'authenticated') {
            loadOrgs();
        }
    }, [status, router, loadOrgs]);

    const handleCreate = async () => {
        if (!newName.trim()) return;
        setCreating(true);
        const result = await createOrganization(newName);
        setCreating(false);
        if (result.success) {
            toast.success(t('organizations.created_success'));
            setNewName('');
            setShowCreateForm(false);
            loadOrgs();
            if (result.askDocsSource) setAskDocsSource(true);
        } else {
            const msg = result.error === 'org_name_exists'
                ? t('organizations.error_name_exists')
                : (result.error || t('errors.unexpected') || 'Error');
            // Server text goes in the BODY; the title stays a short label, per
            // the toast contract (title, message, errorId).
            toast.error(t('errors.generic') || 'Error', msg, result.errorId);
        }
    };

    if (status === 'loading' || loading) {
        return (
            <main className="container mx-auto px-4 py-16 text-center">
                <p className="text-stone-500">{t('common.loading')}</p>
            </main>
        );
    }

    const hasOrgs = orgs.length > 0;

    return (
        <main className="container mx-auto px-4 py-8 max-w-2xl">
            <h1 className="text-2xl font-bold text-stone-900 mb-6">
                🏢 {t('organizations.title')}
            </h1>

            {/* Explanatory collapsible banner */}
            <InfoBanner />

            {/* Team activity feed */}
            {hasOrgs && <OrgActivityFeed />}

            {/* Create new org — full form (empty state) or collapsible (has orgs). On a
                phone the name gets its own line and the buttons wrap under it; from sm up,
                one row. min-w-0: an input's default width pushed the row past the screen
                at 320–375px. */}
            {!hasOrgs ? (
                <div className="bg-white rounded-xl border border-stone-200 p-5 mb-6 shadow-sm">
                    <p className="text-sm text-stone-600 mb-3">{t('organizations.create_description')}</p>
                    <div className="flex flex-wrap gap-2">
                        <input
                            type="text"
                            value={newName}
                            onChange={(e) => setNewName(e.target.value)}
                            placeholder={t('organizations.name_placeholder')}
                            className={CREATE_INPUT}
                            data-testid="org-create-name"
                            maxLength={100}
                            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
                        />
                        <button
                            onClick={handleCreate}
                            disabled={creating || !newName.trim()}
                            className={CREATE_BUTTON}
                            data-testid="org-create-submit"
                        >
                            {creating ? '...' : t('organizations.create')}
                        </button>
                    </div>
                </div>
            ) : (
                <div className="mb-6">
                    {!showCreateForm ? (
                        <button
                            onClick={() => setShowCreateForm(true)}
                            data-testid="org-create-open"
                            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl border border-dashed transition-colors"
                            style={{ color: 'var(--accent)', borderColor: 'var(--border-accent)' }}
                        >
                            ＋ {t('organizations.create')}
                        </button>
                    ) : (
                        <div
                            className="rounded-xl border p-4 shadow-sm"
                            style={{ background: 'var(--surface-card)', borderColor: 'var(--border-default)' }}
                        >
                            <div className="flex flex-wrap gap-2">
                                <input
                                    type="text"
                                    value={newName}
                                    onChange={(e) => setNewName(e.target.value)}
                                    placeholder={t('organizations.name_placeholder')}
                                    className={CREATE_INPUT}
                                    data-testid="org-create-name"
                                    maxLength={100}
                                    autoFocus
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleCreate();
                                        if (e.key === 'Escape') { setShowCreateForm(false); setNewName(''); }
                                    }}
                                />
                                <button
                                    onClick={handleCreate}
                                    disabled={creating || !newName.trim()}
                                    className={CREATE_BUTTON}
                                    data-testid="org-create-submit"
                                >
                                    {creating ? '...' : t('organizations.create')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowCreateForm(false); setNewName(''); }}
                                    aria-label={t('common.cancel')}
                                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-stone-100"
                                    style={{ color: 'var(--text-muted)' }}
                                >
                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M6 6l12 12M18 6L6 18" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Org list */}
            {!hasOrgs ? (
                <p className="text-sm text-stone-500 text-center py-8">{t('organizations.no_orgs')}</p>
            ) : (
                <div className="space-y-4">
                    {orgs.map((org) => (
                        <OrgCard key={org.id} org={org} onRefresh={loadOrgs} onAskDocsSource={() => setAskDocsSource(true)} docsEnabled={docsEnabled} brandingEnabled={brandingEnabled} currentEmail={session?.user?.email ?? ''} />
                    ))}
                </div>
            )}

            {askDocsSource && <DocsSourceDialog onClose={() => setAskDocsSource(false)} />}
        </main>
    );
}

function InfoBanner() {
    const { t } = useLanguage();
    const [dismissed, setDismissed] = useState(true); // start collapsed

    useEffect(() => {
        setDismissed(localStorage.getItem('org-banner-dismissed') === '1');
    }, []);

    const toggle = () => {
        const next = !dismissed;
        setDismissed(next);
        if (next) localStorage.setItem('org-banner-dismissed', '1');
        else localStorage.removeItem('org-banner-dismissed');
    };

    return (
        <div
            className="mb-6 rounded-xl overflow-hidden shadow-sm"
            style={{ backgroundColor: 'var(--accent-subtle-bg)', border: '1px solid var(--border-accent)' }}
        >
            <button
                onClick={toggle}
                className="w-full flex items-center justify-between px-5 py-3 text-left transition-colors"
                style={{ color: 'var(--accent)' }}
            >
                <span className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--accent)' }}>
                    💡 {t('organizations.banner_title')}
                </span>
                <svg
                    className={`w-4 h-4 transition-transform ${dismissed ? '' : 'rotate-180'}`}
                    style={{ color: 'var(--accent)' }}
                    fill="none" stroke="currentColor" viewBox="0 0 24 24"
                >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
            </button>
            {!dismissed && (
                <div className="px-5 pb-4 space-y-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    <p>{t('organizations.banner_what')}</p>
                    <p>{t('organizations.banner_invite')}</p>
                    <p>{t('organizations.banner_records')}</p>
                </div>
            )}
        </div>
    );
}

function OrgCard({ org, onRefresh, onAskDocsSource, docsEnabled, brandingEnabled, currentEmail }: { org: Organization; onRefresh: () => void; onAskDocsSource: () => void; docsEnabled: boolean; brandingEnabled: boolean; currentEmail: string }) {
    const { t } = useLanguage();
    const toast = useShowToast();
    const [editing, setEditing] = useState(false);
    const [editName, setEditName] = useState(org.name);
    const [inviteUrl, setInviteUrl] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const [regenerating, setRegenerating] = useState(false);
    const [removingId, setRemovingId] = useState<string | null>(null);

    const isLastMember = org.members.length <= 1;

    const handleSaveName = async () => {
        if (!editName.trim() || editName.trim() === org.name) {
            setEditing(false);
            return;
        }
        const result = await updateOrganizationName(org.id, editName);
        if (result.success) {
            toast.success(t('organizations.name_updated'));
            setEditing(false);
            onRefresh();
        } else {
            const msg = result.error === 'org_name_exists'
                ? t('organizations.error_name_exists')
                : (result.error || t('errors.unexpected') || 'Error');
            // Server text goes in the BODY; the title stays a short label, per
            // the toast contract (title, message, errorId).
            toast.error(t('errors.generic') || 'Error', msg, result.errorId);
        }
    };

    const handleInvite = async () => {
        const result = await getInviteLink(org.id);
        if (result.success && result.url) {
            setInviteUrl(result.url);
            // Try native share first
            if (navigator.share) {
                try {
                    await navigator.share({
                        title: org.name,
                        text: t('organizations.invite_description'),
                        url: result.url,
                    });
                    return;
                } catch { /* user cancelled */ }
            }
        } else {
            toast.error(t('errors.generic') || 'Error', result.error || t('errors.unexpected') || 'Error', result.errorId);
        }
    };

    const handleCopy = async () => {
        if (!inviteUrl) return;
        try {
            await navigator.clipboard.writeText(inviteUrl);
        } catch {
            // fallback
            const ta = document.createElement('textarea');
            ta.value = inviteUrl;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    /** A refusal code from the G1 actions, in words (always shown with an error id). */
    const refusalText = (code: string | undefined) => {
        switch (code) {
            case 'not_member': return t('organizations.error_not_member');
            case 'member_not_found': return t('organizations.error_member_gone');
            case 'cannot_remove_self': return t('organizations.error_remove_self');
            case 'not_authenticated': return t('auth.session_expired_desc');
            default: return t('errors.unexpected') || 'Error';
        }
    };

    // G1: «Generar un enlace nuevo» — the old link stops working at once.
    const handleRegenerate = async () => {
        setRegenerating(true);
        try {
            const result = await regenerateInviteLink(org.id);
            if (result.success && result.url) {
                setInviteUrl(result.url);
                setCopied(false);
                toast.success(t('organizations.regenerated_success'));
            } else {
                toast.error(t('errors.generic') || 'Error', refusalText(result.error),
                    result.errorId ?? resolveErrorId(new Error(`regenerateInviteLink: ${result.error}`), 'OrganizationsPage.regenerate'));
            }
        } catch (e) {
            if (!handledAsStale(e)) toast.error(t('errors.generic') || 'Error', t('errors.unexpected') || 'Error', resolveErrorId(e, 'OrganizationsPage.regenerate'));
        } finally {
            setRegenerating(false);
        }
    };

    // G1: any member removes another member; their records stay theirs (see removeOrganizationMember).
    const handleRemove = async (m: OrgMember) => {
        const name = m.displayName || emailHandle(m.userEmail);
        if (!confirm(t('organizations.remove_member_confirm').replace('{name}', name))) return;
        setRemovingId(m.id);
        try {
            const result = await removeOrganizationMember(org.id, m.id);
            if (result.success) {
                toast.success(t('organizations.removed_success').replace('{name}', name));
                setInviteUrl(null); // the link shown was just replaced; «Invitar» fetches the new one
                onRefresh();
            } else {
                toast.error(t('errors.generic') || 'Error', refusalText(result.error),
                    result.errorId ?? resolveErrorId(new Error(`removeOrganizationMember: ${result.error}`), 'OrganizationsPage.removeMember'));
                // Someone else already removed them (or you were removed): show the list as it is now.
                if (result.error === 'member_not_found' || result.error === 'not_member') onRefresh();
            }
        } catch (e) {
            if (!handledAsStale(e)) toast.error(t('errors.generic') || 'Error', t('errors.unexpected') || 'Error', resolveErrorId(e, 'OrganizationsPage.removeMember'));
        } finally {
            setRemovingId(null);
        }
    };

    const handleLeave = async () => {
        const msg = isLastMember ? t('organizations.delete_confirm') : t('organizations.leave_confirm');
        if (!confirm(msg)) return;

        setLeaving(true);
        const result = await leaveOrganization(org.id);
        setLeaving(false);

        if (result.success) {
            toast.success(result.deleted ? t('organizations.deleted_success') : t('organizations.left_success'));
            onRefresh();
            if (result.askDocsSource) onAskDocsSource();
        } else {
            toast.error(t('errors.generic') || 'Error', result.error || t('errors.unexpected') || 'Error', result.errorId);
        }
    };

    return (
        <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden" data-testid="org-card" data-org-id={org.id}>
            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-stone-100">
                {editing ? (
                    <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                        <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="min-w-0 basis-full sm:basis-0 flex-1 min-h-11 px-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 outline-none"
                            maxLength={100}
                            autoFocus
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveName();
                                if (e.key === 'Escape') setEditing(false);
                            }}
                        />
                        <button onClick={handleSaveName} className="min-h-11 px-3 text-sm text-teal-600 font-medium">
                            {t('common.save')}
                        </button>
                        <button onClick={() => setEditing(false)} className="min-h-11 px-3 text-sm text-stone-500">
                            {t('common.cancel')}
                        </button>
                    </div>
                ) : (
                    <>
                        <h2 className="min-w-0 break-words text-lg font-semibold text-stone-900">{org.name}</h2>
                        <button
                            type="button"
                            onClick={() => setEditing(true)}
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-50 transition-colors"
                            title={t('organizations.edit_name')}
                            aria-label={t('organizations.edit_name')}
                        >
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                            </svg>
                        </button>
                    </>
                )}
            </div>

            {/* Members */}
            <div className="px-5 py-3">
                <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">
                    {t('organizations.members')} ({org.members.length})
                </h3>
                <ul className="space-y-1.5">
                    {org.members.map((m) => {
                        const isMe = !!currentEmail && m.userEmail.trim().toLowerCase() === currentEmail.trim().toLowerCase();
                        return (
                            // The name keeps room for ~9rem; on a narrow phone the role and «Quitar del grupo»
                            // wrap under it instead of cutting it to three letters («Mar…»).
                            <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
                                <span className="text-stone-700 min-w-[9rem] flex-1 truncate">{m.displayName || emailHandle(m.userEmail)}</span>
                                <span className="ml-auto flex items-center gap-2 shrink-0">
                                    <span className="text-xs text-stone-400 px-2 py-0.5 bg-stone-50 rounded-full">
                                        {m.role === 'owner' ? t('organizations.owner') : t('organizations.member')}
                                    </span>
                                    {/* Yourself: «Salir» below. */}
                                    {!isMe && (
                                        <button
                                            type="button"
                                            onClick={() => handleRemove(m)}
                                            disabled={removingId !== null}
                                            data-testid="org-remove-member"
                                            className="min-h-11 text-xs font-medium text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
                                        >
                                            {t('organizations.remove_member')}
                                        </button>
                                    )}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            </div>

            {brandingEnabled && <GroupBrandingSection orgId={org.id} orgName={org.name} />}

            {/* Invite link (if generated) */}
            {inviteUrl && (
                <div className="px-5 py-3 bg-teal-50 border-t border-teal-100">
                    <p className="text-xs text-teal-700 mb-2">{t('organizations.invite_description')}</p>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            readOnly
                            value={inviteUrl}
                            className="min-w-0 flex-1 px-2 py-1.5 bg-white border border-teal-200 rounded text-xs text-stone-600 font-mono"
                        />
                        <button
                            onClick={handleCopy}
                            className="min-h-11 min-w-11 shrink-0 px-3 py-1.5 bg-teal-600 text-white rounded text-xs font-medium hover:bg-teal-700 transition-colors"
                        >
                            {copied ? '✓' : '📋'}
                        </button>
                    </div>
                    {/* G1: links never expire on their own; this is how a forwarded link is shut. */}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <button
                            type="button"
                            onClick={handleRegenerate}
                            disabled={regenerating}
                            data-testid="org-regenerate-invite"
                            className="min-h-11 text-xs font-medium text-teal-700 hover:text-teal-800 underline underline-offset-2 disabled:opacity-50"
                        >
                            {t('organizations.regenerate_invite')}
                        </button>
                        <span className="text-xs text-teal-700">{t('organizations.regenerate_invite_hint')}</span>
                    </div>
                </div>
            )}

            {/* Actions */}
            <div className="flex flex-wrap justify-between items-center gap-2 px-5 py-3 border-t border-stone-100 bg-stone-50">
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        onClick={handleInvite}
                        className="flex items-center gap-1.5 min-h-11 px-3 py-1.5 text-sm text-teal-700 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 font-medium transition-colors"
                    >
                        📨 {t('organizations.invite')}
                    </button>

                    {docsEnabled && (
                        <Link
                            href={`/settings/adoption-docs?org=${encodeURIComponent(org.id)}`}
                            className="inline-flex items-center gap-2 min-h-11 py-2 px-4 rounded-xl text-sm font-bold text-teal-700 bg-teal-50 border border-teal-200 hover:bg-teal-100 hover:border-teal-400 transition-colors"
                            data-testid="org-adoption-docs"
                        >
                            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                                <path d="M14 3v5h5M9 13h6M9 17h4" />
                            </svg>
                            {t('adoptionDocs.org_button')}
                        </Link>
                    )}
                </div>

                <button
                    onClick={handleLeave}
                    disabled={leaving}
                    className="flex items-center gap-1.5 min-h-11 px-3 py-1.5 text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 font-medium transition-colors disabled:opacity-50"
                >
                    {isLastMember ? `🗑️ ${t('organizations.delete')}` : `👋 ${t('organizations.leave')}`}
                </button>
            </div>
        </div>
    );
}
