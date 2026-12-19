import { parts } from '@finmates/charts-core';

/** Calendar day of a time in a time zone, e.g. "2026-12-19" (sessions reset on it). */
export function dayKey(time: number, timeZone: string): string {
    const p = parts(time, timeZone);
    return `${p.y}-${p.mo + 1}-${p.d}`;
}
