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
 * `useFormDraft` restores only AFTER mount (never in a useState initializer —
 * see the hydration trap in ImportWizard, 2026-10-22) and writes nothing until
 * the restore attempt has finished, so an empty first render can never
 * overwrite the stored draft.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { draftFields, formDraftKey, isDraftFresh, isUntouched } from '@/domain/formDraft';
import { resolveErrorId } from '@/lib/clientErrorReporter';

const DB_NAME = 'form-drafts';
const STORE = 'photos';

function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('indexedDB.open failed'));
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

function hasIdb(): boolean {
    return typeof indexedDB !== 'undefined';
}

export async function readDraftPhotos(key: string): Promise<string[]> {
    if (!hasIdb()) return [];
    const v = await idb<unknown>('readonly', s => s.get(key));
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

export async function writeDraftPhotos(key: string, photos: string[]): Promise<void> {
    if (!hasIdb()) return;
    await idb('readwrite', s => (photos.length ? s.put(photos, key) : s.delete(key)));
}

export async function deleteDraftPhotos(key: string): Promise<void> {
    if (!hasIdb()) return;
    await idb('readwrite', s => s.delete(key));
}

interface StoredFields { savedAt: number; fields: unknown }

function readStoredFields(key: string): StoredFields | null {
    try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) as StoredFields : null;
    } catch {
        // Storage blocked (private mode) or a corrupt value: same as no draft.
        return null;
    }
}

export interface FormDraftOptions<T extends object> {
    /** Stable form name, e.g. 'animal-new'. */
    form: string;
    /** What this form is for, when it can be opened for different things (e.g. a request id). */
    context: string | null;
    empty: T;
    fields: T;
    photos: string[];
    /** False when the page opened with its own content (e.g. from the share sheet): don't restore over it. */
    restore: boolean;
    /** False while the fields on screen aren't this form's (e.g. a litter review): store nothing. */
    save: boolean;
    /**
     * Puts a found draft into the form. Called inside the restore step, so the
     * form state and «ready» land in the same render — the save effects never
     * see the empty form in between and never erase the draft they just found.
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
    const { data: session, status } = useSession();
    const userId = session?.user?.id ?? null;
    const key = userId ? formDraftKey(o.form, userId, o.context) : null;

    const [restored, setRestored] = useState(false);
    const [ready, setReady] = useState(false);
    const done = useRef(false);
    const reported = useRef(false);
    const latest = useRef({ fields: o.fields, photos: o.photos });
    latest.current = { fields: o.fields, photos: o.photos };
    const emptyRef = useRef(o.empty);
    const restoreRef = useRef(o.restore);
    const onRestoreRef = useRef(o.onRestore);
    onRestoreRef.current = o.onRestore;

    const report = useCallback((e: unknown, op: string) => {
        if (reported.current) return;
        reported.current = true;
        resolveErrorId(e, `formDraft:${o.form}:${op}`);
    }, [o.form]);

    // Restore once, when the account is known.
    useEffect(() => {
        if (ready || status === 'loading') return;
        if (!key || !restoreRef.current) { setReady(true); return; }
        let live = true;
        (async () => {
            const stored = readStoredFields(key);
            const fresh = !!stored && isDraftFresh(stored.savedAt, Date.now());
            if (stored && !fresh) {
                try { window.localStorage.removeItem(key); } catch { /* blocked storage: nothing stored either */ }
            }
            let photos: string[] = [];
            if (fresh) {
                photos = await readDraftPhotos(key).catch((e: unknown) => { report(e, 'read-photos'); return []; });
            } else {
                await deleteDraftPhotos(key).catch((e: unknown) => report(e, 'expire-photos'));
            }
            if (!live) return;
            const fields = fresh ? draftFields(stored!.fields, emptyRef.current) : emptyRef.current;
            const something = !isUntouched(fields, emptyRef.current) || photos.length > 0;
            // Never over what the person already started typing in the meantime.
            const untouchedNow = isUntouched(latest.current.fields, emptyRef.current) && latest.current.photos.length === 0;
            if (something && untouchedNow) {
                onRestoreRef.current(fields, photos);
                setRestored(true);
            }
            setReady(true);
        })();
        return () => { live = false; };
    }, [key, status, ready, report]);

    // Typed fields: synchronously on every change.
    useEffect(() => {
        if (!ready || done.current || !key || !o.save) return;
        try {
            if (isUntouched(o.fields, o.empty) && o.photos.length === 0) window.localStorage.removeItem(key);
            else window.localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), fields: o.fields }));
        } catch (e) {
            report(e, 'write-fields');
        }
    }, [ready, key, o.save, o.fields, o.photos.length, o.empty, report]);

    // Photos: when the set changes.
    useEffect(() => {
        if (!ready || done.current || !key || !o.save) return;
        writeDraftPhotos(key, o.photos).catch((e: unknown) => report(e, 'write-photos'));
    }, [ready, key, o.save, o.photos, report]);

    const forget = useCallback(() => {
        if (!key) return;
        try { window.localStorage.removeItem(key); } catch { /* blocked storage: nothing stored either */ }
        deleteDraftPhotos(key).catch((e: unknown) => report(e, 'delete-photos'));
    }, [key, report]);

    const discard = useCallback(() => { setRestored(false); forget(); }, [forget]);
    const clear = useCallback(() => { done.current = true; setRestored(false); forget(); }, [forget]);

    return { restored, discard, clear };
}
