'use client';

import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { resolveErrorId } from '@/lib/clientErrorReporter';
import {
    FRAME_WIDTH, SHOWN_WIDTH, PREVIEW_TIMEOUT_MS, scaledHeight, readPreviewHeight,
    startHeight, previewFailure, type LastHeight,
} from './questionPreviewSize';

type Props = {
    /** The form app's preview URL; null while the form app's address is unknown. */
    src: string | null;
    /** The editor row being previewed (the `q` of `src`). */
    row: string;
    label: string;
    testId?: string;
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
 * The frame is keyed on `src`, so a new preview is a new iframe element — a new
 * browsing context, whose window is not the old one's. Comparing `event.source`
 * to the same element's `contentWindow` could never tell an old document from a
 * new one (the WindowProxy survives navigation), so a late height from the
 * previous `src` would size the new one.
 *
 * This wrapper is not keyed: it outlives option taps on the open row and hands
 * each new frame the last height reported, so the list doesn't jump. A row's
 * preview is its own instance, so another row (or reopening) starts afresh.
 */
export function QuestionPreview(props: Props) {
    const [last, setLast] = useState<LastHeight>(null);
    return (
        <PreviewFrame
            key={props.src ?? 'no-src'}
            {...props}
            initialHeight={startHeight(last, props.row)}
            onHeight={setLast}
        />
    );
}

function PreviewFrame({ src, row, label, testId, initialHeight, onHeight }: Props & {
    initialHeight: number;
    onHeight: (last: LastHeight) => void;
}) {
    const { t } = useLanguage();
    const frameRef = useRef<HTMLIFrameElement>(null);
    const [state, setState] = useState<FrameState>({ kind: 'loading' });

    useEffect(() => {
        let settled = false;
        const fail = () => {
            if (settled) return;
            settled = true;
            const { message, extra } = previewFailure(src, row, window.location.href);
            setState({ kind: 'failed', errorId: resolveErrorId(new Error(message), 'QuestionPreview', extra) });
        };

        // No address for the form app (its lookup failed and is never retried while
        // mounted): same loading look, same timeout, same failure — never a spinner forever.
        if (src === null) {
            const timer = window.setTimeout(fail, PREVIEW_TIMEOUT_MS);
            return () => window.clearTimeout(timer);
        }

        // Captured on mount, while the frame is still about:blank — the same window
        // the preview document will post from. Waiting for `load` would drop the
        // form app's first post (it posts from an effect, which can run before the
        // frame's load event) and fail a working preview after the timeout.
        const frameWindow = frameRef.current?.contentWindow ?? null;
        const expectedOrigin = new URL(src, window.location.href).origin;

        const onMessage = (e: MessageEvent) => {
            const height = readPreviewHeight(e, expectedOrigin, frameWindow);
            if (height === null) return;
            settled = true;
            window.clearTimeout(timer);
            setState({ kind: 'shown', height });
            if (height > 0) onHeight({ row, height });
        };
        const timer = window.setTimeout(() => {
            window.removeEventListener('message', onMessage);
            fail();
        }, PREVIEW_TIMEOUT_MS);

        window.addEventListener('message', onMessage);
        return () => {
            window.removeEventListener('message', onMessage);
            window.clearTimeout(timer);
        };
    }, [src, row, onHeight]);

    if (state.kind === 'failed') {
        return (
            <div data-testid={testId} data-state="failed" role="alert" className="mx-auto text-[13px] text-stone-600" style={{ width: SHOWN_WIDTH }}>
                {t('adoptionDocs.preview_failed')}{' '}
                <span className="text-stone-400">({t('homeModules.error_code')}: {state.errorId})</span>
            </div>
        );
    }

    // 0 = this question has no screen of its own: show nothing rather than an empty box.
    if (state.kind === 'shown' && state.height === 0) {
        return <div data-testid={testId} data-state="empty" hidden />;
    }

    const frameHeight = state.kind === 'shown' ? state.height : initialHeight;
    const loading = state.kind === 'loading';

    return (
        <div
            data-testid={testId}
            data-state={loading ? 'loading' : 'shown'}
            aria-busy={loading}
            // box-content: the border sits outside the 260px, so it doesn't clip the frame.
            className="relative mx-auto box-content overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)]"
            style={{ width: SHOWN_WIDTH, height: scaledHeight(frameHeight) }}
        >
            {/* No address yet = no frame, only the loading look. Once mounted, never
                display:none — an undisplayed frame may not lay out and would report 0. */}
            {src !== null && (
                <iframe
                    ref={frameRef}
                    src={src}
                    title={label}
                    inert
                    tabIndex={-1}
                    className={`absolute left-0 top-0 block border-0 ${loading ? 'invisible' : ''}`}
                    style={{
                        width: FRAME_WIDTH,
                        height: frameHeight,
                        transform: `scale(${SHOWN_WIDTH / FRAME_WIDTH})`,
                        transformOrigin: '0 0',
                    }}
                />
            )}
            {loading && (
                <div role="status" className="absolute inset-0 flex items-center justify-center px-4 text-center text-[13px] text-stone-500">
                    {t('adoptionDocs.preview_loading')}
                </div>
            )}
        </div>
    );
}
