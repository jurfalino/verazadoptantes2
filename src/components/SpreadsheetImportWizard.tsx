'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import MatchCompare from '@/components/MatchCompare';
import { OpenProfileLink } from '@/components/OpenProfileLink';
import { parseSpreadsheetFile, type ParsedSheet } from '@/lib/spreadsheetParse';
import { mapImportColumns, interpretRows, aiCleanRowContacts, matchImportRow, startImportRun, finishImportRun, importAdoptersBatch, getMyImportRuns, getMyImportRunItems, matchFingerprints, findIdenticalRowsOtherMatches, type DuplicateMatch, type JudgedMatch, type ImportBatchRow, type ImportBatchResult, type EnrichedImportRun } from '@/app/actions';
import { defaultImportAction } from '@/domain/importMerge';
import type { IdenticalRowIdentifiers } from '@/app/actions/importOtherMatches';
import { computeContentFingerprint } from '@/domain/contentFingerprint';
import { groupSamePerson, groupName, unionValues, phoneDigitsKey, documentIdKey, type GroupReason } from '@/domain/importGrouping';
import { useDateFormat } from '@/context/TimezoneContext';
import { buildImportBody } from '@/lib/importRow';
import { inferDateOrder } from '@/domain/importRow';
import { deserializeContactEntries } from '@/lib/contactEntries';
import { normalizeSpecies, normalizeImportDate, normalizeRating, normalizeRecordType, normalizeNeutered, recognizedRecordType } from '@/domain/importRow';
import { userFacingMessage } from '@/lib/errorMessage';
import { resolveErrorId, reportClientError } from '@/lib/clientErrorReporter';
import { zarazTrack } from '@/lib/zaraz';
import { importRunState } from '@/domain/importRunState';
import {
    TARGET_IMPORT_FIELDS, COMBINED_CONTACT, IGNORE,
    applyColumnMap, emptyMappedRow, guessColumnMap,
    type ColumnMap, type MappedRow,
} from '@/domain/importFields';

// Group an import row's POST-SPLIT contact entries (combined_contact cells are split
// inside buildImportBody) so duplicate detection sees the same contacts that will be
// saved — not the pre-split eff.* arrays (which omit combined_contact values).
function splitGroupedContacts(eff: MappedRow): { phones: string[]; emails: string[]; socials: string[]; ids: string[]; addresses: string[] } {
    const g = { phones: [] as string[], emails: [] as string[], socials: [] as string[], ids: [] as string[], addresses: [] as string[] };
    const built = buildImportBody(eff);
    for (const e of deserializeContactEntries(built.body?.contactEntries ?? '[]')) {
        const v = e.value?.trim(); if (!v) continue;
        if (e.type === 'phone') g.phones.push(v);
        else if (e.type === 'email') g.emails.push(v);
        else if (e.type === 'social') g.socials.push(v);
        else if (e.type === 'id') g.ids.push(v);
        else if (e.type === 'address') g.addresses.push(v);
    }
    return g;
}

/** Which rows are the same person (domain/importGrouping). Rows the reviewer
 *  split apart ("Separar" — every row of that group is remembered) are never
 *  grouped again. Computed once over the whole file: Revisar shows these groups
 *  and the import folds exactly these, so what is shown is what is written. */
function personGroups(rows: Array<{ index: number; eff: MappedRow }>, split: Set<number>): Array<{ indices: number[]; reason: GroupReason | null }> {
    const groups = groupSamePerson(rows.filter(r => !split.has(r.index)).map(r => ({ index: r.index, name: r.eff.name, ...splitGroupedContacts(r.eff) })));
    const singles = rows.filter(r => split.has(r.index)).map(r => ({ indices: [r.index], reason: null }));
    return [...groups, ...singles].sort((a, b) => a.indices[0] - b.indices[0]);
}

/** The group's one profile: the most complete name and every contact of its rows. */
function mergedGroupContacts(effs: MappedRow[]): Pick<MappedRow, 'name' | 'phones' | 'emails' | 'socials' | 'addresses' | 'dnis' | 'combinedContacts'> {
    return {
        name: groupName(effs.map(e => e.name)),
        phones: unionValues(effs.map(e => e.phones), phoneDigitsKey),
        emails: unionValues(effs.map(e => e.emails)),
        socials: unionValues(effs.map(e => e.socials)),
        addresses: unionValues(effs.map(e => e.addresses)),
        dnis: unionValues(effs.map(e => e.dnis), documentIdKey),
        combinedContacts: unionValues(effs.map(e => e.combinedContacts)),
    };
}

const GROUP_REASON_LABEL: Record<GroupReason, string> = { identical: 'mismos datos', email: 'mismo email', phone: 'mismo teléfono', document: 'mismo documento' };

// 'grouped' = an intra-batch twin whose activity was folded into another row's
// adopter (same person on multiple rows). It IS imported — just not as its own
// profile — so it must NOT count as skipped/failed or show under "no importadas".
type RowStatus = 'created' | 'updated' | 'skipped' | 'failed' | 'grouped';
interface RowResult { index: number; name: string; status: RowStatus; message?: string; id?: string }
/** One audited row from a previous run (drill-down on the upload screen). */
interface PrevRunItem {
    id: string; rowIndex: number | null; adopterId: string | null; adopterName: string | null;
    action: string | null; status: string | null; matchedAdopterId: string | null; message: string | null;
    isPublic: number | null;
}
const PREV_ACTION_LABEL: Record<string, string> = { create: 'Crear', upsert: 'Actualizar', skip: 'Omitir' };
// Inline CSS-var styles (not classNames) — 'created' has no theme-remapped
// Tailwind emerald equivalent (see globals.css --status-emerald-*), and the
// other three are kept as vars too for a single consistent lookup shape.
const PREV_STATUS_STYLE: Record<string, React.CSSProperties> = {
    created: { backgroundColor: 'var(--status-emerald-bg)', color: 'var(--status-emerald-text)' },
    updated: { backgroundColor: 'var(--status-sky-bg)', color: 'var(--status-sky-text)' },
    skipped: { backgroundColor: 'var(--status-warning-bg)', color: 'var(--status-warning-text)' },
    failed: { backgroundColor: 'var(--status-error-bg)', color: 'var(--status-error-text)' },
};
/** Per-row choice on the duplicate-aware import: create a new record, update the
 *  matched existing one (upsert), skip, or (weak matches only) 'review' — an
 *  unresolved default that blocks import until the user picks a real action, so
 *  nothing weak is ever silently created. */
type RowAction = 'create' | 'upsert' | 'skip' | 'review';

/** Snapshot persisted to localStorage so a refresh mid-import can resume. */
interface ResumeSnapshot {
    runId: string; fileName: string; total: number;
    rows: ImportBatchRow[]; names: Record<number, string>;
}
const RESUME_KEY = 'buenadoptante-import-resume-v1';

/** Which long step a tab is in the middle of, so a reload can say what stopped.
 *  The whole import runs from this tab: once it is reloaded or closed, nothing
 *  carries on in the background (at most one batch already sent finishes). The
 *  tab refreshes `at` while it works, so another open tab can tell "still going
 *  over there" apart from "stopped". */
type ActivityPhase = 'interpret' | 'detect' | 'build' | 'send';
interface ActivityMarker { phase: ActivityPhase; fileName: string; total: number; at: number; runId?: string }
const ACTIVITY_KEY = 'buenadoptante-import-activity-v1';
const ACTIVITY_HEARTBEAT_MS = 5000;
const ACTIVITY_PHASE_LABEL: Record<ActivityPhase, string> = {
    interpret: 'interpretando con IA', detect: 'analizando duplicados',
    build: 'preparando la importación', send: 'importando',
};
function readActivity(): ActivityMarker | null {
    try {
        const raw = localStorage.getItem(ACTIVITY_KEY);
        if (!raw) return null;
        const m = JSON.parse(raw) as ActivityMarker;
        return m?.phase && typeof m.at === 'number' ? m : null;
    } catch { return null; } // SSR-safe / blocked storage: no notice, nothing else breaks
}
function writeActivity(m: ActivityMarker | null) {
    try { if (m) localStorage.setItem(ACTIVITY_KEY, JSON.stringify(m)); else localStorage.removeItem(ACTIVITY_KEY); }
    catch { /* blocked storage: the reload notice just won't appear */ }
}

// The column-mapping select's options, labelled in the app language
// (import.sheet_field.*). TARGET_IMPORT_FIELDS' English labels feed the AI prompt.
const FIELD_KEYS = [...TARGET_IMPORT_FIELDS.map(f => f.key), COMBINED_CONTACT, IGNORE];
const CONFIDENCE_DOT: Record<string, string> = { high: 'bg-emerald-500', medium: 'bg-amber-400', low: 'bg-stone-300' };
const RECORD_TYPES = ['adoption', 'foster', 'observation', 'adoption_request', 'follow_up', 'returned_pet'];
const RECORD_TYPE_LABELS: Record<string, string> = {
    adoption: 'Adopción', foster: 'Tránsito', observation: 'Observación',
    adoption_request: 'Solicitud', follow_up: 'Seguimiento', returned_pet: 'Devolución',
};
// Species dropdown — value normalizes cleanly via normalizeSpecies; empty = sin especie.
const SPECIES_OPTIONS: Array<{ v: string; l: string }> = [
    { v: '', l: '— Especie —' }, { v: 'dog', l: 'Perro' }, { v: 'cat', l: 'Gato' },
    { v: 'bird', l: 'Ave' }, { v: 'other', l: 'Otro' },
];
const RATING_OPTIONS = ['', '1', '2', '3', '4', '5'];
// Map any interpreted species string onto one of the dropdown option values.
function speciesOptionValue(raw: string | undefined): string {
    const norm = normalizeSpecies(raw);
    if (!norm) return '';
    const canon = norm.toLowerCase();
    return SPECIES_OPTIONS.some(o => o.v === canon) ? canon : 'other';
}
// Map any raw (possibly messy) neutered string onto the 3-way —/Sí/No select
// value via normalizeNeutered (the same normalizer buildImportBody uses), so
// the dropdown reflects what will actually be saved rather than the raw text.
function neuteredOptionValue(raw: string | undefined): string {
    const n = normalizeNeutered(raw);
    return n === 1 ? 'si' : n === 0 ? 'no' : '';
}
// Format a normalized YYYY-MM-DD import date for display WITHOUT constructing a Date
// (new Date("2015-06-01") is UTC-midnight → shows a day early in UTC-negative zones).
const IMPORT_MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function formatImportDate(ymd: string | null): string {
    if (!ymd) return '';
    const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return ymd;
    return `${+m[3]} ${IMPORT_MONTHS_ES[+m[2] - 1]} ${m[1]}`; // e.g. "1 jun 2015"
}

// Shared progress ETA (interpret / dedup / import all share the done/total shape).
// Estimated ms remaining, extrapolating the observed rate over the rows left.
// `doneOffset` excludes rows already accounted before timing began (e.g. resumed
// skips) so the rate reflects only work done this run. Returns null until there's
// a usable sample (≥1 processed, time elapsed, work remaining).
function etaMsFrom(done: number, total: number, startMs: number | null, doneOffset = 0): number | null {
    if (!startMs) return null;
    const processed = done - doneOffset;
    const elapsed = Date.now() - startMs;
    const remaining = total - done;
    if (processed <= 0 || elapsed <= 0 || remaining <= 0) return null;
    return Math.round((elapsed / processed) * remaining);
}
function fmtEta(ms: number): string { const s = Math.ceil(ms / 1000); return s < 60 ? `~${s} s` : `~${Math.ceil(s / 60)} min`; }

type Step = 'upload' | 'confirm' | 'dedup' | 'import';
type Filter = 'all' | 'valid' | 'invalid' | 'warnings';

