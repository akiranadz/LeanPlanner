/**
 * LeanPlanner - rev1.2 Unit Tests
 * Covers Auto WBS Codes, Subtree-Safe Reorder & Delete, Undo/Redo HistoryManager,
 * and UTF-8 BOM CSV / JSON Blob serialization.
 */

const assert = require('assert');
const Scheduler = require('../../src/lib/scheduler.js');
const HistoryManager = require('../../src/lib/history.js');
const Storage = require('../../src/lib/storage.js');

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

console.log('🧪 Running LeanPlanner rev1.2 Unit Tests...\n');

// 1. Auto WBS Code Generation
test('WBS: Assigns hierarchical codes across 37-task demo schedule', () => {
  const demo = Storage.getDemoProject();
  const result = Scheduler.recalculateSchedule(demo);

  const byId = new Map(result.tasks.map(t => [t.id, t]));
  assert.strictEqual(byId.get('T0').wbs, '1');
  assert.strictEqual(byId.get('T1').wbs, '1.1');
  assert.strictEqual(byId.get('T2').wbs, '1.1.1');
  assert.strictEqual(byId.get('T12').wbs, '1.2');
  assert.strictEqual(byId.get('T34').wbs, '1.4.1');
  assert.strictEqual(byId.get('T35').wbs, '1.4.1.1');
  assert.strictEqual(byId.get('T36').wbs, '1.4.2');
});

test('WBS: Handles flat lists and skipped outline levels gracefully', () => {
  const tasks = [
    { id: 'A', level: 0 },
    { id: 'B', level: 2 },
    { id: 'C', level: 0 }
  ];
  Scheduler.assignWbsCodes(tasks);
  assert.strictEqual(tasks[0].wbs, '1');
  assert.strictEqual(tasks[1].wbs, '1.1.1');
  assert.strictEqual(tasks[2].wbs, '2');
});

// 2. Subtree Range & Move Constraints
test('Subtree Move: Moving summary section moves entire subtree and remaps predecessors', () => {
  const tasks = [
    { id: 'S1', name: 'Section 1', level: 0, predecessors: '' },
    { id: 'A1', name: 'Task A1', level: 1, predecessors: '' },
    { id: 'A2', name: 'Task A2', level: 1, predecessors: '2' },
    { id: 'S2', name: 'Section 2', level: 0, predecessors: '' },
    { id: 'B1', name: 'Task B1', level: 1, predecessors: '' }
  ];

  assert.strictEqual(Scheduler.canMoveTask(tasks, 'S1', -1), false, 'First root section cannot move up');
  assert.strictEqual(Scheduler.canMoveTask(tasks, 'S1', 1), true, 'S1 can move down past S2');
  assert.strictEqual(Scheduler.canMoveTask(tasks, 'A1', -1), false, 'First child cannot cross above parent');
  assert.strictEqual(Scheduler.canMoveTask(tasks, 'A2', 1), false, 'Last child cannot cross below parent boundary');

  const movedDown = Scheduler.moveTaskSubtree(tasks, 'S1', 1);
  assert.strictEqual(movedDown.moved, true);
  assert.deepStrictEqual(
    movedDown.tasks.map(t => t.id),
    ['S2', 'B1', 'S1', 'A1', 'A2']
  );
  // A1 moved from row 2 to row 4, so A2's predecessor '2' must remap to '4'
  assert.strictEqual(movedDown.tasks[4].predecessors, '4');

  // Move S1 back up
  const movedUp = Scheduler.moveTaskSubtree(movedDown.tasks, 'S1', -1);
  assert.strictEqual(movedUp.moved, true);
  assert.deepStrictEqual(
    movedUp.tasks.map(t => t.id),
    ['S1', 'A1', 'A2', 'S2', 'B1']
  );
  assert.strictEqual(movedUp.tasks[2].predecessors, '2');
});

test('Subtree Move: Sibling task jumps cleanly over sibling summary subtree without splitting it', () => {
  const tasks = [
    { id: 'R', level: 0, predecessors: '' },
    { id: 'SUB', level: 1, predecessors: '' },
    { id: 'C1', level: 2, predecessors: '' },
    { id: 'SIB', level: 1, predecessors: '3' }
  ];

  const res = Scheduler.moveTaskSubtree(tasks, 'SIB', -1);
  assert.strictEqual(res.moved, true);
  assert.deepStrictEqual(res.tasks.map(t => t.id), ['R', 'SIB', 'SUB', 'C1']);
  // C1 shifted from row 3 to row 4
  assert.strictEqual(res.tasks[1].predecessors, '4');
});

// 3. Subtree-Safe Delete
test('Subtree Delete: subtree mode removes summary and all descendants and prunes dangling refs', () => {
  const tasks = [
    { id: 'S1', level: 0, predecessors: '' },
    { id: 'A1', level: 1, predecessors: '' },
    { id: 'A2', level: 1, predecessors: '2' },
    { id: 'S2', level: 0, predecessors: '' },
    { id: 'B1', level: 1, predecessors: '3' }
  ];

  const res = Scheduler.deleteTaskSubtree(tasks, 'S1', 'subtree');
  assert.strictEqual(res.deletedCount, 3);
  assert.strictEqual(res.promotedCount, 0);
  assert.deepStrictEqual(res.tasks.map(t => t.id), ['S2', 'B1']);
  assert.strictEqual(res.tasks[1].predecessors, '');
});

