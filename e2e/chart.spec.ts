import { expect, test, type Page } from '@playwright/test';

/** Fails the test on any page error or console error. */
function watchErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
    });
    return errors;
}

async function open(page: Page, query = '?fresh') {
    const errors = watchErrors(page);
    await page.goto(`/${query}`);
    await page.waitForFunction(() => (window as any).fm?.price?.getData().length > 100);
    return errors;
}

/** Page coordinates of a bar index and price on the main pane. */
async function at(page: Page, barsFromEnd: number, priceFraction: number) {
    return page.evaluate(
        ([back, f]) => {
            const { chart } = (window as any).fm;
            const r = chart.element.getBoundingClientRect();
            const ts = chart.timeAxis;
            const pane = chart.mainPane;
            return { x: r.left + ts.indexToX(ts.lastIndex - back), y: r.top + pane.top + pane.height * f };
        },
        [barsFromEnd, priceFraction],
    );
}

const drawingCount = (page: Page) => page.evaluate(() => (window as any).fm.drawings.toJSON().length);

test.describe('chart page', () => {
    for (const theme of ['dark', 'light']) {
        for (const width of [1280, 390]) {
            test(`loads in ${theme} at ${width}px without errors or sideways scrolling`, async ({ page }) => {
                await page.setViewportSize({ width, height: 800 });
                const errors = await open(page, `?fresh&theme=${theme}`);
                const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
                expect(overflow).toBeLessThanOrEqual(0);
                // Something is drawn: the canvas isn't one flat colour.
                const varied = await page.evaluate(() => {
                    const c = document.querySelector('canvas') as HTMLCanvasElement;
                    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
                    const seen = new Set<number>();
                    for (let i = 0; i < d.length; i += 4 * 97) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
                    return seen.size;
                });
                expect(varied).toBeGreaterThan(10);
                expect(errors).toEqual([]);
            });
        }
    }

    test('every chart type draws', async ({ page }) => {
        const errors = await open(page);
        const types = await page.evaluate(() => [...document.querySelectorAll('[title^="Chart type"]')].length);
        expect(types).toBe(1);
        for (let i = 0; i < 19; i++) {
            await page.getByRole('button', { name: /^Chart type/ }).click();
            const items = page.locator('.fmc-pop .fmc-item');
            await expect(items).toHaveCount(19);
            await items.nth(i).click();
            await page.waitForTimeout(50);
        }
        expect(errors).toEqual([]);
    });

    test('indicators: add, see in the legend, remove', async ({ page }) => {
        const errors = await open(page);
        await page.getByRole('button', { name: 'Indicators' }).click();
        await page.getByLabel('Search indicators').fill('MACD');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Escape');
        await expect(page.locator('.fmc-legend', { hasText: 'MACD' })).toBeVisible();
        const count = () => page.evaluate(() => (window as any).fm.indicators.list().length);
        expect(await count()).toBe(4);

        // The remove button of a legend row shows without hovering it.
        const row = page.locator('.fmc-lrow', { hasText: 'MACD' });
        await expect(row.getByRole('button', { name: 'Remove' })).toBeVisible();
        await row.getByRole('button', { name: 'Remove' }).click();
        await expect(page.locator('.fmc-legend', { hasText: 'MACD' })).toHaveCount(0);
        expect(await count()).toBe(3);

        // The indicators dialog lists what is on the chart, with a remove button each.
        await page.getByRole('button', { name: 'Indicators' }).click();
        const onChart = page.getByLabel('Indicators on the chart');
        await expect(onChart).toContainText('On the chart (3)');
        await onChart.getByRole('button', { name: /^Remove / }).first().click();
        await expect(onChart).toContainText('On the chart (2)');
        expect(await count()).toBe(2);
        expect(errors).toEqual([]);
    });

    test('drawings: draw, undo, redo, and kept per symbol', async ({ page }) => {
        const errors = await open(page);
        await page.evaluate(() => (window as any).fm.drawings.setTool('trendLine'));
        const a = await at(page, 40, 0.3);
        const b = await at(page, 10, 0.6);
        await page.mouse.click(a.x, a.y);
        await page.mouse.click(b.x, b.y);
        await expect.poll(() => drawingCount(page)).toBe(1);
        await page.getByRole('button', { name: /Undo/ }).click();
        await expect.poll(() => drawingCount(page)).toBe(0);
        await page.getByRole('button', { name: /Redo/ }).click();
        await expect.poll(() => drawingCount(page)).toBe(1);
        // Another symbol starts clean; coming back brings the line back.
        await page.locator('#list tr', { hasText: 'ETH' }).click();
        await expect.poll(() => drawingCount(page)).toBe(0);
        await page.locator('#list tr', { hasText: 'BTC' }).click();
        await expect.poll(() => drawingCount(page)).toBe(1);
        expect(errors).toEqual([]);
    });

    test('Fib extension takes three clicks and its levels can be edited', async ({ page }) => {
        const errors = await open(page);
        await page.evaluate(() => (window as any).fm.drawings.setTool('fibExtension'));
        for (const [back, f] of [[60, 0.7], [40, 0.3], [20, 0.5]] as const) {
            const p = await at(page, back, f);
            await page.mouse.click(p.x, p.y);
        }
        await expect.poll(() => drawingCount(page)).toBe(1);
        const d = await page.evaluate(() => (window as any).fm.drawings.toJSON()[0]);
        expect(d.type).toBe('fibExtension');
        expect(d.points).toHaveLength(3);
        await page.evaluate((id) => (window as any).fm.drawings.select(id), d.id);
        await page.getByRole('button', { name: 'Drawing settings' }).click();
        const levels = page.getByLabel('Levels');
        await levels.fill('0, 1, 1.272, 2');
        await levels.press('Enter');
        await expect.poll(() => page.evaluate(() => (window as any).fm.drawings.toJSON()[0].style.levels)).toEqual([0, 1, 1.272, 2]);
        expect(errors).toEqual([]);
    });

    test('compare a symbol on a percent scale', async ({ page }) => {
        const errors = await open(page);
        await page.getByRole('button', { name: 'Compare symbol' }).click();
        await page.getByRole('dialog').getByText('ETH', { exact: true }).first().click();
        await expect(page.locator('.fmc-legend', { hasText: 'ETH' })).toBeVisible();
        expect(await page.evaluate(() => (window as any).fm.chart.mainPane.priceAxis.mode)).toBe('percent');
        expect(errors).toEqual([]);
    });

    test('alerts and order lines: create and drag', async ({ page }) => {
        const errors = await open(page);
        await page.getByRole('button', { name: 'Add alert' }).click();
        await page.getByRole('button', { name: 'Create alert' }).click();
        const order = await page.evaluate(() => {
            const { chart } = (window as any).fm;
            const r = chart.element.getBoundingClientRect();
            return { x: r.left + chart.plotWidth - 120, y: r.top + chart.mainPane.priceAxis.priceToY(38200) };
        });
        await page.mouse.move(order.x, order.y);
        await page.mouse.down();
        await page.mouse.move(order.x, order.y + 40, { steps: 6 });
        await page.mouse.up();
        const lines = () => page.evaluate(() => (window as any).priceLines as { kind: string; price: number }[]);
        await expect.poll(async () => (await lines()).filter((l) => l.kind === 'alert').length).toBe(2);
        await expect.poll(async () => (await lines()).find((l) => l.kind === 'order')!.price).toBeLessThan(38200);
        expect(errors).toEqual([]);
    });

    test('bar replay hides later bars and brings them back', async ({ page }) => {
        const errors = await open(page);
        const all = await page.evaluate(() => (window as any).fm.price.getData().length);
        await page.getByRole('button', { name: 'Bar replay' }).click();
        const p = await at(page, 80, 0.5);
        await page.mouse.click(p.x, p.y);
        const shown = await page.evaluate(() => (window as any).fm.price.getData().length);
        expect(shown).toBeLessThan(all);
        await page.getByRole('button', { name: 'Next bar', exact: true }).click();
        await expect.poll(() => page.evaluate(() => (window as any).fm.price.getData().length)).toBe(shown + 1);
        await page.getByRole('button', { name: 'Back to live' }).click();
        await expect.poll(() => page.evaluate(() => (window as any).fm.price.getData().length)).toBeGreaterThanOrEqual(all);
        expect(errors).toEqual([]);
    });

    test('dragging the chart to the right shows older bars and loads more history', async ({ page }) => {
        const errors = await open(page);
        const state = () => page.evaluate(() => {
            const c = (window as any).fm.chart;
            return { from: c.timeAxis.barWindow().from, count: c.timeAxis.count, x: c.timeAxis.indexToX(c.timeAxis.lastIndex - 20) };
        });
        const before = await state();
        const box = (await page.locator('canvas[role="application"]').boundingBox())!;
        const y = box.y + box.height * 0.4;
        await page.mouse.move(box.x + 200, y);
        await page.mouse.down();
        await page.mouse.move(box.x + 500, y, { steps: 6 });
        const during = await state();
        // The bars follow the pointer.
        expect(during.x - before.x).toBeGreaterThan(250);
        expect(during.from).toBeLessThan(before.from);
        await page.mouse.up();
        for (let k = 0; k < 12; k++) {
            await page.mouse.move(box.x + 100, y);
            await page.mouse.down();
            await page.mouse.move(box.x + 700, y, { steps: 6 });
            await page.mouse.up();
            await page.waitForTimeout(150);
        }
        await expect.poll(async () => (await state()).count).toBeGreaterThan(before.count);
        expect(errors).toEqual([]);
    });

    test('keyboard scrolls and zooms; the chart has a label for screen readers', async ({ page }) => {
        const errors = await open(page);
        const canvas = page.locator('canvas[role="application"]');
        await expect(canvas).toHaveAttribute('aria-label', /Bitcoin|BTC/);
        await canvas.focus();
        const before = await page.evaluate(() => (window as any).fm.chart.timeAxis.rightPad);
        // Left arrow goes back in time: the newest bar moves toward (and past) the right edge.
        await page.keyboard.press('ArrowLeft');
        expect(await page.evaluate(() => (window as any).fm.chart.timeAxis.rightPad)).toBeLessThan(before);
        const px = await page.evaluate(() => (window as any).fm.chart.timeAxis.pxPerBar);
        await page.keyboard.press('+');
        expect(await page.evaluate(() => (window as any).fm.chart.timeAxis.pxPerBar)).toBeGreaterThan(px);
        expect(errors).toEqual([]);
    });

    test('a saved state from version 1 loads (old interval spelling, one drawing list)', async ({ page }) => {
        const errors = watchErrors(page);
        await page.goto('/');
        await page.evaluate(() => {
            const t = Math.floor(Date.now() / 1000) - 3600 * 20;
            localStorage.setItem('finmates-charts-playground', JSON.stringify({
                version: 1, symbol: 'BTC', interval: '240', chartType: 'line', scaleMode: 'log', timeZone: 'UTC', indicators: [],
                drawings: [{ id: 'd1', type: 'horizontalLine', pane: 0, points: [{ time: t, price: 39000 }], style: { color: '#2962ff', lineWidth: 2, lineStyle: 'solid' }, locked: false, visible: true }],
            }));
        });
        await page.reload();
        await page.waitForFunction(() => (window as any).fm?.price?.getData().length > 10);
        await expect(page.getByRole('button', { name: '4h', exact: true })).toHaveClass(/fmc-on/);
        expect(await drawingCount(page)).toBe(1);
        expect(await page.evaluate(() => (window as any).fm.price.type)).toBe('line');
        expect(errors).toEqual([]);
    });
});