export default function SpreadsheetImportWizard() {
    const { t } = useLanguage();
    const { formatDateTimeFull } = useDateFormat();
    const [step, setStep] = useState<Step>('upload');
    const [fileName, setFileName] = useState('');
    const [parsed, setParsed] = useState<ParsedSheet | null>(null);
    const [map, setMap] = useState<ColumnMap | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // A file is being dragged over the upload box (highlights it).
    const [dragOver, setDragOver] = useState(false);
    // Interpretation: 'ai' = AI ingested the rows directly; 'mapping' = deterministic
    // column-mapping fallback. AI is the default.
    const [mode, setMode] = useState<'ai' | 'mapping'>('mapping');
    const [interpreted, setInterpreted] = useState<MappedRow[]>([]);
    const [interpretProgress, setInterpretProgress] = useState({ done: 0, total: 0 });
    // Confirmation-grid state.
    const [overrides, setOverrides] = useState<Record<number, Partial<MappedRow>>>({});
    const [deselected, setDeselected] = useState<Set<number>>(new Set());
    // Manual override for date interpretation (audit E16); null = use the inferred order.
    const [dateOrderOverride, setDateOrderOverride] = useState<'dmy' | 'mdy' | null>(null);
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState<Filter>('all');
    const [typeFilter, setTypeFilter] = useState<string>('all');     // recordType, or 'all'
    const [ratingFilter, setRatingFilter] = useState<string>('all'); // '1'..'5', 'none', or 'all'
    const [advancedOpen, setAdvancedOpen] = useState(false);
    // Which single grid cell is in edit mode (perf-critical: only ONE cell across
    // all rows ever renders a live control — everything else renders a static
    // display button — so an 800-row grid stays ~800 buttons, not thousands of
    // live inputs/selects).
    const [editingCell, setEditingCell] = useState<{ index: number; field: string } | null>(null);
    // Import state.
    const [progress, setProgress] = useState({ done: 0, total: 0 });
    const [results, setResults] = useState<RowResult[]>([]);
    // Intra-spreadsheet dedup summary: how many rows were folded into how many people.
    const [foldSummary, setFoldSummary] = useState<{ folded: number; people: number } | null>(null);
    // Rows the reviewer split apart ("Separar"): every row of that group.
    const [splitGroups, setSplitGroups] = useState<Set<number>>(new Set());
    const [importDone, setImportDone] = useState(false);
    // Cancel: a ref the send-loop checks between batches (state would be stale in
    // the running closure). Already-sent rows persist (idempotent), so a cancel
    // leaves a resumable run rather than half-broken data.
    const cancelRef = useRef(false);
    const [cancelling, setCancelling] = useState(false);
    const [cancelled, setCancelled] = useState(false);
    // ETA: timestamp + row count at the moment sending began, so we can extrapolate
    // the remaining time from the observed rate. A 1s ticker re-renders for a live
    // countdown (progress alone only updates once per batch).
    const importStartRef = useRef<number | null>(null);
    const importStartDoneRef = useRef(0);
    // Start timestamps for the interpret and dedup progress ETAs (import has its own above).
    const interpretStartRef = useRef<number | null>(null);
    const detectStartRef = useRef<number | null>(null);
    const [, setTick] = useState(0);
    useEffect(() => {
        if (step !== 'import' || importDone) return;
        const id = setInterval(() => setTick(t => t + 1), 1000);
        return () => clearInterval(id);
    }, [step, importDone]);
    // Duplicate-aware import: top existing match per row index (null = checked, no
    // match; absent = not checked yet), and the per-row create/upsert/skip choice.
    const [matches, setMatches] = useState<Record<number, RowMatch | null>>({});
    // Every OTHER profile a row also matches (Jon 2026-10-31: a row matching two
    // profiles showed only one, so «Actualizar» left the other a silent duplicate).
    const [otherMatches, setOtherMatches] = useState<Record<number, RowMatch[]>>({});
    const [rowAction, setRowAction] = useState<Record<number, RowAction>>({});
    // Rows the rescuer answered «No, es otra persona» ON THE ROW, with the profile it was about.
    // Only these save the answer on import (bulk «Crear todas como nuevas» and defaults answer nothing).
    const [answeredNo, setAnsweredNo] = useState<Record<number, string>>({});
    const answerRow = (index: number, a: RowAction) => {
        setRowAction(prev => ({ ...prev, [index]: a }));
        setAnsweredNo(prev => {
            const next = { ...prev };
            const about = matches[index]?.adopterId;
            if (a === 'create' && about) next[index] = about; else delete next[index];
            return next;
        });
    };
    // "Por qué" expansion on the Duplicados triage row: which row (by index) is
    // expanded. The comparison card loads the profile's details itself.
    const [expandedMatchRow, setExpandedMatchRow] = useState<number | null>(null);
    // Which row's "detalles / más campos" expand (Motivo + secondary animal/adoption
    // fields) is open — same one-row-at-a-time pattern as expandedMatchRow above.
    const [expandedFieldsRow, setExpandedFieldsRow] = useState<number | null>(null);
    // Focus mode (Duplicados step): collapse the grid to just the weak-match rows
    // that still need a decision. `focusWorklist` freezes the set of indices that
    // were unresolved when focus engaged, so resolving a row keeps it visible (its
    // ⚠ badge just clears) instead of dropping out from under the cursor mid-click.
    const [focusPending, setFocusPending] = useState(false);
    const [focusWorklist, setFocusWorklist] = useState<Set<number> | null>(null);
    const [detecting, setDetecting] = useState(false);
    const [detectProgress, setDetectProgress] = useState({ done: 0, total: 0 });
    const [detectionDone, setDetectionDone] = useState(false);
    const [detectionDegraded, setDetectionDegraded] = useState(false);
    // Rows whose duplicate lookup errored on every retry — they were NOT compared.
    // We fail closed: import is blocked while this is non-empty so an uncompared
    // row never slips in as a new record (a silent duplicate). "Volver a analizar"
    // clears it once the scan succeeds.
    const [detectFailedRows, setDetectFailedRows] = useState<Set<number>>(new Set());
    // Server failure message per row index (from the last import) — surfaced in the
    // grid so the user can fix the offending field and retry just the failed rows.
    const [failureByIndex, setFailureByIndex] = useState<Record<number, string>>({});
    // A resume snapshot found in localStorage (an import interrupted by a refresh).
    const [resumable, setResumable] = useState<ResumeSnapshot | null>(null);
    useEffect(() => {
        try {
            const raw = localStorage.getItem(RESUME_KEY);
            if (!raw) return;
            const snap = JSON.parse(raw) as ResumeSnapshot;
            if (snap?.runId && Array.isArray(snap.rows) && snap.rows.length > 0) setResumable(snap);
        } catch { /* ignore malformed/blocked storage */ }
    }, []);
    // What a reload or a closed tab interrupted (read once on mount), or — when the
    // marker is still being refreshed — a step running right now in another tab.
    const [stopped, setStopped] = useState<(ActivityMarker & { elsewhere: boolean }) | null>(null);
    useEffect(() => {
        const m = readActivity();
        if (m) setStopped({ ...m, elsewhere: Date.now() - m.at < ACTIVITY_HEARTBEAT_MS * 3 });
    }, []);
    const activityRef = useRef<ActivityMarker | null>(null);
    const beginActivity = (phase: ActivityPhase, file: string, total: number, runId?: string) => {
        const m: ActivityMarker = { phase, fileName: file, total, at: Date.now(), runId };
        activityRef.current = m; writeActivity(m); setStopped(null);
    };
    const endActivity = () => { activityRef.current = null; writeActivity(null); };
    const dismissStopped = () => { if (!stopped?.elsewhere) writeActivity(null); setStopped(null); };
    // Rows being prepared before the first batch goes out (AI contact cleanup can
    // take a while on a big sheet); null when not preparing.
    const [preparing, setPreparing] = useState<{ done: number; total: number } | null>(null);
    // The resume snapshot could not be stored (browser storage full or blocked):
    // a reload during this import cannot pick it up again, so say so up front.
    const [resumeUnsaved, setResumeUnsaved] = useState(false);
    // While a long step runs: keep the marker fresh, and ask before the page is
    // reloaded or closed — doing so stops the step (nothing runs server-side).
    const working = busy || detecting || preparing != null || (step === 'import' && !importDone);
    useEffect(() => {
        if (!working) return;
        const beat = setInterval(() => {
            const m = activityRef.current;
            if (m) { m.at = Date.now(); writeActivity(m); }
        }, ACTIVITY_HEARTBEAT_MS);
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = ''; // required by Chrome/Safari to show the prompt
        };
        // This tab is going away, so the step stops here: age the marker at once so
        // the reloaded page says "se detuvo" instead of "running in another tab".
        const onPageHide = () => { const m = activityRef.current; if (m) writeActivity({ ...m, at: 0 }); };
        window.addEventListener('beforeunload', onBeforeUnload);
        window.addEventListener('pagehide', onPageHide);
        return () => {
            clearInterval(beat);
            window.removeEventListener('beforeunload', onBeforeUnload);
            window.removeEventListener('pagehide', onPageHide);
        };
    }, [working]);
    // The user's (and their org's) previous imports, shown on the upload screen.
    const [myRuns, setMyRuns] = useState<EnrichedImportRun[]>([]);
    useEffect(() => { getMyImportRuns().then(setMyRuns).catch(() => setMyRuns([])); }, []);
    // Drill-down: click a previous run to open its records.
    const [expandedRun, setExpandedRun] = useState<string | null>(null);
    const [runItems, setRunItems] = useState<Record<string, PrevRunItem[]>>({});
    const [loadingItems, setLoadingItems] = useState<string | null>(null);
    const toggleRun = async (runId: string) => {
        if (expandedRun === runId) { setExpandedRun(null); return; }
        setExpandedRun(runId);
        if (!runItems[runId]) {
            setLoadingItems(runId);
            try {
                const it = await getMyImportRunItems(runId);
                setRunItems(prev => ({ ...prev, [runId]: it as unknown as PrevRunItem[] }));
            } catch { setRunItems(prev => ({ ...prev, [runId]: [] })); }
            finally { setLoadingItems(null); }
        }
    };

    /** Only what the picker offers: CSV or Excel (.xlsx). Checked by name, since a
     *  dropped file's MIME type is often empty (Windows CSVs, some browsers). */
    const isSheetFile = (file: File) => /\.(csv|xlsx)$/i.test(file.name);

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setDragOver(false);
        if (busy) return;
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        if (!isSheetFile(file)) { setError('Ese archivo no es una planilla: soltá un CSV o un Excel (.xlsx).'); return; }
        void handleFile(file);
    };

    // On the upload step, a file dropped OUTSIDE the box must not make the
    // browser open it (that navigates away and loses the import).
    useEffect(() => {
        if (step !== 'upload') return;
        const stop = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
        window.addEventListener('dragover', stop);
        window.addEventListener('drop', stop);
        return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop); };
    }, [step]);

    const handleFile = async (file: File) => {
        setError(null); setBusy(true);
        try {
            const sheet = await parseSpreadsheetFile(file);
            if (sheet.headers.length === 0) { setError('El archivo está vacío o no tiene encabezados.'); setBusy(false); return; }
            setFileName(file.name); setParsed(sheet); setOverrides({}); setDeselected(new Set()); setSplitGroups(new Set());
            // Default: deterministic column-mapping, ready INSTANTLY. `guessColumnMap`
            // matches header names offline (no AI, no per-row wait) — the grid renders
            // immediately via applyColumnMap. The user tweaks any wrong field in the
            // mapping panel, or opts into AI interpretation for genuinely messy sheets
            // (runAiInterpretation). This flips the old default, which eagerly ran
            // ~N/20 sequential AI calls over every row before the grid could appear.
            setInterpreted([]); setInterpretProgress({ done: 0, total: 0 });
            setMap(guessColumnMap(sheet.headers)); setMode('mapping'); setAdvancedOpen(true);
            setStep('confirm');
        } catch (e) {
            // Logged with an id the rescuer can quote — this failure used to be invisible in the logs.
            const errorId = resolveErrorId(e, 'SpreadsheetImportWizard.handleFile');
            setError(`${userFacingMessage(e, 'No se pudo leer el archivo.')} (ID: ${errorId})`); setStep('upload');
        } finally { setBusy(false); }
    };

    // Opt-in AI interpretation for messy sheets: send each row to the model
    // (chunked, with progress) so it extracts structured fields the deterministic
    // column-map can't. Slow (one request per ~20 rows), so it's never eager.
    const interpretGenRef = useRef(0);
    const runAiInterpretation = async () => {
        if (!parsed) return;
        const gen = ++interpretGenRef.current;
        setError(null); setBusy(true); setMode('ai'); setInterpreted([]);
        beginActivity('interpret', fileName, parsed.rows.length);
        try {
            interpretStartRef.current = Date.now();
            setInterpretProgress({ done: 0, total: parsed.rows.length });
            const CHUNK = 20;
            const acc: MappedRow[] = [];
            for (let i = 0; i < parsed.rows.length; i += CHUNK) {
                if (gen !== interpretGenRef.current) return; // cancelled
                const chunk = parsed.rows.slice(i, i + CHUNK);
                try {
                    acc.push(...await interpretRows(parsed.headers, chunk, 'es'));
                } catch (chunkErr) {
                    // First chunk failed → AI unavailable → bail back to mapping.
                    // A later chunk failing keeps what we have and pads this chunk
                    // with empty rows (visible as errors) rather than discarding.
                    if (acc.length === 0) throw chunkErr;
                    acc.push(...chunk.map(() => emptyMappedRow()));
                }
                if (gen !== interpretGenRef.current) return;
                setInterpreted([...acc]);
                setInterpretProgress({ done: Math.min(i + CHUNK, parsed.rows.length), total: parsed.rows.length });
            }
        } catch (e) {
            if (gen !== interpretGenRef.current) return;
            // AI unavailable — stay on the deterministic column-map (already set).
            const errorId = resolveErrorId(e, 'SpreadsheetImportWizard.runAiInterpretation');
            setMode('mapping'); setError(`No se pudo interpretar con IA. Usá el mapeo de columnas. (ID: ${errorId})`);
        } finally {
            if (gen === interpretGenRef.current) { setBusy(false); endActivity(); }
        }
    };
    // Stop the AI pass and go back to the column mapping (the sheet stays loaded).
    const cancelInterpretation = () => {
        interpretGenRef.current++;
        setBusy(false); setMode('mapping'); setInterpreted([]); setInterpretProgress({ done: 0, total: 0 });
        endActivity();
    };

    // Manual escape hatch: switch to deterministic column-mapping (e.g. if the AI
    // misinterpreted the sheet). Fetches a proposed mapping if we don't have one.
    const switchToMapping = async () => {
        if (!parsed) return;
        setMode('mapping'); setAdvancedOpen(true); setOverrides({});
        if (!map) {
            setBusy(true);
            try { setMap(await mapImportColumns(parsed.headers, parsed.rows.slice(0, 5), 'es')); }
            finally { setBusy(false); }
        }
    };

    const setAssignment = (column: string, field: string) => {
        if (!map) return;
        setMap({ ...map, columns: map.columns.map(c => c.column === column ? { ...c, field, confidence: 'high' as const } : c) });
    };
    const setOverride = (i: number, patch: Partial<MappedRow>) => {
        setOverrides(o => ({ ...o, [i]: { ...o[i], ...patch } }));
        // Editing a failed row clears its error — it'll be re-evaluated on retry.
        setFailureByIndex(f => { if (!(i in f)) return f; const n = { ...f }; delete n[i]; return n; });
    };
    // Retry the rows the server failed to create (capacity/network — re-sendable).
    // Re-sends JUST those rows with a fresh progress bar + cancel; the server skips
    // any that did get created (idempotent deterministic ids), so this only creates
    // what's missing. Works whether the import was fresh or resumed — it reads the
    // batch rows from the retained snapshot, never the (maybe-absent) parsed grid.
    const retryFailed = async () => {
        const failedIdx = new Set(results.filter(r => r.status === 'failed').map(r => r.index));
        if (!failedIdx.size || !resumable) return;
        const rows = resumable.rows.filter(r => failedIdx.has(r.index));
        if (!rows.length) return;
        cancelRef.current = false; setCancelled(false); setCancelling(false);
        beginActivity('send', resumable.fileName, resumable.total, resumable.runId);
        // Keep the full run in view: pass every current result as prior so the results
        // list/final counts don't collapse to just the retried rows. Progress/cancel below
        // track only this retry batch (see sendBatches).
        try { await sendBatches(resumable.runId, rows, [], resumable.names, results); }
        catch (e) {
            const errorId = resolveErrorId(e, 'SpreadsheetImportWizard.retryFailed');
            setError(`${userFacingMessage(e, 'La importación se interrumpió.')} (ID: ${errorId})`);
            setImportDone(true); setCancelling(false); endActivity();
        }
    };
    // The original spreadsheet row (header: value · …) for a given record index —
    // shown on the results so a created/failed row is traceable to its source.
    const sourceRowText = (index: number): string => {
        const row = parsed?.rows[index];
        if (!parsed || !row) return '';
        return parsed.headers.map((h, i) => { const v = (row[i] ?? '').toString().trim(); return v ? `${h}: ${v}` : ''; }).filter(Boolean).join(' · ');
    };
    // Select/deselect one or more rows at once. A single-element call is the old
    // per-row toggle; a multi-element call is the grouped review's one-checkbox-
    // per-person toggle (all its activity rows follow together).
    const setGroupSelected = (idxs: number[], selected: boolean) => setDeselected(s => { const n = new Set(s); for (const i of idxs) { if (selected) n.delete(i); else n.add(i); } return n; });
    // Bulk-set a rating on every row (empty = clear the override, back to the
    // system/AI-determined value).
    const setRatingAll = (rating: string) => {
        if (!parsed) return;
        setOverrides(o => {
            const n = { ...o };
            // Clearing deletes the override: `undefined` would still win over the sheet's value.
            parsed.rows.forEach((_, i) => { const { rating: _r, ...rest } = n[i] ?? {}; n[i] = rating ? { ...rest, rating } : rest; });
            return n;
        });
    };
    // Bulk-set the record type on every row (empty = clear the override, back to
    // the sheet's value).
    const setRecordTypeAll = (recordType: string) => {
        if (!parsed) return;
        setOverrides(o => {
            const n = { ...o };
            parsed.rows.forEach((_, i) => { const { recordType: _t, ...rest } = n[i] ?? {}; n[i] = recordType ? { ...rest, recordType } : rest; });
            return n;
        });
    };
    // Bulk-set visibility (público/protegido) on every row.
    const setVisibilityAll = (isPublic: boolean) => {
        if (!parsed) return;
        setOverrides(o => {
            const n = { ...o };
            parsed.rows.forEach((_, i) => { n[i] = { ...n[i], isPublic }; });
            return n;
        });
    };

    // Derive the effective rows (AI interpretation OR column mapping, + per-row
    // edits). Kept separate from `built` so date-order inference (which reads the
    // raw date cells) doesn't create a cycle with the order-dependent build.
    const effs = useMemo(() => {
        if (!parsed) return [] as Array<{ index: number; eff: MappedRow }>;
        const EMPTY: MappedRow = { name: '', phones: [], emails: [], socials: [], addresses: [], dnis: [], combinedContacts: [] };
        return parsed.rows.map((row, i) => {
            const base: MappedRow = mode === 'ai'
                ? (interpreted[i] ?? EMPTY)
                : (map ? applyColumnMap(map, parsed.headers, row) : EMPTY);
            return { index: i, eff: { ...base, ...(overrides[i] || {}) } as MappedRow };
        });
    }, [parsed, mode, interpreted, map, overrides]);

    // Date-order (audit E16): infer day-first vs month-first from the sheet's own
    // unambiguous dates; the user can override for the ambiguous case.
    const inferredDateOrder = useMemo(() => inferDateOrder(effs.map(e => e.eff.date)), [effs]);
    const effectiveDateOrder: 'dmy' | 'mdy' = dateOrderOverride ?? (inferredDateOrder === 'ambiguous' ? 'dmy' : inferredDateOrder);
    const hasSlashDates = useMemo(
        () => effs.some(e => e.eff.date && /\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/.test(String(e.eff.date))),
        [effs],
    );

    const records = useMemo(() => effs.map(({ index, eff }) => ({
        index, eff, built: buildImportBody(eff, undefined, effectiveDateOrder), selected: !deselected.has(index),
    })), [effs, effectiveDateOrder, deselected]);

    const filtered = useMemo(() => records.filter(r => {
        if (filter === 'valid' && r.built.errors.length) return false;
        if (filter === 'invalid' && !r.built.errors.length) return false;
        if (filter === 'warnings' && !r.built.warnings.length) return false;
        if (typeFilter !== 'all' && normalizeRecordType(r.eff.recordType) !== typeFilter) return false;
        if (ratingFilter !== 'all') {
            const nr = normalizeRating(r.eff.rating);
            if (ratingFilter === 'none' ? nr !== null : String(nr) !== ratingFilter) return false;
        }
        if (search.trim()) {
            // Type-ahead across ALL fields (name, every contact type, animal, motivo…).
            const e = r.eff;
            const hay = [
                e.name, e.animalName, e.species, e.details, e.onBehalfOf,
                ...e.phones, ...e.emails, ...e.socials, ...e.addresses, ...e.dnis, ...e.combinedContacts,
            ].filter(Boolean).join(' ').toLowerCase();
            if (!hay.includes(search.trim().toLowerCase())) return false;
        }
        return true;
    }), [records, filter, typeFilter, ratingFilter, search]);

    const importable = records.filter(r => r.selected && r.built.errors.length === 0);

    // Same-person groups over the whole file (Revisar shows them; the import folds them).
    const reviewGroups = useMemo(() => {
        const byIndex = new Map<number, { key: number; reason: GroupReason | null; members: number[] }>();
        for (const g of personGroups(records, splitGroups)) for (const i of g.indices) byIndex.set(i, { key: g.indices[0], reason: g.reason, members: g.indices });
        return byIndex;
    }, [records, splitGroups]);

    // What the reviewer must know before importing: values the import doesn't
    // recognise as a type (they become "Adopción"), and contact cells dropped as
    // placeholders ("no", "si", "-").
    const reviewNotices = useMemo(() => {
        const unknownTypes = new Map<string, number>();
        let dropped = 0;
        for (const r of records) {
            const t = r.eff.recordType?.trim();
            if (t && recognizedRecordType(t) === null) unknownTypes.set(t, (unknownTypes.get(t) ?? 0) + 1);
            dropped += r.eff.droppedPlaceholders ?? 0;
        }
        const unknownCount = [...unknownTypes.values()].reduce((a, b) => a + b, 0);
        return { unknownTypes: [...unknownTypes.keys()].slice(0, 5), unknownCount, dropped };
    }, [records]);
    const selectedInvalid = records.filter(r => r.selected && r.built.errors.length > 0).length;
    const selectedWarnings = records.filter(r => r.selected && r.built.errors.length === 0 && r.built.warnings.length > 0).length;

    // How each selected, importable row will be saved (público vs protegido), so the user
    // sees the consequence BEFORE importing. Mirrors buildBatchRow's rule: explicit
    // per-row/bulk choice wins, else anonymous→público / named→protegido.
    const visibilityCounts = useMemo(() => {
        let publicCount = 0, protectedCount = 0;
        for (const r of importable) {
            if ((rowAction[r.index] ?? 'create') === 'skip') continue;
            const isAnon = !r.eff.name?.trim();
            const pub = r.eff.isPublic !== undefined ? r.eff.isPublic : isAnon;
            if (pub) publicCount++; else protectedCount++;
        }
        return { publicCount, protectedCount };
    }, [importable, rowAction]);

    // What the import will actually DO, so the commit is informed (esp. the auto-upsert rows
    // that mutate existing records). Mirrors buildBatchRow's action resolution.
    const importSummary = useMemo(() => {
        // 'review' rows are unresolved — they're neither a create nor an update yet
        // (the Importar button is disabled until they're resolved), so they're
        // counted separately and excluded from the "a crear" bucket.
        let create = 0, update = 0, skipByAction = 0, review = 0;
        for (const r of importable) {
            const action = rowAction[r.index] ?? 'create';
            if (action === 'upsert') update++;
            else if (action === 'skip') skipByAction++;
            else if (action === 'review') review++;
            else create++;
        }
        return { create, update, review, skipCount: (records.filter(x => x.selected).length - importable.length) + skipByAction };
    }, [importable, rowAction, records]);

    // Look for an existing adopter that matches each selected row: Phase 1 finds
    // identical copies; every other row gets the identity verdict (matchImportRow —
    // same / possible, spec 2026-11-02-identity-verdict-design §3; the manual form
    // moves to it in a later rollout step). Opt-in (a button), like AI
    // interpretation — 1 lookup per row, bounded concurrency. Keys on
    // name/phone/email/social/DNI, so a DNI-only row does match; an address-only
    // row matches only as an identical copy (Phase 1) and otherwise defaults to "crear".
    const detectGenRef = useRef(0);
    const runDetection = async () => {
        const targets = records.filter(r => r.selected);
        const gen = ++detectGenRef.current;
        const live = () => gen === detectGenRef.current; // false once cancelled or restarted
        beginActivity('detect', fileName, targets.length);
        detectStartRef.current = Date.now();
        setDetecting(true); setDetectionDone(false); setDetectProgress({ done: 0, total: targets.length });
        setDetectionDegraded(false); setDetectFailedRows(new Set());
        let detectionHadError = false;
        const failedIdx: number[] = [];
        const found: Record<number, RowMatch | null> = {};
        const others: Record<number, RowMatch[]> = {};
        const actions: Record<number, RowAction> = {};

        // Phase 1 — EXACT identical-record match. One server scan fingerprints all
        // existing records and returns which import rows are byte-for-byte the same
        // person (any field combo, incl. address-only). An identical row defaults to
        // "actualizar" — never a duplicate, and it skips the fuzzy call below. The other
        // profiles it also matches («también coincide») come from the API's exact-mode
        // lookup (email / phone / document only, Jon 2026-11-01): a few token reads per
        // row instead of the fuzzy engine's ~110–200 (EM review I3).
        const fpByIndex: Record<number, string> = {};
        for (const t of targets) {
            const g = splitGroupedContacts(t.eff);
            fpByIndex[t.index] = computeContentFingerprint({ name: t.eff.name, ...g });
        }
        const uniqueFps = Array.from(new Set(Object.values(fpByIndex).filter(Boolean)));
        let idMap: Record<string, { adopterId: string; adopterName: string | null }> = {};
        if (uniqueFps.length) {
            const res = await matchFingerprints(uniqueFps).catch(() => ({ ok: false as const, errorId: 'net' }));
            if (!live()) return;
            if (res.ok) idMap = res.map;
            else setDetectionDegraded(true); // surfaced in the UI; do NOT treat as "no matches"
        }

        // Phase 1b — «también coincide» for the identical rows, one lookup per distinct
        // fingerprint. The action checks what fits its query budget and hands the rest
        // back as `deferred`, which goes into the next call.
        const otherByFp: Record<string, RowMatch[]> = {};
        const identical = new Map<string, IdenticalRowIdentifiers>();
        for (const t of targets) {
            const fp = fpByIndex[t.index];
            const hit = idMap[fp];
            if (!hit || identical.has(fp)) continue;
            const g = splitGroupedContacts(t.eff);
            identical.set(fp, { key: fp, identicalId: hit.adopterId, phones: g.phones, emails: g.emails, ids: g.ids });
        }
        let pending = [...identical.values()];
        let unchecked = 0;
        while (pending.length > 0) {
            const batch = pending.slice(0, 50);
            const res = await findIdenticalRowsOtherMatches(batch).catch((e: unknown) => ({ ok: false as const, errorId: resolveErrorId(e, 'SpreadsheetImportWizard.otherMatches') }));
            if (!live()) return;
            if (!res.ok) {
                // The identical matches stand; only their «también coincide» lists are missing.
                unchecked += batch.length;
                pending = pending.slice(batch.length);
                void reportClientError({ message: 'sheet import: other matches of identical rows not checked', source: 'SpreadsheetImportWizard', level: 'warn', extra: { rows: batch.length, errorId: res.errorId } });
                continue;
            }
            Object.assign(otherByFp, res.others);
            unchecked += res.failed.length;
            const deferred = new Set(res.deferred);
            // Always progresses: the action checks at least one row per call.
            pending = [...batch.filter(r => deferred.has(r.key)), ...pending.slice(batch.length)];
            if (deferred.size === batch.length) { unchecked += pending.length; break; }
        }
        if (unchecked > 0) {
            setDetectionDegraded(true); // surfaced in the UI: a match list may be missing
            void reportClientError({ message: 'sheet import: other matches of identical rows not checked', source: 'SpreadsheetImportWizard', level: 'warn', extra: { rows: unchecked } });
        }

        let done = 0, cursor = 0;
        const worker = async () => {
            for (let k = cursor++; k < targets.length; k = cursor++) {
                if (!live()) return;
                const { index, eff } = targets[k];
                const idHit = idMap[fpByIndex[index]];
                if (idHit) {
                    // Byte-for-byte the same person: that profile comes first and defaults
                    // to "actualizar"; any other profile the row also matches is listed under it.
                    found[index] = { adopterId: idHit.adopterId, adopterName: idHit.adopterName ?? '', relevancePercent: 100, matchTypes: ['identical'], matchValues: [], source: 'token' };
                    others[index] = otherByFp[fpByIndex[index]] ?? [];
                    actions[index] = 'upsert';
                    done++; setDetectProgress({ done, total: targets.length });
                    continue;
                }
                const g = splitGroupedContacts(eff);
                // Retry with backoff: the per-row lookup runs heavy queries and D1
                // rejects some under the import's concurrent burst (intermittent
                // "Failed query"). A couple of spaced retries clear the transient
                // ones so the row isn't dropped from comparison. `{ ok: false }`
                // (the server action caught its own failure) counts as a failed attempt.
                let dup: JudgedMatch[] | null = null;
                let lastError: unknown = null;
                for (let attempt = 0; attempt < 3 && dup === null; attempt++) {
                    if (attempt > 0) await new Promise(r => setTimeout(r, 300 * attempt));
                    try {
                        const res = await matchImportRow({
                            name: eff.name || '', phones: g.phones, emails: g.emails, socials: g.socials, documentIds: g.ids,
                        });
                        if (res.ok) dup = res.matches;
                        else lastError = new Error(`matchImportRow failed (${res.errorId})`);
                    } catch (e) {
                        lastError = e; // fall through to the next attempt
                    }
                }
                if (!live()) return;
                const compared = dup !== null;
                if (dup !== null) {
                    const top = dup[0] ?? null;
                    found[index] = top;
                    others[index] = dup.slice(1);
                    // The same person defaults to "actualizar"; a possible one to 'review'
                    // — unresolved, NOT 'create' — so it can't be silently imported as a
                    // duplicate. No match at all isn't shown in triage and imports as
                    // new, so 'create' here is inert.
                    actions[index] = defaultImportAction(dup);
                }
                if (!compared) {
                    void reportClientError({ message: 'sheet import: row not compared after 3 attempts', source: 'SpreadsheetImportWizard', level: 'warn', extra: { row: index, error: lastError instanceof Error ? lastError.message : String(lastError) } });
                    // Fail CLOSED: this row was never compared. Do NOT default to
                    // 'create' (that would import a possible duplicate unseen) — mark
                    // it failed so import is blocked until a re-scan compares it.
                    found[index] = null; actions[index] = 'skip';
                    failedIdx.push(index);
                    detectionHadError = true;
                }
                done++; setDetectProgress({ done, total: targets.length });
            }
        };
        // Concurrency 3 (was 5): fewer simultaneous full-scan LIKE queries eases
        // the D1 burst that was making per-row lookups fail during large imports.
        await Promise.all(Array.from({ length: Math.min(3, targets.length) }, worker));
        if (!live()) return;
        endActivity();
        if (detectionHadError) setDetectionDegraded(true);
        setDetectFailedRows(new Set(failedIdx));
        setMatches(found);
        setOtherMatches(others);
        // Seed default actions, but never clobber a choice the user already made.
        setRowAction(prev => { const next = { ...actions }; for (const k of Object.keys(prev)) next[+k] = prev[+k]; return next; });
        setDetecting(false); setDetectionDone(true);
    };

    // Stop the duplicate analysis and go back to Revisar with every edit intact.
    // Lookups already in flight finish and are ignored; nothing was written.
    const cancelDetection = () => {
        detectGenRef.current++;
        setDetecting(false); setDetectionDone(false); setStep('confirm');
        endActivity();
    };

    // Build ONE selected record into a server batch row (client-side: validate +
    // optional AI contact-cleanup). Invalid rows (no name AND no contact) become
    // an immediate 'skipped' result and are never sent. Public default: anonymous
    // rows público, named rows protegido, unless the per-row/bulk toggle overrides.
    const buildBatchRow = async (t: { index: number; eff: MappedRow }): Promise<{ row?: ImportBatchRow; pre?: RowResult; name: string }> => {
        const { index, eff } = t;
        let built = buildImportBody(eff);
        if (built.needsAiCleanup) {
            try { built = buildImportBody(eff, await aiCleanRowContacts(eff.combinedContacts.join('\n'))); } catch { /* keep deterministic */ }
        }
        const match = matches[index];
        const chosen = rowAction[index] ?? 'create';
        // Defensive backstop: the Importar gate already blocks sending while any row
        // is unresolved 'review', but a stray 'review' must NEVER be treated as
        // create here either — map it to 'skip' (import nothing) so nothing weak
        // can reach the server as a create.
        const action: 'create' | 'upsert' | 'skip' = chosen === 'review' ? 'skip' : chosen;
        const name = (action === 'upsert' && match?.adopterName) || built.body?.name || eff.name || `Fila ${index + 1}`;
        if (built.errors.length || !built.body) {
            return { pre: { index, name: eff.name || `Fila ${index + 1}`, status: 'skipped', message: built.errors.join(' ') }, name };
        }
        const isAnon = !eff.name?.trim();
        const isPublic = eff.isPublic !== undefined ? eff.isPublic : isAnon;
        return {
            row: {
                index, action,
                name: built.body.name,
                contactEntries: built.body.contactEntries,
                adoption: built.body.adoption,
                isPublic,
                matchedAdopterId: action === 'upsert' ? (match?.adopterId ?? null) : null,
                // Still about the profile the row shows now (a re-analysis can change the match).
                rejectedAdopterId: action === 'create' && match?.adopterId && answeredNo[index] === match.adopterId ? match.adopterId : null,
                matchedAdopterName: match?.adopterName ?? null,
                matchConfidence: match?.relevancePercent ?? null,
            },
            name,
        };
    };

    // Send prebuilt batch rows to the server and finish the run. Shared by a
    // fresh import and a resumed one (after a refresh). Idempotent server-side:
    // rows already created under this runId are no-ops (deterministic ids), so a
    // resume only creates what's missing.
    const sendBatches = async (
        runId: string, toSend: ImportBatchRow[],
        preResults: RowResult[], nameByIndex: Record<number, string>,
        priorResults: RowResult[] = [],
    ) => {
        setStep('import'); setImportDone(false); setFailureByIndex({});
        const acc = new Map<number, RowResult>();
        // Prior results (retry/resume) seed the RESULTS VIEW + final counts so the whole
        // run stays visible; the live result for a re-sent index overwrites its prior entry.
        for (const p of priorResults) acc.set(p.index, p);
        for (const p of preResults) acc.set(p.index, p);
        // Progress + the cancel guard track THIS send operation (toSend + this call's skips),
        // NOT the accumulated run — otherwise a retry seeded with prior results reads as
        // already-100%-done and `done < total` can't detect an interrupted retry.
        const total = toSend.length + preResults.length;
        let done = preResults.length;
        setProgress({ done, total });
        setResults([...acc.values()].sort((a, b) => a.index - b.index));
        importStartRef.current = Date.now();
        importStartDoneRef.current = done; // rows already accounted (skips) don't count toward the rate

        // Send a batch resiliently: try twice, then — if it still throws (a
        // too-heavy batch hitting the Worker CPU/time limit, or a persistent
        // network issue) — SPLIT it in half and retry each half. Idempotent
        // server-side, so re-sending already-created rows is a no-op. This is what
        // stops "el lote falló entero": a heavy batch subdivides until it fits.
        const sendResilient = async (batch: ImportBatchRow[]): Promise<ImportBatchResult[]> => {
            // Cancel mid-flight too: a struggling import (heavy batches retrying and
            // splitting) is exactly when the user hits Cancel — bail out of the retry/
            // split recursion at once. Unprocessed rows stay uncounted and fall to the
            // resume snapshot (idempotent), so nothing is lost or double-created.
            if (cancelRef.current) return [];
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    const res = await importAdoptersBatch(batch, runId);
                    // A server action can RESOLVE to a non-array (undefined) — not just
                    // throw — when a heavy batch hits the Worker CPU/time limit and the
                    // Worker is killed at the infra level (no app error is logged). Treat
                    // that exactly like a throw: retry, then split, then fail the row —
                    // never let `for…of` on an undefined resolve crash the whole import.
                    if (Array.isArray(res)) return res;
                }
                catch { /* fall through to retry/split */ }
                if (attempt === 0) await new Promise(r => setTimeout(r, 400));
            }
            if (batch.length <= 1) {
                return batch.map(r => ({ index: r.index, status: 'failed' as const, message: 'Falló (posible límite del servidor en una fila pesada).' }));
            }
            const mid = Math.ceil(batch.length / 2);
            const a = await sendResilient(batch.slice(0, mid));
            const b = await sendResilient(batch.slice(mid));
            return [...a, ...b];
        };

        // Smaller initial batches (per-row writes are already low after the token-
        // insert batching) so a batch rarely needs splitting in the first place.
        const BATCH = 12, CONCURRENCY = 2;
        const batches: ImportBatchRow[][] = [];
        for (let i = 0; i < toSend.length; i += BATCH) batches.push(toSend.slice(i, i + BATCH));
        let bcursor = 0;
        const worker = async () => {
            for (let b = bcursor++; b < batches.length; b = bcursor++) {
                if (cancelRef.current) return; // stop pulling new batches on cancel
                const mapped = await sendResilient(batches[b]);
                for (const m of mapped) {
                    acc.set(m.index, { index: m.index, name: nameByIndex[m.index] || `Fila ${m.index + 1}`, status: m.status, id: m.id ?? undefined, message: m.message ?? undefined });
                    done++;
                }
                setProgress({ done, total });
                setResults([...acc.values()].sort((a, b2) => a.index - b2.index));
            }
        };
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, worker));

        const finalResults = [...acc.values()].sort((a, b) => a.index - b.index);
        setFailureByIndex(Object.fromEntries(finalResults.filter(r => r.status === 'failed').map(r => [r.index, r.message || 'Falló al importar'])));
        setImportDone(true);
        setCancelling(false);

        // A cancel only "interrupted" the run if work was actually left unsent. If Cancel
        // arrived after the last batch already drained (done >= total), the run is complete —
        // finalize it normally instead of leaving it un-closed and mislabelled 'cancelled'.
        endActivity();
        const trulyCancelled = cancelRef.current && done < total;
        if (trulyCancelled) {
            // Cancelled: keep the resume snapshot and leave the run open (interrupted)
            // so the user can reanudar to finish the rest later. Refresh the list so
            // the interrupted run shows up with its "Reanudar" affordance.
            setCancelled(true);
            getMyImportRuns().then(setMyRuns).catch(() => { /* best-effort */ });
            return;
        }
        setCancelled(false);

        // Items are recorded per-batch server-side; here we just close the run.
        const counts = {
            created: finalResults.filter(r => r.status === 'created').length,
            updated: finalResults.filter(r => r.status === 'updated').length,
            skipped: finalResults.filter(r => r.status === 'skipped').length,
            failed: finalResults.filter(r => r.status === 'failed').length,
        };
        // Keep the resume snapshot when rows failed, so "Reintentar" can re-send them;
        // only clear it on a clean run with nothing left to retry.
        if (counts.failed === 0) {
            try { localStorage.removeItem(RESUME_KEY); } catch { /* ignore */ }
            setResumable(null);
        }
        finishImportRun({ runId, counts }).catch(() => { /* audit is best-effort */ });
        getMyImportRuns().then(setMyRuns).catch(() => { /* refresh the previous-runs list */ });
    };

    const runImport = async () => {
        setStep('import'); setImportDone(false); setResults([]); setFailureByIndex({}); setFoldSummary(null);
        cancelRef.current = false; setCancelled(false); setCancelling(false);
        const targets = records.filter(r => r.selected);
        setProgress({ done: 0, total: targets.length });
        const runId = crypto.randomUUID();
        const source = fileName;
        beginActivity('build', source, targets.length);
        zarazTrack('list_import_started', { rows: targets.length });
        try {
            // Build all rows client-side (validate + AI cleanup). Invalid rows become
            // immediate 'skipped' results and are never sent to the server.
            const preResults: RowResult[] = [];
            const nameByIndex: Record<number, string> = {};
            const toSend: ImportBatchRow[] = [];
            setPreparing({ done: 0, total: targets.length });
            // The same-person groups Revisar showed, limited to the rows that will be
            // created (selected, action 'create'). The first of them is saved with
            // the group's name and every contact; the others fold into it.
            const groupKeyOf = new Map<number, number>();
            const mergedEff = new Map<number, MappedRow>();
            const effOf = new Map(targets.map(t => [t.index, t.eff]));
            const willCreate = (i: number) => effOf.has(i) && (rowAction[i] ?? 'create') === 'create';
            const seenGroups = new Set<number>();
            for (const t of targets) {
                const g = reviewGroups.get(t.index);
                if (!g || seenGroups.has(g.key)) continue;
                seenGroups.add(g.key);
                const members = g.members.filter(willCreate);
                if (members.length < 2) continue;
                for (const i of members) groupKeyOf.set(i, members[0]);
                mergedEff.set(members[0], { ...effOf.get(members[0])!, ...mergedGroupContacts(members.map(i => effOf.get(i)!)) });
            }
            let prepared = 0;
            for (const t of targets) {
                if (cancelRef.current) break; // Cancel works while preparing too
                const { row, pre, name } = await buildBatchRow({ index: t.index, eff: mergedEff.get(t.index) ?? t.eff });
                nameByIndex[t.index] = name;
                if (pre) preResults.push(pre);
                else if (row) toSend.push(row);
                setPreparing({ done: ++prepared, total: targets.length });
            }
            setPreparing(null);
            if (cancelRef.current) {
                // Cancelled before anything was sent: nothing exists on the server,
                // so go back to Duplicados exactly as it was.
                setCancelling(false); endActivity(); setStep('dedup');
                return;
            }
            // Intra-spreadsheet dedup (auto): rows that are the SAME person (same
            // content, or a shared email/phone with a name in common — see
            // domain/importGrouping) become ONE adopter with several activities.
            // Only 'create' rows fold; 'upsert'/'skip' rows are left untouched. The
            // primary (first/lowest index) keeps its 'create' and carries every
            // contact of the group; each later row's activity moves into the
            // primary's extraAdoptions and the row is marked grouped.
            const grouped: ImportBatchRow[] = [];
            const withExtras = new Set<number>();
            const primaryByKey = new Map<number, ImportBatchRow>();
            for (const row of toSend) {
                const key = row.action === 'create' ? groupKeyOf.get(row.index) : undefined;
                const primary = key !== undefined ? primaryByKey.get(key) : undefined;
                if (key === undefined || !primary) { if (key !== undefined) primaryByKey.set(key, row); grouped.push(row); continue; }
                (primary.extraAdoptions ??= []).push(row.adoption);
                withExtras.add(primary.index);
                preResults.push({ index: row.index, name: nameByIndex[row.index] || `Fila ${row.index + 1}`, status: 'grouped', message: `Agrupado con #${primary.index + 1} — misma persona (su actividad se sumó a esa ficha)` });
            }
            const foldedCount = toSend.length - grouped.length;
            setFoldSummary(foldedCount > 0 ? { folded: foldedCount, people: withExtras.size } : null);
            // Persist a resume snapshot so a refresh or a cancel mid-import can pick up
            // where it left off (only the not-yet-created rows re-run — see sendBatches).
            const snapshot: ResumeSnapshot = { runId, fileName: source, total: targets.length, rows: grouped, names: nameByIndex };
            const snapshotJson = JSON.stringify(snapshot);
            try { localStorage.setItem(RESUME_KEY, snapshotJson); setResumeUnsaved(false); }
            catch (e) {
                // Storage full or blocked: the import still runs, but a reload can't resume it.
                setResumeUnsaved(true);
                resolveErrorId(new Error(`import resume snapshot not saved (${snapshotJson.length} chars, ${grouped.length} rows): ${e instanceof Error ? e.message : String(e)}`), 'SpreadsheetImportWizard.saveResumeSnapshot');
            }
            setResumable(snapshot);
            // The run header is written only now, once something is about to be sent —
            // a cancel or reload while preparing leaves no empty "en curso" run behind.
            await startImportRun({ runId, source, total: targets.length }).catch(e => {
                resolveErrorId(e, 'SpreadsheetImportWizard.startImportRun'); // audit header only; the import goes on
            });
            beginActivity('send', source, targets.length, runId);
            await sendBatches(runId, grouped, preResults, nameByIndex);
        } catch (e) {
            // Last-resort terminal state — never leave the screen stuck on "Importando…".
            // Row-level failures are already handled resiliently inside sendBatches.
            const errorId = resolveErrorId(e, 'SpreadsheetImportWizard.runImport');
            setError(`${userFacingMessage(e, 'La importación se interrumpió.')} (ID: ${errorId})`);
            setPreparing(null); setImportDone(true); setCancelling(false); endActivity();
        }
    };

    // Cancel: stop pulling new batches. The in-flight batch finishes (idempotent),
    // already-created rows stay, and the run is left resumable.
    const cancelImport = () => { cancelRef.current = true; setCancelling(true); };

    // Resume a run persisted before a refresh/cancel. Re-sends every row; the server
    // skips the ones already created (deterministic ids), so only the missing
    // rows are created.
    const resumeImport = async (snap: ResumeSnapshot) => {
        setResumable(snap); // keep it — a retry after resume re-reads these rows; cleared on a clean finish
        setFileName(snap.fileName); // so the running screen shows the file name on resume too
        cancelRef.current = false; setCancelled(false); setCancelling(false);
        beginActivity('send', snap.fileName, snap.total, snap.runId);
        try {
            // On a cancel-resume the current `results` already hold what got created; keep them so
            // resume shows the whole run, not just the re-sent rows. On a refresh-resume `results`
            // is empty (fresh mount) — harmless.
            await sendBatches(snap.runId, snap.rows, [], snap.names, results);
        } catch (e) {
            const errorId = resolveErrorId(e, 'SpreadsheetImportWizard.resumeImport');
            setError(`${userFacingMessage(e, 'La importación se interrumpió.')} (ID: ${errorId})`);
            setImportDone(true); setCancelling(false); endActivity();
        }
    };
    const discardResume = () => {
        try { localStorage.removeItem(RESUME_KEY); } catch { /* blocked storage: nothing to remove */ }
        setResumable(null); dismissStopped();
    };

    const downloadErrors = () => {
        const bad = results.filter(r => r.status === 'skipped' || r.status === 'failed');
        const csv = ['fila,nombre,estado,motivo', ...bad.map(r => `${r.index + 1},"${(r.name || '').replace(/"/g, '""')}",${r.status},"${(r.message || '').replace(/"/g, '""')}"`)].join('\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const a = document.createElement('a'); a.href = url; a.download = 'errores-importacion.csv'; a.click(); URL.revokeObjectURL(url);
    };

    const tally = { created: results.filter(r => r.status === 'created').length, updated: results.filter(r => r.status === 'updated').length, grouped: results.filter(r => r.status === 'grouped').length, skipped: results.filter(r => r.status === 'skipped').length, failed: results.filter(r => r.status === 'failed').length };
    // Estimated time remaining, extrapolated from the observed rate since sending began.
    const etaMs = (importDone || cancelling) ? null : etaMsFrom(progress.done, progress.total, importStartRef.current, importStartDoneRef.current);
    const interpretEtaMs = etaMsFrom(interpretProgress.done, interpretProgress.total, interpretStartRef.current);
    const detectEtaMs = etaMsFrom(detectProgress.done, detectProgress.total, detectStartRef.current);
    // «Actualizar este»: another profile the row matches becomes the one it updates.
    const chooseMatch = (index: number, chosen: RowMatch) => {
        const current = matches[index];
        setMatches(prev => ({ ...prev, [index]: chosen }));
        setOtherMatches(prev => ({ ...prev, [index]: [...(current ? [current] : []), ...(prev[index] ?? []).filter(m => m.adopterId !== chosen.adopterId)] }));
        setRowAction(prev => ({ ...prev, [index]: 'upsert' }));
        setAnsweredNo(prev => { const next = { ...prev }; delete next[index]; return next; });
    };

    const reset = () => { setStep('upload'); setParsed(null); setMap(null); setInterpreted([]); setMode('mapping'); setResults([]); setImportDone(false); setOverrides({}); setDeselected(new Set()); setSearch(''); setFilter('all'); setTypeFilter('all'); setRatingFilter('all'); setMatches({}); setOtherMatches({}); setRowAction({}); setAnsweredNo({}); setDetectionDone(false); setDetectProgress({ done: 0, total: 0 }); setFailureByIndex({}); setExpandedMatchRow(null); setExpandedFieldsRow(null); setFocusPending(false); setFocusWorklist(null); setDetectFailedRows(new Set()); setFoldSummary(null); setSplitGroups(new Set()); };

    // Duplicados step (Step 3): the focused triage is ONLY the selected rows that
    // actually matched something — everything else auto-creates, so it never
    // needs the reviewer's attention.
    const matchedRows = records.filter(r => r.selected && matches[r.index]);
    const analyzedCount = records.filter(r => r.selected).length;
    const newCount = analyzedCount - matchedRows.length;
    // Weak matches default to 'review' (unresolved) — count them so the Importar
    // button can be gated and the summary can prompt the user to resolve them.
    const reviewCount = matchedRows.filter(r => (rowAction[r.index] ?? 'create') === 'review').length;
    // Bulk affordance: apply one action to every identical/exact match at once
    // (weaker "possible" matches are left for individual review).
    const applyToAllIdentical = (a: RowAction) => {
        setRowAction(prev => {
            const next = { ...prev };
            for (const row of matchedRows) {
                const m = matches[row.index];
                if (m && (m.matchTypes?.includes('identical') || m.verdict === 'same')) next[row.index] = a;
            }
            return next;
        });
    };
    // Bulk-resolve every unresolved 'review' row at once — the quick-actions next
    // to the "⚠ N requieren tu decisión" summary line.
    const resolveAllReview = (a: 'create' | 'skip') => {
        setRowAction(prev => {
            const next = { ...prev };
            for (const row of matchedRows) {
                if ((prev[row.index] ?? 'create') === 'review') next[row.index] = a;
            }
            return next;
        });
    };
    // Toggle the "only pending" focus filter. Snapshots the unresolved set on
    // engage so the worklist is frozen while you clear it; clears on disengage.
    const toggleFocusPending = () => {
        setFocusPending(on => {
            const next = !on;
            setFocusWorklist(next
                ? new Set(matchedRows.filter(r => (rowAction[r.index] ?? 'create') === 'review').map(r => r.index))
                : null);
            return next;
        });
    };
    // Rows shown in the Duplicados grid: the frozen worklist when focus is on,
    // otherwise every matched row.
    const dedupVisibleRows = focusPending && focusWorklist
        ? matchedRows.filter(r => focusWorklist.has(r.index))
        : matchedRows;
    // Expand/collapse a triage row's "por qué" panel; fetch the presence-only
    // match context lazily on first expand, cached per adopterId.
    const toggleFieldsExpand = (rowIndex: number) => setExpandedFieldsRow(prev => prev === rowIndex ? null : rowIndex);
    const toggleMatchExpand = (rowIndex: number) => {
        setExpandedMatchRow(prev => prev === rowIndex ? null : rowIndex);
    };

    return (
        <div className="max-w-6xl mx-auto p-4">
            <h1 className="text-2xl font-extrabold text-stone-900 mb-1">Importar adopciones desde planilla</h1>
            <p className="text-sm text-stone-500 mb-6">Subí una planilla (CSV o Excel) en cualquier formato; la IA la interpreta y vos validás/editás los registros antes de importar.</p>

            <div className="flex flex-wrap gap-2 mb-6 text-xs font-semibold">
                {(['upload', 'confirm', 'dedup', 'import'] as Step[]).map((s, i) => (
                    <span key={s} className={`px-3 py-1 rounded-full ${step === s ? 'bg-stone-800 text-white' : 'bg-stone-100 text-stone-500'}`}>
                        {i + 1}. {s === 'upload' ? 'Subir' : s === 'confirm' ? 'Revisar' : s === 'dedup' ? 'Duplicados' : 'Importar'}
                    </span>
                ))}
            </div>

            {error && <div className="mb-4 p-3 rounded-lg bg-rose-50 text-rose-700 text-sm border border-rose-200">{error}</div>}

            {step === 'upload' && stopped?.elsewhere && (
                <div data-testid="import-elsewhere" className="mb-4 p-4 rounded-xl border text-sm" style={{ backgroundColor: 'var(--status-sky-bg)', color: 'var(--status-sky-text)', borderColor: 'var(--status-sky-border)' }}>
                    <div className="font-semibold">Hay una importación en curso en otra pestaña</div>
                    <div className="break-words">«{stopped.fileName}» · {stopped.total} filas · {ACTIVITY_PHASE_LABEL[stopped.phase]}. Avanza solo mientras esa pestaña siga abierta: no la cierres hasta que termine.</div>
                </div>
            )}
            {step === 'upload' && resumable && (() => {
                // Rows of this run already saved on the server (from the run list).
                const run = myRuns.find(r => r.id === resumable.runId);
                const saved = run ? run.dCreated + run.dUpdated : null;
                return (
                    <div data-testid="import-resume" className="mb-4 p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="text-sm text-amber-800 min-w-0">
                            <div className="font-semibold">Importación sin terminar: se detuvo</div>
                            <div className="text-amber-700 truncate" title={resumable.fileName}>{resumable.fileName} · {saved != null ? `${saved} de ${resumable.total} filas ya guardadas` : `${resumable.total} filas`}</div>
                            <div className="text-amber-700">La importación avanza solo con la pestaña abierta; al recargar o cerrar se frenó y no sigue en segundo plano. Reanudar crea solo lo que falte (no duplica lo ya creado).</div>
                        </div>
                        <div className="flex-shrink-0 flex gap-2">
                            <button onClick={() => resumeImport(resumable)} className="px-4 py-2 text-sm font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700">Reanudar</button>
                            <button onClick={discardResume} className="px-3 py-2 text-sm text-amber-700 hover:bg-amber-100 rounded-lg">Descartar</button>
                        </div>
                    </div>
                );
            })()}
            {step === 'upload' && stopped && !stopped.elsewhere && !(resumable && stopped.phase === 'send') && (
                <div data-testid="import-stopped" className="mb-4 p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm text-amber-800 min-w-0">
                        <div className="font-semibold break-words">«{stopped.fileName}» quedó a medias</div>
                        <div className="text-amber-700">
                            {stopped.phase === 'send'
                                ? `Se detuvo al recargar o cerrar la página mientras se importaba (${stopped.total} filas). Nada sigue corriendo en segundo plano. Lo que alcanzó a guardarse figura abajo, en Importaciones anteriores; para completar el resto, subí la planilla de nuevo: lo ya importado aparece como idéntico y se actualiza en vez de duplicarse.`
                                : `Se detuvo al recargar o cerrar la página mientras estaba ${ACTIVITY_PHASE_LABEL[stopped.phase]} (${stopped.total} filas). No se importó nada y nada sigue corriendo en segundo plano. Subí la planilla de nuevo para seguir.`}
                        </div>
                    </div>
                    <button onClick={dismissStopped} className="flex-shrink-0 px-3 py-2 text-sm text-amber-700 hover:bg-amber-100 rounded-lg">Entendido</button>
                </div>
            )}
            {step === 'upload' && (
                <label
                    data-testid="sheet-dropzone"
                    data-dragover={dragOver ? 'true' : undefined}
                    onDragEnter={e => { e.preventDefault(); if (!busy) setDragOver(true); }}
                    onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = busy ? 'none' : 'copy'; if (!busy) setDragOver(true); }}
                    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false); }}
                    onDrop={handleDrop}
                    className={`block border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer transition-colors ${dragOver ? 'border-teal-500 bg-teal-50' : 'border-stone-300 hover:border-teal-400'}`}
                >
                    <input type="file" data-testid="sheet-file-input" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
                    <div className="text-4xl mb-2" aria-hidden>📄</div>
                    <div className="font-semibold text-stone-700">{busy ? 'Leyendo…' : dragOver ? 'Soltá el archivo acá' : 'Arrastrá un archivo acá o hacé clic para elegirlo'}</div>
                    <div className="text-xs text-stone-400 mt-1">CSV o Excel (.xlsx)</div>
                </label>
            )}

            {step === 'upload' && myRuns.length > 0 && (
                <div className="mt-6">
                    <div className="text-xs uppercase tracking-wider text-stone-400 mb-2">Importaciones anteriores</div>
                    <div className="border border-stone-200 rounded-xl overflow-hidden">
                        {myRuns.map(run => {
                            const state = importRunState(run, Date.now() / 1000);
                            // Our own unfinished run that no tab is driving any more (this one is
                            // on the upload screen, and no other tab refreshes the marker): stopped.
                            const ownStopped = state === 'running' && resumable?.runId === run.id && !(stopped?.elsewhere && stopped.runId === run.id);
                            const st = state === 'completed' ? 'completa' : (state === 'interrupted' || ownStopped) ? 'interrumpida' : 'en curso';
                            const stStyle = st === 'completa' ? 'bg-stone-100 text-stone-500' : st === 'interrumpida' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700';
                            // Prefer the per-row audit counts; fall back to the stored header
                            // counters for old runs whose items were never written.
                            const hasItems = run.itemCount > 0;
                            const created = hasItems ? run.dCreated : (run.createdCount ?? 0);
                            const updated = hasItems ? run.dUpdated : (run.updatedCount ?? 0);
                            const skipped = hasItems ? run.dSkipped : (run.skippedCount ?? 0);
                            const failed = hasItems ? run.dFailed : (run.failedCount ?? 0);
                            return (
                                <div key={run.id} className="border-t first:border-t-0 border-stone-100">
                                    <div className="flex items-stretch">
                                        <button type="button" onClick={() => toggleRun(run.id)} aria-expanded={expandedRun === run.id}
                                            className="flex-1 min-w-0 text-left px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm hover:bg-stone-50">
                                            <span className="text-stone-400">{expandedRun === run.id ? '▾' : '▸'}</span>
                                            <span className="text-stone-500">{formatDateTimeFull(run.startedAt ?? '')}</span>
                                            {run.source && <span className="text-xs text-stone-400 truncate max-w-[200px]" title={run.source}>{run.source}</span>}
                                            <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${stStyle}`}>{st}</span>
                                            <span className="ml-auto text-xs text-stone-500 flex flex-wrap gap-x-2 gap-y-0.5 justify-end">
                                                {run.total ? <span className="text-stone-400">{run.total} filas</span> : null}
                                                <span style={{ color: 'var(--status-emerald-text)' }}>{created} creados</span>
                                                {updated > 0 && <span className="text-sky-700">{updated} actualizados</span>}
                                                {skipped > 0 && <span className="text-amber-700">{skipped} omitidos</span>}
                                                {failed > 0 && <span className="text-rose-700">{failed} fallidos</span>}
                                            </span>
                                        </button>
                                        {resumable?.runId === run.id && st !== 'completa' && (
                                            <button type="button" onClick={() => resumeImport(resumable)}
                                                className="flex-shrink-0 px-3 my-1.5 mr-2 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
                                                title="Reanudar esta importación (crea solo lo que falte; no duplica lo ya creado)">Reanudar</button>
                                        )}
                                    </div>
                                    {expandedRun === run.id && (
                                        <div className="border-t border-stone-100 bg-stone-50">
                                            {loadingItems === run.id ? (
                                                <div className="px-4 py-3 text-sm text-stone-500">Cargando registros…</div>
                                            ) : (runItems[run.id]?.length ?? 0) === 0 ? (
                                                <div className="px-4 py-3 text-sm text-stone-500">{st === 'en curso' ? 'Corrida en curso o interrumpida — sin registros guardados aún.' : 'Sin registros.'}</div>
                                            ) : (
                                                <div className="max-h-96 overflow-y-auto">
                                                    {runItems[run.id].map(it => (
                                                        <div key={it.id} className="px-4 py-1.5 text-sm border-t first:border-t-0 border-stone-100 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                                            <span className="text-stone-400 w-10 flex-shrink-0">#{it.rowIndex ?? '—'}</span>
                                                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 flex-shrink-0">{PREV_ACTION_LABEL[it.action ?? ''] ?? it.action ?? '—'}</span>
                                                            <span className="font-medium text-stone-800 min-w-0 truncate">
                                                                {it.adopterId
                                                                    ? <a href={`/adopter/${it.adopterId}`} target="_blank" rel="noopener noreferrer" className="text-teal-700 hover:underline">{it.adopterName?.trim() || 'Sin nombre'}</a>
                                                                    : (it.adopterName?.trim() || <span className="italic text-stone-400">Sin nombre</span>)}
                                                            </span>
                                                            {it.adopterId && (
                                                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded flex-shrink-0"
                                                                    style={it.isPublic === 1
                                                                        ? { backgroundColor: 'var(--status-sky-bg)', color: 'var(--status-sky-text)' }
                                                                        : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-muted)' }}>
                                                                    {it.isPublic === 1 ? 'Público' : 'Protegido'}
                                                                </span>
                                                            )}
                                                            {it.status && (
                                                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded flex-shrink-0"
                                                                    style={PREV_STATUS_STYLE[it.status] ?? { backgroundColor: 'var(--surface-muted)', color: 'var(--text-muted)' }}>
                                                                    {it.status}
                                                                </span>
                                                            )}
                                                            {it.matchedAdopterId && (
                                                                <a href={`/adopter/${it.matchedAdopterId}`} target="_blank" rel="noopener noreferrer" className="text-xs text-teal-700 hover:underline flex-shrink-0">→ registro existente</a>
                                                            )}
                                                            {it.message && <span className="text-xs text-stone-400 min-w-0 truncate">· {it.message}</span>}
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {step === 'confirm' && parsed && (
                <div>
                    <div className="flex items-center justify-between mb-3 text-sm text-stone-600">
                        <span><span className="font-semibold">{fileName}</span> · {parsed.rowCount} filas</span>
                    </div>

                    {busy ? (
                        /* #1: while the AI interprets the rows, show a loading state — NOT
                           the not-yet-interpreted rows, which render as red "falta" errors
                           and make the screen look broken. */
                        <div className="border border-stone-200 rounded-xl p-6">
                            <div className="text-sm text-teal-700 mb-3 flex items-center gap-2">
                                <span className="inline-block w-4 h-4 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" aria-hidden />
                                {mode === 'ai' && interpretProgress.total > 0 ? (
                                    <>Interpretando {interpretProgress.total} filas con IA… {interpretProgress.done}/{interpretProgress.total}
                                        {interpretEtaMs != null && <span className="text-stone-400"> · {fmtEta(interpretEtaMs)} restante</span>}</>
                                ) : 'Preparando la lista de registros…'}
                                {mode === 'ai' && interpretProgress.total > 0 && (
                                    <button type="button" onClick={cancelInterpretation} data-testid="interpret-cancel"
                                        className="ml-auto px-3 py-1 text-xs font-semibold text-stone-600 bg-stone-100 rounded-lg hover:bg-stone-200"
                                        title="Frena la interpretación y volvés al mapeo de columnas. No se importó nada.">
                                        Cancelar
                                    </button>
                                )}
                            </div>
                            {mode === 'ai' && interpretProgress.total > 0 && (
                                <div className="h-2 rounded-full bg-stone-100 overflow-hidden mb-4"><div className="h-full bg-teal-500 transition-all" style={{ width: `${(interpretProgress.done / interpretProgress.total) * 100}%` }} /></div>
                            )}
                            <div className="space-y-2">
                                {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-9 rounded-lg bg-stone-100 animate-pulse" />)}
                            </div>
                        </div>
                    ) : (
                    <>
                    {/* Mode: deterministic column-mapping (default, instant) with an
                        opt-in to AI interpretation, or the AI view with an escape hatch. */}
                    {mode === 'ai' ? (
                        <div className="mb-4 p-3 rounded-lg bg-teal-50 border border-teal-100 text-sm text-teal-800 flex items-center justify-between gap-3">
                            <span>🤖 {records.length} registros interpretados por IA — revisalos y editá lo que haga falta.</span>
                            <button onClick={switchToMapping} className="flex-shrink-0 text-teal-700 hover:underline">¿Mal interpretado? Mapear columnas</button>
                        </div>
                    ) : (
                        <div className="border border-stone-200 rounded-xl mb-4">
                            <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm border-b border-stone-100">
                                <span className="text-stone-600">📋 <span className="font-medium">Mapeo por columnas</span> — instantáneo. Revisá que cada columna apunte al campo correcto.</span>
                                <button onClick={runAiInterpretation} className="flex-shrink-0 text-teal-700 hover:underline" title="Para planillas desordenadas (varios contactos en una celda, formatos raros)">🤖 ¿Columnas mezcladas? Interpretar con IA</button>
                            </div>
                            <button onClick={() => setAdvancedOpen(o => !o)} className="w-full text-left px-4 py-2 text-sm font-medium text-stone-600 flex items-center justify-between">
                                <span>⚙️ Mapeo de columnas</span>
                                <span className="text-stone-400">{advancedOpen ? '▲' : '▼'}</span>
                            </button>
                            {advancedOpen && map && (
                                <div className="px-4 pb-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {map.columns.map(c => (
                                        <div key={c.column} className="flex items-center gap-2 text-sm">
                                            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${CONFIDENCE_DOT[c.confidence]}`} aria-hidden />
                                            <span className="font-medium text-stone-700 w-28 truncate" title={c.column}>{c.column}</span>
                                            <select value={c.field} onChange={e => setAssignment(c.column, e.target.value)} className="flex-1 text-sm border border-stone-200 rounded-lg px-2 py-1 bg-white">
                                                {FIELD_KEYS.map(k => <option key={k} value={k}>{t(`import.sheet_field.${k}`)}</option>)}
                                            </select>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Date format (audit E16): dates are read day-first (D/M/A) by
                        default; inferred from the sheet's own unambiguous dates, with a
                        manual override for the ambiguous case. */}
                    {hasSlashDates && (
                        <div className="flex items-center gap-2 flex-wrap mb-2 text-xs">
                            <span className="text-stone-500">Formato de fecha:</span>
                            <div className="inline-flex rounded-lg border border-stone-200 overflow-hidden">
                                <button type="button" onClick={() => setDateOrderOverride('dmy')}
                                    className={`px-2.5 h-7 font-medium transition-colors ${effectiveDateOrder === 'dmy' ? 'bg-teal-600 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'}`}>D/M/A</button>
                                <button type="button" onClick={() => setDateOrderOverride('mdy')}
                                    className={`px-2.5 h-7 font-medium transition-colors border-l border-stone-200 ${effectiveDateOrder === 'mdy' ? 'bg-teal-600 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'}`}>M/D/A</button>
                            </div>
                            {dateOrderOverride === null && inferredDateOrder !== 'ambiguous' && (
                                <span className="text-teal-700">detectado automáticamente</span>
                            )}
                            {dateOrderOverride === null && inferredDateOrder === 'ambiguous' && (
                                <span className="text-amber-700">formato ambiguo — asumiendo D/M/A</span>
                            )}
                            {dateOrderOverride !== null && (
                                <button type="button" onClick={() => setDateOrderOverride(null)} className="text-stone-400 hover:text-stone-600 underline">volver a auto</button>
                            )}
                        </div>
                    )}

                    {/* Before importing: types the import doesn't know (they'd become
                        Adopción) and contact cells dropped as placeholders. */}
                    {reviewNotices.unknownCount > 0 && (
                        <div data-testid="import-unknown-types" className="mb-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-800">
                            {reviewNotices.unknownCount.toLocaleString('es-AR')} {reviewNotices.unknownCount === 1 ? 'fila tiene' : 'filas tienen'} un tipo que no reconocemos
                            ({reviewNotices.unknownTypes.map(t => `«${t}»`).join(', ')}) y se {reviewNotices.unknownCount === 1 ? 'importará' : 'importarán'} como <b>Adopción</b>.
                            {' '}Cambialo con <b>Aplicar a todos → Tipo</b>.
                        </div>
                    )}
                    {reviewNotices.dropped > 0 && (
                        <p data-testid="import-dropped-placeholders" className="mb-2 text-xs text-stone-500">
                            Se descartaron {reviewNotices.dropped.toLocaleString('es-AR')} {reviewNotices.dropped === 1 ? 'valor vacío' : 'valores vacíos'} en columnas de contacto («no», «si», «-»…): no son un contacto.
                        </p>
                    )}

                    {/* Toolbar: type-ahead search (all fields) + filters (validez/tipo/rating) + bulk-rating + counts */}
                    <div className="space-y-2 mb-3">
                        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar en todos los campos (nombre, contacto, animal, motivo…)" className="w-full h-9 px-3 rounded-lg border border-stone-200 text-sm outline-none focus:border-teal-400" />
                        <div className="flex flex-wrap items-center gap-2">
                            <select value={filter} onChange={e => setFilter(e.target.value as Filter)} className="h-9 px-2 rounded-lg border border-stone-200 text-sm bg-white" title="Validez">
                                <option value="all">Validez: todas</option>
                                <option value="valid">Válidos ({records.filter(r => !r.built.errors.length).length})</option>
                                <option value="invalid">Con errores ({records.filter(r => r.built.errors.length).length})</option>
                                <option value="warnings">Con advertencias ({records.filter(r => r.built.warnings.length).length})</option>
                            </select>
                            <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="h-9 px-2 rounded-lg border border-stone-200 text-sm bg-white" title="Tipo de actividad">
                                <option value="all">Tipo: todos</option>
                                {RECORD_TYPES.map(t => <option key={t} value={t}>{RECORD_TYPE_LABELS[t] ?? t}</option>)}
                            </select>
                            <select value={ratingFilter} onChange={e => setRatingFilter(e.target.value)} className="h-9 px-2 rounded-lg border border-stone-200 text-sm bg-white" title="Rating">
                                <option value="all">Rating: todos</option>
                                {['1', '2', '3', '4', '5'].map(n => <option key={n} value={n}>{n} ★</option>)}
                                <option value="none">Sin rating</option>
                            </select>
                            {/* Rating a todos / Visibilidad a todos now live as compact
                                "· a todos" menus in their column headers, next to the
                                field they act on — see the <thead> below. */}
                            {(filter !== 'all' || typeFilter !== 'all' || ratingFilter !== 'all' || search.trim() !== '') && (
                                <button onClick={() => { setFilter('all'); setTypeFilter('all'); setRatingFilter('all'); setSearch(''); }} className="h-9 px-2 text-sm text-stone-500 hover:text-stone-700">✕ Limpiar filtros</button>
                            )}
                            <span className="text-sm text-stone-500 ml-auto">Mostrando {filtered.length} de {records.length} · {importable.length} se importarán{selectedWarnings > 0 && <span className="text-amber-600"> · {selectedWarnings} con advertencias</span>}{selectedInvalid > 0 && <span className="text-rose-500"> · {selectedInvalid} con errores</span>}</span>
                        </div>
                        {/* Explainer for the visibility toggle above, with a running count so the
                            público/protegido consequence is visible BEFORE importing. */}
                        <p className="text-xs text-stone-500 mt-1">
                            <b style={{ color: 'var(--status-sky-text)' }}>Público</b> = cualquiera puede encontrar este registro al buscar. <b>Protegido</b> = solo vos, tu grupo y administradores.
                            {' '}Se importarán <b style={{ color: 'var(--status-sky-text)' }}>{visibilityCounts.publicCount} públicos</b> y <b className="text-stone-600">{visibilityCounts.protectedCount} protegidos</b>.
                        </p>
                    </div>

                    {/* TODO(wave1c-mobile): reflow to card-per-record ≤sm (single-DOM CSS reflow) */}
                    <RecordGrid rows={filtered} groupOf={reviewGroups} onSplitGroup={key => setSplitGroups(s => { const n = new Set(s); for (const i of reviewGroups.get(key)?.members ?? [key]) n.add(i); return n; })}
                        editingCell={editingCell} onEditCell={(index, field) => setEditingCell(field ? { index, field } : null)}
                        matches={matches} otherMatches={otherMatches} onChooseMatch={chooseMatch} rowAction={rowAction} onAction={answerRow}
                        failureByIndex={failureByIndex} onSetSelected={setGroupSelected} onChange={setOverride}
                        expandedMatchRow={expandedMatchRow} onToggleWhy={toggleMatchExpand}
                        expandedFieldsRow={expandedFieldsRow} onToggleFields={toggleFieldsExpand}
                        onRatingAll={setRatingAll} onVisibilityAll={setVisibilityAll} onRecordTypeAll={setRecordTypeAll} />

                    <div className="flex flex-wrap gap-2 justify-between mt-4">
                        <button onClick={reset} className="px-4 py-2 text-sm text-stone-500 hover:text-stone-700">← Empezar de nuevo</button>
                        <button disabled={importable.length === 0} onClick={() => { setStep('dedup'); runDetection(); }} className="px-5 py-2 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 disabled:opacity-40">
                            Continuar a duplicados →
                        </button>
                    </div>
                    </>
                    )}
                </div>
            )}

            {step === 'dedup' && (
                <div>
                    {detecting && (
                        <div className="border border-stone-200 rounded-xl p-6">
                            <div className="text-sm text-teal-700 mb-3 flex items-center gap-2">
                                <span className="inline-block w-4 h-4 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" aria-hidden />
                                <span>{tf(t, 'sheetDedup.analyzing', { done: detectProgress.done, total: detectProgress.total })}
                                {detectEtaMs != null && <span className="text-stone-400"> · {tf(t, 'sheetDedup.remaining', { eta: fmtEta(detectEtaMs) })}</span>}</span>
                                <button type="button" onClick={cancelDetection} data-testid="detect-cancel"
                                    className="ml-auto flex-shrink-0 px-3 py-1 text-xs font-semibold text-stone-600 bg-stone-100 rounded-lg hover:bg-stone-200"
                                    title={t('sheetDedup.cancel_title')}>
                                    {t('sheetDedup.cancel')}
                                </button>
                            </div>
                            <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
                                <div className="h-full bg-teal-500 transition-all" style={{ width: `${detectProgress.total ? (detectProgress.done / detectProgress.total) * 100 : 0}%` }} />
                            </div>
                        </div>
                    )}

                    {!detecting && detectionDone && (
                        <>
                            {/* Summary bar — this IS the folded pre-import confirmation. */}
                            <div className="mb-3 p-3 rounded-lg bg-teal-50 border border-teal-100 text-sm text-teal-800 flex flex-wrap items-center justify-between gap-2">
                                <span className="flex flex-wrap items-center gap-x-1">
                                    <span>{tf(t, 'sheetDedup.summary', { analyzed: analyzedCount, matched: matchedRows.length, fresh: newCount })}</span>
                                    <b style={{ color: 'var(--status-emerald-text)' }}>{tf(t, 'sheetDedup.to_create', { n: importSummary.create })}</b>
                                    {importSummary.update > 0 && <>· <b className="text-sky-700">{tf(t, 'sheetDedup.to_update', { n: importSummary.update })}</b></>}
                                    {importSummary.skipCount > 0 && <>· <b className="text-amber-700">{tf(t, 'sheetDedup.skipped', { n: importSummary.skipCount })}</b></>}
                                    <span>· <b style={{ color: 'var(--status-sky-text)' }}>{tf(t, 'sheetDedup.public_count', { n: visibilityCounts.publicCount })}</b> · <b className="text-stone-600">{tf(t, 'sheetDedup.protected_count', { n: visibilityCounts.protectedCount })}</b></span>
                                </span>
                                <button onClick={runDetection} className="flex-shrink-0 font-semibold text-teal-700 hover:underline">{t('sheetDedup.reanalyze')}</button>
                            </div>

                            {detectionDegraded && (
                                <div className="mb-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-800 flex flex-wrap items-center justify-between gap-2">
                                    <span>⚠ {detectFailedRows.size > 0
                                        ? tf(t, detectFailedRows.size === 1 ? 'sheetDedup.degraded_rows_one' : 'sheetDedup.degraded_rows_many', { n: detectFailedRows.size })
                                        : t('sheetDedup.degraded_partial')}</span>
                                    <button onClick={runDetection} className="flex-shrink-0 font-semibold text-amber-800 underline hover:no-underline">{t('sheetDedup.reanalyze')}</button>
                                </div>
                            )}

                            {reviewCount > 0 && (
                                <div className="mb-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-800 sticky top-16 z-30 shadow-sm">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span>{reviewCount === 1 ? t('sheetDedup.review_one') : tf(t, 'sheetDedup.review_many', { n: reviewCount })}</span>
                                        <div className="flex flex-shrink-0 flex-wrap items-center gap-3">
                                            <button onClick={toggleFocusPending} aria-pressed={focusPending}
                                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-200 font-semibold ${focusPending ? 'bg-amber-100' : ''}`}>
                                                {focusPending ? t('sheetDedup.show_all') : tf(t, 'sheetDedup.show_pending', { n: reviewCount })}
                                            </button>
                                            <button onClick={() => resolveAllReview('create')} className="font-semibold text-amber-800 underline hover:no-underline">{t('sheetDedup.create_all')}</button>
                                            <button onClick={() => resolveAllReview('skip')} className="font-semibold text-amber-800 underline hover:no-underline">{t('sheetDedup.skip_all')}</button>
                                        </div>
                                    </div>
                                    <p className="mt-1.5 text-xs text-amber-700">{t('sheetDedup.bulk_hint')}</p>
                                </div>
                            )}
                            {reviewCount === 0 && focusPending && (
                                <div className="mb-3 p-3 rounded-lg border text-sm sticky top-16 z-30 shadow-sm flex flex-wrap items-center justify-between gap-2"
                                    style={{ backgroundColor: 'var(--status-emerald-bg)', color: 'var(--status-emerald-text)', borderColor: 'var(--status-emerald-text)' }}>
                                    <span>{t('sheetDedup.all_resolved')}</span>
                                    <button onClick={toggleFocusPending} className="flex-shrink-0 font-semibold underline hover:no-underline">{t('sheetDedup.show_all')}</button>
                                </div>
                            )}

                            {matchedRows.length === 0 && !detectionDegraded ? (
                                <div className="p-4 rounded-xl border border-stone-200 text-sm text-stone-600">
                                    {tf(t, 'sheetDedup.none_found', { n: analyzedCount })}
                                </div>
                            ) : matchedRows.length > 0 ? (
                                <>
                                    <div className="mb-3 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-stone-50 border border-stone-200 rounded-xl">
                                        <span className="text-xs uppercase tracking-wider text-stone-500">{tf(t, 'sheetDedup.to_decide', { n: matchedRows.length })}</span>
                                        <label className="flex items-center gap-1.5 text-xs text-stone-500">
                                            {t('sheetDedup.apply_identical')}
                                            <select value="" onChange={e => { const a = e.target.value as RowAction | ''; if (a) applyToAllIdentical(a); }}
                                                className="text-xs border border-stone-200 rounded px-1 py-0.5 bg-white text-stone-600">
                                                <option value="">{t('sheetDedup.choose')}</option>
                                                <option value="upsert">{t('samePerson.yes')}</option>
                                                <option value="create">{t('samePerson.no')}</option>
                                                <option value="skip">{t('sheetDedup.skip')}</option>
                                            </select>
                                        </label>
                                    </div>
                                    {/* Same grid/RowView as the Revisar step (see RecordGrid), filtered to just the
                                        matched rows — the match sub-row + "por qué" panel + action toggle live in
                                        RowView, so a matched record shows identically here and in Revisar. */}
                                    <RecordGrid rows={dedupVisibleRows}
                                        editingCell={editingCell} onEditCell={(index, field) => setEditingCell(field ? { index, field } : null)}
                                        matches={matches} otherMatches={otherMatches} onChooseMatch={chooseMatch} rowAction={rowAction} onAction={answerRow}
                                        failureByIndex={failureByIndex} onSetSelected={setGroupSelected} onChange={setOverride}
                                        expandedMatchRow={expandedMatchRow} onToggleWhy={toggleMatchExpand}
                                        expandedFieldsRow={expandedFieldsRow} onToggleFields={toggleFieldsExpand}
                                        onRatingAll={setRatingAll} onVisibilityAll={setVisibilityAll} onRecordTypeAll={setRecordTypeAll} />
                                </>
                            ) : null}

                            <div className="flex flex-wrap gap-2 items-center justify-between mt-4">
                                <button onClick={() => setStep('confirm')} className="px-4 py-2 text-sm text-stone-500 hover:text-stone-700">{t('sheetDedup.back_review')}</button>
                                <div className="flex items-center gap-3">
                                    <span className="text-xs text-stone-400">{tf(t, 'sheetDedup.new_count', { n: newCount })}</span>
                                    <button disabled={importable.length === 0 || reviewCount > 0 || detectFailedRows.size > 0} onClick={runImport}
                                        title={detectFailedRows.size > 0 ? tf(t, 'sheetDedup.title_reanalyze', { n: detectFailedRows.size }) : reviewCount > 0 ? tf(t, 'sheetDedup.title_resolve', { n: reviewCount }) : undefined}
                                        className="px-5 py-2 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 disabled:opacity-40">
                                        {tf(t, 'sheetDedup.import_n', { n: importable.length })}
                                    </button>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            )}

            {step === 'import' && (
                <div>
                    <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                        <span className="font-semibold text-stone-700">
                            {importDone ? (cancelled ? 'Importación cancelada' : 'Importación completa') : (cancelling ? 'Cancelando…' : preparing ? 'Preparando filas…' : 'Importando…')}
                        </span>
                        <div className="flex items-center gap-3">
                            <span className="text-stone-500" data-testid="import-progress-count">
                                {preparing ? `${preparing.done} / ${preparing.total}` : `${progress.done} / ${progress.total}`}
                                {!preparing && etaMs != null && <span className="text-stone-400"> · {fmtEta(etaMs)} restante</span>}
                            </span>
                            {!importDone && (
                                <button onClick={cancelImport} disabled={cancelling}
                                    className="px-3 py-1 text-xs font-semibold text-stone-600 bg-stone-100 rounded-lg hover:bg-stone-200 disabled:opacity-50"
                                    title="Frena el envío. Lo ya creado se conserva y podés reanudar para completar el resto.">
                                    {cancelling ? 'Cancelando…' : 'Cancelar'}
                                </button>
                            )}
                        </div>
                    </div>
                    {fileName && <div className="text-xs text-stone-400 mb-3 truncate" title={fileName}><span aria-hidden>📄</span> {fileName}</div>}
                    <div className="h-3 rounded-full bg-stone-100 overflow-hidden mb-4"><div className="h-full bg-teal-500 transition-all" style={{ width: `${preparing ? (preparing.total ? (preparing.done / preparing.total) * 100 : 0) : (progress.total ? (progress.done / progress.total) * 100 : 0)}%` }} /></div>
                    <div className="flex flex-wrap gap-2 mb-4 text-sm">
                        <span className="px-3 py-1 rounded-lg font-medium" style={{ backgroundColor: 'var(--status-emerald-bg)', color: 'var(--status-emerald-text)' }}>✅ {tally.created} creados</span>
                        {tally.updated > 0 && <span className="px-3 py-1 rounded-lg bg-sky-50 text-sky-700 font-medium">↻ {tally.updated} actualizados</span>}
                        {tally.grouped > 0 && <span className="px-3 py-1 rounded-lg font-medium" style={{ backgroundColor: 'var(--status-sky-bg)', color: 'var(--status-sky-text)' }}>🔗 {tally.grouped} agrupados</span>}
                        {tally.skipped > 0 && <span className="px-3 py-1 rounded-lg bg-amber-50 text-amber-700 font-medium">⏭️ {tally.skipped} omitidos</span>}
                        {tally.failed > 0 && <span className="px-3 py-1 rounded-lg bg-rose-50 text-rose-700 font-medium">⚠️ {tally.failed} fallidos</span>}
                    </div>
                    {foldSummary && (
                        <div className="mb-4 px-3 py-2 rounded-lg text-xs" style={{ backgroundColor: 'var(--status-sky-bg)', color: 'var(--status-sky-text)', border: '1px solid var(--status-sky-border)' }}>
                            🔗 {foldSummary.folded} {foldSummary.folded === 1 ? 'fila de la misma persona se agrupó' : 'filas de la misma persona se agruparon'} en {foldSummary.people} {foldSummary.people === 1 ? 'persona ya presente en el lote' : 'personas ya presentes en el lote'}: en vez de crear duplicados, su actividad se sumó a la misma ficha. Sí se importaron — figuran como “agrupadas”, no como errores.
                        </div>
                    )}
                    {!importDone && <p className="text-xs text-stone-400 mb-4">Puede tardar unos minutos (cada fila se verifica y tokeniza). La importación avanza solo con esta pestaña abierta: si la cerrás o recargás, se frena{resumeUnsaved ? '' : ' y después podés reanudarla'}.</p>}
                    {!importDone && resumeUnsaved && <p className="text-xs text-amber-700 mb-4">Tu navegador no dejó guardar el progreso, así que esta importación no se podrá reanudar si recargás la página.</p>}
                    {(tally.skipped + tally.failed) > 0 && (
                        <div className="border border-stone-200 rounded-xl overflow-hidden mb-4">
                            <div className="bg-stone-50 px-3 py-2 text-xs uppercase tracking-wider text-stone-500 flex items-center justify-between"><span>Filas no importadas</span>{importDone && <button onClick={downloadErrors} className="text-teal-600 hover:underline normal-case tracking-normal">Descargar CSV</button>}</div>
                            <div className="max-h-64 overflow-y-auto">
                                {results.filter(r => r.status === 'skipped' || r.status === 'failed').map(r => (
                                    <div key={r.index} className="px-3 py-1.5 text-sm border-t border-stone-100">
                                        <div className="flex gap-2">
                                            <span className="text-stone-400 w-10 flex-shrink-0">#{r.index + 1}</span>
                                            <span className="font-medium text-stone-700 flex-1 min-w-0 truncate">{r.name}</span>
                                            <span className={`min-w-0 ${r.status === 'failed' ? 'text-rose-600' : 'text-amber-600'}`}>{r.message || r.status}</span>
                                        </div>
                                        {sourceRowText(r.index) && <div className="text-[11px] text-stone-400 truncate pl-12" title={sourceRowText(r.index)}>{sourceRowText(r.index)}</div>}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    {importDone && tally.grouped > 0 && (
                        <div className="border border-stone-200 rounded-xl overflow-hidden mb-4">
                            <div className="px-3 py-2 text-xs uppercase tracking-wider" style={{ backgroundColor: 'var(--status-sky-bg)', color: 'var(--status-sky-text)' }}>Agrupados ({tally.grouped}) — misma persona, su actividad se sumó a otra ficha del lote</div>
                            <div className="max-h-48 overflow-y-auto">
                                {results.filter(r => r.status === 'grouped').map(r => (
                                    <div key={r.index} className="px-3 py-1.5 text-sm border-t border-stone-100">
                                        <div className="flex gap-2">
                                            <span className="text-stone-400 w-10 flex-shrink-0">#{r.index + 1}</span>
                                            <span className="font-medium text-stone-700 flex-1 min-w-0 truncate">{r.name}</span>
                                            <span className="min-w-0 truncate" style={{ color: 'var(--status-sky-text)' }}>{r.message}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    {importDone && (tally.created + tally.updated) > 0 && (
                        <div className="border border-stone-200 rounded-xl overflow-hidden mb-4">
                            <div className="px-3 py-2 text-xs uppercase tracking-wider" style={{ backgroundColor: 'var(--status-emerald-bg)', color: 'var(--status-emerald-text)' }}>Registros creados ({tally.created}){tally.updated > 0 && ` y actualizados (${tally.updated})`} — revisalos</div>
                            <div className="max-h-72 overflow-y-auto">
                                {results.filter(r => r.status === 'created' || r.status === 'updated').map(r => (
                                    <div key={r.index} className="px-3 py-1.5 text-sm border-t border-stone-100">
                                        <div className="flex gap-2 items-center">
                                            <span className="text-stone-400 w-10 flex-shrink-0">#{r.index + 1}</span>
                                            <span className="flex-shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded"
                                                style={r.status === 'updated'
                                                    ? { backgroundColor: 'var(--status-sky-bg)', color: 'var(--status-sky-text)' }
                                                    : { backgroundColor: 'var(--status-emerald-bg)', color: 'var(--status-emerald-text)' }}>
                                                {r.status === 'updated' ? 'actualizado' : 'creado'}
                                            </span>
                                            <span className="font-medium text-stone-700 flex-1 truncate">{/^Fila \d+$/.test(r.name) ? <span className="italic text-stone-400">Sin nombre</span> : r.name}{r.status === 'updated' && r.message && <span className="text-stone-400 font-normal"> · {r.message}</span>}</span>
                                            {r.id
                                                ? <OpenProfileLink href={`/adopter/${encodeURIComponent(r.id)}`} className="flex-shrink-0" />
                                                : <span className="flex-shrink-0 text-stone-400">{r.status === 'updated' ? 'actualizado' : 'creado'}</span>}
                                        </div>
                                        {sourceRowText(r.index) && <div className="text-[11px] text-stone-400 truncate pl-12" title={sourceRowText(r.index)}>{sourceRowText(r.index)}</div>}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    {importDone && (
                        <div className="flex items-center justify-between gap-4">
                            <p className="text-xs text-stone-400">
                                {cancelled
                                    ? 'Cancelaste la importación. Lo ya creado quedó guardado — reanudá para crear las filas restantes (no duplica lo ya creado).'
                                    : 'Los posibles duplicados con registros existentes quedan marcados para revisar/unir en cada perfil. Reimportar la misma planilla vuelve a crear registros.'}
                            </p>
                            <div className="flex-shrink-0 flex items-center gap-2">
                                {cancelled && resumable && (
                                    <button onClick={() => resumeImport(resumable)} className="px-4 py-2 text-sm font-semibold text-white bg-amber-600 rounded-xl hover:bg-amber-700">Reanudar y completar</button>
                                )}
                                {tally.failed > 0 && resumable && (
                                    <button onClick={retryFailed} className="px-4 py-2 text-sm font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100" title="Reenvía solo las filas fallidas (no duplica lo ya creado). Muestra progreso y podés cancelar.">↻ Reintentar {tally.failed} fallida{tally.failed > 1 ? 's' : ''}</button>
                                )}
                                <button onClick={reset} className="px-5 py-2 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700">Importar otra planilla</button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

// One record row in the confirmation grid: checkbox + summary, expandable to edit.
/** sheetDedup.type_* key for each match type (step 3: translated). */
const MATCH_TYPE_KEYS: Record<string, string> = {
    identical: 'type_all',
    phone: 'type_phone', phone_suffix: 'type_phone', like_fallback_contact: 'type_phone',
    email: 'type_email', social: 'type_social', social_handle: 'type_social', id_number: 'type_document', address_word: 'type_address',
    name_full: 'type_name', name_word: 'type_name', name_phonetic: 'type_name', name_word_fuzzy: 'type_name', like_fallback_name: 'type_name',
};
function matchTypeLabels(types: string[], t: (k: string) => string): string {
    const labels = [...new Set(types.map(x => MATCH_TYPE_KEYS[x]).filter(Boolean))].map(k => t(`sheetDedup.${k}`));
    return labels.length ? labels.join(', ') : t('sheetDedup.type_data');
}
/** `t` with `{name}` placeholders filled. */
function tf(t: (k: string) => string, key: string, vars: Record<string, string | number>): string {
    let s = t(key);
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
}



/**
 * A match shown on a row. «verdict» comes only from matchImportRow; it is absent on
 * every Phase 1 / 1b match (the identical copy and its «también coincide» list).
 * Of those, only the one with matchTypes ['identical'] counts as the same person.
 */
type RowMatch = DuplicateMatch & { verdict?: 'same' | 'possible' };

// Shared match badge — used both in the confirm grid's inline sub-row (RowView)
// and the Duplicados triage list, so the ● Idéntico/○ Posible copy never drifts.
function MatchBadge({ match, isExact }: { match: RowMatch; isExact: boolean }) {
    const { t } = useLanguage();
    const identical = match.matchTypes?.includes('identical');
    const strong = identical || isExact;
    return (
        <span className={strong ? 'text-sky-800' : 'text-stone-600'}>
            {t(identical ? 'sheetDedup.badge_identical' : isExact ? 'sheetDedup.badge_exact' : 'sheetDedup.badge_possible')} <span className="font-semibold">{match.adopterName?.trim() || t('sheetDedup.no_name')}</span>
            <span className="text-stone-500"> · {identical ? t('sheetDedup.same_data') : tf(t, 'sheetDedup.matches_on', { fields: matchTypeLabels(match.matchTypes, t) })}</span>
        </span>
    );
}

// Shared «Sí, es la misma persona» / «No, es otra persona» / «Omitir» control (step 3: one way to
// ask) — same two call sites as MatchBadge. upsert = the same person (its data join the existing
// profile), create = someone else (a new profile). A 'review' action (weak match, unresolved
// default) highlights NONE of the three and shows an amber "⚠ Respondé" hint.
function ActionToggle({ action, onAction }: { action: RowAction; onAction: (a: RowAction) => void }) {
    const { t } = useLanguage();
    return (
        <div className="inline-flex flex-wrap items-center gap-1.5">
            {/* One line, never broken mid-phrase: the grid scrolls sideways on a phone (overflow-x-auto). */}
            <div className="inline-flex rounded-lg border border-stone-200 overflow-hidden">
                {(['upsert', 'create', 'skip'] as const).map(a => (
                    <button key={a} type="button" onClick={() => onAction(a)}
                        className={`px-2 py-0.5 whitespace-nowrap ${action === a ? 'bg-teal-600 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'}`}
                        title={t(a === 'upsert' ? 'sheetDedup.title_yes' : a === 'create' ? 'sheetDedup.title_no' : 'sheetDedup.title_skip')}>
                        {t(a === 'upsert' ? 'samePerson.yes' : a === 'create' ? 'samePerson.no' : 'sheetDedup.skip')}
                    </button>
                ))}
            </div>
            {action === 'review' && <span className="text-amber-600 text-xs font-semibold whitespace-nowrap">{t('sheetDedup.choose_hint')}</span>}
        </div>
    );
}

/** The activity (interaction) line + "más datos" expand for ONE record. Extracted
 *  from RowView so a grouped record (intra-spreadsheet dedup) can render N of them
 *  — one editable activity per source row — under a single shared identity. */
function ActivityBlock({ r, editingField, onEditCell, onChange, fieldsExpanded, onToggleFields, selected, label }: {
    r: { index: number; eff: MappedRow; built: ReturnType<typeof buildImportBody> };
    editingField: string | null; onEditCell: (field: string | null) => void;
    onChange: (p: Partial<MappedRow>) => void;
    fieldsExpanded?: boolean; onToggleFields?: () => void; selected: boolean; label?: string;
}) {
    const { eff, built } = r;
    const speciesVal = speciesOptionValue(eff.species);
    // A word we keep as written (e.g. «conejo») shows as «Otro: conejo» — the
    // screen says exactly what will be saved.
    const speciesSaved = normalizeSpecies(eff.species);
    const speciesKept = speciesVal === 'other' && speciesSaved && speciesSaved !== 'other' ? speciesSaved : null;
    const speciesLabel = speciesVal ? (speciesKept ? `Otro: ${speciesKept}` : SPECIES_OPTIONS.find(o => o.v === speciesVal)?.l ?? '—') : '—';
    const typeVal = normalizeRecordType(eff.recordType);
    const typeLabel = RECORD_TYPE_LABELS[typeVal] ?? typeVal;
    const ratingNorm = normalizeRating(eff.rating);
    const normDate = normalizeImportDate(eff.date);
    const dateUnparseable = !normDate && !!eff.date;
    const cellProps = (field: string) => ({
        active: editingField === field,
        onActivate: () => onEditCell(field),
        onDeactivate: () => onEditCell(null),
    });
    const [motivoExpanded, setMotivoExpanded] = useState(false);
    const isLongMotivo = (eff.details?.length ?? 0) > 120;
    const motivoEditing = editingField === 'details';
    return (
        <>
            <tr className={!selected ? 'opacity-40' : ''}>
                <td></td>
                <td colSpan={4} className="px-3 pb-2">
                    {label && <div className="text-[10px] uppercase tracking-wider text-stone-400 mb-1 pl-1">{label}</div>}
                    <div className="border-l-2 border-amber-200 bg-stone-50 rounded-r-lg px-3 py-2">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-stone-600">
                            <InlineCell {...cellProps('recordType')} inline kind="select" ariaLabel="Editar tipo"
                                value={typeVal} options={RECORD_TYPES.map(t => ({ value: t, label: RECORD_TYPE_LABELS[t] ?? t }))}
                                onCommit={v => onChange({ recordType: v })}
                                display={<span className="font-semibold text-stone-700">{typeLabel}</span>} />
                            <span>·</span>
                            <span aria-hidden>🐾</span>
                            <InlineCell {...cellProps('animalName')} inline kind="text" ariaLabel="Editar animal"
                                value={eff.animalName ?? ''} onCommit={v => onChange({ animalName: v })}
                                display={
                                    eff.animalName
                                        ? <span className="truncate max-w-[110px] inline-block align-bottom" title={eff.animalName}>{eff.animalName}</span>
                                        : <span className="text-stone-400">sin animal</span>
                                } />
                            <span>·</span>
                            <InlineCell {...cellProps('species')} inline kind="select" ariaLabel="Editar especie"
                                value={speciesVal} options={SPECIES_OPTIONS.map(o => ({ value: o.v, label: o.l }))}
                                onCommit={v => onChange({ species: v || undefined })}
                                display={speciesVal ? speciesLabel : <span className="text-stone-400">sin especie</span>} />
                            <span>·</span>
                            <InlineCell {...cellProps('rating')} inline kind="select" ariaLabel="Editar rating"
                                value={RATING_OPTIONS.includes(eff.rating ?? '') ? (eff.rating ?? '') : ''}
                                options={[{ value: '', label: '— (auto)' }, ...['1', '2', '3', '4', '5'].map(n => ({ value: n, label: `${n} ★` }))]}
                                onCommit={v => onChange({ rating: v || undefined })}
                                display={ratingNorm != null ? <span className="text-amber-700 font-medium">{'★'.repeat(ratingNorm)}</span> : <span className="text-stone-400">sin rating</span>} />
                            <span>·</span>
                            <InlineCell {...cellProps('date')} inline kind="date" ariaLabel="Editar fecha"
                                value={normDate ?? ''} onCommit={v => onChange({ date: v || undefined })}
                                display={
                                    normDate ? formatImportDate(normDate)
                                        : dateUnparseable ? <span className="text-amber-700">{eff.date} <span title={built.warnings.join(' ')}>⚠</span></span>
                                            : <span className="text-stone-400">sin fecha</span>
                                } />
                            <button type="button" onClick={onToggleFields} aria-expanded={!!fieldsExpanded}
                                className="ml-auto flex-shrink-0 text-teal-700 hover:underline">
                                {fieldsExpanded ? 'ocultar más datos' : 'más datos'}
                            </button>
                        </div>
                        <div className="mt-1.5 text-sm">
                            {motivoEditing ? (
                                <textarea autoFocus rows={3} defaultValue={eff.details ?? ''}
                                    aria-label="Editar motivo"
                                    onBlur={e => { onChange({ details: e.target.value || undefined }); onEditCell(null); }}
                                    onKeyDown={e => { if (e.key === 'Escape') onEditCell(null); }}
                                    placeholder="Motivo por el que se registra / notas"
                                    className="w-full border border-stone-200 rounded px-2 py-1 text-sm bg-white" />
                            ) : eff.details ? (
                                <div className="text-stone-700">
                                    <p className={`whitespace-pre-wrap cursor-text rounded px-1 -mx-1 ${motivoExpanded ? '' : 'line-clamp-2'}`}
                                        onClick={() => onEditCell('details')} title="Click para editar">
                                        {eff.details}
                                    </p>
                                    {isLongMotivo && (
                                        <button type="button" onClick={() => setMotivoExpanded(v => !v)} className="mt-0.5 text-xs text-teal-700 hover:underline">
                                            {motivoExpanded ? 'ver menos' : 'ver motivo completo'}
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <button type="button" onClick={() => onEditCell('details')} className="text-left text-stone-400 italic">
                                    — sin motivo (click para agregar)
                                </button>
                            )}
                        </div>
                    </div>
                </td>
            </tr>
            {fieldsExpanded && (
                <tr className={!selected ? 'opacity-40' : ''}>
                    <td></td>
                    <td colSpan={4} className="px-3 pb-2">
                        <div className="rounded-lg border border-stone-200 p-3 text-xs" style={{ backgroundColor: 'var(--surface-muted)' }}>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                <div>
                                    <label htmlFor={`obo-${r.index}`} className="block text-stone-400 uppercase tracking-wider text-[10px] mb-1">En nombre de</label>
                                    <input id={`obo-${r.index}`} type="text" value={eff.onBehalfOf ?? ''}
                                        onChange={e => onChange({ onBehalfOf: e.target.value || undefined })}
                                        className="w-full border border-stone-200 rounded px-2 py-1 text-sm bg-white" />
                                </div>
                                <div>
                                    <label htmlFor={`sex-${r.index}`} className="block text-stone-400 uppercase tracking-wider text-[10px] mb-1">Sexo</label>
                                    <input id={`sex-${r.index}`} type="text" value={eff.sex ?? ''}
                                        onChange={e => onChange({ sex: e.target.value || undefined })}
                                        className="w-full border border-stone-200 rounded px-2 py-1 text-sm bg-white" />
                                </div>
                                <div>
                                    <label htmlFor={`color-${r.index}`} className="block text-stone-400 uppercase tracking-wider text-[10px] mb-1">Color</label>
                                    <input id={`color-${r.index}`} type="text" value={eff.color ?? ''}
                                        onChange={e => onChange({ color: e.target.value || undefined })}
                                        className="w-full border border-stone-200 rounded px-2 py-1 text-sm bg-white" />
                                </div>
                                <div>
                                    <label htmlFor={`microchip-${r.index}`} className="block text-stone-400 uppercase tracking-wider text-[10px] mb-1">Microchip</label>
                                    <input id={`microchip-${r.index}`} type="text" value={eff.microchip ?? ''}
                                        onChange={e => onChange({ microchip: e.target.value || undefined })}
                                        className="w-full border border-stone-200 rounded px-2 py-1 text-sm bg-white" />
                                </div>
                                <div>
                                    <label htmlFor={`age-${r.index}`} className="block text-stone-400 uppercase tracking-wider text-[10px] mb-1">Edad</label>
                                    <input id={`age-${r.index}`} type="text" value={eff.age ?? ''}
                                        onChange={e => onChange({ age: e.target.value || undefined })}
                                        className="w-full border border-stone-200 rounded px-2 py-1 text-sm bg-white" />
                                </div>
                                <div>
                                    <label htmlFor={`neutered-${r.index}`} className="block text-stone-400 uppercase tracking-wider text-[10px] mb-1">Castrado/a</label>
                                    <select id={`neutered-${r.index}`} value={neuteredOptionValue(eff.neutered)}
                                        onChange={e => onChange({ neutered: e.target.value || undefined })}
                                        className="w-full border border-stone-200 rounded px-2 py-1 text-sm bg-white">
                                        <option value="">—</option>
                                        <option value="si">Sí</option>
                                        <option value="no">No</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                    </td>
                </tr>
            )}
        </>
    );
}

function RowView({ members, groupReason, onSplit, editingCell, onEditCell, onChange, match, otherMatches, onChooseMatch, action, onAction, failureByIndex, onToggleGroup, expanded, onToggleWhy, expandedFieldsRow, onToggleFields }: {
    members: Array<{ index: number; eff: MappedRow; built: ReturnType<typeof buildImportBody>; selected: boolean }>;
    // Why these rows are one person, and how to undo it (Revisar only).
    groupReason?: GroupReason | null; onSplit?: () => void;
    editingCell: { index: number; field: string } | null; onEditCell: (index: number, field: string | null) => void;
    onChange: (index: number, p: Partial<MappedRow>) => void;
    match?: RowMatch | null; action: RowAction; onAction: (a: RowAction) => void;
    // The other profiles this row also matches: «También coincide con …», each one openable or choosable.
    otherMatches?: RowMatch[]; onChooseMatch?: (m: RowMatch) => void;
    failureByIndex: Record<number, string>; onToggleGroup: () => void;
    // "Por qué" expansion on the match sub-row below (group-level, keyed to primary).
    expanded?: boolean; onToggleWhy?: () => void;
    // "Motivo / más campos" expand — per activity (keyed by each member's index).
    expandedFieldsRow: number | null; onToggleFields: (index: number) => void;
}) {
    const { t } = useLanguage();
    const primary = members[0];
    const grouped = members.length > 1;
    const { built, selected } = primary;
    // A group's profile carries every member's contacts — show what will be saved.
    const eff = grouped ? { ...primary.eff, ...mergedGroupContacts(members.map(m => m.eff)) } : primary.eff;
    const isExact = match ? (match.matchTypes?.includes('identical') || match.verdict === 'same') : false;
    const contactChips: Array<{ t: string; v: string }> = [
        ...eff.phones.map(v => ({ t: 'Tel', v })),
        ...eff.emails.map(v => ({ t: 'Email', v })),
        ...eff.socials.map(v => ({ t: 'Red', v })),
        ...eff.dnis.map(v => ({ t: 'Doc', v })),
        ...eff.addresses.map(v => ({ t: 'Dir', v })),
    ];
    const invalid = built.errors.length > 0;
    const primaryFailure = failureByIndex[primary.index];
    // Effective visibility shown to the reviewer: anonymous rows default público,
    // named rows default protegido, unless overridden per-row or in bulk.
    const isAnon = !eff.name?.trim();
    const isPublicEff = eff.isPublic ?? isAnon;
    // Identity cells edit the PRIMARY record, keyed against the lifted editingCell.
    const cellProps = (field: string) => ({
        active: editingCell?.index === primary.index && editingCell.field === field,
        onActivate: () => onEditCell(primary.index, field),
        onDeactivate: () => onEditCell(primary.index, null),
    });

    return (
        <>
            <tr className={`border-t border-stone-100 ${!selected ? 'opacity-40' : ''} ${(invalid || primaryFailure) ? 'bg-rose-50' : ''}`}>
                <td className="px-2 py-2 text-center"><input type="checkbox" checked={selected} onChange={onToggleGroup} aria-label="Seleccionar persona" /></td>
                <td className="px-2 py-2 text-right text-stone-400 text-xs tabular-nums whitespace-nowrap align-top">{primary.index + 1}</td>
                <td className="px-3 py-2 font-medium text-stone-800">
                    <InlineCell {...cellProps('name')} kind="text" ariaLabel="Editar nombre"
                        value={eff.name} onCommit={v => { for (const m of members) onChange(m.index, { name: v }); }}
                        display={
                            /* Empty name is allowed (min-identifier: name OR contact). A
                               nameless-but-valid row shows the muted "Sin nombre" fallback
                               (matching the rest of the app), NOT the red "falta" — that red
                               error label is reserved for a row that is actually invalid
                               (no name AND no contact). */
                            eff.name
                                ? <span className="block truncate max-w-[150px]" title={eff.name}>{eff.name}</span>
                                : <span className={`italic ${invalid ? 'text-rose-500' : 'text-stone-400'}`}>{invalid ? 'falta' : 'Sin nombre'}</span>
                        } />
                </td>
                <td className="px-3 py-2 align-top">
                    {contactChips.length === 0 && eff.combinedContacts.length === 0 ? (
                        <span className="text-stone-400">—</span>
                    ) : (
                        <div className="flex flex-wrap gap-1 max-w-[210px]">
                            {contactChips.map((c, i) => (
                                <span key={i} className="inline-flex items-center gap-1 max-w-full text-xs bg-stone-100 rounded px-1.5 py-0.5" title={`${c.t}: ${c.v}`}>
                                    <span className="text-[9px] uppercase font-semibold text-stone-400 flex-shrink-0">{c.t}</span>
                                    <span className="text-stone-700 truncate">{c.v}</span>
                                </span>
                            ))}
                            {eff.combinedContacts.length > 0 && (
                                <span className="inline-flex items-center text-indigo-600 self-center" title="se separará al importar">
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                                        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                                        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                                    </svg>
                                </span>
                            )}
                        </div>
                    )}
                </td>
                <td className="px-3 py-2">
                    <InlineCell {...cellProps('isPublic')} kind="select" ariaLabel="Editar visibilidad"
                        value={isPublicEff ? 'public' : 'protected'}
                        options={[{ value: 'public', label: 'Público' }, { value: 'protected', label: 'Protegido' }]}
                        onCommit={v => onChange(primary.index, { isPublic: v === 'public' })}
                        display={
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                                style={isPublicEff
                                    ? { backgroundColor: 'var(--status-sky-bg)', color: 'var(--status-sky-text)' }
                                    : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-muted)' }}>
                                {isPublicEff ? 'Público' : 'Protegido'}
                            </span>
                        } />
                    {grouped && (
                        <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded"
                            style={{ backgroundColor: 'var(--status-sky-bg)', color: 'var(--status-sky-text)' }}>
                            🔗 {members.length} actividades{groupReason ? ` · ${GROUP_REASON_LABEL[groupReason]}` : ''}
                        </span>
                    )}
                    {grouped && onSplit && (
                        <button type="button" onClick={onSplit} data-testid="split-group"
                            className="ml-2 text-[10px] text-stone-500 underline hover:text-stone-700" title="No es la misma persona: importar cada fila como su propia ficha">
                            Separar
                        </button>
                    )}
                </td>
            </tr>
            {/* One editable activity line per grouped member (intra-spreadsheet dedup):
                a single identity above, its N activities stacked here. For an ungrouped
                record `members` is a singleton, so this renders exactly one line. */}
            {members.map((m, k) => (
                <ActivityBlock key={m.index} r={m}
                    editingField={editingCell?.index === m.index ? editingCell.field : null}
                    onEditCell={f => onEditCell(m.index, f)}
                    onChange={p => onChange(m.index, p)}
                    fieldsExpanded={expandedFieldsRow === m.index}
                    onToggleFields={() => onToggleFields(m.index)}
                    selected={selected}
                    label={grouped ? `Actividad ${k + 1} · fila #${m.index + 1}` : undefined} />
            ))}
            {match && (
                <>
                    <tr className={!selected ? 'opacity-40' : ''}>
                        <td></td>
                        <td colSpan={4} className="px-3 pb-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs bg-sky-50 border border-stone-200 rounded-lg px-2.5 py-1.5">
                                {onToggleWhy && (
                                    <button type="button" onClick={onToggleWhy}
                                        aria-expanded={expanded} aria-label={t('sheetDedup.why')}
                                        className="text-stone-400 hover:text-stone-600 flex-shrink-0 w-4 text-center">{expanded ? '▾' : '▸'}</button>
                                )}
                                <MatchBadge match={match} isExact={isExact} />
                                <OpenProfileLink href={`/adopter/${encodeURIComponent(match.adopterId)}`} />
                                <div className="ml-auto"><ActionToggle action={action} onAction={onAction} /></div>
                                {otherMatches && otherMatches.length > 0 && (
                                    <div className="basis-full flex flex-wrap items-center gap-x-3 gap-y-1 pt-1.5 mt-0.5 border-t border-stone-200" data-testid="sheet-also-matches">
                                        <span className="text-stone-500">{t('sheetDedup.also_matches')}</span>
                                        {otherMatches.map(o => (
                                            <span key={o.adopterId} className="inline-flex items-center gap-2" data-testid="sheet-also-match">
                                                <span className="font-semibold text-stone-700">{o.adopterName?.trim() || t('sheetDedup.no_name')}</span>
                                                <OpenProfileLink href={`/adopter/${encodeURIComponent(o.adopterId)}`} />
                                                {onChooseMatch && (
                                                    <button type="button" onClick={() => onChooseMatch(o)} className="text-teal-700 hover:underline" data-testid="sheet-also-match-choose">{t('sheetDedup.choose_this')}</button>
                                                )}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </td>
                    </tr>
                    {expanded && (
                        <tr className={!selected ? 'opacity-40' : ''}>
                            <td></td>
                            <td colSpan={4} className="px-3 pb-2">
                                {/* What matches and what doesn't, field by field (Jon,
                                    2026-10-25) — the same card as every "same person?" screen. */}
                                <div className="max-w-xl">
                                    <MatchCompare
                                        bare
                                        adopterId={match.adopterId}
                                        matchTypes={match.matchTypes}
                                        profileName={match.adopterName ?? ''}
                                        score={match.relevancePercent}
                                        source={{ kind: 'sheet', name: eff.name, entries: [
                                            ...eff.phones.map(value => ({ type: 'phone', value })),
                                            ...eff.emails.map(value => ({ type: 'email', value })),
                                            ...eff.socials.map(value => ({ type: 'social', value })),
                                            ...eff.dnis.map(value => ({ type: 'id', value })),
                                            ...eff.addresses.map(value => ({ type: 'address', value })),
                                        ] }}
                                        t={t}
                                    />
                                </div>
                            </td>
                        </tr>
                    )}
                </>
            )}
            {/* Errors/warnings/import-failures — one thin sub-row per member that has
                an issue (styled like the duplicate-match sub-row above). */}
            {members.map(m => {
                const f = failureByIndex[m.index];
                const inv = m.built.errors.length > 0;
                const warn = m.built.warnings.length > 0;
                if (!inv && !warn && !f) return null;
                return (
                    <tr key={`err-${m.index}`} className={!selected ? 'opacity-40' : ''}>
                        <td></td>
                        <td colSpan={4} className="px-3 pb-2">
                            <div className={`text-xs space-y-0.5 rounded-lg px-2.5 py-1.5 border ${(inv || f) ? 'bg-rose-50 border-rose-100' : 'bg-amber-50 border-amber-200'}`}>
                                {inv && <div className="text-rose-600">{m.built.errors.join(' ')}</div>}
                                {f && <div className="text-rose-700 font-medium">✗ Falló al importar: {f} — corregí el campo y reintentá.</div>}
                                {warn && <div className="text-amber-700">{m.built.warnings.join(' ')} Corregí la fecha/rating arriba, o dejá el registro así (se importa igual).</div>}
                            </div>
                        </td>
                    </tr>
                );
            })}
        </>
    );
}

/** The record grid: header + scrollable table body of `RowView` rows. Shared by
 *  BOTH the Revisar (confirm) step — all `filtered` rows — and the Duplicados
 *  (dedup) step — only `matchedRows` — so a record renders identically (same
 *  fields, same match sub-row, same "por qué" panel) regardless of which step
 *  it's viewed from. Kept as a top-level component (not a closure defined inside
 *  SpreadsheetImportWizard's render) so its identity is stable across renders —
 *  a fresh function identity every render would remount every `RowView`/`InlineCell`
 *  underneath, dropping in-progress edits. */
function RecordGrid({
    rows, editingCell, onEditCell, matches, otherMatches, onChooseMatch, rowAction, onAction,
    failureByIndex, onSetSelected, onChange, expandedMatchRow, onToggleWhy,
    expandedFieldsRow, onToggleFields,
    onRatingAll, onVisibilityAll, onRecordTypeAll, groupOf, onSplitGroup,
}: {
    rows: Array<{ index: number; eff: MappedRow; built: ReturnType<typeof buildImportBody>; selected: boolean }>;
    editingCell: { index: number; field: string } | null;
    onEditCell: (index: number, field: string | null) => void;
    matches: Record<number, RowMatch | null>;
    otherMatches: Record<number, RowMatch[]>;
    onChooseMatch: (index: number, m: RowMatch) => void;
    rowAction: Record<number, RowAction>;
    onAction: (index: number, a: RowAction) => void;
    failureByIndex: Record<number, string>;
    onSetSelected: (indices: number[], selected: boolean) => void;
    onChange: (index: number, p: Partial<MappedRow>) => void;
    expandedMatchRow: number | null;
    onToggleWhy: (index: number) => void;
    // "Motivo / más campos" expand — same one-row-at-a-time pattern as the match
    // "por qué" expand above (expandedMatchRow/onToggleWhy).
    expandedFieldsRow: number | null;
    onToggleFields: (index: number) => void;
    // Bulk "a todos" header selects — same global effect (applies to every parsed
    // row, not just `rows`) in both steps, matching the pre-existing behavior.
    onRatingAll: (rating: string) => void;
    onVisibilityAll: (isPublic: boolean) => void;
    onRecordTypeAll: (recordType: string) => void;
    // Revisar step: rows of the same person (see personGroups) collapse into ONE
    // record showing N stacked activities — matching the import-time fold.
    groupOf?: Map<number, { key: number; reason: GroupReason | null; members: number[] }>;
    onSplitGroup?: (key: number) => void;
}) {
    // Group the same person's rows into one record with N activities; ungrouped ⇒
    // each row is its own singleton group.
    const groups: Array<typeof rows> = groupOf ? (() => {
        const byKey = new Map<number, typeof rows>();
        const order: Array<typeof rows> = [];
        for (const r of rows) {
            const key = groupOf.get(r.index)?.key ?? r.index;
            const existing = byKey.get(key);
            if (existing) { existing.push(r); }
            else { const grp = [r]; byKey.set(key, grp); order.push(grp); }
        }
        return order;
    })() : rows.map(r => [r]);
    return (
        <div className="border border-stone-200 rounded-xl overflow-hidden">
            {/* Bulk "a todos" bar — always visible (desktop + mobile), since the table
                header that used to hold these is hidden on mobile. */}
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-stone-200 bg-stone-50 text-[11px] text-stone-500">
                <SelectAllToggle rows={rows} onSetSelected={onSetSelected} />
                <span className="uppercase tracking-wider">Aplicar a todos:</span>
                <select value="" onChange={e => { if (e.target.value) onVisibilityAll(e.target.value === 'public'); }}
                    className="normal-case font-normal border border-stone-200 rounded px-1 py-0.5 bg-white text-stone-600" title="Asignar visibilidad a todos los registros">
                    <option value="">Visibilidad…</option>
                    <option value="public">Todos públicos</option>
                    <option value="protected">Todos protegidos</option>
                </select>
                <select value="" onChange={e => { if (e.target.value) onRatingAll(e.target.value === 'clear' ? '' : e.target.value); }}
                    className="normal-case font-normal border border-stone-200 rounded px-1 py-0.5 bg-white text-stone-600" title="Asignar un rating a todos los registros">
                    <option value="">Rating…</option>
                    {['1', '2', '3', '4', '5'].map(n => <option key={n} value={n}>{n} ★ a todos</option>)}
                    <option value="clear">Limpiar rating</option>
                </select>
                <select value="" onChange={e => { if (e.target.value) onRecordTypeAll(e.target.value === 'clear' ? '' : e.target.value); }}
                    className="normal-case font-normal border border-stone-200 rounded px-1 py-0.5 bg-white text-stone-600" title="Asignar un tipo a todos los registros" data-testid="bulk-record-type">
                    <option value="">Tipo…</option>
                    {RECORD_TYPES.map(t => <option key={t} value={t}>{RECORD_TYPE_LABELS[t] ?? t} a todos</option>)}
                    <option value="clear">Volver al tipo de la planilla</option>
                </select>
            </div>
            <div className="import-grid-scroll max-h-[420px] overflow-y-auto overflow-x-auto">
                <table className="import-grid w-full text-sm">
                    <thead className="bg-stone-50 text-stone-500 text-xs uppercase tracking-wider sticky top-0">
                        <tr>
                            <th className="px-2 py-2"></th>
                            <th className="px-2 py-2 text-right font-normal text-stone-400">#</th>
                            <th className="text-left px-3 py-2">Nombre</th>
                            <th className="text-left px-3 py-2">Contacto</th>
                            {/* Bulk "a todos" selects moved OUT of this header into the bar
                                above the table — the header is display:none on mobile (grid
                                linearization), so they'd be unreachable there. */}
                            <th className="text-left px-3 py-2">Visibilidad</th>
                        </tr>
                    </thead>
                    <tbody>
                        {groups.map(members => {
                            const primary = members[0];
                            const match = primary.index in matches ? matches[primary.index] : undefined;
                            return (
                                <RowView key={primary.index} members={members}
                                    groupReason={groupOf?.get(primary.index)?.reason ?? null}
                                    onSplit={onSplitGroup && members.length > 1 ? () => onSplitGroup(groupOf?.get(primary.index)?.key ?? primary.index) : undefined}
                                    editingCell={editingCell}
                                    onEditCell={onEditCell}
                                    onChange={onChange}
                                    match={match}
                                    otherMatches={match ? otherMatches[primary.index] : undefined}
                                    onChooseMatch={m => onChooseMatch(primary.index, m)}
                                    action={rowAction[primary.index] ?? 'create'}
                                    onAction={a => onAction(primary.index, a)}
                                    failureByIndex={failureByIndex}
                                    onToggleGroup={() => onSetSelected(members.map(m => m.index), !primary.selected)}
                                    expanded={expandedMatchRow === primary.index}
                                    onToggleWhy={match ? () => onToggleWhy(primary.index) : undefined}
                                    expandedFieldsRow={expandedFieldsRow}
                                    onToggleFields={onToggleFields}
                                />
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

/** One checkbox for every row shown (the current filter): ticks them all, or —
 *  when they all are — unticks them all. Mixed shows as indeterminate. */
function SelectAllToggle({ rows, onSetSelected }: {
    rows: Array<{ index: number; selected: boolean }>;
    onSetSelected: (indices: number[], selected: boolean) => void;
}) {
    const ref = useRef<HTMLInputElement>(null);
    const selected = rows.filter(r => r.selected).length;
    const all = rows.length > 0 && selected === rows.length;
    useEffect(() => { if (ref.current) ref.current.indeterminate = selected > 0 && !all; }, [selected, all]);
    return (
        <label className="inline-flex items-center gap-1.5 mr-2 normal-case text-stone-600 cursor-pointer">
            <input ref={ref} type="checkbox" checked={all} disabled={rows.length === 0} data-testid="select-all-rows"
                onChange={() => onSetSelected(rows.map(r => r.index), !all)} aria-label="Seleccionar todos los registros mostrados" />
            Todos ({selected.toLocaleString('es-AR')}/{rows.length.toLocaleString('es-AR')})
        </label>
    );
}

/** One click-to-edit spreadsheet cell. Display mode is a static button (cheap to
 *  render across hundreds of rows); edit mode renders the live control ONLY for
 *  the single active cell (lifted `editingCell` state in the parent guarantees
 *  at most one control exists in the DOM at a time — see SpreadsheetImportWizard). */
function InlineCell({ active, onActivate, onDeactivate, value, onCommit, kind, options, ariaLabel, display, inline }: {
    active: boolean; onActivate: () => void; onDeactivate: () => void;
    value: string; onCommit: (v: string) => void; kind: 'text' | 'select' | 'date';
    options?: Array<{ value: string; label: string }>; ariaLabel: string; display: React.ReactNode;
    // `inline`: auto-width chip for the horizontal interaction line (a flex-wrap
    // row). The default (`block w-full`) fills a table-cell column in the
    // identity grid — but inside a flex row a full-width child forces every
    // sibling onto its own line (the vertical-stacking bug).
    inline?: boolean;
}) {
    const [draft, setDraft] = useState(value);
    // Re-seed the draft whenever this cell becomes the active one (or the
    // underlying value changes while inactive), so stale text never lingers.
    useEffect(() => { if (active) setDraft(value); }, [active, value]);
    // Escape must discard, not commit. Both the Enter and Escape paths exit via
    // blur (rather than calling onDeactivate directly) so the commit logic lives
    // in ONE place regardless of which path triggered it; the skip flag tells
    // that shared blur handler to discard instead of commit.
    const skipCommit = useRef(false);
    const commitOnBlur = () => {
        if (!skipCommit.current && draft !== value) onCommit(draft);
        skipCommit.current = false;
        onDeactivate();
    };

    if (!active) {
        return (
            <button type="button" onClick={onActivate} aria-label={ariaLabel}
                className={`text-left hover:bg-stone-100 rounded px-1 -mx-1 ${inline ? 'inline-block align-bottom w-auto max-w-full' : 'block w-full'}`}>
                {display}
            </button>
        );
    }

    if (kind === 'select') {
        return (
            <select autoFocus aria-label={ariaLabel} value={draft}
                onChange={e => { onCommit(e.target.value); onDeactivate(); }}
                onBlur={onDeactivate}
                className={`border border-stone-200 rounded px-1 py-0.5 text-sm bg-white ${inline ? 'w-auto' : 'w-full'}`}>
                {options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
        );
    }

    return (
        <input autoFocus aria-label={ariaLabel} type={kind === 'date' ? 'date' : 'text'} value={draft}
            onChange={e => setDraft(e.target.value)}
            onBlur={commitOnBlur}
            onKeyDown={e => {
                if (e.key === 'Enter') e.currentTarget.blur();
                else if (e.key === 'Escape') { skipCommit.current = true; e.currentTarget.blur(); }
            }}
            className={`border border-stone-200 rounded px-1 py-0.5 text-sm bg-white ${inline ? 'w-auto max-w-[150px]' : 'w-full'}`} />
    );
}
