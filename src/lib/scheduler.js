/**
 * LeanPlanner - CPM & Dependency Scheduler Engine
 * Handles Finish-to-Start (FS) auto-scheduling, Cycle Detection, Critical Path Method (CPM),
 * Dynamic Forecast recalculation with Actuals, and Baseline Variance.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const CalendarEngine = require('./calendar');
    module.exports = factory(CalendarEngine);
  } else {
    root.SchedulerEngine = factory(root.CalendarEngine);
  }
})(typeof self !== 'undefined' ? self : this, function (Calendar) {
  'use strict';

  /**
   * Parse predecessor string into structured array.
   * Supports: "1", "1, 2", "1FS", "2FS+3", "2FS-1"
   */
  function parsePredecessors(predInput) {
    if (!predInput) return [];
    if (Array.isArray(predInput)) return predInput;
    if (typeof predInput !== 'string') return [];

    const tokens = predInput.split(/[,;]+/).map(t => t.trim()).filter(Boolean);
    const parsed = [];

    for (const token of tokens) {
      // Match formats like: "2", "2FS", "2FS+3", "2+3", "2-1", "T-1FS+2"
      const match = token.match(/^([a-zA-Z0-9_-]+?)(?:FS)?([+-]\d+)?$/i);
      if (match) {
        const idOrRow = match[1];
        const lag = match[2] ? parseInt(match[2], 10) : 0;
        parsed.push({
          target: idOrRow,
          type: 'FS',
          lag: lag
        });
      } else {
        parsed.push({
          target: token,
          type: 'FS',
          lag: 0
        });
      }
    }
    return parsed;
  }

  /**
   * Format predecessor array back to user-friendly string (e.g. "1, 2FS+2")
   */
  function formatPredecessors(preds) {
    if (!preds || !preds.length) return '';
    return preds.map(p => {
      let str = `${p.target}`;
      if (p.lag > 0) str += `+${p.lag}`;
      else if (p.lag < 0) str += `${p.lag}`;
      return str;
    }).join(', ');
  }

  /**
   * Detect circular dependencies using DFS and topological sort.
   */
  function detectCycles(tasks, idMap) {
    const adj = new Map();
    for (const t of tasks) {
      adj.set(t.id, []);
    }

    for (const t of tasks) {
      const preds = parsePredecessors(t.predecessors);
      for (const p of preds) {
        const predTask = idMap.get(p.target) || idMap.get(String(p.target));
        if (predTask && predTask.id !== t.id) {
          // Predecessor points to current task
          adj.get(predTask.id).push(t.id);
        }
      }
    }

    const visited = new Map(); // 0 = unvisited, 1 = visiting, 2 = visited
    for (const t of tasks) {
      visited.set(t.id, 0);
    }

    const cyclePath = [];

    function dfs(nodeId, path) {
      visited.set(nodeId, 1);
      path.push(nodeId);

      const neighbors = adj.get(nodeId) || [];
      for (const next of neighbors) {
        const state = visited.get(next);
        if (state === 1) {
          cyclePath.push(...path, next);
          return true; // Cycle detected
        }
        if (state === 0) {
          if (dfs(next, path)) return true;
        }
      }

      path.pop();
      visited.set(nodeId, 2);
      return false;
    }

    for (const t of tasks) {
      if (visited.get(t.id) === 0) {
        if (dfs(t.id, [])) {
          return { hasCycle: true, cyclePath };
        }
      }
    }

    return { hasCycle: false };
  }

  /**
   * Main Schedule Evaluation Engine
   */
  function recalculateSchedule(project) {
    const calendarType = project.calendarType || '5-day';
    const projectStartDate = project.projectStartDate || Calendar.formatDate(new Date());
    const tasks = (project.tasks || []).map(t => Object.assign({}, t));

    // Map by both internal task id and rowNumber (for intuitive user inputs like "1" or "2")
    const idMap = new Map();
    tasks.forEach((t, idx) => {
      t.rowNumber = idx + 1;
      t.level = typeof t.level === 'number' ? Math.max(0, t.level) : 0;
      idMap.set(t.id, t);
      idMap.set(String(t.rowNumber), t);
    });

    assignWbsCodes(tasks);

    // Detect summary tasks based on outline level or explicit type
    for (let i = 0; i < tasks.length; i++) {
      const current = tasks[i];
      const next = tasks[i + 1];
      if ((next && next.level > current.level) || current.type === 'summary') {
        current.isSummary = true;
        current.type = 'summary';
      } else {
        current.isSummary = false;
        if (current.type !== 'milestone') {
          current.type = 'task';
        }
      }
    }

    // 1. Check for cycles
    const cycleCheck = detectCycles(tasks, idMap);
    if (cycleCheck.hasCycle) {
      return {
        error: 'Circular dependency detected in tasks: ' + cycleCheck.cyclePath.join(' -> '),
        hasCycle: true,
        tasks: tasks
      };
    }

    // 2. Compute in topological dependency order
    // In-degree calculation
    const inDegree = new Map();
    const successors = new Map();

    tasks.forEach(t => {
      inDegree.set(t.id, 0);
      successors.set(t.id, []);
    });

    tasks.forEach(t => {
      const preds = parsePredecessors(t.predecessors);
      preds.forEach(p => {
        const predTask = idMap.get(p.target) || idMap.get(String(p.target));
        if (predTask && predTask.id !== t.id) {
          inDegree.set(t.id, inDegree.get(t.id) + 1);
          successors.get(predTask.id).push({ successorId: t.id, lag: p.lag });
        }
      });
    });

    // Topological queue
    const queue = [];
    tasks.forEach(t => {
      if (inDegree.get(t.id) === 0) {
        queue.push(t.id);
      }
    });

    const orderedIds = [];
    while (queue.length > 0) {
      const curId = queue.shift();
      orderedIds.push(curId);
      const succs = successors.get(curId) || [];
      succs.forEach(s => {
        inDegree.set(s.successorId, inDegree.get(s.successorId) - 1);
        if (inDegree.get(s.successorId) === 0) {
          queue.push(s.successorId);
        }
      });
    }

    // Add any unlinked remaining tasks
    tasks.forEach(t => {
      if (!orderedIds.includes(t.id)) {
        orderedIds.push(t.id);
      }
    });

    // 3. Planned Baseline & Dynamic Forecast Forward Pass for Leaf Tasks
    for (const taskId of orderedIds) {
      const task = idMap.get(taskId);
      if (task.isSummary) continue; // Summary tasks roll up from children

      let duration = typeof task.plannedDuration === 'number' ? Math.max(0, task.plannedDuration) : 1;
      task.plannedDuration = duration;

      const preds = parsePredecessors(task.predecessors);
      let earliestPlannedStart = task.plannedStart || projectStartDate;
      let earliestForecastStart = task.actualStart || task.plannedStart || projectStartDate;

      if (preds.length > 0) {
        let maxPredPlannedFinish = null;
        let maxPredForecastFinish = null;

        for (const p of preds) {
          const predTask = idMap.get(p.target) || idMap.get(String(p.target));
          if (!predTask) continue;

          // Next work day after predecessor planned finish
          const nextPlanned = Calendar.getNextWorkDay(predTask.plannedFinish, calendarType, p.lag);
          if (!maxPredPlannedFinish || nextPlanned > maxPredPlannedFinish) {
            maxPredPlannedFinish = nextPlanned;
          }

          // Next work day after predecessor forecast finish (Dynamic Forecast push)
          const nextForecast = Calendar.getNextWorkDay(predTask.forecastFinish, calendarType, p.lag);
          if (!maxPredForecastFinish || nextForecast > maxPredForecastFinish) {
            maxPredForecastFinish = nextForecast;
          }
        }

        if (maxPredPlannedFinish) {
          earliestPlannedStart = maxPredPlannedFinish;
        }
        if (maxPredForecastFinish) {
          earliestForecastStart = maxPredForecastFinish;
        }
      }

      // Planned Dates
      const normPlannedStart = Calendar.normalizeToWorkDay(Calendar.parseDate(earliestPlannedStart), calendarType, 'forward');
      task.plannedStart = Calendar.formatDate(normPlannedStart) || projectStartDate;

      if (task.plannedFinish && preds.length === 0 && task.plannedFinish >= task.plannedStart) {
        duration = task.type === 'milestone' ? 0 : Math.max(1, Calendar.countWorkDays(task.plannedStart, task.plannedFinish, calendarType));
        task.plannedDuration = duration;
      }
      task.plannedFinish = Calendar.calculateFinishDate(task.plannedStart, duration, calendarType);

      // Actuals & Dynamic Forecast
      if (task.actualStart) {
        task.forecastStart = task.actualStart;
      } else {
        const normForecastStart = Calendar.normalizeToWorkDay(Calendar.parseDate(earliestForecastStart), calendarType, 'forward');
        task.forecastStart = Calendar.formatDate(normForecastStart) || task.plannedStart;
      }

      // If actualFinish is provided, task is 100% complete
      if (task.actualFinish) {
        task.percentComplete = 100;
        task.forecastFinish = task.actualFinish;
      } else {
        task.percentComplete = typeof task.percentComplete === 'number' ? Math.min(100, Math.max(0, task.percentComplete)) : 0;
        if (task.percentComplete === 100) {
          task.forecastFinish = Calendar.calculateFinishDate(task.forecastStart, duration, calendarType);
          task.actualFinish = task.forecastFinish;
        } else {
          task.forecastFinish = Calendar.calculateFinishDate(task.forecastStart, duration, calendarType);
        }
      }

      // Variance calculation: Forecast Finish vs Planned Finish
      task.varianceDays = Calendar.diffCalendarDays(task.plannedFinish, task.forecastFinish);

      // Status derivation
      if (task.percentComplete === 100) {
        task.status = 'completed';
      } else if (task.actualStart || task.percentComplete > 0) {
        if (task.varianceDays > 0) {
          task.status = 'delayed';
        } else if (task.varianceDays < 0) {
          task.status = 'ahead';
        } else {
          task.status = 'in_progress';
        }
      } else {
        const todayStr = Calendar.formatDate(new Date());
        if (todayStr > task.plannedStart) {
          task.status = 'delayed';
        } else {
          task.status = 'not_started';
        }
      }
    }

    // 3.1. Bottom-up Hierarchical Roll-Up for Master / Summary Tasks
    for (let i = tasks.length - 1; i >= 0; i--) {
      const s = tasks[i];
      if (!s.isSummary) continue;

      // Find all descendant tasks under this summary
      const descendants = [];
      for (let j = i + 1; j < tasks.length; j++) {
        if (tasks[j].level <= s.level) break;
        descendants.push(tasks[j]);
      }

      // Filter leaf tasks for clean calculation
      const leafDescendants = descendants.filter(d => !d.isSummary);
      const targetChildren = leafDescendants.length > 0 ? leafDescendants : descendants;

      if (targetChildren.length > 0) {
        // Roll up Planned Dates
        const planStarts = targetChildren.map(c => c.plannedStart).filter(Boolean);
        const planFinishes = targetChildren.map(c => c.plannedFinish).filter(Boolean);
        if (planStarts.length > 0) {
          s.plannedStart = planStarts.reduce((min, d) => d < min ? d : min, planStarts[0]);
        }
        if (planFinishes.length > 0) {
          s.plannedFinish = planFinishes.reduce((max, d) => d > max ? d : max, planFinishes[0]);
        }
        s.plannedDuration = Calendar.countWorkDays(s.plannedStart, s.plannedFinish, calendarType);

        // Roll up Forecast Dates
        const fcstStarts = targetChildren.map(c => c.forecastStart || c.plannedStart).filter(Boolean);
        const fcstFinishes = targetChildren.map(c => c.forecastFinish || c.plannedFinish).filter(Boolean);
        if (fcstStarts.length > 0) {
          s.forecastStart = fcstStarts.reduce((min, d) => d < min ? d : min, fcstStarts[0]);
        }
        if (fcstFinishes.length > 0) {
          s.forecastFinish = fcstFinishes.reduce((max, d) => d > max ? d : max, fcstFinishes[0]);
        }

        // Roll up Actual Dates & % Complete
        const actStarts = targetChildren.map(c => c.actualStart).filter(Boolean);
        s.actualStart = actStarts.length > 0 ? actStarts.reduce((min, d) => d < min ? d : min, actStarts[0]) : null;

        const allCompleted = targetChildren.every(c => c.percentComplete === 100);
        if (allCompleted) {
          s.percentComplete = 100;
          const actFinishes = targetChildren.map(c => c.actualFinish || c.forecastFinish).filter(Boolean);
          s.actualFinish = actFinishes.length > 0 ? actFinishes.reduce((max, d) => d > max ? d : max, actFinishes[0]) : s.forecastFinish;
          s.status = 'completed';
        } else {
          s.actualFinish = null;
          let totalWeight = 0;
          let completedWeight = 0;
          targetChildren.forEach(c => {
            const dur = Math.max(1, c.plannedDuration || 1);
            totalWeight += dur;
            completedWeight += dur * ((c.percentComplete || 0) / 100);
          });
          s.percentComplete = totalWeight > 0 ? Math.round((completedWeight / totalWeight) * 100) : 0;
        }

        // Variance & Status
        s.varianceDays = Calendar.diffCalendarDays(s.plannedFinish, s.forecastFinish);
        if (s.percentComplete === 100) {
          s.status = 'completed';
        } else if (s.actualStart || s.percentComplete > 0) {
          if (s.varianceDays > 0) s.status = 'delayed';
          else if (s.varianceDays < 0) s.status = 'ahead';
          else s.status = 'in_progress';
        } else {
          const todayStr = Calendar.formatDate(new Date());
          s.status = todayStr > s.plannedStart ? 'delayed' : 'not_started';
        }
      }
    }

    // 4. Critical Path Method (CPM) - Early & Late Dates, Total Float
    // We compute relative work-day offsets from project start
    const projStart = Calendar.parseDate(projectStartDate);

    tasks.forEach(t => {
      t.earlyStart = Calendar.countWorkDays(projectStartDate, t.plannedStart, calendarType) - 1;
      t.earlyFinish = t.earlyStart + (t.plannedDuration > 0 ? t.plannedDuration - 1 : 0);
    });

    const maxEarlyFinish = tasks.reduce((max, t) => Math.max(max, t.earlyFinish), 0);

    // Backward pass
    tasks.forEach(t => {
      t.lateFinish = maxEarlyFinish;
      t.lateStart = t.lateFinish - (t.plannedDuration > 0 ? t.plannedDuration - 1 : 0);
    });

    // Traverse in reverse topological order for backward pass
    for (let i = orderedIds.length - 1; i >= 0; i--) {
      const taskId = orderedIds[i];
      const task = idMap.get(taskId);
      const succs = successors.get(taskId) || [];

      if (succs.length > 0) {
        let minLateStartOfSuccs = Infinity;
        succs.forEach(s => {
          const succTask = idMap.get(s.successorId);
          if (succTask) {
            const allowedFinish = succTask.lateStart - 1 - (s.lag || 0);
            if (allowedFinish < minLateStartOfSuccs) {
              minLateStartOfSuccs = allowedFinish;
            }
          }
        });
        if (minLateStartOfSuccs !== Infinity) {
          task.lateFinish = minLateStartOfSuccs;
          task.lateStart = task.lateFinish - (task.plannedDuration > 0 ? task.plannedDuration - 1 : 0);
        }
      }

      task.totalFloat = Math.max(0, task.lateStart - task.earlyStart);
      task.isCritical = task.totalFloat <= 0;
    }

    // Roll up floats and criticality to summary tasks
    for (let i = tasks.length - 1; i >= 0; i--) {
      const s = tasks[i];
      if (!s.isSummary) continue;

      const descendants = [];
      for (let j = i + 1; j < tasks.length; j++) {
        if (tasks[j].level <= s.level) break;
        descendants.push(tasks[j]);
      }
      if (descendants.length > 0) {
        s.isCritical = descendants.some(d => d.isCritical);
        const floats = descendants.map(d => d.totalFloat).filter(f => typeof f === 'number');
        s.totalFloat = floats.length > 0 ? Math.min(...floats) : 0;
      }
    }

    return {
      hasCycle: false,
      tasks: tasks,
      summary: {
        totalTasks: tasks.length,
        criticalTasks: tasks.filter(t => t.isCritical).length,
        delayedTasks: tasks.filter(t => t.status === 'delayed').length,
        completedTasks: tasks.filter(t => t.status === 'completed').length,
        projectStartDate: tasks.reduce((min, t) => (!min || t.plannedStart < min ? t.plannedStart : min), ''),
        projectPlannedFinish: tasks.reduce((max, t) => (!max || t.plannedFinish > max ? t.plannedFinish : max), ''),
        projectForecastFinish: tasks.reduce((max, t) => (!max || t.forecastFinish > max ? t.forecastFinish : max), '')
      }
    };
  }

  function getVisibleTasks(tasks) {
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
      if (t.isSummary && t.collapsed) {
        hideBelowLevel = lvl;
      }
    }
    return visible;
  }

  function determineTaskStatus(task) {
    if (task.status) return task.status.replace('_', '-');
    const progress = Number(task.progress !== undefined ? task.progress : task.percentComplete) || 0;
    if (progress >= 100 || task.actualFinish) {
      return (task.actualFinish && task.plannedFinish && task.actualFinish > task.plannedFinish) ? 'delayed' : 'completed';
    }
    const todayStr = Calendar.formatDate(new Date());
    if (task.actualStart) {
      return (task.plannedFinish && todayStr > task.plannedFinish) ? 'delayed' : 'in-progress';
    }
    return (task.plannedStart && todayStr > task.plannedStart) ? 'delayed' : 'not-started';
  }

  /**
   * Snapshot rowNumber -> taskId before inserting, deleting, or reordering tasks.
   */
  function snapshotRowMap(tasks) {
    const rowToId = new Map();
    if (!Array.isArray(tasks)) return rowToId;
    tasks.forEach((t, idx) => {
      rowToId.set(String(idx + 1), t.id);
    });
    return rowToId;
  }

  /**
   * Remap numeric row-based predecessor references after task list mutation
   * (insert, delete, or reorder) and prune references to deleted tasks.
   */
  function remapPredecessors(tasks, oldRowToId) {
    if (!Array.isArray(tasks) || !oldRowToId) return tasks;

    const newRowById = new Map();
    tasks.forEach((t, idx) => {
      newRowById.set(t.id, idx + 1);
    });

    tasks.forEach(t => {
      if (!t.predecessors || typeof t.predecessors !== 'string') return;
      const tokens = t.predecessors.split(/[,;]+/).map(s => s.trim()).filter(Boolean);
      const updated = [];

      tokens.forEach(tok => {
        const match = tok.match(/^([a-zA-Z0-9_-]+?)((?:FS)?[+-]\d+|FS)?$/i);
        if (!match) {
          updated.push(tok);
          return;
        }
        const target = match[1];
        const suffix = match[2] || '';

        if (/^\d+$/.test(target)) {
          const origId = oldRowToId.get(target);
          if (origId && newRowById.has(origId)) {
            updated.push(`${newRowById.get(origId)}${suffix}`);
          }
        } else if (newRowById.has(target)) {
          updated.push(`${target}${suffix}`);
        }
      });

      t.predecessors = updated.join(', ');
    });

    return tasks;
  }

  /**
   * Auto-assign hierarchical WBS codes (e.g. "1", "1.1", "1.1.1") based on outline level.
   */
  function assignWbsCodes(tasks) {
    if (!Array.isArray(tasks)) return tasks;
    const counters = [];
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      const lvl = typeof t.level === 'number' ? Math.max(0, t.level) : 0;
      counters.length = lvl + 1;
      for (let k = 0; k < lvl; k++) {
        if (!counters[k]) counters[k] = 1;
      }
      counters[lvl] = (counters[lvl] || 0) + 1;
      t.wbs = counters.join('.');
    }
    return tasks;
  }

  /**
   * Return inclusive index range [start, end] covering a task and all its descendants.
   */
  function getSubtreeRange(tasks, index) {
    if (!Array.isArray(tasks) || index < 0 || index >= tasks.length) return null;
    const baseLevel = tasks[index].level || 0;
    let end = index;
    while (end + 1 < tasks.length && (tasks[end + 1].level || 0) > baseLevel) {
      end++;
    }
    return { start: index, end, count: end - index + 1 };
  }

  /**
   * Check whether taskId (and its subtree) can move up (-1) or down (+1) within its sibling scope.
   */
  function canMoveTask(tasks, taskId, delta) {
    if (!Array.isArray(tasks) || !taskId || !delta) return false;
    const idx = tasks.findIndex(t => t.id === taskId);
    if (idx === -1) return false;
    const range = getSubtreeRange(tasks, idx);
    if (!range) return false;
    const baseLevel = tasks[idx].level || 0;

    if (delta < 0) {
      if (idx <= 0) return false;
      let target = idx - 1;
      while (target > 0 && (tasks[target].level || 0) > baseLevel) {
        target--;
      }
      return (tasks[target].level || 0) === baseLevel;
    }

    const afterIdx = range.end + 1;
    if (afterIdx >= tasks.length) return false;
    return (tasks[afterIdx].level || 0) >= baseLevel;
  }

  /**
   * Move a task (and its full descendant subtree if summary) up (-1) or down (+1)
   * across its sibling scope and remap numeric row-based predecessors.
   */
  function moveTaskSubtree(tasks, taskId, delta) {
    if (!Array.isArray(tasks)) return { tasks: [], moved: false };
    const list = tasks.slice();
    if (!canMoveTask(list, taskId, delta)) {
      return { tasks: list, moved: false };
    }

    const oldRowMap = snapshotRowMap(list);
    const idx = list.findIndex(t => t.id === taskId);
    const range = getSubtreeRange(list, idx);
    const baseLevel = list[idx].level || 0;

    if (delta < 0) {
      let target = idx - 1;
      while (target > 0 && (list[target].level || 0) > baseLevel) {
        target--;
      }
      const block = list.splice(range.start, range.count);
      list.splice(target, 0, ...block);
    } else {
      const afterIdx = range.end + 1;
      const nextRange = getSubtreeRange(list, afterIdx);
      const block = list.splice(range.start, range.count);
      const insertAt = nextRange.end + 1 - range.count;
      list.splice(insertAt, 0, ...block);
    }

    remapPredecessors(list, oldRowMap);
    return { tasks: list, moved: true };
  }

  /**
   * Delete a task and either remove its entire subtree ('subtree') or promote children ('promote'),
   * then remap numeric row-based predecessors.
   */
  function deleteTaskSubtree(tasks, taskId, mode = 'subtree') {
    if (!Array.isArray(tasks)) return { tasks: [], deletedCount: 0, promotedCount: 0 };
    const list = tasks.map(t => Object.assign({}, t));
    const idx = list.findIndex(t => t.id === taskId);
    if (idx === -1) {
      return { tasks: list, deletedCount: 0, promotedCount: 0 };
    }

    const oldRowMap = snapshotRowMap(list);
    const range = getSubtreeRange(list, idx);

    if (mode === 'promote' && range.count > 1) {
      for (let j = range.start + 1; j <= range.end; j++) {
        list[j].level = Math.max(0, (list[j].level || 0) - 1);
      }
      list.splice(range.start, 1);
      remapPredecessors(list, oldRowMap);
      return { tasks: list, deletedCount: 1, promotedCount: range.count - 1 };
    }

    list.splice(range.start, range.count);
    remapPredecessors(list, oldRowMap);
    return { tasks: list, deletedCount: range.count, promotedCount: 0 };
  }

  return {
    parsePredecessors,
    formatPredecessors,
    detectCycles,
    recalculateSchedule,
    getVisibleTasks,
    determineTaskStatus,
    snapshotRowMap,
    remapPredecessors,
    assignWbsCodes,
    getSubtreeRange,
    canMoveTask,
    moveTaskSubtree,
    deleteTaskSubtree
  };
});
