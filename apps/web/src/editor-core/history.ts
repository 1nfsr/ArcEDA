import { applyCommand } from "@arceda/core";
import type { DocumentCommand, SchematicDocument } from "@arceda/schema";

/**
 * In-memory Undo/Redo command history stack (independent of React).
 */
export class DocumentHistory {
  private past: SchematicDocument[] = [];
  private future: SchematicDocument[] = [];
  private current: SchematicDocument | null = null;
  private readonly maxDepth: number;

  constructor(maxDepth = 100) {
    this.maxDepth = maxDepth;
  }

  reset(doc: SchematicDocument | null): void {
    this.current = doc ? structuredClone(doc) : null;
    this.past = [];
    this.future = [];
  }

  getCurrent(): SchematicDocument | null {
    return this.current;
  }

  execute(command: DocumentCommand): SchematicDocument {
    if (!this.current) {
      throw new Error("No active schematic document in history.");
    }
    const next = applyCommand(this.current, command);
    this.past.push(this.current);
    if (this.past.length > this.maxDepth) {
      this.past.shift();
    }
    this.current = next;
    this.future = [];
    return next;
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(): SchematicDocument | null {
    if (!this.current || this.past.length === 0) return null;
    const prev = this.past.pop()!;
    this.future.push(this.current);
    this.current = prev;
    return prev;
  }

  redo(): SchematicDocument | null {
    if (!this.current || this.future.length === 0) return null;
    const next = this.future.pop()!;
    this.past.push(this.current);
    this.current = next;
    return next;
  }
}
