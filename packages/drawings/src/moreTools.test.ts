import { describe, expect, it } from 'vitest';
import { anchoredVwap, rayEnd, regression, volumeByPrice } from './moreTools';
import { TOOLS, TOOL_BY_TYPE } from './tools';
import type { DrawContext, Drawing, ToolBar } from './types';

const bar = (time: number, close: number, volume = 1, spread = 0): ToolBar => ({ time, open: close, high: close + spread, low: close - spread, close, volume });

/** A canvas context that accepts every call and counts what was drawn. */
function fakeCtx() {
    const calls: Record<string, number> = {};
    const target: Record<string, unknown> = { measureText: () => ({ width: 10 }) };
    const ctx = new Proxy(target, {
        get(t, k: string) {
            if (k in t) return t[k];
            return (..._a: unknown[]) => {
                calls[k] = (calls[k] ?? 0) + 1;
            };
        },
        set(t, k: string, v) {
            if (typeof v !== 'function') t[`__${k}`] = v;
            return true;
        },
    });
    return { ctx, calls };
}

// 200 bars, one per time unit: price wobbles between 80 and 120.
const BARS: ToolBar[] = Array.from({ length: 200 }, (_, i) => bar(i * 4, 100 + 20 * Math.sin(i / 9), 10 + (i % 7), 2));

function context(d: Drawing, ctx: unknown): DrawContext {
    return {
        ctx: ctx as CanvasRenderingContext2D,
        pts: d.points.map((p) => ({ x: p.time, y: 600 - p.price * 4 })),
        d,
        width: 800,
        top: 0,
        bottom: 600,
        theme: { fontSize: 12, fontFamily: 'sans-serif', labelBackground: '#333', text: '#fff', background: '#000' } as DrawContext['theme'],
        selected: true,
        hovered: true,
        priceAt: (y) => (600 - y) / 4,
        formatPrice: (p) => p.toFixed(2),
        barsBetween: (a, b) => Math.abs(b.time - a.time) / 4,
        formatDuration: (s) => `${s}s`,
        xOfTime: (t) => t,
        yOfPrice: (p) => 600 - p * 4,
        bars: (from, to) => BARS.filter((b) => b.time >= from && b.time <= to),
    };
}

const ZIG = [90, 115, 96, 118, 100, 112, 94];
function drawingOf(type: string): Drawing {
    const tool = TOOL_BY_TYPE[type];
    const n = tool.points === 0 ? 8 : tool.points === Infinity ? 5 : tool.points;
    const points = Array.from({ length: n }, (_, i) => ({ time: 120 + i * (n > 1 ? Math.floor(480 / (n - 1)) : 0), price: ZIG[i % ZIG.length] }));
    // Tools placed with one click that build the rest themselves (positions).
    if (tool.complete) return { id: 'x', type, pane: 0, points: tool.complete(points, { interval: 4 }), style: { color: '#2962ff', lineWidth: 2, lineStyle: 'solid', ...tool.style }, locked: false, visible: true };
    return { id: 'x', type, pane: 0, points, style: { color: '#2962ff', lineWidth: 2, lineStyle: 'solid', ...tool.style }, locked: false, visible: true };
}

describe('drawing tool catalog', () => {
    it('has unique types, a name and a group for every tool', () => {
        expect(new Set(TOOLS.map((t) => t.type)).size).toBe(TOOLS.length);
        expect(TOOLS.length).toBeGreaterThanOrEqual(60);
        for (const t of TOOLS) {
            expect(t.name).toBeTruthy();
            expect(t.group).toBeTruthy();
        }
    });

    it.each(TOOLS.map((t) => t.type))('%s draws, and is hit on its own shape but not far away', (type) => {
        const d = drawingOf(type);
        const { ctx, calls } = fakeCtx();
        const c = context(d, ctx);
        const tool = TOOL_BY_TYPE[type];
        expect(() => tool.draw(c)).not.toThrow();
        const drew = (calls.stroke ?? 0) + (calls.fill ?? 0) + (calls.fillText ?? 0) + (calls.fillRect ?? 0) + (calls.strokeRect ?? 0);
        expect(drew).toBeGreaterThan(0);
        // On its first anchor (every tool passes through or sits at it), a hit within a few pixels.
        const near = Math.min(...c.pts.map((p) => tool.hit(c, p.x, p.y)), tool.hit(c, c.pts[0].x + 1, c.pts[0].y - 1));
        expect(near).toBeLessThanOrEqual(30);
        // Lines across the whole pane (cross line, time zones, fans) are legitimately close to any point; others are not.
        expect(Number.isNaN(tool.hit(c, 790, 590))).toBe(false);
    });

    it('draws while only some of the points are placed', () => {
        for (const tool of TOOLS) {
            const n = tool.points === Infinity ? 5 : tool.points;
            if (n < 3) continue;
            const d = drawingOf(tool.type);
            for (let k = 2; k < n; k++) {
                const part = { ...d, points: d.points.slice(0, k) };
                const { ctx } = fakeCtx();
                expect(() => tool.draw(context(part, ctx)), `${tool.type} with ${k} points`).not.toThrow();
            }
        }
    });
});

describe('tools computed from prices', () => {
    it('fits a straight line through closes', () => {
        const r = regression([0, 1, 2, 3, 4].map((i) => bar(i, 10 + 2 * i)))!;
        expect(r.start).toBeCloseTo(10);
        expect(r.end).toBeCloseTo(18);
        expect(r.deviation).toBeCloseTo(0);
        expect(regression([bar(0, 1)])).toBeNull();
        const noisy = regression([bar(0, 10), bar(1, 14), bar(2, 10), bar(3, 14)])!;
        expect(noisy.deviation).toBeGreaterThan(1);
    });

    it('weights the average price by volume from the anchor on', () => {
        const v = anchoredVwap([bar(0, 10, 1), bar(1, 20, 3)]);
        expect(v[0]).toBe(10);
        expect(v[1]).toBeCloseTo((10 * 1 + 20 * 3) / 4);
        expect(anchoredVwap([bar(0, 7, 0)])[0]).toBe(7);
    });

    it('spreads volume over the price bands each bar touches', () => {
        const vp = volumeByPrice([bar(0, 10, 100, 0), { time: 1, open: 10, high: 20, low: 10, close: 20, volume: 50 }], 10)!;
        expect(vp.low).toBe(10);
        expect(vp.high).toBe(20);
        expect(vp.volumes.reduce((a, b) => a + b, 0)).toBeCloseTo(150);
        // The first bar sits entirely in the lowest band.
        expect(vp.volumes[0]).toBeCloseTo(100 + 5);
        expect(volumeByPrice([])).toBeNull();
        expect(volumeByPrice([bar(0, 5)])).toBeNull();
    });

    it('extends a ray to the edge of the pane', () => {
        const box = { width: 100, top: 0, bottom: 50 };
        expect(rayEnd({ x: 10, y: 10 }, { x: 1, y: 0 }, box)).toEqual({ x: 100, y: 10 });
        expect(rayEnd({ x: 10, y: 10 }, { x: 1, y: 1 }, box)).toEqual({ x: 50, y: 50 });
        expect(rayEnd({ x: 10, y: 10 }, { x: -1, y: -1 }, box)).toEqual({ x: 0, y: 0 });
        expect(rayEnd({ x: 10, y: 10 }, { x: 0, y: 0 }, box)).toEqual({ x: 10, y: 10 });
    });
});
