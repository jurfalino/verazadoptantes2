'use client';
export const runtime = 'edge';

import { useLanguage } from '@/context/LanguageContext';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, FileText, Search } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { RatingBadge } from '@/components/RatingBadge';
import { RatingExplainer } from '@/components/RatingExplainer';
// formatShortDate dropped in v2.19.13 — the provenance cell uses relative
// time (src/lib/timeAgo.ts) so absolute dates moved to tooltips.
import { useShowToast } from '@/components/ui/Toast';
import { timeAgo, timeAgoSeconds } from '@/lib/timeAgo';
import { resolveErrorId } from '@/lib/clientErrorReporter';
import RequestLinkWatcher from '@/components/pendientes/RequestLinkWatcher';
import PendingDedup from '@/components/PendingDedup';
import { AdopterListSkeleton } from '@/components/skeletons/ListSkeletons';
import AdopterListToolbar from '@/components/myAdopters/AdopterListToolbar';
import { saveHeldHeight } from '@/lib/heldHeight';
import AdopterFiltersPanel from '@/components/myAdopters/AdopterFiltersPanel';
import { getAdopterListPins, saveAdopterListPins } from '@/app/actions/settings';
import { handledAsStale } from '@/lib/errorMessage';
import {
    DEFAULT_PINS, DEFAULT_SORT, FILTER_KEYS, PIN_MAX, holds, matches, nameMatches, searchFromView, sortRows, viewFromSearch,
    type FilterKey, type ListRow, type ListView, type SortKey,
} from '@/domain/adopterListView';
import { PendingDupBar, type PendingDupBarPair } from '@/components/PendingDupBar';
import { GroupChip } from '@/components/GroupChip';
import { pairKey } from '@/domain/dedupPair';
import { AdopterName } from '@/components/AdopterName';
import { MyAdoptersFlagBadges, hasHousemateChip } from '@/components/MyAdoptersFlagBadges';
import type { HousemateAlertSummary } from '@/domain/profileHouseholds';
import { adopterDisplayName } from '@/lib/adopterDisplay';
import { contactBlobForDisplay } from '@/lib/contactEntries';

import type { AdopterFlags } from '@/types/adopter';

interface Adopter {
    id: string;
    name: string;
    contactInfo: string | null;
    status: string | null;
    /** v2.19.14: Drizzle's `mode: 'timestamp'` columns return Date objects on
     *  the server but JSON-serialise to ISO strings on the wire, so the
     *  client receives strings. Earlier `number | null` typing was a lie
     *  that crashed prod via `date * 1000` / `.getTime()` on a string. */
    createdAt: number | string | null;
    updatedAt: number | string | null;
    avgRating: number | null;
    thumbnail: string | null;
    flags: AdopterFlags;
    adoptionCount: number;
    requestCount: number;
    searchHits: number;
    profileViews: number;
    formCount?: number;
    /** v2.19.10: signed contract_invitations.used_at IS NOT NULL count per adopter. */
    signedContractCount?: number;
    addedBy?: string | null;
    /** v2.19.6: resolved creator display name (user.name → email-prefix fallback).
     *  Null when the viewer is the creator — no need for a "by you" label. */
    creatorName?: string | null;
    /** v2.19.6: shared-org name with the viewer when possible, else creator's
     *  primary org, else null. Drives the "from {org}" subline. */
    creatorOrgName?: string | null;
    /** v2.19.13: true when the creator IS the viewing user. Drives self-vs-
     *  teammate chip color so a feed dominated by self-created rows doesn't
     *  read as a wall of teal pills. */
    creatorIsSelf?: boolean;
    /** v2.19.13: last-editor fields for the provenance cell. Null when the
     *  record has never been edited (saveAdopter not called post-create). */
    lastEditorName?: string | null;
    lastEditorOrgName?: string | null;
    lastEditedAt?: number | null;
    lastEditorIsSelf?: boolean;
    /** v2.14.10-20: enum-via-text — 'manual' | 'form' | 'contract' | 'imported'. */
    source?: string;
    /** Open «same person?» questions (pending, not low, not housemates), newest first — the card's bar. */
    pendingDuplicates?: PendingDupBarPair[];
    /** Newest form linked to this person (submittedAt: epoch seconds). */
    latestForm?: { submissionId: string; submittedAt: number; animalName: string | null; canOpen: boolean } | null;
    /** Someone in their home (getMyAdopters → housemateAlertsFor): the two chip answers only, never names. Null when none. */
    housemateAlert?: HousemateAlertSummary | null;
    /** Has a record that came from a social post (domain/homeModules isPostRecord). */
    fromPost?: boolean;
}

/**
 * Filters, sorting and the name search (Jon 2026-11-10, option E): every
 * filter in the «Filtros» panel, up to 4 pinned onto the screen, sortable
 * column headers on a computer. All of it in the URL (`?filtro=posts` — the
 * homepage cards' links — still opens «Desde un post»). Rules:
 * src/domain/adopterListView.ts.
 */

/**
 * The person's newest form as a provenance event: "Formulario para Luna ·
 * hace 2 d". Opens the form's results for anyone /form-results lets in —
 * the viewer's team included (`canOpen`, decided on the server by the same
 * rule; T2). A ROW_CONTROL: it sits above the row's stretched name link.
 */
