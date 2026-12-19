import { describe, expect, it } from 'vitest';
import { impermanentLoss, invertBars, invertRange, priceToTick, rangePositionValue, snapPrice, tickToPrice } from './pool';
import { valueArea, volumeProfile } from './profile';

describe('pool math', () => {
    it('converts ticks and prices (USDC/WETH, 6 and 18 decimals)', () => {
        // Tick 200000 in a 6/18-decimal pool: 1.0001^200000 * 1e-12.
        expect(tickToPrice(0, 18, 18)).toBe(1);
        expect(priceToTick(tickToPrice(123456, 6, 18), 6, 18)).toBeCloseTo(123456, 6);
        const s = snapPrice(tickToPrice(1007, 18, 18), 60, 18, 18);
        expect(s.tick).toBe(1020);
    });
    it('inverts bars and ranges', () => {
        const [b] = invertBars([{ time: 1, open: 2, high: 4, low: 1, close: 2 }]);
        expect(b).toMatchObject({ open: 0.5, high: 1, low: 0.25, close: 0.5 });
        expect(invertRange(2000, 4000)).toEqual({ lower: 1 / 4000, upper: 1 / 2000 });
    });
    it('impermanent loss matches the known values', () => {
        expect(impermanentLoss(1)).toBe(0);
        expect(impermanentLoss(2)).toBeCloseTo(-0.0572, 4);
        expect(impermanentLoss(4)).toBeCloseTo(-0.2, 6);
    });
    it('a concentrated position loses more than full range, and is all one token outside its range', () => {
        const r = rangePositionValue(2000, 2400, 1800, 2200);
        expect(r.lp).toBeLessThan(r.hold);
        const above = rangePositionValue(2000, 3000, 1800, 2200);
        const above2 = rangePositionValue(2000, 3500, 1800, 2200);
        expect(above.lp).toBeCloseTo(above2.lp, 9); // all token1: value stops changing
    });
});

describe('profiles', () => {
    it('spreads volume over each bar range and splits up/down bars', () => {
        const p = volumeProfile(
            [
                { time: 1, open: 10, high: 12, low: 10, close: 12, volume: 100 },
                { time: 2, open: 12, high: 12, low: 10, close: 10, volume: 50 },
            ],
            2,
        );
        const total = p.reduce((s, b) => s + b.value + (b.valueB ?? 0), 0);
        expect(total).toBeCloseTo(150);
        expect(p.reduce((s, b) => s + b.value, 0)).toBeCloseTo(100);
    });
    it('finds the value area around the biggest bucket', () => {
        const a = valueArea([1, 2, 10, 3, 1].map((value, i) => ({ price: i, value })));
        expect(a.poc).toBe(2);
        expect(a.from).toBeLessThanOrEqual(2);
        expect(a.to).toBeGreaterThanOrEqual(3);
    });
});
