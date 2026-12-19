import { useEffect, useMemo, useState } from 'react';
import type { Datafeed, SymbolDetails } from '@finmates/charts-core';
import { INDICATORS, type IndicatorInstance, type IndicatorManager, type InputValue, type PlotStyle } from '@finmates/charts-indicators';
import { IconButton, Modal } from './ui';

export function IndicatorPicker({
    indicators,
    onPick,
    onSettings,
    onClose,
}: {
    indicators: IndicatorManager;
    onPick: (id: string) => void;
    onSettings: (uid: string) => void;
    onClose: () => void;
}) {
    const [q, setQ] = useState('');
    const [focus, setFocus] = useState(0);
    const [, setTick] = useState(0);
    useEffect(() => indicators.on('change', () => setTick((n) => n + 1)), [indicators]);
    const active = indicators.list();
    const list = useMemo(() => {
        const s = q.trim().toLowerCase();
        return INDICATORS.filter((d) => !s || d.name.toLowerCase().includes(s) || d.shortName.toLowerCase().includes(s));
    }, [q]);
    const groups = useMemo(() => {
        const m = new Map<string, typeof list>();
        for (const d of list) m.set(d.category, [...(m.get(d.category) ?? []), d]);
        return [...m.entries()];
    }, [list]);
    return (
        <Modal title="Indicators" onClose={onClose}>
            <input
                className="fmc-input"
                autoFocus
                placeholder="Search"
                value={q}
                onChange={(e) => {
                    setQ(e.target.value);
                    setFocus(0);
                }}
                onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') setFocus((f) => Math.min(list.length - 1, f + 1));
                    if (e.key === 'ArrowUp') setFocus((f) => Math.max(0, f - 1));
                    if (e.key === 'Enter' && list[focus]) onPick(list[focus].id);
                }}
                aria-label="Search indicators"
            />
            <div style={{ marginTop: 6 }}>
                {active.length > 0 && !q.trim() && (
                    <div aria-label="Indicators on the chart">
                        <div className="fmc-group">On the chart ({active.length})</div>
                        {active.map((ind) => (
                            <div key={ind.uid} className="fmc-obj" style={{ opacity: ind.visible ? 1 : 0.55 }}>
                                <button type="button" className="fmc-obj-name" onClick={() => onSettings(ind.uid)} title="Settings">
                                    <span>{ind.label}</span>
                                </button>
                                <IconButton icon={ind.visible ? 'eye' : 'eyeOff'} title={ind.visible ? `Hide ${ind.def.shortName}` : `Show ${ind.def.shortName}`} onClick={() => indicators.update(ind.uid, { visible: !ind.visible })} />
                                <IconButton icon="trash" title={`Remove ${ind.def.shortName}`} onClick={() => indicators.remove(ind.uid)} />
                            </div>
                        ))}
                    </div>
                )}
                {groups.map(([cat, defs]) => (
                    <div key={cat}>
                        <div className="fmc-group">{cat}</div>
                        {defs.map((d) => (
                            <button key={d.id} type="button" className={`fmc-item${list[focus] === d ? ' fmc-focus' : ''}`} onClick={() => onPick(d.id)}>
                                <span>{d.name}</span>
                                <span className="fmc-hint">{d.overlay ? 'On price' : 'Own pane'}</span>
                            </button>
                        ))}
                    </div>
                ))}
                {!list.length && <div className="fmc-group">Nothing found</div>}
            </div>
        </Modal>
    );
}

