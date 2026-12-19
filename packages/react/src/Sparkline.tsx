import { useEffect, useRef, type CSSProperties } from 'react';
import { darkTheme, drawSparkline, lightTheme, type ChartTheme, type SparklineType, type SparkPoint } from '@finmates/charts-core';

export interface SparklineProps {
    data: readonly SparkPoint[];
    type?: SparklineType;
    width?: number | string;
    height?: number | string;
    theme?: 'dark' | 'light';
    themeOverrides?: Partial<ChartTheme>;
    /** Fixed color instead of green/red by the change. */
    color?: string;
    lineWidth?: number;
    baseline?: boolean | number;
    lastDot?: boolean;
    /** Read out to screen readers, e.g. "BTC, up 2.4% over 7 days". */
    label?: string;
    className?: string;
    style?: CSSProperties;
}

/** Small chart for list rows and cards. Redraws only when its data, size or colors change. */
export function Sparkline({ data, type = 'line', width = 120, height = 36, theme = 'dark', themeOverrides, color, lineWidth, baseline, lastDot, label, className, style }: SparklineProps) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const t = { ...(theme === 'light' ? lightTheme : darkTheme), ...themeOverrides };
        const draw = () => drawSparkline(el, data, { type, theme: t, color, lineWidth, baseline, lastDot });
        draw();
        if (typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(draw);
        ro.observe(el);
        return () => ro.disconnect();
    }, [data, type, theme, themeOverrides, color, lineWidth, baseline, lastDot]);
    return <canvas ref={ref} className={className} role="img" aria-label={label} style={{ width, height, display: 'block', ...style }} />;
}
