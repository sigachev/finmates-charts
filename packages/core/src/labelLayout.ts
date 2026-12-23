export interface Box {
    x: number;
    y: number;
    w: number;
}

/**
 * Where a label of width `w` on the line at `y` can go without covering the labels already placed on
 * nearby lines: its own spot if free, else left of them, else right of them.
 */
export function sidestep(placed: Box[], x: number, y: number, w: number, h: number, width: number, gap = 6): number {
    const near = placed.filter((b) => Math.abs(b.y - y) < h + 1);
    const free = (at: number) => near.every((b) => at + w + gap <= b.x || at >= b.x + b.w + gap);
    if (free(x)) return x;
    // Candidates: just left or just right of each label in the way, nearest to the wanted spot first.
    const spots = near.flatMap((b) => [b.x - w - gap, b.x + b.w + gap]).filter((at) => at >= 4 && at + w <= width - 4);
    spots.sort((a, b) => Math.abs(a - x) - Math.abs(b - x) || a - b);
    return spots.find(free) ?? x;
}
