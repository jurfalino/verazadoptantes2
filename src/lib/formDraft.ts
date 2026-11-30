'use client';

/**
 * Form drafts in the browser: a half-filled form survives the phone closing
 * the tab (Android does this while the camera or gallery is open), a reload,
 * or leaving and coming back within 7 days. Rules: `src/domain/formDraft.ts`.
 *
 * - Typed fields → localStorage, written synchronously on every change, so the
 *   last keystroke before «+ Agregar Foto» is already stored when the camera opens.
 * - Photos → IndexedDB (a few hundred KB each would overflow localStorage's
 *   shared quota). Not the Cache API: public/sw.js deletes every cache it
 *   doesn't know on each deploy.
 *
 * `useFormDraft`:
 * - restores only AFTER mount (never in a useState initializer — the hydration
 *   trap in ImportWizard, 2026-10-22) and writes nothing until the restore has
 *   finished;
 * - binds the draft to the account signed in when the page loaded: a session
 *   that later changes (another account signs in in another tab) or drops (a
 *   failed session refetch on a weak network) never moves the draft or stops
 *   the saving;
 * - writes nothing until the person changes something, so a visit that only
 *   looks (or opens the form with content of its own, e.g. from the share
 *   sheet) never overwrites or erases the stored draft;
 * - sweeps expired drafts of every form and account, so «7 days» is true.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { draftFields, formDraftKey, isDraftFresh, isUntouched } from '@/domain/formDraft';
import { resolveErrorId } from '@/lib/clientErrorReporter';

const KEY_PREFIX = 'form-draft:';
const DB_NAME = 'form-drafts';
const STORE = 'photos';
/** A blocked or stuck IndexedDB must not hold the form hostage: give up and carry on without photos. */
const IDB_TIMEOUT_MS = 3000;

function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('indexedDB.open timed out')), IDB_TIMEOUT_MS);
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
        req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
        req.onerror = () => { clearTimeout(timer); reject(req.error ?? new Error('indexedDB.open failed')); };
        req.onblocked = () => { clearTimeout(timer); reject(new Error('indexedDB.open blocked')); };
    });
}

async function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest | void): Promise<T | undefined> {
    const db = await openDb();
    try {
        return await new Promise<T | undefined>((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const req = run(tx.objectStore(STORE));
            tx.oncomplete = () => resolve(req ? (req.result as T) : undefined);
            tx.onerror = () => reject(tx.error ?? new Error('indexedDB transaction failed'));
            tx.onabort = () => reject(tx.error ?? new Error('indexedDB transaction aborted'));
        });
    } finally {
        db.close();
    }
}

const hasIdb = () => typeof indexedDB !== 'undefined';

async function readDraftPhotos(key: string): Promise<string[]> {
    if (!hasIdb()) return [];
    const v = await idb<unknown>('readonly', s => s.get(key));
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

async function writeDraftPhotos(key: string, photos: string[]): Promise<void> {
    if (!hasIdb()) return;
    await idb('readwrite', s => (photos.length ? s.put(photos, key) : s.delete(key)));
}

async function deleteDraftPhotos(key: string): Promise<void> {
    if (!hasIdb()) return;
    await idb('readwrite', s => s.delete(key));
}

interface StoredFields { savedAt: number; fields: unknown }

function readStoredFields(key: string): StoredFields | null {
    try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) as StoredFields : null;
    } catch {
        // SSR-safe storage read (allowed by CLAUDE.md): blocked storage or a
        // corrupt value reads as "no draft".
        return null;
    }
}

/**
 * Deletes every expired draft, of any form and account: fields in localStorage,
 * and photos in IndexedDB whose fields are expired or gone (photos are only
 * ever stored while their fields entry exists).
 */
async function sweepExpiredDrafts(now: number): Promise<void> {
    const live = new Set<string>();
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (!k?.startsWith(KEY_PREFIX)) continue;
        const stored = readStoredFields(k);
        if (stored && isDraftFresh(stored.savedAt, now)) live.add(k);
        else window.localStorage.removeItem(k);
    }
    if (!hasIdb()) return;
    const keys = (await idb<IDBValidKey[]>('readonly', s => s.getAllKeys())) ?? [];
    const dead = keys.filter((k): k is string => typeof k === 'string' && !live.has(k));
    if (dead.length) await idb('readwrite', s => { for (const k of dead) s.delete(k); });
}

export interface FormDraftOptions<T extends object> {
    /** Stable form name, e.g. 'animal-new'. */
    form: string;
    /** What this form is for, when it can be opened for different things (e.g. a request id). */
    context: string | null;
    empty: T;
    /** Fields that only take some values; a stored value outside them is not restored. */
    allowed?: Partial<Record<keyof T, readonly unknown[]>>;
    fields: T;
    photos: string[];
    /** False when the page opened with its own content (e.g. from the share sheet): don't restore over it. */
    restore: boolean;
    /** False while what's on screen isn't the person's own typing (e.g. read from a post): store nothing. */
    save: boolean;
    /**
     * Puts a found draft into the form. Called inside the restore step, so the
     * form state and «ready» land in the same render — the save effects never
     * see the empty form in between.
     */
    onRestore: (fields: T, photos: string[]) => void;
}

