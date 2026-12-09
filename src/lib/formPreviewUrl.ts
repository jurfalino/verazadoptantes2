/** URL of the form app's /form/preview route (read back with URLSearchParams by parsePreviewQuery). */
export function formPreviewUrl(
    base: string,
    p: { row: string; hidden: readonly string[]; lang: string; userId: string | null; orgSlug: string | null },
): string {
    const qs = new URLSearchParams({ q: p.row, cfg: p.hidden.join(','), lang: p.lang });
    if (p.userId) qs.set('u', p.userId);
    if (p.orgSlug) qs.set('g', p.orgSlug);
    return `${base}/form/preview?${qs.toString()}`;
}
