/**
 * LeanPlanner - WBS Column Filter Dropdown Unit Tests
 * Tests column definitions, presets, individual toggling, width calculation, and locked columns.
 */

const assert = require('assert');
const WBSTable = require('../../src/components/wbs-table.js');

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

console.log('🧪 Running WBS Column Filter Unit Tests...\n');

test('Defaults to all 11 optional columns visible plus 2 locked columns', () => {
  const table = new WBSTable(null);
  assert.strictEqual(table.getVisibleColumns().length, 11);
  assert.strictEqual(table.getVisibleColumnCount(), 13);
  assert.strictEqual(table.getActiveColumnPreset(), 'all');
  assert.strictEqual(table.computeTableMinWidth(), 1186);
});

test('Locked columns (# and Task Name) cannot be toggled off', () => {
  const table = new WBSTable(null);
  table.toggleColumn('rowNum');
  table.toggleColumn('name');
  assert.strictEqual(table.getVisibleColumnCount(), 13);

  table.setVisibleColumns([]);
  assert.strictEqual(table.getVisibleColumns().length, 0);
  assert.strictEqual(table.getVisibleColumnCount(), 2);
  assert.strictEqual(table.computeTableMinWidth(), 52 + 240);
});

test('Individual toggleColumn hides/shows specific column and fires onColumnsChange', () => {
  let latest = null;
  const table = new WBSTable(null, {
    onColumnsChange: (cols) => { latest = cols; }
  });

  table.toggleColumn('actStart');
  assert.strictEqual(table.getVisibleColumns().includes('actStart'), false);
  assert.strictEqual(table.getVisibleColumnCount(), 12);
  assert.strictEqual(table.getActiveColumnPreset(), 'custom');
  assert.strictEqual(table.computeTableMinWidth(), 1186 - 116);
  assert.strictEqual(Array.isArray(latest) && !latest.includes('actStart'), true);

  table.toggleColumn('actStart');
  assert.strictEqual(table.getVisibleColumns().includes('actStart'), true);
  assert.strictEqual(table.getActiveColumnPreset(), 'all');
});

test('Presets (core, tracking, minimal, all) apply exact expected columns', () => {
  const table = new WBSTable(null);

  table.applyColumnPreset('core');
  assert.strictEqual(table.getActiveColumnPreset(), 'core');
  assert.deepStrictEqual(table.getVisibleColumns(), WBSTable.COLUMN_PRESETS.core);
  assert.strictEqual(table.getVisibleColumns().includes('actStart'), false);
  assert.strictEqual(table.getVisibleColumns().includes('slip'), false);

  table.applyColumnPreset('tracking');
  assert.strictEqual(table.getActiveColumnPreset(), 'tracking');
  assert.strictEqual(table.getVisibleColumns().includes('actStart'), true);
  assert.strictEqual(table.getVisibleColumns().includes('float'), true);
  assert.strictEqual(table.getVisibleColumns().includes('actions'), false);

  table.applyColumnPreset('minimal');
  assert.strictEqual(table.getActiveColumnPreset(), 'minimal');
  assert.strictEqual(table.getVisibleColumnCount(), 6);
  assert.strictEqual(table.computeTableMinWidth() < 650, true);

  table.applyColumnPreset('all');
  assert.strictEqual(table.getActiveColumnPreset(), 'all');
  assert.strictEqual(table.getVisibleColumnCount(), 13);
});

test('setVisibleColumns ignores unknown or invalid keys safely', () => {
  const table = new WBSTable(null);
  table.setVisibleColumns(['dur', 'bogus_col', 'rowNum', 'float']);
  assert.deepStrictEqual(table.getVisibleColumns(), ['dur', 'float']);
  assert.strictEqual(table.getVisibleColumnCount(), 4);
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