function FormLine({ form, onOpen, t }: {
    form: NonNullable<Adopter['latestForm']>;
    onOpen: (submissionId: string) => void;
    t: (key: string) => string;
}) {
    const label = form.animalName
        ? (t('myAdopters.form_line_for') || 'Formulario para {animal}').replace('{animal}', form.animalName)
        : (t('myAdopters.form_line_general') || 'Formulario general');
    const when = timeAgo(form.submittedAt, true);
    const content = (
        <>
            <FileText className="w-3.5 h-3.5 flex-shrink-0 self-center" strokeWidth={2} aria-hidden="true" />
            <span className="truncate">{label}</span>
            {when && <span className="text-stone-400 flex-shrink-0 ml-auto">{when}</span>}
        </>
    );
    if (!form.canOpen) {
        return <div className="flex items-baseline gap-1.5 min-w-0 text-teal-700 font-medium">{content}</div>;
    }
    return (
        <a
            href={`/form-results/${form.submissionId}?from=adopters`}
            onClick={(e) => { e.preventDefault(); onOpen(form.submissionId); }}
            className={`flex items-baseline gap-1.5 min-w-0 text-teal-700 font-medium hover:underline underline-offset-2 ${ROW_CONTROL}`}
        >
            {content}
        </a>
    );
}

/**
 * A row's one link: the person's name, stretched over the whole row by its
 * ::after, so the row still opens the profile anywhere you tap it. The row is a
 * plain container (fix round 2, item 19): an <a> or <button> inside an <a> is
 * invalid HTML and a hydration error (audit C3).
 */
// `truncate` on the link: it is the flex item now, so it is what clips a long name (its ::after is positioned
// against the row, so the clip doesn't cut the stretched hit area).
const ROW_LINK = "after:absolute after:inset-0 after:content-[''] after:rounded-[inherit] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-teal-500";
/**
 * Anything else in the row that acts (pills, the form line, the rating hint): positioned, and after the name
 * in the DOM, so it paints above the stretched link. No z-index — that would trap the rating hint's popup
 * under the next row.
 */
const ROW_CONTROL = 'relative';


/** «Posible duplicado» on a desktop row: opens «Pendientes de revisar» at this person's newest pair. */
function PendingDupPill({ adopterId, pairs, t }: { adopterId: string; pairs: PendingDupBarPair[]; t: (key: string) => string }) {
    const target = pairs.find(p => p.onViewerList) ?? pairs[0];
    return (
        <a data-testid="row-pending-dup" href={`/my-adopters?pair=${encodeURIComponent(pairKey(adopterId, target.otherAdopterId))}#pendientes`}
            title={t('myAdopters.row_pending_dup_tooltip') || 'Hay un posible duplicado pendiente de revisar arriba'}
            className="inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap hover:bg-amber-100 flex-shrink-0 relative">
            <Search className="w-3 h-3" strokeWidth={2} aria-hidden="true" />
            {t('myAdopters.row_pending_dup') || 'Posible duplicado'}
        </a>
    );
}

/**
 * Source attribution pill (v2.14.10-20). Lives inline next to the adopter
 * name on /my-adopters rows. Omitted for `source='manual'` (default; showing
 * "Manual" everywhere is noise). All Tailwind classes verified themed per
 * memory feedback_themed_colors_only.
 */
function SourcePill({ source, t }: { source?: string; t: (key: string) => string }) {
    if (!source || source === 'manual') return null;
    if (source === 'form') return (
        <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold bg-teal-50 text-teal-700" title={t('myAdopters.source_form_full') || 'Created from form submission'}>
            📝 {t('myAdopters.source_form') || 'Form'}
        </span>
    );
    if (source === 'contract') return (
        <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold bg-amber-50 text-amber-800" title={t('myAdopters.source_contract_full') || 'Created from signed contract'}>
            ✍️ {t('myAdopters.source_contract') || 'Contract'}
        </span>
    );
    if (source === 'imported') return (
        <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold bg-stone-100 text-stone-600" title={t('myAdopters.source_imported_full') || 'Imported in bulk'}>
            📥 {t('myAdopters.source_imported') || 'Imported'}
        </span>
    );
    if (source === 'api') return (
        <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold bg-stone-100 text-stone-600" title={t('myAdopters.source_api_full')}>
            {t('myAdopters.source_api')}
        </span>
    );
    return null;
}

/**
 * v2.19.13 provenance line — renders one lifecycle event ("Creado por X..."
 * or "Editado por Y...") as a single text row. Source pill renders inline
 * for `kind='created'` only (last-edit events don't change provenance).
 * Self-rows get a neutral stone chip; teammate-rows keep the teal chip so
 * the "this one's a teammate" semantic isn't washed out on a self-heavy
 * feed.
 */