test.describe('signals placed by hand', () => {
    const signals = (page: Page) => page.evaluate(() => (window as any).signals as { id: string; side: string; entry: number; target?: number; stop?: number }[]);
    const priceY = (page: Page, price: number) =>
        page.evaluate((p) => {
            const { chart } = (window as any).fm;
            const r = chart.element.getBoundingClientRect();
            return { x: r.left + chart.timeAxis.width * 0.7, y: r.top + chart.mainPane.priceAxis.priceToY(p) };
        }, price);

    test('toolbar: place, drag the target, switch to short and back, publish, then drag the saved one', async ({ page }) => {
        const errors = await open(page);
        await page.getByRole('button', { name: /New signal/ }).click();
        const form = page.getByRole('form', { name: 'New signal' });
        await expect(form).toBeVisible();
        const entry = Number(await page.getByLabel('Entry price').inputValue());
        const target = Number(await page.getByLabel('Target price').inputValue());
        const stop = Number(await page.getByLabel('Stop price').inputValue());
        expect(target).toBeGreaterThan(entry);
        expect(stop).toBeLessThan(entry);
        // Drag the target line up: the box follows.
        const t = await priceY(page, target);
        await page.mouse.move(t.x, t.y);
        await page.mouse.down();
        await page.mouse.move(t.x, t.y - 30, { steps: 5 });
        await page.mouse.up();
        await expect.poll(async () => Number(await page.getByLabel('Target price').inputValue())).toBeGreaterThan(target);
        // Short mirrors target and stop around the entry.
        await page.getByRole('radio', { name: /Short/ }).click();
        await expect.poll(async () => Number(await page.getByLabel('Target price').inputValue())).toBeLessThan(entry);
        await expect.poll(async () => Number(await page.getByLabel('Stop price').inputValue())).toBeGreaterThan(entry);
        await page.getByRole('radio', { name: /Long/ }).click();
        // Typing a price moves the line.
        await page.getByLabel('Stop price').fill(String(Math.round(entry * 0.97)));
        await page.getByRole('button', { name: 'Publish signal' }).click();
        await expect(form).toHaveCount(0);
        const saved = await signals(page);
        expect(saved).toHaveLength(1);
        expect(saved[0]).toMatchObject({ side: 'long', entry, stop: Math.round(entry * 0.97) });
        expect(saved[0].target!).toBeGreaterThan(target);
        // The saved signal's stop can be dragged; the app gets the new price.
        const s = await priceY(page, saved[0].stop!);
        await page.mouse.move(s.x, s.y);
        await page.mouse.down();
        await page.mouse.move(s.x, s.y + 20, { steps: 4 });
        await page.mouse.up();
        await expect.poll(async () => (await signals(page))[0].stop!).toBeLessThan(saved[0].stop!);
        expect(errors).toEqual([]);
    });

    test('the + on the price axis offers a signal or an alert at that price; Alt+S starts one; Esc cancels', async ({ page }) => {
        const errors = await open(page);
        const spot = await page.evaluate(() => {
            const { chart } = (window as any).fm;
            const r = chart.element.getBoundingClientRect();
            return { x: r.left + chart.timeAxis.width, y: r.top + 110, hover: r.left + 300 };
        });
        await page.mouse.move(spot.hover, spot.y);
        await page.mouse.click(spot.x - 9, spot.y);
        const item = page.locator('.fmc-pop .fmc-item', { hasText: 'New signal at' });
        await expect(item).toBeVisible();
        await expect(page.locator('.fmc-pop .fmc-item', { hasText: 'Add alert at' })).toBeVisible();
        const price = await page.evaluate((y) => {
            const { chart } = (window as any).fm;
            return chart.mainPane.priceAxis.yToPrice(y - chart.element.getBoundingClientRect().top);
        }, spot.y);
        await item.click();
        const entry = Number(await page.getByLabel('Entry price').inputValue());
        expect(Math.abs(entry - price) / price).toBeLessThan(0.01);
        await page.getByRole('button', { name: 'Cancel' }).click();
        await expect(page.getByRole('form', { name: 'New signal' })).toHaveCount(0);
        await page.evaluate(() => (window as any).fm.chart.focus());
        await page.keyboard.press('Alt+KeyS');
        await expect(page.getByRole('form', { name: 'New signal' })).toBeVisible();
        expect(await signals(page)).toHaveLength(0);
        expect(errors).toEqual([]);
    });

    test("signals from the app: your own can be cancelled, someone else's can't be moved", async ({ page }) => {
        const errors = await open(page, '?fresh&signals');
        expect(await signals(page)).toHaveLength(2);
        // Dragging the other person's entry does nothing.
        const other = await priceY(page, 40900);
        await page.mouse.move(other.x, other.y);
        await page.mouse.down();
        await page.mouse.move(other.x, other.y - 30, { steps: 4 });
        await page.mouse.up();
        expect((await signals(page)).find((x) => x.id === 's2')!.entry).toBe(40900);
        // The × at the end of your own entry label cancels it (walk along the label until it is hit).
        const own = await priceY(page, 39400);
        const start = await page.evaluate(() => {
            const { chart } = (window as any).fm;
            return chart.element.getBoundingClientRect().left + chart.timeAxis.width * 0.45;
        });
        for (let x = start + 60; x < start + 460 && (await signals(page)).length === 2; x += 7) await page.mouse.click(x, own.y);
        const left = await signals(page);
        expect(left.map((x) => x.id)).toEqual(['s2']);
        expect(errors).toEqual([]);
    });
});

