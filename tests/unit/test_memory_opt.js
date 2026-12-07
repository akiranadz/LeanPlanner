/**
 * LeanPlanner - Memory Optimization Unit Tests (Phase 1: #1, #2, #4)
 * Verifies compact history/storage snapshots, delegated event maps, and batched SVG paths.
 */

const assert = require('assert');
const HistoryManager = require('../../src/lib/history.js');
const StorageManager = require('../../src/lib/storage.js');
const SchedulerEngine = require('../../src/lib/scheduler.js');
const WBSTable = require('../../src/components/wbs-table.js');
const GanttChart = require('../../src/components/gantt.js');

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

console.log('🧪 Running Memory Optimization Tests (#1, #2, #3, #4)...\n');

test('#1 HistoryManager strips derived CPM fields and preserves authored + custom fields', () => {
  const demo = StorageManager.getDemoProject();
  const evalResult = SchedulerEngine.recalculateSchedule({
    calendarType: demo.project.calendarType,
    projectStartDate: demo.project.projectStartDate,
    tasks: demo.tasks
  });
  demo.tasks = evalResult.tasks;
  demo.tasks[2].customTag = 'EPC-A';

  const history = new HistoryManager(50);
  history.reset(demo);

  const modified = JSON.parse(JSON.stringify(demo));
  modified.tasks[2].name = 'Edited Site Survey';
  assert.strictEqual(history.push(modified), true);

  const restored = history.undo();
  assert.strictEqual(restored.tasks[2].name, 'Site Possession & Pre-Construction Survey');
  assert.strictEqual(restored.tasks[2].customTag, 'EPC-A');

  // Derived CPM fields must not be persisted inside compact snapshots
  for (const derivedKey of HistoryManager.DERIVED_TASK_KEYS) {
    assert.strictEqual(derivedKey in restored.tasks[2], false, `Expected derived key "${derivedKey}" stripped`);
  }

  // Re-running CPM after undo restores all derived fields cleanly
  const recomputed = SchedulerEngine.recalculateSchedule({
    calendarType: restored.project.calendarType,
    projectStartDate: restored.project.projectStartDate,
    tasks: restored.tasks
  });
  assert.strictEqual(recomputed.tasks[2].rowNumber, 3);
  assert.strictEqual(typeof recomputed.tasks[2].totalFloat, 'number');
});

test('#1 HistoryManager deduplicates derived-field-only changes and shrinks memory footprint', () => {
  const demo = StorageManager.getDemoProject();
  const evalResult = SchedulerEngine.recalculateSchedule({
    calendarType: demo.project.calendarType,
    projectStartDate: demo.project.projectStartDate,
    tasks: demo.tasks
  });
  demo.tasks = evalResult.tasks;

  const fullBytes = JSON.stringify(demo).length * 2;
  const history = new HistoryManager(50);
  history.reset(demo);

  const compactBytes = history.getMemoryBytes();
  assert.strictEqual(compactBytes < fullBytes * 0.72, true, `Compact snapshot (${compactBytes}B) should be <72% of raw (${fullBytes}B)`);

  // Changing only derived CPM values should not push a duplicate step
  const derivedOnly = JSON.parse(JSON.stringify(demo));
  derivedOnly.tasks[2].totalFloat = 999;
  derivedOnly.tasks[2].isCritical = !derivedOnly.tasks[2].isCritical;
  derivedOnly.project.updatedAt = '2099-01-01T00:00:00Z';
  assert.strictEqual(history.push(derivedOnly), false);
  assert.strictEqual(history.getUndoCount(), 0);
});

test('#1 StorageManager.compactForStorage strips derived keys without mutating source', () => {
  const demo = StorageManager.getDemoProject();
  const evalResult = SchedulerEngine.recalculateSchedule({
    calendarType: demo.project.calendarType,
    projectStartDate: demo.project.projectStartDate,
    tasks: demo.tasks
  });
  demo.tasks = evalResult.tasks;

  const compacted = StorageManager.compactForStorage(demo);
  assert.strictEqual('earlyStart' in compacted.tasks[2], false);
  assert.strictEqual('totalFloat' in compacted.tasks[2], false);
  assert.strictEqual('rowNumber' in compacted.tasks[2], false);
  // Original remains intact
  assert.strictEqual(typeof demo.tasks[2].totalFloat, 'number');
  assert.strictEqual(demo.tasks[2].rowNumber, 3);
});

test('#2 WBSTable and GanttChart index tasks in O(1) Maps and remove per-row binder methods', () => {
  const demo = StorageManager.getDemoProject();
  const table = new WBSTable(null);
  table.updateData(demo.tasks, '5-day');

  assert.strictEqual(table.taskById.get('T5').name, 'Official Groundbreaking & Site Handover');
  assert.strictEqual(table.taskIndexById.get('T5'), 5);
  assert.strictEqual(typeof table.bindSummaryRowEvents, 'undefined');
  assert.strictEqual(typeof table.bindStandardRowEvents, 'undefined');

  const gantt = new GanttChart(null);
  gantt.updateData(demo.tasks, '5-day');
  assert.strictEqual(gantt.taskById.get('T5').name, 'Official Groundbreaking & Site Handover');
});

