import { describe, expect, it } from 'vitest';
import { CHART_FEATURES, featureOn } from './features';

describe('chart features', () => {
    it('everything is on unless it is turned off', () => {
        expect(featureOn(undefined, 'replay')).toBe(true);
        expect(featureOn({}, 'replay')).toBe(true);
        expect(featureOn({ replay: true }, 'replay')).toBe(true);
        expect(featureOn({ replay: false }, 'replay')).toBe(false);
        expect(featureOn({ replay: false }, 'themeSwitch')).toBe(true);
    });

    it('the list names every part once', () => {
        const ids = CHART_FEATURES.map((f) => f.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.length).toBe(24);
        for (const f of CHART_FEATURES) expect(f.label.length > 0 && f.covers.length > 0).toBe(true);
    });
});
