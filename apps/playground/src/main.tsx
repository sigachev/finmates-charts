import { createChart, DataController } from '@finmates/charts-core';
import { DrawingManager } from '@finmates/charts-drawings';
import { IndicatorManager } from '@finmates/charts-indicators';
import { demoDatafeed } from './demoDatafeed';

const root = document.getElementById('root')!;
const chart = createChart(root, { timeZone: 'UTC' });
const price = chart.mainPane.addSeries('candles', { title: 'BTC', priceLineVisible: true });
const volume = chart.mainPane.addSeries('histogram', { scale: 'overlay', format: 'volume', lastValueVisible: false, legend: false });
chart.setMainSeries(price);
chart.on('seriesData', ({ series }) => {
    if (series !== price) return;
    volume.setData(
        price.getData().map((b) => ('close' in b ? { time: b.time, value: b.volume ?? 0, color: b.close >= b.open ? 'rgba(38,166,154,0.45)' : 'rgba(239,83,80,0.45)' } : b)),
    );
});
const indicators = new IndicatorManager(chart, price);
indicators.add('ema', { length: 21 });
indicators.add('bb');
indicators.add('rsi');
const drawings = new DrawingManager(chart);
const feed = new DataController(chart, price, demoDatafeed);
void feed.load('BTC', '60');
Object.assign(window as unknown as Record<string, unknown>, { chart, price, indicators, drawings, feed });
