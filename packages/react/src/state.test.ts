import { describe, expect, it } from 'vitest';
import { migrateChartState } from './state';

describe('saved chart state', () => {
    it('keeps the display options that are real switches and drops the rest', () => {
        const s = migrateChartState({ version: 2, symbol: 'BTC', display: { invert: true, countdown: false, highLow: 'yes', other: true } })!;
        expect(s.display).toEqual({ invert: true, countdown: false });
    });
    it('reads a state saved before display options existed', () => {
        const s = migrateChartState({ version: 2, symbol: 'BTC', interval: '1h', drawings: {} })!;
        expect(s.display).toBeUndefined();
        expect(s.interval).toBe('1h');
    });
});
