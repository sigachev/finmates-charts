import type { Bar } from '@finmates/charts-core';

/**
 * Pool prices: Uniswap v3/v4-style tick math and helpers to show a pool either way round
 * (ETH in USDC or USDC in ETH).
 */

/** token1 per token0 at a tick, adjusted for decimals. */
export function tickToPrice(tick: number, decimals0: number, decimals1: number): number {
    return Math.pow(1.0001, tick) * Math.pow(10, decimals0 - decimals1);
}

export function priceToTick(price: number, decimals0: number, decimals1: number): number {
    return Math.log(price / Math.pow(10, decimals0 - decimals1)) / Math.log(1.0001);
}

/** Nearest usable tick for a price (ticks must be multiples of the pool's tick spacing). */
export function snapPrice(price: number, tickSpacing: number, decimals0: number, decimals1: number): { tick: number; price: number } {
    const tick = Math.round(priceToTick(price, decimals0, decimals1) / tickSpacing) * tickSpacing;
    return { tick, price: tickToPrice(tick, decimals0, decimals1) };
}

/** Bars of 1 / price: high and low swap places. */
export function invertBars(bars: readonly Bar[]): Bar[] {
    return bars.map((b) => ({ ...b, open: 1 / b.open, high: 1 / b.low, low: 1 / b.high, close: 1 / b.close }));
}

/** Range bounds the other way round. */
export function invertRange(lower: number, upper: number): { lower: number; upper: number } {
    return { lower: 1 / upper, upper: 1 / lower };
}

/** Impermanent loss of a full-range position vs holding, for a price ratio change (e.g. 1.5 = +50%). */
export function impermanentLoss(priceRatio: number): number {
    return (2 * Math.sqrt(priceRatio)) / (1 + priceRatio) - 1;
}

/**
 * Value of a concentrated position at a price, relative to its value at entry, against holding
 * the same tokens (constant-L math). Returns the LP value and the hold value, both in token1.
 */
export function rangePositionValue(entry: number, price: number, lower: number, upper: number): { lp: number; hold: number } {
    const sa = Math.sqrt(lower);
    const sb = Math.sqrt(upper);
    const amounts = (p: number) => {
        const s = Math.min(Math.max(Math.sqrt(p), sa), sb);
        return { x: 1 / s - 1 / sb, y: s - sa };
    };
    const e = amounts(entry);
    const n = amounts(price);
    return { lp: n.x * price + n.y, hold: e.x * price + e.y };
}
