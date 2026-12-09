import { describe, it, expect } from 'vitest';
import { FORM_STEP_GROUPS, TOGGLEABLE_FORM_STEPS, previewInfo } from '@/domain/adoptionDocs';
import {
    previewTarget,
    PREVIEW_SCREEN_HEIGHT,
    PREVIEW_HEIGHT_MESSAGE as FORM_APP_MESSAGE,
} from '../../../contract-app/src/lib/formPreview';
import { PLACEHOLDER_HEIGHT, PREVIEW_HEIGHT_MESSAGE } from './questionPreviewSize';

/**
 * The editor (previewInfo) and the form app (previewTarget) each decide whether a
 * question has a screen to preview. When they disagree the rescuer gets an error
 * instead of the screen, so they must agree on every row under every setting.
 */

/** Every row that has «Ver» in the editor (FormStepsEditor: terms + the groups, minus 'household'). */
const ROWS = ['legal', ...FORM_STEP_GROUPS.flatMap(g => g.steps as readonly string[]).filter(id => id !== 'household')];

/** A small seeded generator, so a failure reproduces. */
function rng(seed: number) {
    return () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
    };
}

function settingsMixes(): string[][] {
    const tokens = [...TOGGLEABLE_FORM_STEPS] as string[];
    const mixes: string[][] = [[], tokens];
    for (const tok of tokens) mixes.push([tok]);
    const rand = rng(20261209);
    for (let i = 0; i < 500; i++) mixes.push(tokens.filter(() => rand() < 0.3));
    return mixes;
}

describe('form preview: editor ⇄ form app mirror', () => {
    it('agree on which questions have a screen, for every row and settings mix', () => {
        const mismatches: string[] = [];
        for (const hidden of settingsMixes()) {
            for (const row of ROWS) {
                const editor = previewInfo(row, hidden).screen;
                const formApp = previewTarget(row, hidden) !== null;
                if (editor !== formApp) mismatches.push(`${row} with [${hidden.join(',')}]: editor ${editor}, form app ${formApp}`);
            }
        }
        expect(mismatches.slice(0, 5)).toEqual([]);
    });

    it('share the placeholder height and the message name', () => {
        expect(PLACEHOLDER_HEIGHT).toBe(PREVIEW_SCREEN_HEIGHT);
        expect(PREVIEW_HEIGHT_MESSAGE).toBe(FORM_APP_MESSAGE);
    });
});
