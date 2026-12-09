import { describe, it, expect } from 'vitest';
import { scaledHeight, fitShownWidth, readPreviewHeight, previewFailure, PLACEHOLDER_HEIGHT, FRAME_WIDTH, SHOWN_WIDTH } from './questionPreviewSize';

const TYPE = 'buenadoptante:form-preview-height';

describe('scaledHeight', () => {
    it('scales a frame height to the shown width', () => {
        expect(scaledHeight(390)).toBe(260);
        expect(scaledHeight(PLACEHOLDER_HEIGHT)).toBe(Math.round(760 * SHOWN_WIDTH / FRAME_WIDTH));
    });
});

describe('fitShownWidth', () => {
    it('shows the screen at its usual width when there is room', () => {
        expect(fitShownWidth(600)).toBe(SHOWN_WIDTH);
        expect(fitShownWidth(SHOWN_WIDTH + 2)).toBe(SHOWN_WIDTH);
    });
    it('narrows it to the space on a small phone, border included', () => {
        expect(fitShownWidth(241)).toBe(239);
        expect(scaledHeight(780, 195)).toBe(390);
    });
    it('keeps the usual width before the space is laid out', () => {
        expect(fitShownWidth(0)).toBe(SHOWN_WIDTH);
    });
});

describe('readPreviewHeight', () => {
    const src = {};
    const other = {};

    it('accepts a height message from the expected frame and origin', () => {
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: TYPE, height: 900 } }, 'https://f', src)).toBe(900);
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: TYPE, height: 0 } }, 'https://f', src)).toBe(0);
    });

    it('ignores another origin', () => {
        expect(readPreviewHeight({ origin: 'https://evil', source: src, data: { type: TYPE, height: 900 } }, 'https://f', src)).toBeNull();
    });

    it('ignores a stale or foreign frame', () => {
        expect(readPreviewHeight({ origin: 'https://f', source: other, data: { type: TYPE, height: 900 } }, 'https://f', src)).toBeNull();
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: TYPE, height: 900 } }, 'https://f', null)).toBeNull();
        // No frame window captured at mount (the iframe wasn't there) matches nothing — not even a null source.
        expect(readPreviewHeight({ origin: 'https://f', source: null, data: { type: TYPE, height: 900 } }, 'https://f', null)).toBeNull();
    });

    it('ignores other messages and bad heights', () => {
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: 'x', height: 900 } }, 'https://f', src)).toBeNull();
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: TYPE, height: 'NaN' } }, 'https://f', src)).toBeNull();
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: TYPE, height: NaN } }, 'https://f', src)).toBeNull();
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: TYPE, height: Infinity } }, 'https://f', src)).toBeNull();
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: { type: TYPE, height: -1 } }, 'https://f', src)).toBeNull();
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: null }, 'https://f', src)).toBeNull();
        expect(readPreviewHeight({ origin: 'https://f', source: src, data: 'hello' }, 'https://f', src)).toBeNull();
    });
});

describe('previewFailure', () => {
    const page = 'https://buenadoptante.org/settings/adoption-docs';

    it('reports the row and the form app\'s origin when no height came', () => {
        expect(previewFailure('https://f.example/form/preview?q=carer&cfg=', 'carer', page)).toEqual({
            message: 'form preview: no height from form app (q=carer)',
            extra: { row: 'carer', formOrigin: 'https://f.example' },
        });
    });

    it('names a form app with no screen for an expected question', () => {
        expect(previewFailure('https://f.example/form/preview?q=carer&cfg=', 'carer', page, 'noScreen')).toEqual({
            message: 'form preview: form app has no screen for an expected question (q=carer)',
            extra: { row: 'carer', formOrigin: 'https://f.example' },
        });
    });

    it('reports an unknown form app address as its own failure', () => {
        expect(previewFailure(null, 'rental', page)).toEqual({
            message: 'form preview: form app address unknown (q=rental)',
            extra: { row: 'rental', formOrigin: null },
        });
    });
});
