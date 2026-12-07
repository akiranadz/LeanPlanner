/**
 * LeanPlanner - Spotlight Tutorial Component Unit Tests
 * Verifies required tour steps, navigation bounds, persistence flag, and card positioning.
 */

const assert = require('assert');
const TutorialManager = require('../../src/components/tutorial.js');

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

console.log('🧪 Running Spotlight Tutorial Unit Tests...\n');

test('Includes 6 focused steps covering add task, section levels, drag/deps, columns, Gantt, and undo/export', () => {
  const steps = TutorialManager.TOUR_STEPS;
  assert.strictEqual(steps.length, 6);
  const ids = steps.map(s => s.id);
  assert.deepStrictEqual(ids, [
    'add-tasks',
    'section-levels',
    'drag-and-deps',
    'columns-density',
    'gantt-cpm',
    'undo-export'
  ]);
  const levelStep = steps.find(s => s.id === 'section-levels');
  assert.strictEqual(Array.isArray(levelStep.levels) && levelStep.levels.length, 4);
});

test('Navigation (start, next, prev, goTo) respects bounds and closes on finish', () => {
  const tour = new TutorialManager();
  tour.start(0);
  assert.strictEqual(tour.isOpen, true);
  assert.strictEqual(tour.currentIndex, 0);
  assert.strictEqual(tour.prev(), false);

  assert.strictEqual(tour.next(), true);
  assert.strictEqual(tour.currentIndex, 1);

  tour.goTo(99);
  assert.strictEqual(tour.currentIndex, 5);
  assert.strictEqual(tour.next(), false);
  assert.strictEqual(tour.isOpen, false);
});

test('Persistence tracks first-visit auto-start via localStorage', () => {
  const store = new Map();
  const prevStorage = global.localStorage;
  global.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v))
  };

  try {
    const tour = new TutorialManager();
    assert.strictEqual(tour.shouldAutoStart(), true);
    tour.start(0);
    tour.close(true);
    assert.strictEqual(tour.shouldAutoStart(), false);
    assert.strictEqual(tour.hasSeen(), true);
  } finally {
    if (prevStorage === undefined) delete global.localStorage;
    else global.localStorage = prevStorage;
  }
});

test('computeCardPosition keeps popover inside viewport on small screens and near bottom edges', () => {
  const below = TutorialManager.computeCardPosition(
    { top: 40, left: 20, width: 200, height: 30, right: 220, bottom: 70 },
    356, 220, 800, 600
  );
  assert.strictEqual(below.top, 82);
  assert.strictEqual(below.left >= 12, true);

  const above = TutorialManager.computeCardPosition(
    { top: 520, left: 600, width: 180, height: 40, right: 780, bottom: 560 },
    356, 220, 800, 600
  );
  assert.strictEqual(above.top, 520 - 12 - 220);
  assert.strictEqual(above.left + 356 <= 800 - 12, true);

  const centered = TutorialManager.computeCardPosition(null, 356, 220, 800, 600);
  assert.strictEqual(centered.left, Math.round((800 - 356) / 2));
  assert.strictEqual(centered.top, Math.round((600 - 220) / 2));
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
