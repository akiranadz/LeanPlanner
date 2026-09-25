/**
 * LeanPlanner - Main Application Orchestrator
 * Coordinates CPM Scheduler, Calendar Engine, Storage Manager,
 * WBS Spreadsheet Grid, and Dual-Bar Gantt Chart.
 */

(function () {
  'use strict';

  let currentProject = null;
  let evaluatedSchedule = null;
  let wbsTable = null;
  let ganttChart = null;
  let pdfExportManager = null;

  document.addEventListener('DOMContentLoaded', initApp);

  function initApp() {
    // 1. Initialize UI components
    wbsTable = new WBSTableComponent('wbs-container', {
      onTaskChange: handleTasksUpdated,
      onAddTask: handleAddTask,
      onDeleteTask: handleDeleteTask,
      onIndentTask: handleIndentTask,
      onOutdentTask: handleOutdentTask,
      onToggleCollapse: handleToggleCollapse
    });

    ganttChart = new GanttComponent('gantt-container', {
      zoom: 'day',
      highlightCritical: false,
      onTaskClick: handleGanttTaskClick,
      onZoomChange: (info) => {
        updateZoomButtonsUI(info.preset);
      }
    });

    // 2. Initialize PDF Export Manager (Microsoft Planner Executive Style)
    if (window.PDFExportManager) {
      const ManagerClass = window.PDFExportManager.PDFExportManager || window.PDFExportManager;
      pdfExportManager = new ManagerClass();
      pdfExportManager.init({
        getProject: () => currentProject,
        getSchedule: () => evaluatedSchedule,
        getGantt: () => ganttChart,
        showToast: showToast
      });
    }

    // 3. Setup Toolbar & Menu Listeners
    setupToolbar();
    setupSplitResizer();
    setupScrollSync();

    // 3. Load previous session or initial Demo
    const saved = StorageManager.loadFromLocalStorage();
    if (saved && saved.project && Array.isArray(saved.tasks) && saved.tasks.length > 0) {
      loadProjectState(saved);
    } else {
      loadProjectState(StorageManager.getDemoProject());
    }
  }

  function setupToolbar() {
    // Project Name
    const nameInput = document.getElementById('project-title-input');
    if (nameInput) {
      nameInput.addEventListener('change', (e) => {
        if (currentProject) {
          currentProject.project.name = e.target.value.trim() || 'Untitled Project';
          saveAndRefresh(false);
        }
      });
    }

    // Calendar Toggle Button
    const btnCalendar = document.getElementById('btn-calendar-toggle');
    if (btnCalendar) {
      btnCalendar.addEventListener('click', () => {
        if (!currentProject) return;
        const currentType = currentProject.project.calendarType || '5-day';
        const newType = currentType === '5-day' ? '7-day' : '5-day';
        currentProject.project.calendarType = newType;
        
        updateCalendarButtonUI(newType);
        showToast(`Calendar switched to ${newType === '5-day' ? '5-Day Work Week (Sat/Sun skipped)' : '7-Day Continuous Calendar'}`);
        saveAndRefresh(true);
      });
    }

    // Critical Path Toggle
    const btnCrit = document.getElementById('btn-toggle-critical');
    let critActive = false;
    if (btnCrit) {
      btnCrit.addEventListener('click', () => {
        critActive = !critActive;
        btnCrit.style.background = critActive ? '#dc2626' : '#ffffff';
        btnCrit.style.borderColor = critActive ? '#b91c1c' : '#fca5a5';
        btnCrit.style.color = critActive ? '#ffffff' : '#dc2626';
        ganttChart.setHighlightCritical(critActive);
      });
    }

    // Zoom In Button (+)
    const btnZoomIn = document.getElementById('btn-zoom-in');
    if (btnZoomIn) {
      btnZoomIn.addEventListener('click', () => {
        ganttChart.zoomIn();
      });
    }

    // Zoom Out Button (-)
    const btnZoomOut = document.getElementById('btn-zoom-out');
    if (btnZoomOut) {
      btnZoomOut.addEventListener('click', () => {
        ganttChart.zoomOut();
      });
    }

    // Zoom to Fit Button
    const btnZoomFit = document.getElementById('btn-zoom-fit');
    if (btnZoomFit) {
      btnZoomFit.addEventListener('click', () => {
        ganttChart.zoomFit();
        showToast('Timeline zoomed to fit entire project.');
      });
    }

    // Zoom Preset Buttons (Year, Month, Week, Day)
    const zoomButtons = document.querySelectorAll('.btn-zoom');
    zoomButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const level = btn.dataset.zoom;
        ganttChart.setZoom(level);
        updateZoomButtonsUI(level);
      });
    });

    // Keyboard Shortcuts for Zooming: Ctrl + Plus, Ctrl + Minus, Ctrl + 0
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          ganttChart.zoomIn();
        } else if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          ganttChart.zoomOut();
        } else if (e.key === '0') {
          e.preventDefault();
          ganttChart.zoomFit();
          showToast('Timeline zoomed to fit entire project.');
        }
      }
    });

    // Load Demo Button
    const btnDemo = document.getElementById('btn-load-demo');
    if (btnDemo) {
      btnDemo.addEventListener('click', () => {
        if (confirm('Load demo Commercial Building & Facility Construction project? Any unsaved edits will be replaced.')) {
          loadProjectState(StorageManager.getDemoProject());
          showToast('Sample Commercial Construction schedule loaded.');
        }
      });
    }

    // New Project Button
    const btnNew = document.getElementById('btn-new-project');
    if (btnNew) {
      btnNew.addEventListener('click', () => {
        if (confirm('Create a new blank project?')) {
          const today = CalendarEngine.formatDate(new Date());
          const newProj = {
            schemaVersion: '1.0.0',
            project: {
              id: 'proj-' + Date.now(),
              name: 'New Project Schedule',
              calendarType: '5-day',
              projectStartDate: today,
              version: '1.0.0',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            },
            tasks: [
              {
                id: 'T1',
                name: 'Initial Task',
                type: 'task',
                plannedDuration: 5,
                plannedStart: today,
                predecessors: '',
                percentComplete: 0
              }
            ]
          };
          loadProjectState(newProj);
          showToast('New project created.');
        }
      });
    }

    // Save JSON
    const btnSaveJSON = document.getElementById('btn-save-json');
    if (btnSaveJSON) {
      btnSaveJSON.addEventListener('click', () => {
        if (!currentProject) return;
        StorageManager.exportToJSON(currentProject);
        showToast('Project file (.plan.json) downloaded.');
      });
    }

    // Open JSON File Picker
    const fileInput = document.getElementById('file-import-input');
    const btnOpenJSON = document.getElementById('btn-open-json');
    if (btnOpenJSON && fileInput) {
      btnOpenJSON.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          StorageManager.parseUploadedJSON(e.target.files[0], (err, importedData) => {
            if (err) {
              alert('Error opening project file: ' + err.message);
            } else {
              loadProjectState(importedData);
              showToast('Project imported successfully.');
            }
            fileInput.value = '';
          });
        }
      });
    }

    // Export CSV
    const btnExportCSV = document.getElementById('btn-export-csv');
    if (btnExportCSV) {
      btnExportCSV.addEventListener('click', () => {
        if (!currentProject || !evaluatedSchedule) return;
        StorageManager.exportToCSV(currentProject, evaluatedSchedule.tasks);
        showToast('Schedule spreadsheet (.csv) exported.');
      });
    }
  }

  function setupSplitResizer() {
    const divider = document.getElementById('pane-divider');
    const leftPane = document.getElementById('left-pane');
    let isDragging = false;

    if (!divider || !leftPane) return;

    divider.addEventListener('mousedown', (e) => {
      isDragging = true;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const minWidth = 320;
      const maxWidth = window.innerWidth - 320;
      const newWidth = Math.max(minWidth, Math.min(maxWidth, e.clientX));
      leftPane.style.width = `${newWidth}px`;
    });

    window.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        document.body.style.cursor = 'default';
        document.body.style.userSelect = 'auto';
        if (ganttChart) ganttChart.render();
      }
    });
  }

  function setupScrollSync() {
    const wbsWrapper = document.querySelector('.wbs-table-wrapper');
    const ganttWrapper = document.querySelector('.gantt-wrapper');
    if (!wbsWrapper || !ganttWrapper) return;

    let isSyncingLeft = false;
    let isSyncingRight = false;

    wbsWrapper.addEventListener('scroll', () => {
      if (!isSyncingLeft) {
        isSyncingRight = true;
        ganttWrapper.scrollTop = wbsWrapper.scrollTop;
      }
      isSyncingLeft = false;
    }, { passive: true });

    ganttWrapper.addEventListener('scroll', () => {
      if (!isSyncingRight) {
        isSyncingLeft = true;
        wbsWrapper.scrollTop = ganttWrapper.scrollTop;
      }
      isSyncingRight = false;
    }, { passive: true });
  }

  function loadProjectState(projectData) {
    currentProject = JSON.parse(JSON.stringify(projectData));

    // Update Title Input
    const nameInput = document.getElementById('project-title-input');
    if (nameInput) {
      nameInput.value = currentProject.project.name || 'Untitled Project';
    }

    // Update Calendar Button
    updateCalendarButtonUI(currentProject.project.calendarType || '5-day');

    // Run Scheduler and Refresh
    saveAndRefresh(true);
  }

  function updateCalendarButtonUI(calType) {
    const btn = document.getElementById('btn-calendar-toggle');
    if (!btn) return;
    if (calType === '7-day') {
      btn.innerHTML = '📅 <strong>7-Day Calendar</strong> (Continuous)';
      btn.style.borderColor = '#a7f3d0';
      btn.style.background = '#ecfdf5';
      btn.style.color = '#059669';
    } else {
      btn.innerHTML = '📅 <strong>5-Day Work Week</strong> (Skip Sat/Sun)';
      btn.style.borderColor = '#cbd5e1';
      btn.style.background = '#ffffff';
      btn.style.color = '#0f172a';
    }
  }

  function updateZoomButtonsUI(activePreset) {
    const zoomButtons = document.querySelectorAll('.btn-zoom');
    zoomButtons.forEach(b => {
      if (b.dataset.zoom === activePreset) {
        b.style.background = '#2563eb';
        b.style.color = '#ffffff';
      } else {
        b.style.background = '#ffffff';
        b.style.color = '#475569';
      }
    });
  }

  function handleTasksUpdated(updatedTasks) {
    if (!currentProject) return;
    currentProject.tasks = updatedTasks;
    saveAndRefresh(true);
  }

  function handleAddTask(type) {
    if (!currentProject) return;
    const taskCount = currentProject.tasks.length + 1;
    const today = CalendarEngine.formatDate(new Date());

    if (type === 'summary') {
      const newTask = {
        id: 'T' + Date.now(),
        name: `Section Header ${taskCount}`,
        type: 'summary',
        isSummary: true,
        level: 1,
        plannedDuration: 1,
        plannedStart: today,
        predecessors: '',
        percentComplete: 0
      };
      currentProject.tasks.push(newTask);
      saveAndRefresh(true);
      showToast(`Added summary section #${taskCount}`);
      return;
    }

    const newTask = {
      id: 'T' + Date.now(),
      name: type === 'milestone' ? `Milestone ${taskCount}` : `Task ${taskCount}`,
      type: type || 'task',
      level: 2,
      plannedDuration: type === 'milestone' ? 0 : 5,
      plannedStart: today,
      predecessors: '',
      percentComplete: 0
    };

    currentProject.tasks.push(newTask);
    saveAndRefresh(true);
    showToast(`Added ${type === 'milestone' ? 'milestone' : 'task'} #${taskCount}`);
  }

  function handleIndentTask(taskId) {
    if (!currentProject) return;
    const task = currentProject.tasks.find(t => t.id === taskId);
    if (task) {
      task.level = (task.level || 0) + 1;
      saveAndRefresh(true);
    }
  }

  function handleOutdentTask(taskId) {
    if (!currentProject) return;
    const task = currentProject.tasks.find(t => t.id === taskId);
    if (task && (task.level || 0) > 0) {
      task.level = task.level - 1;
      saveAndRefresh(true);
    }
  }

  function handleToggleCollapse(taskId) {
    if (!currentProject) return;
    const task = currentProject.tasks.find(t => t.id === taskId);
    if (task) {
      task.collapsed = !task.collapsed;
      wbsTable.updateData(currentProject.tasks, currentProject.project.calendarType);
      ganttChart.updateData(currentProject.tasks, currentProject.project.calendarType);
      StorageManager.saveToLocalStorage(currentProject);
    }
  }

  function handleDeleteTask(taskId) {
    if (!currentProject) return;
    currentProject.tasks = currentProject.tasks.filter(t => t.id !== taskId);
    saveAndRefresh(true);
    showToast('Task removed.');
  }

  function handleGanttTaskClick(task) {
    // Focus row in WBS Table
    const row = document.querySelector(`tr[data-task-id="${task.id}"]`);
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      row.style.outline = '2px solid #2563eb';
      setTimeout(() => { row.style.outline = 'none'; }, 1500);
    }
  }

  function saveAndRefresh(recomputeSchedule) {
    if (!currentProject) return;
    currentProject.project.updatedAt = new Date().toISOString();

    if (recomputeSchedule) {
      evaluatedSchedule = SchedulerEngine.recalculateSchedule({
        calendarType: currentProject.project.calendarType,
        projectStartDate: currentProject.project.projectStartDate,
        tasks: currentProject.tasks
      });

      if (evaluatedSchedule.hasCycle) {
        showToast('⚠️ ' + evaluatedSchedule.error, 5000, true);
      } else {
        // Sync computed values back to currentProject tasks
        currentProject.tasks = evaluatedSchedule.tasks;
      }
    }

    // Persist
    StorageManager.saveToLocalStorage(currentProject);

    // Update Components
    wbsTable.updateData(currentProject.tasks, currentProject.project.calendarType);
    ganttChart.updateData(currentProject.tasks, currentProject.project.calendarType);

    // Update KPI Header
    updateKPIHeader(evaluatedSchedule ? evaluatedSchedule.summary : null);
  }

  function updateKPIHeader(summary) {
    if (!summary) return;
    const elTasks = document.getElementById('kpi-total-tasks');
    const elCrit = document.getElementById('kpi-crit-tasks');
    const elDelay = document.getElementById('kpi-delayed-tasks');
    const elFinish = document.getElementById('kpi-finish-date');

    if (elTasks) elTasks.textContent = summary.totalTasks;
    if (elCrit) elCrit.textContent = summary.criticalTasks;
    if (elDelay) {
      elDelay.textContent = summary.delayedTasks;
      elDelay.style.color = summary.delayedTasks > 0 ? '#dc2626' : '#059669';
    }
    if (elFinish) {
      elFinish.textContent = summary.projectForecastFinish || summary.projectPlannedFinish || '-';
    }
  }

  function showToast(message, duration = 3000, isError = false) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = isError ? 'toast toast-error' : 'toast';
    toast.textContent = message;

    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

})();
