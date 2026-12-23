import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flipSignal, riskReward, tidyPrice, withLevel, type SignalLevel, type TradeSignal } from '@finmates/charts-core';

const show = (v: number | undefined) => (v === undefined ? '' : String(tidyPrice(v)));

/** A price box that follows the chart while a line is dragged, and the chart follows it while typing. */
function PriceField({ label, value, hint, color, optional, onChange }: { label: string; value: number | undefined; hint?: string; color: string; optional?: boolean; onChange: (v: number | undefined) => void }) {
    const [text, setText] = useState(show(value));
    const focused = useRef(false);
    useEffect(() => {
        if (!focused.current) setText(show(value));
    }, [value]);
    const n = Number(text);
    const empty = text.trim() === '';
    const ok = empty ? !!optional : isFinite(n) && n > 0;
    return (
        <label className="fmc-signal-row">
            <span style={{ color, fontWeight: 600 }}>{label}</span>
            <input
                className="fmc-input fmc-num"
                type="text"
                inputMode="decimal"
                aria-label={`${label} price`}
                aria-invalid={!ok}
                placeholder={optional ? 'None' : undefined}
                value={text}
                onFocus={() => (focused.current = true)}
                onBlur={() => {
                    focused.current = false;
                    setText(show(value));
                }}
                onChange={(e) => {
                    const t = e.target.value.replace(',', '.');
                    setText(t);
                    const v = Number(t);
                    if (t.trim() === '') optional && onChange(undefined);
                    else if (isFinite(v) && v > 0) onChange(v);
                }}
            />
            <span className="fmc-mut fmc-num" style={{ minWidth: 58, textAlign: 'right' }}>
                {hint}
            </span>
        </label>
    );
}

const pct = (entry: number, p: number | undefined) => {
    if (p === undefined || !entry) return '';
    const v = ((p - entry) / entry) * 100;
    return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%`;
};

/**
 * The panel shown while a signal is being placed by hand: long or short, entry, target and stop
 * (typed here or dragged on the chart), the risk/reward, and the buttons to publish or cancel.
 */
export function SignalForm({
    symbol,
    draft,
    busy,
    error,
    actionLabel,
    extras,
    onChange,
    onCancel,
    onSubmit,
}: {
    symbol: string;
    draft: TradeSignal;
    busy?: boolean;
    error?: string | null;
    actionLabel: string;
    /** More fields, shown above the buttons. */
    extras?: ReactNode;
    onChange: (next: TradeSignal) => void;
    onCancel: () => void;
    onSubmit: () => void;
}) {
    const rr = riskReward(draft);
    const set = (level: SignalLevel, v: number | undefined) => {
        if (v === undefined) onChange({ ...draft, [level]: undefined });
        else onChange(withLevel(draft, level, v));
    };
    return (
        <form
            className="fmc-float fmc-signal"
            aria-label="New signal"
            onSubmit={(e) => {
                e.preventDefault();
                onSubmit();
            }}
            onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        >
            <div className="fmc-title" style={{ padding: 0 }}>
                New signal · {symbol}
            </div>
            <div className="fmc-seg" role="radiogroup" aria-label="Direction">
                {(['long', 'short'] as const).map((side) => (
                    <button
                        key={side}
                        type="button"
                        role="radio"
                        aria-checked={draft.side === side}
                        className={draft.side === side ? `fmc-on fmc-${side}` : ''}
                        onClick={() => draft.side !== side && onChange(flipSignal(draft))}
                    >
                        {side === 'long' ? 'Long · price up' : 'Short · price down'}
                    </button>
                ))}
            </div>
            {draft.lockEntry ? (
                <div className="fmc-signal-row">
                    <span style={{ color: draft.side === 'long' ? 'var(--fmc-up)' : 'var(--fmc-down)', fontWeight: 600 }}>Entry</span>
                    <span className="fmc-num" style={{ flex: 1, padding: '0 8px' }}>
                        {show(draft.entry)}
                    </span>
                    <span className="fmc-mut">price now</span>
                </div>
            ) : (
                <PriceField label="Entry" color={draft.side === 'long' ? 'var(--fmc-up)' : 'var(--fmc-down)'} value={draft.entry} onChange={(v) => v !== undefined && set('entry', v)} />
            )}
            <PriceField label="Target" color="var(--fmc-up)" optional value={draft.target} hint={pct(draft.entry, draft.target)} onChange={(v) => set('target', v)} />
            <PriceField label="Stop" color="var(--fmc-down)" optional value={draft.stop} hint={pct(draft.entry, draft.stop)} onChange={(v) => set('stop', v)} />
            <div className="fmc-mut" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span>Drag the lines on the chart to adjust.</span>
                <span className="fmc-num" title="Possible gain divided by possible loss">
                    {rr !== null ? `Risk/reward ${rr.toFixed(2)}` : ''}
                </span>
            </div>
            {extras}
            {error && (
                <div role="alert" style={{ color: 'var(--fmc-down)' }}>
                    {error}
                </div>
            )}
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <button type="button" className="fmc-btn" onClick={onCancel} disabled={busy}>
                    Cancel
                </button>
                <button type="submit" className="fmc-btn fmc-primary" disabled={busy}>
                    {busy ? 'Saving…' : actionLabel}
                </button>
            </div>
        </form>
    );
}
