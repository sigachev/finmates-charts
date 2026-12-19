import { useState } from 'react';
import { withAlpha } from '@finmates/charts-core';
import { FIB_EXT_LEVELS, FIB_LEVELS, TOOL_BY_TYPE, type Drawing, type DrawingStyle } from '@finmates/charts-drawings';
import { PALETTE } from './ui';

const LINES = ['trendLine', 'ray', 'extendedLine', 'arrow'];
const FIBS = ['fibRetracement', 'fibExtension'];
const TEXT = ['text', 'callout'];

/** Parses "0, 0.5, 1.618" into levels; null when anything isn't a number. */
export function parseLevels(text: string): number[] | null {
    const parts = text.split(/[\s,;]+/).filter(Boolean);
    if (!parts.length) return null;
    const out = parts.map(Number);
    if (out.some((v) => !isFinite(v) || Math.abs(v) > 100)) return null;
    return [...new Set(out)].sort((a, b) => a - b);
}

/** Settings of a drawing beyond colour and line: text, fill, extending, Fibonacci levels. */
export function DrawingStyleForm({ drawing, onChange }: { drawing: Drawing; onChange: (style: Partial<DrawingStyle>) => void }) {
    const st = drawing.style;
    const own = TOOL_BY_TYPE[drawing.type]?.style ?? {};
    // Any tool with levels (Fibonacci tools, Gann box, regression channel) gets the levels box.
    const fib = FIBS.includes(drawing.type) || own.levels !== undefined;
    const defaults = own.levels ?? (drawing.type === 'fibExtension' ? FIB_EXT_LEVELS : FIB_LEVELS);
    const hasText = TEXT.includes(drawing.type) || own.text !== undefined;
    const levelsLabel = drawing.type === 'regressionTrend' ? 'Width (standard deviations)' : drawing.type === 'fibTimeZones' ? 'Lines at (bars × first gap)' : 'Levels';
    const [text, setText] = useState(st.text ?? '');
    const [levels, setLevels] = useState((st.levels ?? defaults).join(', '));
    const parsed = parseLevels(levels);
    return (
        <div style={{ display: 'grid', gap: 10, padding: 8, width: 260 }}>
            {hasText && (
                <label className="fmc-mut" style={{ display: 'grid', gap: 4 }}>
                    Text
                    <textarea
                        className="fmc-input"
                        autoFocus
                        rows={3}
                        style={{ height: 'auto', resize: 'vertical' }}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        onBlur={() => text !== st.text && onChange({ text })}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onChange({ text });
                        }}
                    />
                </label>
            )}
            {st.fill !== undefined && (
                <div style={{ display: 'grid', gap: 4 }}>
                    <span className="fmc-mut">Fill</span>
                    <div className="fmc-swatches" style={{ padding: 0 }}>
                        <button type="button" title="No fill" aria-label="No fill" onClick={() => onChange({ fill: 'rgba(0,0,0,0)' })} style={{ background: 'transparent', border: '1px dashed var(--fmc-muted)' }} />
                        {PALETTE.map((c) => (
                            <button key={c} type="button" title={c} aria-label={`Fill ${c}`} style={{ background: withAlpha(c, 0.35) }} onClick={() => onChange({ fill: withAlpha(c, 0.15) })} />
                        ))}
                    </div>
                </div>
            )}
            {(LINES.includes(drawing.type) || FIBS.includes(drawing.type)) && (
                <div style={{ display: 'flex', gap: 14 }}>
                    {!FIBS.includes(drawing.type) && (
                        <label className="fmc-check">
                            <input type="checkbox" checked={!!st.extendLeft} onChange={(e) => onChange({ extendLeft: e.target.checked })} /> Extend left
                        </label>
                    )}
                    <label className="fmc-check">
                        <input type="checkbox" checked={!!st.extendRight} onChange={(e) => onChange({ extendRight: e.target.checked })} /> Extend right
                    </label>
                </div>
            )}
            {fib && (
                <>
                    {(FIBS.includes(drawing.type) || own.showLabels !== undefined) && (
                        <label className="fmc-check">
                            <input type="checkbox" checked={st.showLabels !== false} onChange={(e) => onChange({ showLabels: e.target.checked })} /> {FIBS.includes(drawing.type) ? 'Show prices' : 'Show labels'}
                        </label>
                    )}
                    <label className="fmc-mut" style={{ display: 'grid', gap: 4 }}>
                        {levelsLabel}
                        <input
                            className="fmc-input"
                            value={levels}
                            aria-invalid={!parsed}
                            onChange={(e) => setLevels(e.target.value)}
                            onBlur={() => parsed && onChange({ levels: parsed })}
                            onKeyDown={(e) => e.key === 'Enter' && parsed && onChange({ levels: parsed })}
                        />
                        {!parsed && <span style={{ color: 'var(--fmc-down)' }}>Use numbers separated by commas.</span>}
                    </label>
                    <button type="button" className="fmc-btn" style={{ justifySelf: 'start' }} onClick={() => { setLevels(defaults.join(', ')); onChange({ levels: defaults }); }}>
                        Default levels
                    </button>
                </>
            )}
        </div>
    );
}
