/** The applicant's screen is drawn at a phone's width… */
export const FRAME_WIDTH = 390;
/** …and shown at this width in the editor. */
export const SHOWN_WIDTH = 260;
/**
 * The height a preview screen has before the form app reports its own. Mirrors
 * `PREVIEW_SCREEN_HEIGHT` in `contract-app/src/lib/formPreview.ts` (a separate
 * build, so it can't be imported) — every real screen is at least this tall.
 */
export const PLACEHOLDER_HEIGHT = 760;
/** No height from the form app within this long means the preview failed. */
export const PREVIEW_TIMEOUT_MS = 10_000;

/** The message the form app posts on load and whenever its content height changes. */
export const PREVIEW_HEIGHT_MESSAGE = 'buenadoptante:form-preview-height';

/** A frame height, in the editor's pixels once scaled down to `SHOWN_WIDTH`. */
export function scaledHeight(height: number): number {
    return Math.round(height * SHOWN_WIDTH / FRAME_WIDTH);
}

/**
 * The height a `message` event reports, or null when it isn't a height from the
 * frame we're showing right now: another origin, another window (or a document
 * the frame has since navigated away from), another message, or a bad number.
 */
export function readPreviewHeight(
    e: { origin: string; source: unknown; data: unknown },
    expectedOrigin: string,
    expectedSource: unknown,
): number | null {
    if (expectedSource == null || e.source !== expectedSource) return null;
    if (e.origin !== expectedOrigin) return null;
    const data = e.data;
    if (typeof data !== 'object' || data === null) return null;
    const { type, height } = data as { type?: unknown; height?: unknown };
    if (type !== PREVIEW_HEIGHT_MESSAGE) return null;
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 0) return null;
    return height;
}

/** Why a preview didn't show: no height in time, or the form app has no screen for it. */
export type PreviewFailureReason = 'timeout' | 'noScreen';

/**
 * What a preview that never drew reports: the row in the message (so a failure
 * on another row isn't folded into the first one's report) and the form app's
 * origin as context. `src` null = the form app's address never loaded.
 */
export function previewFailure(
    src: string | null,
    row: string,
    pageHref: string,
    reason: PreviewFailureReason = 'timeout',
): { message: string; extra: { row: string; formOrigin: string | null } } {
    if (src === null) {
        return { message: `form preview: form app address unknown (q=${row})`, extra: { row, formOrigin: null } };
    }
    const what = reason === 'noScreen' ? 'form app has no screen for an expected question' : 'no height from form app';
    return { message: `form preview: ${what} (q=${row})`, extra: { row, formOrigin: new URL(src, pageHref).origin } };
}
