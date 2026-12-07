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

  class WBSTable {
    constructor(containerId, options) {
      this.container = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
      this.options = Object.assign({
        onTaskChange: null,
        onAddTask: null,
        onDeleteTask: null,
        onRowSelect: null,
        onIndentTask: null,
        onOutdentTask: null,
        onMoveTask: null,
        onToggleCollapse: null,
        onDensityChange: null
      }, options);

      this.tasks = [];
      this.selectedTaskId = null;
      this.density = 'standard';
      this.coreColsOnly = false;
      this.initDOM();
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
            <button class="btn btn-toggle-cols" title="Toggle between Core columns and All columns (Actuals, Slip, Float)">All Cols</button>
            <div class="btn-group density-group" role="group" aria-label="Row density">
              <button class="btn btn-density" data-density="compact" title="Compact rows (36px)">S</button>
              <button class="btn btn-density is-active" data-density="standard" title="Standard rows (44px)">M</button>
              <button class="btn btn-density" data-density="comfortable" title="Comfortable rows (54px)">L</button>
            </div>
          </div>
        </div>
        <div class="wbs-table-wrapper">
          <table class="wbs-table">
            <thead class="wbs-thead">
              <tr>
                <th class="wbs-th wbs-th-center" style="width:32px;">#</th>
                <th class="wbs-th wbs-th-center" style="width:52px;" title="Auto-generated hierarchical WBS code">WBS</th>
                <th class="wbs-th wbs-th-center" style="width:32px;">Type</th>
                <th class="wbs-th" style="width:230px; padding:0 8px;">Task Name</th>
                <th class="wbs-th wbs-th-center" style="width:46px;" title="Planned Duration in working days">Dur</th>
                <th class="wbs-th" style="width:56px;" title="Predecessors (e.g. 1, 2FS+1)">Pred</th>
                <th class="wbs-th" style="width:116px;" title="Planned Start Date">Plan Start</th>
                <th class="wbs-th" style="width:116px;" title="Planned Finish Date">Plan End</th>
                <th class="wbs-th col-secondary" style="width:116px;" title="Actual Start Date">Act Start</th>
                <th class="wbs-th col-secondary" style="width:116px;" title="Actual Finish Date">Act End</th>
                <th class="wbs-th wbs-th-center" style="width:48px;" title="Percent Complete (0-100%)">% Done</th>
                <th class="wbs-th wbs-th-center col-secondary" style="width:58px;" title="Schedule Variance in Days">Slip</th>
                <th class="wbs-th wbs-th-center col-secondary" style="width:62px;" title="CPM Total Float in Days">Float</th>
                <th class="wbs-th wbs-th-center" style="width:128px;">Actions</th>
              </tr>
            </thead>
            <tbody class="wbs-tbody"></tbody>
          </table>
          <div class="wbs-bottom-spacer" aria-hidden="true"></div>
        </div>
      `;

      this.wrapper = this.container.querySelector('.wbs-table-wrapper');
      this.tbody = this.container.querySelector('.wbs-tbody');
      this.insertContextEl = this.container.querySelector('#wbs-insert-context');
      this.insertContextText = this.container.querySelector('.insert-context-text');
      this.btnToggleCols = this.container.querySelector('.btn-toggle-cols');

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

      if (this.btnToggleCols) {
        this.btnToggleCols.addEventListener('click', () => {
          this.coreColsOnly = !this.coreColsOnly;
          if (this.wrapper) this.wrapper.classList.toggle('is-core-cols', this.coreColsOnly);
          this.btnToggleCols.textContent = this.coreColsOnly ? 'Core Cols' : 'All Cols';
          this.btnToggleCols.classList.toggle('is-active', this.coreColsOnly);
        });
      }

      const densityBtns = this.container.querySelectorAll('.btn-density');
      densityBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.density;
          this.setDensity(mode);
          if (this.options.onDensityChange) this.options.onDensityChange(mode);
        });
      });
    }

    setDensity(mode) {
      this.density = mode || 'standard';
      if (!this.container) return;
      this.container.querySelectorAll('.btn-density').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.density === this.density);
      });
    }

    setSelectedTask(taskId) {
      this.selectedTaskId = taskId || null;
      this.updateSelectionUI();
      if (this.options.onRowSelect) this.options.onRowSelect(this.selectedTaskId);
    }

    updateSelectionUI() {
      if (!this.tbody) return;
      const selectedTask = this.tasks.find(t => t.id === this.selectedTaskId);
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

    scrollToAndFocusTask(taskId) {
      if (!this.tbody || !taskId) return;
      this.setSelectedTask(taskId);
      const row = this.tbody.querySelector(`tr[data-task-id="${taskId}"]`);
      if (!row) return;
      row.scrollIntoView({ behavior: 'auto', block: 'nearest' });
      const nameInput = row.querySelector('.task-name-input');
      if (nameInput) {
        nameInput.focus({ preventScroll: true });
        nameInput.select();
      }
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
      this.calendarType = calendarType || '5-day';
      this.render();
    }

    render() {
      if (!this.tbody) return;
      const focusState = this.captureFocusState();
      this.tbody.innerHTML = '';

      const visibleTasks = getVisibleTasks(this.tasks);
      if (!visibleTasks.length) {
        this.tbody.innerHTML = '<tr><td colspan="14" style="text-align:center; padding:40px 10px; color:#94a3b8; font-style:italic;">No tasks yet. Click "+ Task", "◆ Milestone", or "+ Section" in the toolbar above to begin.</td></tr>';
        this.updateSelectionUI();
        return;
      }

      const lastTaskIdx = this.tasks.length - 1;

      visibleTasks.forEach((task, index) => {
        const row = document.createElement('tr');
        row.dataset.taskId = task.id;
        row.className = 'wbs-row';

        const taskIdx = this.tasks.findIndex(t => t.id === task.id);
        const isFirst = taskIdx <= 0;
        const isLast = taskIdx >= lastTaskIdx;
        const canMoveUp = (typeof SchedulerEngine !== 'undefined' && SchedulerEngine.canMoveTask)
          ? SchedulerEngine.canMoveTask(this.tasks, task.id, -1)
          : !isFirst;
        const canMoveDown = (typeof SchedulerEngine !== 'undefined' && SchedulerEngine.canMoveTask)
          ? SchedulerEngine.canMoveTask(this.tasks, task.id, 1)
          : !isLast;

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
        const wbsCode = this.escapeHtml(task.wbs || '');
        const actionsMarkup = `
          <div class="wbs-actions-cell">
            <button class="btn-insert-below wbs-btn-action wbs-btn-insert" title="${task.isSummary ? 'Add child task inside section' : 'Insert task below'}">+</button>
            <button class="btn-move-up wbs-btn-action" title="${task.isSummary ? 'Move section up' : 'Move row up'}" ${canMoveUp ? '' : 'disabled'}>↑</button>
            <button class="btn-move-down wbs-btn-action" title="${task.isSummary ? 'Move section down' : 'Move row down'}" ${canMoveDown ? '' : 'disabled'}>↓</button>
            <button class="btn-outdent-row wbs-btn-action" title="Outdent" ${lvl <= 0 ? 'disabled' : ''}>←</button>
            <button class="btn-indent-row wbs-btn-action" title="Indent">→</button>
            <button class="btn-delete-row wbs-btn-action wbs-btn-delete" title="Delete row">×</button>
          </div>
        `;

        if (task.isSummary) {
          const lvlClass = `wbs-row-l${Math.min(3, lvl)}`;
          row.classList.add(lvlClass);
          if (task.isCritical) row.style.borderLeft = '3px solid #dc2626';
          if (task.id === this.selectedTaskId) row.classList.add('is-summary-selected');

          row.innerHTML = `
            <td class="wbs-td wbs-td-center" style="font-weight:700;">${task.rowNumber || index + 1}</td>
            <td class="wbs-td wbs-td-center wbs-code-cell" style="font-weight:700;">${wbsCode}</td>
            <td class="wbs-td wbs-td-center">
              <button class="btn-toggle-collapse wbs-btn-action" title="${task.collapsed ? 'Expand section' : 'Collapse section'}">${task.collapsed ? '▶' : '▼'}</button>
            </td>
            <td class="wbs-td" style="padding-left:${Math.max(6, lvl * 14)}px;">
              <textarea class="wbs-input wbs-name-area task-name-input" rows="2" style="font-weight:700;" title="${this.escapeHtml(task.name)}">${this.escapeHtml(task.name)}</textarea>
            </td>
            <td class="wbs-td wbs-td-center" style="font-weight:700; font-size:11px;">${task.plannedDuration ? task.plannedDuration + 'd' : '-'}</td>
            <td class="wbs-td wbs-td-center" style="opacity:0.6; font-size:11px;">-</td>
            <td class="wbs-td" style="font-weight:700; font-size:11px;">${task.plannedStart || '-'}</td>
            <td class="wbs-td" style="font-weight:700; font-size:11px;">${task.plannedFinish || '-'}</td>
            <td class="wbs-td col-secondary" style="font-size:11px; opacity:0.9;">${task.actualStart || '-'}</td>
            <td class="wbs-td col-secondary" style="font-size:11px; opacity:0.9;">${task.actualFinish || '-'}</td>
            <td class="wbs-td wbs-td-center" style="font-weight:700; font-size:11px;">${task.percentComplete !== undefined ? task.percentComplete + '%' : '0%'}</td>
            <td class="wbs-td wbs-td-center col-secondary">${varianceBadge}</td>
            <td class="wbs-td wbs-td-center col-secondary">${floatBadge}</td>
            <td class="wbs-td wbs-td-center">${actionsMarkup}</td>
          `;
          this.bindSummaryRowEvents(row, task);
        } else {
          row.classList.add('wbs-row-task');
          if (index % 2 !== 0) row.classList.add('is-even');
          if (task.isCritical) row.classList.add('is-critical');
          if (task.id === this.selectedTaskId) row.classList.add('selected');

          const treeIndent = lvl > 0 ? Math.max(8, lvl * 14) : 4;
          const treeBranch = lvl > 0 ? '<span style="color:#94a3b8; font-family:monospace; margin-right:4px;">└─</span>' : '';

          row.innerHTML = `
            <td class="wbs-td wbs-td-center" style="color:#64748b; font-weight:600;">${task.rowNumber || index + 1}</td>
            <td class="wbs-td wbs-td-center wbs-code-cell wbs-code-task">${wbsCode}</td>
            <td class="wbs-td wbs-td-center">
              <button class="btn-toggle-type wbs-btn-action" title="Toggle Task / Milestone">
                ${task.type === 'milestone' ? '<span style="color:#7c3aed;">◆</span>' : '<span style="color:#2563eb;">■</span>'}
              </button>
            </td>
            <td class="wbs-td" style="padding-left:${treeIndent}px;">
              <div style="display:flex; align-items:center; width:100%; height:100%;">
                ${treeBranch}
                <textarea class="wbs-input wbs-name-area task-name-input" rows="2" style="flex:1; font-weight:500;" title="${this.escapeHtml(task.name)}">${this.escapeHtml(task.name)}</textarea>
              </div>
            </td>
            <td class="wbs-td wbs-td-center">
              <input type="number" min="0" max="999" class="wbs-input task-dur-input" value="${task.plannedDuration}" style="width:40px; text-align:center; font-weight:600;" ${task.type === 'milestone' ? 'disabled' : ''} />
            </td>
            <td class="wbs-td">
              <input type="text" class="wbs-input task-pred-input" value="${this.escapeHtml(task.predecessors || '')}" placeholder="None" style="color:#64748b;" />
            </td>
            <td class="wbs-td">
              <input type="date" class="wbs-input wbs-date-input task-pstart-input" value="${task.plannedStart || ''}" />
            </td>
            <td class="wbs-td">
              <input type="date" class="wbs-input wbs-date-input task-pfinish-input" value="${task.plannedFinish || ''}" ${task.type === 'milestone' ? 'disabled' : ''} title="Click to change planned end date" />
            </td>
            <td class="wbs-td col-secondary">
              <input type="date" class="wbs-input wbs-date-input task-astart-input" value="${task.actualStart || ''}" style="color:#059669; font-weight:500;" />
            </td>
            <td class="wbs-td col-secondary">
              <input type="date" class="wbs-input wbs-date-input task-afinish-input" value="${task.actualFinish || ''}" style="color:#059669; font-weight:500;" />
            </td>
            <td class="wbs-td wbs-td-center">
              <input type="number" min="0" max="100" class="wbs-input task-pct-input" value="${task.percentComplete || 0}" style="width:40px; text-align:center; font-weight:600;" />
            </td>
            <td class="wbs-td wbs-td-center col-secondary">${varianceBadge}</td>
            <td class="wbs-td wbs-td-center col-secondary">${floatBadge}</td>
            <td class="wbs-td wbs-td-center">${actionsMarkup}</td>
          `;
          this.bindStandardRowEvents(row, task);
        }

        row.addEventListener('click', (e) => {
          if (e.target.closest('.btn-delete-row')) return;
          if (this.selectedTaskId !== task.id) {
            this.setSelectedTask(task.id);
          }
        });

        this.tbody.appendChild(row);
      });

      this.updateSelectionUI();
      this.restoreFocusState(focusState);
    }

    bindSharedActionEvents(row, task) {
      const on = (sel, evt, fn) => {
        const el = row.querySelector(sel);
        if (el) el.addEventListener(evt, fn);
      };
      on('.btn-insert-below', 'click', (e) => {
        e.stopPropagation();
        if (this.options.onAddTask) this.options.onAddTask('task', task.id);
      });
      on('.btn-move-up', 'click', (e) => {
        e.stopPropagation();
        if (this.options.onMoveTask) this.options.onMoveTask(task.id, -1);
      });
      on('.btn-move-down', 'click', (e) => {
        e.stopPropagation();
        if (this.options.onMoveTask) this.options.onMoveTask(task.id, 1);
      });
      on('.btn-outdent-row', 'click', (e) => {
        e.stopPropagation();
        if (this.options.onOutdentTask) this.options.onOutdentTask(task.id);
      });
      on('.btn-indent-row', 'click', (e) => {
        e.stopPropagation();
        if (this.options.onIndentTask) this.options.onIndentTask(task.id);
      });
      on('.btn-delete-row', 'click', (e) => {
        e.stopPropagation();
        if (this.options.onDeleteTask) this.options.onDeleteTask(task.id);
      });
    }

    bindSummaryRowEvents(row, task) {
      const on = (sel, evt, fn) => {
        const el = row.querySelector(sel);
        if (el) el.addEventListener(evt, fn);
      };

      on('.btn-toggle-collapse', 'click', (e) => {
        e.stopPropagation();
        if (this.options.onToggleCollapse) this.options.onToggleCollapse(task.id);
      });
      on('.task-name-input', 'change', (e) => {
        task.name = e.target.value.trim() || 'Untitled Section';
        this.notifyChange();
      });
      on('.task-name-input', 'keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.target.blur();
        }
      });

      this.bindSharedActionEvents(row, task);
    }

    bindStandardRowEvents(row, task) {
      const on = (sel, evt, fn) => {
        const el = row.querySelector(sel);
        if (el) el.addEventListener(evt, fn);
      };

      on('.task-name-input', 'change', (e) => {
        task.name = e.target.value.trim() || 'Untitled Task';
        this.notifyChange();
      });
      on('.task-name-input', 'keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.target.blur();
        }
      });

      on('.task-dur-input', 'change', (e) => {
        const val = parseInt(e.target.value, 10);
        task.plannedDuration = isNaN(val) ? 1 : Math.max(0, val);
        if (task.plannedStart && typeof CalendarEngine !== 'undefined') {
          task.plannedFinish = CalendarEngine.calculateFinishDate(task.plannedStart, task.plannedDuration, this.calendarType || '5-day');
        }
        this.notifyChange();
      });

      on('.task-pred-input', 'change', (e) => {
        task.predecessors = e.target.value.trim();
        this.notifyChange();
      });

      on('.task-pstart-input', 'change', (e) => {
        task.plannedStart = e.target.value;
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
      });

      on('.task-pfinish-input', 'change', (e) => {
        const newFinish = e.target.value;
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
      });

      on('.task-astart-input', 'change', (e) => {
        task.actualStart = e.target.value || null;
        if (task.actualStart && (!task.percentComplete || task.percentComplete === 0)) {
          task.percentComplete = 10;
        }
        this.notifyChange();
      });

      on('.task-afinish-input', 'change', (e) => {
        task.actualFinish = e.target.value || null;
        if (task.actualFinish) task.percentComplete = 100;
        this.notifyChange();
      });

      on('.task-pct-input', 'change', (e) => {
        const val = parseInt(e.target.value, 10);
        task.percentComplete = isNaN(val) ? 0 : Math.min(100, Math.max(0, val));
        this.notifyChange();
      });

      on('.btn-toggle-type', 'click', (e) => {
        e.stopPropagation();
        task.type = task.type === 'milestone' ? 'task' : 'milestone';
        task.plannedDuration = task.type === 'milestone' ? 0 : (task.plannedDuration === 0 ? 1 : task.plannedDuration);
        this.notifyChange();
      });

      this.bindSharedActionEvents(row, task);
    }

    notifyChange() {
      if (this.options.onTaskChange) this.options.onTaskChange(this.tasks);
    }

    escapeHtml(text) {
      if (!text) return '';
      return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
  }

  return WBSTable;
});
