/**
 * LeanPlanner - WBS Drag-and-Drop Row Reordering Unit Tests
 * Verifies single-row moves, summary subtree block moves, collapsed-target safety,
 * no-op guards, and numeric predecessor remapping.
 */

const assert = require('assert');
const WBSTable = require('../../src/components/wbs-table.js');
const SchedulerEngine = require('../../src/lib/scheduler.js');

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

function makeSampleHierarchy() {
  return [
    { id: 'R0', name: 'Master Project', isSummary: true, level: 0, predecessors: '' },
    { id: 'S1', name: 'Section 1', isSummary: true, level: 1, predecessors: '' },
    { id: 'T1', name: 'Task 1A', isSummary: false, level: 2, predecessors: '' },
    { id: 'T2', name: 'Task 1B', isSummary: false, level: 2, predecessors: '3' },
    { id: 'S2', name: 'Section 2', isSummary: true, level: 1, predecessors: '' },
    { id: 'T3', name: 'Task 2A', isSummary: false, level: 2, predecessors: '4FS+1' },
    { id: 'T4', name: 'Task 2B', isSummary: false, level: 2, predecessors: '' }
  ];
}

console.log('🧪 Running WBS Drag-and-Drop Reorder Unit Tests...\n');

test('Moves a single task downward (after target row)', () => {
  const tasks = makeSampleHierarchy();
  const res = WBSTable.reorderTasks(tasks, 'T1', 'T3', 'after');
  assert.ok(res);
  assert.strictEqual(res.movedCount, 1);
  assert.deepStrictEqual(res.tasks.map(t => t.id), ['R0', 'S1', 'T2', 'S2', 'T3', 'T1', 'T4']);
  assert.strictEqual(res.insertIdx, 5);
});

test('Moves a single task upward (before target row)', () => {
  const tasks = makeSampleHierarchy();
  const res = WBSTable.reorderTasks(tasks, 'T4', 'T1', 'before');
  assert.ok(res);
  assert.strictEqual(res.movedCount, 1);
  assert.deepStrictEqual(res.tasks.map(t => t.id), ['R0', 'S1', 'T4', 'T1', 'T2', 'S2', 'T3']);
  assert.strictEqual(res.insertIdx, 2);
});

test('Moves a summary section together with all its child tasks as one block', () => {
  const tasks = makeSampleHierarchy();
  const res = WBSTable.reorderTasks(tasks, 'S1', 'T4', 'after');
  assert.ok(res);
  assert.strictEqual(res.movedCount, 3);
  assert.deepStrictEqual(res.tasks.map(t => t.id), ['R0', 'S2', 'T3', 'T4', 'S1', 'T1', 'T2']);
  assert.strictEqual(res.insertIdx, 4);
});

test('Blocks dropping a summary section onto itself or one of its own descendants', () => {
  const tasks = makeSampleHierarchy();
  assert.strictEqual(WBSTable.reorderTasks(tasks, 'S1', 'S1', 'before'), null);
  assert.strictEqual(WBSTable.reorderTasks(tasks, 'S1', 'T1', 'after'), null);
  assert.strictEqual(WBSTable.reorderTasks(tasks, 'S1', 'T2', 'before'), null);
  assert.strictEqual(WBSTable.reorderTasks(tasks, 'R0', 'T4', 'after'), null);
});

test('Dropping after a collapsed summary inserts after its hidden descendants', () => {
  const tasks = makeSampleHierarchy();
  tasks[1].collapsed = true; // S1 collapsed (hides T1, T2)

  const res = WBSTable.reorderTasks(tasks, 'T4', 'S1', 'after');
  assert.ok(res);
  assert.deepStrictEqual(res.tasks.map(t => t.id), ['R0', 'S1', 'T1', 'T2', 'T4', 'S2', 'T3']);
});

test('Returns null when dropping into the exact same position (no-op)', () => {
  const tasks = makeSampleHierarchy();
  assert.strictEqual(WBSTable.reorderTasks(tasks, 'T2', 'T1', 'after'), null);
  assert.strictEqual(WBSTable.reorderTasks(tasks, 'T1', 'T2', 'before'), null);
});

test('Remaps numeric predecessors accurately after drag reordering a section block', () => {
  const tasks = makeSampleHierarchy();
  const oldRowMap = SchedulerEngine.snapshotRowMap(tasks);
  // Originally: T1 is row 3, T2 is row 4 (pred '3' -> T1), T3 is row 6 (pred '4FS+1' -> T2)

  const res = WBSTable.reorderTasks(tasks, 'S1', 'T4', 'after');
  SchedulerEngine.remapPredecessors(res.tasks, oldRowMap);
  // New order: [R0(1), S2(2), T3(3), T4(4), S1(5), T1(6), T2(7)]
  const t2 = res.tasks.find(t => t.id === 'T2');
  const t3 = res.tasks.find(t => t.id === 'T3');
  assert.strictEqual(t2.predecessors, '6');
  assert.strictEqual(t3.predecessors, '7FS+1');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
