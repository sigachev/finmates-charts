import type { Pt } from './types';

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Extends segment a-b to the left and/or right edges of [0, width]. */
export function extend(a: Pt, b: Pt, width: number, left: boolean, right: boolean): [Pt, Pt] {
    if (a.x === b.x) return [a, b];
    const slope = (b.y - a.y) / (b.x - a.x);
    const [l, r] = a.x < b.x ? [a, b] : [b, a];
    const nl = left ? { x: 0, y: l.y - slope * l.x } : l;
    const nr = right ? { x: width, y: r.y + slope * (width - r.x) } : r;
    return [nl, nr];
}

export function inRect(p: Pt, a: Pt, b: Pt, pad = 0): boolean {
    return p.x >= Math.min(a.x, b.x) - pad && p.x <= Math.max(a.x, b.x) + pad && p.y >= Math.min(a.y, b.y) - pad && p.y <= Math.max(a.y, b.y) + pad;
}

export function rectEdgeDistance(p: Pt, a: Pt, b: Pt): number {
    const c = { x: a.x, y: b.y };
    const d = { x: b.x, y: a.y };
    return Math.min(distToSegment(p, a, d), distToSegment(p, d, b), distToSegment(p, b, c), distToSegment(p, c, a));
}

export function polylineDistance(p: Pt, pts: Pt[]): number {
    let m = Infinity;
    for (let i = 1; i < pts.length; i++) m = Math.min(m, distToSegment(p, pts[i - 1], pts[i]));
    return m;
}
