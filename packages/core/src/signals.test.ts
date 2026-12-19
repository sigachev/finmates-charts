import { sidestep } from './labelLayout';
import { describe, expect, it } from 'vitest';
import { draftSignal, flipSignal, riskReward, tidyPrice, withLevel, type TradeSignal } from './signals';

const long: TradeSignal = { id: 'a', side: 'long', entry: 100, target: 110, stop: 95 };

describe('trade signals', () => {
    it('works out reward divided by risk', () => {
        expect(riskReward(long)).toBe(2);
        expect(riskReward({ entry: 100, target: 90, stop: 105 })).toBe(2);
        expect(riskReward({ entry: 100, target: 110 })).toBeNull();
        expect(riskReward({ entry: 100, target: 110, stop: 100 })).toBeNull();
    });

    it('starts a draft with the target and stop on the right sides', () => {
        const l = draftSignal(200, 'long');
        expect(l).toMatchObject({ id: 'draft', side: 'long', entry: 200, target: 204, stop: 198, editable: true });
        const s = draftSignal(200, 'short', 5, 2);
        expect(s).toMatchObject({ side: 'short', target: 190, stop: 204 });
    });

    it('rounds prices by their size', () => {
        expect(tidyPrice(38919.568187)).toBe(38919.57);
        expect(tidyPrice(1.234567)).toBe(1.2346);
        expect(tidyPrice(0.000123456789)).toBe(0.000123457);
        expect(tidyPrice(0)).toBe(0);
    });

    it('moves one level and leaves the others alone when they stay valid', () => {
        expect(withLevel(long, 'target', 120)).toMatchObject({ entry: 100, target: 120, stop: 95 });
        expect(withLevel(long, 'stop', 90)).toMatchObject({ entry: 100, target: 110, stop: 90 });
    });

    it('never lets a long target go under its entry, or its stop above', () => {
        const t = withLevel(long, 'target', 80);
        expect(t.target!).toBeGreaterThan(t.entry);
        const s = withLevel(long, 'stop', 130);
        expect(s.stop!).toBeLessThan(s.entry);
    });

    it('keeps the distances when the entry is dragged past the target or the stop', () => {
        const up = withLevel(long, 'entry', 115);
        expect(up.entry).toBe(115);
        expect(up.target).toBe(125); // the old 10 away
        expect(up.stop).toBe(95); // still below: untouched
        const down = withLevel(long, 'entry', 90);
        expect(down.stop).toBe(85); // the old 5 away
        expect(down.target).toBe(110);
    });

    it('applies the same rules mirrored for a short', () => {
        const short: TradeSignal = { id: 'b', side: 'short', entry: 100, target: 90, stop: 104 };
        const t = withLevel(short, 'target', 120);
        expect(t.target!).toBeLessThan(t.entry);
        const e = withLevel(short, 'entry', 80);
        expect(e.target).toBe(70);
        expect(e.stop).toBe(104);
    });

    it('flips long to short around the entry and back', () => {
        const s = flipSignal(long);
        expect(s).toMatchObject({ side: 'short', entry: 100, target: 90, stop: 105 });
        expect(flipSignal(s)).toMatchObject(long);
        expect(flipSignal({ id: 'c', side: 'long', entry: 10 })).toMatchObject({ side: 'short', target: undefined, stop: undefined });
    });
});

describe('labels of levels that are close together', () => {
    const h = 22;
    it('keeps its spot when nothing is near', () => {
        expect(sidestep([{ x: 400, y: 100, w: 150 }], 400, 160, 120, h, 900)).toBe(400);
    });
    it('steps left of a label on a line a few pixels away', () => {
        const x = sidestep([{ x: 400, y: 100, w: 150 }], 400, 104, 120, h, 900);
        expect(x + 120).toBeLessThanOrEqual(400 - 6);
    });
    it('a third label clears both of the others', () => {
        const placed = [{ x: 400, y: 100, w: 150 }];
        const a = sidestep(placed, 400, 104, 120, h, 900);
        placed.push({ x: a, y: 104, w: 120 });
        const b = sidestep(placed, 400, 96, 110, h, 900);
        const overlaps = (p: { x: number; w: number }) => b < p.x + p.w && p.x < b + 110;
        expect(placed.some(overlaps)).toBe(false);
    });
    it('goes right when there is no room on the left', () => {
        const x = sidestep([{ x: 20, y: 100, w: 150 }], 20, 100, 120, h, 900);
        expect(x).toBeGreaterThanOrEqual(20 + 150 + 6);
    });
});