export function IndicatorSettings({
    instance,
    onApply,
    onClose,
}: {
    instance: IndicatorInstance;
    onApply: (inputs: Record<string, InputValue>, styles: Record<string, PlotStyle>) => void;
    onClose: () => void;
}) {
    const def = instance.def;
    const [inputs, setInputs] = useState<Record<string, InputValue>>({ ...instance.inputs });
    const [styles, setStyles] = useState<Record<string, PlotStyle>>(() =>
        Object.fromEntries(def.plots.map((p) => [p.id, { ...instance.plotStyle(p.id) }])),
    );
    return (
        <Modal
            title={def.name}
            onClose={onClose}
            footer={
                <>
                    <button type="button" className="fmc-btn" onClick={onClose}>
                        Cancel
                    </button>
                    <button type="button" className="fmc-btn fmc-primary" onClick={() => onApply(inputs, styles)}>
                        Apply
                    </button>
                </>
            }
        >
            {def.inputs.length > 0 && <div className="fmc-group">Inputs</div>}
            {def.inputs.map((i) => (
                <label key={i.id} className="fmc-field">
                    <span>{i.label}</span>
                    {i.type === 'bool' ? (
                        <input type="checkbox" checked={Boolean(inputs[i.id])} onChange={(e) => setInputs({ ...inputs, [i.id]: e.target.checked })} />
                    ) : i.type === 'select' || i.type === 'source' ? (
                        <select className="fmc-input" value={String(inputs[i.id])} onChange={(e) => setInputs({ ...inputs, [i.id]: e.target.value })}>
                            {(i.options ?? ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4']).map((o) => (
                                <option key={o}>{o}</option>
                            ))}
                        </select>
                    ) : (
                        <input
                            className="fmc-input"
                            type="number"
                            min={i.min}
                            max={i.max}
                            step={i.step ?? (i.type === 'int' ? 1 : 0.1)}
                            value={Number(inputs[i.id])}
                            onChange={(e) => {
                                const v = Number(e.target.value);
                                if (!isNaN(v)) setInputs({ ...inputs, [i.id]: i.type === 'int' ? Math.round(v) : v });
                            }}
                        />
                    )}
                </label>
            ))}
            <div className="fmc-group">Style</div>
            {def.plots.map((p) => {
                const st = styles[p.id];
                return (
                    <div key={p.id} className="fmc-field">
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <input type="checkbox" checked={st.visible !== false} onChange={(e) => setStyles({ ...styles, [p.id]: { ...st, visible: e.target.checked } })} />
                            {p.title}
                        </label>
                        <span style={{ display: 'flex', gap: 6 }}>
                            <input
                                type="color"
                                aria-label={`${p.title} color`}
                                value={st.color?.startsWith('#') && st.color.length === 7 ? st.color : '#2962ff'}
                                onChange={(e) => setStyles({ ...styles, [p.id]: { ...st, color: e.target.value } })}
                                style={{ width: 40, height: 30, border: 0, background: 'none', padding: 0 }}
                            />
                            <select
                                className="fmc-input"
                                aria-label={`${p.title} width`}
                                value={st.lineWidth}
                                onChange={(e) => setStyles({ ...styles, [p.id]: { ...st, lineWidth: Number(e.target.value) } })}
                            >
                                {[1, 1.5, 2, 3, 4].map((w) => (
                                    <option key={w} value={w}>
                                        {w}px
                                    </option>
                                ))}
                            </select>
                        </span>
                    </div>
                );
            })}
        </Modal>
    );
}

export function SymbolSearch({ datafeed, onPick, onClose, title = 'Symbol search' }: { datafeed: Datafeed; onPick: (symbol: string) => void; onClose: () => void; title?: string }) {
    const [q, setQ] = useState('');
    const [results, setResults] = useState<SymbolDetails[]>([]);
    const [focus, setFocus] = useState(0);
    useEffect(() => {
        if (!datafeed.findSymbols) return;
        let alive = true;
        const t = setTimeout(() => {
            datafeed.findSymbols!(q.trim()).then(
                (r) => alive && (setResults(r.slice(0, 50)), setFocus(0)),
                () => alive && setResults([]),
            );
        }, 150);
        return () => {
            alive = false;
            clearTimeout(t);
        };
    }, [q, datafeed]);
    return (
        <Modal title={title} onClose={onClose}>
            <input
                className="fmc-input"
                autoFocus
                placeholder="Symbol or name"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') setFocus((f) => Math.min(results.length - 1, f + 1));
                    if (e.key === 'ArrowUp') setFocus((f) => Math.max(0, f - 1));
                    if (e.key === 'Enter') {
                        const pick = results[focus]?.symbol ?? q.trim();
                        if (pick) onPick(pick);
                    }
                }}
                aria-label="Search symbols"
            />
            <div style={{ marginTop: 6 }}>
                {results.map((s, i) => (
                    <button key={s.symbol} type="button" className={`fmc-item${i === focus ? ' fmc-focus' : ''}`} onClick={() => onPick(s.symbol)}>
                        {s.logoUrl ? <img src={s.logoUrl} alt="" width={20} height={20} style={{ borderRadius: 10 }} /> : null}
                        <span className="fmc-sym">{s.symbol}</span>
                        <span className="fmc-mut">{s.name}</span>
                        <span className="fmc-hint">{[s.type, s.exchange].filter(Boolean).join(' · ')}</span>
                    </button>
                ))}
            </div>
        </Modal>
    );
}
