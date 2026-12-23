import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { aggregateBars, type Bar } from '@finmates/charts-core';
import type { PriceLine, TradeSignal } from '@finmates/charts-core';
import { FinmatesChart, FinmatesMultiChart, Sparkline, ToolbarButton, localLayoutStore, type ChartState } from '@finmates/charts-react';

const layouts = localLayoutStore();
import { TOOLS } from '@finmates/charts-drawings';
import { demoDatafeed, demoMinuteBars } from './demoDatafeed';
import { LpDemo } from './LpDemo';
import { TimeDemo } from './TimeDemo';
import { runBench } from './bench';

Object.assign(window, { runBench, fmToolTypes: TOOLS.map((t) => t.type), fmToolPoints: TOOLS.map((t) => (isFinite(t.points) ? t.points : 5)) });

const SAVED = 'finmates-charts-playground';

function loadSaved(): Partial<ChartState> | undefined {
    try {
        return JSON.parse(localStorage.getItem(SAVED) ?? 'null') ?? undefined;
    } catch {
        return undefined;
    }
}

function App() {
    const params = new URLSearchParams(location.search);
    const [theme, setTheme] = useState<'dark' | 'light'>(params.get('theme') === 'light' ? 'light' : 'dark');
    const [symbol, setSymbol] = useState(params.get('symbol') ?? 'BTC');
    const [lines, setLines] = useState<PriceLine[]>([
        { id: 'a1', kind: 'alert', price: 40500, title: 'Alert', draggable: true, cancellable: true },
        { id: 'o1', kind: 'order', price: 38200, title: 'Limit buy', quantity: '0.25', draggable: true, cancellable: true },
        { id: 'p1', kind: 'position', price: 37900, title: 'Long', quantity: '0.40', text: '+$412.30', pnl: 412.3 },
    ]);
    useEffect(() => void Object.assign(window, { priceLines: lines }), [lines]);
    // ?signals shows a signal of your own and one from someone you follow; without it, place one by hand.
    const [signals, setSignals] = useState<TradeSignal[]>(
        params.has('signals')
            ? [
                  { id: 's1', side: 'long', entry: 39400, target: 41200, stop: 38600, label: 'Your signal', editable: true, cancellable: true },
                  { id: 's2', side: 'short', entry: 40900, target: 39900, stop: 41500, label: '@alice', muted: true },
              ]
            : [],
    );
    useEffect(() => void Object.assign(window, { signals }), [signals]);
    const initial = useMemo(() => (params.has('fresh') ? undefined : loadSaved()), []);
    // ?view=simple opens the short toolbar.
    const [mode, setMode] = useState<'simple' | 'advanced'>(params.get('view') === 'simple' ? 'simple' : 'advanced');
    const [starred, setStarred] = useState(false);
    const bg = theme === 'dark' ? '#0e0f11' : '#f2f3f5';
    const text = theme === 'dark' ? '#d6d8de' : '#1f2329';
    const rows = useMemo(
        () =>
            ['BTC', 'ETH', 'SOL'].map((s) => {
                const hourly = aggregateBars(demoMinuteBars(s), '1h').slice(-24 * 7);
                const daily = aggregateBars(demoMinuteBars(s), '1d').slice(-30);
                const first = hourly[0].close;
                const last = hourly[hourly.length - 1].close;
                return { s, hourly, daily, last, change: ((last - first) / first) * 100 };
            }),
        [],
    );
    if (params.get('demo') === 'multi')
        return (
            <div style={{ height: '100%', padding: 8, background: bg }}>
                <FinmatesMultiChart datafeed={demoDatafeed} symbols={['BTC', 'ETH', 'SOL', 'BTC']} layout="4" theme={theme} timeZone="UTC" defaultIndicators={[{ type: 'ema', inputs: { length: 21 } }]} />
            </div>
        );
    if (params.get('demo') === 'time')
        return (
            <div style={{ minHeight: '100%', background: bg, color: text }}>
                <TimeDemo theme={theme} />
            </div>
        );
    if (params.get('demo') === 'lp')
        return (
            <div style={{ height: '100%', padding: 8, background: bg, color: text, font: '13px -apple-system, Segoe UI, Roboto, sans-serif' }}>
                <LpDemo theme={theme} />
            </div>
        );
    return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: bg, color: text, font: '13px -apple-system, Segoe UI, Roboto, sans-serif' }}>
            <div style={{ flex: 1, minHeight: 420, padding: 8 }} id="chart">
                <FinmatesChart
                    datafeed={demoDatafeed}
                    symbol={symbol}
                    interval="1h"
                    theme={theme}
                    timeZone="UTC"
                    defaultIndicators={[{ type: 'ema', inputs: { length: 21 } }, { type: 'bb' }, { type: 'rsi' }]}
                    initialState={initial}
                    onStateChange={(s) => localStorage.setItem(SAVED, JSON.stringify(s))}
                    onSymbolChange={setSymbol}
                    onThemeToggle={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                    // ?window=FROM,TO (Unix seconds) opens on that stretch of time.
                    initialView={params.has('window') ? { from: Number(params.get('window')!.split(',')[0]), to: Number(params.get('window')!.split(',')[1]) } : undefined}
                    // ?off=themeSwitch,replay hides those parts.
                    features={Object.fromEntries((params.get('off') ?? '').split(',').filter(Boolean).map((f) => [f, false]))}
                    {...(params.has('view')
                        ? {
                              mode,
                              onModeChange: setMode,
                              defaultRange: mode === 'simple' && !initial ? '1M' : undefined,
                              // ?own adds a button of the app's own to the toolbar.
                              toolbarEnd: params.has('own') ? (
                                  <ToolbarButton title={starred ? 'Remove from favourites' : 'Add to favourites'} active={starred} onClick={() => setStarred((v) => !v)}>
                                      {starred ? '★' : '☆'}
                                  </ToolbarButton>
                              ) : undefined,
                          }
                        : {})}
                    onMount={(api) => void Object.assign(window, { fm: api })}
                    layoutStore={layouts}
                    priceLines={symbol === 'BTC' ? lines : []}
                    onPriceLineMove={(l, price) => setLines((ls) => ls.map((x) => (x.id === l.id ? { ...x, price: Math.round(price * 100) / 100 } : x)))}
                    onPriceLineCancel={(l) => setLines((ls) => ls.filter((x) => x.id !== l.id))}
                    signals={symbol === 'BTC' ? signals : []}
                    onSignalChange={(sig, next) => setSignals((all) => all.map((x) => (x.id === sig.id ? next : x)))}
                    onSignalCancel={(sig) => setSignals((all) => all.filter((x) => x.id !== sig.id))}
                    onCreateSignal={(sig) => setSignals((all) => [...all, { ...sig, id: `s${Date.now()}`, label: 'Your signal', editable: true, cancellable: true }])}
                    signalActionLabel="Publish signal"
                    onShare={({ picture }) => picture && window.open(URL.createObjectURL(picture), '_blank')}
                    onCreateAlert={(price) => setLines((ls) => [...ls, { id: `a${Date.now()}`, kind: 'alert', price, title: 'Alert', draggable: true, cancellable: true }])}
                    style={{ borderRadius: 8, border: `1px solid ${theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.1)'}` }}
                />
            </div>
            <div style={{ overflowX: 'auto', flex: 'none' }}>
            <table id="list" style={{ margin: '0 8px 8px', borderCollapse: 'collapse' }}>
                <thead>
                    <tr style={{ color: theme === 'dark' ? '#8b8f98' : '#6b7280', textAlign: 'left' }}>
                        <th style={{ padding: 6 }}>Token</th>
                        <th>Price</th>
                        <th>7d</th>
                        <th>7d line</th>
                        <th>7d area</th>
                        <th>30d bars</th>
                        <th>30d candles</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r) => (
                        <tr key={r.s} style={{ cursor: 'pointer' }} onClick={() => setSymbol(r.s)}>
                            <td style={{ padding: 6, fontWeight: 600 }}>{r.s}</td>
                            <td>{r.last.toFixed(2)}</td>
                            <td style={{ color: r.change >= 0 ? '#26a69a' : '#ef5350' }}>{r.change.toFixed(2)}%</td>
                            <td><Sparkline data={r.hourly.map((b: Bar) => b.close)} theme={theme} label={`${r.s} 7 days`} /></td>
                            <td><Sparkline data={r.hourly.map((b: Bar) => b.close)} type="area" theme={theme} lastDot baseline /></td>
                            <td><Sparkline data={r.daily.map((b: Bar) => b.close)} type="bars" theme={theme} baseline={r.daily[0].close} /></td>
                            <td><Sparkline data={r.daily} type="candles" theme={theme} /></td>
                        </tr>
                    ))}
                </tbody>
            </table>
            </div>
        </div>
    );
}

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <App />
    </StrictMode>,
);
