/**
 * Pure, deterministic UI interaction controllers shared by the browser runtime
 * and Node-based L2 unit tests.
 */

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  ariaLive: 'polite' | 'assertive';
  durationMs: number;
  remainingMs: number;
  paused: boolean;
  createdAt: number;
}

export interface ToastQueueOptions {
  maxVisible?: number;
  defaultDurationMs?: number;
  onChange?: (items: ToastItem[]) => void;
}

export class ToastQueueManager {
  private items: ToastItem[] = [];
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private startedAt = new Map<string, number>();
  private counter = 0;
  private readonly maxVisible: number;
  private readonly defaultDurationMs: number;
  private readonly onChange?: (items: ToastItem[]) => void;

  constructor(options: ToastQueueOptions = {}) {
    this.maxVisible = options.maxVisible ?? 4;
    this.defaultDurationMs = options.defaultDurationMs ?? 3800;
    this.onChange = options.onChange;
  }

  getItems(): ToastItem[] {
    return this.items.map((item) => ({ ...item }));
  }

  push(message: string, type: ToastType = 'info', durationMs?: number): ToastItem {
    const clean = String(message || '').trim();
    const resolvedDuration = durationMs ?? (type === 'error' ? 5200 : this.defaultDurationMs);
    this.counter += 1;
    const item: ToastItem = {
      id: `toast_${this.counter}`,
      message: clean,
      type,
      ariaLive: type === 'error' ? 'assertive' : 'polite',
      durationMs: resolvedDuration,
      remainingMs: resolvedDuration,
      paused: false,
      createdAt: Date.now(),
    };

    // Enforce max stack cap by evicting oldest active toast first
    while (this.items.length >= this.maxVisible) {
      const oldest = this.items[0];
      if (oldest) this.dismiss(oldest.id, false);
    }

    this.items.push(item);
    this.schedule(item);
    this.emit();
    return { ...item };
  }

  pause(id: string): void {
    const item = this.items.find((t) => t.id === id);
    if (!item || item.paused) return;
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    const start = this.startedAt.get(id);
    if (typeof start === 'number') {
      const elapsed = Date.now() - start;
      item.remainingMs = Math.max(400, item.remainingMs - elapsed);
    }
    item.paused = true;
    this.emit();
  }

  resume(id: string): void {
    const item = this.items.find((t) => t.id === id);
    if (!item || !item.paused) return;
    item.paused = false;
    this.schedule(item);
    this.emit();
  }

  dismiss(id: string, emitChange = true): boolean {
    const idx = this.items.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    this.startedAt.delete(id);
    this.items.splice(idx, 1);
    if (emitChange) this.emit();
    return true;
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.startedAt.clear();
    this.items = [];
    this.emit();
  }

  private schedule(item: ToastItem): void {
    if (item.durationMs <= 0) return;
    this.startedAt.set(item.id, Date.now());
    const timer = setTimeout(() => {
      this.dismiss(item.id);
    }, item.remainingMs);
    this.timers.set(item.id, timer);
  }

  private emit(): void {
    this.onChange?.(this.getItems());
  }
}

export type SnapshotValue = string | boolean | number | string[];
export type FormSnapshot = Record<string, SnapshotValue>;

function normalizeSnapshotValue(value: SnapshotValue): SnapshotValue {
  if (Array.isArray(value)) {
    return value.map((v) => String(v));
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return value;
  }
  return String(value ?? '');
}

export function cloneSnapshot(snapshot: FormSnapshot): FormSnapshot {
  const out: FormSnapshot = {};
  for (const key of Object.keys(snapshot).sort()) {
    const val = normalizeSnapshotValue(snapshot[key]);
    out[key] = Array.isArray(val) ? [...val] : val;
  }
  return out;
}

export function snapshotsEqual(a: FormSnapshot, b: FormSnapshot): boolean {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    const key = keysA[i];
    if (key !== keysB[i]) return false;
    const va = a[key];
    const vb = b[key];
    if (Array.isArray(va) && Array.isArray(vb)) {
      if (va.length !== vb.length) return false;
      for (let j = 0; j < va.length; j += 1) {
        if (va[j] !== vb[j]) return false;
      }
    } else if (va !== vb) {
      return false;
    }
  }
  return true;
}

export class FormDirtyTracker {
  private baseline: FormSnapshot;
  private current: FormSnapshot;
  private readonly onDirtyChange?: (dirty: boolean) => void;
  private lastDirty = false;

  constructor(initial: FormSnapshot, onDirtyChange?: (dirty: boolean) => void) {
    this.baseline = cloneSnapshot(initial);
    this.current = cloneSnapshot(initial);
    this.onDirtyChange = onDirtyChange;
  }

  update(next: FormSnapshot): boolean {
    this.current = cloneSnapshot(next);
    return this.syncDirty();
  }

  isDirty(): boolean {
    return !snapshotsEqual(this.baseline, this.current);
  }

  getBaseline(): FormSnapshot {
    return cloneSnapshot(this.baseline);
  }

  reset(): FormSnapshot {
    this.current = cloneSnapshot(this.baseline);
    this.syncDirty();
    return this.getBaseline();
  }

  commit(nextBaseline?: FormSnapshot): void {
    const source = nextBaseline ? cloneSnapshot(nextBaseline) : cloneSnapshot(this.current);
    this.baseline = source;
    this.current = cloneSnapshot(source);
    this.syncDirty();
  }

  private syncDirty(): boolean {
    const dirty = this.isDirty();
    if (dirty !== this.lastDirty) {
      this.lastDirty = dirty;
      this.onDirtyChange?.(dirty);
    }
    return dirty;
  }
}

export interface ModalStackEntry {
  id: string;
  dirtyGuard: boolean;
  isDirty?: () => boolean;
  onDiscard?: () => void;
  restoreFocusId?: string | null;
}

export class ModalStateMachine {
  private stack: ModalStackEntry[] = [];

  open(entry: ModalStackEntry): ModalStackEntry[] {
    this.stack = this.stack.filter((item) => item.id !== entry.id);
    this.stack.push({ ...entry });
    return this.getStack();
  }

  getTop(): ModalStackEntry | null {
    return this.stack.length > 0 ? { ...this.stack[this.stack.length - 1] } : null;
  }

  isOpen(id: string): boolean {
    return this.stack.some((item) => item.id === id);
  }

  getStack(): ModalStackEntry[] {
    return this.stack.map((item) => ({ ...item }));
  }

  async requestClose(
    id: string,
    confirmDiscard?: () => Promise<boolean>,
    options: { force?: boolean } = {}
  ): Promise<{ closed: boolean; discarded: boolean; restoreFocusId: string | null }> {
    const idx = this.stack.findIndex((item) => item.id === id);
    if (idx === -1) {
      return { closed: false, discarded: false, restoreFocusId: null };
    }
    const entry = this.stack[idx];
    const dirty = !options.force && entry.dirtyGuard && Boolean(entry.isDirty?.());
    if (dirty && confirmDiscard) {
      const ok = await confirmDiscard();
      if (!ok) {
        return { closed: false, discarded: false, restoreFocusId: null };
      }
      entry.onDiscard?.();
    }
    this.stack.splice(idx, 1);
    return {
      closed: true,
      discarded: dirty,
      restoreFocusId: entry.restoreFocusId ?? null,
    };
  }

  clear(): void {
    this.stack = [];
  }
}
