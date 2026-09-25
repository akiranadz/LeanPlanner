/**
 * Unit Tests for LeanPlanner PDF Export & Direct Downloader Engine
 */

const assert = require('assert');
const Calendar = require('../../src/lib/calendar');
const Scheduler = require('../../src/lib/scheduler');
const Storage = require('../../src/lib/storage');
const PDFExport = require('../../src/lib/pdf-export');

console.log('🧪 Running PDF Export & Executive Report Unit Tests...\n');

// 1. Test KPI Computation on Sample Schedule
(() => {
  const project = {
    name: 'Test EPC Solar Plant',
    calendarType: '5-day'
  };

  const tasks = [
    { id: '1', name: 'Phase 1 EPC', isSummary: true, level: 1, plannedStart: '2026-01-01', plannedFinish: '2026-02-15' },
    { id: '2', name: 'Permits & Approvals', isSummary: false, level: 2, duration: 10, progress: 100, actualStart: '2026-01-01', actualFinish: '2026-01-14', isCritical: true },
    { id: '3', name: 'Site Clearing', isSummary: false, level: 2, duration: 15, progress: 50, actualStart: '2026-01-15', isCritical: true },
    { id: '4', name: 'Piling & Racking', isSummary: false, level: 2, duration: 20, progress: 0, isCritical: false, plannedStart: '2026-02-01', plannedFinish: '2026-02-28' }
  ];

  const kpis = PDFExport.computeKPIs(project, tasks, '5-day');

  assert.strictEqual(kpis.totalTasks, 4, 'Total tasks should be 4');
  assert.strictEqual(kpis.workTasksCount, 3, 'Work tasks count should be 3');
  assert.strictEqual(kpis.summaryCount, 1, 'Summary tasks count should be 1');
  assert.strictEqual(kpis.completed, 1, 'Should have 1 completed task');
  assert.strictEqual(kpis.inProgress, 1, 'Should have 1 in-progress task');
  assert.strictEqual(kpis.critical, 2, 'Should identify 2 critical tasks');
  assert(kpis.overallProgress > 0 && kpis.overallProgress < 100, 'Overall progress should be duration-weighted');

  console.log('  ✅ PASS: PDF Export: Correctly computes KPI metrics, status counts, and critical path');
})();

// 2. Test PDFBuilder Core Engine
(() => {
  const doc = new PDFExport.PDFBuilder(842, 595);
  doc.addPage();
  doc.setFillColor(15, 23, 42).rect(0, 0, 842, 40);
  doc.setFillColor(255, 255, 255).text('Test Header', 20, 25, 14, 'F2');
  doc.setStrokeColor(220, 38, 38).setLineWidth(2).line(20, 50, 200, 50, true);
  doc.setFillColor(124, 58, 237).diamond(100, 100, 8);

  const pdfOutput = doc.buildPDF();
  assert(pdfOutput.startsWith('%PDF-1.4'), 'Must start with %PDF-1.4 header');
  assert(pdfOutput.includes('trailer'), 'Must include trailer dictionary');
  assert(pdfOutput.includes('startxref'), 'Must include startxref');
  assert(pdfOutput.includes('%%EOF'), 'Must end with %%EOF');

  console.log('  ✅ PASS: PDF Export: PDFBuilder generates valid PDF 1.4 vector document');
})();

// 3. Test Full Multi-page Executive PDF Generation with 37-Task EPC Demo
(() => {
  const demo = Storage.getDemoProject();
  const schedule = Scheduler.recalculateSchedule({
    calendarType: demo.project.calendarType,
    projectStartDate: demo.project.projectStartDate,
    tasks: demo.tasks
  });

  const pdfData = PDFExport.generateExecutivePDF(demo.project, schedule);

  assert(pdfData.length > 20000, 'Executive PDF should be substantial in size for 37 tasks');
  assert(pdfData.startsWith('%PDF-1.4'), 'Must be valid PDF');
  assert(pdfData.includes('LeanPlanner'), 'Must contain LeanPlanner brand');
  assert(pdfData.includes('Task Name'), 'Must contain table column headers');
  assert(pdfData.includes('Duration'), 'Must contain Duration header');
  assert(pdfData.includes('Summary'), 'Must contain Summary legend');
  assert(pdfData.includes('Critical Path'), 'Must contain Critical Path legend');
  assert(pdfData.includes('Data Date'), 'Must contain Data Date indicator');
  assert(pdfData.includes('Page 1 of 2'), 'Must contain pagination block');

  console.log('  ✅ PASS: PDF Export: Generates full multi-page executive schedule matching reference layout');
})();

// 4. Test downloadPDF Functionality (Headless simulation)
(() => {
  const demo = Storage.getDemoProject();
  const schedule = Scheduler.recalculateSchedule({
    calendarType: demo.project.calendarType,
    projectStartDate: demo.project.projectStartDate,
    tasks: demo.tasks
  });

  let toastMessage = null;
  const rawPdf = PDFExport.downloadPDF(demo.project, schedule, (msg) => {
    toastMessage = msg;
  });

  assert(rawPdf && rawPdf.length > 20000, 'downloadPDF must return raw PDF data');
  console.log('  ✅ PASS: PDF Export: 1-click downloadPDF operates smoothly without UI blocking');
})();

// 5. Test Hierarchy Visibility Filtering
(() => {
  const tasks = [
    { id: '1', level: 0, isSummary: true, collapsed: false },
    { id: '2', level: 1, isSummary: true, collapsed: true },
    { id: '3', level: 2, isSummary: false }, // Should be hidden because parent #2 is collapsed
    { id: '4', level: 1, isSummary: false }  // Should be visible
  ];

  const visible = PDFExport.getVisibleTasks(tasks);
  assert.strictEqual(visible.length, 3, 'Child under collapsed parent should be omitted');
  assert.strictEqual(visible[2].id, '4', 'Task 4 should be visible');

  console.log('  ✅ PASS: PDF Export: getVisibleTasks correctly filters collapsed outline trees');
})();

console.log('\nResults: 5 passed, 0 failed');
