import { describe, expect, it } from 'vitest';
import { distToSegment, extend } from './geometry';
import { formatDuration } from './manager';
import { TOOLS, TOOL_BY_TYPE } from './tools';
import type { DrawContext, Drawing } from './types';

const drawing = (type: string, points: { time: number; price: number }[]): Drawing => ({
    id: 'x',
    type,
    pane: 0,
    points,
    style: { color: '#000', lineWidth: 1, lineStyle: 'solid', ...TOOL_BY_TYPE[type].style },
    locked: false,
    visible: true,
});

// Pixel space where x = time and y = 1000 - price, so tests can read coordinates directly.
const ctx = (d: Drawing): DrawContext =>
    ({
        pts: d.points.map((p) => ({ x: p.time, y: 1000 - p.price })),
        d,
        width: 800,
        top: 0,
        bottom: 1000,
        yOfPrice: (p: number) => 1000 - p,
        xOfTime: (t: number) => t,
    }) as unknown as DrawContext;

describe('geometry', () => {
    it('measures distance to a segment', () => {
        expect(distToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
        expect(distToSegment({ x: 15, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
    });
    it('extends a line to the edges', () => {
        const [a, b] = extend({ x: 100, y: 100 }, { x: 200, y: 200 }, 800, true, true);
        expect(a).toEqual({ x: 0, y: 0 });
        expect(b).toEqual({ x: 800, y: 800 });
    });
});

describe('tools', () => {
    it('every tool has a unique type', () => {
        expect(new Set(TOOLS.map((t) => t.type)).size).toBe(TOOLS.length);
    });
    it('trend line is hit on the line and missed away from it', () => {
        const d = drawing('trendLine', [{ time: 100, price: 900 }, { time: 300, price: 900 }]);
        const tool = TOOL_BY_TYPE.trendLine;
        expect(tool.hit(ctx(d), 200, 102)).toBe(2);
        expect(tool.hit(ctx(d), 400, 100)).toBe(100);
    });
    it('ray is hit beyond its second point', () => {
        const d = drawing('ray', [{ time: 100, price: 900 }, { time: 300, price: 900 }]);
        expect(TOOL_BY_TYPE.ray.hit(ctx(d), 700, 100)).toBe(0);
    });
    it('fib retracement is hit on its levels', () => {
        const d = drawing('fibRetracement', [{ time: 100, price: 900 }, { time: 300, price: 500 }]);
        // 0.5 level = 700 → y 300
        expect(TOOL_BY_TYPE.fibRetracement.hit(ctx(d), 200, 300)).toBe(0);
        expect(TOOL_BY_TYPE.fibRetracement.hit(ctx(d), 500, 300)).toBe(Infinity);
    });
    it('long position fills in a 2% target and 1% stop', () => {
        const pts = TOOL_BY_TYPE.longPosition.complete!([{ time: 1000, price: 100 }], { interval: 60 });
        expect(pts[1].price).toBeCloseTo(102);
        expect(pts[2].price).toBeCloseTo(99);
        expect(pts[3].time).toBe(1000 + 1200);
        const short = TOOL_BY_TYPE.shortPosition.complete!([{ time: 1000, price: 100 }], { interval: 60 });
        expect(short[1].price).toBeCloseTo(98);
        expect(short[2].price).toBeCloseTo(101);
    });
    it('horizontal line shows its price on the axis', () => {
        const d = drawing('horizontalLine', [{ time: 0, price: 123.4 }]);
        expect(TOOL_BY_TYPE.horizontalLine.axisPrices!(d, false)).toEqual([123.4]);
    });
});

describe('formatDuration', () => {
    it('formats spans', () => {
        expect(formatDuration(90 * 60)).toBe('1h 30m');
        expect(formatDuration(86400 * 2 + 3600)).toBe('2d 1h');
        expect(formatDuration(300)).toBe('5m');
    });
});
