/**
 * LeanPlanner - Undo / Redo History Engine
 * Maintains bounded snapshot stacks with duplicate suppression and deep-clone isolation.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HistoryManager = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function cloneSnapshot(value) {
    return JSON.parse(JSON.stringify(value));
  }

  class HistoryManager {
    constructor(options = {}) {
      const maxSize = Number(options.maxSize);
      this.maxSize = Number.isFinite(maxSize) && maxSize > 0 ? Math.floor(maxSize) : 50;
      this.undoStack = [];
      this.redoStack = [];
    }

    push(snapshot, label = '') {
      if (snapshot === null || snapshot === undefined) return false;
      const serialized = JSON.stringify(snapshot);
      if (!serialized) return false;

      const top = this.undoStack[this.undoStack.length - 1];
      if (top && top.serialized === serialized) {
        return false;
      }

      this.undoStack.push({ serialized, label: String(label || '') });
      this.redoStack.length = 0;

      while (this.undoStack.length > this.maxSize) {
        this.undoStack.shift();
      }
      return true;
    }

    undo(currentSnapshot) {
      if (this.undoStack.length === 0) return null;
      const entry = this.undoStack.pop();

      if (currentSnapshot !== null && currentSnapshot !== undefined) {
        this.redoStack.push({
          serialized: JSON.stringify(currentSnapshot),
          label: entry.label
        });
        while (this.redoStack.length > this.maxSize) {
          this.redoStack.shift();
        }
      }

      return {
        snapshot: cloneSnapshot(JSON.parse(entry.serialized)),
        label: entry.label
      };
    }

    redo(currentSnapshot) {
      if (this.redoStack.length === 0) return null;
      const entry = this.redoStack.pop();

      if (currentSnapshot !== null && currentSnapshot !== undefined) {
        this.undoStack.push({
          serialized: JSON.stringify(currentSnapshot),
          label: entry.label
        });
        while (this.undoStack.length > this.maxSize) {
          this.undoStack.shift();
        }
      }

      return {
        snapshot: cloneSnapshot(JSON.parse(entry.serialized)),
        label: entry.label
      };
    }

    canUndo() {
      return this.undoStack.length > 0;
    }

    canRedo() {
      return this.redoStack.length > 0;
    }

    getUndoLabel() {
      if (this.undoStack.length === 0) return '';
      return this.undoStack[this.undoStack.length - 1].label || '';
    }

    getRedoLabel() {
      if (this.redoStack.length === 0) return '';
      return this.redoStack[this.redoStack.length - 1].label || '';
    }

    clear() {
      this.undoStack.length = 0;
      this.redoStack.length = 0;
    }
  }

  return HistoryManager;
});
