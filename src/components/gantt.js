/**
 * LeanPlanner - Interactive SVG Dual-Bar Gantt Chart Component
 * Crisp light theme engineered for high readability and executive presentation.
 * Supports dynamic zooming (Day, Week, Month, Year, Fit to Screen, Ctrl+Wheel),
 * MS Project / Primavera P6 summary bracket bars, and hierarchy folding.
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

  const ROW_HEIGHT = 54;
  const HEADER_HEIGHT = 52;
  const DAY_WIDTH_PRESETS = {
    year: 3.5,
    quarter: 7,
    month: 12,
    week: 24,
    day: 48
  };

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
      this.container = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
      this.options = Object.assign({
        zoom: 'day',
        highlightCritical: false,
        onTaskClick: null,
        onZoomChange: null
      }, options);

      this.tasks = [];
      this.calendarType = '5-day';
      this.startDate = null;
      this.endDate = null;
      this.dayWidth = DAY_WIDTH_PRESETS[this.options.zoom] || 48;
      this.totalDays = 0;

      this.initDOM();
    }

    initDOM() {
      if (!this.container) return;
      this.container.innerHTML = `
        <div class="gantt-wrapper" style="position:relative; width:100%; height:100%; overflow:auto; background:#ffffff;">
          <svg class="gantt-svg" style="display:block; min-width:100%;"></svg>
          <div class="gantt-tooltip" style="display:none; position:fixed; z-index:999; pointer-events:none; background:#ffffff; border:1px solid #cbd5e1; border-radius:6px; padding:10px 14px; font-size:12px; color:#0f172a; box-shadow:0 10px 25px -5px rgba(0,0,0,0.1), 0 8px 10px -6px rgba(0,0,0,0.04);"></div>
        </div>
      `;
      this.svg = this.container.querySelector('.gantt-svg');
      this.tooltip = this.container.querySelector('.gantt-tooltip');

      // Mouse Wheel Zoom: Ctrl + Wheel zooms in/out centered at mouse
      this.container.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.25 : 0.8;
          this.zoomByFactor(factor, e.clientX);
        }
      }, { passive: false });
    }

    setZoom(zoomLevel) {
      if (typeof zoomLevel === 'number') {
        this.dayWidth = Math.min(80, Math.max(0.5, zoomLevel));
        this.options.zoom = this.getClosestPreset();
      } else if (DAY_WIDTH_PRESETS[zoomLevel]) {
        this.options.zoom = zoomLevel;
        this.dayWidth = DAY_WIDTH_PRESETS[zoomLevel];
      }
      this.render();
      if (this.options.onZoomChange) {
        this.options.onZoomChange(this.getZoomInfo());
      }
    }

    zoomIn() {
      const rect = this.container.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      this.zoomByFactor(1.25, centerX);
    }

    zoomOut() {
      const rect = this.container.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      this.zoomByFactor(0.8, centerX);
    }

    zoomFit() {
      if (!this.totalDays || this.totalDays <= 0) return;
      const availWidth = Math.max(300, (this.container.clientWidth || 800) - 20);
      const fitWidth = Math.min(60, Math.max(0.5, availWidth / this.totalDays));
      this.dayWidth = fitWidth;
      this.options.zoom = 'fit';
      this.container.scrollLeft = 0;
      this.render();
      if (this.options.onZoomChange) {
        this.options.onZoomChange(this.getZoomInfo());
      }
    }

    zoomByFactor(factor, clientX) {
      const oldDayWidth = this.dayWidth;
      const newDayWidth = Math.min(80, Math.max(0.5, oldDayWidth * factor));
      if (Math.abs(newDayWidth - oldDayWidth) < 0.05) return;

      const rect = this.container.getBoundingClientRect();
      const mouseRelativeX = clientX !== undefined ? (clientX - rect.left) : (rect.width / 2);
      const timelineX = mouseRelativeX + this.container.scrollLeft;
      const ratio = timelineX / Math.max(1, this.totalDays * oldDayWidth);

      this.dayWidth = newDayWidth;
      this.options.zoom = this.getClosestPreset();
      this.render();

      const newTimelineX = ratio * (this.totalDays * this.dayWidth);
      this.container.scrollLeft = Math.max(0, newTimelineX - mouseRelativeX);

      if (this.options.onZoomChange) {
        this.options.onZoomChange(this.getZoomInfo());
      }
    }

    getClosestPreset() {
      if (this.dayWidth >= 36) return 'day';
      if (this.dayWidth >= 18) return 'week';
      if (this.dayWidth >= 8) return 'month';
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
      if (this.options.zoom === 'fit') return 'Fit to Screen';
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
      this.calendarType = calendarType || '5-day';
      this.calculateTimeBounds();
      this.render();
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

      // Add padding: 3 days before start, 7 days after end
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

    render() {
      if (!this.svg) return;

      const visibleTasks = getVisibleTasks(this.tasks);
      const totalWidth = Math.max(this.container.clientWidth || 800, this.totalDays * this.dayWidth);
      const totalHeight = HEADER_HEIGHT + Math.max(1, visibleTasks.length) * ROW_HEIGHT + 40;

      this.svg.setAttribute('width', totalWidth);
      this.svg.setAttribute('height', totalHeight);
      this.svg.innerHTML = '';

      // Defs (Arrow markers & diagonal stripe pattern)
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
      this.svg.appendChild(defs);

      // 1. Grid Background & Weekend striping (Adaptive)
      this.renderGrid(totalWidth, totalHeight, visibleTasks);

      // 2. Timeline Header (Adaptive across all zoom levels)
      this.renderHeader(totalWidth);

      // 3. Today vertical indicator line
      this.renderTodayLine(totalHeight);

      // 4. Dependency Lines (Visible tasks only)
      this.renderDependencyLines(visibleTasks);

      // 5. Task Bars (Summary Brackets & Dual Bars)
      this.renderTaskBars(visibleTasks);
    }

    renderGrid(totalWidth, totalHeight, visibleTasks) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'gantt-grid');

      // Row alternating stripes & summary row tints
      for (let i = 0; i < visibleTasks.length; i++) {
        const t = visibleTasks[i];
        const y = HEADER_HEIGHT + i * ROW_HEIGHT;
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('x', 0);
        rect.setAttribute('y', y);
        rect.setAttribute('width', totalWidth);
        rect.setAttribute('height', ROW_HEIGHT);

        let rowFill = i % 2 === 0 ? '#ffffff' : '#fafafa';
        if (t.isSummary) {
          if (t.level === 0) rowFill = 'rgba(15, 23, 42, 0.04)';
          else if (t.level === 1) rowFill = 'rgba(30, 58, 138, 0.04)';
          else if (t.level === 2) rowFill = 'rgba(254, 215, 170, 0.25)';
        }

        rect.setAttribute('fill', rowFill);
        g.appendChild(rect);

        // Row dividing line
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', 0);
        line.setAttribute('y1', y + ROW_HEIGHT);
        line.setAttribute('x2', totalWidth);
        line.setAttribute('y2', y + ROW_HEIGHT);
        line.setAttribute('stroke', '#e2e8f0');
        line.setAttribute('stroke-width', '1');
        g.appendChild(line);
      }

      // Vertical grid lines & weekend shading (Adaptive)
      const cur = new Date(this.startDate.getTime());
      for (let d = 0; d < this.totalDays; d++) {
        const x = d * this.dayWidth;
        const dayOfWeek = cur.getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

        // Weekend shading (only when dayWidth >= 16 to keep chart crisp)
        if (isWeekend && this.calendarType === '5-day' && this.dayWidth >= 16) {
          const weekendRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          weekendRect.setAttribute('x', x);
          weekendRect.setAttribute('y', HEADER_HEIGHT);
          weekendRect.setAttribute('width', this.dayWidth);
          weekendRect.setAttribute('height', totalHeight - HEADER_HEIGHT);
          weekendRect.setAttribute('fill', 'rgba(241, 245, 249, 0.75)');
          g.appendChild(weekendRect);
        }

        // Adaptive vertical grid lines based on zoom scale
        let drawLine = false;
        let strokeColor = '#f1f5f9';

        if (this.dayWidth >= 28) {
          drawLine = true;
          strokeColor = isWeekend ? '#e2e8f0' : '#f1f5f9';
        } else if (this.dayWidth >= 14) {
          if (cur.getDay() === 1) { // Mondays
            drawLine = true;
            strokeColor = '#e2e8f0';
          }
        } else if (this.dayWidth >= 5) {
          if (cur.getDate() === 1) { // 1st of each month
            drawLine = true;
            strokeColor = '#cbd5e1';
          }
        } else {
          if (cur.getDate() === 1 && cur.getMonth() % 3 === 0) { // Quarter start
            drawLine = true;
            strokeColor = '#cbd5e1';
          }
        }

        if (drawLine) {
          const vLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          vLine.setAttribute('x1', x);
          vLine.setAttribute('y1', HEADER_HEIGHT);
          vLine.setAttribute('x2', x);
          vLine.setAttribute('y2', totalHeight);
          vLine.setAttribute('stroke', strokeColor);
          vLine.setAttribute('stroke-width', '1');
          g.appendChild(vLine);
        }

        cur.setDate(cur.getDate() + 1);
      }

      this.svg.appendChild(g);
    }

    renderHeader(totalWidth) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'gantt-header');

      // Top background rect
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('x', 0);
      bg.setAttribute('y', 0);
      bg.setAttribute('width', totalWidth);
      bg.setAttribute('height', HEADER_HEIGHT);
      bg.setAttribute('fill', '#f8fafc');
      g.appendChild(bg);

      // Bottom border line
      const border = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      border.setAttribute('x1', 0);
      border.setAttribute('y1', HEADER_HEIGHT);
      border.setAttribute('x2', totalWidth);
      border.setAttribute('y2', HEADER_HEIGHT);
      border.setAttribute('stroke', '#cbd5e1');
      border.setAttribute('stroke-width', '1');
      g.appendChild(border);

      // Midline separating Tier 1 and Tier 2
      const midLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      midLine.setAttribute('x1', 0);
      midLine.setAttribute('y1', 26);
      midLine.setAttribute('x2', totalWidth);
      midLine.setAttribute('y2', 26);
      midLine.setAttribute('stroke', '#e2e8f0');
      midLine.setAttribute('stroke-width', '1');
      g.appendChild(midLine);

      const cur = new Date(this.startDate.getTime());

      if (this.dayWidth >= 28) {
        // --- SCALE 1: DAY VIEW (>= 28px/day) ---
        // Tier 1: Months (e.g. October 2026)
        // Tier 2: Days (e.g. M 27, T 28, W 29)
        let curMonth = '';
        let monthStartX = 0;

        for (let d = 0; d < this.totalDays; d++) {
          const x = d * this.dayWidth;
          const monthLabel = cur.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

          if (monthLabel !== curMonth) {
            if (curMonth !== '') {
              this.drawHeaderLabel(g, curMonth, monthStartX + 10, 17, '#334155', '11px', '700');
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
        if (curMonth !== '') {
          this.drawHeaderLabel(g, curMonth, monthStartX + 10, 17, '#334155', '11px', '700');
        }

      } else if (this.dayWidth >= 14) {
        // --- SCALE 2: WEEK VIEW (14px - 28px/day) ---
        // Tier 1: Months (e.g. Oct 2026)
        // Tier 2: Week starting date (e.g. 27 Oct)
        let curMonth = '';
        let monthStartX = 0;

        for (let d = 0; d < this.totalDays; d++) {
          const x = d * this.dayWidth;
          const monthLabel = cur.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

          if (monthLabel !== curMonth) {
            if (curMonth !== '') {
              this.drawHeaderLabel(g, curMonth, monthStartX + 8, 17, '#334155', '11px', '700');
              this.drawHeaderDivider(g, x, 0, 26);
            }
            curMonth = monthLabel;
            monthStartX = x;
          }

          if (cur.getDay() === 1 || d === 0) { // Mondays
            const wLabel = cur.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            this.drawHeaderLabel(g, wLabel, x + 4, 43, '#475569', '10px', '600');
            if (d > 0) {
              this.drawHeaderDivider(g, x, 26, 52, '#e2e8f0');
            }
          }

          cur.setDate(cur.getDate() + 1);
        }
        if (curMonth !== '') {
          this.drawHeaderLabel(g, curMonth, monthStartX + 8, 17, '#334155', '11px', '700');
        }

      } else if (this.dayWidth >= 5) {
        // --- SCALE 3: MONTH VIEW (5px - 14px/day) ---
        // Tier 1: Years (e.g. 2026, 2027)
        // Tier 2: Month names (e.g. Oct, Nov, Dec)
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
              this.drawHeaderLabel(g, curYear, yearStartX + 8, 17, '#0f172a', '12px', '700');
              this.drawHeaderDivider(g, x, 0, 26, '#94a3b8');
            }
            curYear = yearLabel;
            yearStartX = x;
          }

          if (monthLabel !== curMonth || d === 0) {
            if (curMonth !== '' && d > 0) {
              const mWidth = x - monthStartX;
              const textX = mWidth > 28 ? monthStartX + mWidth / 2 : monthStartX + 4;
              const anchor = mWidth > 28 ? 'middle' : 'start';
              this.drawHeaderLabel(g, curMonth, textX, 43, '#334155', '10px', '600', anchor);
              this.drawHeaderDivider(g, x, 26, 52, '#cbd5e1');
            }
            curMonth = monthLabel;
            monthStartX = x;
          }

          cur.setDate(cur.getDate() + 1);
        }
        if (curYear !== '') {
          this.drawHeaderLabel(g, curYear, yearStartX + 8, 17, '#0f172a', '12px', '700');
        }
        if (curMonth !== '') {
          const mWidth = (this.totalDays * this.dayWidth) - monthStartX;
          const textX = mWidth > 28 ? monthStartX + mWidth / 2 : monthStartX + 4;
          const anchor = mWidth > 28 ? 'middle' : 'start';
          this.drawHeaderLabel(g, curMonth, textX, 43, '#334155', '10px', '600', anchor);
        }

      } else {
        // --- SCALE 4: YEAR / MULTI-YEAR VIEW (< 5px/day) ---
        // Tier 1: Years (e.g. 2026, 2027, 2028, 2029)
        // Tier 2: Quarters (e.g. Q1, Q2, Q3, Q4)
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
              this.drawHeaderLabel(g, curYear, yearStartX + 6, 17, '#0f172a', '12px', '800');
              this.drawHeaderDivider(g, x, 0, 26, '#64748b');
            }
            curYear = yearLabel;
            yearStartX = x;
          }

          if (qNum !== curQuarter || d === 0) {
            if (curQuarter !== -1 && d > 0) {
              const qWidth = x - qStartX;
              const qText = qWidth > 20 ? `Q${curQuarter}` : `${curQuarter}`;
              this.drawHeaderLabel(g, qText, qStartX + qWidth / 2, 43, '#475569', '10px', '600', 'middle');
              this.drawHeaderDivider(g, x, 26, 52, '#cbd5e1');
            }
            curQuarter = qNum;
            qStartX = x;
          }

          cur.setDate(cur.getDate() + 1);
        }
        if (curYear !== '') {
          this.drawHeaderLabel(g, curYear, yearStartX + 6, 17, '#0f172a', '12px', '800');
        }
        if (curQuarter !== -1) {
          const qWidth = (this.totalDays * this.dayWidth) - qStartX;
          const qText = qWidth > 20 ? `Q${curQuarter}` : `${curQuarter}`;
          this.drawHeaderLabel(g, qText, qStartX + qWidth / 2, 43, '#475569', '10px', '600', 'middle');
        }
      }

      this.svg.appendChild(g);
    }

    drawHeaderLabel(g, text, x, y, color = '#334155', size = '11px', weight = '600', anchor = 'start') {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      el.setAttribute('x', x);
      el.setAttribute('y', y);
      el.setAttribute('fill', color);
      el.setAttribute('font-size', size);
      el.setAttribute('font-weight', weight);
      el.setAttribute('font-family', 'Inter, -apple-system, system-ui, sans-serif');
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

    renderTodayLine(totalHeight) {
      const todayStr = Calendar.formatDate(new Date());
      const todayX = this.dateToX(todayStr) + this.dayWidth / 2;

      if (todayX >= 0 && todayX <= this.totalDays * this.dayWidth) {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', todayX);
        line.setAttribute('y1', 26);
        line.setAttribute('x2', todayX);
        line.setAttribute('y2', totalHeight);
        line.setAttribute('stroke', '#2563eb');
        line.setAttribute('stroke-width', '1.5');
        line.setAttribute('stroke-dasharray', '4 3');
        g.appendChild(line);

        const badge = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        badge.setAttribute('x', todayX - 22);
        badge.setAttribute('y', 28);
        badge.setAttribute('width', 44);
        badge.setAttribute('height', 16);
        badge.setAttribute('rx', 3);
        badge.setAttribute('fill', '#2563eb');
        g.appendChild(badge);

        const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        txt.setAttribute('x', todayX);
        txt.setAttribute('y', 40);
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('fill', '#ffffff');
        txt.setAttribute('font-size', '9');
        txt.setAttribute('font-weight', 'bold');
        txt.textContent = 'TODAY';
        g.appendChild(txt);

        this.svg.appendChild(g);
      }
    }

    renderDependencyLines(visibleTasks) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'gantt-dependencies');

      const idMap = new Map();
      visibleTasks.forEach((t, i) => {
        idMap.set(t.id, { task: t, index: i });
        idMap.set(String(t.rowNumber), { task: t, index: i });
      });

      visibleTasks.forEach((succ, succIndex) => {
        if (!succ.predecessors) return;
        const tokens = String(succ.predecessors).split(/[,;]+/).map(s => s.trim()).filter(Boolean);

        tokens.forEach(tok => {
          const match = tok.match(/^([a-zA-Z0-9_-]+?)(?:FS)?([+-]\d+)?$/i);
          const target = match ? match[1] : tok;
          const predEntry = idMap.get(target);

          // Only draw line if both predecessor and successor are visible
          if (predEntry) {
            const pred = predEntry.task;
            const predIndex = predEntry.index;

            const predEndX = this.dateToX(pred.forecastFinish || pred.plannedFinish) + this.dayWidth;
            const predY = HEADER_HEIGHT + predIndex * ROW_HEIGHT + 34;

            const succStartX = this.dateToX(succ.forecastStart || succ.plannedStart);
            const succY = HEADER_HEIGHT + succIndex * ROW_HEIGHT + 34;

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
              const loopY = predY + (succIndex > predIndex ? ROW_HEIGHT / 2 : -ROW_HEIGHT / 2);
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

      this.svg.appendChild(g);
    }

    renderTaskBars(visibleTasks) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'gantt-bars');

      visibleTasks.forEach((task, index) => {
        const rowY = HEADER_HEIGHT + index * ROW_HEIGHT;
        const isCritical = this.options.highlightCritical && task.isCritical;
        const isDimmed = this.options.highlightCritical && !task.isCritical;

        const rowGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        rowGroup.setAttribute('class', `task-bar-group ${isCritical ? 'is-critical' : ''}`);
        rowGroup.style.opacity = isDimmed ? '0.35' : '1';
        rowGroup.style.cursor = 'pointer';

        // Hover tooltip triggers
        rowGroup.addEventListener('mouseenter', (e) => this.showTooltip(e, task));
        rowGroup.addEventListener('mousemove', (e) => this.moveTooltip(e));
        rowGroup.addEventListener('mouseleave', () => this.hideTooltip());

        if (this.options.onTaskClick) {
          rowGroup.addEventListener('click', () => this.options.onTaskClick(task));
        }

        if (task.isSummary) {
          // --- MS PROJECT / PRIMAVERA P6 STYLE SUMMARY BRACKET BAR ---
          const planStartX = this.dateToX(task.forecastStart || task.plannedStart);
          const planEndX = this.dateToX(task.forecastFinish || task.plannedFinish) + this.dayWidth;
          const barWidth = Math.max(8, planEndX - planStartX);
          const barY = rowY + 20;
          const barH = 11;
          const hookW = Math.min(6, Math.max(2, barWidth / 6));

          let summaryColor = '#0f172a'; // Level 0: Deep Slate
          if (task.level === 1) summaryColor = '#1e3a8a'; // Level 1: Royal Navy
          else if (task.level === 2) summaryColor = '#c2410c'; // Level 2: Warm Rust
          else if (task.level >= 3) summaryColor = '#475569';

          // Bracket shape with downward end hooks
          const bracketPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          const d = `
            M ${planStartX} ${barY}
            L ${planEndX} ${barY}
            L ${planEndX} ${barY + barH}
            L ${planEndX - hookW} ${barY + barH - 4}
            L ${planStartX + hookW} ${barY + barH - 4}
            L ${planStartX} ${barY + barH}
            Z
          `;
          bracketPath.setAttribute('d', d.trim().replace(/\s+/g, ' '));
          bracketPath.setAttribute('fill', summaryColor);
          rowGroup.appendChild(bracketPath);

          // Summary Progress fill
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

          // Summary label beside bar
          const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          label.setAttribute('x', planEndX + 8);
          label.setAttribute('y', barY + 8);
          label.setAttribute('fill', summaryColor);
          label.setAttribute('font-size', '11');
          label.setAttribute('font-weight', '700');
          label.textContent = `${task.name} (${task.percentComplete || 0}%)`;
          rowGroup.appendChild(label);

        } else if (task.type === 'milestone') {
          // --- MILESTONE DIAMOND ---
          const x = this.dateToX(task.forecastFinish || task.plannedFinish) + this.dayWidth / 2;
          const y = rowY + 27;
          const diamond = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
          diamond.setAttribute('points', `${x},${y - 9} ${x + 9},${y} ${x},${y + 9} ${x - 9},${y}`);
          diamond.setAttribute('fill', isCritical ? '#dc2626' : (task.percentComplete === 100 ? '#059669' : '#7c3aed'));
          diamond.setAttribute('stroke', '#ffffff');
          diamond.setAttribute('stroke-width', '1.5');
          rowGroup.appendChild(diamond);

          // Milestone title label next to diamond
          const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          title.setAttribute('x', x + 14);
          title.setAttribute('y', y + 4);
          title.setAttribute('fill', '#0f172a');
          title.setAttribute('font-size', '11');
          title.setAttribute('font-weight', '600');
          title.textContent = task.name;
          rowGroup.appendChild(title);

        } else {
          // --- STANDARD DUAL-BAR TASK ---
          // 1. TOP BAR: Planned Baseline (Slate Gray)
          const planStartX = this.dateToX(task.plannedStart);
          const planEndX = this.dateToX(task.plannedFinish) + this.dayWidth;
          const planWidth = Math.max(3, planEndX - planStartX);
          const planY = rowY + 11;
          const planHeight = 9;

          const planBar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          planBar.setAttribute('x', planStartX);
          planBar.setAttribute('y', planY);
          planBar.setAttribute('width', planWidth);
          planBar.setAttribute('height', planHeight);
          planBar.setAttribute('rx', 3);
          planBar.setAttribute('fill', '#64748b');
          planBar.setAttribute('stroke', '#475569');
          planBar.setAttribute('stroke-width', '0.5');
          rowGroup.appendChild(planBar);

          // 2. BOTTOM BAR: Actual / Dynamic Forecast Progress Bar
          const actStartX = this.dateToX(task.forecastStart || task.plannedStart);
          const actEndX = this.dateToX(task.forecastFinish || task.plannedFinish) + this.dayWidth;
          const actWidth = Math.max(4, actEndX - actStartX);
          const actY = rowY + 26;
          const actHeight = 17;

          // Background track
          const bgBar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          bgBar.setAttribute('x', actStartX);
          bgBar.setAttribute('y', actY);
          bgBar.setAttribute('width', actWidth);
          bgBar.setAttribute('height', actHeight);
          bgBar.setAttribute('rx', 4);
          bgBar.setAttribute('fill', '#f1f5f9');
          bgBar.setAttribute('stroke', isCritical ? '#dc2626' : '#cbd5e1');
          bgBar.setAttribute('stroke-width', isCritical ? '2' : '1');
          rowGroup.appendChild(bgBar);

          // Fill color determination
          let fillColor = '#059669'; // Emerald: On-track / Completed
          if (task.varianceDays > 0) {
            fillColor = '#dc2626'; // Red: Delayed
          } else if (task.varianceDays < 0) {
            fillColor = '#2563eb'; // Blue: Ahead
          }

          // Completed portion
          const percent = Math.min(100, Math.max(0, task.percentComplete || 0));
          if (percent > 0) {
            const fillWidth = (actWidth * percent) / 100;
            const fillBar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            fillBar.setAttribute('x', actStartX);
            fillBar.setAttribute('y', actY);
            fillBar.setAttribute('width', fillWidth);
            fillBar.setAttribute('height', actHeight);
            fillBar.setAttribute('rx', 4);
            fillBar.setAttribute('fill', fillColor);
            rowGroup.appendChild(fillBar);
          }

          // Remaining uncompleted forecast portion pattern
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

          // Label beside bar
          const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          label.setAttribute('x', actStartX + actWidth + 8);
          label.setAttribute('y', actY + 11);
          label.setAttribute('fill', isCritical ? '#dc2626' : '#1e293b');
          label.setAttribute('font-size', '11');
          label.setAttribute('font-weight', '500');

          let labelStr = `${task.name}`;
          if (task.percentComplete > 0) labelStr += ` (${task.percentComplete}%)`;
          if (task.varianceDays > 0) labelStr += ` • +${task.varianceDays}d slip`;
          label.textContent = labelStr;
          rowGroup.appendChild(label);
        }

        g.appendChild(rowGroup);
      });

      this.svg.appendChild(g);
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

      const statusBadge = (task.status || 'not_started').replace('_', ' ').toUpperCase();
      const statusColor = statusColors[task.status] || '#64748b';

      let typeDesc = task.isSummary ? (task.level === 0 ? 'Master Project Summary' : `Level ${task.level} Section Summary`) : (task.type === 'milestone' ? 'Milestone' : 'Task');

      this.tooltip.innerHTML = `
        <div style="font-weight:700; font-size:13px; margin-bottom:4px; color:#0f172a;">
          ${task.rowNumber ? '#' + task.rowNumber + ' ' : ''}${task.name}
          <span style="display:inline-block; margin-left:6px; padding:1px 6px; font-size:10px; border-radius:4px; background:${statusColor}18; color:${statusColor}; border:1px solid ${statusColor}; font-weight:600;">${statusBadge}</span>
          ${task.isCritical ? '<span style="display:inline-block; margin-left:4px; padding:1px 5px; font-size:10px; border-radius:4px; background:#fef2f2; color:#dc2626; border:1px solid #dc2626; font-weight:700;">CRITICAL PATH</span>' : ''}
        </div>
        <div style="font-size:10px; color:#64748b; margin-bottom:4px;">${typeDesc}</div>
        <div style="display:grid; grid-template-columns:auto auto; gap:4px 14px; font-size:11px; margin-top:6px; border-top:1px solid #e2e8f0; padding-top:6px;">
          <span style="color:#64748b;">Planned:</span>
          <span><strong>${task.plannedStart || '-'}</strong> to <strong>${task.plannedFinish || '-'}</strong> (${task.plannedDuration || 0}d)</span>
          
          <span style="color:#64748b;">Actual/Fcst:</span>
          <span><strong>${task.actualStart || task.forecastStart || '-'}</strong> to <strong>${task.actualFinish || task.forecastFinish || '-'}</strong></span>
          
          <span style="color:#64748b;">Progress:</span>
          <span><strong>${task.percentComplete || 0}%</strong> complete</span>

          <span style="color:#64748b;">Schedule Slip:</span>
          <span style="color:${task.varianceDays > 0 ? '#dc2626' : (task.varianceDays < 0 ? '#2563eb' : '#059669')}; font-weight:600;">
            ${task.varianceDays > 0 ? `+${task.varianceDays} days delayed` : (task.varianceDays < 0 ? `${task.varianceDays} days ahead` : 'On track (0 days)')}
          </span>

          <span style="color:#64748b;">Total Float:</span>
          <span>${task.totalFloat !== undefined ? task.totalFloat + ' working days' : 'N/A'}</span>

          <span style="color:#64748b;">Predecessors:</span>
          <span>${task.predecessors || 'None (root)'}</span>
        </div>
      `;

      this.tooltip.style.display = 'block';
      this.moveTooltip(e);
    }

    moveTooltip(e) {
      if (!this.tooltip) return;
      const x = e.clientX + 16;
      const y = e.clientY + 16;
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
      const printDayWidth = Math.max(0.5, (targetWidth - 30) / totalDays);
      const totalWidth = targetWidth;
      const totalHeight = HEADER_HEIGHT + Math.max(1, visibleTasks.length) * ROW_HEIGHT + 30;

      const printSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      printSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      printSvg.setAttribute('width', '100%');
      printSvg.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`);
      printSvg.style.maxWidth = '100%';
      printSvg.style.height = 'auto';
      printSvg.style.display = 'block';

      // Save state
      const origDayWidth = this.dayWidth;
      const origSvg = this.svg;

      this.dayWidth = printDayWidth;
      this.svg = printSvg;

      // Defs (Arrow markers & diagonal stripe pattern)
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
      printSvg.appendChild(defs);

      // Render layers into printSvg
      this.renderGrid(totalWidth, totalHeight, visibleTasks);
      this.renderHeader(totalWidth);
      this.renderTodayLine(totalHeight);
      this.renderDependencyLines(visibleTasks);
      this.renderTaskBars(visibleTasks);

      // Restore state
      this.dayWidth = origDayWidth;
      this.svg = origSvg;

      return printSvg;
    }
  }

  return GanttChart;
});
