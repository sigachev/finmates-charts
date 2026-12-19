import { useState } from 'react';
import { aggregateBars } from '@finmates/charts-core';
import { EventMarks, ExpectedMoveCone, PriceProfile, RangeBand, StrikeLines, volumeProfile, type ProfileBucket } from '@finmates/charts-crypto';
import { FinmatesChart } from '@finmates/charts-react';
import { demoDatafeed, demoMinuteBars } from './demoDatafeed';

/** Liquidity by price for a made-up pool: most of it near the current price. */
function demoLiquidity(center: number): ProfileBucket[] {
    const out: ProfileBucket[] = [];
    const step = center * 0.004;
    for (let i = -40; i <= 40; i++) {
        const price = center + i * step;
        const value = Math.exp(-(i * i) / 260) * (0.6 + 0.4 * Math.abs(Math.sin(i * 1.7))) * 1e6;
        out.push({ price, size: step, value });
    }
    return out;
}

export function LpDemo({ theme }: { theme: 'dark' | 'light' }) {
    const [range, setRange] = useState({ lower: 0, upper: 0 });
    const [profile, setProfile] = useState<'liquidity' | 'volume'>('liquidity');
    return (
        <div style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', padding: '0 4px' }}>
                <strong>ETH / USDC · 0.05%</strong>
                <span>
                    Plan range: {range.lower.toFixed(2)} – {range.upper.toFixed(2)}
                </span>
                <label>
                    <input type="radio" checked={profile === 'liquidity'} onChange={() => setProfile('liquidity')} /> Pool liquidity
                </label>
                <label>
                    <input type="radio" checked={profile === 'volume'} onChange={() => setProfile('volume')} /> Volume by price
                </label>
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
                <FinmatesChart
                    key={profile}
                    datafeed={demoDatafeed}
                    symbol="ETH"
                    interval="60"
                    theme={theme}
                    timeZone="UTC"
                    onReady={({ chart, price }) => {
                        const bars = aggregateBars(demoMinuteBars('ETH'), '60');
                        const last = bars[bars.length - 1].close;
                        const lower = last * 0.94;
                        const upper = last * 1.05;
                        setRange({ lower, upper });
                        const liq = new PriceProfile(chart, profile === 'liquidity' ? demoLiquidity(last) : volumeProfile(bars.slice(-500), 48), {
                            valueArea: profile === 'volume',
                            widthRatio: 0.18,
                        });
                        const t0 = bars[bars.length - 120].time;
                        const band = new RangeBand(chart, {
                            lower,
                            upper,
                            from: t0,
                            mode: 'plan',
                            label: 'Your range',
                            caption: 'Fees ~ $14/day',
                            onChange: (lo, hi) => setRange({ lower: lo, upper: hi }),
                        });
                        const marks = new EventMarks(chart, [
                            { time: t0, kind: 'add', text: 'Added 1.2 ETH + 2,800 USDC' },
                            { time: bars[bars.length - 70].time, kind: 'collect', text: 'Collected $41.20 fees' },
                            { time: bars[bars.length - 30].time, kind: 'rebalance', text: 'Moved range to 2,180 – 2,460' },
                            { time: bars[bars.length - 12].time, kind: 'sell', price: bars[bars.length - 12].close, text: 'Sold 0.4 ETH' },
                        ]);
                        const cone = new ExpectedMoveCone(chart, { volatility: 0.6, bars: 30 });
                        // Leave room right of the last bar for the cone.
                        const off = chart.on('seriesData', ({ series, kind }) => {
                            if (series === price && kind === 'data' && price.getData().length) {
                                off();
                                setTimeout(() => {
                                    chart.timeScale.scrollToRealtime(34);
                                    chart.invalidate();
                                });
                            }
                        });
                        const strikes = new StrikeLines(chart, [{ price: Math.round(last * 0.9 / 50) * 50, kind: 'put', label: 'Hedge: put' }]);
                        return () => [liq, band, marks, cone, strikes].forEach((x) => x.destroy());
                    }}
                />
            </div>
        </div>
    );
}
