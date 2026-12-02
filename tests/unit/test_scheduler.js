/**
 * Unit Test Suite for LeanPlanner Scheduler & Calendar Engines
 */

const assert = require('assert');
const Calendar = require('../../src/lib/calendar');
const Scheduler = require('../../src/lib/scheduler');

console.log('🧪 Running LeanPlanner Unit Tests...\n');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     Error: ${err.message}`);
    failed++;
  }
}

// 1. Calendar Tests
test('Calendar: 5-Day Work Week skips weekends', () => {
  // 2026-09-25 is Friday, 2026-09-26 is Sat, 2026-09-27 is Sun, 2026-09-28 is Mon
  assert.strictEqual(Calendar.isWorkDay(Calendar.parseDate('2026-09-25'), '5-day'), true);
  assert.strictEqual(Calendar.isWorkDay(Calendar.parseDate('2026-09-26'), '5-day'), false);
  assert.strictEqual(Calendar.isWorkDay(Calendar.parseDate('2026-09-27'), '5-day'), false);
  assert.strictEqual(Calendar.isWorkDay(Calendar.parseDate('2026-09-28'), '5-day'), true);

  // 1-day task starting Friday ends on Friday
  assert.strictEqual(Calendar.calculateFinishDate('2026-09-25', 1, '5-day'), '2026-09-25');
  // 2-day task starting Friday ends on Monday
  assert.strictEqual(Calendar.calculateFinishDate('2026-09-25', 2, '5-day'), '2026-09-28');
  // Next workday after Friday finish is Monday
  assert.strictEqual(Calendar.getNextWorkDay('2026-09-25', '5-day', 0), '2026-09-28');
});

test('Calendar: 7-Day Calendar treats weekends as workdays', () => {
  assert.strictEqual(Calendar.isWorkDay(Calendar.parseDate('2026-09-26'), '7-day'), true);
  // 2-day task starting Friday ends on Saturday
  assert.strictEqual(Calendar.calculateFinishDate('2026-09-25', 2, '7-day'), '2026-09-26');
  // Next workday after Friday finish is Saturday
  assert.strictEqual(Calendar.getNextWorkDay('2026-09-25', '7-day', 0), '2026-09-26');
});

// 2. Predecessor Parsing Tests
test('Scheduler: Predecessor syntax parser', () => {
  const p1 = Scheduler.parsePredecessors('1, 2FS+3');
  assert.strictEqual(p1.length, 2);
  assert.strictEqual(p1[0].target, '1');
  assert.strictEqual(p1[0].lag, 0);
  assert.strictEqual(p1[1].target, '2');
  assert.strictEqual(p1[1].lag, 3);
});

// 3. Cycle Detection
test('Scheduler: Detects circular dependency and prevents crash', () => {
  const tasks = [
    { id: 'T1', name: 'Task 1', plannedDuration: 3, predecessors: '2' },
    { id: 'T2', name: 'Task 2', plannedDuration: 2, predecessors: '1' }
  ];
  const result = Scheduler.recalculateSchedule({ calendarType: '5-day', projectStartDate: '2026-10-05', tasks });
  assert.strictEqual(result.hasCycle, true);
  assert.ok(result.error.includes('Circular dependency'));
});

// 4. FS Auto-Scheduling
test('Scheduler: Finish-to-Start auto-scheduling', () => {
  // Monday 2026-10-05
  const tasks = [
    { id: 'T1', name: 'Task 1', plannedDuration: 5, plannedStart: '2026-10-05' },
    { id: 'T2', name: 'Task 2', plannedDuration: 3, predecessors: '1' } // Depends on T1 (row 1)
  ];
  const result = Scheduler.recalculateSchedule({ calendarType: '5-day', projectStartDate: '2026-10-05', tasks });
  assert.strictEqual(result.hasCycle, false);
  
  // T1: Mon 10-05 to Fri 10-09 (5 days)
  assert.strictEqual(result.tasks[0].plannedStart, '2026-10-05');
  assert.strictEqual(result.tasks[0].plannedFinish, '2026-10-09');

  // T2: Mon 10-12 to Wed 10-14 (3 days, skipping Sat/Sun)
  assert.strictEqual(result.tasks[1].plannedStart, '2026-10-12');
  assert.strictEqual(result.tasks[1].plannedFinish, '2026-10-14');
});

// 5. Dynamic Forecast Push on Actual Slip (Option A)
test('Scheduler: Dynamic forecast pushes downstream tasks when Actual Finish slips', () => {
  const tasks = [
    { 
      id: 'T1', 
      name: 'Site Prep', 
      plannedDuration: 5, 
      plannedStart: '2026-10-05', 
      actualStart: '2026-10-05',
      actualFinish: '2026-10-13' // Slipped past planned finish (10-09) to Tuesday 10-13
    },
    { 
      id: 'T2', 
      name: 'Foundation Pour', 
      plannedDuration: 4, 
      predecessors: '1' 
    }
  ];
  const result = Scheduler.recalculateSchedule({ calendarType: '5-day', projectStartDate: '2026-10-05', tasks });
  
  // T1 Planned should remain anchored at baseline 10-09
  assert.strictEqual(result.tasks[0].plannedFinish, '2026-10-09');
  assert.strictEqual(result.tasks[0].forecastFinish, '2026-10-13');
  assert.ok(result.tasks[0].varianceDays > 0, 'T1 has positive variance (slip)');
  assert.strictEqual(result.tasks[0].status, 'completed');

  // T2 Planned remains anchored at 10-12
  assert.strictEqual(result.tasks[1].plannedStart, '2026-10-12');
  // But T2 Forecast Start dynamically pushed to Wednesday 10-14!
  assert.strictEqual(result.tasks[1].forecastStart, '2026-10-14');
  assert.ok(result.tasks[1].varianceDays > 0, 'T2 forecast is pushed due to predecessor slip');
});

// 6. CPM Critical Path and Float
test('Scheduler: Identifies critical path and zero float', () => {
  const tasks = [
    { id: 'T1', name: 'Task 1 (Critical)', plannedDuration: 10, plannedStart: '2026-10-05' },
    { id: 'T2', name: 'Task 2 (Non-critical parallel)', plannedDuration: 3, plannedStart: '2026-10-05' },
    { id: 'T3', name: 'Final Milestone', plannedDuration: 1, predecessors: '1, 2' }
  ];
  const result = Scheduler.recalculateSchedule({ calendarType: '5-day', projectStartDate: '2026-10-05', tasks });

  const t1 = result.tasks.find(t => t.id === 'T1');
  const t2 = result.tasks.find(t => t.id === 'T2');
  const t3 = result.tasks.find(t => t.id === 'T3');

  assert.strictEqual(t1.isCritical, true, 'T1 is on critical path');
  assert.strictEqual(t1.totalFloat, 0, 'T1 has 0 float');

  assert.strictEqual(t2.isCritical, false, 'T2 has float');
  assert.ok(t2.totalFloat > 0, 'T2 float is > 0');

  assert.strictEqual(t3.isCritical, true, 'T3 is on critical path');
});

// 7. Direct Planned Finish (End Date) Input
test('Scheduler: Direct Planned Finish input computes duration and auto-schedules', () => {
  const tasks = [
    { id: 'T1', name: 'Task 1', plannedStart: '2026-10-05', plannedFinish: '2026-10-16' }, // 2 weeks (10 work days)
    { id: 'T2', name: 'Task 2', predecessors: '1', plannedDuration: 3 }
  ];
  const result = Scheduler.recalculateSchedule({ calendarType: '5-day', projectStartDate: '2026-10-05', tasks });

  assert.strictEqual(result.tasks[0].plannedDuration, 10, 'T1 duration computed as 10 working days');
  assert.strictEqual(result.tasks[0].plannedFinish, '2026-10-16');
  assert.strictEqual(result.tasks[1].plannedStart, '2026-10-19');
});

// 8. Master and Child Task Roll-Up
test('Scheduler: Master and Child Task roll-up calculates dates, duration, and weighted progress', () => {
  const tasks = [
    { id: 'T0', name: 'Master Solar Project', level: 0 },
    { id: 'T1', name: 'Phase 1 Milestones', level: 1 },
    { id: 'T2', name: 'Bid Submission', level: 2, plannedStart: '2026-10-05', plannedDuration: 5, percentComplete: 100 },
    { id: 'T3', name: 'Contract Award', level: 2, predecessors: '3', plannedDuration: 5, percentComplete: 0 } // Depends on T2 (row 3)
  ];
  const result = Scheduler.recalculateSchedule({ calendarType: '5-day', projectStartDate: '2026-10-05', tasks });

  const master = result.tasks.find(t => t.id === 'T0');
  const phase1 = result.tasks.find(t => t.id === 'T1');
  const bid = result.tasks.find(t => t.id === 'T2');
  const contract = result.tasks.find(t => t.id === 'T3');

  // Child dates
  assert.strictEqual(bid.plannedStart, '2026-10-05');
  assert.strictEqual(bid.plannedFinish, '2026-10-09');
  assert.strictEqual(contract.plannedStart, '2026-10-12');
  assert.strictEqual(contract.plannedFinish, '2026-10-16');

  // Summary Phase 1 rolled up
  assert.strictEqual(phase1.isSummary, true);
  assert.strictEqual(phase1.plannedStart, '2026-10-05');
  assert.strictEqual(phase1.plannedFinish, '2026-10-16');
  assert.strictEqual(phase1.plannedDuration, 10, 'Phase 1 spans 10 work days');
  assert.strictEqual(phase1.percentComplete, 50, '5d at 100% and 5d at 0% = 50% weighted progress');

  // Master rolled up
  assert.strictEqual(master.isSummary, true);
  assert.strictEqual(master.plannedStart, '2026-10-05');
  assert.strictEqual(master.plannedFinish, '2026-10-16');
  assert.strictEqual(master.plannedDuration, 10);
  assert.strictEqual(master.percentComplete, 50);
});

test('Scheduler: Full 37-task Commercial Construction schedule rolls up Master, Summaries, and Sub-summaries', () => {
  const Storage = require('../../src/lib/storage.js');
  const demo = Storage.getDemoProject();
  const result = Scheduler.recalculateSchedule(demo);

  assert.strictEqual(result.hasCycle, false);
  assert.strictEqual(result.tasks.length, 37);

  const t0 = result.tasks[0];
  const t1 = result.tasks[1];
  const t12 = result.tasks[12];
  const t34 = result.tasks[34];

  // Level 0 Master roll-up
  assert.strictEqual(t0.isSummary, true);
  assert.strictEqual(t0.level, 0);
  assert.strictEqual(t0.plannedStart, '2026-10-27');
  assert.strictEqual(t0.plannedFinish, '2029-02-22');
  assert.strictEqual(t0.plannedDuration, 608);

  // Level 1 Summary roll-up
  assert.strictEqual(t1.isSummary, true);
  assert.strictEqual(t1.level, 1);
  assert.strictEqual(t1.plannedStart, '2026-10-27');
  assert.strictEqual(t1.plannedFinish, '2029-02-22');

  // Level 1 Section (ST Evaluation)
  assert.strictEqual(t12.isSummary, true);
  assert.strictEqual(t12.level, 1);
  assert.strictEqual(t12.plannedStart, '2026-10-30');
  assert.strictEqual(t12.plannedFinish, '2027-02-11');
  assert.strictEqual(t12.plannedDuration, 75);

  // Level 2 Sub-summary (PSS)
  assert.strictEqual(t34.isSummary, true);
  assert.strictEqual(t34.level, 2);
  assert.strictEqual(t34.plannedFinish, '2027-05-18');
  assert.strictEqual(t34.percentComplete, 20);
});

test('Scheduler: remapPredecessors updates numeric row references on insert, move, and delete', () => {
  const tasks = [
    { id: 'T1', name: 'A', predecessors: '' },
    { id: 'T2', name: 'B', predecessors: '1' },
    { id: 'T3', name: 'C', predecessors: '2FS+2' }
  ];

  // Insert a new task at row 1 -> T1 shifts to row 2, T2 to row 3, T3 to row 4
  const mapBeforeInsert = Scheduler.snapshotRowMap(tasks);
  tasks.splice(0, 0, { id: 'T0', name: 'Inserted', predecessors: '' });
  Scheduler.remapPredecessors(tasks, mapBeforeInsert);

  assert.strictEqual(tasks[2].predecessors, '2', 'T2 should still point to T1 (now row 2)');
  assert.strictEqual(tasks[3].predecessors, '3FS+2', 'T3 should still point to T2 (now row 3) with lag preserved');

  // Delete T2 (row 3) -> T3's dangling predecessor should be pruned cleanly
  const mapBeforeDelete = Scheduler.snapshotRowMap(tasks);
  tasks.splice(2, 1);
  Scheduler.remapPredecessors(tasks, mapBeforeDelete);

  assert.strictEqual(tasks[2].predecessors, '', 'Deleted predecessor reference should be pruned');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
