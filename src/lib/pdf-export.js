/**
 * LeanPlanner - Executive Contract Schedule PDF Engine & Instant Downloader
 * Matches Oracle Primavera P6 and MS Project Executive PDF layouts (reference format):
 * - Side-by-side WBS Table & Gantt Chart on EVERY page in Landscape A4
 * - Left Table: ID, Task Name (hierarchical indent), Duration, Start, Finish
 * - Right Gantt: 2-Tier Header (Quarters/Years & Months), Month Gridlines, Data Date (DD) Red Line
 * - Exact Graphic Bars: Summary Brackets [====] with downward hooks, Work Task Bars, Milestones ◆ with dates
 * - P6/MSP Style Title Block & Legend Footer (Summary, Work Task, Critical Path, Milestone, Data Date, Page X of Y)
 * - 100% Offline pure vanilla JavaScript vector PDF 1.4 generator with zero external dependencies.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const CalendarEngine = require('./calendar');
    module.exports = factory(CalendarEngine);
  } else {
    root.PDFExportManager = factory(root.CalendarEngine);
  }
})(typeof self !== 'undefined' ? self : this, function (Calendar) {
  'use strict';

  /**
   * Helper: Format compact date like Reference: "Thu 19/3/26" or "19/3/26"
   */
  function formatRefDate(dateStr, includeDayName = true) {
    if (!dateStr || typeof dateStr !== 'string') return '-';
    try {
      const parts = dateStr.split('-');
      if (parts.length !== 3) return dateStr;
      const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const dayName = dayNames[d.getDay()];
      const day = d.getDate();
      const month = d.getMonth() + 1;
      const year = String(d.getFullYear()).slice(-2);
      return includeDayName ? `${dayName} ${day}/${month}/${year}` : `${day}/${month}/${year}`;
    } catch (e) {
      return dateStr;
    }
  }

  /**
   * Helper: Filter visible tasks respecting collapsed summary states
   */
  function getVisibleTasks(tasks) {
    if (typeof SchedulerEngine !== 'undefined' && SchedulerEngine.getVisibleTasks) {
      return SchedulerEngine.getVisibleTasks(tasks);
    }
    if (!Array.isArray(tasks)) return [];
    const visible = [];
    let hideBelowLevel = -1;
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      const lvl = t.level || 0;
      if (hideBelowLevel !== -1) {
        if (lvl > hideBelowLevel) continue;
        hideBelowLevel = -1;
      }
      visible.push(t);
      if (t.isSummary && t.collapsed) hideBelowLevel = lvl;
    }
    return visible;
  }

  /**
   * Helper: Determine Task Execution Status
   */
  function determineTaskStatus(task) {
    const progress = Number(task.progress !== undefined ? task.progress : task.percentComplete) || 0;
    const hasActualStart = !!task.actualStart;
    const hasActualFinish = !!task.actualFinish;
    const plannedFinish = task.plannedFinish;
    const actualFinish = task.actualFinish;

    if (progress >= 100 || hasActualFinish) {
      if (hasActualFinish && plannedFinish && actualFinish > plannedFinish) {
        return 'delayed';
      }
      return 'completed';
    }

    if (hasActualStart) {
      const todayStr = new Date().toISOString().slice(0, 10);
      if (plannedFinish && todayStr > plannedFinish) {
        return 'delayed';
      }
      return 'in-progress';
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    if (task.plannedStart && todayStr > task.plannedStart) {
      return 'delayed';
    }
    return 'not-started';
  }

  /**
   * Analytics and KPI calculator
   */
  function computeKPIs(project, tasks, calendarType = '5-day') {
    const taskList = Array.isArray(tasks) ? tasks : [];
    const workTasks = taskList.filter(t => !t.isSummary);
    const summaryTasks = taskList.filter(t => !!t.isSummary);

    let completed = 0;
    let inProgress = 0;
    let delayed = 0;
    let notStarted = 0;
    let critical = 0;
    let totalWeightedProgress = 0;
    let totalDurationWeight = 0;

    let earliestStart = null;
    let latestPlannedFinish = null;
    let latestProjectedFinish = null;

    taskList.forEach(task => {
      const pStart = task.plannedStart;
      const pFinish = task.plannedFinish;
      const projFinish = task.forecastFinish || task.actualFinish || task.plannedFinish;

      if (pStart && typeof pStart === 'string' && (!earliestStart || pStart < earliestStart)) earliestStart = pStart;
      if (pFinish && typeof pFinish === 'string' && (!latestPlannedFinish || pFinish > latestPlannedFinish)) latestPlannedFinish = pFinish;
      if (projFinish && typeof projFinish === 'string' && (!latestProjectedFinish || projFinish > latestProjectedFinish)) latestProjectedFinish = projFinish;

      if (task.isCritical) critical++;
    });

    workTasks.forEach(task => {
      const status = determineTaskStatus(task);
      if (status === 'completed') completed++;
      else if (status === 'in-progress') inProgress++;
      else if (status === 'delayed') delayed++;
      else notStarted++;

      const dur = Math.max(1, Number(task.duration !== undefined ? task.duration : task.plannedDuration) || 1);
      const prog = Math.min(100, Math.max(0, Number(task.progress !== undefined ? task.progress : task.percentComplete) || 0));
      totalDurationWeight += dur;
      totalWeightedProgress += (prog * dur);
    });

    const overallProgress = totalDurationWeight > 0
      ? Math.round(totalWeightedProgress / totalDurationWeight)
      : (workTasks.length > 0 ? Math.round(workTasks.reduce((acc, t) => acc + (Number(t.progress || t.percentComplete) || 0), 0) / workTasks.length) : 0);

    let varianceDays = 0;
    if (Calendar && latestPlannedFinish && latestProjectedFinish) {
      varianceDays = Calendar.diffCalendarDays(latestPlannedFinish, latestProjectedFinish);
    }

    return {
      totalTasks: taskList.length,
      workTasksCount: workTasks.length,
      summaryCount: summaryTasks.length,
      completed,
      inProgress,
      delayed,
      notStarted,
      critical,
      overallProgress,
      earliestStart: earliestStart || '-',
      plannedFinish: latestPlannedFinish || '-',
      projectedFinish: latestProjectedFinish || '-',
      varianceDays,
      calendarType: calendarType || '5-day'
    };
  }

  /**
   * Pure Vanilla Vector PDF 1.4 Builder
   */
  class PDFBuilder {
    constructor(pageWidth = 841.89, pageHeight = 595.28) {
      this.width = pageWidth;
      this.height = pageHeight;
      this.pages = [];
      this.currentPage = null;
    }

    addPage() {
      this.currentPage = [];
      this.pages.push(this.currentPage);
      return this;
    }

    ptY(y) {
      return this.height - y;
    }

    setFillColor(r, g, b) {
      this.currentPage.push((r / 255).toFixed(3) + ' ' + (g / 255).toFixed(3) + ' ' + (b / 255).toFixed(3) + ' rg');
      return this;
    }

    setStrokeColor(r, g, b) {
      this.currentPage.push((r / 255).toFixed(3) + ' ' + (g / 255).toFixed(3) + ' ' + (b / 255).toFixed(3) + ' RG');
      return this;
    }

    setLineWidth(w) {
      this.currentPage.push(w.toFixed(2) + ' w');
      return this;
    }

    rect(x, y, w, h, fill = true, stroke = false) {
      const pdfY = this.ptY(y + h);
      this.currentPage.push(x.toFixed(2) + ' ' + pdfY.toFixed(2) + ' ' + w.toFixed(2) + ' ' + h.toFixed(2) + ' re ' + (fill && stroke ? 'B' : (fill ? 'f' : 's')));
      return this;
    }

    line(x1, y1, x2, y2, dashed = false) {
      if (dashed) this.currentPage.push('[3 2] 0 d');
      this.currentPage.push(x1.toFixed(2) + ' ' + this.ptY(y1).toFixed(2) + ' m ' + x2.toFixed(2) + ' ' + this.ptY(y2).toFixed(2) + ' l S');
      if (dashed) this.currentPage.push('[] 0 d');
      return this;
    }

    diamond(cx, cy, r) {
      const pdfY = this.ptY(cy);
      this.currentPage.push(cx.toFixed(2) + ' ' + (pdfY + r).toFixed(2) + ' m ' + (cx + r).toFixed(2) + ' ' + pdfY.toFixed(2) + ' l ' + cx.toFixed(2) + ' ' + (pdfY - r).toFixed(2) + ' l ' + (cx - r).toFixed(2) + ' ' + pdfY.toFixed(2) + ' l h f');
      return this;
    }

    text(str, x, y, size = 9, font = 'F1', align = 'left') {
      if (!str && str !== 0) return this;
      const safeStr = String(str)
        .replace(/[–—]/g, '-')
        .replace(/[“”]/g, '"')
        .replace(/[‘’]/g, "'")
        .replace(/•/g, '*')
        .replace(/[^\x20-\x7E]/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');
      const pdfY = this.ptY(y);
      let approxWidth = safeStr.length * (size * 0.52);
      let targetX = x;
      if (align === 'center') targetX = x - approxWidth / 2;
      else if (align === 'right') targetX = x - approxWidth;

      this.currentPage.push('BT /' + font + ' ' + size.toFixed(1) + ' Tf ' + targetX.toFixed(2) + ' ' + pdfY.toFixed(2) + ' Td (' + safeStr + ') Tj ET');
      return this;
    }

    buildPDF() {
      const pdfParts = [];
      const offsets = [];
      let byteCount = 0;

      function addObjStr(str) {
        offsets.push(byteCount);
        byteCount += str.length;
        pdfParts.push(str);
      }

      byteCount += '%PDF-1.4\n'.length;
      pdfParts.push('%PDF-1.4\n');

      const totalPages = this.pages.length;
      const pageObjStart = 5;
      const streamObjStart = pageObjStart + totalPages;

      addObjStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

      let kids = [];
      for (let i = 0; i < totalPages; i++) {
        kids.push((pageObjStart + i) + ' 0 R');
      }
      addObjStr('2 0 obj\n<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + totalPages + ' >>\nendobj\n');

      addObjStr('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
      addObjStr('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

      for (let i = 0; i < totalPages; i++) {
        const pageNum = pageObjStart + i;
        const streamNum = streamObjStart + i;
        addObjStr(pageNum + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + this.width + ' ' + this.height + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + streamNum + ' 0 R >>\nendobj\n');
      }

      for (let i = 0; i < totalPages; i++) {
        const streamNum = streamObjStart + i;
        const content = this.pages[i].join('\n') + '\n';
        addObjStr(streamNum + ' 0 obj\n<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream\nendobj\n');
      }

      const startXref = byteCount;
      const totalObjs = 1 + offsets.length;
      let xrefStr = 'xref\n0 ' + totalObjs + '\n0000000000 65535 f \n';
      for (let i = 0; i < offsets.length; i++) {
        xrefStr += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
      }
      xrefStr += 'trailer\n<< /Size ' + totalObjs + ' /Root 1 0 R >>\nstartxref\n' + startXref + '\n%%EOF\n';
      pdfParts.push(xrefStr);

      return pdfParts.join('');
    }
  }

  /**
   * Generate Executive Schedule PDF Matching Reference P6 / MSP Layout
   */
  function generateExecutivePDF(project, evaluatedSchedule) {
    const doc = new PDFBuilder(841.89, 595.28); // A4 Landscape
    const tasks = evaluatedSchedule?.tasks || [];
    const calendarType = project?.calendarType || '5-day';

    // Calculate project start and finish boundaries
    let pStart = null;
    let pFinish = null;
    tasks.forEach(t => {
      if (t.plannedStart && (!pStart || t.plannedStart < pStart)) pStart = t.plannedStart;
      const end = t.forecastFinish || t.actualFinish || t.plannedFinish;
      if (end && (!pFinish || end > pFinish)) pFinish = end;
    });
    pStart = pStart || '2026-01-01';
    pFinish = pFinish || '2029-12-31';

    // Data Date resolution
    const ddDateStr = project?.dataDate || evaluatedSchedule?.dataDate || project?.projectStartDate || pStart;

    // Timeline scale: Snap calStart to 1st of month, calFinish to last day of finish month
    const pStartDate = (Calendar && pStart) ? Calendar.parseDate(pStart) : new Date(2026, 9, 1);
    const calStartDate = new Date(pStartDate.getFullYear(), pStartDate.getMonth(), 1);
    const calStart = Calendar ? Calendar.formatDate(calStartDate) : '2026-10-01';

    const pFinishDate = (Calendar && pFinish) ? Calendar.parseDate(pFinish) : new Date(2029, 1, 28);
    const calFinishDate = new Date(pFinishDate.getFullYear(), pFinishDate.getMonth() + 1, 0);
    const calFinish = Calendar ? Calendar.formatDate(calFinishDate) : '2029-02-28';

    const totalTimelineDays = Math.max(30, Calendar ? Calendar.diffCalendarDays(calStart, calFinish) : 365);

    // Layout geometry: 810 pt x 567 pt inside A4 Landscape
    const leftX = 16;
    const topY = 14;
    const totalW = 810;
    const totalH = 567;

    // Executive proportions
    const headerH = 34;      // Expanded from 24 pt for 3-compartment executive presence
    const colHeaderH = 24;   // 12 pt Quarters + 12 pt Months
    const footerH = 36;      // Framed legend + 4-column approval title block
    const rowsPerPage = 28;  // High-density professional contract schedule
    const totalPages = Math.max(1, Math.ceil(tasks.length / rowsPerPage));

    const rowAreaTop = topY + headerH + colHeaderH;
    const rowAreaH = totalH - headerH - colHeaderH - footerH; // 473 pt
    const rowH = rowAreaH / rowsPerPage; // ~16.89 pt per row

    // Table vs Gantt width split: Table 360 pt, Gantt 450 pt
    const tableW = 360;
    const ganttX = leftX + tableW;
    const ganttW = totalW - tableW;
    const dayW = ganttW / totalTimelineDays;

    // Table Column Widths: WBS: 34, Name: 182, Duration: 40, Start: 52, Finish: 52 = 360 pt
    const colW = { id: 34, name: 182, dur: 40, start: 52, finish: 52 };
    const colX = {
      id: leftX,
      name: leftX + colW.id,
      dur: leftX + colW.id + colW.name,
      start: leftX + colW.id + colW.name + colW.dur,
      finish: leftX + colW.id + colW.name + colW.dur + colW.start
    };

    // Generate each page
    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
      doc.addPage();
      const pageNum = pageIdx + 1;

      // 1. Outer Page Border Frame (0.75 pt pure black matching P6 GRSF reference)
      doc.setStrokeColor(0, 0, 0).setLineWidth(0.75).rect(leftX, topY, totalW, totalH, false, true);

      // 2. Top Header Block (3-Compartment Executive Partitioning)
      doc.setFillColor(255, 255, 255).rect(leftX, topY, totalW, headerH);
      doc.setStrokeColor(0, 0, 0).setLineWidth(0.75).line(leftX, topY + headerH, leftX + totalW, topY + headerH);

      // Header Compartment Dividers
      const comp1W = 110;
      const comp3W = 140;
      doc.setStrokeColor(203, 213, 225).setLineWidth(0.5);
      doc.line(leftX + comp1W, topY, leftX + comp1W, topY + headerH);
      doc.line(leftX + totalW - comp3W, topY, leftX + totalW - comp3W, topY + headerH);

      // Compartment 1: LeanPlanner Brand & Engine
      doc.setFillColor(0, 0, 0).text('LeanPlanner', leftX + 8, topY + 16, 11.5, 'F2');
      doc.setFillColor(100, 116, 139).text('Executive Schedule Engine', leftX + 8, topY + 26, 6.5, 'F1');

      // Compartment 2: Project Title & Baseline Metadata
      const centerBoxMid = leftX + comp1W + (totalW - comp1W - comp3W) / 2;
      const projTitle = project?.name || 'Commercial Building & Facility Construction';
      doc.setFillColor(0, 0, 0).text(projTitle, centerBoxMid, topY + 16, 11.0, 'F2', 'center');
      doc.setFillColor(71, 85, 105).text('Contract Master Schedule  |  Live Performance Baseline', centerBoxMid, topY + 26, 6.5, 'F1', 'center');

      // Compartment 3: Revision & Data Date
      doc.setFillColor(0, 0, 0).text('Rev: Rev.01', leftX + totalW - 8, topY + 16, 8.0, 'F2', 'right');
      const formattedDD = formatRefDate(ddDateStr, false);
      doc.setFillColor(71, 85, 105).text(`Data Date: ${formattedDD}`, leftX + totalW - 8, topY + 26, 6.5, 'F1', 'right');

      // 3. Table Column Headers & Gantt Timeline Header
      const colHeaderY = topY + headerH;
      doc.setFillColor(248, 250, 252).rect(leftX, colHeaderY, totalW, colHeaderH);
      doc.setStrokeColor(0, 0, 0).setLineWidth(0.75).line(leftX, colHeaderY + colHeaderH, leftX + totalW, colHeaderY + colHeaderH);

      // Primary Vertical Divider: Table vs Gantt
      doc.setStrokeColor(0, 0, 0).setLineWidth(0.75).line(ganttX, colHeaderY, ganttX, topY + totalH - footerH);

      // Table Column Header Labels
      doc.setFillColor(15, 23, 42);
      doc.text('WBS', colX.id + colW.id / 2, colHeaderY + 15, 7.5, 'F2', 'center');
      doc.text('Task Name', colX.name + 6, colHeaderY + 15, 7.5, 'F2', 'left');
      doc.text('Duration', colX.dur + colW.dur / 2, colHeaderY + 15, 7.5, 'F2', 'center');
      doc.text('Start', colX.start + colW.start / 2, colHeaderY + 15, 7.5, 'F2', 'center');
      doc.text('Finish', colX.finish + colW.finish / 2, colHeaderY + 15, 7.5, 'F2', 'center');

      // Table Internal Column Dividers
      doc.setStrokeColor(226, 232, 240).setLineWidth(0.5);
      doc.line(colX.name, colHeaderY, colX.name, topY + totalH - footerH);
      doc.line(colX.dur, colHeaderY, colX.dur, topY + totalH - footerH);
      doc.line(colX.start, colHeaderY, colX.start, topY + totalH - footerH);
      doc.line(colX.finish, colHeaderY, colX.finish, topY + totalH - footerH);

      // 4. Right Gantt 2-Tier Header (Quarters / Months) with Snapped Bounds & Zero Collision
      const tier1H = 12;
      doc.setStrokeColor(203, 213, 225).setLineWidth(0.5).line(ganttX, colHeaderY + tier1H, leftX + totalW, colHeaderY + tier1H);

      let curM = new Date(calStartDate.getFullYear(), calStartDate.getMonth(), 1);
      const endM = new Date(calFinishDate.getFullYear(), calFinishDate.getMonth(), 1);
      let curYear = -1;
      let curQtr = -1;
      let qtrStartX = ganttX;

      while (curM <= endM) {
        const dStr = Calendar ? Calendar.formatDate(curM) : '';
        const dayOffset = Calendar ? Calendar.diffCalendarDays(calStart, dStr) : 0;
        const mX = ganttX + dayOffset * dayW;

        const nextM = new Date(curM.getFullYear(), curM.getMonth() + 1, 1);
        const nextDStr = Calendar ? Calendar.formatDate(nextM) : '';
        const nextOffset = Calendar ? Calendar.diffCalendarDays(calStart, nextDStr) : 0;
        const nextMX = Math.min(leftX + totalW, ganttX + nextOffset * dayW);

        // Draw vertical month gridline down entire row area
        if (mX >= ganttX && mX <= leftX + totalW) {
          doc.setStrokeColor(226, 232, 240).setLineWidth(0.5).line(mX, colHeaderY + tier1H, mX, topY + totalH - footerH);
          const mLabel = curM.toLocaleDateString('en-GB', { month: 'short' });
          const cellMidX = (mX + nextMX) / 2;
          if (cellMidX < leftX + totalW - 4 && nextMX - mX > 8) {
            doc.setFillColor(71, 85, 105).text(mLabel, cellMidX, colHeaderY + tier1H + 8.5, 6.0, 'F1', 'center');
          }
        }

        // Quarter boundary checking
        const q = Math.floor(curM.getMonth() / 3) + 1;
        const y = curM.getFullYear();
        if (q !== curQtr || y !== curYear) {
          if (curQtr !== -1 && mX > qtrStartX) {
            doc.setFillColor(15, 23, 42).text(`Qtr ${curQtr}, ${curYear}`, (qtrStartX + mX) / 2, colHeaderY + 8.5, 6.5, 'F2', 'center');
            doc.setStrokeColor(203, 213, 225).setLineWidth(0.5).line(qtrStartX, colHeaderY, qtrStartX, colHeaderY + tier1H);
          }
          curQtr = q;
          curYear = y;
          qtrStartX = Math.max(ganttX, mX);
        }

        curM = nextM;
      }

      if (curQtr !== -1 && leftX + totalW > qtrStartX) {
        doc.setFillColor(15, 23, 42).text(`Qtr ${curQtr}, ${curYear}`, (qtrStartX + leftX + totalW) / 2, colHeaderY + 8.5, 6.5, 'F2', 'center');
      }

      // 5. Draw Tasks & Gantt Bars
      const startIdx = pageIdx * rowsPerPage;
      const endIdx = Math.min(tasks.length, startIdx + rowsPerPage);

      for (let i = startIdx; i < endIdx; i++) {
        const t = tasks[i];
        const rY = rowAreaTop + (i - startIdx) * rowH;
        const isSummary = !!t.isSummary;
        const level = t.level || 0;
        const dur = Math.max(0, Number(t.duration !== undefined ? t.duration : t.plannedDuration) || 0);

        // Horizontal Row Border
        doc.setStrokeColor(226, 232, 240).setLineWidth(0.5).line(leftX, rY + rowH, leftX + totalW, rY + rowH);

        // WBS Hierarchy Background Fills (Matching Reference 2 MyBest Contract Schedule)
        if (level === 0 && isSummary) {
          // Level 0 Master Project: Solid Black banner across table
          doc.setFillColor(0, 0, 0).rect(leftX, rY, tableW, rowH);
        } else if (level === 1 && isSummary) {
          // Level 1 Section Summary: Solid light gray banner
          doc.setFillColor(226, 232, 240).rect(leftX, rY, tableW, rowH);
        } else if (level === 2 && isSummary) {
          // Level 2 Sub-summary: Soft slate-blue tint
          doc.setFillColor(241, 245, 249).rect(leftX, rY, tableW, rowH);
        }
        // Work tasks: Clean pure white (Zebra striping removed)

        // Typography per hierarchy level
        let textColor = [30, 41, 59];
        let font = isSummary ? 'F2' : 'F1';
        let fontSize = 7.0;

        if (level === 0 && isSummary) {
          textColor = [255, 255, 255];
          fontSize = 7.5;
        } else if (level === 1 && isSummary) {
          textColor = [15, 23, 42];
          fontSize = 7.5;
        } else if (isSummary) {
          textColor = [15, 23, 42];
          fontSize = 7.0;
        } else {
          textColor = [51, 65, 85];
          fontSize = 7.0;
        }

        const textY = rY + rowH * 0.68;

        // ID
        doc.setFillColor(textColor[0], textColor[1], textColor[2])
           .text(t.wbs || (i + 1), colX.id + colW.id / 2, textY, fontSize, font, 'center');

        // Task Name with Indentation & Dynamic Width Budget (Zero Premature Truncation)
        const indent = Math.min(30, level * 10);
        const availW = colW.name - 10 - indent;
        const maxChars = Math.floor(availW / 3.8); // 3.8 pt per character in Helvetica
        let tName = t.name || 'Untitled';
        if (tName.length > maxChars) {
          tName = tName.slice(0, maxChars - 3) + '...';
        }

        doc.setFillColor(textColor[0], textColor[1], textColor[2])
           .text(tName, colX.name + 6 + indent, textY, fontSize, font, 'left');

        // Duration
        const durStr = dur === 1 ? '1 day' : `${dur} days`;
        doc.setFillColor(textColor[0], textColor[1], textColor[2])
           .text(durStr, colX.dur + colW.dur / 2, textY, fontSize, font, 'center');

        // Start Date
        const sStr = formatRefDate(t.plannedStart, true);
        doc.setFillColor(textColor[0], textColor[1], textColor[2])
           .text(sStr, colX.start + colW.start / 2, textY, fontSize, font, 'center');

        // Finish Date
        const fStr = formatRefDate(t.plannedFinish, true);
        doc.setFillColor(textColor[0], textColor[1], textColor[2])
           .text(fStr, colX.finish + colW.finish / 2, textY, fontSize, font, 'center');

        // ----------------------------------------------------
        // GANTT BAR FOR THIS ROW
        // ----------------------------------------------------
        const tStart = t.plannedStart || calStart;
        const tFinish = t.plannedFinish || tStart;
        const startOff = Math.max(0, Calendar ? Calendar.diffCalendarDays(calStart, tStart) : 0);
        const durDays = Math.max(1, Calendar ? Calendar.diffCalendarDays(tStart, tFinish) : dur);

        const bX = ganttX + startOff * dayW;
        const bW = Math.max(2.5, durDays * dayW);

        if (isSummary) {
          // Refined Summary Bracket Bar [=========] with 1.5 pt downward end ticks
          const bH = 2.0;
          const bY = rY + (rowH - bH) / 2;
          doc.setFillColor(15, 23, 42).rect(bX, bY, bW, bH);
          doc.rect(bX, bY, 1.5, bH + 4.5);
          doc.rect(bX + bW - 1.5, bY, 1.5, bH + 4.5);
        } else if (dur === 0) {
          // Milestone Diamond ◆ with collision-proof date placement
          const dCy = rY + rowH / 2;
          doc.setFillColor(15, 23, 42).diamond(bX, dCy, 3.5);
          const mDateText = formatRefDate(tStart, false);
          const mDateW = mDateText.length * 3.8;
          // Avoid clipping past right border: flip text to left of diamond if near right margin
          if (bX + 5 + mDateW > leftX + totalW - 4) {
            doc.setFillColor(15, 23, 42).text(mDateText, bX - 5, dCy + 2.2, 6.0, 'F2', 'right');
          } else {
            doc.setFillColor(15, 23, 42).text(mDateText, bX + 5, dCy + 2.2, 6.0, 'F2', 'left');
          }
        } else {
          // Work Task Bar: Sky Blue (#60a5fa) or Red (#dc2626) for Critical Path
          const bH = 6.0;
          const bY = rY + (rowH - bH) / 2;
          const isCrit = !!t.isCritical;
          if (isCrit) {
            doc.setFillColor(220, 38, 38).rect(bX, bY, bW, bH);
          } else {
            doc.setFillColor(96, 165, 250).rect(bX, bY, bW, bH);
          }
        }
      }

      // 6. Draw Data Date (DD) Red Line down Gantt Chart with Sleek Top Marker
      if (Calendar && ddDateStr) {
        const ddOff = Calendar.diffCalendarDays(calStart, ddDateStr);
        const ddX = ganttX + ddOff * dayW;
        if (ddX >= ganttX && ddX <= leftX + totalW) {
          // Red dashed line down entire chart body from bottom of Quarter tier
          doc.setStrokeColor(220, 38, 38).setLineWidth(1.2).line(ddX, colHeaderY + tier1H, ddX, topY + totalH - footerH, true);
          // Downward red triangle marker at the top of the line (tier1H divider)
          doc.setFillColor(220, 38, 38);
          const triY = colHeaderY + tier1H;
          doc.currentPage.push(
            ddX.toFixed(2) + ' ' + doc.ptY(triY + 4.5).toFixed(2) + ' m ' +
            (ddX - 3.5).toFixed(2) + ' ' + doc.ptY(triY).toFixed(2) + ' l ' +
            (ddX + 3.5).toFixed(2) + ' ' + doc.ptY(triY).toFixed(2) + ' l h f'
          );
        }
      }

      // 7. Modernized Footer Block (Framed Legend + Page Count + 4-Column Engineering Title Block)
      const fY = topY + totalH - footerH;
      doc.setFillColor(255, 255, 255).rect(leftX, fY, totalW, footerH);
      doc.setStrokeColor(0, 0, 0).setLineWidth(0.75).line(leftX, fY, leftX + totalW, fY);

      // Left Box: Framed Legend
      const legW = 330;
      const legH = 26;
      doc.setStrokeColor(203, 213, 225).setLineWidth(0.5).rect(leftX + 8, fY + 5, legW, legH, false, true);

      // Legend Items
      doc.setFillColor(15, 23, 42).rect(leftX + 16, fY + 16, 12, 2);
      doc.rect(leftX + 16, fY + 16, 1.2, 4);
      doc.rect(leftX + 26.8, fY + 16, 1.2, 4);
      doc.setFillColor(71, 85, 105).text('Summary', leftX + 32, fY + 19, 6.0, 'F1');

      doc.setFillColor(96, 165, 250).rect(leftX + 78, fY + 15, 12, 4.5);
      doc.setFillColor(71, 85, 105).text('Work Task', leftX + 94, fY + 19, 6.0, 'F1');

      doc.setFillColor(220, 38, 38).rect(leftX + 144, fY + 15, 12, 4.5);
      doc.setFillColor(71, 85, 105).text('Critical Path', leftX + 160, fY + 19, 6.0, 'F1');

      doc.setFillColor(15, 23, 42).diamond(leftX + 216, fY + 17, 2.8);
      doc.setFillColor(71, 85, 105).text('Milestone', leftX + 224, fY + 19, 6.0, 'F1');

      doc.setStrokeColor(220, 38, 38).setLineWidth(1).line(leftX + 268, fY + 17, leftX + 282, fY + 17, true);
      doc.setFillColor(71, 85, 105).text('Data Date', leftX + 286, fY + 19, 6.0, 'F1');

      // Center: Pagination Indicator
      doc.setFillColor(15, 23, 42).text(`Page ${pageNum} of ${totalPages}`, leftX + totalW / 2 + 25, fY + 20, 8.5, 'F2', 'center');

      // Right Box: 4-Column Engineering Approval Table (P6 GRSF Style)
      const tbW = 232;
      const tbH = 26;
      const tbX = leftX + totalW - tbW - 8;
      const tbY = fY + 5;

      doc.setStrokeColor(203, 213, 225).setLineWidth(0.5).rect(tbX, tbY, tbW, tbH, false, true);

      // Header Row (Fill light slate)
      doc.setFillColor(241, 245, 249).rect(tbX, tbY, tbW, 11);
      doc.setStrokeColor(203, 213, 225).setLineWidth(0.5).line(tbX, tbY + 11, tbX + tbW, tbY + 11);

      // Column Dividers: 56, 56, 60, 60
      doc.line(tbX + 56, tbY, tbX + 56, tbY + tbH);
      doc.line(tbX + 112, tbY, tbX + 112, tbY + tbH);
      doc.line(tbX + 172, tbY, tbX + 172, tbY + tbH);

      // Table Headers
      doc.setFillColor(71, 85, 105);
      doc.text('Date', tbX + 28, tbY + 8, 5.5, 'F2', 'center');
      doc.text('Revision', tbX + 84, tbY + 8, 5.5, 'F2', 'center');
      doc.text('Checked', tbX + 142, tbY + 8, 5.5, 'F2', 'center');
      doc.text('Approved', tbX + 202, tbY + 8, 5.5, 'F2', 'center');

      // Table Values
      doc.setFillColor(15, 23, 42);
      doc.text(formattedDD, tbX + 28, tbY + 20, 6.0, 'F1', 'center');
      doc.text('Rev.01', tbX + 84, tbY + 20, 6.0, 'F1', 'center');
      doc.text('PM / ENG', tbX + 142, tbY + 20, 6.0, 'F1', 'center');
      doc.text('CLIENT / EPC', tbX + 202, tbY + 20, 6.0, 'F1', 'center');
    }

    return doc.buildPDF();
  }

  /**
   * Browser 1-Click Direct PDF Download Function
   */
  function downloadPDF(project, evaluatedSchedule, showToast = null) {
    if (!project || !evaluatedSchedule) {
      alert('Schedule data not loaded yet.');
      return;
    }

    const rawPdf = generateExecutivePDF(project, evaluatedSchedule);
    const projectName = (project.name || 'LeanPlanner_Schedule').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${projectName}_Executive_Schedule.pdf`;

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const blob = new Blob([rawPdf], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 60000);

      if (showToast) {
        showToast(`📄 Downloaded ${filename}`);
      }
    }

    return rawPdf;
  }

  /**
   * PDF Export Manager Class (Browser 1-Click Controller)
   */
  class PDFExportManager {
    constructor() {
      this.getProject = null;
      this.getSchedule = null;
      this.showToast = null;
    }

    init(options = {}) {
      this.getProject = options.getProject;
      this.getSchedule = options.getSchedule;
      this.showToast = options.showToast || console.log;

      this.setupEventListeners();
    }

    setupEventListeners() {
      const btnExport = document.getElementById('btn-export-pdf');
      if (btnExport) {
        btnExport.addEventListener('click', () => {
          this.executeDownload();
        });
      }
    }

    executeDownload() {
      if (!this.getProject || !this.getSchedule) return;

      const projectData = this.getProject();
      const scheduleData = this.getSchedule();

      if (!projectData || !scheduleData) {
        alert('Schedule data not loaded yet.');
        return;
      }

      downloadPDF(projectData.project, scheduleData, this.showToast);
    }
  }

  return {
    formatRefDate,
    determineTaskStatus,
    computeKPIs,
    getVisibleTasks,
    PDFBuilder,
    generateExecutivePDF,
    downloadPDF,
    PDFExportManager
  };
});
