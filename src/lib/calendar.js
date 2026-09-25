/**
 * LeanPlanner - Calendar Engine
 * Handles 5-day (skipping weekends) and 7-day continuous project calendars.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CalendarEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function parseDate(dateStr) {
    if (!dateStr) return null;
    if (dateStr instanceof Date) return new Date(dateStr.getFullYear(), dateStr.getMonth(), dateStr.getDate());
    if (typeof dateStr !== 'string') return null;
    const parts = dateStr.split('-');
    if (parts.length !== 3) return null;
    return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  }

  function formatDate(date) {
    if (!date || isNaN(date.getTime())) return '';
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function isWorkDay(date, calendarType) {
    if (!date) return false;
    if (calendarType === '7-day') return true;
    const day = date.getDay();
    // 0 = Sunday, 6 = Saturday
    return day !== 0 && day !== 6;
  }

  function normalizeToWorkDay(date, calendarType, direction) {
    if (!date) return null;
    const cur = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    if (calendarType === '7-day') return cur;

    const step = direction === 'backward' ? -1 : 1;
    while (!isWorkDay(cur, calendarType)) {
      cur.setDate(cur.getDate() + step);
    }
    return cur;
  }

  /**
   * Add working days to a start date.
   * If duration is 1 day, the task starts and finishes on the normalized start date.
   * If duration > 1 day, it finishes on (duration - 1) working days after start date.
   */
  function calculateFinishDate(startDateStr, durationDays, calendarType) {
    const start = parseDate(startDateStr);
    if (!start) return '';
    const normStart = normalizeToWorkDay(start, calendarType, 'forward');
    if (!normStart) return '';

    if (durationDays <= 0) {
      return formatDate(normStart);
    }

    let cur = new Date(normStart.getTime());
    let remainingDays = durationDays - 1;

    while (remainingDays > 0) {
      cur.setDate(cur.getDate() + 1);
      if (isWorkDay(cur, calendarType)) {
        remainingDays--;
      }
    }
    return formatDate(cur);
  }

  /**
   * Compute the next working day after a given finish date.
   * Used for Finish-to-Start (FS) dependency calculation with lag.
   */
  function getNextWorkDay(finishDateStr, calendarType, lagDays) {
    const finish = parseDate(finishDateStr);
    if (!finish) return '';
    const lag = typeof lagDays === 'number' ? lagDays : 0;

    let cur = new Date(finish.getTime());
    
    // Always step at least 1 calendar day to begin next task
    cur.setDate(cur.getDate() + 1);
    cur = normalizeToWorkDay(cur, calendarType, 'forward');

    // Apply additional lag days if specified
    if (lag > 0) {
      let added = 0;
      while (added < lag) {
        cur.setDate(cur.getDate() + 1);
        if (isWorkDay(cur, calendarType)) {
          added++;
        }
      }
    } else if (lag < 0) {
      let subtracted = 0;
      while (subtracted > lag) {
        cur.setDate(cur.getDate() - 1);
        if (isWorkDay(cur, calendarType)) {
          subtracted--;
        }
      }
    }

    return formatDate(cur);
  }

  /**
   * Count working days between two dates inclusive.
   */
  function countWorkDays(startDateStr, finishDateStr, calendarType) {
    const start = parseDate(startDateStr);
    const finish = parseDate(finishDateStr);
    if (!start || !finish) return 0;
    if (finish < start) return 0;

    let count = 0;
    const cur = new Date(start.getTime());
    while (cur <= finish) {
      if (isWorkDay(cur, calendarType)) {
        count++;
      }
      cur.setDate(cur.getDate() + 1);
    }
    return count;
  }

  /**
   * Difference in calendar days between two dates (d2 - d1).
   */
  function diffCalendarDays(dateStr1, dateStr2) {
    const d1 = parseDate(dateStr1);
    const d2 = parseDate(dateStr2);
    if (!d1 || !d2) return 0;
    const msPerDay = 1000 * 60 * 60 * 24;
    return Math.round((d2.getTime() - d1.getTime()) / msPerDay);
  }

  return {
    parseDate,
    formatDate,
    isWorkDay,
    normalizeToWorkDay,
    calculateFinishDate,
    getNextWorkDay,
    countWorkDays,
    diffCalendarDays
  };
});
