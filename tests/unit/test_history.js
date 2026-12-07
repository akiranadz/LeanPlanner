/**
 * LeanPlanner - Undo / Redo History Manager Unit Tests
 * Verifies 50-step history cap, deep-clone isolation, deduplication, and redo branching.
 */

const assert = require('assert');
const HistoryManager = require('../../src/lib/history.js');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

function makeProject(step, updatedAt) {
  return {
    schemaVersion: '1.0.0',
    project: {
      id: 'proj-test',
      name: `Project Rev ${step}`,
      calendarType: step % 2 === 0 ? '5-day' : '7-day',
      updatedAt: updatedAt || `2026-12-07T09:00:${String(step % 60).padStart(2, '0')}Z`
    },
    tasks: [
      { id: 'T1', name: `Task v${step}`, plannedDuration: 5 + step }
    ]
  };
}

console.log('🧪 Running Undo/Redo History Manager Unit Tests...\n');

test('Default maxSteps is 50 and invalid inputs fall back to 50', () => {
  assert.strictEqual(HistoryManager.DEFAULT_MAX_STEPS, 50);
  const hDefault = new HistoryManager();
  assert.strictEqual(hDefault.getStatus().maxSteps, 50);

  const hInvalid = new HistoryManager(-10);
  assert.strictEqual(hInvalid.getStatus().maxSteps, 50);
});

test('Empty and freshly reset history cannot undo or redo', () => {
  const history = new HistoryManager();
  assert.strictEqual(history.canUndo(), false);
  assert.strictEqual(history.canRedo(), false);
  assert.strictEqual(history.undo(), null);
  assert.strictEqual(history.redo(), null);

  history.reset(makeProject(0));
  assert.strictEqual(history.canUndo(), false);
  assert.strictEqual(history.canRedo(), false);
  assert.strictEqual(history.getUndoCount(), 0);
  assert.strictEqual(history.getRedoCount(), 0);
});

test('Undo and Redo step cleanly across edits', () => {
  const history = new HistoryManager();
  history.reset(makeProject(0));
  assert.strictEqual(history.push(makeProject(1)), true);
  assert.strictEqual(history.push(makeProject(2)), true);

  assert.strictEqual(history.getUndoCount(), 2);
  assert.strictEqual(history.getRedoCount(), 0);

  const s1 = history.undo();
  assert.strictEqual(s1.project.name, 'Project Rev 1');
  assert.strictEqual(s1.tasks[0].plannedDuration, 6);
  assert.strictEqual(history.getUndoCount(), 1);
  assert.strictEqual(history.getRedoCount(), 1);

  const s0 = history.undo();
  assert.strictEqual(s0.project.name, 'Project Rev 0');
  assert.strictEqual(history.canUndo(), false);
  assert.strictEqual(history.getRedoCount(), 2);

  const r1 = history.redo();
  assert.strictEqual(r1.project.name, 'Project Rev 1');
  const r2 = history.redo();
  assert.strictEqual(r2.project.name, 'Project Rev 2');
  assert.strictEqual(history.canRedo(), false);
});

test('In-place mutations do not corrupt stored snapshots', () => {
  const history = new HistoryManager();
  const live = makeProject(0);
  history.reset(live);

  // Simulate WBS table mutating the live task object in-place before push()
  live.tasks[0].name = 'Edited In-Place';
  live.tasks[0].plannedDuration = 20;
  assert.strictEqual(history.push(live), true);

  const undone = history.undo();
  assert.strictEqual(undone.tasks[0].name, 'Task v0');
  assert.strictEqual(undone.tasks[0].plannedDuration, 5);

  // Mutating returned object must not affect redo/undo snapshots
  undone.tasks[0].name = 'Corrupted';
  const redone = history.redo();
  assert.strictEqual(redone.tasks[0].name, 'Edited In-Place');
  const undoneAgain = history.undo();
  assert.strictEqual(undoneAgain.tasks[0].name, 'Task v0');
});

test('Deduplicates no-op pushes that only change updatedAt', () => {
  const history = new HistoryManager();
  history.reset(makeProject(0, '2026-12-07T09:00:00Z'));

  const sameSemantic = makeProject(0, '2026-12-07T10:30:45Z');
  assert.strictEqual(history.push(sameSemantic), false);
  assert.strictEqual(history.getUndoCount(), 0);
});

test('Pushing a new edit after Undo clears the Redo stack', () => {
  const history = new HistoryManager();
  history.reset(makeProject(0));
  history.push(makeProject(1));
  history.push(makeProject(2));

  history.undo(); // back to 1, redo has [2]
  assert.strictEqual(history.canRedo(), true);

  history.push(makeProject(99)); // new branch
  assert.strictEqual(history.canRedo(), false);
  assert.strictEqual(history.getRedoCount(), 0);
  assert.strictEqual(history.getUndoCount(), 2);

  const prev = history.undo();
  assert.strictEqual(prev.project.name, 'Project Rev 1');
});

test('Enforces exact 50-step cap for both Undo and Redo', () => {
  const history = new HistoryManager(50);
  history.reset(makeProject(0));

  for (let i = 1; i <= 65; i++) {
    assert.strictEqual(history.push(makeProject(i)), true);
  }

  assert.strictEqual(history.getUndoCount(), 50);

  let lastUndone = null;
  let undoSteps = 0;
  while (history.canUndo()) {
    lastUndone = history.undo();
    undoSteps++;
  }

  assert.strictEqual(undoSteps, 50);
  assert.strictEqual(lastUndone.project.name, 'Project Rev 15');
  assert.strictEqual(history.undo(), null);
  assert.strictEqual(history.getRedoCount(), 50);

  let lastRedone = null;
  let redoSteps = 0;
  while (history.canRedo()) {
    lastRedone = history.redo();
    redoSteps++;
  }

  assert.strictEqual(redoSteps, 50);
  assert.strictEqual(lastRedone.project.name, 'Project Rev 65');
  assert.strictEqual(history.redo(), null);
});

test('Reset clears both past and future stacks cleanly', () => {
  const history = new HistoryManager();
  history.reset(makeProject(0));
  history.push(makeProject(1));
  history.push(makeProject(2));
  history.undo();

  assert.strictEqual(history.canUndo(), true);
  assert.strictEqual(history.canRedo(), true);

  history.reset(makeProject(100));
  assert.strictEqual(history.canUndo(), false);
  assert.strictEqual(history.canRedo(), false);
  assert.strictEqual(history.getUndoCount(), 0);
  assert.strictEqual(history.getRedoCount(), 0);
});

test('Handles null and undefined pushes safely', () => {
  const history = new HistoryManager();
  history.reset(makeProject(0));
  assert.strictEqual(history.push(null), false);
  assert.strictEqual(history.push(undefined), false);
  assert.strictEqual(history.getUndoCount(), 0);
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
