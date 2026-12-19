/**
 * Undo/redo over snapshots. Each change records the state before and after; the owner applies them.
 * Snapshots are plain JSON (drawings, indicators), so they are cheap and safe to keep.
 */
export class UndoStack<T> {
    private undoList: { label: string; before: T; after: T }[] = [];
    private redoList: { label: string; before: T; after: T }[] = [];
    private listeners = new Set<() => void>();

    constructor(private readonly apply: (state: T) => void, private readonly limit = 100) {}

    push(label: string, before: T, after: T): void {
        if (JSON.stringify(before) === JSON.stringify(after)) return;
        this.undoList.push({ label, before: clone(before), after: clone(after) });
        if (this.undoList.length > this.limit) this.undoList.shift();
        this.redoList = [];
        this.notify();
    }

    undo(): boolean {
        const step = this.undoList.pop();
        if (!step) return false;
        this.redoList.push(step);
        this.apply(clone(step.before));
        this.notify();
        return true;
    }

    redo(): boolean {
        const step = this.redoList.pop();
        if (!step) return false;
        this.undoList.push(step);
        this.apply(clone(step.after));
        this.notify();
        return true;
    }

    get canUndo(): boolean {
        return this.undoList.length > 0;
    }

    get canRedo(): boolean {
        return this.redoList.length > 0;
    }

    get undoLabel(): string | undefined {
        return this.undoList[this.undoList.length - 1]?.label;
    }

    get redoLabel(): string | undefined {
        return this.redoList[this.redoList.length - 1]?.label;
    }

    clear(): void {
        this.undoList = [];
        this.redoList = [];
        this.notify();
    }

    subscribe(fn: () => void): () => void {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }

    private notify(): void {
        this.listeners.forEach((l) => l());
    }
}

function clone<T>(v: T): T {
    return JSON.parse(JSON.stringify(v)) as T;
}
