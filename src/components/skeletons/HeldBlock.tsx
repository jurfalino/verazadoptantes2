'use client';

import type { ReactNode } from 'react';
import { useHeldHeight, useServerOrHydrating } from '@/hooks/useHeldHeight';
import { heldHeightScript, type HeldBlockName, type HeldMode } from '@/lib/heldHeight';

/**
 * A loading block that holds last visit's height (src/lib/heldHeight.ts) from its first paint — on a full
 * load (the inline script after it) and on an in-app navigation (read while rendering). `name` null: never
 * held, just the default size. In `height` mode a stored 0 renders nothing (last time there was nothing).
 */
export function HeldBlock({ name, search, mode = 'height', as: Tag = 'div', className, testId, ariaHidden = false, children }: {
    name: HeldBlockName | null;
    /** The address being opened (useSearchParams), for a block whose height depends on it. */
    search?: string;
    mode?: HeldMode;
    as?: 'div' | 'section';
    className?: string;
    testId?: string;
    /** A pure placeholder (no real content inside): hidden from screen readers. */
    ariaHidden?: boolean;
    children?: ReactNode;
}) {
    const held = useHeldHeight(name, search);
    const early = useServerOrHydrating();
    if (mode === 'height' && held === 0) return null;
    const style = held ? (mode === 'height' ? { height: held } : { minHeight: held }) : undefined;
    return (
        <>
            {/* suppressHydrationWarning: on a full load the script below has already set the held height. */}
            <Tag aria-hidden={ariaHidden || undefined} data-testid={testId} className={className} style={style} suppressHydrationWarning>
                {children}
            </Tag>
            {name && early && <script dangerouslySetInnerHTML={{ __html: heldHeightScript(name, mode) }} />}
        </>
    );
}
