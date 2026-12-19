type Handler<T> = (payload: T) => void;

export class Emitter<Events extends Record<string, unknown>> {
    private listeners: { [K in keyof Events]?: Set<Handler<Events[K]>> } = {};

    on<K extends keyof Events>(event: K, handler: Handler<Events[K]>): () => void {
        (this.listeners[event] ??= new Set()).add(handler);
        return () => this.off(event, handler);
    }

    off<K extends keyof Events>(event: K, handler: Handler<Events[K]>): void {
        this.listeners[event]?.delete(handler);
    }

    emit<K extends keyof Events>(event: K, payload: Events[K]): void {
        this.listeners[event]?.forEach((h) => h(payload));
    }

    clear(): void {
        this.listeners = {};
    }
}
