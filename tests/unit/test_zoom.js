/**
 * LeanPlanner - Gantt Timeline Zoom & Scaling Unit Tests
 * Imports and tests the actual GanttComponent directly.
 */

const assert = require('assert');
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

console.log('🧪 Running Gantt Zoom & Scaling Unit Tests...\n');

function createHeadlessGantt(totalDays, viewportWidth = 1000) {
  const gantt = new GanttChart(null, { zoom: 'day' });
  gantt.wrapper = {
    clientWidth: viewportWidth,
    scrollLeft: 0,
    getBoundingClientRect: () => ({ left: 0, width: viewportWidth })
  };
  gantt.headerViewport = { scrollLeft: 0 };
  gantt.totalDays = totalDays;
  return gantt;
}

test('Zoom Presets: Day, Week, Month, and Year scale factors are well-ordered', () => {
  const p = GanttChart.DAY_WIDTH_PRESETS;
  assert.strictEqual(p.day > p.week, true);
  assert.strictEqual(p.week > p.month, true);
  assert.strictEqual(p.month > p.year, true);
});

test('Zoom Closest Preset Detection: Real GanttChart classifies zoom levels', () => {
  const gantt = createHeadlessGantt(60);
  gantt.dayWidth = 48;
  assert.strictEqual(gantt.getClosestPreset(), 'day');
  gantt.dayWidth = 28;
  assert.strictEqual(gantt.getClosestPreset(), 'day');
  gantt.dayWidth = 24;
  assert.strictEqual(gantt.getClosestPreset(), 'week');
  gantt.dayWidth = 12;
  assert.strictEqual(gantt.getClosestPreset(), 'month');
  gantt.dayWidth = 3.5;
  assert.strictEqual(gantt.getClosestPreset(), 'year');
});

test('Zoom Fit Calculation: Fits 3-year schedule (850 days) cleanly into viewport and resets scroll', () => {
  const gantt = createHeadlessGantt(850, 1200);
  gantt.wrapper.scrollLeft = 450;
  gantt.zoomFit();
  assert.strictEqual(gantt.options.zoom, 'fit');
  assert.strictEqual(gantt.wrapper.scrollLeft, 0);
  assert.strictEqual(850 * gantt.dayWidth <= 1200, true, 'Fit timeline must stay inside 1200px viewport');
});

test('Zoom By Factor: Scrolls wrapper (not outer container) and preserves cursor anchor', () => {
  const gantt = createHeadlessGantt(200, 1000);
  gantt.setZoom('week'); // 24 px/day -> 4800px wide
  gantt.wrapper.scrollLeft = 1000;
  const beforeRatio = (500 + 1000) / (200 * gantt.dayWidth);

  gantt.zoomByFactor(1.25, 500);
  const afterRatio = (500 + gantt.wrapper.scrollLeft) / (200 * gantt.dayWidth);

  assert.strictEqual(Math.abs(afterRatio - beforeRatio) < 0.01, true, 'Cursor anchor ratio should be preserved');
});

test('Safe SVG Width Cap: Prevents multi-year Day zoom from exceeding MAX_SVG_WIDTH', () => {
  const gantt = createHeadlessGantt(1200, 1000);
  gantt.setZoom('day');
  assert.strictEqual(gantt.computeCanvasWidth() <= GanttChart.MAX_SVG_WIDTH, true);
});

test('Tooltip Security: escapeHtml neutralizes HTML/script payloads', () => {
  const escaped = GanttChart.escapeHtml('<img src=x onerror=alert(1)> "test"');
  assert.strictEqual(escaped.includes('<img'), false);
  assert.strictEqual(escaped.includes('&lt;img'), true);
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