test('#4 Gantt renderGrid batches all weekend shading and row fills into SVG paths (zero rects)', () => {
  function makeMockEl(tag) {
    return {
      tagName: tag,
      attrs: {},
      children: [],
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(child) { this.children.push(child); }
    };
  }

  const prevDoc = global.document;
  global.document = {
    createElementNS(ns, tag) { return makeMockEl(tag); }
  };

  try {
    const demo = StorageManager.getDemoProject();
    const gantt = new GanttChart(null, { zoom: 'week' });
    gantt.tasks = demo.tasks;
    gantt.calendarType = '5-day';
    gantt.startDate = new Date(2026, 9, 25);
    gantt.totalDays = 365;
    gantt.dayWidth = 24;

    const targetSvg = makeMockEl('svg');
    gantt.renderGrid(365 * 24, demo.tasks.length * 44, demo.tasks, 0, targetSvg);

    const gridGroup = targetSvg.children[0];
    const rects = gridGroup.children.filter(el => el.tagName === 'rect');
    const weekendPaths = gridGroup.children.filter(el => el.attrs.class === 'gantt-weekends');

    assert.strictEqual(rects.length, 0, 'Expected 0 individual <rect> elements in grid');
    assert.strictEqual(weekendPaths.length, 1, 'Expected exactly 1 batched weekend <path>');
    assert.strictEqual(weekendPaths[0].attrs.d.length > 50, true, 'Weekend path should contain merged weekend bands');
  } finally {
    if (prevDoc === undefined) delete global.document;
    else global.document = prevDoc;
  }
});

test('#3 Virtual Window math: skips small lists and preserves exact pixel height on 1,200 rows', () => {
  const small = WBSTable.computeVirtualWindow(37, 0, 600, 44);
  assert.strictEqual(small.isVirtualized, false);
  assert.strictEqual(small.startIndex, 0);
  assert.strictEqual(small.endIndex, 37);
  assert.strictEqual(small.topSpacer, 0);
  assert.strictEqual(small.bottomSpacer, 0);

  const mid = WBSTable.computeVirtualWindow(1200, 500 * 44, 600, 44, 10, 80);
  assert.strictEqual(mid.isVirtualized, true);
  assert.strictEqual(mid.startIndex, 490);
  assert.strictEqual(mid.endIndex, 524);
  const renderedRows = mid.endIndex - mid.startIndex;
  assert.strictEqual(renderedRows, 34);
  assert.strictEqual(mid.topSpacer + renderedRows * 44 + mid.bottomSpacer, 1200 * 44);

  const end = WBSTable.computeVirtualWindow(1200, 1200 * 44, 600, 44, 10, 80);
  assert.strictEqual(end.endIndex, 1200);
  assert.strictEqual(end.bottomSpacer, 0);

  const gWin = GanttChart.computeVirtualWindow(1200, 500 * 44, 600, 44, 10, 80);
  assert.strictEqual(gWin.startIndex, mid.startIndex);
  assert.strictEqual(gWin.endIndex, mid.endIndex);
});

test('#3 Gantt windowed rendering mounts only visible slice bars and overlapping dependencies', () => {
  function makeMockEl(tag) {
    return {
      tagName: tag,
      attrs: {},
      style: {},
      children: [],
      textContent: '',
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(child) { this.children.push(child); }
    };
  }

  const prevDoc = global.document;
  global.document = {
    createElementNS(ns, tag) { return makeMockEl(tag); }
  };

  try {
    const tasks = [];
    for (let i = 0; i < 1200; i++) {
      tasks.push({
        id: `T${i}`,
        rowNumber: i + 1,
        name: `Activity ${i + 1}`,
        type: 'task',
        isSummary: false,
        level: 1,
        plannedDuration: 5,
        plannedStart: '2026-11-02',
        plannedFinish: '2026-11-06',
        forecastStart: '2026-11-02',
        forecastFinish: '2026-11-06',
        predecessors: i === 510 ? '509' : (i === 10 ? '9' : (i === 700 ? '400' : '')),
        percentComplete: 0
      });
    }

    const gantt = new GanttChart(null, { zoom: 'week' });
    gantt.tasks = tasks;
    gantt.startDate = new Date(2026, 9, 25);
    gantt.totalDays = 90;
    gantt.dayWidth = 24;

    const barsTarget = makeMockEl('g');
    gantt.renderTaskBars(tasks, 0, barsTarget, 500, 535);
    const barsGroup = barsTarget.children[0];
    assert.strictEqual(barsGroup.children.length, 35, 'Expected only 35 SVG bar groups instead of 1,200');
    assert.strictEqual(barsGroup.children[0].attrs['data-task-id'], 'T500');
    assert.strictEqual(barsGroup.children[34].attrs['data-task-id'], 'T534');

    const depTarget = makeMockEl('g');
    gantt.renderDependencyLines(tasks, 0, depTarget, 500, 535);
    const depGroup = depTarget.children[0];
    // Includes 509->510 (inside window) and 400->700 (spans across window), excludes 9->10 (off-screen)
    assert.strictEqual(depGroup.children.length, 2, 'Expected 2 overlapping dependency paths, skipping off-screen edge');
  } finally {
    if (prevDoc === undefined) delete global.document;
    else global.document = prevDoc;
  }
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
