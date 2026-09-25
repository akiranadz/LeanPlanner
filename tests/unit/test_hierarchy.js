/**
 * LeanPlanner - Hierarchy & Folding Integration Tests
 */

const assert = require('assert');
const Calendar = require('../../src/lib/calendar.js');
const Scheduler = require('../../src/lib/scheduler.js');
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

console.log('🧪 Running Hierarchy & Folding Integration Tests...\n');

// Replication of getVisibleTasks from components
function getVisibleTasks(tasks) {
  const visible = [];
  let hideBelowLevel = -1;
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    const lvl = t.level || 0;
    if (hideBelowLevel !== -1) {
      if (lvl > hideBelowLevel) {
        continue;
      } else {
        hideBelowLevel = -1;
      }
    }
    visible.push(t);
    if (t.isSummary && t.collapsed) {
      hideBelowLevel = lvl;
    }
  }
  return visible;
}

test('Visibility: All 37 tasks are visible initially when uncollapsed', () => {
  const demo = Storage.getDemoProject();
  const evaluated = Scheduler.recalculateSchedule(demo);
  const visible = getVisibleTasks(evaluated.tasks);
  assert.strictEqual(visible.length, 37);
});

test('Visibility: Collapsing Level 1 Project Milestone hides its 10 children', () => {
  const demo = Storage.getDemoProject();
  const evaluated = Scheduler.recalculateSchedule(demo);

  // Collapse T1 (Project Milestone)
  const t1 = evaluated.tasks.find(t => t.id === 'T1');
  t1.collapsed = true;

  const visible = getVisibleTasks(evaluated.tasks);
  // Total was 37. T1 has 10 child tasks (T2 to T11) that should now be hidden.
  // 37 - 10 = 27 visible tasks
  assert.strictEqual(visible.length, 27);
  assert.strictEqual(visible.some(t => t.id === 'T2'), false, 'T2 should be hidden');
  assert.strictEqual(visible.some(t => t.id === 'T11'), false, 'T11 should be hidden');
  assert.strictEqual(visible.some(t => t.id === 'T12'), true, 'T12 (ST Eval) should remain visible');
});

test('Visibility: Collapsing Level 0 Master hides all project contents', () => {
  const demo = Storage.getDemoProject();
  const evaluated = Scheduler.recalculateSchedule(demo);

  // Collapse Master T0
  const t0 = evaluated.tasks.find(t => t.id === 'T0');
  t0.collapsed = true;

  const visible = getVisibleTasks(evaluated.tasks);
  assert.strictEqual(visible.length, 1, 'Only Master task T0 remains visible');
  assert.strictEqual(visible[0].id, 'T0');
});

test('Visibility: Nested sub-summary collapsing (PSS works)', () => {
  const demo = Storage.getDemoProject();
  const evaluated = Scheduler.recalculateSchedule(demo);

  // Collapse T34 (PSS Level 2 sub-summary)
  const t34 = evaluated.tasks.find(t => t.id === 'T34');
  t34.collapsed = true;

  const visible = getVisibleTasks(evaluated.tasks);
  // T35 (PSS works & report) is hidden, but T36 (Preliminary works & design, Level 2 sibling) stays visible
  assert.strictEqual(visible.some(t => t.id === 'T35'), false, 'Child task T35 is hidden');
  assert.strictEqual(visible.some(t => t.id === 'T36'), true, 'Sibling T36 remains visible');
  assert.strictEqual(visible.length, 36);
});

test('Hierarchy: Indenting task changes level and summary detection dynamically', () => {
  const tasks = [
    { id: 'T1', name: 'Task 1', level: 0, plannedStart: '2026-10-05', plannedFinish: '2026-10-09', plannedDuration: 5 },
    { id: 'T2', name: 'Task 2', level: 0, plannedStart: '2026-10-05', plannedFinish: '2026-10-09', plannedDuration: 5 }
  ];

  let res = Scheduler.recalculateSchedule({ calendarType: '5-day', tasks });
  assert.strictEqual(res.tasks[0].isSummary, false);

  // Indent T2 under T1
  tasks[1].level = 1;
  res = Scheduler.recalculateSchedule({ calendarType: '5-day', tasks });
  assert.strictEqual(res.tasks[0].isSummary, true, 'T1 is promoted to summary when T2 is indented');
  assert.strictEqual(res.tasks[0].plannedDuration, 5);
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
