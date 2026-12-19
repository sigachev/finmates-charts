import type { Bar, Datafeed, SymbolInfo, Time } from '@finmates/charts-core';
import { aggregateBars } from '@finmates/charts-core';

/** Deterministic random-walk prices so screenshots are stable. */
function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

const SYMBOLS: Record<string, { name: string; start: number; vol: number; seed: number }> = {
    BTC: { name: 'Bitcoin', start: 42000, vol: 0.0016, seed: 7 },
    ETH: { name: 'Ethereum', start: 2300, vol: 0.002, seed: 11 },
    SOL: { name: 'Solana', start: 58, vol: 0.0026, seed: 3 },
};

const MINUTE = 60;
const NOW = Math.floor(Date.UTC(2026, 11, 19, 16, 0) / 1000);
const HISTORY_MINUTES = 60 * 24 * 120;

const cache = new Map<string, Bar[]>();

export function demoMinuteBars(symbol: string): Bar[] {
    const hit = cache.get(symbol);
    if (hit) return hit;
    const cfg = SYMBOLS[symbol];
    const rand = rng(cfg.seed);
    const out: Bar[] = [];
    let price = cfg.start;
    let drift = 0;
    for (let i = HISTORY_MINUTES; i > 0; i--) {
        const time = NOW - i * MINUTE;
        drift = drift * 0.97 + (rand() - 0.5) * cfg.vol * 0.004;
        const open = price;
        let hi = open;
        let lo = open;
        for (let k = 0; k < 4; k++) {
            price *= 1 + (rand() - 0.5) * cfg.vol + drift;
            hi = Math.max(hi, price);
            lo = Math.min(lo, price);
        }
        out.push({ time, open, high: hi, low: lo, close: price, volume: Math.round(20 + 600 * rand() ** 4 * (1 + Math.abs(drift) * 1500)) });
    }
    cache.set(symbol, out);
    return out;
}

export const demoDatafeed: Datafeed = {
    async resolveSymbol(symbol: string): Promise<SymbolInfo> {
        const s = symbol.toUpperCase();
        if (!SYMBOLS[s]) throw new Error(`Unknown symbol ${symbol}`);
        return { symbol: s, name: SYMBOLS[s].name, resolutions: ['1', '60', '1D'], exchange: 'Demo', type: 'crypto' as const, logoUrl: undefined };
    },
    async getBars(symbol, resolution, to: Time, countBack) {
        await new Promise((r) => setTimeout(r, 120));
        const minutes = demoMinuteBars(symbol);
        const all = resolution === '1' ? minutes : aggregateBars(minutes, resolution);
        const upto = all.filter((b) => b.time < to);
        return { bars: upto.slice(-countBack), noMore: upto.length <= countBack };
    },
    subscribeBars(symbol, resolution, onBar) {
        const rand = rng(Date.now());
        const minutes = demoMinuteBars(symbol);
        let last = { ...(resolution === '1' ? minutes : aggregateBars(minutes, resolution)).slice(-1)[0] };
        const id = setInterval(() => {
            const c = last.close * (1 + (rand() - 0.5) * 0.0015);
            last = { ...last, close: c, high: Math.max(last.high, c), low: Math.min(last.low, c), volume: (last.volume ?? 0) + Math.round(rand() * 20) };
            onBar(last);
        }, 1000);
        return () => clearInterval(id);
    },
    async getMarks(symbol, from, to) {
        // A few made-up trades and news items so the marks layer has something to show.
        const bars = demoMinuteBars(symbol).filter((b) => b.time >= from && b.time <= to);
        if (bars.length < 3000) return [];
        const at = (k: number) => bars[Math.floor(bars.length * k)];
        return [
            { time: at(0.55).time, kind: 'buy', text: `Bought ${symbol} at ${at(0.55).close.toFixed(2)}` },
            { time: at(0.72).time, kind: 'sell', text: `Sold ${symbol} at ${at(0.72).close.toFixed(2)}` },
            { time: at(0.8).time, kind: 'news', text: `${symbol}: exchange lists new perpetual futures` },
            { time: at(0.92).time, kind: 'alert', text: 'Price alert triggered' },
        ];
    },
    async searchSymbols(query: string) {
        return Object.entries(SYMBOLS)
            .filter(([s, v]) => s.includes(query.toUpperCase()) || v.name.toLowerCase().includes(query.toLowerCase()))
            .map(([s, v]) => ({ symbol: s, name: v.name, resolutions: ['1', '60', '1D'], exchange: 'Demo', type: 'crypto' as const, logoUrl: undefined }));
    },
};
