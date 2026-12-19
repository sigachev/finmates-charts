import type { Chart } from './chart';
import type { DataController } from './datafeed';
import { Emitter } from './events';
import type { Series, SeriesPoint } from './series';
import type { Time } from './types';

export interface ReplayState {
    active: boolean;
    playing: boolean;
    /** Bars per second while playing. */
    speed: number;
    /** Time of the last bar shown. */
    time: Time | null;
    /** Bars left to replay. */
    remaining: number;
}

/**
 * Bar replay: hides the bars after a chosen time and brings them back one by one, for practising
 * on past data. Indicators follow because they recompute from the series.
 */
export class ReplayController extends Emitter<{ change: ReplayState }> {
    private all: SeriesPoint[] = [];
    private shown = 0;
    private timer: ReturnType<typeof setInterval> | null = null;
    state: ReplayState = { active: false, playing: false, speed: 2, time: null, remaining: 0 };

    constructor(private readonly chart: Chart, private readonly series: Series, private readonly feed?: DataController) {
        super();
    }

    /** Starts at the bar at or before `time`. */
    start(time: Time): void {
        if (!this.state.active) this.all = [...this.series.getData()];
        this.pause();
        let n = 0;
        while (n < this.all.length && this.all[n].time <= time) n++;
        this.shown = Math.max(1, n);
        this.feed?.freeze(true);
        this.series.setData(this.all.slice(0, this.shown));
        this.chart.timeScale.scrollToRealtime(Math.max(6, Math.round(this.chart.timeScale.width / this.chart.timeScale.barSpacing / 3)));
        this.chart.invalidate();
        this.set({ active: true, time: this.all[this.shown - 1]?.time ?? null, remaining: this.all.length - this.shown });
    }

    step(): boolean {
        if (!this.state.active || this.shown >= this.all.length) {
            this.pause();
            return false;
        }
        this.series.update(this.all[this.shown++]);
        this.set({ time: this.all[this.shown - 1].time, remaining: this.all.length - this.shown });
        if (this.shown >= this.all.length) this.pause();
        return true;
    }

    play(): void {
        if (!this.state.active || this.state.playing) return;
        this.timer = setInterval(() => this.step(), 1000 / this.state.speed);
        this.set({ playing: true });
    }

    pause(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        if (this.state.playing) this.set({ playing: false });
    }

    setSpeed(barsPerSecond: number): void {
        const playing = this.state.playing;
        this.pause();
        this.set({ speed: barsPerSecond });
        if (playing) this.play();
    }

    /** Back to the live chart with all bars. */
    stop(): void {
        this.pause();
        if (!this.state.active) return;
        if (this.feed) this.feed.freeze(false);
        else this.series.setData(this.all);
        this.all = [];
        this.chart.timeScale.scrollToRealtime();
        this.chart.invalidate();
        this.set({ active: false, time: null, remaining: 0 });
    }

    destroy(): void {
        this.stop();
        this.clear();
    }

    private set(patch: Partial<ReplayState>): void {
        this.state = { ...this.state, ...patch };
        this.emit('change', this.state);
    }
}
