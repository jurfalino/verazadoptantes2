'use client';

import { useSyncExternalStore } from 'react';
import {
    appInstalledThisVisit, peekInstallPrompt, subscribeInstallPrompt, type BeforeInstallPromptEvent,
} from '@/lib/installPrompt';

/**
 * The browser's pending install offer (src/lib/installPrompt.ts) — including one caught before this
 * component mounted, on this page or an earlier one of the same visit. Null on the server and while hydrating.
 */
export function useInstallPrompt(): { prompt: BeforeInstallPromptEvent | null; installed: boolean } {
    const prompt = useSyncExternalStore(subscribeInstallPrompt, peekInstallPrompt, () => null);
    const installed = useSyncExternalStore(subscribeInstallPrompt, appInstalledThisVisit, () => false);
    return { prompt, installed };
}