export interface FormDraft {
    /** True from the moment a stored draft was put back into the form, until discarded or cleared. */
    restored: boolean;
    /** «Empezar de nuevo»: forget the stored draft; new typing starts a new one. */
    discard: () => void;
    /** After a successful save: forget the draft and store nothing more from this page. */
    clear: () => void;
}

export function useFormDraft<T extends object>(o: FormDraftOptions<T>): FormDraft {
    const { data: session } = useSession();
    // Bound to the first account seen on this page, for the page's whole life.
    const owner = useRef<string | null>(null);
    if (!owner.current && session?.user?.id) owner.current = session.user.id;
    const key = owner.current ? formDraftKey(o.form, owner.current, o.context) : null;

    const [restored, setRestored] = useState(false);
    const [ready, setReady] = useState(false);
    const done = useRef(false);
    /** What was on screen when the draft became ready: nothing is written until it changes. */
    const baseline = useRef<{ fields: string; photos: string[] } | null>(null);
    const changed = useRef(false);
    const latest = useRef({ fields: o.fields, photos: o.photos });
    latest.current = { fields: o.fields, photos: o.photos };
    const static_ = useRef({ empty: o.empty, allowed: o.allowed, restore: o.restore });
    const onRestoreRef = useRef(o.onRestore);
    onRestoreRef.current = o.onRestore;

    // Each kind of storage failure is reported once per page (with an errorId in
    // the logs); the form keeps working in memory either way.
    const reported = useRef(new Set<string>());
    const report = useCallback((e: unknown, op: string) => {
        if (reported.current.has(op)) return;
        reported.current.add(op);
        resolveErrorId(e, `formDraft:${o.form}:${op}`);
    }, [o.form]);

    // Restore once the account is known. Until then nothing is written.
    useEffect(() => {
        if (ready || !key) return;
        let live = true;
        (async () => {
            const { empty, allowed, restore } = static_.current;
            let fields = empty;
            let photos: string[] = [];
            if (restore) {
                const stored = readStoredFields(key);
                if (stored && isDraftFresh(stored.savedAt, Date.now())) {
                    fields = draftFields(stored.fields, empty, allowed);
                    photos = await readDraftPhotos(key).catch((e: unknown) => { report(e, 'read-photos'); return []; });
                }
            }
            if (!live) return;
            const something = !isUntouched(fields, empty) || photos.length > 0;
            // Never over what the person already started typing in the meantime.
            const untouchedNow = isUntouched(latest.current.fields, empty) && latest.current.photos.length === 0;
            if (something && untouchedNow) {
                onRestoreRef.current(fields, photos);
                baseline.current = { fields: JSON.stringify(fields), photos };
                setRestored(true);
            } else {
                baseline.current = { fields: JSON.stringify(latest.current.fields), photos: latest.current.photos };
            }
            setReady(true);
            sweepExpiredDrafts(Date.now()).catch((e: unknown) => report(e, 'sweep'));
        })();
        return () => { live = false; };
    }, [key, ready, report]);

    const shouldWrite = (fields: T, photos: string[]): boolean => {
        if (!ready || done.current || !key || !o.save) return false;
        if (!changed.current) {
            const b = baseline.current;
            if (b && b.fields === JSON.stringify(fields) && b.photos === photos) return false;
            changed.current = true;
        }
        return true;
    };

    // Typed fields: synchronously on every change.
    useEffect(() => {
        if (!shouldWrite(o.fields, o.photos)) return;
        try {
            if (isUntouched(o.fields, o.empty) && o.photos.length === 0) window.localStorage.removeItem(key!);
            else window.localStorage.setItem(key!, JSON.stringify({ savedAt: Date.now(), fields: o.fields }));
        } catch (e) {
            report(e, 'write-fields');
        }
        // shouldWrite reads the same inputs listed here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, key, o.save, o.fields, o.photos, o.empty, report]);

    // Photos: when the set changes.
    const lastPhotos = useRef<string[] | null>(null);
    useEffect(() => {
        if (!shouldWrite(o.fields, o.photos) || lastPhotos.current === o.photos) return;
        lastPhotos.current = o.photos;
        writeDraftPhotos(key!, o.photos).catch((e: unknown) => report(e, 'write-photos'));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, key, o.save, o.photos, report]);

    const forget = useCallback(() => {
        if (!key) return;
        try { window.localStorage.removeItem(key); } catch (e) { report(e, 'delete-fields'); }
        deleteDraftPhotos(key).catch((e: unknown) => report(e, 'delete-photos'));
    }, [key, report]);

    const discard = useCallback(() => {
        setRestored(false);
        forget();
        // The emptied form becomes the new starting point.
        baseline.current = null;
        changed.current = true;
        lastPhotos.current = null;
    }, [forget]);
    const clear = useCallback(() => { done.current = true; setRestored(false); forget(); }, [forget]);

    return { restored, discard, clear };
}
