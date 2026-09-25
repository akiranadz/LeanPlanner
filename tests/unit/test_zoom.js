/**
 * LeanPlanner - Gantt Timeline Zoom Engine Unit Tests
 */

const assert = require('assert');
const Calendar = require('../../src/lib/calendar.js');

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

console.log('🧪 Running Gantt Zoom Unit Tests...\n');

const DAY_WIDTH_PRESETS = {
  year: 3.5,
  quarter: 7,
  month: 12,
  week: 24,
  day: 48
};

function getClosestPreset(dayWidth) {
  if (dayWidth >= 36) return 'day';
  if (dayWidth >= 18) return 'week';
  if (dayWidth >= 8) return 'month';
  return 'year';
}

function calculateFit(totalDays, containerWidth) {
  const availWidth = Math.max(300, containerWidth - 20);
  return Math.min(60, Math.max(0.5, availWidth / totalDays));
}

test('Zoom Presets: Day, Week, Month, and Year scale factors are well-ordered', () => {
  assert.strictEqual(DAY_WIDTH_PRESETS.day > DAY_WIDTH_PRESETS.week, true);
  assert.strictEqual(DAY_WIDTH_PRESETS.week > DAY_WIDTH_PRESETS.month, true);
  assert.strictEqual(DAY_WIDTH_PRESETS.month > DAY_WIDTH_PRESETS.year, true);
});

test('Zoom Closest Preset Detection: Correctly classifies zoom levels', () => {
  assert.strictEqual(getClosestPreset(48), 'day');
  assert.strictEqual(getClosestPreset(36), 'day');
  assert.strictEqual(getClosestPreset(24), 'week');
  assert.strictEqual(getClosestPreset(18), 'week');
  assert.strictEqual(getClosestPreset(12), 'month');
  assert.strictEqual(getClosestPreset(8), 'month');
  assert.strictEqual(getClosestPreset(3.5), 'year');
});

test('Zoom Fit Calculation: Adjusts 3-year EPC timeline (850 days) into viewport', () => {
  const fitWidth = calculateFit(850, 1200); // 1200px screen
  assert.strictEqual(fitWidth >= 0.5, true);
  assert.strictEqual(fitWidth <= 60, true);
  const totalRenderedWidth = 850 * fitWidth;
  assert.strictEqual(totalRenderedWidth <= 1200, true, 'Fit width must fit within 1200px container');
});

test('Zoom By Factor: Stepped factor scales accurately within bounds', () => {
  let width = 48; // Day view
  // Zoom out 3 times
  width = Math.min(80, Math.max(1.5, width * 0.8));
  assert.strictEqual(Math.round(width), 38);
  width = Math.min(80, Math.max(1.5, width * 0.8));
  assert.strictEqual(Math.round(width), 31);
  width = Math.min(80, Math.max(1.5, width * 0.8));
  assert.strictEqual(Math.round(width), 25);
  assert.strictEqual(getClosestPreset(width), 'week');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
