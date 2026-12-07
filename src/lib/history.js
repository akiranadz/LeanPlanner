/**
 * LeanPlanner - Undo / Redo History Manager
 * Snapshot-based state history capped at a configurable number of steps (default: 50).
 * Tracks past, present, and future project snapshots so in-place UI mutations remain safely reversible.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HistoryManager = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_MAX_STEPS = 50;
  const DERIVED_TASK_KEYS = new Set([
    'earlyStart', 'earlyFinish', 'lateStart', 'lateFinish',
    'totalFloat', 'isCritical', 'forecastStart', 'forecastFinish',
    'varianceDays', 'status', 'rowNumber'
  ]);

  function fnv1a32(str) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }

  function compactTask(task) {
    if (!task || typeof task !== 'object') return task;
    const out = {};
    const keys = Object.keys(task);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (DERIVED_TASK_KEYS.has(k)) continue;
      const v = task[k];
      if (v === undefined) continue;
      out[k] = v;
    }
    return out;
  }

  function serializeCompactState(state) {
    if (state === null || state === undefined) return null;
    const compact = Object.assign({}, state);
    if (compact.project && typeof compact.project === 'object') {
      const proj = Object.assign({}, compact.project);
      delete proj.updatedAt;
      compact.project = proj;
    }
    if (Array.isArray(compact.tasks)) {
      compact.tasks = compact.tasks.map(compactTask);
    }
    const payload = JSON.stringify(compact);
    return {
      payload,
      hash: fnv1a32(payload)
    };
  }

  function deserializeEntry(entry) {
    if (!entry || !entry.payload) return null;
    return JSON.parse(entry.payload);
  }

  function entriesEqual(a, b) {
    if (!a || !b) return false;
    return a.hash === b.hash && a.payload.length === b.payload.length && a.payload === b.payload;
  }

  class HistoryManager {
    constructor(maxSteps = DEFAULT_MAX_STEPS) {
      this.maxSteps = Number.isInteger(maxSteps) && maxSteps > 0 ? maxSteps : DEFAULT_MAX_STEPS;
      this.past = [];
      this.present = null;
      this.future = [];
    }

    reset(initialState) {
      this.past = [];
      this.future = [];
      this.present = serializeCompactState(initialState);
    }

    clear() {
      this.reset(null);
    }

    push(nextState) {
      const nextEntry = serializeCompactState(nextState);
      if (!nextEntry) return false;

      if (this.present === null) {
        this.present = nextEntry;
        return false;
      }

      if (entriesEqual(nextEntry, this.present)) {
        return false;
      }

      this.past.push(this.present);

      if (this.past.length > this.maxSteps) {
        this.past.splice(0, this.past.length - this.maxSteps);
      }

      this.present = nextEntry;
      this.future = [];
      return true;
    }

    undo() {
      if (!this.canUndo()) return null;

      this.future.push(this.present);

      if (this.future.length > this.maxSteps) {
        this.future.splice(0, this.future.length - this.maxSteps);
      }

      this.present = this.past.pop();
      return deserializeEntry(this.present);
    }

    redo() {
      if (!this.canRedo()) return null;

      this.past.push(this.present);

      if (this.past.length > this.maxSteps) {
        this.past.splice(0, this.past.length - this.maxSteps);
      }

      this.present = this.future.pop();
      return deserializeEntry(this.present);
    }

    canUndo() {
      return this.past.length > 0;
    }

    canRedo() {
      return this.future.length > 0;
    }

    getUndoCount() {
      return this.past.length;
    }

    getRedoCount() {
      return this.future.length;
    }

    getMemoryBytes() {
      let bytes = this.present ? this.present.payload.length * 2 : 0;
      for (let i = 0; i < this.past.length; i++) bytes += this.past[i].payload.length * 2;
      for (let i = 0; i < this.future.length; i++) bytes += this.future[i].payload.length * 2;
      return bytes;
    }

    getStatus() {
      return {
        canUndo: this.canUndo(),
        canRedo: this.canRedo(),
        undoCount: this.past.length,
        redoCount: this.future.length,
        maxSteps: this.maxSteps
      };
    }
  }

  HistoryManager.DEFAULT_MAX_STEPS = DEFAULT_MAX_STEPS;
  HistoryManager.DERIVED_TASK_KEYS = DERIVED_TASK_KEYS;

  return HistoryManager;
});