function ProvenanceLine({
    kind, name, org, isSelf, sourceKind, date, t,
}: {
    kind: 'created' | 'edited';
    name: string | null | undefined;
    org: string | null | undefined;
    isSelf: boolean;
    sourceKind?: string;
    /** v2.19.14: accept string too — Drizzle Date columns serialise to ISO
     *  through NextResponse.json. `timeAgoSeconds` normalises all three. */
    date: number | Date | string | null | undefined;
    t: (key: string) => string;
}) {
    const isEs = true; // page already biases ES; tied to LanguageContext upstream if we ever surface EN here
    if (!name) {
        // Anonymous-sentinel or null fallthrough (kept consistent with
        // v2.19.8 unknown-creator UX — dash plus tooltip).
        if (kind === 'created') {
            return (
                <div className="flex items-center gap-1.5">
                    <span aria-hidden className="text-stone-400 flex-shrink-0">👤</span>
                    <span className="text-stone-300" title={t('myAdopters.created_by_unknown_hint') || 'Sin creador identificado'}>—</span>
                </div>
            );
        }
        return null;
    }
    const verb = kind === 'created'
        ? (t('dashboard.provenance_created_by') || 'Creado por')
        : (t('dashboard.provenance_edited_by') || 'Editado por');
    const formatted = date ? timeAgo(date, isEs) : '';
    // v2.19.14 hotfix: same normalisation as timeAgo — date arrives as
    // string (ISO) for createdAt/updatedAt because Drizzle Date columns
    // round-trip through JSON.stringify. Avoid `date * 1000` which would
    // NaN out on a string and crash toISOString().
    const tooltipSec = timeAgoSeconds(date);
    const absoluteTooltip = tooltipSec ? new Date(tooltipSec * 1000).toISOString() : undefined;
    return (
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 min-w-0">
            <span className="text-stone-500 flex-shrink-0">{verb}</span>
            <span className="font-medium text-stone-700 truncate max-w-[12rem]" title={name || undefined}>
                {name}
            </span>
            {org && <GroupChip name={org} self={isSelf} />}
            {kind === 'created' && sourceKind && sourceKind !== 'manual' && (
                <SourcePill source={sourceKind} t={t} />
            )}
            {formatted && (
                <span className="text-stone-400 flex-shrink-0 ml-auto" title={absoluteTooltip}>
                    {formatted}
                </span>
            )}
        </div>
    );
}

// What the list rules read from a row («Por formulario» = everyone who filled a form, also people
// whose form joined a profile they already had — which the Origen pill would miss).
const listRow = (a: Adopter): ListRow => ({
    name: a.name, createdAt: a.createdAt, avgRating: a.avgRating, source: a.source, formCount: a.formCount,
    fromPost: a.fromPost, housemateChip: hasHousemateChip(a.housemateAlert), latestFormAt: a.latestForm?.submittedAt ?? null,
});

// The amber border and the «Posible duplicado» pill mark only pairs that wait on the viewer
// (not a request they sent, nor one they declined) — the same rule as «N esperan tu respuesta».
const waitingDups = (a: Adopter) => (a.pendingDuplicates ?? []).filter(p => p.waitsOnViewer !== false);

