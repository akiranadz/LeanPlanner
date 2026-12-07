/**
 * LeanPlanner - Storage & File Portability Manager
 * Supports LocalStorage auto-save, JSON import/export, and CSV Excel generation.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StorageManager = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STORAGE_KEY = 'leanplanner_active_project_v1';

  // Compact schema: [id, name, type, lvl, dur, pStart, pFinish, aStart, aFinish, pred, pct]
  const DEMO_TASKS_DATA = [
    ['T0', 'Commercial Building & Facility Construction', 'summary', 0, 608, '2026-10-27', '2029-02-22', null, null, '', 0],
    ['T1', 'Project Governance & Key Milestones', 'summary', 1, 608, '2026-10-27', '2029-02-22', null, null, '', 0],
    ['T2', 'Site Possession & Pre-Construction Survey', 'task', 2, 59, '2026-10-27', '2027-01-15', '2026-10-27', '2027-01-15', '', 100],
    ['T3', 'Building Permits & Regulatory Approvals', 'milestone', 2, 0, '2027-01-15', '2027-01-15', '2027-01-15', '2027-01-15', '3', 100],
    ['T4', 'General Contractor Contract Execution', 'task', 2, 50, '2027-01-16', '2027-03-26', '2027-01-16', '2027-03-26', '4', 100],
    ['T5', 'Official Groundbreaking & Site Handover', 'milestone', 2, 0, '2027-07-10', '2027-07-10', '2027-01-16', null, '', 30],
    ['T6', 'Substructure & Piling Sign-Off', 'milestone', 2, 0, '2027-03-26', '2027-03-26', null, null, '', 0],
    ['T7', 'Structural Steel Frame Topping Out', 'milestone', 2, 0, '2027-07-10', '2027-07-10', null, null, '', 0],
    ['T8', 'Building Envelope Watertight Certificate', 'milestone', 2, 0, '2028-06-20', '2028-06-20', null, null, '', 0],
    ['T9', 'HVAC & Permanent Power Energization', 'milestone', 2, 0, '2028-07-26', '2028-07-26', null, null, '', 0],
    ['T10', 'Fire Department & Life Safety Inspection', 'milestone', 2, 0, '2028-11-18', '2028-11-18', null, null, '', 0],
    ['T11', 'Final Certificate of Occupancy & Client Handover', 'milestone', 2, 0, '2029-02-22', '2029-02-22', null, null, '', 0],
    ['T12', 'Site Civil Engineering & Utilities', 'summary', 1, 75, '2026-10-30', '2027-02-11', null, null, '', 0],
    ['T13', 'Site Clearing, Demolition & Grubbing', 'task', 2, 75, '2026-10-30', '2027-02-11', '2026-10-30', '2027-02-11', '', 100],
    ['T14', 'Bulk Earthworks, Mass Excavation & Grading', 'task', 2, 75, '2026-10-30', '2027-02-11', '2026-10-30', '2027-02-11', '', 100],
    ['T15', 'Stormwater Management & Detention Basins', 'task', 2, 75, '2026-10-30', '2027-02-11', '2026-10-30', null, '', 80],
    ['T16', 'Temporary Power & Water Infrastructure', 'task', 2, 75, '2026-10-30', '2027-02-11', '2026-10-30', null, '', 70],
    ['T17', 'Deep Shoring & Retaining Wall Installation', 'task', 2, 75, '2026-10-30', '2027-02-11', '2026-10-30', null, '', 60],
    ['T18', 'Access Roads & Heavy Crane Logistics Pad', 'task', 2, 50, '2026-10-30', '2027-01-07', '2026-10-30', '2027-01-07', '', 100],
    ['T19', 'Substructure & Structural Foundations', 'summary', 1, 180, '2026-11-02', '2027-07-10', null, null, '', 0],
    ['T20', 'Geotechnical Soil Verification & Load Testing', 'task', 2, 12, '2027-01-16', '2027-02-02', '2027-01-16', '2027-02-02', '', 100],
    ['T21', 'Piling Rig Mobilization & Test Piles', 'task', 2, 13, '2026-11-02', '2026-11-18', '2026-11-02', '2026-11-18', '', 100],
    ['T22', 'Driven Pre-Cast Concrete Piles (450 Units)', 'task', 2, 50, '2027-01-16', '2027-03-26', '2027-01-16', '2027-03-26', '', 100],
    ['T23', 'Pile Cap Excavation & Grade Beam Rebar', 'task', 2, 50, '2027-01-16', '2027-03-26', '2027-01-16', '2027-03-26', '', 100],
    ['T24', 'Sub-slab Waterproofing & Vapor Barrier', 'task', 2, 50, '2027-01-16', '2027-03-26', '2027-01-16', '2027-03-26', '', 100],
    ['T25', 'Basement Mat Slab Reinforcement & Pour', 'task', 2, 125, '2027-01-16', '2027-07-09', '2027-01-16', null, '', 40],
    ['T26', 'Structural Concrete Core Walls (Level B1-L1)', 'task', 2, 50, '2027-01-16', '2027-03-26', '2027-01-16', '2027-03-26', '', 100],
    ['T27', 'Underground Plumbing & Drainage Sleeves', 'task', 2, 50, '2027-01-16', '2027-03-26', '2027-01-16', '2027-03-26', '', 100],
    ['T28', 'Ground Floor Suspended Slab Formwork', 'task', 2, 50, '2027-01-16', '2027-03-26', '2027-01-16', '2027-03-26', '', 100],
    ['T29', 'Ground Floor Concrete Pour & Curing', 'task', 2, 50, '2027-01-16', '2027-03-26', '2027-01-16', '2027-03-26', '', 100],
    ['T30', 'Perimeter Foundation Backfill & Compaction', 'task', 2, 50, '2027-01-16', '2027-03-26', '2027-01-16', null, '', 90],
    ['T31', 'Foundation Quality Assurance & Structural Sign-Off', 'task', 2, 125, '2027-01-16', '2027-07-09', '2027-01-16', null, '', 50],
    ['T32', 'Substructure Completion Gate', 'milestone', 2, 0, '2027-07-10', '2027-07-10', null, null, '32', 0],
    ['T33', 'Superstructure, MEP & Interior Fit-Out', 'summary', 1, 143, '2026-11-18', '2027-06-04', null, null, '', 0],
    ['T34', 'Mechanical, Electrical & Plumbing (MEP)', 'summary', 2, 37, '2027-03-27', '2027-05-18', null, null, '', 0],
    ['T35', 'HVAC Ductwork & Chilled Water Piping Installation', 'task', 3, 37, '2027-03-27', '2027-05-18', '2027-03-27', null, '', 20],
    ['T36', 'Structural Steel Framing & Decking Installation', 'task', 2, 143, '2026-11-18', '2027-06-04', '2026-11-18', null, '', 60]
  ];

  function getDemoProject() {
    return {
      schemaVersion: '1.0.0',
      project: {
        id: 'proj-commercial-construction-001',
        name: 'Commercial Building & Facility Construction',
        description: 'Multi-tiered commercial building construction schedule demonstrating Master and Child hierarchy, MEP sub-summaries, critical path analysis, and dual-bar variance tracking.',
        calendarType: '5-day',
        projectStartDate: '2026-10-27',
        version: '1.2.0',
        createdAt: '2026-09-25T08:00:00Z',
        updatedAt: new Date().toISOString()
      },
      tasks: DEMO_TASKS_DATA.map(([id, name, type, lvl, dur, pStart, pFinish, aStart, aFinish, pred, pct]) => ({
        id,
        name,
        type,
        isSummary: type === 'summary',
        level: lvl,
        plannedDuration: dur,
        plannedStart: pStart,
        plannedFinish: pFinish,
        actualStart: aStart,
        actualFinish: aFinish,
        predecessors: pred,
        percentComplete: pct
      }))
    };
  }

  function saveToLocalStorage(projectData) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(projectData));
        return true;
      }
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }
    return false;
  }

  function loadFromLocalStorage() {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      }
    } catch (e) {
      console.warn('LocalStorage load failed:', e);
    }
    return null;
  }

  function sanitizeFilename(name, fallback = 'project') {
    const cleaned = String(name || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return cleaned || fallback;
  }

  function serializeProjectJSON(projectData) {
    return JSON.stringify(projectData, null, 2);
  }

  function csvEscape(value) {
    if (value === null || value === undefined) return '';
    const str = String(value);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function buildCSVContent(evaluatedTasks) {
    const headers = [
      'WBS_ID', 'Row', 'WBS_Code', 'Task_Name', 'Type', 'Duration_Days', 'Predecessors',
      'Planned_Start', 'Planned_Finish', 'Actual_Start', 'Actual_Finish',
      'Percent_Complete', 'Forecast_Finish', 'Variance_Days', 'Total_Float',
      'Is_Critical', 'Status'
    ];

    const list = Array.isArray(evaluatedTasks) ? evaluatedTasks : [];
    const rows = list.map(t => [
      csvEscape(t.id || ''),
      t.rowNumber || '',
      csvEscape(t.wbs || ''),
      csvEscape(t.name || ''),
      csvEscape(t.type || 'task'),
      t.plannedDuration || 0,
      csvEscape(t.predecessors || ''),
      t.plannedStart || '',
      t.plannedFinish || '',
      t.actualStart || '',
      t.actualFinish || '',
      `${t.percentComplete || 0}%`,
      t.forecastFinish || '',
      t.varianceDays || 0,
      t.totalFloat || 0,
      t.isCritical ? 'YES' : 'NO',
      csvEscape(t.status || 'not_started')
    ]);

    return '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
  }

  function triggerBlobDownload(content, mimeType, filename) {
    if (typeof window === 'undefined' || typeof document === 'undefined' || typeof Blob === 'undefined') {
      return;
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function exportToJSON(projectData, filename) {
    const jsonStr = serializeProjectJSON(projectData);
    const baseName = sanitizeFilename(projectData && projectData.project && projectData.project.name, 'project');
    triggerBlobDownload(jsonStr, 'application/json;charset=utf-8', filename || `${baseName}.plan.json`);
    return jsonStr;
  }

  function exportToCSV(projectData, evaluatedTasks, filename) {
    const csvContent = buildCSVContent(evaluatedTasks);
    const baseName = sanitizeFilename(projectData && projectData.project && projectData.project.name, 'project');
    triggerBlobDownload(csvContent, 'text/csv;charset=utf-8', filename || `${baseName}_schedule.csv`);
    return csvContent;
  }

  function parseUploadedJSON(file, callback) {
    const reader = new FileReader();
    reader.onload = function (e) {
      try {
        const parsed = JSON.parse(e.target.result);
        if (!parsed.project || !Array.isArray(parsed.tasks)) {
          throw new Error('Invalid project file: missing project header or tasks array');
        }
        callback(null, parsed);
      } catch (err) {
        callback(err, null);
      }
    };
    reader.readAsText(file);
  }

  return {
    getDemoProject,
    saveToLocalStorage,
    loadFromLocalStorage,
    sanitizeFilename,
    serializeProjectJSON,
    buildCSVContent,
    exportToJSON,
    exportToCSV,
    parseUploadedJSON
  };
});
