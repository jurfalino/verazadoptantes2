/**
 * The skeleton pulse, stopped under reduced motion. A plain module (no 'use client'): server components such as
 * the routes' loading.tsx import it too, and a constant from a client module reaches them as a client reference,
 * not as this string.
 */
export const PULSE = 'animate-pulse motion-reduce:animate-none';
