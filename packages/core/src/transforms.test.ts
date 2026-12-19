import { describe, expect, it } from 'vitest';
import { kagi, lineBreak, pointFigure, rangeBars, renko } from './transforms';
import type { Bar } from './types';

const bars = (closes: number[]): Bar[] =>
    closes.map((c, i) => ({ time: 1000 + i * 60, open: c, high: c, low: c, close: c, volume: 1 }));

describe('price-action bars', () => {
    it('renko adds a brick per box and needs two boxes to reverse', () => {
        const r = renko(bars([100, 101, 103, 105, 104, 102, 101, 99]), { boxSize: 2 });
        // Start box [100,102). 105 >= 104 makes 102→104; 99 is two boxes below the top, so it reverses 102→100
        // but not a full box further (98), so there is no third brick.
        expect(r.map((b) => [b.open, b.close])).toEqual([
            [102, 104],
            [102, 100],
        ]);
        expect(new Set(r.map((b) => b.time)).size).toBe(r.length);
        expect(r.reduce((s, b) => s + (b.volume ?? 0), 0)).toBe(8);
    });
    it('several bricks from one bar get increasing times', () => {
        const r = renko(bars([100, 110]), { boxSize: 2 });
        expect(r.length).toBe(4);
        for (let i = 1; i < r.length; i++) expect(r[i].time).toBeGreaterThan(r[i - 1].time);
    });
    it('three-line break reverses only past three lines', () => {
        // 12.5 and 10.5 stay inside the last three lines (10..13); 9.5 breaks below them.
        const r = lineBreak(bars([10, 11, 12, 13, 12.5, 10.5, 9.5]), { lineBreak: 3 });
        expect(r.map((b) => b.close)).toEqual([11, 12, 13, 9.5]);
        expect(r[3].open).toBe(12);
    });
    it('kagi turns on a reversal of the box size', () => {
        const k = kagi(bars([10, 12, 11.5, 14, 11, 10, 13]), { boxSize: 2 });
        expect(k.map((b) => [b.open, b.close])).toEqual([
            [10, 14],
            [14, 10],
            [10, 13],
        ]);
    });
    it('point & figure needs three boxes to reverse', () => {
        const p = pointFigure(bars([10, 15, 14, 12, 11.5, 9.5, 13]), { boxSize: 1, reversal: 3 });
        expect(p[0].close).toBeGreaterThan(p[0].open); // X column
        expect(p[0].high).toBe(15);
        expect(p[1].close).toBeLessThan(p[1].open); // O column
        expect(p[1].low).toBe(10); // 9.5 fills the 10 box, not the 9 box
    });
    it('range bars all span the same range except the forming one', () => {
        const r = rangeBars(bars([10, 10.5, 11.2, 12.4, 11, 9]), { boxSize: 1 });
        r.slice(0, -1).forEach((b) => expect(b.high - b.low).toBeCloseTo(1, 9));
    });
});

import { PriceScale } from './priceScale';

describe('indexed scale', () => {
    it('shows the base as 100 and converts back', () => {
        const ps = new PriceScale();
        ps.mode = 'indexed';
        ps.base = 200;
        expect(ps.transform(250)).toBe(125);
        expect(ps.untransform(125)).toBe(250);
        expect(ps.format(250)).toBe('125.00');
    });
});
