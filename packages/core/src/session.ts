import { applyPatches, enablePatches, produceWithPatches, type Patch } from "immer";
import { nowIso, type DiagramDoc, type Viewport } from "./model";

enablePatches();

export interface CommitOptions {
  /** 相同 mergeKey 且在合并窗口内的连续提交会合并为一步 */
  mergeKey?: string;
  label?: string;
}

interface HistoryEntry {
  patches: Patch[];
  inverse: Patch[];
  label?: string;
}

const MERGE_WINDOW = 500;
export const HISTORY_LIMIT = 100;

export type DocRecipe = (draft: DiagramDoc) => void;

/**
 * 文档会话：所有编辑操作的唯一入口。
 * 只保存 patch，保存整份文档快照会让内存随栈深线性增长。
 */
export class DocSession {
  private current: DiagramDoc;
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private listeners = new Set<() => void>();
  private mergeKey: string | null = null;
  private mergeAt = 0;
  private dirty = false;

  constructor(doc: DiagramDoc) {
    this.current = doc;
  }

  get doc(): DiagramDoc {
    return this.current;
  }

  get isDirty(): boolean {
    return this.dirty;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoDepth(): number {
    return this.undoStack.length;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) listener();
  }

  /** 提交一次编辑；返回是否产生了实际变更 */
  commit(recipe: DocRecipe, options: CommitOptions = {}): boolean {
    const [next, patches, inverse] = produceWithPatches(this.current, (draft) => {
      recipe(draft);
      draft.updatedAt = nowIso();
    });
    if (patches.length === 0) return false;

    const now = Date.now();
    const canMerge =
      Boolean(options.mergeKey) &&
      options.mergeKey === this.mergeKey &&
      now - this.mergeAt <= MERGE_WINDOW &&
      this.undoStack.length > 0;

    if (canMerge) {
      const entry = this.undoStack[this.undoStack.length - 1];
      entry.patches.push(...patches);
      entry.inverse = inverse.concat(entry.inverse);
    } else {
      this.undoStack.push({
        patches,
        inverse,
        label: options.label,
      });
      if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
      this.mergeKey = options.mergeKey ?? null;
    }

    this.mergeAt = now;
    if (!canMerge && options.mergeKey) this.mergeKey = options.mergeKey;
    if (!options.mergeKey) this.mergeKey = null;

    this.redoStack = [];
    this.current = next as DiagramDoc;
    this.dirty = true;
    this.notify();
    return true;
  }

  undo(): boolean {
    const entry = this.undoStack.pop();
    if (!entry) return false;
    this.current = applyPatches(this.current, entry.inverse) as DiagramDoc;
    this.redoStack.push(entry);
    this.mergeKey = null;
    this.dirty = true;
    this.notify();
    return true;
  }

  redo(): boolean {
    const entry = this.redoStack.pop();
    if (!entry) return false;
    this.current = applyPatches(this.current, entry.patches) as DiagramDoc;
    this.undoStack.push(entry);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.mergeKey = null;
    this.dirty = true;
    this.notify();
    return true;
  }

  /** 打开新文档、切换文档时清空历史 */
  replace(doc: DiagramDoc): void {
    this.current = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.mergeKey = null;
    this.mergeAt = 0;
    this.dirty = false;
    this.notify();
  }

  markSaved(): void {
    this.dirty = false;
    this.notify();
  }

  /** 视口属于视图状态，不进入撤销栈、不标记 dirty */
  updateViewport(viewport: Viewport): void {
    this.current = { ...this.current, viewport };
    this.notify();
  }

  /** 视图模式等界面状态：写入文档持久化，但不进入撤销栈 */
  updateMeta(patch: Record<string, unknown>): void {
    this.current = {
      ...this.current,
      meta: { ...(this.current.meta ?? {}), ...patch },
      updatedAt: nowIso()
    };
    this.dirty = true;
    this.notify();
  }

  clearHistory(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.mergeKey = null;
  }
}
