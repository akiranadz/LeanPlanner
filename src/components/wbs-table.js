/**
 * LeanPlanner - Interactive WBS Spreadsheet Table Component
 * Clean, high-contrast light theme engineered for corporate & engineering workflows.
 * Supports multi-level Master/Child task hierarchy with rollup banners, indent/outdent,
 * and collapsible outline sections matching EPC / Primavera P6 standards.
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
        onToggleCollapse: null
      }, options);

      this.tasks = [];
      this.selectedTaskId = null;
      this.initDOM();
    }

    initDOM() {
      if (!this.container) return;
      this.container.innerHTML = `
        <div class="wbs-table-wrapper">
          <table class="wbs-table">
            <thead class="wbs-thead">
              <tr style="height:52px;">
                <th class="wbs-th wbs-th-center" style="width:34px;">#</th>
                <th class="wbs-th wbs-th-center" style="width:36px;">Type</th>
                <th class="wbs-th" style="width:260px; padding:0 8px;">Task Name</th>
                <th class="wbs-th wbs-th-center" style="width:46px;" title="Planned Duration in working days">Dur</th>
                <th class="wbs-th" style="width:58px;" title="Predecessors (e.g. 1, 2FS+1)">Pred</th>
                <th class="wbs-th" style="width:92px;" title="Planned Start Date">Plan Start</th>
                <th class="wbs-th" style="width:92px;" title="Planned Finish Date">Plan End</th>
                <th class="wbs-th" style="width:92px;" title="Actual Start Date">Act Start</th>
                <th class="wbs-th" style="width:92px;" title="Actual Finish Date">Act End</th>
                <th class="wbs-th wbs-th-center" style="width:48px;" title="Percent Complete (0-100%)">% Done</th>
                <th class="wbs-th wbs-th-center" style="width:62px;" title="Schedule Variance in Days">Slip</th>
                <th class="wbs-th wbs-th-center" style="width:58px;" title="CPM Total Float in Days">Float</th>
                <th class="wbs-th wbs-th-center" style="width:72px;">Actions</th>
              </tr>
            </thead>
            <tbody class="wbs-tbody"></tbody>
          </table>
          <div class="wbs-footer">
            <button class="btn btn-add-task">+ Add Task</button>
            <button class="btn btn-add-milestone" style="color:#7c3aed;">◆ Add Milestone</button>
            <button class="btn btn-add-summary">📑 Add Section / Master</button>
          </div>
        </div>
      `;

      this.tbody = this.container.querySelector('.wbs-tbody');
      const addBtns = [
        ['.btn-add-task', 'task'],
        ['.btn-add-milestone', 'milestone'],
        ['.btn-add-summary', 'summary']
      ];
      addBtns.forEach(([sel, type]) => {
        const btn = this.container.querySelector(sel);
        if (btn) btn.addEventListener('click', () => this.options.onAddTask && this.options.onAddTask(type));
      });
    }

    updateData(tasks, calendarType) {
      this.tasks = tasks || [];
      this.calendarType = calendarType || '5-day';
      this.render();
    }

    render() {
      if (!this.tbody) return;
      this.tbody.innerHTML = '';

      const visibleTasks = getVisibleTasks(this.tasks);
      if (!visibleTasks.length) {
        this.tbody.innerHTML = '<tr><td colspan="13" style="text-align:center; padding:40px 10px; color:#94a3b8; font-style:italic;">No tasks in this project yet. Click "+ Add Task", "Add Section", or "Demo" in the top bar to get started.</td></tr>';
        return;
      }

      visibleTasks.forEach((task, index) => {
        const row = document.createElement('tr');
        row.dataset.taskId = task.id;
        row.className = 'wbs-row';

        // Slip Variance formatting
        let varianceBadge = '<span style="color:#94a3b8;">-</span>';
        if (task.varianceDays > 0) {
          varianceBadge = `<span class="wbs-badge wbs-badge-pos">+${task.varianceDays}d</span>`;
        } else if (task.varianceDays < 0) {
          varianceBadge = `<span class="wbs-badge wbs-badge-neg">${task.varianceDays}d</span>`;
        } else if (task.percentComplete === 100 || task.actualStart) {
          varianceBadge = `<span class="wbs-badge wbs-badge-zero">0d</span>`;
        }

        // Float formatting
        const floatBadge = task.isCritical
          ? '<span class="wbs-badge wbs-badge-crit">0d CRIT</span>'
          : `<span class="wbs-badge-float">${task.totalFloat !== undefined ? task.totalFloat + 'd' : '-'}</span>`;

        const lvl = task.level || 0;

        if (task.isSummary) {
          const lvlClass = `wbs-row-l${Math.min(3, lvl)}`;
          row.classList.add(lvlClass);
          if (task.isCritical) row.style.borderLeft = '3px solid #dc2626';

          row.innerHTML = `
            <td class="wbs-td wbs-td-center" style="font-weight:700;">${task.rowNumber || index + 1}</td>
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
            <td class="wbs-td" style="font-size:11px; opacity:0.9;">${task.actualStart || '-'}</td>
            <td class="wbs-td" style="font-size:11px; opacity:0.9;">${task.actualFinish || '-'}</td>
            <td class="wbs-td wbs-td-center" style="font-weight:700; font-size:11px;">${task.percentComplete !== undefined ? task.percentComplete + '%' : '0%'}</td>
            <td class="wbs-td wbs-td-center">${varianceBadge}</td>
            <td class="wbs-td wbs-td-center">${floatBadge}</td>
            <td class="wbs-td wbs-td-center">
              <button class="btn-outdent-row wbs-btn-action" title="Outdent section" ${lvl <= 0 ? 'disabled' : ''}>←</button>
              <button class="btn-indent-row wbs-btn-action" title="Indent section">→</button>
              <button class="btn-delete-row wbs-btn-action" title="Delete section" style="font-size:15px;">×</button>
            </td>
          `;
          this.bindSummaryRowEvents(row, task);
        } else {
          row.classList.add('wbs-row-task');
          if (index % 2 !== 0) row.style.background = '#fcfcfd';
          if (task.isCritical) row.classList.add('is-critical');

          const treeIndent = lvl > 0 ? Math.max(8, lvl * 16) : 4;
          const treeBranch = lvl > 0 ? '<span style="color:#94a3b8; font-family:monospace; margin-right:4px;">└─</span>' : '';

          row.innerHTML = `
            <td class="wbs-td wbs-td-center" style="color:#64748b; font-weight:600;">${task.rowNumber || index + 1}</td>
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
              <input type="date" class="wbs-input task-pstart-input" value="${task.plannedStart || ''}" />
            </td>
            <td class="wbs-td">
              <input type="date" class="wbs-input task-pfinish-input" value="${task.plannedFinish || ''}" ${task.type === 'milestone' ? 'disabled' : ''} title="Click to change planned end date" />
            </td>
            <td class="wbs-td">
              <input type="date" class="wbs-input task-astart-input" value="${task.actualStart || ''}" style="color:#059669; font-weight:500;" />
            </td>
            <td class="wbs-td">
              <input type="date" class="wbs-input task-afinish-input" value="${task.actualFinish || ''}" style="color:#059669; font-weight:500;" />
            </td>
            <td class="wbs-td wbs-td-center">
              <input type="number" min="0" max="100" class="wbs-input task-pct-input" value="${task.percentComplete || 0}" style="width:40px; text-align:center; font-weight:600;" />
            </td>
            <td class="wbs-td wbs-td-center">${varianceBadge}</td>
            <td class="wbs-td wbs-td-center">${floatBadge}</td>
            <td class="wbs-td wbs-td-center">
              <button class="btn-outdent-row wbs-btn-action" title="Outdent" ${lvl <= 0 ? 'disabled' : ''}>←</button>
              <button class="btn-indent-row wbs-btn-action" title="Indent">→</button>
              <button class="btn-delete-row wbs-btn-action" title="Delete Task" style="font-size:15px; color:#94a3b8;">×</button>
            </td>
          `;
          this.bindStandardRowEvents(row, task);
        }
        this.tbody.appendChild(row);
      });
    }

    bindSummaryRowEvents(row, task) {
      const on = (sel, evt, fn) => {
        const el = row.querySelector(sel);
        if (el) el.addEventListener(evt, fn);
      };

      on('.btn-toggle-collapse', 'click', () => this.options.onToggleCollapse && this.options.onToggleCollapse(task.id));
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
      on('.btn-outdent-row', 'click', () => this.options.onOutdentTask && this.options.onOutdentTask(task.id));
      on('.btn-indent-row', 'click', () => this.options.onIndentTask && this.options.onIndentTask(task.id));
      on('.btn-delete-row', 'click', () => this.options.onDeleteTask && this.options.onDeleteTask(task.id));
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

      on('.btn-toggle-type', 'click', () => {
        task.type = task.type === 'milestone' ? 'task' : 'milestone';
        task.plannedDuration = task.type === 'milestone' ? 0 : (task.plannedDuration === 0 ? 1 : task.plannedDuration);
        this.notifyChange();
      });

      on('.btn-outdent-row', 'click', () => this.options.onOutdentTask && this.options.onOutdentTask(task.id));
      on('.btn-indent-row', 'click', () => this.options.onIndentTask && this.options.onIndentTask(task.id));
      on('.btn-delete-row', 'click', () => this.options.onDeleteTask && this.options.onDeleteTask(task.id));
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
