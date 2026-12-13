'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { resolveErrorId } from '@/lib/clientErrorReporter';
import {
    FRAME_WIDTH, SHOWN_WIDTH, PLACEHOLDER_HEIGHT, PREVIEW_TIMEOUT_MS, scaledHeight, fitShownWidth, readPreviewHeight,
    previewFailure, type PreviewFailureReason,
} from './questionPreviewSize';

type Props = {
    /** The form app's preview URL; null while the form app's address is unknown. */
    src: string | null;
    /** The editor row being previewed (the `q` of `src`). */
    row: string;
    label: string;
    testId?: string;
    /**
     * Bumped when the rescuer changes how this question is asked: once the new
     * screen has drawn, it is scrolled into view (on a phone it often lands
     * below the fold). null = never scroll (opened with «Ver»).
     */
    reveal?: number | null;
};

type FrameState =
    | { kind: 'loading' }
    | { kind: 'shown'; height: number }
    | { kind: 'failed'; errorId: string };

/**
 * The applicant's real screen for one form question: the form app's
 * `/form/preview` in an inert iframe, drawn at a phone's width and scaled down,
 * sized to the height the form app reports.
 *
 * Each `src` is its own iframe (keyed on it) — a new browsing context, whose
 * window is not the old one's. Comparing `event.source` to one element's
 * `contentWindow` could never tell an old document from a new one (the
 * WindowProxy survives navigation), so a late height from the previous `src`
 * would size the new one.
 *
 * While a new `src` loads (invisible), the last screen that drew stays in view
 * under it, at its height: the rescuer sees before, then after — never a blank
 * box. Only the first open shows a light placeholder.
 */