test.describe('more tools and settings', () => {
    test('every drawing tool can be added, drawn and saved', async ({ page }) => {
        const errors = await open(page);
        const n = await page.evaluate(() => {
            const { drawings, price, chart } = (window as any).fm;
            const data = price.getData();
            const w = chart.timeAxis.barWindow();
            const zig = [0.3, 0.7, 0.4, 0.8, 0.5, 0.75, 0.35];
            let hi = -Infinity;
            let lo = Infinity;
            for (let i = w.from; i <= w.to; i++) {
                hi = Math.max(hi, data[i].high);
                lo = Math.min(lo, data[i].low);
            }
            const types: string[] = (window as any).fmToolTypes;
            types.forEach((type, k) => {
                const count = (window as any).fmToolPoints[k] || 6;
                const pts = Array.from({ length: count }, (_, i) => ({ time: data[w.from + 5 + Math.floor(((w.to - w.from - 10) * i) / Math.max(1, count - 1))].time, price: lo + (hi - lo) * zig[i % zig.length] }));
                drawings.add(type, pts);
            });
            return drawings.toJSON().length;
        });
        expect(n).toBeGreaterThanOrEqual(60);
        await page.waitForTimeout(300);
        // Hover across the chart: hit-testing every tool must not throw.
        for (let x = 100; x < 1100; x += 90) await page.mouse.move(x, 200 + (x % 180));
        expect(errors).toEqual([]);
    });

    test('a polyline takes any number of clicks and ends with a double-click', async ({ page }) => {
        const errors = await open(page);
        await page.evaluate(() => (window as any).fm.drawings.setTool('polyline'));
        for (const [back, f] of [[70, 0.6], [55, 0.3], [40, 0.5], [25, 0.25]] as const) {
            const p = await at(page, back, f);
            await page.mouse.click(p.x, p.y);
        }
        const end = await at(page, 10, 0.45);
        await page.mouse.dblclick(end.x, end.y);
        await expect.poll(() => drawingCount(page)).toBe(1);
        const d = await page.evaluate(() => (window as any).fm.drawings.toJSON()[0]);
        expect(d.type).toBe('polyline');
        expect(d.points).toHaveLength(5);
        expect(errors).toEqual([]);
    });

    test('Alt+T picks the trend line; display options are saved with the chart', async ({ page }) => {
        const errors = await open(page);
        await page.evaluate(() => (window as any).fm.chart.focus());
        await page.keyboard.press('Alt+KeyT');
        await expect.poll(() => page.evaluate(() => (window as any).fm.drawings.activeTool)).toBe('trendLine');
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Settings' }).click();
        await page.locator('.fmc-pop .fmc-item', { hasText: 'Upside-down price axis' }).click();
        await page.locator('.fmc-pop .fmc-item', { hasText: 'Time left in the bar' }).click();
        await expect.poll(() => page.evaluate(() => (window as any).fm.chart.mainPane.priceAxis.invert)).toBe(true);
        await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('finmates-charts-playground') ?? '{}').display)).toMatchObject({ invert: true, countdown: true });
        // Without ?fresh the playground loads what it saved.
        await page.goto('/');
        await page.waitForFunction(() => (window as any).fm?.price?.getData().length > 100);
        await expect.poll(() => page.evaluate(() => (window as any).fm.chart.mainPane.priceAxis.invert)).toBe(true);
        expect(errors).toEqual([]);
    });

    test('date range buttons zoom to the range and pick a fitting bar length', async ({ page }) => {
        const errors = await open(page);
        await page.getByRole('button', { name: '5D', exact: true }).click();
        await expect
            .poll(() =>
                page.evaluate(() => {
                    const { chart, price } = (window as any).fm;
                    const w = chart.timeAxis.barWindow();
                    const d = price.getData();
                    return (d[Math.min(d.length - 1, w.to)].time - d[Math.max(0, w.from)].time) / 86400;
                }),
            )
            .toBeGreaterThan(4);
        const days = await page.evaluate(() => {
            const { chart, price } = (window as any).fm;
            const w = chart.timeAxis.barWindow();
            const d = price.getData();
            return (d[Math.min(d.length - 1, w.to)].time - d[Math.max(0, w.from)].time) / 86400;
        });
        expect(days).toBeLessThan(6.5);
        expect(errors).toEqual([]);
    });

    test('simple view: a short toolbar, and Advanced brings every tool back without reloading', async ({ page }) => {
        const errors = await open(page, '?fresh&view=simple');
        const bar = page.getByRole('toolbar', { name: 'Chart toolbar' });
        for (const r of ['1D', '1W', '1M', '1Y', 'All']) await expect(bar.getByRole('button', { name: r, exact: true })).toBeVisible();
        await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toHaveCount(0);
        await expect(page.getByRole('toolbar', { name: 'Date range and price scale' })).toHaveCount(0);
        await expect(bar.getByRole('button', { name: 'Indicators' })).toHaveCount(0);
        // A fresh simple chart opens on the last month.
        await expect(bar.getByRole('button', { name: '1M', exact: true })).toHaveAttribute('aria-pressed', 'true');
        const days = () =>
            page.evaluate(() => {
                const { chart, price } = (window as any).fm;
                const d = price.getData();
                const w = chart.timeAxis.barWindow();
                return (d[Math.min(d.length - 1, Math.ceil(w.to))].time - d[Math.max(0, Math.floor(w.from))].time) / 86400;
            });
        await expect.poll(days).toBeGreaterThan(24);
        expect(await days()).toBeLessThan(36);

        // Line and candles.
        await bar.getByRole('button', { name: 'Line' }).click();
        // The line is green above the first price on screen and red below it.
        expect(await page.evaluate(() => (window as any).fm.price.type)).toBe('baseline');
        expect(await page.evaluate(() => Number.isNaN((window as any).fm.price.options.basePrice))).toBe(true);
        await bar.getByRole('button', { name: 'Candles' }).click();
        expect(await page.evaluate(() => (window as any).fm.price.type)).toBe('candles');

        // Advanced: same chart object, all tools; Simple goes back.
        await page.evaluate(() => ((window as any).sameChart = (window as any).fm.chart));
        await bar.getByRole('button', { name: 'Advanced' }).click();
        await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Indicators' })).toBeVisible();
        expect(await page.evaluate(() => (window as any).sameChart === (window as any).fm.chart)).toBe(true);
        expect(await page.evaluate(() => (window as any).fm.indicators.list().length)).toBe(3);
        await page.getByRole('button', { name: 'Simple' }).click();
        await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toHaveCount(0);
        // What was added in Advanced stays on the chart.
        await expect(page.locator('.fmc-legend', { hasText: 'RSI' })).toBeVisible();
        expect(errors).toEqual([]);
    });

    test('features: an app hides the parts it does not want, in both views', async ({ page }) => {
        const errors = await open(page, '?fresh&view=advanced&off=themeSwitch,replay,indicatorSets,symbolSearch,scaleSwitches,drawingTools,contextMenu');
        const bar = page.getByRole('toolbar', { name: 'Chart toolbar' });
        for (const name of ['Switch theme', 'Bar replay', 'Indicator sets', 'Change symbol', 'Undo (Ctrl+Z)'])
            await expect(bar.getByRole('button', { name })).toHaveCount(0);
        // What was not turned off is still there.
        for (const name of ['Indicators', 'Settings', 'Go to date', 'Download picture']) await expect(bar.getByRole('button', { name })).toBeVisible();
        await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toHaveCount(0);
        const bottom = page.getByRole('toolbar', { name: 'Date range and price scale' });
        await expect(bottom.getByRole('button', { name: '1M', exact: true })).toBeVisible();
        await expect(bottom.getByRole('button', { name: 'log' })).toHaveCount(0);
        // No two dividers in a row, and none at the start.
        const dividers = await bar.evaluate((el) => {
            const shown = [...el.children].filter((c) => getComputedStyle(c).display !== 'none');
            return { first: shown[0].className, doubles: shown.filter((c, i) => c.className === 'fmc-sep' && shown[i - 1]?.className === 'fmc-sep').length };
        });
        expect(dividers.first).not.toBe('fmc-sep');
        expect(dividers.doubles).toBe(0);
        // No right-click menu, and Alt+T doesn't pick up a drawing tool.
        const plot = page.locator('.fmc-plot');
        await plot.click({ button: 'right', position: { x: 300, y: 200 } });
        await expect(page.locator('.fmc-pop')).toHaveCount(0);
        await plot.hover({ position: { x: 300, y: 200 } });
        await page.keyboard.press('Alt+KeyT');
        expect(await page.evaluate(() => (window as any).fm.drawings.tool ?? null)).toBeNull();
        // A drawing that is already on the chart is shown, and a click or Delete leaves it alone.
        const at = await page.evaluate(() => {
            const { chart, price, drawings } = (window as any).fm;
            const last = price.lastPoint();
            drawings.add('horizontalLine', [{ time: last.time, price: last.close }]);
            return { y: chart.mainPane.priceAxis.priceToY(last.close) };
        });
        await plot.click({ position: { x: 300, y: at.y } });
        expect(await page.evaluate(() => (window as any).fm.drawings.selected ?? null)).toBeNull();
        await page.keyboard.press('Delete');
        expect(await page.evaluate(() => (window as any).fm.drawings.list.length)).toBe(1);
        await expect(page.getByRole('toolbar', { name: 'Drawing', exact: true })).toHaveCount(0);

        // Indicators off: the rows of the legend show values and have no buttons.
        await open(page, '?fresh&off=indicators');
        await expect(page.locator('.fmc-legend', { hasText: 'RSI' })).toBeVisible();
        await expect(page.locator('.fmc-legend .fmc-lbtns')).toHaveCount(0);
        await expect(page.getByRole('toolbar', { name: 'Chart toolbar' }).getByRole('button', { name: 'Indicators' })).toHaveCount(0);

        // Simple view: ranges and chart type can go too.
        await open(page, '?fresh&view=simple&off=dateRanges,chartTypes,fullScreen,viewSwitch');
        const simple = page.getByRole('toolbar', { name: 'Chart toolbar' });
        await expect(simple.getByRole('button', { name: '1M', exact: true })).toHaveCount(0);
        await expect(simple.getByRole('button', { name: 'Candles' })).toHaveCount(0);
        await expect(simple.getByRole('button', { name: 'Advanced' })).toHaveCount(0);
        await expect(simple.getByRole('button', { name: 'Full screen' })).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test('a chart can open on a given stretch of time, loading older history for it', async ({ page }) => {
        const now = Math.floor(Date.now() / 1000);
        const from = now - 60 * 86400;
        const to = now - 50 * 86400;
        const errors = await open(page, `?fresh&window=${from},${to}`);
        const shown = () =>
            page.evaluate(() => {
                const ts = (window as any).fm.chart.timeAxis;
                const w = ts.indexWindow();
                return { from: ts.timeOfIndex(Math.floor(w.from)), to: ts.timeOfIndex(Math.ceil(w.to)) };
            });
        // 1h bars: within a couple of bars of what was asked.
        await expect.poll(async () => Math.abs((await shown()).from - from)).toBeLessThan(3 * 3600);
        expect(Math.abs((await shown()).to - to)).toBeLessThan(3 * 3600);
        expect(errors).toEqual([]);
    });

    test('a narrow advanced toolbar keeps Simple, the app\'s button and full screen in reach', async ({ page }) => {
        await page.setViewportSize({ width: 820, height: 700 });
        const errors = await open(page, '?fresh&view=advanced&own');
        const bar = page.getByRole('toolbar', { name: 'Chart toolbar' });
        const edge = await bar.evaluate((el) => el.getBoundingClientRect().right);
        for (const name of ['Simple', 'Add to favourites', 'Full screen']) {
            const box = (await bar.getByRole('button', { name }).boundingBox())!;
            expect(box.x + box.width).toBeLessThanOrEqual(edge + 0.5);
        }
        // Fewer bar lengths are spelled out; the rest are in the list next to them.
        await expect(bar.getByRole('button', { name: '1m', exact: true })).toBeVisible();
        await expect(bar.getByRole('button', { name: '1W', exact: true })).toHaveCount(0);
        await bar.getByRole('button', { name: 'More intervals' }).click();
        await expect(page.locator('.fmc-pop').getByText('1W', { exact: true })).toBeVisible();
        expect(errors).toEqual([]);
    });

    test('an app\'s own button sits on the toolbar in both views', async ({ page }) => {
        const errors = await open(page, '?fresh&view=simple&own');
        const bar = page.getByRole('toolbar', { name: 'Chart toolbar' });
        await bar.getByRole('button', { name: 'Add to favourites' }).click();
        await expect(bar.getByRole('button', { name: 'Remove from favourites' })).toHaveAttribute('aria-pressed', 'true');
        await bar.getByRole('button', { name: 'Advanced' }).click();
        await expect(page.getByRole('toolbar', { name: 'Chart toolbar' }).getByRole('button', { name: 'Remove from favourites' })).toBeVisible();
        expect(errors).toEqual([]);
    });

    test('with the wheel turned off the page scrolls and the chart stays put', async ({ page }) => {
        const wheelOver = () =>
            page.evaluate(() => {
                const ts = (window as any).fm.chart.timeAxis;
                const before = ts.pxPerBar;
                const e = new WheelEvent('wheel', { deltaY: 240, bubbles: true, cancelable: true, clientX: 400, clientY: 300 });
                document.elementFromPoint(400, 300)!.dispatchEvent(e);
                return { taken: e.defaultPrevented, zoomed: ts.pxPerBar !== before };
            });
        const errors = await open(page, '?fresh&off=wheel');
        expect(await wheelOver()).toEqual({ taken: false, zoomed: false });
        await open(page, '?fresh');
        expect(await wheelOver()).toEqual({ taken: true, zoomed: true });
        expect(errors).toEqual([]);
    });

    test('with moving and zooming turned off the chart is fixed, and the date ranges still work', async ({ page }) => {
        const errors = await open(page, '?fresh&view=simple&off=panZoom');
        const view = () =>
            page.evaluate(() => {
                const ts = (window as any).fm.chart.timeAxis;
                const w = ts.indexWindow();
                return [Math.round(w.from), Math.round(w.to), Math.round(ts.pxPerBar * 100)].join(',');
            });
        const before = await view();
        // The page scrolls under a finger.
        expect(await page.evaluate(() => getComputedStyle(document.querySelector('.fmc-plot canvas')!.parentElement!).touchAction)).toBe('pan-y');
        await page.mouse.move(500, 300);
        await page.mouse.down();
        await page.mouse.move(250, 320, { steps: 6 });
        await page.mouse.up();
        expect(await view()).toBe(before);
        const wheel = await page.evaluate(() => {
            const e = new WheelEvent('wheel', { deltaY: 240, bubbles: true, cancelable: true, clientX: 400, clientY: 300 });
            document.elementFromPoint(400, 300)!.dispatchEvent(e);
            return e.defaultPrevented;
        });
        expect(wheel).toBe(false);
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('+');
        expect(await view()).toBe(before);
        // Hovering still shows the values.
        // A press on the chart doesn't drop the chosen range, and another range still moves the view.
        const bar = page.getByRole('toolbar', { name: 'Chart toolbar' });
        await bar.getByRole('button', { name: '1W', exact: true }).click();
        await expect.poll(view).not.toBe(before);
        const week = await view();
        await page.mouse.click(420, 280);
        await expect(bar.getByRole('button', { name: '1W', exact: true })).toHaveAttribute('aria-pressed', 'true');
        expect(await view()).toBe(week);
        // The same stretch of time stays on screen when the chart gets narrower.
        const bars = () => page.evaluate(() => { const w = (window as any).fm.chart.timeAxis.indexWindow(); return Math.round(w.to - w.from); });
        const wide = await bars();
        await page.setViewportSize({ width: 900, height: 720 });
        await expect.poll(async () => Math.abs((await bars()) - wide)).toBeLessThanOrEqual(2);
        expect(errors).toEqual([]);
    });

    test('simple view on a phone: the toolbar fits without scrolling', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 760 });
        const errors = await open(page, '?fresh&view=simple');
        const fits = await page.evaluate(() => {
            const el = document.querySelector('.fmc-top')!;
            return el.scrollWidth <= el.clientWidth + 1;
        });
        expect(fits).toBe(true);
        expect(errors).toEqual([]);
    });

    test('full screen: the browser\'s own, or filling the window where there is none (iPhone)', async ({ page }) => {
        const errors = await open(page);
        const size = () => page.evaluate(() => document.querySelector('.fmc')!.getBoundingClientRect().toJSON());
        const isFull = () => page.evaluate(() => !!document.fullscreenElement || !!document.querySelector('.fmc-fill'));
        await page.getByRole('button', { name: 'Full screen' }).click();
        // Headless browsers may refuse real full screen; then the chart fills the window, which is also fine.
        await expect.poll(isFull).toBe(true);
        await page.getByRole('button', { name: 'Exit full screen' }).click();
        await expect.poll(isFull).toBe(false);
        // No full screen in this browser: the chart covers the window, Esc brings it back.
        await page.evaluate(() => ((Element.prototype as any).requestFullscreen = undefined));
        const before = await size();
        await page.getByRole('button', { name: 'Full screen' }).click();
        await expect.poll(async () => (await size()).height).toBe(800);
        expect((await size()).width).toBe(1280);
        await expect(page.getByRole('button', { name: 'Exit full screen' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect.poll(async () => (await size()).height).toBe(before.height);
        expect(errors).toEqual([]);
    });

    test('panes can be collapsed and maximized; objects list hides and deletes', async ({ page }) => {
        const errors = await open(page);
        const heights = () => page.evaluate(() => (window as any).fm.chart.panes.map((p: any) => Math.round(p.height)));
        const before = await heights();
        expect(before.length).toBeGreaterThan(1);
        await page.locator('.fmc-plot').hover();
        await page.getByRole('button', { name: 'Collapse pane' }).first().click();
        await expect.poll(async () => (await heights())[1]).toBeLessThan(30);
        await page.getByRole('button', { name: 'Open pane' }).first().click();
        await expect.poll(async () => (await heights())[1]).toBe(before[1]);
        await page.getByRole('button', { name: 'Maximize pane' }).first().click();
        await expect.poll(async () => (await heights())[1]).toBe(0);
        await page.getByRole('button', { name: 'Back to all panes' }).click();
        await expect.poll(heights).toEqual(before);
        // Objects: one drawing, hide it, delete it.
        await page.evaluate(() => {
            const { drawings, price } = (window as any).fm;
            const d = price.getData();
            drawings.add('horizontalLine', [{ time: d[d.length - 20].time, price: d[d.length - 20].close }]);
        });
        await page.getByRole('button', { name: 'Objects on the chart' }).click();
        const row = page.locator('.fmc-obj', { hasText: 'Horizontal line' });
        await expect(row).toBeVisible();
        await row.getByRole('button', { name: 'Hide' }).click();
        await expect.poll(() => page.evaluate(() => (window as any).fm.drawings.toJSON()[0].visible)).toBe(false);
        await row.getByRole('button', { name: 'Delete' }).click();
        await expect.poll(() => drawingCount(page)).toBe(0);
        expect(errors).toEqual([]);
    });
});

test.describe('other pages', () => {
    for (const demo of ['multi', 'lp']) {
        test(`${demo} demo loads without errors`, async ({ page }) => {
            const errors = watchErrors(page);
            await page.goto(`/?demo=${demo}`);
            await page.waitForTimeout(1500);
            expect(await page.locator('canvas').count()).toBeGreaterThan(0);
            expect(errors).toEqual([]);
        });
    }

    test('plain time charts: hover reports values, the page scrolls over a fixed chart', async ({ page }) => {
        const errors = watchErrors(page);
        await page.goto('/?demo=time');
        await page.waitForTimeout(800);
        const box = (await page.getByTestId('time-value').boundingBox())!;
        await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
        await expect(page.getByTestId('time-hover')).toContainText('value $');
        await expect(page.getByTestId('time-hover')).toContainText('put in $');
        // A fixed chart leaves the wheel to the page and can't be dragged away.
        const prevented = await page.evaluate(() => {
            const el = document.querySelector('[data-testid="time-value"] canvas:last-of-type')!;
            const e = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
            el.dispatchEvent(e);
            return e.defaultPrevented;
        });
        expect(prevented).toBe(false);
        await page.mouse.move(-1, -1);
        await page.mouse.move(box.x + 5, box.y + box.height + 30);
        await expect(page.getByTestId('time-hover')).toHaveText('Value and money put in');
        expect(errors).toEqual([]);
    });

    test('plain time charts: a range edge can be dragged and the scale holds still meanwhile', async ({ page }) => {
        const errors = watchErrors(page);
        await page.goto('/?demo=time');
        await page.waitForTimeout(800);
        const text = page.getByTestId('time-range');
        const before = await text.textContent();
        const fm = await page.evaluate(() => {
            const host = document.querySelector('[data-testid="time-band"] > div')!;
            const r = host.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height };
        });
        // Find the Max line: scan down the middle until the cursor says it can be dragged.
        let y = -1;
        for (let k = 4; k < fm.h - 30; k += 2) {
            await page.mouse.move(fm.x + fm.w * 0.3, fm.y + k);
            const cursor = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="time-band"] canvas:last-of-type')!).cursor);
            if (cursor === 'ns-resize') {
                y = fm.y + k;
                break;
            }
        }
        expect(y).toBeGreaterThan(0);
        await page.mouse.down();
        await page.mouse.move(fm.x + fm.w * 0.3, y - 12, { steps: 4 });
        const during = await text.textContent();
        await page.mouse.up();
        expect(during).not.toBe(before);
        const max = (t: string | null) => Number(/to (\d+)/.exec(t ?? '')![1]);
        expect(max(during)).toBeGreaterThan(max(before));
        expect(errors).toEqual([]);
    });

    test('100,000 bars with five indicators stay fast', async ({ page }) => {
        await page.goto('/?demo=lp');
        await page.evaluate(() => {
            const d = document.createElement('div');
            d.id = 'bench';
            d.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:700px';
            document.body.appendChild(d);
        });
        const r = await page.evaluate(() => (window as any).runBench(document.getElementById('bench'), 100_000));
        // Generous limits for slow CI machines; locally these are ~10 ms.
        expect(r.tickSameBar).toBeLessThan(60);
        expect(r.tickNewBar).toBeLessThan(60);
        expect(r.pan).toBeLessThan(40);
        expect(r.renderZoomedOut).toBeLessThan(60);
    });
});
