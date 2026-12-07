/**
 * LeanPlanner - Interactive SVG Dual-Bar Gantt Chart Component
 * Crisp light theme engineered for high readability and executive presentation.
 * Features a sticky timeline header synced horizontally with the chart body,
 * true cursor-centered zooming, dynamic row density, viewport-clamped tooltips,
 * and safe SVG width scaling for multi-year schedules.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const Calendar = require('../lib/calendar');
    module.exports = factory(Calendar);
  } else {
    root.GanttComponent = factory(root.CalendarEngine);
  }
})(typeof self !== 'undefined' ? self : this, function (Calendar) {
  'use strict';

  const DEFAULT_ROW_HEIGHT = 44;
  const HEADER_HEIGHT = 52;
  const BOTTOM_SPACER = 24;
  const LABEL_RIGHT_PAD = 220;
  const VIRTUAL_THRESHOLD = 80;
  const VIRTUAL_OVERSCAN = 10;

  function computeVirtualWindow(totalRows, scrollTop, viewportHeight, rowHeight, overscan = VIRTUAL_OVERSCAN, threshold = VIRTUAL_THRESHOLD) {
    if (!totalRows || totalRows <= 0) {
      return { startIndex: 0, endIndex: 0, isVirtualized: false };
    }
    if (totalRows <= threshold || !viewportHeight || viewportHeight <= 0) {
      return { startIndex: 0, endIndex: totalRows, isVirtualized: false };
    }
    const safeRowHeight = Math.max(20, rowHeight || DEFAULT_ROW_HEIGHT);
    const firstVisible = Math.max(0, Math.floor(Math.max(0, scrollTop || 0) / safeRowHeight));
    const visibleCount = Math.ceil(viewportHeight / safeRowHeight);
    return {
      startIndex: Math.max(0, firstVisible - overscan),
      endIndex: Math.min(totalRows, firstVisible + visibleCount + overscan),
      isVirtualized: true
    };
  }
  const MAX_SVG_WIDTH = 28000;
  const MIN_DAY_WIDTH = 0.5;
  const MAX_DAY_WIDTH = 80;

  const DAY_WIDTH_PRESETS = {
    year: 3.5,
    quarter: 7,
    month: 12,
    week: 24,
    day: 48
  };

  function escapeHtml(text) {
    if (!text) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getVisibleTasks(tasks) {
    if (typeof SchedulerEngine !== 'undefined' && SchedulerEngine.getVisibleTasks) {
      return SchedulerEngine.getVisibleTasks(tasks);
    }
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

  class GanttChart {
    constructor(containerId, options) {
      this.container = (typeof containerId === 'string' && typeof document !== 'undefined')
        ? document.getElementById(containerId)
        : containerId;
      this.options = Object.assign({
        zoom: 'fit',
        rowHeight: DEFAULT_ROW_HEIGHT,
        highlightCritical: false,
        onTaskClick: null,
        onZoomChange: null
      }, options);

      this.tasks = [];
      this.visibleTasks = [];
      this.taskById = new Map();
      this.hoveredTaskId = null;
      this.calendarType = '5-day';
      this.startDate = null;
      this.endDate = null;
      this.rowHeight = this.options.rowHeight || DEFAULT_ROW_HEIGHT;
      this.dayWidth = DAY_WIDTH_PRESETS[this.options.zoom] || 12;
      this.totalDays = 0;
      this.cachedTotalWidth = 0;
      this.cachedBodyHeight = 0;
      this.windowGridLayer = null;
      this.windowContentLayer = null;
      this.virtualRange = { startIndex: 0, endIndex: 0, isVirtualized: false };
      this.virtualScrollRaf = null;

      this.initDOM();
    }

    initDOM() {
      if (!this.container || typeof document === 'undefined') return;
      this.container.innerHTML = `
        <div class="gantt-shell">
          <div class="gantt-wrapper">
            <div class="gantt-header-sticky">
              <svg class="gantt-header-svg"></svg>
            </div>
            <svg class="gantt-svg"></svg>
          </div>
          <div class="gantt-tooltip"></div>
        </div>
      `;
      this.headerSticky = this.container.querySelector('.gantt-header-sticky');
      this.headerSvg = this.container.querySelector('.gantt-header-svg');
      this.wrapper = this.container.querySelector('.gantt-wrapper');
      this.svg = this.container.querySelector('.gantt-svg');
      this.tooltip = this.container.querySelector('.gantt-tooltip');

      // Mouse Wheel Zoom: Ctrl + Wheel zooms in/out centered at cursor
      this.container.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.25 : 0.8;
          this.zoomByFactor(factor, e.clientX);
        }
      }, { passive: false });

      this.bindDelegatedBarEvents();
      this.bindVirtualScrollEvents();
    }

    bindVirtualScrollEvents() {
      if (!this.wrapper) return;
      this.wrapper.addEventListener('scroll', () => {
        if (this.visibleTasks.length <= VIRTUAL_THRESHOLD) return;
        if (this.virtualScrollRaf) return;
        this.virtualScrollRaf = requestAnimationFrame(() => {
          this.virtualScrollRaf = null;
          this.renderVisibleWindow(false);
        });
      }, { passive: true });
    }

    bindDelegatedBarEvents() {
      if (!this.svg) return;

      this.svg.addEventListener('mouseover', (e) => {
        const group = e.target.closest('.task-bar-group[data-task-id]');
        if (!group) return;
        const taskId = group.getAttribute('data-task-id');
        if (taskId === this.hoveredTaskId) return;
        const task = this.taskById.get(taskId);
        if (!task) return;
        this.hoveredTaskId = taskId;
        this.showTooltip(e, task);
      });

      this.svg.addEventListener('mousemove', (e) => {
        if (!this.hoveredTaskId) return;
        this.moveTooltip(e);
      });

      this.svg.addEventListener('mouseout', (e) => {
        if (!this.hoveredTaskId) return;
        const nextGroup = e.relatedTarget && e.relatedTarget.closest
          ? e.relatedTarget.closest('.task-bar-group[data-task-id]')
          : null;
        if (nextGroup && nextGroup.getAttribute('data-task-id') === this.hoveredTaskId) return;
        this.hoveredTaskId = null;
        this.hideTooltip();
      });

      this.svg.addEventListener('mouseleave', () => {
        if (!this.hoveredTaskId) return;
        this.hoveredTaskId = null;
        this.hideTooltip();
      });

      this.svg.addEventListener('click', (e) => {
        if (!this.options.onTaskClick) return;
        const group = e.target.closest('.task-bar-group[data-task-id]');
        if (!group) return;
        const task = this.taskById.get(group.getAttribute('data-task-id'));
        if (task) this.options.onTaskClick(task);
      });
    }

    getScrollElement() {
      return this.wrapper || this.container || { clientWidth: 800, scrollLeft: 0 };
    }

    getMaxSafeDayWidth() {
      if (!this.totalDays || this.totalDays <= 0) return MAX_DAY_WIDTH;
      return Math.min(MAX_DAY_WIDTH, Math.max(MIN_DAY_WIDTH, (MAX_SVG_WIDTH - LABEL_RIGHT_PAD) / this.totalDays));
    }

    clampDayWidth(width) {
      return Math.min(this.getMaxSafeDayWidth(), Math.max(MIN_DAY_WIDTH, width));
    }

    setRowHeight(px) {
      const next = Math.max(32, Math.min(64, Number(px) || DEFAULT_ROW_HEIGHT));
      if (next === this.rowHeight) return;
      this.rowHeight = next;
      this.render();
    }

    setZoom(zoomLevel) {
      if (zoomLevel === 'fit') {
        this.zoomFit();
        return;
      }
      if (typeof zoomLevel === 'number') {
        this.dayWidth = this.clampDayWidth(zoomLevel);
        this.options.zoom = this.getClosestPreset();
      } else if (DAY_WIDTH_PRESETS[zoomLevel]) {
        this.options.zoom = zoomLevel;
        this.dayWidth = this.clampDayWidth(DAY_WIDTH_PRESETS[zoomLevel]);
      }
      this.render();
      if (this.options.onZoomChange) {
        this.options.onZoomChange(this.getZoomInfo());
      }
    }

    zoomIn() {
      const scrollEl = this.getScrollElement();
      const rect = scrollEl.getBoundingClientRect ? scrollEl.getBoundingClientRect() : { left: 0, width: scrollEl.clientWidth || 800 };
      this.zoomByFactor(1.25, rect.left + rect.width / 2);
    }

    zoomOut() {
      const scrollEl = this.getScrollElement();
      const rect = scrollEl.getBoundingClientRect ? scrollEl.getBoundingClientRect() : { left: 0, width: scrollEl.clientWidth || 800 };
      this.zoomByFactor(0.8, rect.left + rect.width / 2);
    }

    zoomFit() {
      if (!this.totalDays || this.totalDays <= 0) return;
      const scrollEl = this.getScrollElement();
      const availWidth = Math.max(240, (scrollEl.clientWidth || 800) - 24);
      const fitWidth = Math.min(60, Math.max(MIN_DAY_WIDTH, availWidth / this.totalDays));
      this.dayWidth = this.clampDayWidth(fitWidth);
      this.options.zoom = 'fit';
      this.render();
      scrollEl.scrollLeft = 0;
      if (this.options.onZoomChange) {
        this.options.onZoomChange(this.getZoomInfo());
      }
    }

    autoFitForSchedule() {
      if (this.totalDays > 180) {
        this.zoomFit();
      } else if (this.totalDays > 45) {
        this.setZoom('week');
      } else {
        this.setZoom('day');
      }
    }

    zoomByFactor(factor, clientX) {
      const oldDayWidth = this.dayWidth;
      const newDayWidth = this.clampDayWidth(oldDayWidth * factor);
      if (Math.abs(newDayWidth - oldDayWidth) < 0.02) return;

      const scrollEl = this.getScrollElement();
      const rect = scrollEl.getBoundingClientRect ? scrollEl.getBoundingClientRect() : { left: 0, width: scrollEl.clientWidth || 800 };
      const mouseRelativeX = clientX !== undefined ? (clientX - rect.left) : (rect.width / 2);
      const timelineX = mouseRelativeX + (scrollEl.scrollLeft || 0);
      const ratio = timelineX / Math.max(1, this.totalDays * oldDayWidth);

      this.dayWidth = newDayWidth;
      this.options.zoom = this.getClosestPreset();
      this.render();

      const newTimelineX = ratio * (this.totalDays * this.dayWidth);
      scrollEl.scrollLeft = Math.max(0, newTimelineX - mouseRelativeX);

      if (this.options.onZoomChange) {
        this.options.onZoomChange(this.getZoomInfo());
      }
    }

    handleResize() {
      if (this.options.zoom === 'fit') {
        this.zoomFit();
      } else {
        this.render();
      }
    }

    getClosestPreset() {
      if (this.dayWidth >= 28) return 'day';
      if (this.dayWidth >= 16) return 'week';
      if (this.dayWidth >= 6) return 'month';
      return 'year';
    }

    getZoomInfo() {
      return {
        dayWidth: this.dayWidth,
        preset: this.options.zoom || this.getClosestPreset(),
        label: this.getZoomLabel()
      };
    }

    getZoomLabel() {
      if (this.options.zoom === 'fit') return `Fit (${this.dayWidth.toFixed(1)}px/d)`;
      const preset = this.getClosestPreset();
      if (preset === 'day') return `Day (${Math.round(this.dayWidth)}px/d)`;
      if (preset === 'week') return `Week (${Math.round(this.dayWidth)}px/d)`;
      if (preset === 'month') return `Month (${Math.round(this.dayWidth)}px/d)`;
      return `Year (${this.dayWidth.toFixed(1)}px/d)`;
    }

    setHighlightCritical(enable) {
      this.options.highlightCritical = !!enable;
      this.render();
    }

    updateData(tasks, calendarType) {
      this.tasks = tasks || [];
      this.taskById = new Map();
      for (let i = 0; i < this.tasks.length; i++) {
        this.taskById.set(this.tasks[i].id, this.tasks[i]);
      }
      this.calendarType = calendarType || '5-day';
      this.calculateTimeBounds();
      if (this.options.zoom === 'fit') {
        this.zoomFit();
      } else {
        this.dayWidth = this.clampDayWidth(this.dayWidth);
        this.render();
      }
    }

    calculateTimeBounds() {
      if (!this.tasks.length) {
        const today = new Date();
        this.startDate = new Date(today.getFullYear(), today.getMonth(), 1);
        this.endDate = new Date(today.getFullYear(), today.getMonth() + 2, 0);
        this.totalDays = Calendar.diffCalendarDays(Calendar.formatDate(this.startDate), Calendar.formatDate(this.endDate)) + 1;
        return;
      }

      let minDateStr = null;
      let maxDateStr = null;

      this.tasks.forEach(t => {
        const starts = [t.plannedStart, t.actualStart, t.forecastStart].filter(Boolean);
        const finishes = [t.plannedFinish, t.actualFinish, t.forecastFinish].filter(Boolean);

        starts.forEach(d => {
          if (!minDateStr || d < minDateStr) minDateStr = d;
        });
        finishes.forEach(d => {
          if (!maxDateStr || d > maxDateStr) maxDateStr = d;
        });
      });

      const start = Calendar.parseDate(minDateStr || Calendar.formatDate(new Date()));
      const end = Calendar.parseDate(maxDateStr || Calendar.formatDate(new Date()));

      start.setDate(start.getDate() - 3);
      end.setDate(end.getDate() + 7);

      this.startDate = start;
      this.endDate = end;
      this.totalDays = Math.max(14, Calendar.diffCalendarDays(Calendar.formatDate(start), Calendar.formatDate(end)) + 1);
    }

    dateToX(dateStr) {
      if (!dateStr || !this.startDate) return 0;
      const diff = Calendar.diffCalendarDays(Calendar.formatDate(this.startDate), dateStr);
      return diff * this.dayWidth;
    }

    computeCanvasWidth() {
      const scrollEl = this.getScrollElement();
      const viewportW = scrollEl.clientWidth || 800;
      const timelineW = this.totalDays * this.dayWidth;
      const extraRight = this.options.zoom === 'fit' ? 16 : LABEL_RIGHT_PAD;
      return Math.min(MAX_SVG_WIDTH, Math.max(viewportW, Math.ceil(timelineW + extraRight)));
    }

    render() {
      if (!this.svg || typeof document === 'undefined') return;

      this.visibleTasks = getVisibleTasks(this.tasks);
      const totalWidth = this.computeCanvasWidth();
      const bodyHeight = Math.max(1, this.visibleTasks.length) * this.rowHeight + BOTTOM_SPACER;
      this.cachedTotalWidth = totalWidth;
      this.cachedBodyHeight = bodyHeight;

      // 1. Render Sticky Header SVG (lives inside .gantt-wrapper with position: sticky; top: 0)
      if (this.headerSticky) {
        this.headerSticky.style.width = `${totalWidth}px`;
      }
      if (this.headerSvg) {
        this.headerSvg.setAttribute('width', totalWidth);
        this.headerSvg.setAttribute('height', HEADER_HEIGHT);
        this.headerSvg.innerHTML = '';
        this.renderHeader(totalWidth, this.headerSvg);
        this.renderTodayHeaderBadge(this.headerSvg);
      }

      // 2. Render Scrollable Body SVG (starts at y = 0 to lock 1:1 with WBS tbody)
      this.svg.setAttribute('width', totalWidth);
      this.svg.setAttribute('height', bodyHeight);
      this.svg.textContent = '';

      this.appendDefs(this.svg);

      this.windowGridLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      this.windowGridLayer.setAttribute('class', 'gantt-window-grid');
      this.svg.appendChild(this.windowGridLayer);

      this.renderVerticalGrid(totalWidth, bodyHeight, 0, this.svg);
      this.renderTodayLine(bodyHeight, 0, this.svg, false);

      this.windowContentLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      this.windowContentLayer.setAttribute('class', 'gantt-window-content');
      this.svg.appendChild(this.windowContentLayer);

      this.renderVisibleWindow(true);
    }

    renderVisibleWindow(force = false) {
      if (!this.windowGridLayer || !this.windowContentLayer) return;

      const visibleTasks = this.visibleTasks;
      const scrollTop = this.wrapper ? this.wrapper.scrollTop : 0;
      const viewportHeight = this.wrapper ? this.wrapper.clientHeight : 0;
      const win = computeVirtualWindow(visibleTasks.length, scrollTop, viewportHeight, this.rowHeight);

      if (!force &&
          win.isVirtualized === this.virtualRange.isVirtualized &&
          win.startIndex === this.virtualRange.startIndex &&
          win.endIndex === this.virtualRange.endIndex) {
        return;
      }

      this.virtualRange = win;
      this.windowGridLayer.textContent = '';
      this.windowContentLayer.textContent = '';

      this.renderRowGrid(this.cachedTotalWidth, visibleTasks, 0, this.windowGridLayer, win.startIndex, win.endIndex);
      this.renderDependencyLines(visibleTasks, 0, this.windowContentLayer, win.startIndex, win.endIndex);
      this.renderTaskBars(visibleTasks, 0, this.windowContentLayer, win.startIndex, win.endIndex);
    }

    appendDefs(targetSvg) {
      const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      defs.innerHTML = `
        <marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#94a3b8" />
        </marker>
        <marker id="arrow-crit" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#dc2626" />
        </marker>
        <pattern id="diagonal-stripe" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(0, 0, 0, 0.08)" stroke-width="2.5" />
        </pattern>
      `;
      targetSvg.appendChild(defs);
    }

    renderRowGrid(totalWidth, visibleTasks, yOffset = 0, targetSvg = this.svg, startIndex = 0, endIndex = visibleTasks.length) {
      const rowFillPaths = Object.create(null);
      let hLinesPath = '';
      const from = Math.max(0, startIndex);
      const to = Math.min(visibleTasks.length, endIndex);

      for (let i = from; i < to; i++) {
        const t = visibleTasks[i];
        const y = yOffset + i * this.rowHeight;
        let rowFill = null;
        if (t.isSummary) {
          if (t.level === 0) rowFill = 'rgba(15, 23, 42, 0.04)';
          else if (t.level === 1) rowFill = 'rgba(30, 58, 138, 0.04)';
          else if (t.level === 2) rowFill = 'rgba(254, 215, 170, 0.25)';
        } else if (i % 2 !== 0) {
          rowFill = '#fafafa';
        }

        if (rowFill) {
          rowFillPaths[rowFill] = (rowFillPaths[rowFill] || '') + `M0 ${y}h${totalWidth}v${this.rowHeight}h-${totalWidth}Z`;
        }

        const lineY = y + this.rowHeight;
        hLinesPath += `M0 ${lineY}H${totalWidth}`;
      }

      Object.keys(rowFillPaths).forEach(fill => {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', rowFillPaths[fill]);
        path.setAttribute('fill', fill);
        targetSvg.appendChild(path);
      });

      if (hLinesPath) {
        const hPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        hPath.setAttribute('d', hLinesPath);
        hPath.setAttribute('stroke', '#e2e8f0');
        hPath.setAttribute('stroke-width', '1');
        hPath.setAttribute('fill', 'none');
        targetSvg.appendChild(hPath);
      }
    }

    renderVerticalGrid(totalWidth, totalHeight, yOffset = 0, targetSvg = this.svg) {
      const vPaths = { '#f1f5f9': '', '#e2e8f0': '', '#cbd5e1': '' };
      let weekendPath = '';
      const gridH = totalHeight - yOffset;
      const cur = new Date(this.startDate.getTime());

      for (let d = 0; d < this.totalDays; d++) {
        const x = d * this.dayWidth;
        const dayOfWeek = cur.getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

        if (isWeekend && this.calendarType === '5-day' && this.dayWidth >= 16) {
          if (dayOfWeek === 6 && d + 1 < this.totalDays) {
            const w = this.dayWidth * 2;
            weekendPath += `M${x} ${yOffset}h${w}v${gridH}h-${w}Z`;
          } else if (dayOfWeek === 0 && d === 0) {
            const w = this.dayWidth;
            weekendPath += `M${x} ${yOffset}h${w}v${gridH}h-${w}Z`;
          }
        }

        if (this.dayWidth >= 28) {
          const strokeColor = isWeekend ? '#e2e8f0' : '#f1f5f9';
          vPaths[strokeColor] += `M${x} ${yOffset}V${totalHeight}`;
        } else if (this.dayWidth >= 14) {
          if (dayOfWeek === 1) {
            vPaths['#e2e8f0'] += `M${x} ${yOffset}V${totalHeight}`;
          }
        } else if (this.dayWidth >= 5) {
          if (cur.getDate() === 1) {
            vPaths['#cbd5e1'] += `M${x} ${yOffset}V${totalHeight}`;
          }
        } else if (cur.getDate() === 1 && cur.getMonth() % 3 === 0) {
          vPaths['#cbd5e1'] += `M${x} ${yOffset}V${totalHeight}`;
        }

        cur.setDate(cur.getDate() + 1);
      }

      if (weekendPath) {
        const wPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        wPath.setAttribute('class', 'gantt-weekends');
        wPath.setAttribute('d', weekendPath);
        wPath.setAttribute('fill', 'rgba(241, 245, 249, 0.75)');
        targetSvg.appendChild(wPath);
      }

      Object.keys(vPaths).forEach(color => {
        if (!vPaths[color]) return;
        const vPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        vPath.setAttribute('d', vPaths[color]);
        vPath.setAttribute('stroke', color);
        vPath.setAttribute('stroke-width', '1');
        vPath.setAttribute('fill', 'none');
        targetSvg.appendChild(vPath);
      });
    }

    renderGrid(totalWidth, totalHeight, visibleTasks, yOffset = 0, targetSvg = this.svg, startIndex = 0, endIndex = visibleTasks.length) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'gantt-grid');
      this.renderRowGrid(totalWidth, visibleTasks, yOffset, g, startIndex, endIndex);
      this.renderVerticalGrid(totalWidth, totalHeight, yOffset, g);
      targetSvg.appendChild(g);
    }

    renderHeader(totalWidth, targetSvg = this.headerSvg || this.svg) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'gantt-header');

      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('x', 0);
      bg.setAttribute('y', 0);
      bg.setAttribute('width', totalWidth);
      bg.setAttribute('height', HEADER_HEIGHT);
      bg.setAttribute('fill', '#f8fafc');
      g.appendChild(bg);

      const border = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      border.setAttribute('x1', 0);
      border.setAttribute('y1', HEADER_HEIGHT - 0.5);
      border.setAttribute('x2', totalWidth);
      border.setAttribute('y2', HEADER_HEIGHT - 0.5);
      border.setAttribute('stroke', '#cbd5e1');
      border.setAttribute('stroke-width', '1');
      g.appendChild(border);

      const midLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      midLine.setAttribute('x1', 0);
      midLine.setAttribute('y1', 26);
      midLine.setAttribute('x2', totalWidth);
      midLine.setAttribute('y2', 26);
      midLine.setAttribute('stroke', '#e2e8f0');
      midLine.setAttribute('stroke-width', '1');
      g.appendChild(midLine);

      const cur = new Date(this.startDate.getTime());
      const timelineEndX = this.totalDays * this.dayWidth;

      if (this.dayWidth >= 28) {
        let curMonth = '';
        let monthStartX = 0;

        for (let d = 0; d < this.totalDays; d++) {
          const x = d * this.dayWidth;
          const monthLabel = cur.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

          if (monthLabel !== curMonth) {
            if (curMonth !== '') {
              if (x - monthStartX >= 56) {
                this.drawHeaderLabel(g, curMonth, monthStartX + 8, 17, '#334155', '11px', '700');
              }
              this.drawHeaderDivider(g, x, 0, 26);
            }
            curMonth = monthLabel;
            monthStartX = x;
          }

          const dayNum = cur.getDate();
          const dayInitial = cur.toLocaleDateString('en-US', { weekday: 'narrow' });
          const isWeekend = cur.getDay() === 0 || cur.getDay() === 6;

          const dayText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          dayText.setAttribute('x', x + this.dayWidth / 2);
          dayText.setAttribute('y', 43);
          dayText.setAttribute('text-anchor', 'middle');
          dayText.setAttribute('fill', isWeekend ? '#94a3b8' : '#1e293b');
          dayText.setAttribute('font-size', '10');
          dayText.setAttribute('font-weight', isWeekend ? '400' : '600');
          dayText.textContent = `${dayInitial} ${dayNum}`;
          g.appendChild(dayText);

          cur.setDate(cur.getDate() + 1);
        }
        if (curMonth !== '' && timelineEndX - monthStartX >= 56) {
          this.drawHeaderLabel(g, curMonth, monthStartX + 8, 17, '#334155', '11px', '700');
        }

      } else if (this.dayWidth >= 14) {
        let curMonth = '';
        let monthStartX = 0;
        let lastWeekLabelX = -100;

        for (let d = 0; d < this.totalDays; d++) {
          const x = d * this.dayWidth;
          const monthLabel = cur.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

          if (monthLabel !== curMonth) {
            if (curMonth !== '') {
              if (x - monthStartX >= 52) {
                this.drawHeaderLabel(g, curMonth, monthStartX + 8, 17, '#334155', '11px', '700');
              }
              this.drawHeaderDivider(g, x, 0, 26);
            }
            curMonth = monthLabel;
            monthStartX = x;
          }

          if (cur.getDay() === 1 || d === 0) {
            if (x - lastWeekLabelX >= 44) {
              const wLabel = cur.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
              this.drawHeaderLabel(g, wLabel, x + 4, 43, '#475569', '10px', '600');
              lastWeekLabelX = x;
            }
            if (d > 0) {
              this.drawHeaderDivider(g, x, 26, 52, '#e2e8f0');
            }
          }

          cur.setDate(cur.getDate() + 1);
        }
        if (curMonth !== '' && timelineEndX - monthStartX >= 52) {
          this.drawHeaderLabel(g, curMonth, monthStartX + 8, 17, '#334155', '11px', '700');
        }

      } else if (this.dayWidth >= 5) {
        let curYear = '';
        let yearStartX = 0;
        let curMonth = '';
        let monthStartX = 0;

        for (let d = 0; d < this.totalDays; d++) {
          const x = d * this.dayWidth;
          const yearLabel = String(cur.getFullYear());
          const monthLabel = cur.toLocaleDateString('en-US', { month: 'short' });

          if (yearLabel !== curYear) {
            if (curYear !== '') {
              if (x - yearStartX >= 36) {
                this.drawHeaderLabel(g, curYear, yearStartX + 8, 17, '#0f172a', '11px', '700');
              }
              this.drawHeaderDivider(g, x, 0, 26, '#94a3b8');
            }
            curYear = yearLabel;
            yearStartX = x;
          }

          if (monthLabel !== curMonth || d === 0) {
            if (curMonth !== '' && d > 0) {
              const mWidth = x - monthStartX;
              if (mWidth >= 24) {
                this.drawHeaderLabel(g, curMonth, monthStartX + mWidth / 2, 43, '#334155', '10px', '600', 'middle');
              }
              this.drawHeaderDivider(g, x, 26, 52, '#cbd5e1');
            }
            curMonth = monthLabel;
            monthStartX = x;
          }

          cur.setDate(cur.getDate() + 1);
        }
        if (curYear !== '' && timelineEndX - yearStartX >= 36) {
          this.drawHeaderLabel(g, curYear, yearStartX + 8, 17, '#0f172a', '11px', '700');
        }
        if (curMonth !== '' && timelineEndX - monthStartX >= 24) {
          const mWidth = timelineEndX - monthStartX;
          this.drawHeaderLabel(g, curMonth, monthStartX + mWidth / 2, 43, '#334155', '10px', '600', 'middle');
        }

      } else {
        let curYear = '';
        let yearStartX = 0;
        let curQuarter = -1;
        let qStartX = 0;

        for (let d = 0; d < this.totalDays; d++) {
          const x = d * this.dayWidth;
          const yearLabel = String(cur.getFullYear());
          const qNum = Math.floor(cur.getMonth() / 3) + 1;

          if (yearLabel !== curYear) {
            if (curYear !== '') {
              if (x - yearStartX >= 34) {
                this.drawHeaderLabel(g, curYear, yearStartX + 6, 17, '#0f172a', '11px', '800');
              }
              this.drawHeaderDivider(g, x, 0, 26, '#64748b');
            }
            curYear = yearLabel;
            yearStartX = x;
          }

          if (qNum !== curQuarter || d === 0) {
            if (curQuarter !== -1 && d > 0) {
              const qWidth = x - qStartX;
              if (qWidth >= 14) {
                const qText = qWidth > 22 ? `Q${curQuarter}` : `${curQuarter}`;
                this.drawHeaderLabel(g, qText, qStartX + qWidth / 2, 43, '#475569', '10px', '600', 'middle');
              }
              this.drawHeaderDivider(g, x, 26, 52, '#cbd5e1');
            }
            curQuarter = qNum;
            qStartX = x;
          }

          cur.setDate(cur.getDate() + 1);
        }
        if (curYear !== '' && timelineEndX - yearStartX >= 34) {
          this.drawHeaderLabel(g, curYear, yearStartX + 6, 17, '#0f172a', '11px', '800');
        }
        if (curQuarter !== -1 && timelineEndX - qStartX >= 14) {
          const qWidth = timelineEndX - qStartX;
          const qText = qWidth > 22 ? `Q${curQuarter}` : `${curQuarter}`;
          this.drawHeaderLabel(g, qText, qStartX + qWidth / 2, 43, '#475569', '10px', '600', 'middle');
        }
      }

      targetSvg.appendChild(g);
    }

    drawHeaderLabel(g, text, x, y, color = '#334155', size = '11px', weight = '600', anchor = 'start') {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      el.setAttribute('x', x);
      el.setAttribute('y', y);
      el.setAttribute('fill', color);
      el.setAttribute('font-size', size);
      el.setAttribute('font-weight', weight);
      el.setAttribute('font-family', '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif');
      el.setAttribute('text-anchor', anchor);
      el.textContent = text;
      g.appendChild(el);
      return el;
    }

    drawHeaderDivider(g, x, y1, y2, color = '#cbd5e1') {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', x);
      line.setAttribute('y1', y1);
      line.setAttribute('x2', x);
      line.setAttribute('y2', y2);
      line.setAttribute('stroke', color);
      line.setAttribute('stroke-width', '1');
      g.appendChild(line);
      return line;
    }

    renderTodayHeaderBadge(targetSvg) {
      const todayStr = Calendar.formatDate(new Date());
      const todayX = this.dateToX(todayStr) + this.dayWidth / 2;
      if (todayX < 0 || todayX > this.totalDays * this.dayWidth) return;

      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      const badge = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      badge.setAttribute('x', Math.max(2, todayX - 22));
      badge.setAttribute('y', 29);
      badge.setAttribute('width', 44);
      badge.setAttribute('height', 16);
      badge.setAttribute('rx', 3);
      badge.setAttribute('fill', '#2563eb');
      g.appendChild(badge);

      const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txt.setAttribute('x', Math.max(24, todayX));
      txt.setAttribute('y', 40);
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('fill', '#ffffff');
      txt.setAttribute('font-size', '9');
      txt.setAttribute('font-weight', 'bold');
      txt.textContent = 'TODAY';
      g.appendChild(txt);

      targetSvg.appendChild(g);
    }

    renderTodayLine(totalHeight, yOffset = 0, targetSvg = this.svg, includeBadge = false) {
      const todayStr = Calendar.formatDate(new Date());
      const todayX = this.dateToX(todayStr) + this.dayWidth / 2;

      if (todayX >= 0 && todayX <= this.totalDays * this.dayWidth) {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', todayX);
        line.setAttribute('y1', includeBadge ? 26 : yOffset);
        line.setAttribute('x2', todayX);
        line.setAttribute('y2', totalHeight);
        line.setAttribute('stroke', '#2563eb');
        line.setAttribute('stroke-width', '1.5');
        line.setAttribute('stroke-dasharray', '4 3');
        g.appendChild(line);

        if (includeBadge) {
          this.renderTodayHeaderBadge(g);
        }

        targetSvg.appendChild(g);
      }
    }

    renderDependencyLines(visibleTasks, yOffset = 0, targetSvg = this.svg, startIndex = 0, endIndex = visibleTasks.length) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'gantt-dependencies');

      const idMap = new Map();
      visibleTasks.forEach((t, i) => {
        idMap.set(t.id, { task: t, index: i });
        idMap.set(String(t.rowNumber), { task: t, index: i });
      });

      const anchorRatio = 0.62;
      const winStart = Math.max(0, startIndex);
      const winEnd = Math.min(visibleTasks.length, endIndex);

      visibleTasks.forEach((succ, succIndex) => {
        if (!succ.predecessors) return;
        const tokens = String(succ.predecessors).split(/[,;]+/).map(s => s.trim()).filter(Boolean);

        tokens.forEach(tok => {
          const match = tok.match(/^([a-zA-Z0-9_-]+?)(?:FS)?([+-]\d+)?$/i);
          const target = match ? match[1] : tok;
          const predEntry = idMap.get(target);

          if (predEntry) {
            const pred = predEntry.task;
            const predIndex = predEntry.index;

            if (Math.max(predIndex, succIndex) < winStart || Math.min(predIndex, succIndex) >= winEnd) {
              return;
            }

            const predEndX = this.dateToX(pred.forecastFinish || pred.plannedFinish) + this.dayWidth;
            const predY = yOffset + predIndex * this.rowHeight + this.rowHeight * anchorRatio;

            const succStartX = this.dateToX(succ.forecastStart || succ.plannedStart);
            const succY = yOffset + succIndex * this.rowHeight + this.rowHeight * anchorRatio;

            const isCriticalLink = this.options.highlightCritical && pred.isCritical && succ.isCritical;
            const strokeColor = isCriticalLink ? '#dc2626' : '#94a3b8';
            const marker = isCriticalLink ? 'url(#arrow-crit)' : 'url(#arrow)';

            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            const midX = predEndX + Math.max(10, (succStartX - predEndX) / 2);

            let d;
            if (succStartX >= predEndX + 10) {
              d = `M ${predEndX} ${predY} L ${midX} ${predY} L ${midX} ${succY} L ${succStartX} ${succY}`;
            } else {
              const loopX = predEndX + 12;
              const loopY = predY + (succIndex > predIndex ? this.rowHeight / 2 : -this.rowHeight / 2);
              d = `M ${predEndX} ${predY} L ${loopX} ${predY} L ${loopX} ${loopY} L ${succStartX - 12} ${loopY} L ${succStartX - 12} ${succY} L ${succStartX} ${succY}`;
            }

            path.setAttribute('d', d);
            path.setAttribute('fill', 'none');
            path.setAttribute('stroke', strokeColor);
            path.setAttribute('stroke-width', isCriticalLink ? '2' : '1.2');
            path.setAttribute('marker-end', marker);
            g.appendChild(path);
          }
        });
      });

      targetSvg.appendChild(g);
    }

    renderTaskBars(visibleTasks, yOffset = 0, targetSvg = this.svg, startIndex = 0, endIndex = visibleTasks.length) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'gantt-bars');

      const rh = this.rowHeight;
      const planYOff = Math.round(rh * 0.16);
      const planHeight = Math.max(6, Math.round(rh * 0.17));
      const actYOff = planYOff + planHeight + Math.max(3, Math.round(rh * 0.09));
      const actHeight = Math.max(12, Math.round(rh * 0.34));
      const fontSize = rh <= 38 ? '10' : '11';

      const from = Math.max(0, startIndex);
      const to = Math.min(visibleTasks.length, endIndex);

      for (let index = from; index < to; index++) {
        const task = visibleTasks[index];
        const rowY = yOffset + index * rh;
        const isCritical = this.options.highlightCritical && task.isCritical;
        const isDimmed = this.options.highlightCritical && !task.isCritical;

        const rowGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        rowGroup.setAttribute('class', `task-bar-group ${isCritical ? 'is-critical' : ''}`);
        rowGroup.setAttribute('data-task-id', task.id);
        rowGroup.style.opacity = isDimmed ? '0.35' : '1';
        rowGroup.style.cursor = 'pointer';

        if (task.isSummary) {
          const planStartX = this.dateToX(task.forecastStart || task.plannedStart);
          const planEndX = this.dateToX(task.forecastFinish || task.plannedFinish) + this.dayWidth;
          const barWidth = Math.max(8, planEndX - planStartX);
          const barH = Math.max(9, Math.round(rh * 0.22));
          const barY = rowY + Math.round((rh - barH) / 2);
          const hookW = Math.min(6, Math.max(2, barWidth / 6));

          let summaryColor = '#0f172a';
          if (task.level === 1) summaryColor = '#1e3a8a';
          else if (task.level === 2) summaryColor = '#c2410c';
          else if (task.level >= 3) summaryColor = '#475569';

          const bracketPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          const d = `M ${planStartX} ${barY} L ${planEndX} ${barY} L ${planEndX} ${barY + barH} L ${planEndX - hookW} ${barY + barH - 4} L ${planStartX + hookW} ${barY + barH - 4} L ${planStartX} ${barY + barH} Z`;
          bracketPath.setAttribute('d', d);
          bracketPath.setAttribute('fill', summaryColor);
          rowGroup.appendChild(bracketPath);

          const pct = Math.min(100, Math.max(0, task.percentComplete || 0));
          if (pct > 0) {
            const fillW = Math.max(2, (barWidth * pct) / 100);
            const fillRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            fillRect.setAttribute('x', planStartX);
            fillRect.setAttribute('y', barY + 1);
            fillRect.setAttribute('width', fillW);
            fillRect.setAttribute('height', 4);
            fillRect.setAttribute('fill', task.varianceDays > 0 ? '#dc2626' : '#22c55e');
            rowGroup.appendChild(fillRect);
          }

          const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          label.setAttribute('x', planEndX + 8);
          label.setAttribute('y', barY + barH - 2);
          label.setAttribute('fill', summaryColor);
          label.setAttribute('font-size', fontSize);
          label.setAttribute('font-weight', '700');
          label.textContent = `${task.name} (${task.percentComplete || 0}%)`;
          rowGroup.appendChild(label);

        } else if (task.type === 'milestone') {
          const x = this.dateToX(task.forecastFinish || task.plannedFinish) + this.dayWidth / 2;
          const y = rowY + rh / 2;
          const r = rh <= 38 ? 7 : 8.5;
          const diamond = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
          diamond.setAttribute('points', `${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`);
          diamond.setAttribute('fill', isCritical ? '#dc2626' : (task.percentComplete === 100 ? '#059669' : '#7c3aed'));
          diamond.setAttribute('stroke', '#ffffff');
          diamond.setAttribute('stroke-width', '1.5');
          rowGroup.appendChild(diamond);

          const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          title.setAttribute('x', x + r + 6);
          title.setAttribute('y', y + 4);
          title.setAttribute('fill', '#0f172a');
          title.setAttribute('font-size', fontSize);
          title.setAttribute('font-weight', '600');
          title.textContent = task.name;
          rowGroup.appendChild(title);

        } else {
          // 1. TOP BAR: Planned Baseline
          const planStartX = this.dateToX(task.plannedStart);
          const planEndX = this.dateToX(task.plannedFinish) + this.dayWidth;
          const planWidth = Math.max(3, planEndX - planStartX);
          const planY = rowY + planYOff;

          const planBar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          planBar.setAttribute('x', planStartX);
          planBar.setAttribute('y', planY);
          planBar.setAttribute('width', planWidth);
          planBar.setAttribute('height', planHeight);
          planBar.setAttribute('rx', 2.5);
          planBar.setAttribute('fill', '#64748b');
          planBar.setAttribute('stroke', '#475569');
          planBar.setAttribute('stroke-width', '0.5');
          rowGroup.appendChild(planBar);

          // 2. BOTTOM BAR: Actual / Dynamic Forecast Progress Bar
          const actStartX = this.dateToX(task.forecastStart || task.plannedStart);
          const actEndX = this.dateToX(task.forecastFinish || task.plannedFinish) + this.dayWidth;
          const actWidth = Math.max(4, actEndX - actStartX);
          const actY = rowY + actYOff;

          const bgBar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          bgBar.setAttribute('x', actStartX);
          bgBar.setAttribute('y', actY);
          bgBar.setAttribute('width', actWidth);
          bgBar.setAttribute('height', actHeight);
          bgBar.setAttribute('rx', 3.5);
          bgBar.setAttribute('fill', '#f1f5f9');
          bgBar.setAttribute('stroke', isCritical ? '#dc2626' : '#cbd5e1');
          bgBar.setAttribute('stroke-width', isCritical ? '2' : '1');
          rowGroup.appendChild(bgBar);

          let fillColor = '#059669';
          if (task.varianceDays > 0) fillColor = '#dc2626';
          else if (task.varianceDays < 0) fillColor = '#2563eb';

          const percent = Math.min(100, Math.max(0, task.percentComplete || 0));
          if (percent > 0) {
            const fillWidth = (actWidth * percent) / 100;
            const fillBar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            fillBar.setAttribute('x', actStartX);
            fillBar.setAttribute('y', actY);
            fillBar.setAttribute('width', fillWidth);
            fillBar.setAttribute('height', actHeight);
            fillBar.setAttribute('rx', 3.5);
            fillBar.setAttribute('fill', fillColor);
            rowGroup.appendChild(fillBar);
          }

          if (percent < 100 && percent > 0) {
            const remWidth = actWidth - (actWidth * percent) / 100;
            const stripeBar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            stripeBar.setAttribute('x', actStartX + (actWidth * percent) / 100);
            stripeBar.setAttribute('y', actY);
            stripeBar.setAttribute('width', remWidth);
            stripeBar.setAttribute('height', actHeight);
            stripeBar.setAttribute('rx', 3);
            stripeBar.setAttribute('fill', 'url(#diagonal-stripe)');
            rowGroup.appendChild(stripeBar);
          }

          const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          label.setAttribute('x', actStartX + actWidth + 8);
          label.setAttribute('y', actY + Math.round(actHeight * 0.72));
          label.setAttribute('fill', isCritical ? '#dc2626' : '#1e293b');
          label.setAttribute('font-size', fontSize);
          label.setAttribute('font-weight', '500');

          let labelStr = `${task.name}`;
          if (task.percentComplete > 0) labelStr += ` (${task.percentComplete}%)`;
          if (task.varianceDays > 0) labelStr += ` • +${task.varianceDays}d slip`;
          label.textContent = labelStr;
          rowGroup.appendChild(label);
        }

        g.appendChild(rowGroup);
      }

      targetSvg.appendChild(g);
    }

    showTooltip(e, task) {
      if (!this.tooltip) return;
      const statusColors = {
        completed: '#059669',
        in_progress: '#2563eb',
        delayed: '#dc2626',
        ahead: '#0284c7',
        not_started: '#64748b'
      };

      const statusBadge = escapeHtml((task.status || 'not_started').replace('_', ' ').toUpperCase());
      const statusColor = statusColors[task.status] || '#64748b';
      const safeName = escapeHtml(task.name || 'Untitled');
      const safePreds = escapeHtml(task.predecessors || 'None (root)');

      const typeDesc = task.isSummary
        ? (task.level === 0 ? 'Master Project Summary' : `Level ${task.level} Section Summary`)
        : (task.type === 'milestone' ? 'Milestone' : 'Task');

      this.tooltip.innerHTML = `
        <div style="font-weight:700; font-size:13px; margin-bottom:4px; color:#0f172a;">
          ${task.rowNumber ? '#' + task.rowNumber + ' ' : ''}${safeName}
          <span style="display:inline-block; margin-left:6px; padding:1px 6px; font-size:10px; border-radius:4px; background:${statusColor}18; color:${statusColor}; border:1px solid ${statusColor}; font-weight:600;">${statusBadge}</span>
          ${task.isCritical ? '<span style="display:inline-block; margin-left:4px; padding:1px 5px; font-size:10px; border-radius:4px; background:#fef2f2; color:#dc2626; border:1px solid #dc2626; font-weight:700;">CRITICAL PATH</span>' : ''}
        </div>
        <div style="font-size:10px; color:#64748b; margin-bottom:4px;">${typeDesc}</div>
        <div style="display:grid; grid-template-columns:auto auto; gap:4px 14px; font-size:11px; margin-top:6px; border-top:1px solid #e2e8f0; padding-top:6px;">
          <span style="color:#64748b;">Planned:</span>
          <span><strong>${escapeHtml(task.plannedStart || '-')}</strong> to <strong>${escapeHtml(task.plannedFinish || '-')}</strong> (${task.plannedDuration || 0}d)</span>

          <span style="color:#64748b;">Actual/Fcst:</span>
          <span><strong>${escapeHtml(task.actualStart || task.forecastStart || '-')}</strong> to <strong>${escapeHtml(task.actualFinish || task.forecastFinish || '-')}</strong></span>

          <span style="color:#64748b;">Progress:</span>
          <span><strong>${task.percentComplete || 0}%</strong> complete</span>

          <span style="color:#64748b;">Schedule Slip:</span>
          <span style="color:${task.varianceDays > 0 ? '#dc2626' : (task.varianceDays < 0 ? '#2563eb' : '#059669')}; font-weight:600;">
            ${task.varianceDays > 0 ? `+${task.varianceDays} days delayed` : (task.varianceDays < 0 ? `${task.varianceDays} days ahead` : 'On track (0 days)')}
          </span>

          <span style="color:#64748b;">Total Float:</span>
          <span>${task.totalFloat !== undefined ? task.totalFloat + ' working days' : 'N/A'}</span>

          <span style="color:#64748b;">Predecessors:</span>
          <span>${safePreds}</span>
        </div>
      `;

      this.tooltip.style.display = 'block';
      this.moveTooltip(e);
    }

    moveTooltip(e) {
      if (!this.tooltip) return;
      const pad = 14;
      const tipW = this.tooltip.offsetWidth || 280;
      const tipH = this.tooltip.offsetHeight || 160;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

      let x = e.clientX + pad;
      let y = e.clientY + pad;

      if (x + tipW > vw - 10) {
        x = Math.max(10, e.clientX - tipW - pad);
      }
      if (y + tipH > vh - 10) {
        y = Math.max(10, e.clientY - tipH - pad);
      }

      this.tooltip.style.left = `${x}px`;
      this.tooltip.style.top = `${y}px`;
    }

    hideTooltip() {
      if (!this.tooltip) return;
      this.tooltip.style.display = 'none';
    }

    generatePrintSVG(targetWidth = 1050) {
      const visibleTasks = getVisibleTasks(this.tasks);
      const totalDays = Math.max(1, this.totalDays);
      const printDayWidth = Math.max(MIN_DAY_WIDTH, (targetWidth - 30) / totalDays);
      const totalWidth = targetWidth;
      const totalHeight = HEADER_HEIGHT + Math.max(1, visibleTasks.length) * this.rowHeight + 30;

      const printSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      printSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      printSvg.setAttribute('width', '100%');
      printSvg.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`);
      printSvg.style.maxWidth = '100%';
      printSvg.style.height = 'auto';
      printSvg.style.display = 'block';

      const origDayWidth = this.dayWidth;
      this.dayWidth = printDayWidth;

      this.appendDefs(printSvg);
      this.renderGrid(totalWidth, totalHeight, visibleTasks, HEADER_HEIGHT, printSvg);
      this.renderHeader(totalWidth, printSvg);
      this.renderTodayLine(totalHeight, HEADER_HEIGHT, printSvg, true);
      this.renderDependencyLines(visibleTasks, HEADER_HEIGHT, printSvg);
      this.renderTaskBars(visibleTasks, HEADER_HEIGHT, printSvg);

      this.dayWidth = origDayWidth;
      return printSvg;
    }
  }

  GanttChart.DAY_WIDTH_PRESETS = DAY_WIDTH_PRESETS;
  GanttChart.MAX_SVG_WIDTH = MAX_SVG_WIDTH;
  GanttChart.escapeHtml = escapeHtml;
  GanttChart.computeVirtualWindow = computeVirtualWindow;
  GanttChart.VIRTUAL_THRESHOLD = VIRTUAL_THRESHOLD;

  return GanttChart;
});