export default function MyAdoptersPage() {
    const { t } = useLanguage();
    const { data: session } = useSession();
    const router = useRouter();
    const toast = useShowToast();
    const [view, setViewState] = useState<ListView>({ selected: new Set(), sort: DEFAULT_SORT, q: '' });
    // Read once from the URL (not useSearchParams: that would force a
    // Suspense boundary onto this whole client page).
    useEffect(() => { setViewState(viewFromSearch(window.location.search)); }, []);
    // The URL follows the view WITHOUT a router navigation: router.replace was a server round-trip per
    // keystroke — on a tab older than the deploy, a full reload mid-typing (deploy skew), and server
    // actions queued behind it (a pin save) could be dropped. Next 15 syncs its router with replaceState.
    const setView = (next: ListView) => {
        setViewState(next);
        window.history.replaceState(window.history.state, '', `/my-adopters${searchFromView(next)}`);
    };
    // Filtering thousands of rows per keystroke: the typing stays immediate, the list follows.
    const deferredQ = useDeferredValue(view.q);
    const [filtersOpen, setFiltersOpen] = useState(false);
    // The person's pinned filters (their own preference); the defaults until read, and if the read fails.
    const [pins, setPins] = useState<FilterKey[]>([...DEFAULT_PINS]);
    /** The pins' first read has answered (or failed): the toolbar waits for it, so its chips appear once, with the list. */
    const [pinsRead, setPinsRead] = useState(false);
    /** Bumped on every pin toggle: only the newest save's answer may change the screen, and the first read
     *  never overwrites a toggle made before it returned. */
    const pinSeq = useRef(0);
    /** The stored pins — what a failed save goes back to (never a stale snapshot from an older toggle). */
    const savedPins = useRef<FilterKey[]>([...DEFAULT_PINS]);
    useEffect(() => {
        let active = true;
        getAdopterListPins()
            .then(p => {
                if (!active || !p) return;
                savedPins.current = p;
                if (pinSeq.current === 0) setPins(p);
            })
            .catch(e => { resolveErrorId(e, 'MyAdopters.pins'); })
            .finally(() => { if (active) setPinsRead(true); });
        return () => { active = false; };
    }, []);
    const togglePin = (k: FilterKey) => {
        const next = pins.includes(k) ? pins.filter(p => p !== k) : pins.length < PIN_MAX ? [...pins, k] : pins;
        if (next === pins) return;
        const seq = ++pinSeq.current;
        setPins(next);
        const failed = (errorId: string | undefined) => {
            if (seq === pinSeq.current) setPins(savedPins.current);
            toast.error(t('errors.generic') || 'Error', t('myAdopters.pin_save_failed'), errorId);
        };
        void saveAdopterListPins(next)
            .then(res => {
                if (!res.success) return failed(res.errorId);
                savedPins.current = res.pins ?? next;
                if (seq === pinSeq.current) setPins(savedPins.current);
            })
            .catch(e => {
                if (handledAsStale(e)) { if (seq === pinSeq.current) setPins(savedPins.current); return; }
                failed(resolveErrorId(e, 'MyAdopters.pins'));
            });
    };
    const openForm = useCallback((submissionId: string) => router.push(`/form-results/${submissionId}?from=adopters`), [router]);
    const currentEmail = session?.user?.email || '';
    const [adopters, setAdopters] = useState<Adopter[]>([]);
    const [listLoading, setLoading] = useState(true);
    // The list's skeleton waits for the pins too, so the toolbar (whose chips depend on them) lands in one piece —
    // but never long: a server action can be queued behind others, or dropped entirely (Next 15 discards the queue
    // on a history.replaceState, e.g. NotificationEmailLanding cleaning an email link's address). After 600 ms the
    // list shows with the default pins and the person's own pins replace them when they arrive.
    const [pinsWaitOver, setPinsWaitOver] = useState(false);
    useEffect(() => {
        if (listLoading || pinsRead) return;
        const id = setTimeout(() => setPinsWaitOver(true), 600);
        return () => clearTimeout(id);
    }, [listLoading, pinsRead]);
    const loading = listLoading || (!pinsRead && !pinsWaitOver);
    // ENABLE_SHEET_IMPORT: the "Importar planilla" header link. Hidden until
    // the flag says otherwise, so it never flashes in for users without it.
    const [sheetImportEnabled, setSheetImportEnabled] = useState(false);

    useEffect(() => {
        let active = true;
        fetch('/api/config')
            .then(r => r.json())
            .then(d => {
                const config = (d as { config?: Record<string, string> }).config;
                if (active) setSheetImportEnabled(config?.ENABLE_SHEET_IMPORT === 'true');
            })
            // Unreadable flag → link stays hidden (the default); report it.
            .catch(e => { resolveErrorId(e, 'MyAdopters.sheetImportFlag'); });
        return () => { active = false; };
    }, []);

    useEffect(() => {
        // v2.14.10-20: unlinked form submissions don't exist anymore — Phase 1
        // auto-creates the adopter at submit time. The pending-dedup feed
        // (rendered by <PendingDedup />) replaces the old "Unlinked Forms"
        // section. Adopters fetch stays as-is.
        async function fetchData() {
            try {
                const adoptersRes = await fetch('/api/my-adopters');
                if (adoptersRes.ok) {
                    const data = await adoptersRes.json() as Adopter[];
                    const byId = new Map<string, Adopter>();
                    data.forEach((a) => { if (!byId.has(a.id)) byId.set(a.id, a); });
                    setAdopters(Array.from(byId.values()));
                } else {
                    const body = await adoptersRes.json().catch(() => ({})) as { error?: string; errorId?: string };
                    toast.error(t('errors.generic') || 'Error', body.error || 'Failed to load adopters.', body.errorId);
                }
            } catch (e) {
                toast.error(t('errors.generic') || 'Error', 'Failed to load data.', resolveErrorId(e, 'page'));
            } finally {
                setLoading(false);
            }
        }
        fetchData();
        // toast/t are stable for this page; intentional one-time fetch on mount
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // The toolbar's height, saved once per visit when the list lands (0 when there is no toolbar: nobody yet), so
    // the next visit's skeleton holds it from the first paint — the first row lands where the skeleton's was.
    const toolbarRef = useRef<HTMLDivElement>(null);
    const toolbarMeasured = useRef(false);
    useEffect(() => {
        if (loading || toolbarMeasured.current) return;
        toolbarMeasured.current = true;
        // A failed or empty load has no toolbar: saving 0 would make the next visit's skeleton hold no space.
        if (!toolbarRef.current) return;
        const search = searchFromView(view);
        const frame = requestAnimationFrame(() => saveHeldHeight('my-adopters-toolbar', toolbarRef.current?.offsetHeight ?? 0, search));
        return () => cancelAnimationFrame(frame);
        // Once, as the list lands: later filter changes are the person's own doing, not a load.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading]);

    // Memoized (EM review, 2026-11-10): accounts reach ~4,700 people. Rows, counts, the filtered
    // + sorted list and the two rendered lists are rebuilt only when the data, a filter, the order
    // or the (deferred) search change — a keystroke's urgent render reuses all of it.
    const rows = useMemo(() => adopters.map(a => ({ a, r: listRow(a) })), [adopters]);
    const counts = useMemo(
        () => Object.fromEntries(FILTER_KEYS.map(k => [k, rows.filter(x => holds(k, x.r)).length])) as Record<FilterKey, number>,
        [rows],
    );
    const visible = useMemo(() => sortRows(
        rows.filter(x => matches(view.selected, x.r) && nameMatches(deferredQ, x.a.name)).map(x => ({ ...x.r, adopter: x.a })),
        view.sort, view.selected,
    ).map(x => x.adopter), [rows, view.selected, view.sort, deferredQ]);
    const desktopRows = useMemo(() => visible.map((adopter, i) => (
                                    <div
                                        key={`adopter-${adopter.id}-${i}`}
                                        data-testid="my-adopters-row"
                                        // v2.19.13: pending-duplicate rows get an amber left-border
                                        // so the actionable row jumps out without sacrificing
                                        // any name-cell space. Matches the severity-tint pattern
                                        // OrgActivityFeed (v2.18.14) and /admin/audit (v2.19.5)
                                        // already use across the app.
                                        // The row is NOT a link (fix round 2, item 19): its one link is the name, stretched
                                        // over the row (ROW_LINK), and the pills, the form line and the rating hint sit
                                        // beside it (ROW_CONTROL) — never an <a>/<button> inside an <a>.
                                        className={`relative grid grid-cols-12 gap-2 px-4 py-3 hover:bg-stone-50 transition-colors group items-center ${waitingDups(adopter).length ? 'border-l-4 border-amber-400' : ''}`}
                                    >
                                        {/* Name + Thumbnail */}
                                        <div className="col-span-4 flex items-center gap-3 min-w-0">
                                            <div className="w-9 h-9 rounded-full bg-stone-100 flex-shrink-0 overflow-hidden ring-2 ring-white shadow-sm">
                                                {adopter.thumbnail ? (
                                                    <img src={adopter.thumbnail} alt={`${adopterDisplayName(adopter, t('adopter.nameless'))} profile photo`} className="w-full h-full object-cover" />
                                                ) : (
                                                    <div className="w-full h-full flex items-center justify-center text-stone-500">
                                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                                                    </div>
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <Link href={`/adopter/${adopter.id}?ref=my-adopters`} prefetch={false} data-testid="my-adopters-name" className={`min-w-0 truncate ${ROW_LINK}`}>
                                                        <AdopterName adopter={adopter} className="font-semibold text-stone-900 group-hover:text-teal-700 transition-colors truncate text-sm" title />
                                                    </Link>
                                                    {/* One decision, one pill: when the person's form is waiting
                                                        on "¿es la misma persona?", that is the pair the duplicate
                                                        pill would point at — and the form path also files the
                                                        request in the right history. */}
                                                    {!!waitingDups(adopter).length && <PendingDupPill adopterId={adopter.id} pairs={waitingDups(adopter)} t={t} />}
                                                </div>
                                                <div className="text-xs text-stone-500 truncate">{contactBlobForDisplay(adopter.contactInfo, t('adopter.ce_type_alias')) || t('dashboard.no_contact')}</div>
                                                {/* Inline addedBy was moved to its own column in v2.19.6 —
                                                    keeps the Name cell focused on identity, lets the
                                                    Creado-por col carry the resolved name + org chip. */}
                                            </div>
                                        </div>

                                        {/* Calificación — avgRating from activity history (legacy `status` is deprecated).
                                            Flag badges stack underneath the rating badge in v2.19.6 so the
                                            severity signal and rating live together (a 5-star adopter with a
                                            period alert now reads in one glance instead of jumping to a
                                            separate column). Min-height pins both states to row height. */}
                                        {/* With a housemate chip (a link with a 44px touch area around its 22px pill), 12px under
                                            the rating keeps that area off the rating's own hint (review fix 6). */}
                                        <div className={`col-span-2 flex flex-col items-center ${hasHousemateChip(adopter.housemateAlert) ? 'gap-3' : 'gap-1'} min-h-[2rem] min-w-0`}>
                                            {adopter.avgRating !== null ? (
                                                <span className={ROW_CONTROL}><RatingExplainer rating={adopter.avgRating}>
                                                    <RatingBadge rating={adopter.avgRating} />
                                                </RatingExplainer></span>
                                            ) : (
                                                <RatingBadge rating={null} />
                                            )}
                                            <MyAdoptersFlagBadges flags={adopter.flags} housemateAlert={adopter.housemateAlert} adopterId={adopter.id} personName={adopterDisplayName(adopter, t('adopter.nameless'))} t={t} />
                                        </div>

                                        {/* Actividad — stacked stats with labels (v38). Each line has its own word
                                            so the column reads naturally instead of relying on emoji recall. */}
                                        <div className="col-span-2 text-xs text-stone-600 space-y-0.5">
                                            <div>👁 {adopter.profileViews} {adopter.profileViews === 1 ? (t('stats.view_one') || 'vista') : (t('stats.views') || 'vistas')}</div>
                                            <div>📋 {adopter.requestCount} {adopter.requestCount === 1 ? (t('stats.request_one') || 'pedido') : (t('stats.requests') || 'pedidos')}</div>
                                            <div>🏠 {adopter.adoptionCount} {adopter.adoptionCount === 1 ? (t('stats.adoption_one') || 'adopción') : (t('stats.adoptions') || 'adopciones')}</div>
                                            {(adopter.formCount ?? 0) > 0 && (
                                                <div className="text-teal-600 font-medium">
                                                    📄 {adopter.formCount} {(adopter.formCount ?? 0) === 1 ? (t('dashboard.form_count_one') || 'formulario') : (t('dashboard.form_count') || 'formularios')}
                                                </div>
                                            )}
                                            {(adopter.signedContractCount ?? 0) > 0 && (
                                                <div className="text-amber-700 font-medium">
                                                    ✍️ {adopter.signedContractCount} {(adopter.signedContractCount ?? 0) === 1 ? (t('dashboard.signed_contract_count_one') || 'contrato firmado') : (t('dashboard.signed_contract_count') || 'contratos firmados')}
                                                </div>
                                            )}
                                        </div>

                                        {/* Procedencia — v2.19.13. Two-event provenance cell:
                                            "Creado por X · Org · 📝 Pill · hace 3 meses" on top,
                                            "Editado por Y · Org · hace 2 días" below if ever edited.
                                            Replaces three separate columns (Origen, Creado-por,
                                            Dates). Self vs teammate chip color differs so a feed
                                            dominated by self-rows doesn't wall of teal: stone for
                                            "your org", teal for "teammate's org". */}
                                        <div className="col-span-4 text-xs text-stone-600 min-w-0 space-y-0.5">
                                            {adopter.latestForm && <FormLine form={adopter.latestForm} onOpen={openForm} t={t} />}
                                            <ProvenanceLine
                                                kind="created"
                                                name={adopter.creatorName}
                                                org={adopter.creatorOrgName}
                                                isSelf={!!adopter.creatorIsSelf}
                                                sourceKind={adopter.source}
                                                date={adopter.createdAt}
                                                t={t}
                                            />
                                            {adopter.lastEditedAt && adopter.lastEditorName
                                                && (adopter.lastEditedAt - timeAgoSeconds(adopter.createdAt)) > 60 && (
                                                <ProvenanceLine
                                                    kind="edited"
                                                    name={adopter.lastEditorName}
                                                    org={adopter.lastEditorOrgName ?? null}
                                                    isSelf={!!adopter.lastEditorIsSelf}
                                                    date={adopter.lastEditedAt}
                                                    t={t}
                                                />
                                            )}
                                        </div>
                                    </div>
                                )), [visible, openForm, t]);
    const mobileRows = useMemo(() => visible.map((adopter, i) => (
                                <div
                                    key={`adopter-${adopter.id}-${i}`}
                                    data-testid="my-adopters-row"
                                    // v2.19.13: amber left-border for pending-dup cards,
                                    // mirrors the desktop row treatment. Not a link: see the desktop row (item 19).
                                    className={`relative block bg-white rounded-xl p-4 shadow-sm border border-stone-200 hover:border-teal-300 hover:shadow-md transition-all ${waitingDups(adopter).length ? 'border-l-4 border-l-amber-400' : ''}`}
                                >
                                    {/* Top Row: Avatar + Name + Rating */}
                                    <div className="flex items-center gap-3 mb-3">
                                        <div className="w-12 h-12 rounded-full bg-stone-100 flex-shrink-0 overflow-hidden ring-2 ring-white shadow-sm">
                                            {adopter.thumbnail ? (
                                                <img src={adopter.thumbnail} alt={`${adopterDisplayName(adopter, t('adopter.nameless'))} profile photo`} className="w-full h-full object-cover" />
                                            ) : (
                                                <div className="w-full h-full flex items-center justify-center text-stone-500">
                                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                                <Link href={`/adopter/${adopter.id}?ref=my-adopters`} prefetch={false} data-testid="my-adopters-name" className={`min-w-0 truncate ${ROW_LINK}`}>
                                                    <AdopterName adopter={adopter} className="font-semibold text-stone-900 truncate" title />
                                                </Link>

                                            </div>
                                            <div className="text-xs text-stone-500 truncate">{contactBlobForDisplay(adopter.contactInfo, t('adopter.ce_type_alias')) || t('dashboard.no_contact')}</div>
                                            {/* v2.19.13: inline addedBy + bottom dates row from
                                                the mobile card are folded into the provenance lines
                                                at the bottom of the card. SourcePill no longer
                                                inline next to the name — it renders inside the
                                                "Creado por" provenance line where it belongs. */}
                                        </div>
                                        {adopter.avgRating !== null ? (
                                            <span className={ROW_CONTROL}><RatingExplainer rating={adopter.avgRating}>
                                                <RatingBadge rating={adopter.avgRating} />
                                            </RatingExplainer></span>
                                        ) : (
                                            <RatingBadge rating={null} />
                                        )}
                                    </div>

                                    {/* Stats Row */}
                                    {/* With a housemate chip, 12px between wrapped lines keeps its 44px touch area off the stats (review fix 6). */}
                                    <div className={`flex flex-wrap items-center gap-x-3 ${hasHousemateChip(adopter.housemateAlert) ? 'gap-y-3' : 'gap-y-1'} text-xs text-stone-500`}>
                                        <span>👁 {adopter.profileViews} {adopter.profileViews === 1 ? t('stats.view_one') : t('stats.views')}</span>
                                        <span>📋 {adopter.requestCount} {adopter.requestCount === 1 ? t('stats.request_one') : t('stats.requests')}</span>
                                        <span>🏠 {adopter.adoptionCount} {adopter.adoptionCount === 1 ? t('stats.adoption_one') : t('stats.adoptions')}</span>
                                        {(adopter.formCount ?? 0) > 0 && (
                                            <span className="text-teal-600 font-medium">
                                                📄 {adopter.formCount} {(adopter.formCount ?? 0) === 1 ? (t('dashboard.form_count_one') || 'form') : (t('dashboard.form_count') || 'forms')}
                                            </span>
                                        )}
                                        {(adopter.signedContractCount ?? 0) > 0 && (
                                            <span className="text-amber-700 font-medium">
                                                ✍️ {adopter.signedContractCount} {(adopter.signedContractCount ?? 0) === 1 ? (t('dashboard.signed_contract_count_one') || 'contract') : (t('dashboard.signed_contract_count') || 'contracts')}
                                            </span>
                                        )}
                                        {/* Flags on mobile */}
                                        <div className="flex gap-1 ml-auto max-w-full min-w-0">
                                            <MyAdoptersFlagBadges flags={adopter.flags} housemateAlert={adopter.housemateAlert} adopterId={adopter.id} personName={adopterDisplayName(adopter, t('adopter.nameless'))} t={t} />
                                        </div>
                                    </div>

                                    {/* Provenance lines — same component as desktop. */}
                                    <div className="mt-2 pt-2 border-t border-stone-100 text-xs text-stone-600 space-y-0.5">
                                        {adopter.latestForm && <FormLine form={adopter.latestForm} onOpen={openForm} t={t} />}
                                        <ProvenanceLine
                                            kind="created"
                                            name={adopter.creatorName}
                                            org={adopter.creatorOrgName}
                                            isSelf={!!adopter.creatorIsSelf}
                                            sourceKind={adopter.source}
                                            date={adopter.createdAt}
                                            t={t}
                                        />
                                        {adopter.lastEditedAt && adopter.lastEditorName
                                            && (adopter.lastEditedAt - timeAgoSeconds(adopter.createdAt)) > 60 && (
                                            <ProvenanceLine
                                                kind="edited"
                                                name={adopter.lastEditorName}
                                                org={adopter.lastEditorOrgName ?? null}
                                                isSelf={!!adopter.lastEditorIsSelf}
                                                date={adopter.lastEditedAt}
                                                t={t}
                                            />
                                        )}
                                    </div>
                                    {/* The profile's own bar (spec 2026-11-05): the same component and copy,
                                        a ≥44px «Revisar» instead of a 23px pill on a phone. */}
                                    {!!waitingDups(adopter).length && (
                                        <div className={`mt-3 ${ROW_CONTROL}`}>
                                            {/* Positioned (ROW_CONTROL) so it paints above the name link stretched over the card. */}
                                            <PendingDupBar adopterId={adopter.id} pairs={waitingDups(adopter)} testId="row-pending-dup-bar" stacked />
                                        </div>
                                    )}
                                </div>
                            )), [visible, openForm, t]);

    const onlyFilter = view.selected.size === 1 && !view.q.trim() ? [...view.selected][0] : null;
    // A computer sorts with the column headers: one tap sorts (`first`), a second reverses (`second`).
    // `firstDir`: which way `first` runs — A–Z and «peor primero» go up, «más nuevos» goes down.
    type Dir = 'ascending' | 'descending';
    const dirOf = (first: SortKey, second: SortKey, firstDir: Dir): Dir | 'none' =>
        view.sort === first ? firstDir : view.sort === second ? (firstDir === 'ascending' ? 'descending' : 'ascending') : 'none';
    const sortHeader = (label: string, first: SortKey, second: SortKey, firstDir: Dir) => {
        const dir = dirOf(first, second, firstDir);
        const Arrow = dir === 'ascending' ? ArrowUp : dir === 'descending' ? ArrowDown : ArrowUpDown;
        const current = view.sort === first ? first : view.sort === second ? second : null;
        return (
            <button type="button" onClick={() => setView({ ...view, sort: view.sort === first ? second : first })}
                data-testid={`sort-${first}`} data-sort={dir}
                aria-label={current ? `${label}: ${t(`myAdopters.sort_${current}`)}` : `${label}: ${t('myAdopters.sort_label')}`}
                className={`inline-flex items-center gap-1 min-h-[32px] uppercase tracking-wide ${dir !== 'none' ? 'text-teal-700' : 'hover:text-stone-700'}`}>
                {label}<Arrow className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />
            </button>
        );
    };

    return (
        <div className="min-h-screen bg-stone-50 py-8 px-4">
            <div className="max-w-6xl mx-auto">
                {/* Header — wraps on narrow screens once the import link shows. */}
                <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                    <div className="flex items-center gap-3">
                        <Link
                            href="/"
                            className="p-2 text-stone-500 hover:text-stone-600 hover:bg-stone-100 rounded-lg transition-colors"
                            title={t('common.back') || 'Back'}
                        >
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                        </Link>
                        <h1 className="text-2xl font-semibold text-stone-900">{t('dashboard.my_adopters')}</h1>
                        {loading
                            ? <span aria-hidden="true" className="h-5 w-8 rounded-full bg-stone-100 animate-pulse motion-reduce:animate-none" />
                            : <span className="text-sm text-stone-500 bg-stone-100 px-2 py-0.5 rounded-full">{adopters.length}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                        {sheetImportEnabled && (
                            <Link
                                href="/import/sheet"
                                className="px-4 py-2 bg-stone-100 text-stone-700 font-semibold rounded-lg hover:bg-stone-200 transition-colors text-sm"
                            >
                                {t('dashboard.import_sheet') || 'Importar planilla'}
                            </Link>
                        )}
                        <Link
                            href="/adopter/create"
                            className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg hover:bg-teal-600 transition-colors shadow-sm text-sm"
                        >
                            {t('dashboard.add_new_adopter')}
                        </Link>
                    </div>
                </div>

                {/* Pending-dedup pairs (replaces the old "Unlinked Forms" section
                    that existed before Phase 1 auto-created adopters at submit time).
                    The section carries its own #pendientes anchor (the per-row
                    "🔍 Posible duplicado" pill and the notifications link there). */}
                <PendingDedup />
                <Suspense fallback={null}><RequestLinkWatcher /></Suspense>

                {!loading && adopters.length > 0 && (
                    <AdopterListToolbar boxRef={toolbarRef} view={view} onView={setView} pins={pins} counts={counts}
                        total={adopters.length} shown={visible.length} onOpenPanel={() => setFiltersOpen(true)} t={t} />
                )}
                {filtersOpen && (
                    <AdopterFiltersPanel view={view} onView={setView} pins={pins} onPin={togglePin} counts={counts}
                        shown={visible.length} onClose={() => setFiltersOpen(false)} t={t} />
                )}

                {/* While the list loads: its skeleton, under the real header and the
                    duplicates section (which loads alongside instead of after). */}
                {loading ? (
                    <AdopterListSkeleton />
                ) : adopters.length === 0 ? (
                    <div className="bg-white rounded-2xl p-12 text-center border border-stone-200 shadow-sm">
                        <div className="w-14 h-14 bg-stone-100 rounded-full flex items-center justify-center mx-auto mb-4 text-stone-500">
                            <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
                        </div>
                        <h3 className="text-lg font-semibold text-stone-900 mb-2">{t('dashboard.no_adopters_title')}</h3>
                        <p className="text-stone-500 mb-6 text-sm">{t('dashboard.no_adopters_desc')}</p>
                    </div>
                ) : visible.length === 0 ? (
                    <div className="bg-white rounded-2xl p-12 text-center border border-stone-200 shadow-sm">
                        <div className="w-14 h-14 bg-stone-100 rounded-full flex items-center justify-center mx-auto mb-4 text-stone-500">
                            <FileText className="w-7 h-7" strokeWidth={1.5} aria-hidden="true" />
                        </div>
                        <p className="text-stone-600 mb-6 text-sm">{onlyFilter === 'src:post'
                            ? (t('myAdopters.posts_empty') || 'Todavía no hay perfiles desde un post.')
                            : onlyFilter === 'src:form'
                                ? (t('myAdopters.forms_empty') || 'Nadie completó tu formulario todavía.')
                                : t('myAdopters.no_match')}</p>
                        <button type="button" data-testid="adopter-list-empty-clear" onClick={() => setView({ ...view, selected: new Set(), q: '' })} className="px-4 py-2 rounded-xl text-sm font-bold bg-stone-100 text-stone-700 hover:bg-stone-200 min-h-[44px]">
                            {t('myAdopters.filters_clear')}
                        </button>
                    </div>
                ) : (
                    <>
                        {/* Desktop Table - Hidden on mobile */}
                        <div className="hidden md:block bg-white rounded-2xl overflow-hidden shadow-sm border border-stone-200">
                            {/* Table Header. v2.19.13: Origin / Created-by /
                                Dates collapsed into one "Provenance" column that
                                renders the two lifecycle events (creation + last
                                edit) as sentence rows with the source pill inline
                                and relative timestamps. Name widens 3→4 cols to
                                fit the breathing room the previous layout owed it.
                                Rating cell keeps the v2.19.6 flag-badge stack. */}
                            <div className="grid grid-cols-12 gap-2 px-4 py-2 bg-stone-50 border-b border-stone-200 text-xs font-semibold text-stone-500 uppercase tracking-wide">
                                <div className="col-span-4">{sortHeader(t('dashboard.table_adopter_name'), 'name', 'name_desc', 'ascending')}</div>
                                <div className="col-span-2 flex justify-center">{sortHeader(t('dashboard.table_rating') || 'Calificación', 'worst', 'best', 'ascending')}</div>
                                <div className="col-span-2 flex items-center">{t('dashboard.table_activity') || 'Actividad'}</div>
                                {/* Procedencia carries the dates: newest first (the default), then oldest. */}
                                <div className="col-span-4">{sortHeader(t('dashboard.table_provenance') || 'Procedencia', 'new', 'old', 'descending')}</div>
                            </div>

                            {/* Table Rows */}
                            <div className="divide-y divide-stone-100">
                                {desktopRows}
                            </div>
                        </div>

                        {/* Mobile Cards - Hidden on desktop */}
                        <div className="md:hidden space-y-3">
                            {mobileRows}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
