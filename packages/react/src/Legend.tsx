import { Fragment, useEffect, useState } from 'react';
import { formatPrice, formatVolume, type Chart, type Pane, type Series } from '@finmates/charts-core';
import type { IndicatorInstance, IndicatorManager } from '@finmates/charts-indicators';
import { IconButton } from './ui';

interface Props {
    chart: Chart;
    price: Series;
    indicators: IndicatorManager;
    title: string;
    interval: string;
    exchange?: string;
    onSettings: (uid: string) => void;
    /** Values only: no hide, settings or remove buttons on indicator rows. */
    fixed?: boolean;
    compare?: { symbol: string; color: string; series: Series }[];
    onRemoveCompare?: (symbol: string) => void;
}

/** Symbol, OHLC and indicator values at the crosshair (or the last bar), one block per pane. */
export function Legend({ chart, price, indicators, title, interval, exchange, onSettings, fixed, compare = [], onRemoveCompare }: Props) {
    const [index, setIndex] = useState<number | null>(null);
    const [, setTick] = useState(0);

    useEffect(() => {
        let frame = 0;
        const redraw = () => {
            if (!frame)
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    setTick((n) => n + 1);
                });
        };
        const offs = [
            chart.on('hover', (c) => setIndex(c.index)),
            chart.on('layoutChange', redraw),
            chart.on('seriesData', redraw),
            indicators.on('change', redraw),
        ];
        return () => {
            cancelAnimationFrame(frame);
            offs.forEach((o) => o());
        };
    }, [chart, indicators]);

    const last = price.alignedLength - 1;
    const i = index === null || index > last ? last : Math.max(0, index);
    const bar = price.at(i);
    const prev = price.at(i - 1);
    const ps = chart.mainPane.priceAxis;
    // The legend always shows prices, also when the axis shows percent or an index.
    const fmt = (v: number) => (!isFinite(v) ? '—' : ps.mode === 'percent' || ps.mode === 'indexed' ? formatPrice(v, price.options.precision) : ps.format(v));
    const close = bar ? ('close' in bar ? bar.close : bar.value) : NaN;
    const prevClose = prev ? ('close' in prev ? prev.close : prev.value) : NaN;
    const change = close - prevClose;
    const dir = change >= 0 ? 'fmc-up' : 'fmc-down';

    const byPane = new Map<Pane, IndicatorInstance[]>();
    for (const ind of indicators.list()) byPane.set(ind.pane, [...(byPane.get(ind.pane) ?? []), ind]);

    const rows = (pane: Pane) =>
        (byPane.get(pane) ?? []).map((ind) => {
            const values = ind.valuesAt(i);
            return (
                <div key={ind.uid} className="fmc-lrow" style={{ opacity: ind.visible ? 1 : 0.5 }}>
                    <span>{ind.label}</span>
                    {ind.visible &&
                        values.map((v) => (
                            <span key={v.id} className="fmc-num" style={{ color: v.color }}>
                                {isFinite(v.value) ? (Math.abs(v.value) >= 1e5 ? formatVolume(v.value) : pane === chart.mainPane ? fmt(v.value) : v.value.toFixed(ind.def.precision ?? 2)) : '—'}
                            </span>
                        ))}
                    {!fixed && (
                    <span className="fmc-lbtns">
                        <IconButton icon={ind.visible ? 'eye' : 'eyeOff'} title={ind.visible ? 'Hide' : 'Show'} onClick={() => indicators.update(ind.uid, { visible: !ind.visible })} />
                        <IconButton icon="gear" title="Settings" onClick={() => onSettings(ind.uid)} />
                        <IconButton icon="close" title="Remove" onClick={() => indicators.remove(ind.uid)} />
                    </span>
                    )}
                </div>
            );
        });

    return (
        <>
            {chart.panes.map((pane) => {
                const isMain = pane === chart.mainPane;
                const content = rows(pane);
                if (!isMain && !content.length) return null;
                // Another pane is shown full size.
                if (pane.height < 20) return null;
                const at = chart.panes.indexOf(pane);
                const big = chart.maximizedPane === pane;
                const paneButtons = chart.panes.length > 1 && (
                    <div className="fmc-pane-btns" style={{ top: pane.top + 2, left: chart.timeAxis.width - 6 }} role="toolbar" aria-label="Pane">
                        {!isMain && !big && at > 1 && <IconButton icon="up" title="Move pane up" onClick={() => chart.movePane(pane, at - 1)} />}
                        {!isMain && !big && at < chart.panes.length - 1 && <IconButton icon="down" title="Move pane down" onClick={() => chart.movePane(pane, at + 1)} />}
                        {!isMain && !big && <IconButton icon="collapse" title={pane.collapsed ? 'Open pane' : 'Collapse pane'} on={pane.collapsed} onClick={() => chart.collapsePane(pane, !pane.collapsed)} />}
                        {!pane.collapsed && <IconButton icon="maximize" title={big ? 'Back to all panes' : 'Maximize pane'} on={big} onClick={() => chart.maximizePane(big ? null : pane)} />}
                    </div>
                );
                return (
                  <Fragment key={pane.id}>
                    {paneButtons}
                    <div className="fmc-legend" style={{ top: pane.top + (pane.collapsed ? 2 : 4) }}>
                        {isMain && (
                            <div className="fmc-lrow" style={{ pointerEvents: 'none' }}>
                                <span className="fmc-title">{title}</span>
                                <span className="fmc-mut fmc-hide-sm">
                                    · {interval}
                                    {exchange ? ` · ${exchange}` : ''}
                                </span>
                                {bar && 'open' in bar ? (
                                    <span className="fmc-num fmc-hide-sm">
                                        <span className="fmc-mut">O</span> <span className={dir}>{fmt(bar.open)}</span> <span className="fmc-mut">H</span>{' '}
                                        <span className={dir}>{fmt(bar.high)}</span> <span className="fmc-mut">L</span> <span className={dir}>{fmt(bar.low)}</span>{' '}
                                        <span className="fmc-mut">C</span> <span className={dir}>{fmt(bar.close)}</span>
                                    </span>
                                ) : (
                                    <span className={`fmc-num ${dir}`}>{fmt(close)}</span>
                                )}
                                {bar && 'open' in bar && <span className={`fmc-num ${dir} fmc-show-sm`}>{fmt(bar.close)}</span>}
                                {isFinite(change) && (
                                    <span className={`fmc-num ${dir}`}>
                                        {change >= 0 ? '+' : ''}
                                        {fmt(change)} ({change >= 0 ? '+' : ''}
                                        {((change / prevClose) * 100).toFixed(2)}%)
                                    </span>
                                )}
                            </div>
                        )}
                        {isMain &&
                            compare.map((c) => {
                                const p = c.series.at(i);
                                const v = p ? ('close' in p ? p.close : p.value) : NaN;
                                const first = (() => {
                                    const { from } = chart.timeAxis.barWindow();
                                    for (let k = Math.max(0, from); k <= i; k++) {
                                        const q = c.series.at(k);
                                        if (q) return 'close' in q ? q.close : q.value;
                                    }
                                    return NaN;
                                })();
                                const ch = ((v - first) / first) * 100;
                                return (
                                    <div key={c.symbol} className="fmc-lrow">
                                        <span style={{ width: 8, height: 8, borderRadius: 4, background: c.color, display: 'inline-block' }} />
                                        <span>{c.symbol}</span>
                                        <span className="fmc-num" style={{ color: c.color }}>
                                            {isFinite(v) ? formatPrice(v) : '—'}
                                        </span>
                                        {isFinite(ch) && (
                                            <span className={`fmc-num ${ch >= 0 ? 'fmc-up' : 'fmc-down'}`}>
                                                {ch >= 0 ? '+' : ''}
                                                {ch.toFixed(2)}%
                                            </span>
                                        )}
                                        {onRemoveCompare && (
                                            <span className="fmc-lbtns">
                                                <IconButton icon="close" title={`Remove ${c.symbol}`} onClick={() => onRemoveCompare(c.symbol)} />
                                            </span>
                                        )}
                                    </div>
                                );
                            })}
                        {content}
                    </div>
                  </Fragment>
                );
            })}
        </>
    );
}
