import { TOOL_BY_TYPE, type Drawing, type DrawingManager } from '@finmates/charts-drawings';
import type { IndicatorManager } from '@finmates/charts-indicators';
import { Icons } from './icons';
import { IconButton } from './ui';

/** Everything on the chart in one list: indicators and drawings, each with show/hide, lock, settings and delete. */
export function ObjectList({
    drawings,
    indicators,
    selectedId,
    onIndicatorSettings,
    onDrawingSettings,
}: {
    drawings: DrawingManager;
    indicators: IndicatorManager;
    selectedId?: string;
    onIndicatorSettings: (uid: string) => void;
    onDrawingSettings: (d: Drawing) => void;
}) {
    const inds = indicators.list();
    // Newest drawings first: that is the order they are stacked on the chart, top down.
    const list = [...drawings.list].reverse();
    return (
        <div style={{ width: 300 }} aria-label="Objects on the chart">
            <div className="fmc-group">Indicators ({inds.length})</div>
            {!inds.length && <div className="fmc-item fmc-mut">None yet</div>}
            {inds.map((ind) => (
                <div key={ind.uid} className="fmc-obj" style={{ opacity: ind.visible ? 1 : 0.55 }}>
                    <button type="button" className="fmc-obj-name" onClick={() => onIndicatorSettings(ind.uid)} title="Settings">
                        {Icons.indicators}
                        <span>{ind.label}</span>
                    </button>
                    <IconButton icon={ind.visible ? 'eye' : 'eyeOff'} title={ind.visible ? `Hide ${ind.def.shortName}` : `Show ${ind.def.shortName}`} onClick={() => indicators.update(ind.uid, { visible: !ind.visible })} />
                    <IconButton icon="trash" title={`Remove ${ind.def.shortName}`} onClick={() => indicators.remove(ind.uid)} />
                </div>
            ))}
            <div className="fmc-group">Drawings ({list.length})</div>
            {!list.length && <div className="fmc-item fmc-mut">None yet</div>}
            {list.map((d) => {
                const tool = TOOL_BY_TYPE[d.type];
                const name = d.style.text && d.style.text.length <= 28 ? `${tool?.name ?? d.type}: ${d.style.text}` : tool?.name ?? d.type;
                return (
                    <div key={d.id} className={`fmc-obj${d.id === selectedId ? ' fmc-on' : ''}`} style={{ opacity: d.visible ? 1 : 0.55 }}>
                        <button type="button" className="fmc-obj-name" onClick={() => drawings.select(d.id)} onDoubleClick={() => onDrawingSettings(d)} title="Select">
                            <span style={{ color: d.style.color, display: 'inline-flex' }}>{Icons[d.type] ?? Icons.trendLine}</span>
                            <span>{name}</span>
                        </button>
                        <IconButton icon={d.locked ? 'lock' : 'unlock'} title={d.locked ? 'Unlock' : 'Lock'} onClick={() => drawings.update(d.id, { locked: !d.locked })} />
                        <IconButton icon={d.visible ? 'eye' : 'eyeOff'} title={d.visible ? 'Hide' : 'Show'} onClick={() => drawings.update(d.id, { visible: !d.visible })} />
                        <IconButton icon="trash" title="Delete" onClick={() => drawings.remove(d.id)} />
                    </div>
                );
            })}
        </div>
    );
}
