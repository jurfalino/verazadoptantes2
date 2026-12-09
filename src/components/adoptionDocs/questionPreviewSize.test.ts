import { describe, it, expect } from 'vitest';
import { scaledHeight, readPreviewHeight, PLACEHOLDER_HEIGHT, FRAME_WIDTH, SHOWN_WIDTH } from './questionPreviewSize';

const TYPE = 'buenadoptante:form-preview-height';

describe('scaledHeight', () => {
    it('scales a frame height to the shown width', () => {
        expect(scaledHeight(390)).toBe(260);
        expect(scaledHeight(PLACEHOLDER_HEIGHT)).toBe(Math.round(760 * SHOWN_WIDTH / FRAME_WIDTH));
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
        // Before the frame has loaded there is no window to match — even a null source.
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