test('Subtree Delete: promote mode removes only summary, promotes children, and remaps predecessors', () => {
  const tasks = [
    { id: 'S1', level: 0, predecessors: '' },
    { id: 'A1', level: 1, predecessors: '' },
    { id: 'A2', level: 1, predecessors: '2' },
    { id: 'B1', level: 0, predecessors: '3FS+2' }
  ];

  const res = Scheduler.deleteTaskSubtree(tasks, 'S1', 'promote');
  assert.strictEqual(res.deletedCount, 1);
  assert.strictEqual(res.promotedCount, 2);
  assert.deepStrictEqual(res.tasks.map(t => t.id), ['A1', 'A2', 'B1']);
  assert.strictEqual(res.tasks[0].level, 0);
  assert.strictEqual(res.tasks[1].level, 0);
  assert.strictEqual(res.tasks[1].predecessors, '1');
  assert.strictEqual(res.tasks[2].predecessors, '2FS+2');
});

// 4. Undo / Redo HistoryManager
test('HistoryManager: Supports push, undo, redo, deep-clone isolation, duplicate suppression, and maxSize', () => {
  const hm = new HistoryManager({ maxSize: 3 });
  assert.strictEqual(hm.canUndo(), false);
  assert.strictEqual(hm.canRedo(), false);

  const s0 = { count: 0, items: ['a'] };
  const s1 = { count: 1, items: ['a', 'b'] };
  const s2 = { count: 2, items: ['a', 'b', 'c'] };
  const s3 = { count: 3, items: ['a', 'b', 'c', 'd'] };

  assert.strictEqual(hm.push(s0, 'First'), true);
  assert.strictEqual(hm.push({ count: 0, items: ['a'] }, 'Dup'), false, 'Duplicate snapshot suppressed');
  hm.push(s1, 'Second');
  hm.push(s2, 'Third');
  hm.push(s3, 'Fourth'); // evicts s0 because maxSize is 3

  assert.strictEqual(hm.canUndo(), true);
  assert.strictEqual(hm.getUndoLabel(), 'Fourth');

  const current = { count: 4, items: ['a', 'b', 'c', 'd', 'e'] };
  const u1 = hm.undo(current);
  assert.strictEqual(u1.snapshot.count, 3);
  assert.strictEqual(u1.label, 'Fourth');
  assert.strictEqual(hm.canRedo(), true);

  // Mutating returned snapshot must not affect stored state on redo/undo
  u1.snapshot.items.push('mutated');
  const r1 = hm.redo(u1.snapshot);
  assert.strictEqual(r1.snapshot.count, 4);

  // Undo twice more until stack has only s1, then push clears redoStack
  const u2 = hm.undo(r1.snapshot);
  assert.strictEqual(u2.snapshot.count, 3);
  const u3 = hm.undo(u2.snapshot);
  assert.strictEqual(u3.snapshot.count, 2);
  const u4 = hm.undo(u3.snapshot);
  assert.strictEqual(u4.snapshot.count, 1);
  assert.strictEqual(hm.canUndo(), false, 's0 was evicted by maxSize=3');

  hm.push({ count: 99 }, 'Branch');
  assert.strictEqual(hm.canRedo(), false, 'New push clears redo stack');
});

// 5. Storage Blob CSV & JSON Serialization
test('Storage: CSV includes UTF-8 BOM, WBS_Code, and escapes #, %, &, quotes, commas, and newlines', () => {
  const tasks = [
    {
      id: 'T1',
      rowNumber: 1,
      wbs: '1.1',
      name: 'Phase #1: 50% & "Special", Line1\nLine2',
      type: 'task',
      plannedDuration: 5,
      predecessors: '1, 2FS+1',
      plannedStart: '2026-10-27',
      plannedFinish: '2026-11-02',
      actualStart: null,
      actualFinish: null,
      percentComplete: 25,
      forecastFinish: '2026-11-02',
      varianceDays: 0,
      totalFloat: 0,
      isCritical: true,
      status: 'in_progress'
    }
  ];

  const csv = Storage.buildCSVContent(tasks);
  assert.strictEqual(csv.startsWith('\uFEFF'), true, 'CSV starts with UTF-8 BOM');
  assert.ok(csv.includes('WBS_ID,Row,WBS_Code,Task_Name'), 'CSV header includes WBS_Code');
  assert.ok(csv.includes(',1.1,'), 'CSV row includes WBS code 1.1');
  assert.ok(csv.includes('"Phase #1: 50% & ""Special"", Line1\nLine2"'), 'CSV escapes quotes, commas, and special chars');
  assert.ok(csv.includes('"1, 2FS+1"'), 'CSV quotes predecessor list containing comma');

  const json = Storage.serializeProjectJSON({ project: { name: 'A & B #1' }, tasks });
  assert.strictEqual(JSON.parse(json).project.name, 'A & B #1');
  assert.strictEqual(Storage.sanitizeFilename('Solar #1 & BESS (100%)', 'proj'), 'solar_1_bess_100');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
