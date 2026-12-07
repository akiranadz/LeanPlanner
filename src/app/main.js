/**
 * LeanPlanner - Main Application Orchestrator
 * Coordinates CPM Scheduler, Calendar Engine, Storage Manager,
 * WBS Spreadsheet Grid, Dual-Bar Gantt Chart, and Responsive Layout Sync.
 */

(function () {
  'use strict';

  const DENSITY_HEIGHTS = {
    compact: 36,
    standard: 44,
    comfortable: 54
  };
  const DENSITY_STORAGE_KEY = 'leanplanner_ui_density_v1';
  const COLUMNS_STORAGE_KEY = 'leanplanner_wbs_columns_v1';
  const MAX_HISTORY_STEPS = 50;

  let currentProject = null;
  let evaluatedSchedule = null;
  let wbsTable = null;
  let ganttChart = null;
  let pdfExportManager = null;
  const historyManager = typeof HistoryManager === 'function' ? new HistoryManager(MAX_HISTORY_STEPS) : null;
  const tutorialManager = typeof TutorialManager === 'function' ? new TutorialManager() : null;

  document.addEventListener('DOMContentLoaded', initApp);

  function initApp() {
    const savedDensity = loadSavedDensity();
    const initialRowHeight = DENSITY_HEIGHTS[savedDensity] || DENSITY_HEIGHTS.standard;
    document.documentElement.style.setProperty('--row-height', `${initialRowHeight}px`);

    // 1. Initialize UI components
    const savedColumns = loadSavedColumns();
    wbsTable = new WBSTableComponent('wbs-container', {
      onTaskChange: handleTasksUpdated,
      onAddTask: handleAddTask,
      onDeleteTask: handleDeleteTask,
      onIndentTask: handleIndentTask,
      onOutdentTask: handleOutdentTask,
      onMoveTask: handleMoveTask,
      onReorderTask: handleReorderTask,
      onToggleCollapse: handleToggleCollapse,
      onDensityChange: handleDensityChange,
      onColumnsChange: handleColumnsChange
    });
    wbsTable.setDensity(savedDensity);
    if (savedColumns) {
      wbsTable.setVisibleColumns(savedColumns);
    }

    ganttChart = new GanttComponent('gantt-container', {
      zoom: 'fit',
      rowHeight: initialRowHeight,
      highlightCritical: false,
      onTaskClick: handleGanttTaskClick,
      onZoomChange: (info) => {
        updateZoomButtonsUI(info);
      }
    });

    // 2. Initialize PDF Export Manager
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

    // 3. Setup Toolbar, Resizer, Resize Observer & Scroll Sync
    setupToolbar();
    setupSplitResizer();
    setupScrollSync();

    // 4. Load previous session or initial Demo
    const saved = StorageManager.loadFromLocalStorage();
    if (saved && saved.project && Array.isArray(saved.tasks) && saved.tasks.length > 0) {
      loadProjectState(saved);
    } else {
      loadProjectState(StorageManager.getDemoProject());
    }

    // 5. Launch first-visit guided tour once layout settles
    if (tutorialManager && tutorialManager.shouldAutoStart()) {
      requestAnimationFrame(() => tutorialManager.start(0));
    }
  }

  function loadSavedDensity() {
    try {
      const val = localStorage.getItem(DENSITY_STORAGE_KEY);
      if (val && DENSITY_HEIGHTS[val]) return val;
    } catch (e) {
      // ignore storage access errors
    }
    return 'standard';
  }

  function handleDensityChange(mode) {
    const px = DENSITY_HEIGHTS[mode] || DENSITY_HEIGHTS.standard;
    document.documentElement.style.setProperty('--row-height', `${px}px`);
    if (ganttChart) ganttChart.setRowHeight(px);
    try {
      localStorage.setItem(DENSITY_STORAGE_KEY, mode);
    } catch (e) {
      // ignore storage errors
    }
  }

  function loadSavedColumns() {
    try {
      const raw = localStorage.getItem(COLUMNS_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch (e) {
      // ignore storage access errors
    }
    return null;
  }

  function handleColumnsChange(visibleColumns) {
    try {
      localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(visibleColumns));
    } catch (e) {
      // ignore storage errors
    }
  }

  function setupToolbar() {
    const nameInput = document.getElementById('project-title-input');
    if (nameInput) {
      nameInput.addEventListener('change', (e) => {
        if (currentProject) {
          const nextName = e.target.value.trim() || 'Untitled Project';
          currentProject.project.name = nextName;
          e.target.value = nextName;
          e.target.defaultValue = nextName;
          saveAndRefresh(false);
        }
      });
    }

    // Undo / Redo Buttons
    const btnUndo = document.getElementById('btn-undo');
    if (btnUndo) btnUndo.addEventListener('click', handleUndo);

    const btnRedo = document.getElementById('btn-redo');
    if (btnRedo) btnRedo.addEventListener('click', handleRedo);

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
        btnCrit.classList.toggle('is-active', critActive);
        ganttChart.setHighlightCritical(critActive);
      });
    }

    // Zoom Controls
    const btnZoomIn = document.getElementById('btn-zoom-in');
    if (btnZoomIn) btnZoomIn.addEventListener('click', () => ganttChart.zoomIn());

    const btnZoomOut = document.getElementById('btn-zoom-out');
    if (btnZoomOut) btnZoomOut.addEventListener('click', () => ganttChart.zoomOut());

    const btnZoomFit = document.getElementById('btn-zoom-fit');
    if (btnZoomFit) {
      btnZoomFit.addEventListener('click', () => {
        ganttChart.zoomFit();
        showToast('Timeline zoomed to fit entire project.');
      });
    }

    document.querySelectorAll('.btn-zoom').forEach(btn => {
      btn.addEventListener('click', () => {
        ganttChart.setZoom(btn.dataset.zoom);
      });
    });

    // Global Keyboard Shortcuts: Undo/Redo (Ctrl+Z/Y), Zoom (Ctrl +/-/0) & Quick Authoring (Alt+N/M/S)
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.altKey) {
          if (isEditingDirtyTextField(e.target)) return;
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
          return;
        }
        if (key === 'y' && !e.shiftKey && !e.altKey) {
          if (isEditingDirtyTextField(e.target)) return;
          e.preventDefault();
          handleRedo();
          return;
        }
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
        return;
      }

      if (e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === 'n') {
          e.preventDefault();
          handleAddTask('task', wbsTable ? wbsTable.selectedTaskId : null);
        } else if (key === 'm') {
          e.preventDefault();
          handleAddTask('milestone', wbsTable ? wbsTable.selectedTaskId : null);
        } else if (key === 's') {
          e.preventDefault();
          handleAddTask('summary', wbsTable ? wbsTable.selectedTaskId : null);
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
              version: '1.2.0',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            },
            tasks: [
              {
                id: 'T1',
                name: 'Initial Task',
                type: 'task',
                level: 0,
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

    // Save / Export JSON helper
    function downloadProjectJSON() {
      if (!currentProject) return;
      StorageManager.exportToJSON(currentProject);
      showToast('Project file (.plan.json) downloaded.');
    }

    const btnSaveJSON = document.getElementById('btn-save-json');
    if (btnSaveJSON) {
      btnSaveJSON.addEventListener('click', downloadProjectJSON);
    }

    const btnExportJSON = document.getElementById('btn-export-json');
    if (btnExportJSON) {
      btnExportJSON.addEventListener('click', downloadProjectJSON);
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

    // Navbar Dropdown Menus (Export & About)
    setupNavDropdowns();
  }

  function setupNavDropdowns() {
    const dropdowns = Array.from(document.querySelectorAll('.nav-dropdown')).map(container => ({
      container,
      btn: container.querySelector('.btn-nav-dropdown'),
      menu: container.querySelector('.nav-dropdown-menu')
    })).filter(item => item.btn && item.menu);

    if (!dropdowns.length) return;

    let openItem = null;

    function positionMenu(item) {
      const rect = item.btn.getBoundingClientRect();
      const menuRect = item.menu.getBoundingClientRect();
      const menuWidth = menuRect.width || 260;
      const menuHeight = menuRect.height || 220;

      let left = rect.right - menuWidth;
      left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));

      let top = rect.bottom + 5;
      if (top + menuHeight > window.innerHeight - 8) {
        top = Math.max(8, rect.top - menuHeight - 5);
      }

      item.menu.style.left = `${Math.round(left)}px`;
      item.menu.style.top = `${Math.round(top)}px`;
    }

    function closeAll(restoreFocus = false) {
      if (!openItem) return;
      const prevBtn = openItem.btn;
      openItem.menu.hidden = true;
      openItem.btn.setAttribute('aria-expanded', 'false');
      openItem.btn.classList.remove('is-open');
      openItem = null;
      if (restoreFocus && prevBtn) prevBtn.focus();
    }

    function openMenu(item) {
      if (openItem && openItem !== item) closeAll(false);
      if (wbsTable && wbsTable.closeColumnMenu) wbsTable.closeColumnMenu();
      item.menu.hidden = false;
      item.btn.setAttribute('aria-expanded', 'true');
      item.btn.classList.add('is-open');
      openItem = item;
      positionMenu(item);
    }

    dropdowns.forEach(item => {
      item.btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (openItem === item) {
          closeAll(false);
        } else {
          openMenu(item);
        }
      });

      item.menu.addEventListener('click', (e) => {
        if (e.target.closest('.nav-menu-item') || e.target.closest('#btn-start-tour')) {
          closeAll(false);
        } else {
          e.stopPropagation();
        }
      });
    });

    const btnStartTour = document.getElementById('btn-start-tour');
    if (btnStartTour && tutorialManager) {
      btnStartTour.addEventListener('click', () => {
        closeAll(false);
        if (wbsTable && wbsTable.closeColumnMenu) wbsTable.closeColumnMenu();
        tutorialManager.start(0);
      });
    }

    document.addEventListener('click', (e) => {
      if (!openItem) return;
      if (!openItem.container.contains(e.target)) {
        closeAll(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && openItem) {
        closeAll(true);
      }
    });

    window.addEventListener('resize', () => {
      if (openItem) positionMenu(openItem);
    });
  }

  function setupSplitResizer() {
    const divider = document.getElementById('pane-divider');
    const leftPane = document.getElementById('left-pane');
    let isDragging = false;
    let resizeRaf = null;

    if (!divider || !leftPane) return;

    function clampLeftPaneWidth(targetWidth) {
      if (window.innerWidth <= 720) return;
      const minW = 260;
      const maxW = Math.max(minW, window.innerWidth - 260);
      const clamped = Math.max(minW, Math.min(maxW, targetWidth));
      leftPane.style.width = `${clamped}px`;
    }

    divider.addEventListener('mousedown', () => {
      isDragging = true;
      divider.classList.add('is-dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    });

    divider.addEventListener('dblclick', () => {
      leftPane.style.width = '';
      if (ganttChart) ganttChart.handleResize();
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      clampLeftPaneWidth(e.clientX);
    });

    window.addEventListener('mouseup', () => {
      if (!isDragging) return;
      isDragging = false;
      divider.classList.remove('is-dragging');
      document.body.style.cursor = 'default';
      document.body.style.userSelect = 'auto';
      if (ganttChart) ganttChart.handleResize();
    });

    window.addEventListener('resize', () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (leftPane.style.width && window.innerWidth > 720) {
          clampLeftPaneWidth(parseFloat(leftPane.style.width));
        }
        if (ganttChart) ganttChart.handleResize();
      });
    });
  }

  function setupScrollSync() {
    const wbsWrapper = document.querySelector('.wbs-table-wrapper');
    const ganttWrapper = document.querySelector('.gantt-wrapper');
    if (!wbsWrapper || !ganttWrapper) return;

    // Driver-locked scroll sync: only the pane the user is interacting with pushes
    // scrollTop to the sibling pane, preventing compositor scroll-event ping-pong stutter.
    let scrollDriver = null;
    let fallbackTimer = null;

    function setDriver(source) {
      scrollDriver = source;
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    }

    ['pointerenter', 'pointerdown', 'wheel', 'touchstart', 'focusin'].forEach(evt => {
      wbsWrapper.addEventListener(evt, () => setDriver('wbs'), { passive: true });
      ganttWrapper.addEventListener(evt, () => setDriver('gantt'), { passive: true });
    });

    function syncVertical(sourceName, sourceEl, targetEl) {
      if (scrollDriver && scrollDriver !== sourceName) return;
      if (!scrollDriver) {
        scrollDriver = sourceName;
        if (fallbackTimer) clearTimeout(fallbackTimer);
        fallbackTimer = setTimeout(() => { scrollDriver = null; }, 160);
      }
      const nextTop = sourceEl.scrollTop;
      if (Math.abs(targetEl.scrollTop - nextTop) >= 0.5) {
        targetEl.scrollTop = nextTop;
      }
    }

    wbsWrapper.addEventListener('scroll', () => {
      syncVertical('wbs', wbsWrapper, ganttWrapper);
    }, { passive: true });

    ganttWrapper.addEventListener('scroll', () => {
      syncVertical('gantt', ganttWrapper, wbsWrapper);
    }, { passive: true });
  }

  function isEditingDirtyTextField(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA') {
      return el.value !== el.defaultValue;
    }
    if (tag === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      if (['text', 'search', 'number', 'url', 'email', 'password'].includes(type)) {
        return el.value !== el.defaultValue;
      }
    }
    return Boolean(el.isContentEditable);
  }

  function syncProjectHeaderUI() {
    if (!currentProject || !currentProject.project) return;
    const nameInput = document.getElementById('project-title-input');
    const title = currentProject.project.name || 'Untitled Project';
    if (nameInput) {
      nameInput.value = title;
      nameInput.defaultValue = title;
    }
    updateCalendarButtonUI(currentProject.project.calendarType || '5-day');
  }

  function updateHistoryButtonsUI() {
    const btnUndo = document.getElementById('btn-undo');
    const btnRedo = document.getElementById('btn-redo');
    const status = historyManager
      ? historyManager.getStatus()
      : { canUndo: false, canRedo: false, undoCount: 0, redoCount: 0, maxSteps: MAX_HISTORY_STEPS };

    if (btnUndo) {
      btnUndo.disabled = !status.canUndo;
      btnUndo.title = status.canUndo
        ? `Undo (Ctrl+Z) — ${status.undoCount} ${status.undoCount === 1 ? 'step' : 'steps'} available`
        : 'Undo (Ctrl+Z) — Nothing to undo';
    }
    if (btnRedo) {
      btnRedo.disabled = !status.canRedo;
      btnRedo.title = status.canRedo
        ? `Redo (Ctrl+Y / Ctrl+Shift+Z) — ${status.redoCount} ${status.redoCount === 1 ? 'step' : 'steps'} available`
        : 'Redo (Ctrl+Y / Ctrl+Shift+Z) — Nothing to redo';
    }
  }

  function applyHistoryState(restoredState, actionLabel) {
    if (!restoredState) return;
    currentProject = restoredState;
    syncProjectHeaderUI();
    saveAndRefresh(true, { recordHistory: false });
    updateHistoryButtonsUI();

    const status = historyManager ? historyManager.getStatus() : null;
    const remaining = status
      ? (actionLabel === 'Undone' ? status.undoCount : status.redoCount)
      : 0;
    showToast(`${actionLabel} (${remaining} ${remaining === 1 ? 'step' : 'steps'} remaining)`);
  }

  function handleUndo() {
    if (!historyManager || !historyManager.canUndo()) return;
    const prevState = historyManager.undo();
    applyHistoryState(prevState, 'Undone');
  }

  function handleRedo() {
    if (!historyManager || !historyManager.canRedo()) return;
    const nextState = historyManager.redo();
    applyHistoryState(nextState, 'Redone');
  }

  function loadProjectState(projectData) {
    currentProject = JSON.parse(JSON.stringify(projectData));
    if (wbsTable) wbsTable.setSelectedTask(null);

    syncProjectHeaderUI();
    saveAndRefresh(true, { recordHistory: false });

    if (historyManager) {
      historyManager.reset(currentProject);
    }
    updateHistoryButtonsUI();

    if (ganttChart) {
      ganttChart.autoFitForSchedule();
    }
  }

  function updateCalendarButtonUI(calType) {
    const btn = document.getElementById('btn-calendar-toggle');
    if (!btn) return;
    if (calType === '7-day') {
      btn.textContent = '7-Day Cal';
      btn.title = '7-Day Continuous Calendar (includes weekends) — click to switch to 5-Day Work Week';
      btn.classList.add('btn-cal-7day');
    } else {
      btn.textContent = '5-Day Week';
      btn.title = '5-Day Work Week (skips Sat/Sun) — click to switch to 7-Day Continuous Calendar';
      btn.classList.remove('btn-cal-7day');
    }
  }

  function updateZoomButtonsUI(info) {
    const activePreset = typeof info === 'string' ? info : (info && info.preset);
    const label = typeof info === 'object' && info && info.label ? info.label : '';

    document.querySelectorAll('.btn-zoom').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.zoom === activePreset);
    });

    const btnFit = document.getElementById('btn-zoom-fit');
    if (btnFit) {
      btnFit.classList.toggle('is-active', activePreset === 'fit');
    }

    const readout = document.getElementById('zoom-readout');
    if (readout && label) {
      readout.textContent = label;
    }
  }

  function handleTasksUpdated(updatedTasks) {
    if (!currentProject) return;
    currentProject.tasks = updatedTasks;
    saveAndRefresh(true);
  }

  function findInsertPositionAndLevel(tasks, type, afterTaskId) {
    if (!tasks.length) {
      return { insertIdx: 0, level: 0, baseDate: CalendarEngine.formatDate(new Date()) };
    }

    const anchorIdx = afterTaskId ? tasks.findIndex(t => t.id === afterTaskId) : -1;
    const today = CalendarEngine.formatDate(new Date());

    if (anchorIdx !== -1) {
      const anchor = tasks[anchorIdx];
      const anchorLvl = anchor.level || 0;

      if (type === 'summary') {
        // Place new summary after anchor's subtree if anchor is itself a summary
        let insertIdx = anchorIdx + 1;
        if (anchor.isSummary) {
          while (insertIdx < tasks.length && (tasks[insertIdx].level || 0) > anchorLvl) {
            insertIdx++;
          }
        }
        const level = anchor.isSummary ? anchorLvl : Math.max(0, anchorLvl - 1);
        return { insertIdx, level, baseDate: anchor.plannedStart || today };
      }

      if (anchor.isSummary) {
        anchor.collapsed = false;
        return {
          insertIdx: anchorIdx + 1,
          level: anchorLvl + 1,
          baseDate: anchor.plannedStart || today
        };
      }

      return {
        insertIdx: anchorIdx + 1,
        level: anchorLvl,
        baseDate: anchor.plannedFinish || anchor.plannedStart || today
      };
    }

    // No selection: append at end while inheriting clean sibling/child level
    const lastTask = tasks[tasks.length - 1];
    const lastLvl = lastTask.level || 0;

    if (type === 'summary') {
      return {
        insertIdx: tasks.length,
        level: tasks.some(t => t.isSummary && (t.level || 0) === 0) ? 1 : 0,
        baseDate: lastTask.plannedFinish || today
      };
    }

    const level = lastTask.isSummary ? lastLvl + 1 : lastLvl;
    return {
      insertIdx: tasks.length,
      level,
      baseDate: lastTask.plannedStart || today
    };
  }

  function handleAddTask(type, afterTaskId) {
    if (!currentProject) return;
    const tasks = currentProject.tasks;
    const oldRowMap = SchedulerEngine.snapshotRowMap(tasks);
    const taskCount = tasks.length + 1;
    const { insertIdx, level, baseDate } = findInsertPositionAndLevel(tasks, type, afterTaskId);
    const id = 'T' + Date.now() + Math.floor(Math.random() * 100);

    const newTask = type === 'summary'
      ? {
          id,
          name: `Section ${taskCount}`,
          type: 'summary',
          isSummary: true,
          level,
          plannedDuration: 1,
          plannedStart: baseDate,
          predecessors: '',
          percentComplete: 0
        }
      : {
          id,
          name: type === 'milestone' ? `Milestone ${taskCount}` : `Task ${taskCount}`,
          type: type || 'task',
          level,
          plannedDuration: type === 'milestone' ? 0 : 5,
          plannedStart: baseDate,
          predecessors: '',
          percentComplete: 0
        };

    tasks.splice(insertIdx, 0, newTask);
    SchedulerEngine.remapPredecessors(tasks, oldRowMap);

    saveAndRefresh(true);

    if (wbsTable) {
      wbsTable.scrollToAndFocusTask(newTask.id);
      const wbsEl = document.querySelector('.wbs-table-wrapper');
      const ganttEl = document.querySelector('.gantt-wrapper');
      if (wbsEl && ganttEl) ganttEl.scrollTop = wbsEl.scrollTop;
    }

    const kindLabel = type === 'summary' ? 'section' : (type === 'milestone' ? 'milestone' : 'task');
    showToast(`Inserted ${kindLabel} at row #${insertIdx + 1}`);
  }

  function handleMoveTask(taskId, delta) {
    if (!currentProject || !delta) return;
    const tasks = currentProject.tasks;
    const idx = tasks.findIndex(t => t.id === taskId);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= tasks.length) return;

    const oldRowMap = SchedulerEngine.snapshotRowMap(tasks);
    const [moved] = tasks.splice(idx, 1);
    tasks.splice(targetIdx, 0, moved);
    SchedulerEngine.remapPredecessors(tasks, oldRowMap);

    saveAndRefresh(true);
    if (wbsTable) wbsTable.setSelectedTask(taskId);
  }

  function handleReorderTask(sourceId, targetId, position) {
    if (!currentProject || !WBSTableComponent || !WBSTableComponent.reorderTasks) return;
    const oldRowMap = SchedulerEngine.snapshotRowMap(currentProject.tasks);
    const result = WBSTableComponent.reorderTasks(currentProject.tasks, sourceId, targetId, position);
    if (!result) return;

    currentProject.tasks = result.tasks;
    SchedulerEngine.remapPredecessors(currentProject.tasks, oldRowMap);

    saveAndRefresh(true);
    if (wbsTable) wbsTable.setSelectedTask(sourceId);

    const label = result.movedCount > 1
      ? `Moved section (${result.movedCount} rows) to row #${result.insertIdx + 1}`
      : `Moved row to #${result.insertIdx + 1}`;
    showToast(label);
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
    const oldRowMap = SchedulerEngine.snapshotRowMap(currentProject.tasks);
    currentProject.tasks = currentProject.tasks.filter(t => t.id !== taskId);
    SchedulerEngine.remapPredecessors(currentProject.tasks, oldRowMap);
    if (wbsTable && wbsTable.selectedTaskId === taskId) {
      wbsTable.setSelectedTask(null);
    }
    saveAndRefresh(true);
    showToast('Task removed.');
  }

  function handleGanttTaskClick(task) {
    if (!task) return;
    if (wbsTable && wbsTable.scrollToTask) {
      wbsTable.scrollToTask(task.id, { center: true, smooth: true, highlight: true });
      const wbsEl = document.querySelector('.wbs-table-wrapper');
      const ganttEl = document.querySelector('.gantt-wrapper');
      if (wbsEl && ganttEl) ganttEl.scrollTop = wbsEl.scrollTop;
    }
  }

  function saveAndRefresh(recomputeSchedule, options = {}) {
    if (!currentProject) return;
    const shouldRecordHistory = options.recordHistory !== false;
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
        currentProject.tasks = evaluatedSchedule.tasks;
      }
    }

    if (shouldRecordHistory && historyManager) {
      historyManager.push(currentProject);
      updateHistoryButtonsUI();
    }

    StorageManager.saveToLocalStorage(currentProject);

    wbsTable.updateData(currentProject.tasks, currentProject.project.calendarType);
    ganttChart.updateData(currentProject.tasks, currentProject.project.calendarType);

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
      setTimeout(() => toast.remove(), 260);
    }, duration);
  }

})();
