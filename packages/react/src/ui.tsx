import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Icons } from './icons';

/** Closes on outside click or Escape. */
export interface Anchor {
    getBoundingClientRect(): DOMRect;
    contains?(node: Node): boolean;
}

/** An anchor at a point on the page (context menus). */
export function pointAnchor(x: number, y: number): Anchor {
    return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
}

function useDismiss(ref: RefObject<HTMLElement>, onClose: () => void, ignore?: RefObject<Anchor>): void {
    useEffect(() => {
        const down = (e: PointerEvent) => {
            const t = e.target as Node;
            if (ref.current?.contains(t) || ignore?.current?.contains?.(t)) return;
            onClose();
        };
        const key = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                onClose();
            }
        };
        document.addEventListener('pointerdown', down, true);
        document.addEventListener('keydown', key, true);
        return () => {
            document.removeEventListener('pointerdown', down, true);
            document.removeEventListener('keydown', key, true);
        };
    }, [ref, onClose, ignore]);
}

/** A menu that opens under (or beside) a button, positioned inside the chart's root element. */
export function Popover({
    anchor,
    root,
    side = 'bottom',
    onClose,
    children,
    width,
}: {
    anchor: Anchor;
    root: HTMLElement;
    side?: 'bottom' | 'right';
    onClose: () => void;
    children: ReactNode;
    width?: number;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const anchorRef = useRef<Anchor>(anchor);
    anchorRef.current = anchor;
    const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: 0 });
    useDismiss(ref, onClose, anchorRef);
    useLayoutEffect(() => {
        const a = anchor.getBoundingClientRect();
        const r = root.getBoundingClientRect();
        const el = ref.current;
        const w = el?.offsetWidth ?? 200;
        const h = el?.offsetHeight ?? 200;
        let left = side === 'bottom' ? a.left - r.left : a.right - r.left + 4;
        let top = side === 'bottom' ? a.bottom - r.top + 4 : a.top - r.top;
        left = Math.max(4, Math.min(left, r.width - w - 4));
        top = Math.max(4, Math.min(top, r.height - h - 4));
        setPos({ left, top });
    }, [anchor, root, side]);
    return (
        <div ref={ref} className="fmc-pop" style={{ ...pos, width }} role="menu">
            {children}
        </div>
    );
}

export function MenuItem({ icon, label, hint, on, onClick }: { icon?: ReactNode; label: ReactNode; hint?: ReactNode; on?: boolean; onClick: () => void }) {
    return (
        <button type="button" role="menuitem" className={`fmc-item${on ? ' fmc-on' : ''}`} onClick={onClick}>
            {icon}
            <span>{label}</span>
            {hint !== undefined && <span className="fmc-hint">{hint}</span>}
        </button>
    );
}

export function Modal({ title, onClose, children, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useDismiss(ref, onClose);
    return (
        <div className="fmc-modal-bg">
            <div ref={ref} className="fmc-modal" role="dialog" aria-modal="true">
                <div className="fmc-modal-h">
                    <span className="fmc-grow">{title}</span>
                    <IconButton icon="close" title="Close" onClick={onClose} />
                </div>
                <div className="fmc-modal-b">{children}</div>
                {footer && <div className="fmc-modal-f">{footer}</div>}
            </div>
        </div>
    );
}

export function IconButton({
    icon,
    title,
    onClick,
    on,
    disabled,
    children,
    buttonRef,
}: {
    icon?: string;
    title: string;
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
    on?: boolean;
    disabled?: boolean;
    children?: ReactNode;
    buttonRef?: (el: HTMLButtonElement | null) => void;
}) {
    return (
        <button
            ref={buttonRef}
            type="button"
            className="fmc-btn"
            title={title}
            aria-label={title}
            aria-pressed={on === undefined ? undefined : on}
            disabled={disabled}
            onClick={onClick}
        >
            {icon && Icons[icon]}
            {children}
        </button>
    );
}

/** A button for the chart's toolbar that looks like its own: pass it in `toolbarEnd`. `children` is your icon or a short label. */
export function ToolbarButton({ title, onClick, active, disabled, children }: { title: string; onClick: () => void; active?: boolean; disabled?: boolean; children: ReactNode }) {
    return (
        <button type="button" className="fmc-btn" title={title} aria-label={title} aria-pressed={active} disabled={disabled} onClick={onClick}>
            {children}
        </button>
    );
}

export const PALETTE = [
    '#2962ff', '#2688eb', '#00bcd4', '#089981', '#4caf50', '#cddc39', '#ffeb3b', '#ff9800',
    '#f23645', '#e91e63', '#9c27b0', '#673ab7', '#787b86', '#b2b5be', '#ffffff', '#000000',
];

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
    return (
        <div>
            <div className="fmc-swatches">
                {PALETTE.map((c) => (
                    <button key={c} type="button" title={c} aria-label={c} style={{ background: c, outline: c === value ? '2px solid var(--fmc-accent)' : undefined }} onClick={() => onChange(c)} />
                ))}
            </div>
            <div style={{ padding: '0 6px 6px' }}>
                <input className="fmc-input" type="color" value={value.startsWith('#') && value.length === 7 ? value : '#2962ff'} onChange={(e) => onChange(e.target.value)} aria-label="Custom color" />
            </div>
        </div>
    );
}
