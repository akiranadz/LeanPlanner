/**
 * LeanPlanner - Interactive WBS Spreadsheet Table Component
 * Clean, high-contrast light theme engineered for corporate & engineering workflows.
 * Features a pinned top WBS authoring toolbar, contextual row insertion, row reordering,
 * column visibility toggle, row density presets, and focus preservation on edit.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WBSTableComponent = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function defaultGetVisibleTasks(tasks) {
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

  function getVisibleTasks(tasks) {
    if (typeof SchedulerEngine !== 'undefined' && SchedulerEngine.getVisibleTasks) {
      return SchedulerEngine.getVisibleTasks(tasks);
    }
    return defaultGetVisibleTasks(tasks);
  }

  const DENSITY_ROW_HEIGHTS = {
    compact: 36,
    standard: 44,
    comfortable: 54
  };
  const VIRTUAL_THRESHOLD = 80;
  const VIRTUAL_OVERSCAN = 10;

  function computeVirtualWindow(totalRows, scrollTop, viewportHeight, rowHeight, overscan = VIRTUAL_OVERSCAN, threshold = VIRTUAL_THRESHOLD) {
    if (!totalRows || totalRows <= 0) {
      return { startIndex: 0, endIndex: 0, topSpacer: 0, bottomSpacer: 0, isVirtualized: false };
    }
    if (totalRows <= threshold || !viewportHeight || viewportHeight <= 0) {
      return { startIndex: 0, endIndex: totalRows, topSpacer: 0, bottomSpacer: 0, isVirtualized: false };
    }
    const safeRowHeight = Math.max(20, rowHeight || DENSITY_ROW_HEIGHTS.standard);
    const firstVisible = Math.max(0, Math.floor(Math.max(0, scrollTop || 0) / safeRowHeight));
    const visibleCount = Math.ceil(viewportHeight / safeRowHeight);
    const startIndex = Math.max(0, firstVisible - overscan);
    const endIndex = Math.min(totalRows, firstVisible + visibleCount + overscan);
    return {
      startIndex,
      endIndex,
      topSpacer: startIndex * safeRowHeight,
      bottomSpacer: (totalRows - endIndex) * safeRowHeight,
      isVirtualized: true
    };
  }

  const COLUMN_DEFS = [
    { key: 'rowNum',    label: '#',            width: 52,  locked: true,  group: 'Structure' },
    { key: 'type',      label: 'Type',         width: 32,  locked: false, group: 'Controls' },
    { key: 'name',      label: 'Task Name',    width: 240, locked: true,  group: 'Structure' },
    { key: 'dur',       label: 'Duration',     width: 46,  locked: false, group: 'Schedule & Baseline' },
    { key: 'pred',      label: 'Predecessors', width: 56,  locked: false, group: 'Schedule & Baseline' },
    { key: 'planStart', label: 'Plan Start',   width: 116, locked: false, group: 'Schedule & Baseline' },
    { key: 'planEnd',   label: 'Plan End',     width: 116, locked: false, group: 'Schedule & Baseline' },
    { key: 'actStart',  label: 'Actual Start', width: 116, locked: false, group: 'Tracking & CPM' },
    { key: 'actEnd',    label: 'Actual End',   width: 116, locked: false, group: 'Tracking & CPM' },
    { key: 'pct',       label: '% Done',       width: 48,  locked: false, group: 'Tracking & CPM' },
    { key: 'slip',      label: 'Slip',         width: 58,  locked: false, group: 'Tracking & CPM' },
    { key: 'float',     label: 'Float',        width: 62,  locked: false, group: 'Tracking & CPM' },
    { key: 'actions',   label: 'Actions',      width: 128, locked: false, group: 'Controls' }
  ];

  const DRAG_GRIP_SVG = `<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
    <circle cx="3" cy="3" r="1.15"/><circle cx="7" cy="3" r="1.15"/>
    <circle cx="3" cy="7" r="1.15"/><circle cx="7" cy="7" r="1.15"/>
    <circle cx="3" cy="11" r="1.15"/><circle cx="7" cy="11" r="1.15"/>
  </svg>`;

  function getSubtreeEndIndex(tasks, startIdx) {
    const startTask = tasks[startIdx];
    let endIdx = startIdx + 1;
    if (startTask && startTask.isSummary) {
      const baseLevel = startTask.level || 0;
      while (endIdx < tasks.length && (tasks[endIdx].level || 0) > baseLevel) {
        endIdx++;
      }
    }
    return endIdx;
  }

  function reorderTasks(tasks, sourceId, targetId, position) {
    if (!Array.isArray(tasks) || !sourceId || !targetId || sourceId === targetId) return null;
    if (position !== 'before' && position !== 'after') return null;

    const sourceIdx = tasks.findIndex(t => t.id === sourceId);
    const targetIdx = tasks.findIndex(t => t.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1) return null;

    const blockEnd = getSubtreeEndIndex(tasks, sourceIdx);
    if (targetIdx >= sourceIdx && targetIdx < blockEnd) return null;

    let rawInsertIdx = position === 'before' ? targetIdx : targetIdx + 1;
    if (position === 'after') {
      const targetTask = tasks[targetIdx];
      if (targetTask.isSummary && targetTask.collapsed) {
        rawInsertIdx = getSubtreeEndIndex(tasks, targetIdx);
      }
    }

    if (rawInsertIdx >= sourceIdx && rawInsertIdx <= blockEnd) return null;

    const nextTasks = tasks.slice();
    const blockLen = blockEnd - sourceIdx;
    const movedBlock = nextTasks.splice(sourceIdx, blockLen);
    const adjustedInsertIdx = sourceIdx < rawInsertIdx ? rawInsertIdx - blockLen : rawInsertIdx;
    nextTasks.splice(adjustedInsertIdx, 0, ...movedBlock);

    return {
      tasks: nextTasks,
      movedCount: blockLen,
      insertIdx: adjustedInsertIdx
    };
  }

  const TOGGLEABLE_COLUMNS = COLUMN_DEFS.filter(col => !col.locked);
  const TOGGLEABLE_KEYS = TOGGLEABLE_COLUMNS.map(col => col.key);
  const TOGGLEABLE_KEY_SET = new Set(TOGGLEABLE_KEYS);
  const COLUMN_GROUPS = ['Schedule & Baseline', 'Tracking & CPM', 'Controls'];

  const COLUMN_PRESETS = {
    all: TOGGLEABLE_KEYS.slice(),
    core: ['type', 'dur', 'pred', 'planStart', 'planEnd', 'pct', 'actions'],
    tracking: ['type', 'planStart', 'planEnd', 'actStart', 'actEnd', 'pct', 'slip', 'float'],
    minimal: ['dur', 'planStart', 'planEnd', 'pct']
  };

  class WBSTable {
    constructor(containerId, options) {
      this.container = typeof containerId === 'string' && typeof document !== 'undefined'
        ? document.getElementById(containerId)
        : containerId;
      this.options = Object.assign({
        onTaskChange: null,
        onAddTask: null,
        onDeleteTask: null,
        onRowSelect: null,
        onIndentTask: null,
        onOutdentTask: null,
        onMoveTask: null,
        onReorderTask: null,
        onToggleCollapse: null,
        onDensityChange: null,
        onColumnsChange: null
      }, options);

      this.tasks = [];
      this.visibleTasks = [];
      this.taskById = new Map();
      this.taskIndexById = new Map();
      this.selectedTaskId = null;
      this.density = 'standard';
      this.rowHeight = DENSITY_ROW_HEIGHTS.standard;
      this.visibleColumns = new Set(TOGGLEABLE_KEYS);
      this.isColumnMenuOpen = false;
      this.draggedTaskId = null;
      this.draggedRowNode = null;
      this.draggedSubtreeIds = new Set();
      this.dropTargetTaskId = null;
      this.dropPosition = null;
      this.virtualRange = { startIndex: 0, endIndex: 0, topSpacer: 0, bottomSpacer: 0, isVirtualized: false };
      this.virtualScrollRaf = null;
      this.initDOM();
    }

    buildColumnMenuMarkup() {
      const groupsMarkup = COLUMN_GROUPS.map(groupName => {
        const items = TOGGLEABLE_COLUMNS.filter(col => col.group === groupName);
        const checkboxes = items.map(col => `
          <label class="col-filter-option">
            <input type="checkbox" class="col-filter-checkbox" data-col-key="${col.key}" checked />
            <span>${col.label}</span>
          </label>
        `).join('');
        return `
          <div class="col-filter-group">
            <div class="col-filter-group-title">${groupName}</div>
            <div class="col-filter-grid">${checkboxes}</div>
          </div>
        `;
      }).join('');

      return `
        <div class="col-filter-menu" role="dialog" aria-label="Filter visible WBS columns" hidden>
          <div class="col-filter-header">
            <span class="col-filter-title">Visible Columns</span>
            <button type="button" class="col-filter-reset" disabled>Reset All</button>
          </div>
          <div class="col-filter-presets" role="group" aria-label="Column presets">
            <button type="button" class="col-preset-btn is-active" data-col-preset="all">All</button>
            <button type="button" class="col-preset-btn" data-col-preset="core">Core</button>
            <button type="button" class="col-preset-btn" data-col-preset="tracking">Tracking</button>
            <button type="button" class="col-preset-btn" data-col-preset="minimal">Minimal</button>
          </div>
          <div class="col-filter-body">${groupsMarkup}</div>
          <div class="col-filter-footer"># and Task Name are always shown</div>
        </div>
      `;
    }

    initDOM() {
      if (!this.container) return;
      this.container.innerHTML = `
        <div class="wbs-toolbar">
          <div class="wbs-toolbar-left">
            <button class="btn btn-accent btn-add-task" title="Add Task below selected row or at end (Alt+N)">+ Task</button>
            <button class="btn btn-milestone btn-add-milestone" title="Add Milestone below selected row or at end (Alt+M)">◆ Milestone</button>
            <button class="btn btn-add-summary" title="Add Summary Section (Alt+S)">+ Section</button>
            <span class="insert-context-pill" id="wbs-insert-context" style="display:none;">
              <span class="insert-context-text"></span>
              <button type="button" class="btn-clear-selection" title="Clear selection (append to end)">×</button>
            </span>
          </div>
          <div class="wbs-toolbar-right">
            <button type="button" class="btn btn-col-filter" aria-haspopup="true" aria-expanded="false" title="Filter visible WBS columns">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="2"/>
                <line x1="9" y1="4" x2="9" y2="20"/>
                <line x1="15" y1="4" x2="15" y2="20"/>
              </svg>
              <span>Columns</span>
              <span class="col-filter-badge" hidden></span>
              <span class="col-filter-caret" aria-hidden="true">▾</span>
            </button>
            <div class="btn-group density-group" role="group" aria-label="Row density">
              <button class="btn btn-density" data-density="compact" title="Compact rows (36px)">S</button>
              <button class="btn btn-density is-active" data-density="standard" title="Standard rows (44px)">M</button>
              <button class="btn btn-density" data-density="comfortable" title="Comfortable rows (54px)">L</button>
            </div>
          </div>
        </div>
        ${this.buildColumnMenuMarkup()}
        <div class="wbs-table-wrapper">
          <table class="wbs-table">
            <thead class="wbs-thead">
              <tr>
                <th class="wbs-th wbs-th-center col-rowNum" style="width:52px;">#</th>
                <th class="wbs-th wbs-th-center col-type" style="width:32px;">Type</th>
                <th class="wbs-th col-name" style="width:240px; padding:0 8px;">Task Name</th>
                <th class="wbs-th wbs-th-center col-dur" style="width:46px;" title="Planned Duration in working days">Dur</th>
                <th class="wbs-th col-pred" style="width:56px;" title="Predecessors (e.g. 1, 2FS+1)">Pred</th>
                <th class="wbs-th col-planStart" style="width:116px;" title="Planned Start Date">Plan Start</th>
                <th class="wbs-th col-planEnd" style="width:116px;" title="Planned Finish Date">Plan End</th>
                <th class="wbs-th col-actStart" style="width:116px;" title="Actual Start Date">Act Start</th>
                <th class="wbs-th col-actEnd" style="width:116px;" title="Actual Finish Date">Act End</th>
                <th class="wbs-th wbs-th-center col-pct" style="width:48px;" title="Percent Complete (0-100%)">% Done</th>
                <th class="wbs-th wbs-th-center col-slip" style="width:58px;" title="Schedule Variance in Days">Slip</th>
                <th class="wbs-th wbs-th-center col-float" style="width:62px;" title="CPM Total Float in Days">Float</th>
                <th class="wbs-th wbs-th-center col-actions" style="width:128px;">Actions</th>
              </tr>
            </thead>
            <tbody class="wbs-tbody"></tbody>
          </table>
          <div class="wbs-bottom-spacer" aria-hidden="true"></div>
        </div>
      `;

      this.wrapper = this.container.querySelector('.wbs-table-wrapper');
      this.table = this.container.querySelector('.wbs-table');
      this.tbody = this.container.querySelector('.wbs-tbody');
      this.insertContextEl = this.container.querySelector('#wbs-insert-context');
      this.insertContextText = this.container.querySelector('.insert-context-text');
      this.btnColFilter = this.container.querySelector('.btn-col-filter');
      this.colFilterBadge = this.container.querySelector('.col-filter-badge');
      this.colFilterMenu = this.container.querySelector('.col-filter-menu');
      this.colFilterResetBtn = this.container.querySelector('.col-filter-reset');

      const addBtns = [
        ['.btn-add-task', 'task'],
        ['.btn-add-milestone', 'milestone'],
        ['.btn-add-summary', 'summary']
      ];
      addBtns.forEach(([sel, type]) => {
        const btn = this.container.querySelector(sel);
        if (btn) {
          btn.addEventListener('click', () => {
            if (this.options.onAddTask) this.options.onAddTask(type, this.selectedTaskId);
          });
        }
      });

      const clearSelBtn = this.container.querySelector('.btn-clear-selection');
      if (clearSelBtn) {
        clearSelBtn.addEventListener('click', () => this.setSelectedTask(null));
      }

      this.bindColumnFilterEvents();
      this.bindRowDragEvents();
      this.bindDelegatedTableEvents();
      this.bindVirtualScrollEvents();

      const densityBtns = this.container.querySelectorAll('.btn-density');
      densityBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.density;
          this.setDensity(mode);
          if (this.options.onDensityChange) this.options.onDensityChange(mode);
        });
      });

      this.applyColumnVisibility();
    }

    bindVirtualScrollEvents() {
      if (!this.wrapper) return;

      const scheduleWindowSync = () => {
        if (this.visibleTasks.length <= VIRTUAL_THRESHOLD) return;
        if (this.virtualScrollRaf) return;
        this.virtualScrollRaf = requestAnimationFrame(() => {
          this.virtualScrollRaf = null;
          this.renderWindow(false);
        });
      };

      this.wrapper.addEventListener('scroll', scheduleWindowSync, { passive: true });
      if (typeof window !== 'undefined') {
        window.addEventListener('resize', scheduleWindowSync, { passive: true });
      }
    }

    bindDelegatedTableEvents() {
      if (!this.tbody) return;

      this.tbody.addEventListener('click', (e) => {
        const row = e.target.closest('tr.wbs-row[data-task-id]');
        if (!row) return;
        const taskId = row.dataset.taskId;
        const task = this.taskById.get(taskId);
        if (!task) return;

        const btn = e.target.closest('button');
        if (btn) {
          if (btn.classList.contains('btn-toggle-collapse')) {
            e.stopPropagation();
            if (this.options.onToggleCollapse) this.options.onToggleCollapse(taskId);
            return;
          }
          if (btn.classList.contains('btn-toggle-type')) {
            e.stopPropagation();
            task.type = task.type === 'milestone' ? 'task' : 'milestone';
            task.plannedDuration = task.type === 'milestone' ? 0 : (task.plannedDuration === 0 ? 1 : task.plannedDuration);
            this.notifyChange();
            return;
          }
          if (btn.classList.contains('btn-insert-below')) {
            e.stopPropagation();
            if (this.options.onAddTask) this.options.onAddTask('task', taskId);
            return;
          }
          if (btn.classList.contains('btn-move-up')) {
            e.stopPropagation();
            if (this.options.onMoveTask) this.options.onMoveTask(taskId, -1);
            return;
          }
          if (btn.classList.contains('btn-move-down')) {
            e.stopPropagation();
            if (this.options.onMoveTask) this.options.onMoveTask(taskId, 1);
            return;
          }
          if (btn.classList.contains('btn-outdent-row')) {
            e.stopPropagation();
            if (this.options.onOutdentTask) this.options.onOutdentTask(taskId);
            return;
          }
          if (btn.classList.contains('btn-indent-row')) {
            e.stopPropagation();
            if (this.options.onIndentTask) this.options.onIndentTask(taskId);
            return;
          }
          if (btn.classList.contains('btn-delete-row')) {
            e.stopPropagation();
            if (this.options.onDeleteTask) this.options.onDeleteTask(taskId);
            return;
          }
        }

        if (this.selectedTaskId !== taskId) {
          this.setSelectedTask(taskId);
        }
      });

      this.tbody.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && e.target.classList.contains('task-name-input')) {
          e.preventDefault();
          e.target.blur();
        }
      });

      this.tbody.addEventListener('change', (e) => {
        const target = e.target;
        const row = target.closest('tr.wbs-row[data-task-id]');
        if (!row) return;
        const task = this.taskById.get(row.dataset.taskId);
        if (!task) return;

        if (target.classList.contains('task-name-input')) {
          task.name = target.value.trim() || (task.isSummary ? 'Untitled Section' : 'Untitled Task');
          this.notifyChange();
        } else if (target.classList.contains('task-dur-input')) {
          const val = parseInt(target.value, 10);
          task.plannedDuration = isNaN(val) ? 1 : Math.max(0, val);
          if (task.plannedStart && typeof CalendarEngine !== 'undefined') {
            task.plannedFinish = CalendarEngine.calculateFinishDate(task.plannedStart, task.plannedDuration, this.calendarType || '5-day');
          }
          this.notifyChange();
        } else if (target.classList.contains('task-pred-input')) {
          task.predecessors = target.value.trim();
          this.notifyChange();
        } else if (target.classList.contains('task-pstart-input')) {
          task.plannedStart = target.value;
          if (task.plannedFinish && typeof CalendarEngine !== 'undefined') {
            if (task.plannedFinish >= task.plannedStart) {
              const workDays = CalendarEngine.countWorkDays(task.plannedStart, task.plannedFinish, this.calendarType || '5-day');
              task.plannedDuration = task.type === 'milestone' ? 0 : Math.max(1, workDays);
            } else {
              task.plannedFinish = task.plannedStart;
              task.plannedDuration = task.type === 'milestone' ? 0 : 1;
            }
          }
          this.notifyChange();
        } else if (target.classList.contains('task-pfinish-input')) {
          const newFinish = target.value;
          if (newFinish) {
            task.plannedFinish = newFinish;
            if (task.plannedStart && typeof CalendarEngine !== 'undefined') {
              if (newFinish < task.plannedStart) {
                task.plannedStart = newFinish;
                task.plannedDuration = task.type === 'milestone' ? 0 : 1;
              } else {
                const workDays = CalendarEngine.countWorkDays(task.plannedStart, newFinish, this.calendarType || '5-day');
                task.plannedDuration = task.type === 'milestone' ? 0 : Math.max(1, workDays);
              }
            }
          }
          this.notifyChange();
        } else if (target.classList.contains('task-astart-input')) {
          task.actualStart = target.value || null;
          if (task.actualStart && (!task.percentComplete || task.percentComplete === 0)) {
            task.percentComplete = 10;
          }
          this.notifyChange();
        } else if (target.classList.contains('task-afinish-input')) {
          task.actualFinish = target.value || null;
          if (task.actualFinish) task.percentComplete = 100;
          this.notifyChange();
        } else if (target.classList.contains('task-pct-input')) {
          const val = parseInt(target.value, 10);
          task.percentComplete = isNaN(val) ? 0 : Math.min(100, Math.max(0, val));
          this.notifyChange();
        }
      });
    }

    bindRowDragEvents() {
      if (!this.tbody) return;

      this.tbody.addEventListener('dragstart', (e) => {
        const handle = e.target.closest('.wbs-drag-handle');
        if (!handle) {
          e.preventDefault();
          return;
        }
        const row = handle.closest('tr.wbs-row[data-task-id]');
        if (!row) return;

        const taskId = row.dataset.taskId;
        const sourceIdx = this.tasks.findIndex(t => t.id === taskId);
        if (sourceIdx === -1) return;

        this.draggedTaskId = taskId;
        this.draggedRowNode = row;
        this.draggedSubtreeIds = new Set();
        const blockEnd = getSubtreeEndIndex(this.tasks, sourceIdx);
        for (let i = sourceIdx; i < blockEnd; i++) {
          this.draggedSubtreeIds.add(this.tasks[i].id);
        }

        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', taskId);
          if (typeof e.dataTransfer.setDragImage === 'function') {
            e.dataTransfer.setDragImage(row, 24, Math.round(row.offsetHeight / 2));
          }
        }

        requestAnimationFrame(() => {
          if (!this.tbody || this.draggedTaskId !== taskId) return;
          this.tbody.querySelectorAll('tr.wbs-row').forEach(tr => {
            if (this.draggedSubtreeIds.has(tr.dataset.taskId)) {
              tr.classList.add('is-dragging');
            }
          });
        });
      });

      this.tbody.addEventListener('dragover', (e) => {
        if (!this.draggedTaskId) return;
        const targetRow = e.target.closest('tr.wbs-row[data-task-id]');
        if (!targetRow) return;

        const targetId = targetRow.dataset.taskId;
        if (this.draggedSubtreeIds.has(targetId)) {
          this.clearDropIndicator();
          return;
        }

        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

        if (this.wrapper) {
          const wrapRect = this.wrapper.getBoundingClientRect();
          const edgeZone = 42;
          if (e.clientY < wrapRect.top + edgeZone) {
            this.wrapper.scrollTop -= 12;
          } else if (e.clientY > wrapRect.bottom - edgeZone) {
            this.wrapper.scrollTop += 12;
          }
        }

        const rect = targetRow.getBoundingClientRect();
        const position = (e.clientY - rect.top) < (rect.height / 2) ? 'before' : 'after';

        if (this.dropTargetTaskId !== targetId || this.dropPosition !== position) {
          this.clearDropIndicator();
          this.dropTargetTaskId = targetId;
          this.dropPosition = position;
          targetRow.classList.add(position === 'before' ? 'drag-over-before' : 'drag-over-after');
        }
      });

      this.tbody.addEventListener('dragleave', (e) => {
        if (!this.draggedTaskId) return;
        if (!this.tbody.contains(e.relatedTarget)) {
          this.clearDropIndicator();
        }
      });

      this.tbody.addEventListener('drop', (e) => {
        if (!this.draggedTaskId) return;
        e.preventDefault();

        const sourceId = this.draggedTaskId;
        let targetId = this.dropTargetTaskId;
        let position = this.dropPosition;

        if (!targetId) {
          const targetRow = e.target.closest('tr.wbs-row[data-task-id]');
          if (targetRow && !this.draggedSubtreeIds.has(targetRow.dataset.taskId)) {
            targetId = targetRow.dataset.taskId;
            const rect = targetRow.getBoundingClientRect();
            position = (e.clientY - rect.top) < (rect.height / 2) ? 'before' : 'after';
          }
        }

        this.clearDragState();

        if (sourceId && targetId && position && this.options.onReorderTask) {
          this.options.onReorderTask(sourceId, targetId, position);
        }
      });

      this.tbody.addEventListener('dragend', () => {
        this.clearDragState();
      });
    }

    clearDropIndicator() {
      if (this.tbody) {
        this.tbody.querySelectorAll('.drag-over-before, .drag-over-after').forEach(tr => {
          tr.classList.remove('drag-over-before', 'drag-over-after');
        });
      }
      this.dropTargetTaskId = null;
      this.dropPosition = null;
    }

    clearDragState() {
      this.clearDropIndicator();
      if (this.tbody) {
        this.tbody.querySelectorAll('.is-dragging').forEach(tr => {
          tr.classList.remove('is-dragging');
        });
      }
      if (this.draggedRowNode) {
        this.draggedRowNode.style.display = '';
        this.draggedRowNode = null;
      }
      this.draggedTaskId = null;
      this.draggedSubtreeIds = new Set();
    }

    bindColumnFilterEvents() {
      if (!this.btnColFilter || !this.colFilterMenu) return;

      this.btnColFilter.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleColumnMenu();
      });

      this.colFilterMenu.addEventListener('click', (e) => {
        e.stopPropagation();
      });

      this.colFilterMenu.querySelectorAll('.col-filter-checkbox').forEach(cb => {
        cb.addEventListener('change', () => {
          this.toggleColumn(cb.dataset.colKey);
        });
      });

      this.colFilterMenu.querySelectorAll('.col-preset-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          this.applyColumnPreset(btn.dataset.colPreset);
        });
      });

      if (this.colFilterResetBtn) {
        this.colFilterResetBtn.addEventListener('click', () => {
          this.applyColumnPreset('all');
        });
      }

      if (typeof document !== 'undefined') {
        document.addEventListener('click', (e) => {
          if (!this.isColumnMenuOpen) return;
          if (!this.colFilterMenu.contains(e.target) && !this.btnColFilter.contains(e.target)) {
            this.closeColumnMenu();
          }
        });

        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && this.isColumnMenuOpen) {
            this.closeColumnMenu();
            this.btnColFilter.focus();
          }
        });
      }

      if (typeof window !== 'undefined') {
        window.addEventListener('resize', () => {
          if (this.isColumnMenuOpen) this.positionColumnMenu();
        });
      }
    }

    toggleColumnMenu() {
      if (this.isColumnMenuOpen) {
        this.closeColumnMenu();
      } else {
        this.openColumnMenu();
      }
    }

    openColumnMenu() {
      if (!this.colFilterMenu || !this.btnColFilter) return;
      this.isColumnMenuOpen = true;
      this.colFilterMenu.hidden = false;
      this.btnColFilter.setAttribute('aria-expanded', 'true');
      this.btnColFilter.classList.add('is-open');
      this.positionColumnMenu();
    }

    closeColumnMenu() {
      if (!this.colFilterMenu || !this.btnColFilter) return;
      this.isColumnMenuOpen = false;
      this.colFilterMenu.hidden = true;
      this.btnColFilter.setAttribute('aria-expanded', 'false');
      this.btnColFilter.classList.remove('is-open');
    }

    positionColumnMenu() {
      if (!this.colFilterMenu || !this.btnColFilter || typeof window === 'undefined') return;
      const rect = this.btnColFilter.getBoundingClientRect();
      const menuRect = this.colFilterMenu.getBoundingClientRect();
      const menuWidth = menuRect.width || 276;
      const menuHeight = menuRect.height || 260;

      let left = rect.right - menuWidth;
      left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));

      let top = rect.bottom + 5;
      if (top + menuHeight > window.innerHeight - 8) {
        top = Math.max(8, rect.top - menuHeight - 5);
      }

      this.colFilterMenu.style.left = `${Math.round(left)}px`;
      this.colFilterMenu.style.top = `${Math.round(top)}px`;
    }

    getVisibleColumns() {
      return TOGGLEABLE_KEYS.filter(key => this.visibleColumns.has(key));
    }

    setVisibleColumns(keys, notify = false) {
      if (!Array.isArray(keys)) return;
      const next = new Set();
      keys.forEach(key => {
        if (TOGGLEABLE_KEY_SET.has(key)) next.add(key);
      });
      this.visibleColumns = next;
      this.applyColumnVisibility();
      if (notify && this.options.onColumnsChange) {
        this.options.onColumnsChange(this.getVisibleColumns());
      }
    }

    toggleColumn(key) {
      if (!TOGGLEABLE_KEY_SET.has(key)) return;
      if (this.visibleColumns.has(key)) {
        this.visibleColumns.delete(key);
      } else {
        this.visibleColumns.add(key);
      }
      this.applyColumnVisibility();
      if (this.options.onColumnsChange) {
        this.options.onColumnsChange(this.getVisibleColumns());
      }
    }

    applyColumnPreset(presetName) {
      const preset = COLUMN_PRESETS[presetName];
      if (!preset) return;
      this.setVisibleColumns(preset, true);
    }

    getActiveColumnPreset() {
      const names = Object.keys(COLUMN_PRESETS);
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const preset = COLUMN_PRESETS[name];
        if (preset.length === this.visibleColumns.size && preset.every(k => this.visibleColumns.has(k))) {
          return name;
        }
      }
      return 'custom';
    }

    computeTableMinWidth() {
      return COLUMN_DEFS.reduce((sum, col) => {
        if (col.locked || this.visibleColumns.has(col.key)) {
          return sum + col.width;
        }
        return sum;
      }, 0);
    }

    getVisibleColumnCount() {
      return COLUMN_DEFS.filter(col => col.locked || this.visibleColumns.has(col.key)).length;
    }

    applyColumnVisibility() {
      if (this.wrapper) {
        TOGGLEABLE_KEYS.forEach(key => {
          this.wrapper.classList.toggle(`hide-col-${key}`, !this.visibleColumns.has(key));
        });
      }
      if (this.table) {
        this.table.style.minWidth = `${this.computeTableMinWidth()}px`;
      }
      if (this.tbody) {
        const colCount = this.getVisibleColumnCount();
        this.tbody.querySelectorAll('.wbs-empty-cell, .wbs-virtual-spacer td').forEach(cell => {
          cell.colSpan = colCount;
        });
      }
      this.updateColumnFilterUI();
    }

    updateColumnFilterUI() {
      const shownCount = this.visibleColumns.size;
      const totalCount = TOGGLEABLE_KEYS.length;
      const isFiltered = shownCount < totalCount;
      const activePreset = this.getActiveColumnPreset();

      if (this.btnColFilter) {
        this.btnColFilter.classList.toggle('has-filter', isFiltered);
        this.btnColFilter.title = isFiltered
          ? `Filter visible WBS columns (${shownCount} of ${totalCount} optional columns shown)`
          : 'Filter visible WBS columns (All columns shown)';
      }

      if (this.colFilterBadge) {
        this.colFilterBadge.hidden = !isFiltered;
        this.colFilterBadge.textContent = `${shownCount}/${totalCount}`;
      }

      if (this.colFilterResetBtn) {
        this.colFilterResetBtn.disabled = !isFiltered;
      }

      if (this.colFilterMenu) {
        this.colFilterMenu.querySelectorAll('.col-filter-checkbox').forEach(cb => {
          cb.checked = this.visibleColumns.has(cb.dataset.colKey);
        });
        this.colFilterMenu.querySelectorAll('.col-preset-btn').forEach(btn => {
          btn.classList.toggle('is-active', btn.dataset.colPreset === activePreset);
        });
      }
    }

    setDensity(mode) {
      this.density = mode || 'standard';
      this.rowHeight = DENSITY_ROW_HEIGHTS[this.density] || DENSITY_ROW_HEIGHTS.standard;
      if (!this.container) return;
      this.container.querySelectorAll('.btn-density').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.density === this.density);
      });
      if (this.visibleTasks.length > VIRTUAL_THRESHOLD) {
        this.renderWindow(true);
      }
    }

    setSelectedTask(taskId) {
      this.selectedTaskId = taskId || null;
      this.updateSelectionUI();
      if (this.options.onRowSelect) this.options.onRowSelect(this.selectedTaskId);
    }

    updateSelectionUI() {
      if (!this.tbody) return;
      const selectedTask = this.selectedTaskId ? this.taskById.get(this.selectedTaskId) : null;
      if (!selectedTask) {
        this.selectedTaskId = null;
      }

      this.tbody.querySelectorAll('tr.wbs-row').forEach(tr => {
        const isMatch = tr.dataset.taskId === this.selectedTaskId;
        if (tr.classList.contains('wbs-row-task')) {
          tr.classList.toggle('selected', isMatch);
        } else {
          tr.classList.toggle('is-summary-selected', isMatch);
        }
      });

      if (this.insertContextEl && this.insertContextText) {
        if (selectedTask) {
          this.insertContextText.textContent = `After #${selectedTask.rowNumber || '?'}`;
          this.insertContextEl.style.display = 'inline-flex';
        } else {
          this.insertContextEl.style.display = 'none';
        }
      }
    }

    scrollToTask(taskId, opts = {}) {
      if (!this.tbody || !taskId) return null;
      this.setSelectedTask(taskId);

      const visIdx = this.visibleTasks.findIndex(t => t.id === taskId);
      if (visIdx !== -1 && this.wrapper) {
        const rowTop = visIdx * this.rowHeight;
        const headerHeight = 52;
        const viewH = Math.max(this.rowHeight, (this.wrapper.clientHeight || 400) - headerHeight);
        if (opts.center) {
          this.wrapper.scrollTop = Math.max(0, Math.round(rowTop - (viewH - this.rowHeight) / 2));
        } else {
          const curTop = this.wrapper.scrollTop;
          const rowBottom = rowTop + this.rowHeight;
          if (rowTop < curTop) {
            this.wrapper.scrollTop = rowTop;
          } else if (rowBottom > curTop + viewH) {
            this.wrapper.scrollTop = Math.max(0, rowBottom - viewH);
          }
        }
        if (this.visibleTasks.length > VIRTUAL_THRESHOLD) {
          this.renderWindow(true);
        }
      }

      const row = this.tbody.querySelector(`tr.wbs-row[data-task-id="${taskId}"]`);
      if (!row) return null;

      if (!this.virtualRange.isVirtualized) {
        row.scrollIntoView({ behavior: opts.smooth ? 'smooth' : 'auto', block: opts.center ? 'center' : 'nearest' });
      }

      if (opts.focusName) {
        const nameInput = row.querySelector('.task-name-input');
        if (nameInput) {
          nameInput.focus({ preventScroll: true });
          nameInput.select();
        }
      }

      if (opts.highlight) {
        row.style.outline = '2px solid #2563eb';
        setTimeout(() => { row.style.outline = ''; }, 1400);
      }
      return row;
    }

    scrollToAndFocusTask(taskId) {
      this.scrollToTask(taskId, { focusName: true });
    }

    captureFocusState() {
      const active = document.activeElement;
      if (!active || !this.tbody || !this.tbody.contains(active)) return null;
      const row = active.closest('tr[data-task-id]');
      if (!row) return null;
      const fieldClasses = [
        'task-name-input', 'task-dur-input', 'task-pred-input',
        'task-pstart-input', 'task-pfinish-input', 'task-astart-input',
        'task-afinish-input', 'task-pct-input'
      ];
      const fieldClass = fieldClasses.find(cls => active.classList.contains(cls));
      return fieldClass ? { taskId: row.dataset.taskId, fieldClass } : null;
    }

    restoreFocusState(focusState) {
      if (!focusState || !this.tbody) return;
      const row = this.tbody.querySelector(`tr[data-task-id="${focusState.taskId}"]`);
      if (!row) return;
      const input = row.querySelector(`.${focusState.fieldClass}`);
      if (input && !input.disabled) input.focus({ preventScroll: true });
    }

    updateData(tasks, calendarType) {
      this.tasks = tasks || [];
      this.taskById = new Map();
      this.taskIndexById = new Map();
      for (let i = 0; i < this.tasks.length; i++) {
        const t = this.tasks[i];
        this.taskById.set(t.id, t);
        this.taskIndexById.set(t.id, i);
      }
      this.calendarType = calendarType || '5-day';
      this.render();
    }

    createRowElement(task, index, lastTaskIdx) {
      const row = document.createElement('tr');
      row.dataset.taskId = task.id;
      row.className = 'wbs-row';

      const taskIdx = this.taskIndexById.has(task.id) ? this.taskIndexById.get(task.id) : index;
      const isFirst = taskIdx <= 0;
      const isLast = taskIdx >= lastTaskIdx;

      let varianceBadge = '<span style="color:#94a3b8;">-</span>';
      if (task.varianceDays > 0) {
        varianceBadge = `<span class="wbs-badge wbs-badge-pos">+${task.varianceDays}d</span>`;
      } else if (task.varianceDays < 0) {
        varianceBadge = `<span class="wbs-badge wbs-badge-neg">${task.varianceDays}d</span>`;
      } else if (task.percentComplete === 100 || task.actualStart) {
        varianceBadge = `<span class="wbs-badge wbs-badge-zero">0d</span>`;
      }

      const floatBadge = task.isCritical
        ? '<span class="wbs-badge wbs-badge-crit">0d CRIT</span>'
        : `<span class="wbs-badge-float">${task.totalFloat !== undefined ? task.totalFloat + 'd' : '-'}</span>`;

      const lvl = task.level || 0;
      const actionsMarkup = `
        <div class="wbs-actions-cell">
          <button class="btn-insert-below wbs-btn-action wbs-btn-insert" title="${task.isSummary ? 'Add child task inside section' : 'Insert task below'}">+</button>
          <button class="btn-move-up wbs-btn-action" title="Move row up" ${isFirst ? 'disabled' : ''}>↑</button>
          <button class="btn-move-down wbs-btn-action" title="Move row down" ${isLast ? 'disabled' : ''}>↓</button>
          <button class="btn-outdent-row wbs-btn-action" title="Outdent" ${lvl <= 0 ? 'disabled' : ''}>←</button>
          <button class="btn-indent-row wbs-btn-action" title="Indent">→</button>
          <button class="btn-delete-row wbs-btn-action wbs-btn-delete" title="Delete row">×</button>
        </div>
      `;

      const rowNumDisplay = task.rowNumber || index + 1;
      const rowNumCell = `
        <div class="wbs-row-num-cell">
          <span class="wbs-drag-handle" draggable="true" title="Drag to reorder ${task.isSummary ? 'section and child rows' : 'row'}" aria-label="Drag to reorder row">${DRAG_GRIP_SVG}</span>
          <span class="wbs-row-num">${rowNumDisplay}</span>
        </div>
      `;

      if (task.isSummary) {
        const lvlClass = `wbs-row-l${Math.min(3, lvl)}`;
        row.classList.add(lvlClass);
        if (task.isCritical) row.style.borderLeft = '3px solid #dc2626';
        if (task.id === this.selectedTaskId) row.classList.add('is-summary-selected');

        row.innerHTML = `
          <td class="wbs-td col-rowNum" style="font-weight:700;">${rowNumCell}</td>
          <td class="wbs-td wbs-td-center col-type">
            <button class="btn-toggle-collapse wbs-btn-action" title="${task.collapsed ? 'Expand section' : 'Collapse section'}">${task.collapsed ? '▶' : '▼'}</button>
          </td>
          <td class="wbs-td col-name" style="padding-left:${Math.max(6, lvl * 14)}px;">
            <textarea class="wbs-input wbs-name-area task-name-input" rows="2" style="font-weight:700;" title="${this.escapeHtml(task.name)}">${this.escapeHtml(task.name)}</textarea>
          </td>
          <td class="wbs-td wbs-td-center col-dur" style="font-weight:700; font-size:11px;">${task.plannedDuration ? task.plannedDuration + 'd' : '-'}</td>
          <td class="wbs-td wbs-td-center col-pred" style="opacity:0.6; font-size:11px;">-</td>
          <td class="wbs-td col-planStart" style="font-weight:700; font-size:11px;">${task.plannedStart || '-'}</td>
          <td class="wbs-td col-planEnd" style="font-weight:700; font-size:11px;">${task.plannedFinish || '-'}</td>
          <td class="wbs-td col-actStart" style="font-size:11px; opacity:0.9;">${task.actualStart || '-'}</td>
          <td class="wbs-td col-actEnd" style="font-size:11px; opacity:0.9;">${task.actualFinish || '-'}</td>
          <td class="wbs-td wbs-td-center col-pct" style="font-weight:700; font-size:11px;">${task.percentComplete !== undefined ? task.percentComplete + '%' : '0%'}</td>
          <td class="wbs-td wbs-td-center col-slip">${varianceBadge}</td>
          <td class="wbs-td wbs-td-center col-float">${floatBadge}</td>
          <td class="wbs-td wbs-td-center col-actions">${actionsMarkup}</td>
        `;
      } else {
        row.classList.add('wbs-row-task');
        if (index % 2 !== 0) row.classList.add('is-even');
        if (task.isCritical) row.classList.add('is-critical');
        if (task.id === this.selectedTaskId) row.classList.add('selected');

        const treeIndent = lvl > 0 ? Math.max(8, lvl * 14) : 4;
        const treeBranch = lvl > 0 ? '<span style="color:#94a3b8; font-family:monospace; margin-right:4px;">└─</span>' : '';

        row.innerHTML = `
          <td class="wbs-td col-rowNum" style="color:#64748b; font-weight:600;">${rowNumCell}</td>
          <td class="wbs-td wbs-td-center col-type">
            <button class="btn-toggle-type wbs-btn-action" title="Toggle Task / Milestone">
              ${task.type === 'milestone' ? '<span style="color:#7c3aed;">◆</span>' : '<span style="color:#2563eb;">■</span>'}
            </button>
          </td>
          <td class="wbs-td col-name" style="padding-left:${treeIndent}px;">
            <div style="display:flex; align-items:center; width:100%; height:100%;">
              ${treeBranch}
              <textarea class="wbs-input wbs-name-area task-name-input" rows="2" style="flex:1; font-weight:500;" title="${this.escapeHtml(task.name)}">${this.escapeHtml(task.name)}</textarea>
            </div>
          </td>
          <td class="wbs-td wbs-td-center col-dur">
            <input type="number" min="0" max="999" class="wbs-input task-dur-input" value="${task.plannedDuration}" style="width:40px; text-align:center; font-weight:600;" ${task.type === 'milestone' ? 'disabled' : ''} />
          </td>
          <td class="wbs-td col-pred">
            <input type="text" class="wbs-input task-pred-input" value="${this.escapeHtml(task.predecessors || '')}" placeholder="None" style="color:#64748b;" />
          </td>
          <td class="wbs-td col-planStart">
            <input type="date" class="wbs-input wbs-date-input task-pstart-input" value="${task.plannedStart || ''}" />
          </td>
          <td class="wbs-td col-planEnd">
            <input type="date" class="wbs-input wbs-date-input task-pfinish-input" value="${task.plannedFinish || ''}" ${task.type === 'milestone' ? 'disabled' : ''} title="Click to change planned end date" />
          </td>
          <td class="wbs-td col-actStart">
            <input type="date" class="wbs-input wbs-date-input task-astart-input" value="${task.actualStart || ''}" style="color:#059669; font-weight:500;" />
          </td>
          <td class="wbs-td col-actEnd">
            <input type="date" class="wbs-input wbs-date-input task-afinish-input" value="${task.actualFinish || ''}" style="color:#059669; font-weight:500;" />
          </td>
          <td class="wbs-td wbs-td-center col-pct">
            <input type="number" min="0" max="100" class="wbs-input task-pct-input" value="${task.percentComplete || 0}" style="width:40px; text-align:center; font-weight:600;" />
          </td>
          <td class="wbs-td wbs-td-center col-slip">${varianceBadge}</td>
          <td class="wbs-td wbs-td-center col-float">${floatBadge}</td>
          <td class="wbs-td wbs-td-center col-actions">${actionsMarkup}</td>
        `;
      }

      return row;
    }

    createSpacerRow(heightPx, colCount) {
      const tr = document.createElement('tr');
      tr.className = 'wbs-virtual-spacer';
      tr.setAttribute('aria-hidden', 'true');
      const td = document.createElement('td');
      td.colSpan = colCount;
      td.style.height = `${heightPx}px`;
      td.style.padding = '0';
      td.style.border = 'none';
      tr.appendChild(td);
      return tr;
    }

    render() {
      this.visibleTasks = getVisibleTasks(this.tasks);
      this.renderWindow(true);
    }

    renderWindow(force = false) {
      if (!this.tbody) return;

      const visibleTasks = this.visibleTasks;
      const colCount = this.getVisibleColumnCount();

      if (!visibleTasks.length) {
        this.virtualRange = { startIndex: 0, endIndex: 0, topSpacer: 0, bottomSpacer: 0, isVirtualized: false };
        this.tbody.innerHTML = `<tr><td class="wbs-empty-cell" colspan="${colCount}" style="text-align:center; padding:40px 10px; color:#94a3b8; font-style:italic;">No tasks yet. Click "+ Task", "◆ Milestone", or "+ Section" in the toolbar above to begin.</td></tr>`;
        this.updateSelectionUI();
        return;
      }

      const scrollTop = this.wrapper ? this.wrapper.scrollTop : 0;
      const viewportHeight = this.wrapper ? this.wrapper.clientHeight : 0;
      const win = computeVirtualWindow(visibleTasks.length, scrollTop, viewportHeight, this.rowHeight);

      if (!force &&
          win.isVirtualized === this.virtualRange.isVirtualized &&
          win.startIndex === this.virtualRange.startIndex &&
          win.endIndex === this.virtualRange.endIndex) {
        return;
      }

      const focusState = this.captureFocusState();
      this.virtualRange = win;

      const lastTaskIdx = this.tasks.length - 1;
      const fragment = document.createDocumentFragment();

      if (win.topSpacer > 0) {
        fragment.appendChild(this.createSpacerRow(win.topSpacer, colCount));
      }

      let renderedDraggedRow = false;
      for (let i = win.startIndex; i < win.endIndex; i++) {
        const task = visibleTasks[i];
        if (this.draggedRowNode && this.draggedTaskId === task.id) {
          this.draggedRowNode.style.display = '';
          fragment.appendChild(this.draggedRowNode);
          renderedDraggedRow = true;
        } else {
          fragment.appendChild(this.createRowElement(task, i, lastTaskIdx));
        }
      }

      if (this.draggedRowNode && !renderedDraggedRow) {
        this.draggedRowNode.style.display = 'none';
        fragment.appendChild(this.draggedRowNode);
      }

      if (win.bottomSpacer > 0) {
        fragment.appendChild(this.createSpacerRow(win.bottomSpacer, colCount));
      }

      this.tbody.textContent = '';
      this.tbody.appendChild(fragment);

      this.updateSelectionUI();
      this.restoreFocusState(focusState);
    }

    notifyChange() {
      if (this.options.onTaskChange) this.options.onTaskChange(this.tasks);
    }

    escapeHtml(text) {
      if (!text) return '';
      return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
  }

  WBSTable.COLUMN_DEFS = COLUMN_DEFS;
  WBSTable.COLUMN_PRESETS = COLUMN_PRESETS;
  WBSTable.reorderTasks = reorderTasks;
  WBSTable.computeVirtualWindow = computeVirtualWindow;
  WBSTable.VIRTUAL_THRESHOLD = VIRTUAL_THRESHOLD;

  return WBSTable;
});