export function QuestionPreview({ src, row, label, testId, reveal = null }: Props) {
    const { t } = useLanguage();
    const key = src ?? '';
    const [states, setStates] = useState<Record<string, FrameState>>({});
    /** The last screen that drew: it stays in view while the next one loads. */
    const [drawn, setDrawn] = useState<{ src: string; height: number } | null>(null);
    const boxRef = useRef<HTMLDivElement>(null);
    const revealed = useRef<number | null>(null);
    /** The space the screen sits in: on a small phone it is narrower than SHOWN_WIDTH. */
    const fitRef = useRef<HTMLDivElement>(null);
    const [shown, setShown] = useState(SHOWN_WIDTH);
    useLayoutEffect(() => {
        const el = fitRef.current;
        if (!el) return;
        const fit = () => setShown(fitShownWidth(el.clientWidth));
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const onState = useCallback((frameSrc: string, s: FrameState) => {
        if (s.kind === 'shown') {
            // Only the screen that drew is remembered: an earlier setting the rescuer
            // goes back to (A→B→A) loads afresh behind this one — remembered as shown,
            // its new frame would appear before drawing (a blank box) — and one that
            // failed earlier gets another try.
            setStates({ [frameSrc]: s });
            setDrawn({ src: frameSrc, height: s.height });
        } else {
            setStates(prev => ({ ...prev, [frameSrc]: s }));
        }
    }, []);

    const state = states[key] ?? { kind: 'loading' };

    useEffect(() => {
        if (reveal === null || revealed.current === reveal || state.kind !== 'shown') return;
        revealed.current = reveal;
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        // 'nearest': scrolls only when the screen isn't already in view; one taller
        // than the window is aligned by its top (the question), not its end.
        boxRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    }, [reveal, state.kind]);

    if (state.kind === 'failed') {
        return (
            <div ref={fitRef}>
                <div data-testid={testId} data-state="failed" role="alert" className="mx-auto text-[13px] text-stone-600" style={{ width: shown }}>
                    {t('adoptionDocs.preview_failed')}{' '}
                    <span className="text-stone-400">({t('homeModules.error_code')}: {state.errorId})</span>
                </div>
            </div>
        );
    }

    const loading = state.kind === 'loading';
    const behind = loading && drawn && drawn.src !== src ? drawn : null;
    const height = state.kind === 'shown' ? state.height : drawn?.height ?? PLACEHOLDER_HEIGHT;
    // A keyed list, so the screen that drew keeps its iframe (no reload) when it moves behind.
    const layers = behind ? [behind.src, src] : [src];

    return (
        <div ref={fitRef}>
        <div
            ref={boxRef}
            data-testid={testId}
            data-state={state.kind}
            aria-busy={loading}
            // box-content: the border sits outside the 260px, so it doesn't clip the frame.
            className="relative mx-auto box-content overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)]"
            style={{ width: shown, height: scaledHeight(height, shown) }}
        >
            {layers.map(layerSrc => (
                <FrameLayer
                    key={layerSrc ?? ''}
                    src={layerSrc}
                    row={row}
                    label={label}
                    height={height}
                    visible={layerSrc === src ? !loading : true}
                    scale={shown / FRAME_WIDTH}
                    onState={onState}
                />
            ))}
            {loading && !behind && (
                <div role="status" className="absolute inset-0 flex items-center justify-center px-4 text-center text-[13px] text-stone-500">
                    {t('adoptionDocs.preview_loading')}
                </div>
            )}
        </div>
        </div>
    );
}

/** One preview document: listens for its own heights and reports its state up. */
function FrameLayer({ src, row, label, height, visible, scale, onState }: {
    src: string | null;
    row: string;
    label: string;
    height: number;
    visible: boolean;
    /** Shown width ÷ the phone width it is drawn at. */
    scale: number;
    onState: (src: string, s: FrameState) => void;
}) {
    const frameRef = useRef<HTMLIFrameElement>(null);

    useEffect(() => {
        const key = src ?? '';
        let settled = false;
        const fail = (reason: PreviewFailureReason) => {
            if (settled) return;
            settled = true;
            const { message, extra } = previewFailure(src, row, window.location.href, reason);
            onState(key, { kind: 'failed', errorId: resolveErrorId(new Error(message), 'QuestionPreview', extra) });
        };

        // No address for the form app (its lookup failed and is never retried while
        // mounted): same loading look, same timeout, same failure — never a spinner forever.
        if (src === null) {
            const timer = window.setTimeout(() => fail('timeout'), PREVIEW_TIMEOUT_MS);
            return () => window.clearTimeout(timer);
        }

        // Captured on mount, while the frame is still about:blank — the same window
        // the preview document will post from. Waiting for `load` would drop the
        // form app's first post (it posts from an effect, which can run before the
        // frame's load event) and fail a working preview after the timeout.
        const frameWindow = frameRef.current?.contentWindow ?? null;
        const expectedOrigin = new URL(src, window.location.href).origin;

        const onMessage = (e: MessageEvent) => {
            const h = readPreviewHeight(e, expectedOrigin, frameWindow);
            if (h === null) return;
            window.clearTimeout(timer);
            // The editor shows a frame only for a question it expects to have a
            // screen (previewInfo). The form app saying it has none means the two
            // disagree: an error the rescuer sees and we hear about, not a blank.
            if (h === 0) {
                fail('noScreen');
                return;
            }
            settled = true;
            onState(key, { kind: 'shown', height: h });
        };
        const timer = window.setTimeout(() => {
            window.removeEventListener('message', onMessage);
            fail('timeout');
        }, PREVIEW_TIMEOUT_MS);

        window.addEventListener('message', onMessage);
        return () => {
            window.removeEventListener('message', onMessage);
            window.clearTimeout(timer);
        };
    }, [src, row, onState]);

    // No address yet = no frame, only the loading look. Once mounted, never
    // display:none — an undisplayed frame may not lay out and would report 0.
    if (src === null) return null;
    return (
        <iframe
            ref={frameRef}
            src={src}
            title={label}
            inert
            tabIndex={-1}
            aria-hidden={visible ? undefined : true}
            className={`absolute left-0 top-0 block border-0 ${visible ? '' : 'invisible'}`}
            style={{
                width: FRAME_WIDTH,
                height,
                transform: `scale(${scale})`,
                transformOrigin: '0 0',
            }}
        />
    );
}
